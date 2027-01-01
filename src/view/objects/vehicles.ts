/**
 * All cars, driving and parked, as instances. Every model has four levels from its file, and there are two boxes for the widest view; one call draws all
 * cars of one model at one level. Wheels are part of the mesh and are turned in the vertex shader. A taxi is a sedan with one more call for its sign.
 */
import * as THREE from 'three'
import { VEHICLES, type CityData, type TrafficState, type VehicleKind } from '../../contracts.ts'
import { loadBlocks } from '../../load/blocks.ts'
import { announce, needed, shared, surfaceMaterial } from '../surface.ts'
import { Budget, loadMeshes, loadPicture, many, once, settled, triangles, type Options } from './files.ts'

/**
 * What cars_far.bin says about each model: size (width, height, length, 1: as high as a bus), wheels (x, y, z, radius, below 0: it steers), the flat part of the
 * roof (z from, z to, half width, height). `on`: it has the body and the picture of that model, and its own meshes are only what stands on it: a taxi's sign.
 */
interface Info { name: string; kind: VehicleKind; on?: number; layer: number; picture: string; size: [number, number, number, number]; wheels: [number, number, number, number][]; roof: [number, number, number, number] }

/** pixels a metre from which level 0, 1, 2, 3 is drawn; below the last one two boxes do. A phone never shows a car large enough for the first */
const FROM = { none: [Infinity, Infinity, Infinity, Infinity], phone: [Infinity, 15, 4.6, 1.8], computer: [60, 15, 4.6, 1.8] }
/** triangles for all cars in one picture; where they are not enough the simpler levels come sooner */
const BUDGET = { phone: 120_000, computer: 260_000 }
/** as many as the arrays in the shader hold; places in the files are parts of so many metres */
const MODELS = 13, FAR = 4, METRES = 8
/** so many steps has a door from shut to wide open (65 degrees) */
const TURNS = 500

/** vCar: heat, brakes + 2 * lamps, wheel (1 at the hub, 2 at the tread; -1: a box), picture. vSight: from the camera to this point, as the car sees it */
const HEAD = 'varying vec4 vLook, vCar; varying vec3 vOwn, vSight; flat varying vec4 vRoof;'
const vertexHead = /* glsl */ `
attribute float aPart; attribute vec4 aPlace, aState, aLook;
uniform vec4 uWheel[${MODELS * 4}], uRoof[${MODELS}], uSize[${MODELS}]; uniform vec2 uHinge[${MODELS}]; uniform float uLayer[${MODELS}];
${HEAD}
void turnY(inout vec3 v, float a) { float c = cos(a), s = sin(a); v = vec3(v.x * c + v.z * s, v.y, v.z * c - v.x * s); }
`
const vertex = /* glsl */ `
P *= ${METRES}.;
int part = int(aPart + .5), code = int(aState.w + .5), model = code / 4; vec4 size = uSize[model];
// near cars throw the shadow of a simpler body: a little smaller, so that it does not lie on the car itself
if (projectionMatrix[3][3] > .5) P -= N * .035;
vCar = vec4(aState.z, float(code % 4), 0., uLayer[model]); vRoof = uRoof[model];
if (part >= 100) { // two boxes, one metre large: body and cabin
  P *= size.xyz; if (part > 100) P.y = mix(P.y, P.y * .62 + size.y * .3, size.w);
  vCar.z = vRoof.w = -1.;
} else if (part >= 80 && part < 90) { // the left front door, how far it is open comes in whole turns of the wheels; 81: its inner side, 82: what one sees behind it
  if (part < 82) { vec3 hinge = vec3(uHinge[model].x, 0., uHinge[model].y); float a = -1.134 * floor(aState.y / 6.2831853) / ${TURNS}.; P -= hinge; turnY(P, a); turnY(N, a); P += hinge; }
  if (part > 80) vCar.z = -2.; vRoof.w = -1.;
} else if (part >= 90) { // bars for any roof: across it, above it, along it
  P = vec3(P.x * vRoof.z, P.y + vRoof.w, mix(vRoof.x, vRoof.y, P.z)); vCar.z = vRoof.w = -1.;
} else if (part > 0) {
  vec4 w = uWheel[model * 4 + part - 1]; float c = cos(aState.y), s = sin(aState.y);
  vCar.z = 1. + length(P.yz) / abs(w.w);
  P.yz = vec2(P.y * c - P.z * s, P.y * s + P.z * c); N.yz = vec2(N.y * c - N.z * s, N.y * s + N.z * c);
  if (w.w < 0.) { turnY(P, aState.x); turnY(N, aState.x); }
  P += w.xyz;
}
vOwn = P; vLook = vec4(pow(aLook.rgb, vec3(2.2)), aLook.a);
// panes are bent a little both ways: what they mirror runs from light to dark within a hand's breadth
// and no roof or bonnet is flat: sky and sun run over it from one side to the other
if (part == 0 && color.r > .5 && N.y > .75) N = normalize(N + vec3(P.x * .2, 0., (P.z - (P.y > vRoof.w - .1 ? (vRoof.x + vRoof.y) * .5 : vRoof.y + .8)) * .07));
if (part == 0 && color.g > .5) N = normalize(N + vec3(P.x * .16, (P.y - size.y * .8) * .25, (P.z - (vRoof.x + vRoof.y) * .5) * .05));
turnY(P, aPlace.w); turnY(N, aPlace.w); P += aPlace.xyz; vSight = P - cameraPosition; turnY(vSight, -aPlace.w);
`
const surface = /* glsl */ `
#ifdef BLOCKS
// blocks lose a little of what is fine: the larger level a little longer makes up for it
vec3 c = texture(tCar, vec3(vUv, vCar.w), -.3).rgb;
#else
vec3 c = texture(tCar, vUv).rgb;
#endif
// inside a car nothing has the colour of its paint
bool inner = vCar.z < -1.5; if (inner) c = vColor.rrr; else if (vCar.z < -.5) c = mix(vec3(.02), vec3(.74), vColor.r);
float paint = inner ? 0. : vColor.r, glass = vColor.g, up = max(vNormal.y, 0.), warm = max(vCar.x, 0.), id = vLook.a, brakes = mod(vCar.y, 2.), lights = floor(vCar.y * .5);
// dust: almost every second car was washed lately, some stand for weeks and are dull and sandy on top
float worn = fract(id * 7.3), dust = (warm > 0. ? .12 + .45 * worn * worn : .14 + .86 * pow(worn, 1.7)) * (.3 + .7 * up) * (.86 + .14 * sfNoise(vOwn * 1.7 + id * 50.) + .2 * smoothstep(.05, .015, sfPixel) * (sfNoise(vOwn.xz * vec2(31., 13.) + id * 90.) - .5));
s.albedo = mix(c, c * vLook.rgb, paint);
// trim, gaps and grilles are black, darker than any road; a plate carries dark signs that nobody can read from here
if (paint < .3 && glass < .5) {
  s.albedo *= mix(.5, 1., smoothstep(.05, .2, luminance(c)));
  if (c.r > .4 && c.g > .25 && c.b < .22) { vec2 q = vec2((vOwn.x + .5) * 17., vOwn.y * 34.); s.albedo *= abs(vOwn.x) < .2 ? 1. - .85 * step(.22, fract(q.x)) * step(fract(q.x), .8) * step(.35, sfHash(floor(q * vec2(2., 1.)) + id * 90.)) : 1.; }
}
// years of sun: no two parts of a body have quite the same tone
s.albedo *= 1. + paint * .2 * (sfNoise(vOwn * vec3(1.9, 2.6, 1.3) + id * 31.) - .5);
// dust lies in patches; from the road up it is dirt, thrown by the wheels and drawn down in streaks by the last rain; the wipers have cleaned two arcs
float film = dust * smoothstep(.1, .75, sfNoise(vOwn * vec3(2.1, 3., 1.2) + id * 11.) * .6 + sfNoise(vOwn * vec3(9., 11., 6.) + id * 5.) * .4);
float low = smoothstep(.85, .2, vOwn.y + .35 * sfNoise(vec3(vOwn.x * 8., vOwn.y * 1.2, vOwn.z * 8.) + id * 17.)) * (1. - up) * smoothstep(-.1, .5, sfNoise(vec3(vOwn.z * 2.2, 3., id * 9.))) * (.3 + .7 * worn);
bool screen = glass > .5 && up > .3 && vRoof.w > 0. && vOwn.z > vRoof.y - .1;
if (screen) { float y = vRoof.w - vOwn.y - .72; film *= 1. - .9 * smoothstep(.62, .57, min(length(vec2(vOwn.x - .2, y)), length(vec2(vOwn.x + .42, y)))); }
s.albedo = mix(s.albedo, vec3(.35, .29, .21), max(film * mix(.72, .5, glass), .72 * low * (1. - glass)));
// birds sit on lamps and trees: most cars that stand have a few pale spots on top
if (warm <= 0. && up > .6 && glass < .5) { vec2 q = vOwn.xz * 2.7 + id * 60., k = floor(q); float h = sfHash(k); if (h < .22) { vec2 to = q - k - .25 - .5 * vec2(fract(h * 91.), fract(h * 57.)); s.albedo = mix(s.albedo, vec3(.62, .6, .53), .8 * smoothstep(.02 + .05 * fract(h * 33.), .0, length(to * vec2(1., .7)) - .02 * sfNoise(q * 9.))); } }
#ifndef SF_HEAT
float bright = luminance(vLook.rgb);
s.roughness = mix(.62, .38, paint); s.metal = paint * .55 * smoothstep(.12, .22, bright) * smoothstep(.62, .5, bright);
s.clearcoat = paint * (.95 - .85 * max(film, low));
#endif
// some have a glass roof, some a black one
if (vRoof.w > 0. && paint > .5 && up > .8 && vOwn.y > vRoof.w && abs(id - .3) < .085) {
  vec2 q = vec2(abs(vOwn.x) - vRoof.z, abs(vOwn.z - (vRoof.x + vRoof.y) * .5) - (vRoof.y - vRoof.x) * .5); float in_ = smoothstep(.012, -.012, length(max(q + .06, 0.)) - .06);
  if (in_ > .5) { glass = id < .34 ? 1. : 0.; paint = 0.; s.albedo = mix(vec3(.012), vec3(.36, .31, .24), dust * .06); s.metal = 0.; s.clearcoat = glass < .5 ? .8 : 0.; }
}
if (glass > .5) s.albedo *= .9;
// through the glass: the backs of the seats with their headrests, under them cushions, the dashboard in front, dark floor; cloth of this car
if (glass > .5 && vRoof.w > 0. && sfPixel < .05) {
  vec3 d = vSight / max(-vSight.y, 1e-3), cloth = fract(id * 21.3) < .55 ? vec3(.045) : fract(id * 21.3) < .8 ? vec3(.16, .16, .17) : vec3(.3, .25, .18); float long_ = vRoof.y - vRoof.x, inside = 0.;
  vec2 high = vOwn.xz + d.xz * max(vOwn.y - vRoof.w + .46, 0.), deep = vOwn.xz + d.xz * max(vOwn.y - vRoof.w + .82, 0.);
  vec2 seat = vec2(abs(abs(high.x) - .37) - .22, abs(abs(high.y - vRoof.x - long_ * .44) - long_ * .33) - .07), cushion = vec2(abs(abs(deep.x) - .37) - .24, abs(abs(deep.y - vRoof.x - long_ * .6) - long_ * .33) - .22);
  float soft = sfPixel * .7 + .012, a = smoothstep(soft, -soft, max(seat.x, seat.y)), b = smoothstep(soft, -soft, max(cushion.x, cushion.y)), dash = smoothstep(.02, -.02, abs(deep.y - vRoof.y - .62) - .2);
  s.albedo = mix(s.albedo, mix(vec3(.02), cloth, max(a, b * .55)) + .035 * dash, .85) * (1. - film * .6) + film * .6 * vec3(.35, .29, .21);
}
// behind the windscreen of many a parked car stands a silver shade against the sun
if (screen && warm <= 0. && fract(id * 13.7) < .3) s.albedo = mix(vec3(.42, .43, .45) * (.86 + .16 * smoothstep(.1, .9, abs(fract(vOwn.x * (2.6 + 2. * fract(id * 31.))) - .5) * 2.) + .2 * (sfNoise(vOwn * vec3(7., 9., 3.) + id * 70.) - .5)), vec3(.35, .29, .21), film * .5);
float tyre = smoothstep(1.64, 1.7, vCar.z); bool wheel = vCar.z > 0.; s.moves = lights;
if (wheel && tyre > .5) s.albedo = min(s.albedo, vec3(.03)) + .012 * dust;
// what stands round about is mirrored too: houses, trees and other cars, an uneven dark line under the sky
if (glass > .5 || paint > .5 && luminance(vLook.rgb) < .12) { vec3 r = reflect(normalize(vWorld - cameraPosition), vNormal); s.ao *= 1. - (glass > .5 ? .8 : .45) * smoothstep(.05, -.05, r.y - .1 - .42 * sfNoise(vec3(r.xz * 3.1, id * 40.))); }
#ifndef SF_HEAT
// a window has two faces that mirror
if (glass > .5) { s.roughness = .05 + .5 * film; s.clearcoat = 1. - .8 * film; }
if (wheel) s.roughness = mix(.45, .92, tyre);
// lamps
if (vColor.a < .4) s.emission = vec3(1., .035, .02) * (brakes * 1.6 + lights * sfNight * .35);
else if (vColor.a < .7) { s.roughness = .12; s.emission = vec3(1., .9, .72) * lights * smoothstep(.2, .9, sfNight) * 7.; }
#endif
#ifdef SF_HEAT
// thin metal: hot in the sun, cold an hour after sunset
s.sunWarm = mix(4., 16., up) * mix(1., .6, glass) * (1. - .9 * sfNight); s.mirror = .04; s.heat = .3 + 45. * vColor.b * warm;
if (glass > .5) { s.mirror = .15; s.heat = -.5 + 3. * warm; }
// tread and rim: rims glow a little after braking
if (wheel) { s.sunWarm = 5. * (1. - .8 * sfNight); s.heat = mix(5. * warm + 20. * brakes * warm, 12. * warm, tyre); }
#endif
if (vCar.x < -.5) { // a burnt wreck: soot, rust and grey ash, no glass any more, hot for minutes
  float fire = -vCar.x - 1., n = sfFbm(vOwn.xz * 3. + vOwn.y * 2. + id * 40.);
  float open_ = max(vColor.g, smoothstep(.5, 0., vOwn.y)), ash = smoothstep(.45, .8, n) * up, rust = smoothstep(.4, .7, sfNoise(vOwn * 4.3 + id * 20.));
  s.albedo = mix(vec3(.011, .0105, .01), vec3(.05, .032, .023), rust * .45); s.albedo = mix(s.albedo, vec3(.2, .195, .185), ash * .45) * (.6 + .5 * luminance(c)); if (vColor.g > .5) s.albedo = vec3(.004);
#ifndef SF_HEAT
  // embers only where one looks inside
  s.roughness = .96; s.clearcoat = 0.; s.metal = 0.; s.emission = vec3(1., .22, .03) * pow(fire, 5.) * vColor.g * smoothstep(.55, .85, sfNoise(vOwn * 5. + vec3(0., -sfTime * .5, 0.))) * .3;
#endif
#ifdef SF_HEAT
  // the shell is hot all over and cools in minutes
  s.mirror = .03; s.sunWarm = 9.; s.heat = fire * (110. + 190. * n + 120. * open_);
#endif
}
`

/** bars on a roof, and a box on them: x -1 to 1 across it, y metres above it, z 0 to 1 along it */
function rack(box: boolean): THREE.BufferGeometry {
  const parts = [[-0.9, 0.05, 0.5, 0.05, 0.035, 1], [0.9, 0.05, 0.5, 0.05, 0.035, 1], [0, 0.09, 0.22, 1.9, 0.03, 0.035], [0, 0.09, 0.78, 1.9, 0.03, 0.035], ...(box ? [[0.25, 0.26, 0.5, 1, 0.3, 0.95]] : [])]
  const shapes = parts.map(([x, y, z, w, h, d]) => new THREE.BoxGeometry(w, h, d).translate(x!, y!, z!).toNonIndexed()), made = new THREE.BufferGeometry(), corners = parts.length * 36
  for (const [name, n] of [['position', 3], ['normal', 3], ['uv', 2]] as const) made.setAttribute(name, new THREE.BufferAttribute(new Float32Array(shapes.flatMap((g) => [...g.getAttribute(name).array].map((v) => (name === 'position' ? v / METRES : v)))), n))
  // neither paint nor glass: black plastic
  made.setAttribute('color', new THREE.BufferAttribute(new Float32Array(corners * 4).map((_, i) => (i % 4 === 3 ? 1 : 0)), 4)); made.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(corners).fill(90), 1))
  made.setIndex([...Array(corners).keys()])
  return made
}
/** the share of cars with bars on the roof; every sixth of them carries a box */
const RACKS: Partial<Record<VehicleKind, number>> = { hatchback: 0.12, sedan: 0.04, suv: 0.45, van: 0.3 }

interface Batch { meshes: THREE.Mesh<THREE.InstancedBufferGeometry>[]; data: Record<'aPlace' | 'aState' | 'aLook', THREE.InstancedBufferAttribute>; count: number; triangles: number }
type Levels = (Batch | null)[]
/** a kind of the simulation: the numbers of its models, how large it is, triangles of its levels */
interface Kind { models: number[]; height: number; radius: number; triangles: number[] }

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
  gl_FragColor = vec4(sfMode == 0 ? vec3(1., .93, .8) * light * mix(.03, .0016, smoothstep(.5, .9, sfNight)) * smoothstep(.2, .5, sfNight) / max(dot(there, vec3(.333)), 1e-6) : vec3(0.), 0.);
}`,
}

/** under a car and at its foot the ground sees no sky: darker than the shadow of the sun beside it. aSize: half its width and length */
const foot = {
  vertex: /* glsl */ `
attribute vec4 aPlace; attribute vec2 aSize; varying vec2 vAt; flat varying vec2 vHalf;
void main() {
  vHalf = aSize; vAt = vec2(position.x, position.y * 2. - 1.) * (aSize + .5); float c = cos(aPlace.w), s = sin(aPlace.w);
  gl_Position = projectionMatrix * viewMatrix * vec4(aPlace.xyz + vec3(vAt.x * c + vAt.y * s, .04, vAt.y * c - vAt.x * s), 1.);
}`,
  fragment: /* glsl */ `
varying vec2 vAt; flat varying vec2 vHalf;
void main() { vec2 q = abs(vAt) - vHalf + .35; float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .35; gl_FragColor = vec4(vec3(mix(.3, 1., smoothstep(-.16, .3, d))), 1.); }`,
}

export class Vehicles {
  readonly object = new THREE.Group()
  private readonly feet = new THREE.Mesh(new THREE.InstancedBufferGeometry(), announce(new THREE.ShaderMaterial({
    name: 'under cars', vertexShader: foot.vertex, fragmentShader: foot.fragment, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  })))
  private readonly places = new THREE.InstancedBufferAttribute(new Float32Array(4 * 512), 4)
  private readonly sizes = new THREE.InstancedBufferAttribute(new Float32Array(2 * 512), 2)
  private readonly beams = new THREE.Mesh(new THREE.InstancedBufferGeometry(), announce(new THREE.ShaderMaterial({
    name: 'headlamps', uniforms: { sfSh: shared.sfSh, sfSunColor: shared.sfSunColor, sfSunDir: shared.sfSunDir, sfMode: shared.sfMode, sfNight: shared.sfNight }, vertexShader: beam.vertex, fragmentShader: beam.fragment,
    transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  })))
  private readonly lamps = new THREE.InstancedBufferAttribute(new Float32Array(4 * 128), 4)
  /** the same for all models; on phones there is only one material, elsewhere one for each picture */
  private readonly numbers = {
    uWheel: { value: Array.from({ length: MODELS * 4 }, () => new THREE.Vector4()) }, uRoof: { value: Array.from({ length: MODELS }, () => new THREE.Vector4(0, 0, 0, -1)) },
    uSize: { value: Array.from({ length: MODELS }, () => new THREE.Vector4(1, 1, 1, 0)) }, uLayer: { value: new Float32Array(MODELS) }, /** x and z of the hinge of the left front door */ uHinge: { value: Array.from({ length: MODELS }, () => new THREE.Vector2()) },
  }
  private readonly picture: THREE.IUniform<THREE.Texture | null> = { value: null }
  private readonly wear: ReturnType<typeof surfaceMaterial>
  private models: Info[] = []
  /** by number of the model */
  private readonly bodies: Levels[] = []
  private readonly signs: (Levels | undefined)[] = []
  private readonly kinds: Kind[] = []
  private far!: Batch
  private racks: Batch[] = []
  /** by number of the model: the body whose left front door opens, for the car of the chase */
  private readonly doors: (Batch | undefined)[] = []
  private readonly batches: Batch[] = []
  private burnt = new Float32Array(0)
  private readonly budget: Budget
  /** until the models are here, two boxes stand for every car */
  private from = FROM.none
  /** level and size on the screen of every car in this picture */
  private scale = new Float32Array(0)
  private seen = new Uint8Array(0)

  private static ready: Vehicles | null = null
  private readonly options: Required<Options>
  private constructor(options: Options) {
    this.options = settled(options); this.budget = new Budget(BUDGET[this.options.phone ? 'phone' : 'computer']); this.wear = this.dress(this.picture)
  }

  /** makes the materials before any file is here, so that their shaders are built in the meantime; `load` keeps them */
  static early(options: Options): void { Vehicles.ready = new Vehicles(options) }

  /** Two boxes for every car are enough for the wide view. The rest is asked for when the first picture is drawn (`finish`); only a computer waits for it. */
  static async load(base: string, _city?: CityData, options: Options = {}): Promise<Vehicles> {
    const made = Vehicles.ready ?? new Vehicles(options); Vehicles.ready = null; made.base = base
    const { about, shapes } = await loadMeshes<{ models: Info[] }>(`${base}vehicles/cars_far.bin`, METRES)
    made.know(about.models, shapes.boxes!)
    if (!made.options.blocks) await made.finish()
    return made
  }

  private base = ''
  readonly finish = once('cars from near by', () => this.near())
  private async near(): Promise<void> {
    const { base, options: { phone, blocks }, models, bodies, signs } = this
    const [{ about: { hinges }, shapes }, finest, wear] = await Promise.all([
      loadMeshes<{ hinges: Record<string, [number, number]> }>(`${base}vehicles/cars.bin`, METRES), blocks ? null : loadMeshes(`${base}vehicles/cars_near.bin`, METRES),
      blocks ? loadBlocks(`${base}vehicles/pictures.bin`, { anisotropy: 2 }).then((t) => { this.picture.value = t; return null })
        : Promise.all(models.map(async (m) => (m.on === undefined ? this.dress({ value: await loadPicture(base + m.picture, { size: phone ? 512 : 0 }) }) : null))),
    ])
    models.forEach(({ name, on }, id) => {
      const own = [0, 1, 2, 3].map((level) => (level ? shapes : finest?.shapes)?.[`${name}/${level}`]), dress = wear?.[on ?? id] ?? this.wear, make = (thrower?: THREE.BufferGeometry): Levels => own.map((shape, level) => (shape ? this.batch(shape, dress, level < 2 ? thrower : undefined) : null))
      const hinge = hinges[name]
      if (hinge) { this.doors[id] = this.batch(shapes[`${name}/open`]!, dress); this.numbers.uHinge.value[id]!.set(...hinge) }
      if (on === undefined) bodies[id] = make(own[2]); else { bodies[id] = bodies[on]!; signs[id] = make() }
    })
    for (const { models: [id], triangles: t } of this.kinds) for (let level = 0; level < FAR; level++) t[level] = (bodies[id!]![level]?.triangles ?? 0) + (signs[id!]?.[level]?.triangles ?? 0)
    this.racks = [false, true].map((box) => this.batch(rack(box), this.wear)); this.from = blocks ? FROM.phone : FROM.computer
  }

  /** the material of cars with this picture */
  private dress(tCar: THREE.IUniform): ReturnType<typeof surfaceMaterial> {
    const { blocks } = this.options
    return surfaceMaterial({ name: 'cars', world: true, ...(blocks ? { defines: { BLOCKS: 1 } } : {}), uniforms: { tCar, ...this.numbers }, vertexHead, vertex, fragmentHead: `${HEAD} uniform mediump ${blocks ? 'sampler2DArray' : 'sampler2D'} tCar;`, surface })
  }

  /** the numbers of all models, and the boxes for the wide view */
  private know(models: Info[], box: THREE.BufferGeometry): void {
    const { uWheel, uRoof, uSize, uLayer } = this.numbers
    this.models = models; this.far = this.batch(box, this.wear, undefined, 256)
    models.forEach((m, id) => { m.wheels.forEach((w, i) => uWheel.value[id * 4 + i]!.set(...w)); uRoof.value[id]!.set(...m.roof); uSize.value[id]!.set(...m.size); uLayer.value[id] = m.layer })
    for (const kind of VEHICLES) {
      const own = models.flatMap((m, id) => (m.kind === kind ? [id] : [])), [width, height, length] = models[own[0]!]!.size
      this.kinds.push({ models: own, height, radius: Math.hypot(width, height, length) / 2, triangles: new Array<number>(FAR + 1).fill(this.far.triangles) })
    }
    const { beams, lamps } = this, card = new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0)
    beams.geometry.index = card.index; beams.geometry.setAttribute('position', card.getAttribute('position')); beams.geometry.setAttribute('aPlace', lamps.setUsage(THREE.DynamicDrawUsage)); beams.geometry.instanceCount = 0
    beams.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5); beams.frustumCulled = false; beams.visible = false; this.object.add(beams)
    const g = this.feet.geometry; g.index = card.index; g.setAttribute('position', card.getAttribute('position')); g.setAttribute('aPlace', this.places.setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aSize', this.sizes.setUsage(THREE.DynamicDrawUsage)); g.instanceCount = 0
    this.feet.frustumCulled = false; this.feet.visible = false; this.object.add(this.feet)
  }

  /** `thrower`: a simpler body that throws the shadow in place of this one */
  private batch(shape: THREE.BufferGeometry, { material, depth }: ReturnType<typeof surfaceMaterial>, thrower?: THREE.BufferGeometry, room = 16): Batch {
    const meshes = (thrower ? [shape, thrower] : [shape]).map((s, k) => {
      const mesh = new THREE.Mesh(many(s), material); mesh.name = 'cars'; mesh.frustumCulled = false; mesh.customDepthMaterial = depth; mesh.visible = false
      // the simpler body is drawn from the sun only (shadow.ts looks at layer 1)
      mesh.castShadow = k === 1 || !thrower; if (k === 1) mesh.layers.set(1)
      this.object.add(mesh)
      return mesh
    })
    const b: Batch = { meshes, data: {} as Batch['data'], count: 0, triangles: triangles(shape) }
    this.grow(b, room); this.batches.push(b)
    return b
  }

  private grow(b: Batch, room: number): void {
    for (const k of ['aPlace', 'aState', 'aLook'] as const) {
      const bytes = k === 'aLook', to = bytes ? new Uint8Array(room * 4) : new Float32Array(room * 4)
      if (b.data[k]) to.set(b.data[k].array as Float32Array)
      b.data[k] = new THREE.InstancedBufferAttribute(to, 4, bytes); b.data[k].setUsage(THREE.DynamicDrawUsage); for (const m of b.meshes) m.geometry.setAttribute(k, b.data[k])
    }
    // three keeps the number of instances of the first buffers it saw
    for (const m of b.meshes) (m.geometry as { _maxInstanceCount?: number })._maxInstanceCount = undefined
  }

  update(traffic: TrafficState, camera: THREE.PerspectiveCamera, pixelsPerMetre: (distance: number) => number, time = 0): void {
    void this.finish()
    const eye = camera.position, n = traffic.count, all = this.batches, { budget, from } = this
    if (this.scale.length < n) { const b = new Float32Array(traffic.x.length).fill(-1); b.set(this.burnt); this.burnt = b; this.scale = new Float32Array(b.length); this.seen = new Uint8Array(b.length) }
    for (const b of all) b.count = 0
    budget.clear()
    let feet = 0; const places = this.places.array, sizes = this.sizes.array, day = shared.sfMode.value === 0
    let lit = 0; const lamps = this.lamps.array, dark = shared.sfNight.value > 0.2 && shared.sfMode.value === 0
    for (let i = 0; i < n; i++) {
      const x = traffic.x[i]!, y = traffic.y[i]!, z = traffic.z[i]!, kind = this.kinds[traffic.kind[i]!]!, seen = needed(x, y + kind.height / 2, z, kind.radius)
      if (!traffic.wrecked[i]) this.burnt[i] = -1; else if (this.burnt[i]! < 0) this.burnt[i] = time
      this.seen[i] = seen
      if (!seen) continue
      const scale = this.scale[i] = pixelsPerMetre(Math.hypot(x - eye.x, y - eye.y, z - eye.z))
      budget.count(scale, from, kind.triangles, seen === 1 ? 2 : 0)
    }
    const stretch = budget.stretch()
    for (let i = 0; i < n; i++) {
      const seen = this.seen[i]!
      if (!seen) continue
      const kind = this.kinds[traffic.kind[i]!]!, scale = this.scale[i]! / stretch
      let level = seen === 1 ? 2 : 0
      while (level < FAR && scale < from[level]!) level++
      if (dark && lit < 128 && traffic.speed[i]! > 0.05 && !traffic.wrecked[i]) { const k = lit++ * 4; lamps[k] = traffic.x[i]!; lamps[k + 1] = traffic.y[i]!; lamps[k + 2] = traffic.z[i]!; lamps[k + 3] = traffic.heading[i]! }
      // the car of the chase is always the first of its kind: that one has a door
      const door = traffic.door?.[i] ?? -1, id = kind.models[level > 1 || door >= 0 ? 0 : Math.floor(((i * 0.754877) % 1) * kind.models.length)]!, sign = this.signs[id]?.[level]
      this.put(level === FAR ? this.far : (door > 0 && this.doors[id]) || this.bodies[id]![level]!, traffic, i, id, time)
      if (day && level < 3 && feet < 512 && seen !== 1) { const k = feet++ * 4, [w, , l] = this.models[id]!.size; places[k] = traffic.x[i]!; places[k + 1] = traffic.y[i]!; places[k + 2] = traffic.z[i]!; places[k + 3] = traffic.heading[i]!; sizes[k / 2] = w / 2; sizes[k / 2 + 1] = l / 2 }
      if (sign) this.put(sign, traffic, i, id, time)
      const bars = (i * 0.5497) % 1, share = RACKS[this.models[id]!.kind] ?? 0
      if (level < 2 && bars < share && !traffic.wrecked[i] && this.racks.length) this.put(this.racks[bars < share / 6 ? 1 : 0]!, traffic, i, id, time)
    }
    this.feet.visible = feet > 0; this.feet.geometry.instanceCount = feet
    if (feet) for (const a of [this.places, this.sizes]) { a.clearUpdateRanges(); a.addUpdateRange(0, feet * a.itemSize); a.needsUpdate = true }
    this.beams.visible = lit > 0; this.beams.geometry.instanceCount = lit
    if (lit) { this.lamps.clearUpdateRanges(); this.lamps.addUpdateRange(0, lit * 4); this.lamps.needsUpdate = true }
    for (const b of all) {
      for (const m of b.meshes) { m.visible = b.count > 0; m.geometry.instanceCount = b.count }
      if (b.count) for (const a of Object.values(b.data)) { a.clearUpdateRanges(); a.addUpdateRange(0, b.count * 4); a.needsUpdate = true }
    }
  }

  /** car i of the traffic as one more instance of a batch */
  private put(b: Batch, traffic: TrafficState, i: number, model: number, time: number): void {
    if (b.count >= b.data.aPlace.count) this.grow(b, b.data.aPlace.count * 2)
    const k = b.count++ * 4, place = b.data.aPlace.array, state = b.data.aState.array, look = b.data.aLook.array, colour = traffic.colour[i]!
    place[k] = traffic.x[i]!; place[k + 1] = traffic.y[i]!; place[k + 2] = traffic.z[i]!; place[k + 3] = traffic.heading[i]!
    state[k] = traffic.steer[i]!; state[k + 1] = (traffic.roll[i]! % 6.2831853) + Math.round(Math.max(traffic.door?.[i] ?? 0, 0) * TURNS) * 6.2831853; state[k + 2] = this.burnt[i]! < 0 ? traffic.heat[i]! : -1 - Math.exp((this.burnt[i]! - time) / 70)
    state[k + 3] = (traffic.braking[i] ? 1 : 0) + (traffic.speed[i]! > 0.05 || traffic.heat[i]! > 0.9 ? 2 : 0) + 4 * model
    look[k] = colour >> 16; look[k + 1] = (colour >> 8) & 255; look[k + 2] = colour & 255; look[k + 3] = ((i * 0.61803399) % 1) * 255
  }
}
