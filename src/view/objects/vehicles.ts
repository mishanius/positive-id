/**
 * All cars, driving and parked, as instances. Every model has four levels from its file and one that is only two boxes for the widest
 * view; one call draws all cars of one model at one level. Wheels are part of the mesh and are turned in the vertex shader.
 */
import * as THREE from 'three'
import { VEHICLES, type CityData, type TrafficState, type VehicleKind, type VehiclesData } from '../../contracts.ts'
import { needed, shared, surfaceMaterial } from '../surface.ts'
import { Budget, few, join, loadPicture, loadShapes, type Shape } from './files.ts'

/** vehicles.json holds a little more than the contract asks for: the picture, the flat part of the roof (z from, z to, half width, height), and more models of the same kind */
type Kind = VehiclesData['kinds'][VehicleKind] & { picture: string; roof?: [number, number, number, number] }
type Entry = Kind & { variants?: Kind[] }

/** pixels a metre from which level 0, 1, 2, 3 is drawn; below the last one two boxes do */
const FROM = [60, 15, 4.6, 1.8]
/** triangles for all cars in one picture; where they are not enough the simpler levels come sooner */
const BUDGET = { phone: 120_000, computer: 260_000 }
const WHEELS = 8, FAR = 4

const HEAD = 'varying vec4 vLook, vCar; varying vec3 vOwn; varying float vRim;'
const vertexHead = /* glsl */ `
attribute float aPart; attribute vec4 aPlace, aState, aLook;
#ifdef BOXES
attribute vec4 aSize;
#endif
uniform vec4 uWheel[${WHEELS}];
${HEAD}
void turnY(inout vec3 v, float a) { float c = cos(a), s = sin(a); v = vec3(v.x * c + v.z * s, v.y, v.z * c - v.x * s); }
`
const vertex = /* glsl */ `
vRim = 0.;
// near cars throw the shadow of a simpler body: a little smaller, so that it does not lie on the car itself
if (projectionMatrix[3][3] > .5) P -= N * .035;
#ifdef BOXES
P *= aSize.xyz; if (aPart > .5) P.y = mix(P.y, P.y * .62 + aSize.y * .3, aSize.w);
#else
int wheel = int(aPart + .5);
if (wheel > 0) {
  vec4 w = uWheel[wheel]; float c = cos(aState.y), s = sin(aState.y), r = w.w < 0. ? -w.w : w.w;
  vRim = 1. + length(P.yz) / r;
  P.yz = vec2(P.y * c - P.z * s, P.y * s + P.z * c); N.yz = vec2(N.y * c - N.z * s, N.y * s + N.z * c);
  if (w.w < 0.) { turnY(P, aState.x); turnY(N, aState.x); }
  P += w.xyz;
}
#endif
vOwn = P; vLook = vec4(pow(aLook.rgb, vec3(2.2)), aLook.a); vCar = aState;
turnY(P, aPlace.w); turnY(N, aPlace.w); P += aPlace.xyz;
`
const surface = /* glsl */ `
#ifdef BOXES
vec3 c = mix(vec3(.02), vec3(.96), vColor.r);
#else
vec3 c = texture(tCar, vUv).rgb;
#endif
float paint = vColor.r, glass = vColor.g, up = max(vNormal.y, 0.), warm = max(vCar.z, 0.), id = vLook.a, code = vCar.w, brakes = mod(code, 2.), lights = floor(code * .5);
// dust: a car that stands for weeks is dull and sandy on top, one that drives every day is not
float dust = (warm > 0. ? .2 : .25 + .75 * fract(id * 7.3)) * (.3 + .7 * up) * (.86 + .14 * sfNoise(vOwn * 1.7 + id * 50.) + .2 * smoothstep(.05, .015, sfPixel) * (sfNoise(vOwn.xz * vec2(31., 13.) + id * 90.) - .5));
float bright = luminance(vLook.rgb);
s.albedo = mix(c, c * vLook.rgb, paint);
s.albedo = mix(s.albedo, vec3(.36, .31, .24), dust * mix(.13, .09, glass));
s.roughness = mix(.62, .38, paint); s.metal = paint * .55 * smoothstep(.12, .22, bright) * smoothstep(.62, .5, bright);
s.clearcoat = paint * (1. - .6 * dust);
// some have a glass roof, some a black one
if (uRoof.w > 0. && paint > .5 && up > .8 && vOwn.y > uRoof.w && abs(id - .3) < .085) {
  vec2 q = vec2(abs(vOwn.x) - uRoof.z, abs(vOwn.z - (uRoof.x + uRoof.y) * .5) - (uRoof.y - uRoof.x) * .5); float in_ = smoothstep(.012, -.012, length(max(q + .06, 0.)) - .06);
  if (in_ > .5) { glass = id < .34 ? 1. : 0.; paint = 0.; s.albedo = mix(vec3(.012), vec3(.36, .31, .24), dust * .06); s.metal = 0.; s.clearcoat = glass < .5 ? .8 : 0.; }
}
// a window has two faces that mirror
if (glass > .5) { s.roughness = .05 + .4 * dust * dust; s.albedo *= .9; s.clearcoat = 1. - .5 * dust; }
// °C against the air
// thin metal: hot in the sun, cold an hour after sunset
s.sunWarm = mix(4., 16., up) * mix(1., .6, glass) * (1. - .9 * sfNight); s.mirror = .04; s.heat = .3 + 45. * vColor.b * warm;
if (glass > .5) { s.mirror = .15; s.heat = -.5 + 3. * warm; }
if (vRim > 0.) { // tread and rim: rims glow a little after braking
  float tyre = smoothstep(1.64, 1.7, vRim); s.sunWarm = 5. * (1. - .8 * sfNight); s.heat = mix(5. * warm + 20. * brakes * warm, 12. * warm, tyre); s.roughness = mix(.45, .92, tyre); if (tyre > .5) s.albedo = min(s.albedo, vec3(.05)) + .012 * dust;
}
// lamps
if (vColor.a < .4) s.emission = vec3(1., .035, .02) * (brakes * 1.6 + lights * sfNight * .35);
else if (vColor.a < .7) { s.roughness = .12; s.emission = vec3(1., .9, .72) * lights * smoothstep(.2, .9, sfNight) * 7.; }
if (vCar.z < -.5) { // a burnt wreck: soot, rust and grey ash, no glass any more, hot for minutes
  float fire = -vCar.z - 1., n = sfFbm(vOwn.xz * 3. + vOwn.y * 2. + id * 40.);
  float open_ = max(vColor.g, smoothstep(.5, 0., vOwn.y)), ash = smoothstep(.45, .8, n) * up, rust = smoothstep(.4, .7, sfNoise(vOwn * 4.3 + id * 20.));
  s.albedo = mix(vec3(.011, .0105, .01), vec3(.05, .032, .023), rust * .45); s.albedo = mix(s.albedo, vec3(.2, .195, .185), ash * .45) * (.6 + .5 * luminance(c)); if (vColor.g > .5) s.albedo = vec3(.004);
  s.roughness = .96; s.clearcoat = 0.; s.metal = 0.; s.mirror = .03; s.sunWarm = 9.;
  // embers only where one looks inside; the shell is hot all over and cools in minutes
  s.heat = fire * (110. + 190. * n + 120. * open_); s.emission = vec3(1., .22, .03) * pow(fire, 5.) * vColor.g * smoothstep(.55, .85, sfNoise(vOwn * 5. + vec3(0., -sfTime * .5, 0.))) * .3;
}
`

interface Batch { meshes: THREE.Mesh<THREE.InstancedBufferGeometry>[]; data: Record<'aPlace' | 'aState' | 'aLook' | 'aSize', THREE.InstancedBufferAttribute>; count: number; triangles: number }

/** the headlamps of driving cars on the road: the picture under this card is multiplied by how much brighter it gets, so nothing shows by day */
const beam = {
  vertex: /* glsl */ `
attribute vec4 aPlace; varying vec2 vAt; varying float vAway;
void main() {
  vAt = vec2(position.x * 5.5, position.y * 27. + 2.1); float c = cos(aPlace.w), s = sin(aPlace.w); vec3 P = aPlace.xyz + vec3(vAt.x * c + vAt.y * s, .17, vAt.y * c - vAt.x * s);
  vAway = distance(P, cameraPosition); gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.);
}`,
  fragment: /* glsl */ `
uniform vec3 sfSh[9], sfSunColor, sfSunDir; uniform int sfMode; uniform float sfNight; varying vec2 vAt; varying float vAway;
void main() {
  float light = 0.;
  for (int i = -1; i < 2; i += 2) { vec2 q = vec2(vAt.x - .62 * float(i), vAt.y - 2.1); float r = length(q) + .6, side = q.x / r * 3.1; light += exp(-side * side) * smoothstep(0., 3.5, q.y) * 34. / (r * r + 38.) * smoothstep(27., 12., q.y); }
  vec3 there = sfSh[0] + sfSh[1] + sfSunColor * max(sfSunDir.y, 0.) / 3.14159;
  gl_FragColor = vec4(sfMode == 0 ? vec3(1., .93, .8) * light * .0016 * smoothstep(.2, .5, sfNight) / max(dot(there, vec3(.333)), 1e-6) : vec3(0.), 0.);
}`,
}

export class Vehicles {
  readonly object = new THREE.Group()
  private readonly beams = new THREE.Mesh(new THREE.InstancedBufferGeometry(), new THREE.ShaderMaterial({
    name: 'headlamps', uniforms: { sfSh: shared.sfSh, sfSunColor: shared.sfSunColor, sfSunDir: shared.sfSunDir, sfMode: shared.sfMode, sfNight: shared.sfNight }, vertexShader: beam.vertex, fragmentShader: beam.fragment,
    transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  }))
  private readonly lamps = new THREE.InstancedBufferAttribute(new Float32Array(4 * 128), 4)
  /** by kind, then model, then level */
  private readonly kinds: { batches: Batch[][]; size: [number, number, number, number]; radius: number }[] = []
  private far!: Batch
  private readonly batches: Batch[] = []
  private burnt = new Float32Array(0)
  private budget = new Budget(BUDGET.computer)
  /** by kind: triangles of the levels */
  private weight: number[][] = []
  /** level and size on the screen of every car in this picture */
  private scale = new Float32Array(0)
  private seen = new Uint8Array(0)

  static async load(base: string, _city?: CityData, options: { phone?: boolean } = {}): Promise<Vehicles> {
    const made = new Vehicles(), phone = options.phone ?? false, data = (await fetch(`${base}vehicles/vehicles.json`).then((r) => r.json())) as { kinds: Partial<Record<VehicleKind, Entry>> }
    made.budget = new Budget(phone ? BUDGET.phone : BUDGET.computer)
    const kinds = await few([...VEHICLES], phone ? 2 : 6, async (name) => {
      const kind = data.kinds[name] ?? data.kinds.sedan!
      const models = await few([kind, ...(kind.variants ?? [])], 1, async (m) => ({ m, shapes: await loadShapes(base + m.file), picture: await loadPicture(base + m.picture, phone ? { size: [512, 512] } : {}) }))
      return { name, kind, models }
    })
    for (const { name, kind, models } of kinds) {
      made.kinds.push({
        batches: models.map(({ m, shapes, picture }) => made.model(m, shapes, picture)), size: [kind.width, kind.height, kind.length, name === 'bus' || name === 'truck' || name === 'van' ? 1 : 0],
        radius: Math.hypot(kind.length, kind.width, kind.height) / 2,
      })
    }
    made.far = made.boxes()
    const { beams, lamps } = made, card = new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0)
    beams.geometry.index = card.index; beams.geometry.setAttribute('position', card.getAttribute('position')); beams.geometry.setAttribute('aPlace', lamps.setUsage(THREE.DynamicDrawUsage)); beams.geometry.instanceCount = 0
    beams.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5); beams.frustumCulled = false; beams.visible = false; made.object.add(beams)
    made.weight = made.kinds.map((k) => [...k.batches[0]!.map((b) => b.triangles), made.far.triangles])
    return made
  }

  private model(m: Kind, shapes: Record<string, Shape>, picture: THREE.Texture): Batch[] {
    const wheels = Array.from({ length: WHEELS }, () => new THREE.Vector4()), half = new THREE.Matrix4().makeRotationY(Math.PI)
    m.wheels.forEach((w, i) => wheels[i + 1]!.set(w.x, w.y, w.z, w.steer ? -w.radius : w.radius))
    const { material, depth } = surfaceMaterial({ name: 'cars', world: true, uniforms: { tCar: { value: picture }, uWheel: { value: wheels }, uRoof: { value: new THREE.Vector4(...(m.roof ?? [0, 0, 0, -1])) } }, vertexHead, vertex, fragmentHead: `${HEAD} uniform sampler2D tCar; uniform vec4 uRoof;`, surface })
    const levels = [0, 1, 2, 3].map((level) => {
      const parts: Parameters<typeof join>[0] = [{ shape: shapes[`lod${level}`]! }]
      if (level < 3) m.wheels.forEach((w, i) => parts.push({ shape: shapes[w.mesh + (level || '')]!, part: i + 1, ...(w.x < -0.05 ? { move: half } : {}) }))
      return join(parts)
    })
    return levels.map((shape, level) => this.batch(shape, material, depth, 16, level < 2 ? levels[2] : undefined))
  }

  /** two boxes, body and cabin, for cars of a few pixels: one call for all of them */
  private boxes(): Batch {
    const make = (w: number, y0: number, y1: number, z0: number, z1: number, top: number, side: [number, number], part: number): Shape => {
      const p: number[] = [], n: number[] = [], c: number[] = [], index: number[] = []
      const quad = (a: number[][], normal: number[], roof: boolean) => { const at = p.length / 3; a.forEach((v) => { p.push(...v); n.push(...normal, 0); c.push(roof ? 255 : side[0], roof ? 0 : side[1], 0, 255) }); index.push(at, at + 1, at + 2, at, at + 2, at + 3) }
      const a = [[-w, y0, z0], [w, y0, z0], [w, y0, z1], [-w, y0, z1]], b = [[-w * top, y1, z0 * top], [w * top, y1, z0 * top], [w * top, y1, z1 * top], [-w * top, y1, z1 * top]]
      quad([b[0]!, b[3]!, b[2]!, b[1]!], [0, 127, 0], true)
      ;([[1, 0, 0, 0, -127], [3, 2, 0, 0, 127], [0, 3, -127, 0, 0], [2, 1, 127, 0, 0]] as const).forEach(([i, j, x, y, z]) => quad([a[i]!, a[j]!, b[j]!, b[i]!], [x, y + 30, z], false))
      return { count: p.length / 3, position: new Float32Array(p), normal: Int8Array.from(n), uv: new Uint16Array((p.length / 3) * 2), colour: Uint8Array.from(c), index: Uint32Array.from(index) }
    }
    const { material, depth } = surfaceMaterial({ name: 'far cars', world: true, defines: { BOXES: 1 }, uniforms: { uWheel: { value: Array.from({ length: WHEELS }, () => new THREE.Vector4()) }, uRoof: { value: new THREE.Vector4(0, 0, 0, -1) } }, vertexHead, vertex, fragmentHead: `${HEAD} uniform vec4 uRoof;`, surface })
    return this.batch(join([{ shape: make(0.5, 0.12, 0.6, -0.5, 0.5, 0.97, [255, 0], 0) }, { shape: make(0.45, 0.6, 1, -0.36, 0.2, 0.84, [0, 255], 1), part: 1 }]), material, depth, 256)
  }

  /** `thrower`: a simpler body that throws the shadow in place of this one */
  private batch(shape: THREE.BufferGeometry, material: THREE.Material, depth: THREE.Material, room: number, thrower?: THREE.BufferGeometry): Batch {
    const meshes = (thrower ? [shape, thrower] : [shape]).map((s, k) => {
      const geometry = new THREE.InstancedBufferGeometry(); geometry.index = s.index; geometry.instanceCount = 0
      // three asks for it when it sorts; the corners may be gone from memory by then
      geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5)
      for (const [name, a] of Object.entries(s.attributes)) geometry.setAttribute(name, a)
      const mesh = new THREE.Mesh(geometry, material); mesh.name = 'cars'; mesh.frustumCulled = false; mesh.customDepthMaterial = depth; mesh.visible = false
      // the simpler body is drawn from the sun only (shadow.ts looks at layer 1)
      mesh.castShadow = k === 1 || !thrower; if (k === 1) mesh.layers.set(1)
      this.object.add(mesh)
      return mesh
    })
    const b: Batch = { meshes, data: {} as Batch['data'], count: 0, triangles: shape.index!.count / 3 }
    this.grow(b, room); this.batches.push(b)
    return b
  }

  private grow(b: Batch, room: number): void {
    for (const k of ['aPlace', 'aState', 'aLook', 'aSize'] as const) {
      const bytes = k === 'aLook', to = bytes ? new Uint8Array(room * 4) : new Float32Array(room * 4)
      if (b.data[k]) to.set(b.data[k].array as Float32Array)
      b.data[k] = new THREE.InstancedBufferAttribute(to, 4, bytes); b.data[k].setUsage(THREE.DynamicDrawUsage); for (const m of b.meshes) m.geometry.setAttribute(k, b.data[k])
    }
    // three keeps the number of instances of the first buffers it saw
    for (const m of b.meshes) (m.geometry as { _maxInstanceCount?: number })._maxInstanceCount = undefined
  }

  update(traffic: TrafficState, camera: THREE.PerspectiveCamera, pixelsPerMetre: (distance: number) => number, time = 0): void {
    const eye = camera.position, n = traffic.count, all = this.batches, { budget } = this
    if (this.scale.length < n) { const b = new Float32Array(traffic.x.length).fill(-1); b.set(this.burnt); this.burnt = b; this.scale = new Float32Array(b.length); this.seen = new Uint8Array(b.length) }
    for (const b of all) b.count = 0
    budget.clear()
    let lit = 0; const lamps = this.lamps.array, dark = shared.sfNight.value > 0.2 && shared.sfMode.value === 0
    for (let i = 0; i < n; i++) {
      const x = traffic.x[i]!, y = traffic.y[i]!, z = traffic.z[i]!, k = traffic.kind[i]!, kind = this.kinds[k]!, seen = needed(x, y + kind.size[1] / 2, z, kind.radius)
      if (!traffic.wrecked[i]) this.burnt[i] = -1; else if (this.burnt[i]! < 0) this.burnt[i] = time
      this.seen[i] = seen
      if (!seen) continue
      const scale = this.scale[i] = pixelsPerMetre(Math.hypot(x - eye.x, y - eye.y, z - eye.z))
      budget.count(scale, FROM, this.weight[k]!, seen === 1 ? 2 : 0)
    }
    const stretch = budget.stretch()
    for (let i = 0; i < n; i++) {
      const seen = this.seen[i]!
      if (!seen) continue
      const kind = this.kinds[traffic.kind[i]!]!, scale = this.scale[i]! / stretch
      let level = seen === 1 ? 2 : 0
      while (level < FAR && scale < FROM[level]!) level++
      if (dark && lit < 128 && traffic.speed[i]! > 0.05 && !traffic.wrecked[i]) { const k = lit++ * 4; lamps[k] = traffic.x[i]!; lamps[k + 1] = traffic.y[i]!; lamps[k + 2] = traffic.z[i]!; lamps[k + 3] = traffic.heading[i]! }
      const id = (i * 0.61803399) % 1, models = kind.batches, b = level === FAR ? this.far : models[level > 1 ? 0 : Math.floor(((i * 0.754877) % 1) * models.length)]![level]!
      if (b.count >= b.data.aPlace.count) this.grow(b, b.data.aPlace.count * 2)
      const k = b.count++ * 4, place = b.data.aPlace.array, state = b.data.aState.array, look = b.data.aLook.array, colour = traffic.colour[i]!
      place[k] = traffic.x[i]!; place[k + 1] = traffic.y[i]!; place[k + 2] = traffic.z[i]!; place[k + 3] = traffic.heading[i]!
      state[k] = traffic.steer[i]!; state[k + 1] = traffic.roll[i]! % 6.2831853; state[k + 2] = this.burnt[i]! < 0 ? traffic.heat[i]! : -1 - Math.exp((this.burnt[i]! - time) / 70); state[k + 3] = (traffic.braking[i] ? 1 : 0) + (traffic.speed[i]! > 0.05 || traffic.heat[i]! > 0.9 ? 2 : 0)
      look[k] = colour >> 16; look[k + 1] = (colour >> 8) & 255; look[k + 2] = colour & 255; look[k + 3] = id * 255
      if (level === FAR) b.data.aSize.array.set(kind.size, k)
    }
    this.beams.visible = lit > 0; this.beams.geometry.instanceCount = lit
    if (lit) { this.lamps.clearUpdateRanges(); this.lamps.addUpdateRange(0, lit * 4); this.lamps.needsUpdate = true }
    for (const b of all) {
      for (const m of b.meshes) { m.visible = b.count > 0; m.geometry.instanceCount = b.count }
      if (b.count) for (const k of ['aPlace', 'aState', 'aLook', 'aSize'] as const) { if (k === 'aSize' && b !== this.far) continue; const a = b.data[k]; a.clearUpdateRanges(); a.addUpdateRange(0, b.count * 4); a.needsUpdate = true }
    }
  }
}
