/**
 * All trees, bushes and hedges. Close by they are leaf cards on branches. From some distance on each tree is one flat card with a picture of the same tree,
 * taken from 18 directions and from above (tools/models/trees_far.py): the pictures hold how much light finds its way to a leaf, matter and direction, not
 * colours, so the light of the hour falls on them as on everything else. All far trees are one call. Zooming, one form melts into the other.
 */
import * as THREE from 'three'
import type { CityData } from '../../contracts.ts'
import { loadBlocks, loadFlat } from '../../load/blocks.ts'
import { shared, surfaceMaterial } from '../surface.ts'
import { Field, PLACE, type Level } from './field.ts'
import { loadMeshes, loadPicture, once, settled, type Options } from './files.ts'

interface Species {
  /** its green against that of the middle crown, for trees whose colour the map does not know */
  tint: [number, number, number]
  /** how much light shines through a leaf */
  through: number
  /** lighter or darker than its colour says: what the survey measured has more or less of the gaps in it */
  lift?: number
  /** from this chance on a tree is brown */
  dead?: number
  /** a ball around it at scale 1: height of the middle, radius; and the crown: height of its top, half its width */
  middle: number; radius: number; top: number; wide: number
}
const SPECIES: Record<string, Species> = {
  date_palm: { tint: [1.06, 1, 1.05], through: 0.25, dead: 0.97, middle: 5.5, radius: 6.8, top: 10.5, wide: 4 },
  washington_palm: { tint: [1, 1.02, 0.85], through: 0.25, dead: 0.97, middle: 7, radius: 7.8, top: 13.6, wide: 2 },
  ficus: { tint: [0.72, 0.8, 0.72], through: 0.25, lift: 1.08, middle: 4.2, radius: 6.2, top: 8.4, wide: 3.7 },
  broadleaf: { tint: [1.02, 1.04, 0.85], through: 0.4, lift: 0.95, middle: 4.2, radius: 5.9, top: 8, wide: 3.3 },
  cypress: { tint: [0.6, 0.66, 0.6], through: 0.15, middle: 5.4, radius: 5.8, top: 10.6, wide: 1.2 },
  olive: { tint: [1.35, 1.3, 1.5], through: 0.3, middle: 2.7, radius: 3.9, top: 5.2, wide: 2.5 },
  bush: { tint: [1.02, 1.02, 0.9], through: 0.3, lift: 1.1, middle: 0.7, radius: 1.5, top: 1.4, wide: 1 },
  hedge: { tint: [0.92, 1, 0.8], through: 0.25, middle: 0.65, radius: 1.3, top: 1.3, wide: 0.9 },
  eucalyptus: { tint: [1.12, 1.08, 1.2], through: 0.35, lift: 0.8, middle: 6.2, radius: 7.6, top: 12.2, wide: 3.6 },
  sycamore: { tint: [0.95, 1.02, 0.85], through: 0.35, middle: 4.2, radius: 7, top: 8.3, wide: 4.8 },
  pine: { tint: [0.8, 0.86, 0.72], through: 0.2, lift: 0.82, middle: 5, radius: 6.2, top: 9.6, wide: 3.2 },
  bougainvillea: { tint: [1, 1.05, 0.85], through: 0.45, middle: 1.05, radius: 2, top: 2.1, wide: 1.5 },
}
/**
 * Linear colour of the lightest leaves in the middle crown, set so that crowns seen from above come out as the survey measured them, and that measured colour
 * (sRGB, through the haze of its picture): others are a share of it
 */
const GREEN = [0.58, 0.63, 0.46], MIDDLE = [98, 106, 81], HAZE = 0.02
/** the camera makes dark things darker and light ones lighter: taken back a little within the crowns (LIGHT in trees_far.py), and between them */
const LIGHT = 1.15, APART = 0.7
/** what is left of the colour of leaves when one looks at a crown from the side */
const SLANT = [0.9, 0.82, 0.78]
const BUDGET = { phone: 150_000, computer: 320_000 }
/** pixels a metre: many leaf cards from the first on (sooner on a computer), few from the second, below that the picture down to the third; low things later */
const FROM = { phone: [20, 7.5, 0], computer: [14, 7.5, 0] }, FROM_LOW = [34, 12, 0.45]
/** places in the files are parts of so many metres; the pictures from far: directions round the tree, heights of the camera in degrees (AZ, EL in trees_far.py) */
const METRES = 16, VIEWS = 9, HEIGHTS = [36, 57] as const
/** at most so many shapes */
const SHAPES = 28
/** far.json: the size of the picture with both pages and the margin in dots; how light each shape is, seen from above in the sun; for each shape three strips (both heights, from above): half its width, lowest and highest point in metres, then left, top, width and height of the first picture in dots */
interface Far { page: [number, number]; edge: number; light: Record<string, number>; shapes: Record<string, [half: number, low: number, high: number, left: number, top: number, width: number, height: number][]> }

/** vGreen: colour of its leaves; vOwn: chance, species, share of the dots that this level draws (below 0: all but that share) */
const HEAD = 'varying vec3 vCrown; flat varying vec3 vGreen, vOwn;'
const linear = (v: number): number => ((v / 255 + 0.055) / 1.055) ** 2.4
const glsl = (v: number[]): string => `vec3(${v.map((x) => x.toFixed(5)).join(', ')})`
const COMMON = /* glsl */ `
int kind = int(floor(aLook.z + .5)), species = int(uSpecies[kind].x + .5); vec4 chance = fract(aLook.y * vec4(1., 17.31, 53.7, 131.3));
// no two are alike: turned, mirrored, a little wider one way than the other
vec3 grow = aLook.x * vec3(.94 + .12 * chance.y, .92 + .16 * chance.z, .94 + .12 * chance.w); float flip = fract(aLook.y * 97.3) < .5 ? -1. : 1.;
vOwn = vec3(chance.x, float(species), (aLook.z - float(kind)) / .49);
// its colour as the survey saw it, against the middle crown; unknown: that of its species, and chance
vec3 seen = vec3(floor(aLook.w / 65536.), mod(floor(aLook.w / 256.), 256.), mod(aLook.w, 256.)) / 255.;
vGreen = aLook.w > .5 ? pow(clamp((pow((seen + .055) / 1.055, vec3(2.4)) - ${HAZE}) / (${glsl(MIDDLE.map(linear))} - ${HAZE}), .3, 2.6), vec3(${APART})) : uTint[species] * (.82 + .36 * chance.y) * mix(vec3(.94, .98, 1.08), vec3(1.1, 1.02, .86), chance.w);
vGreen *= ${glsl(GREEN)} * uSpecies[kind].y; if (chance.z > uTrait[species].y) vGreen = vec3(-1.);
`
const vertexHead = `${PLACE} uniform vec2 uSpecies[${SHAPES}]; uniform vec3 uTint[12]; uniform vec2 uTrait[12]; ${HEAD}`
const near = /* glsl */ `
P *= ${METRES}.;
${COMMON}
P.x *= flip; N.x *= flip; vCrown = P; P *= grow;
// the whole crown leans with the wind, the leaves tremble
float t = sfTime, phase = aLook.y * 60.; float reach = color.g * (.35 + .08 * min(P.y, 12.));
P.xz += vec2(sin(t * 1.13 + phase) + .5 * sin(t * 2.31 + phase * 1.7), .6 * sin(t * 1.47 + phase * 1.3)) * .028 * reach;
P.y += sin(t * 5.1 + dot(vCrown, vec3(4.1, 2.3, 3.7)) + phase) * .012 * color.g;
P = turned(P) + aPlace.xyz; N = turned(N);
// the shadow is thrown from behind the crown: what shade there is between its own leaves is in them already
if (projectionMatrix[3][3] > .5) P -= uSun * uBody[species].y * aLook.x * 1.1;
`
const far = /* glsl */ `
${COMMON}
vCrown = P; bool fromSun = projectionMatrix[3][3] > .5; vec3 base = aPlace.xyz, body = uBody[species];
// towards the camera; in the shadow map the camera is the sun
vec3 to = fromSun ? uSun : normalize(cameraPosition - base), right = normalize(vec3(to.z, 0., -to.x)), up = cross(to, right);
int high = to.y > .93 ? 2 : to.y > .73 + .06 * (chance.x - .5) ? 1 : 0; vec3 size = uSize[kind * 3 + high]; vec4 cell = uCell[kind * 3 + high]; vec2 inner = cell.zw - 2. * uEdge; vView = vec4(cell.xy + uEdge, 0., 0.); vRound = vec2(0.); vMelt = 0.;
float c = cos(aPlace.w), s = sin(aPlace.w); vec2 own = vec2(to.x * c - to.z * s, to.z * c + to.x * s); own.x *= flip;
if (high == 2) { // from above there is one picture, and it is turned in its plane
  vRound = vec2(position.x, position.y * 2. - 1.); vec2 w = right.xz * vRound.x - normalize(to.xz) * vRound.y, o = vec2(w.x * c - w.y * s, w.y * c + w.x * s); o.x *= flip;
  vView.xy += (vec2(o.x, o.y) * .5 + .5) * inner; vView.zw = vView.xy; P = base + (right * vRound.x + up * vRound.y) * size.x * grow.x + up * body.z * up.y * grow.y;
  vRight = turned(vec3(flip, 0., 0.)); vUp = turned(vec3(0., 0., -1.)); vTo = vec3(0., 1., 0.);
} else {
  float sine = high == 1 ? SIN1 : SIN0, cosine = high == 1 ? COS1 : COS0, turn = atan(own.x, own.y) / 6.2831853 * VIEWS, k = floor(turn);
  // one view is shown, near the border to the next one they melt into each other
  vView = vView.xyxy + vec4(vec2(position.x * flip * .5 + .5, 1. - position.y) * inner, vec2(position.x * flip * .5 + .5, 1. - position.y) * inner) + vec4(mod(k, VIEWS) * cell.z, 0., mod(k + 1., VIEWS) * cell.z, 0.); vMelt = smoothstep(.38, .62, turn - k);
  vec2 side = vec2(right.x * c - right.z * s, right.z * c + right.x * s); float wide = length(side * grow.xz), tall = (body.x * up.y * grow.y + 2. * body.y * to.y * grow.x) / (body.x * cosine + 2. * body.y * sine);
  P = base + right * position.x * size.x * wide + up * mix(size.y, size.z, position.y) * tall; vRight = right * flip; vUp = up; vTo = to;
}
// the card stands in front of the crown for the camera and behind it for the sun: a tree must not shade its own picture
P += to * (fromSun ? body.z * to.y - 1.1 * body.y : mix(.5 * body.y, .92 * body.x * to.y, high == 2 ? 1. : position.y)) * aLook.x;
N = normalize(vec3(0., 1., 0.) + .25 * to);
`
const FADE = /* glsl */ `
float dots = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(.06711056, .00583715)))); if (vOwn.z > 0. ? dots >= vOwn.z : dots < -vOwn.z) discard;
`
/** what a point of a tree is made of, close by from leaf and corners, far away from the pictures: `bright`, how much light it gets; `matter` as in the pictures */
const NEAR_LEAF = /* glsl */ `
${FADE}
#ifdef BLOCKS
vec3 d = texture(tLeaf, vec3(vUv, 0.), -.35).rgb;
#else
vec3 d = texture(tLeaf, vUv).rgb;
#endif
s.alpha = vColor.a > .6 ? d.g : 1.;
float bright = 1.5 * pow(sqrt(.3 + .733 * clamp(d.r + (vColor.b - .5) * .6, 0., 1.1)) * vColor.r * 1.6, ${LIGHT}), matter = vColor.a < .4 ? .06 : vColor.a > .6 && vColor.a < .9 ? .3 : .5 + .5 * clamp(d.b * .6 + vColor.b * .3, 0., 1.);
// each leaf looks its own way: seen from far this is only a little roughness
s.normal = normalize(vNormal + .5 * (vec3(sfHash(floor(vCrown * 9.)), sfHash(floor(vCrown.zxy * 9.) + 5.), sfHash(floor(vCrown.yzx * 9.) + 9.)) - .5));
`
const FAR_LEAF = /* glsl */ `
${FADE}
vec2 at = vView.xy, next = vView.zw, page = vec2(textureSize(tFar, 0)); const vec2 below = vec2(0., .5);
float level = clamp(log2(max(length(dFdx(at) * page), length(dFdy(at) * page)) + 1e-6), 0., 2.4);
vec3 a = textureLod(tFar, at, level).rgb, b = textureLod(tFar, at + below, level).rgb;
if (vMelt > .01) { vec3 a2 = textureLod(tFar, next, level).rgb, b2 = textureLod(tFar, next + below, level).rgb; float w = vMelt * b2.g / max(vMelt * b2.g + (1. - vMelt) * b.g, 1e-3); a = mix(a, a2, w); b = vec3(mix(b.r, b2.r, w), mix(b.g, b2.g, vMelt), mix(b.b, b2.b, w)); }
s.alpha = dot(vRound, vRound) > 1. ? 0. : b.g; float bright = 1.5 * pow((a.r + a.g) * .5, ${LIGHT}), matter = a.b;
vec2 e = b.rb * 2. - 1.; s.normal = normalize(vRight * e.x + vUp * e.y + vTo * sqrt(max(1. - dot(e, e), .04)));
`
const LEAF = /* glsl */ `
int species = int(vOwn.y + .5); bool wood = matter < .18, dry = matter < .42 && !wood;
// the gaps between the branches of real crowns are not as dark as those of ours: measured at one to four metres on two real pictures from the air
bright = .08 + .86 * bright;
vec3 leaf = vGreen * (1. + smoothstep(.72, .95, matter) * vec3(.6, .45, .1));
// a palm whose heart has died is brown
if (vGreen.x < 0.) leaf = vec3(.27, .185, .1);
if (wood) leaf = mix(vec3(.2, .16, .12), vec3(.24, .2, .165), vOwn.x);
else if (dry) leaf = species == 11 ? (vOwn.x < .62 ? vec3(.5, .035, .22) : vOwn.x < .8 ? vec3(.6, .12, .03) : vOwn.x < .92 ? vec3(.34, .04, .3) : vec3(.7, .66, .6)) : vec3(.3, .2, .11);
// From straight above one sees the leaves that lie in the sun, slantwise more and more of those that hang in the shade of others: darker, and hardly green any more.
// Measured on the same park in a real picture from the air, 42 degrees down, against what came out here. And within a crown no two branches have quite the same green
if (!wood) {
  float steep = smoothstep(.85, .99, normalize(cameraPosition - vWorld).y); vec3 q = vCrown * 1.15 + vOwn.x * 40.; float warm = sfNoise(q) * .6 + sfNoise(q * 3.7 + 7.) * .4;
  leaf *= mix(vec3(${SLANT.join()}), vec3(1.), steep) * mix(vec3(.84, .98, 1.1), vec3(1.16, 1.04, .8), smoothstep(.25, .75, warm));
}
s.albedo = leaf * bright; s.ao = min(bright * 2.2, 1.1);
#ifndef SF_HEAT
// a mirror of the sky would lie over the crowns like a blue veil: leaves look every way
s.roughness = 1.; s.translucency = wood ? 0. : uTrait[species].x;
#endif
#ifdef SF_HEAT
// by day leaves drink and stay cooler than the air, most of all in the shade; on a clear night they are a little colder than the air, warmer than grass and colder than roads and walls. Wood keeps a little of the day
s.heat = wood ? -.5 - .9 * sfNight : mix(-2.9 + .9 * bright, -1. + .5 * bright, sfNight); s.sunWarm = wood ? 6. : 3.; s.mirror = .015;
#endif
`
/** every species comes in several shapes; the pictures say which */
const all = Object.values(SPECIES), names = Object.keys(SPECIES)

export class Trees {
  readonly object = new THREE.Group()
  private field!: Field
  /** so many trees of the city stand here already */
  private known = 0
  /** by number of the shape: its name and species; by species: its first shape, and how many it has */
  private shapes: { name: string; species: Species }[] = []
  private readonly first: [number, number][] = []
  private readonly tLeaf: THREE.IUniform<THREE.Texture | null> = { value: null }
  private readonly tFar: THREE.IUniform<THREE.Texture | null> = { value: null }
  private readonly numbers = {
    /** by shape: its species, and what makes a dense crown as light as the middle one: how dark it really is, its colour says */
    uSpecies: { value: Array.from({ length: SHAPES }, () => new THREE.Vector2(0, 1)) }, uTint: { value: all.map((s) => new THREE.Vector3(...s.tint)) }, uTrait: { value: all.map((s) => new THREE.Vector2(s.through, s.dead ?? 2)) }, uSun: shared.sfSunDir,
    /** top of the crown, half its width, height of its middle */
    uBody: { value: all.map((s) => new THREE.Vector3(s.top, s.wide, (s.top + Math.max(s.top - 2 * s.wide, 0)) / 2)) },
  }
  private readonly places = { uSize: { value: Array.from({ length: SHAPES * 3 }, () => new THREE.Vector3()) }, uCell: { value: Array.from({ length: SHAPES * 3 }, () => new THREE.Vector4()) }, uEdge: { value: new THREE.Vector2() } }
  private readonly close: ReturnType<typeof surfaceMaterial>
  private readonly wide: ReturnType<typeof surfaceMaterial>

  private static ready: Trees | null = null
  private readonly options: Required<Options>
  private constructor(options: Options) {
    this.options = settled(options)
    const { tLeaf, tFar, numbers, places, options: { blocks } } = this, traits = 'uniform vec2 uTrait[12];', of = (f: (a: number) => number, i: 0 | 1): string => f(THREE.MathUtils.degToRad(HEIGHTS[i])).toFixed(5)
    this.close = surfaceMaterial({ name: 'trees', world: true, cutout: 0.42, ...(blocks ? { defines: { BLOCKS: 1 } } : {}), uniforms: { tLeaf, ...numbers }, vertexHead: `${vertexHead} uniform float sfTime; uniform vec3 uSun, uBody[12];`, vertex: near, fragmentHead: `${HEAD} ${traits} uniform mediump ${blocks ? 'sampler2DArray' : 'sampler2D'} tLeaf;`, surface: NEAR_LEAF + LEAF })
    // both sides of a leaf are lit like the crown it belongs to, so its normal must not be turned round
    this.close.material.side = THREE.DoubleSide
    const FAR_HEAD = 'varying vec4 vView; varying float vMelt; varying vec2 vRound; varying vec3 vRight, vUp, vTo;'
    this.wide = surfaceMaterial({
      name: 'far trees', world: true, cutout: 0.42, defines: { VIEWS: VIEWS.toFixed(1), SIN0: of(Math.sin, 0), SIN1: of(Math.sin, 1), COS0: of(Math.cos, 0), COS1: of(Math.cos, 1) }, uniforms: { tFar, ...numbers, ...places },
      vertexHead: `${vertexHead} ${FAR_HEAD} uniform vec3 uSun, uBody[12], uSize[${SHAPES * 3}]; uniform vec4 uCell[${SHAPES * 3}]; uniform vec2 uEdge;`, vertex: far, fragmentHead: `${HEAD} ${FAR_HEAD} ${traits} uniform mediump sampler2D tFar;`, surface: FAR_LEAF + LEAF,
    })
  }

  /** makes the materials before any file is here, so that their shaders are built in the meantime; `load` keeps them */
  static early(options: Options): void { Trees.ready = new Trees(options) }

  /** What the wide view needs. The rest is asked for when the first picture is drawn (`finish`); only a computer waits for it. */
  static async load(base: string, city: CityData, options: Options = {}): Promise<Trees> {
    const made = Trees.ready ?? new Trees(options), { phone, blocks } = made.options; Trees.ready = null; made.base = base
    const [{ page: [w, h], edge, shapes, light }, picture] = await Promise.all([
      fetch(`${base}trees/far.json`).then((r) => { if (!r.ok) throw new Error(`far.json: ${r.status}`); return r.json() as Promise<Far> }), blocks ? loadFlat(`${base}trees/far.bin`, { wrap: THREE.ClampToEdgeWrapping }) : loadPicture(`${base}trees/far.webp`, { linear: true }),
    ]), { uSize, uCell, uEdge } = made.places
    made.tFar.value = picture; uEdge.value.set(edge / w, edge / h)
    for (const [name, strips] of Object.entries(shapes)) {
      const i = made.shapes.length, kind = name.slice(0, name.lastIndexOf('_')), k = names.indexOf(kind), first = made.first[k] ??= [i, 0]
      if (k < 0 || i >= SHAPES) throw new Error(`${name}: no such tree`)
      first[1]++; made.shapes.push({ name, species: all[k]! }); made.numbers.uSpecies.value[i]!.set(k, (0.2 / light[name]!) * (all[k]!.lift ?? 1))
      strips.forEach(([half, low, high, left, top, width, height], j) => { uSize.value[i * 3 + j]!.set(half, low, high); uCell.value[i * 3 + j]!.set(left / w, top / h, width / w, height / h) })
    }
    const card = new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0), flat: Level = { geometry: card, ...made.wide }; card.setAttribute('color', new THREE.BufferAttribute(new Float32Array(16).fill(1), 4))
    made.field = new Field(made.shapes.map(({ species: s }) => ({ levels: [null, null, flat], from: [Infinity, Infinity, made.from(s)[2]!], middle: s.middle, radius: s.radius, group: s.top < 3 ? 1 : 0 })), phone ? BUDGET.phone : BUDGET.computer, 'trees', true)
    made.object.add(made.field.object); made.grow(city)
    if (!blocks) await made.finish()
    return made
  }

  private from(s: Species): number[] { return s.top < 3 ? FROM_LOW : FROM[this.options.phone ? 'phone' : 'computer'] }

  private base = ''
  /** what is only seen from near by: leaf cards, few of them, then many */
  readonly finish = once('trees from near by', () => this.near())
  private async near(): Promise<void> {
    const { base, options: { phone, blocks }, field, close } = this
    const [{ shapes: made }, leaves] = await Promise.all([loadMeshes(`${base}trees/trees.bin`, METRES), blocks ? loadBlocks(`${base}trees/leaves.bin`, { anisotropy: 2 }) : loadPicture(`${base}trees/leaves.webp`, { linear: true, size: phone ? 512 : 0 })])
    this.tLeaf.value = leaves
    this.shapes.forEach(({ name, species }, i) => {
      const from = this.from(species), simple: Level = { geometry: made[`${name}_1`]!, ...close, order: 1 }
      field.bring(i, 1, simple, from[1]!); field.bring(i, 0, { geometry: made[`${name}_0`]!, ...close, order: 1, thrower: simple.geometry }, from[0]!)
    })
  }

  /** the trees that have come to the end of the list since the last time */
  grow(city: CityData): void {
    const from = this.known, count = this.known = city.trees.length, things = new Float32Array((count - from) * 8), species = city.species.map((s) => this.first[names.indexOf(s)] ?? this.first[names.indexOf('broadleaf')]!)
    for (let i = from; i < count; i++) {
      const t = city.trees[i]! as number[], seed = (i * 0.61803399) % 1, o = (i - from) * 8, [first, many] = species[t[2]!]!
      // a map that knows the colour of a crown knows its width too
      const colour = t[5] ?? -1, scale = t[3]! * (colour < 0 ? 0.7 + 0.36 * ((i * 0.75487767) % 1) : 1)
      things[o] = t[0]!; things[o + 1] = 0.12; things[o + 2] = t[1]!; things[o + 3] = t[4]!; things[o + 4] = scale; things[o + 5] = seed; things[o + 6] = first + Math.floor(((i * 0.7548777) % 1) * many); things[o + 7] = Math.max(colour, 0)
    }
    this.field.add(things)
  }

  /** the wind comes from `sfTime`, which all materials share */
  update(camera: THREE.PerspectiveCamera, pixelsPerMetre: (distance: number) => number, time?: number): void {
    void this.finish()
    this.field.update(camera, pixelsPerMetre, time)
  }
}
