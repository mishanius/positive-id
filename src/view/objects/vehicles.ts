/**
 * All cars, driving and parked, as instances. Every model has four levels from its file and one that is only two boxes for the widest
 * view; one call draws all cars of one model at one level. Wheels are part of the mesh and are turned in the vertex shader.
 */
import * as THREE from 'three'
import { VEHICLES, type CityData, type TrafficState, type VehicleKind, type VehiclesData } from '../../contracts.ts'
import { needed, surfaceMaterial } from '../surface.ts'
import { join, loadPicture, loadShapes, type Shape } from './files.ts'

type Kind = VehiclesData['kinds'][VehicleKind]
/** vehicles.json holds a little more than the contract asks for: the picture, and more models of the same kind */
type Entry = Kind & { picture: string; variants?: (Kind & { picture: string })[] }

/** pixels a metre from which level 0, 1, 2, 3 is drawn; below the last one two boxes do */
const FROM = [60, 15, 4.6, 1.8]
/** triangles for all cars in one picture; over it the levels start later */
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
float dust = (warm > 0. ? .25 : .35 + .65 * fract(id * 7.3)) * (.25 + .75 * up) * (.55 + .45 * smoothstep(.12, .03, sfPixel) * (sfNoise(vOwn.xz * 9. + id * 90.) - .5) + .35 * sfNoise(vOwn * 2.3 + id * 50.));
float bright = luminance(vLook.rgb);
s.albedo = mix(c, c * vLook.rgb, paint);
s.albedo = mix(s.albedo, vec3(.4, .34, .26), dust * mix(.3, .2, glass));
s.roughness = mix(.62, .38, paint); s.metal = paint * .55 * smoothstep(.12, .22, bright) * smoothstep(.62, .5, bright);
s.clearcoat = paint * (1. - .75 * dust);
if (glass > .5) { s.roughness = .05 + .5 * dust * dust; s.albedo *= .8; }
// °C against the air
s.sunWarm = mix(4., 13., up) * mix(1., .8, glass); s.mirror = mix(.06, .13, paint); s.heat = .3 + 45. * vColor.b * warm;
if (glass > .5) { s.mirror = .2; s.heat = -.5 + 3. * warm; }
if (vRim > 0.) { // tread and rim: rims glow a little after braking
  float tyre = smoothstep(1.64, 1.7, vRim); s.sunWarm = 6.; s.heat = mix(5. * warm + 20. * brakes * warm, 12. * warm, tyre); s.roughness = mix(.45, .92, tyre); if (tyre > .5) s.albedo = min(s.albedo, vec3(.05)) + .012 * dust;
}
// lamps
if (vColor.a < .4) s.emission = vec3(1., .035, .02) * (brakes * 1.6 + lights * sfNight * .35);
else if (vColor.a < .7) { s.roughness = .12; s.emission = vec3(1., .9, .72) * lights * smoothstep(.2, .9, sfNight) * 7.; }
if (vCar.z < -.5) { // a burnt wreck: soot, rust and grey ash, no glass any more, hot for minutes
  float fire = -vCar.z - 1., n = sfFbm(vOwn.xz * 3. + vOwn.y * 2. + id * 40.);
  s.albedo = mix(vec3(.012, .011, .01), mix(vec3(.11, .06, .035), vec3(.2, .19, .18), smoothstep(.5, .8, n)), smoothstep(.35, .75, n) * .7) * (.5 + luminance(c)); s.roughness = .95; s.clearcoat = 0.; s.metal = 0.; s.mirror = .05; s.sunWarm = 10.;
  s.heat = fire * (120. + 260. * smoothstep(.25, .7, n)); s.emission = vec3(1., .28, .05) * fire * fire * smoothstep(.5, .75, n) * 1.4;
}
`

interface Batch { mesh: THREE.Mesh; geometry: THREE.InstancedBufferGeometry; data: Record<'aPlace' | 'aState' | 'aLook' | 'aSize', THREE.InstancedBufferAttribute>; count: number; triangles: number }

export class Vehicles {
  readonly object = new THREE.Group()
  /** by kind, then model, then level */
  private readonly kinds: { batches: Batch[][]; size: [number, number, number, number]; radius: number }[] = []
  private far!: Batch
  private readonly batches: Batch[] = []
  private burnt = new Float32Array(0)
  private stretch = 1
  private budget: number = BUDGET.computer

  static async load(base: string, _city?: CityData, options: { phone?: boolean } = {}): Promise<Vehicles> {
    const made = new Vehicles(), phone = options.phone ?? false, data = (await fetch(`${base}vehicles/vehicles.json`).then((r) => r.json())) as { kinds: Partial<Record<VehicleKind, Entry>> }
    made.budget = phone ? BUDGET.phone : BUDGET.computer
    const kinds = await Promise.all(VEHICLES.map(async (name) => {
      const kind = data.kinds[name] ?? data.kinds.sedan!
      const models = await Promise.all([kind, ...(kind.variants ?? [])].map(async (m) => ({ m, shapes: await loadShapes(base + m.file), picture: await loadPicture(base + m.picture, phone) })))
      return { name, kind, models }
    }))
    for (const { name, kind, models } of kinds) {
      made.kinds.push({
        batches: models.map(({ m, shapes, picture }) => made.model(m, shapes, picture)), size: [kind.width, kind.height, kind.length, name === 'bus' || name === 'truck' || name === 'van' ? 1 : 0],
        radius: Math.hypot(kind.length, kind.width, kind.height) / 2,
      })
    }
    made.far = made.boxes()
    return made
  }

  private model(m: Kind, shapes: Record<string, Shape>, picture: THREE.Texture): Batch[] {
    const wheels = Array.from({ length: WHEELS }, () => new THREE.Vector4()), half = new THREE.Matrix4().makeRotationY(Math.PI)
    m.wheels.forEach((w, i) => wheels[i + 1]!.set(w.x, w.y, w.z, w.steer ? -w.radius : w.radius))
    const { material, depth } = surfaceMaterial({ name: 'cars', world: true, uniforms: { tCar: { value: picture }, uWheel: { value: wheels } }, vertexHead, vertex, fragmentHead: `${HEAD} uniform sampler2D tCar;`, surface })
    return [0, 1, 2, 3].map((level) => {
      const parts: Parameters<typeof join>[0] = [{ shape: shapes[`lod${level}`]! }]
      if (level < 3) m.wheels.forEach((w, i) => parts.push({ shape: shapes[w.mesh + (level || '')]!, part: i + 1, ...(w.x < -0.05 ? { move: half } : {}) }))
      return this.batch(join(parts), material, depth, 16)
    })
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
    const { material, depth } = surfaceMaterial({ name: 'far cars', world: true, defines: { BOXES: 1 }, uniforms: { uWheel: { value: Array.from({ length: WHEELS }, () => new THREE.Vector4()) } }, vertexHead, vertex, fragmentHead: HEAD, surface })
    return this.batch(join([{ shape: make(0.5, 0.12, 0.6, -0.5, 0.5, 0.97, [255, 0], 0) }, { shape: make(0.45, 0.6, 1, -0.36, 0.2, 0.84, [0, 255], 1), part: 1 }]), material, depth, 256)
  }

  private batch(shape: THREE.BufferGeometry, material: THREE.Material, depth: THREE.Material, room: number): Batch {
    const geometry = new THREE.InstancedBufferGeometry(); geometry.index = shape.index
    for (const [k, a] of Object.entries(shape.attributes)) geometry.setAttribute(k, a)
    const mesh = new THREE.Mesh(geometry, material); mesh.frustumCulled = false; mesh.castShadow = true; mesh.customDepthMaterial = depth; mesh.visible = false
    const b: Batch = { mesh, geometry, data: {} as Batch['data'], count: 0, triangles: shape.index!.count / 3 }
    this.grow(b, room); this.batches.push(b); this.object.add(mesh)
    return b
  }

  private grow(b: Batch, room: number): void {
    for (const k of ['aPlace', 'aState', 'aLook', 'aSize'] as const) {
      const bytes = k === 'aLook', to = bytes ? new Uint8Array(room * 4) : new Float32Array(room * 4)
      if (b.data[k]) to.set(b.data[k].array as Float32Array)
      b.data[k] = new THREE.InstancedBufferAttribute(to, 4, bytes); b.data[k].setUsage(THREE.DynamicDrawUsage); b.geometry.setAttribute(k, b.data[k])
    }
    // three keeps the number of instances of the first buffers it saw
    ;(b.geometry as { _maxInstanceCount?: number })._maxInstanceCount = undefined
  }

  update(traffic: TrafficState, camera: THREE.PerspectiveCamera, pixelsPerMetre: (distance: number) => number, time = 0): void {
    const eye = camera.position, n = traffic.count, all = this.batches
    if (this.burnt.length < n) { const b = new Float32Array(traffic.x.length).fill(-1); b.set(this.burnt); this.burnt = b }
    for (const b of all) b.count = 0
    let triangles = 0
    for (let i = 0; i < n; i++) {
      const x = traffic.x[i]!, y = traffic.y[i]!, z = traffic.z[i]!, kind = this.kinds[traffic.kind[i]!]!, seen = needed(x, y + kind.size[1] / 2, z, kind.radius)
      if (!traffic.wrecked[i]) this.burnt[i] = -1; else if (this.burnt[i]! < 0) this.burnt[i] = time
      if (!seen) continue
      const scale = pixelsPerMetre(Math.hypot(x - eye.x, y - eye.y, z - eye.z)) / this.stretch
      let level = 0
      while (level < FAR && scale < FROM[level]!) level++
      if (seen === 1) level = Math.max(level, 2)
      const id = (i * 0.61803399) % 1, models = kind.batches, b = level === FAR ? this.far : models[level > 1 ? 0 : Math.floor(((i * 0.754877) % 1) * models.length)]![level]!
      if (b.count >= b.data.aPlace.count) this.grow(b, b.data.aPlace.count * 2)
      const k = b.count++ * 4, place = b.data.aPlace.array, state = b.data.aState.array, look = b.data.aLook.array, colour = traffic.colour[i]!
      place[k] = x; place[k + 1] = y; place[k + 2] = z; place[k + 3] = traffic.heading[i]!
      state[k] = traffic.steer[i]!; state[k + 1] = traffic.roll[i]! % 6.2831853; state[k + 2] = this.burnt[i]! < 0 ? traffic.heat[i]! : -1 - Math.exp((this.burnt[i]! - time) / 70); state[k + 3] = (traffic.braking[i] ? 1 : 0) + (traffic.speed[i]! > 0.05 || traffic.heat[i]! > 0.9 ? 2 : 0)
      look[k] = colour >> 16; look[k + 1] = (colour >> 8) & 255; look[k + 2] = colour & 255; look[k + 3] = id * 255
      if (level === FAR) b.data.aSize.array.set(kind.size, k)
      triangles += b.triangles
    }
    for (const b of all) {
      b.mesh.visible = b.count > 0; b.geometry.instanceCount = b.count
      if (b.count) for (const k of ['aPlace', 'aState', 'aLook', 'aSize'] as const) { if (k === 'aSize' && b !== this.far) continue; const a = b.data[k]; a.clearUpdateRanges(); a.addUpdateRange(0, b.count * 4); a.needsUpdate = true }
    }
    // too many triangles: from the next picture on the simpler levels come sooner; with room to spare they come later again
    if (triangles > this.budget) this.stretch = Math.min(this.stretch * 1.12, 4); else if (triangles < this.budget * 0.7) this.stretch = Math.max(this.stretch / 1.04, 1)
  }
}
