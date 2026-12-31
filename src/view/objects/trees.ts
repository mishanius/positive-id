/**
 * All trees, bushes and hedges. Close by they are leaf cards on branches. From some distance on each tree is one flat card with a picture of the same tree,
 * taken from 18 directions (tools/models/trees_far.py): the pictures hold tone, shade, matter and direction of the surface, not colours, so the light of
 * the hour falls on them as on everything else. All far trees are one call.
 */
import * as THREE from 'three'
import type { CityData } from '../../contracts.ts'
import { loadBlocks } from '../../load/blocks.ts'
import { surfaceMaterial } from '../surface.ts'
import { Field, PLACE, type Level, type Model } from './field.ts'
import { loadMeshes, loadPicture, type Options } from './files.ts'

type Rgb = [number, number, number]
interface Species {
  /** linear colours of a leaf in deep shade, in light, and young or old */
  dark: Rgb; light: Rgb; young: Rgb
  /** how much light shines through, roughness of a leaf, how far single trees differ in green */
  through: number; gloss: number; mood: number
  /** from this chance on a tree is brown, under this one it flowers */
  dead?: number; flower?: number
  /** a ball around it at scale 1: height of the middle, radius; and the crown: height of its top, half its width */
  middle: number; radius: number; top: number; wide: number
}
const SPECIES: Record<string, Species> = {
  date_palm: { dark: [0.02, 0.031, 0.017], light: [0.1, 0.126, 0.066], young: [0.14, 0.135, 0.058], through: 0.2, gloss: 0.5, mood: 0.5, dead: 0.95, middle: 5.5, radius: 6.8, top: 10.5, wide: 4 },
  washington_palm: { dark: [0.018, 0.031, 0.012], light: [0.09, 0.126, 0.042], young: [0.14, 0.14, 0.048], through: 0.25, gloss: 0.5, mood: 0.6, dead: 0.96, middle: 7, radius: 7.6, top: 13.3, wide: 2 },
  ficus: { dark: [0.01, 0.018, 0.007], light: [0.056, 0.09, 0.027], young: [0.105, 0.126, 0.032], through: 0.2, gloss: 0.42, mood: 0.55, middle: 4.2, radius: 5.8, top: 8.2, wide: 3.7 },
  broadleaf: { dark: [0.017, 0.029, 0.01], light: [0.082, 0.122, 0.033], young: [0.14, 0.145, 0.033], through: 0.35, gloss: 0.6, mood: 1, middle: 4.2, radius: 5.6, top: 8, wide: 3.5 },
  cypress: { dark: [0.009, 0.016, 0.008], light: [0.04, 0.06, 0.027], young: [0.063, 0.073, 0.032], through: 0.12, gloss: 0.7, mood: 0.4, middle: 5.4, radius: 5.8, top: 10.6, wide: 1 },
  olive: { dark: [0.026, 0.032, 0.021], light: [0.12, 0.138, 0.094], young: [0.16, 0.168, 0.12], through: 0.25, gloss: 0.55, mood: 0.5, middle: 2.7, radius: 3.8, top: 5.2, wide: 2.5 },
  bush: { dark: [0.016, 0.027, 0.009], light: [0.078, 0.115, 0.033], young: [0.12, 0.13, 0.042], through: 0.25, gloss: 0.6, mood: 0.9, flower: 0.22, middle: 0.7, radius: 1.3, top: 1.3, wide: 1 },
  hedge: { dark: [0.014, 0.025, 0.009], light: [0.072, 0.108, 0.031], young: [0.11, 0.12, 0.036], through: 0.2, gloss: 0.55, mood: 0.5, middle: 0.65, radius: 1.3, top: 1.3, wide: 0.9 },
}
const BUDGET = { phone: 150_000, computer: 320_000 }
/** pixels a metre: single leaves from the first on (sooner on a computer), simple cards from the second, below that the picture; low things later */
const FROM = { phone: [20, 8.5, 0], computer: [14, 8.5, 0] }, FROM_LOW = [38, 14, 0.45]
/** places in the files are parts of so many metres; the pictures from far: directions round the tree, heights of the camera in degrees (AZ, EL in trees_far.py) */
const METRES = 16, VIEWS = 9, HEIGHTS = [36, 57] as const
/** what trees.bin says about the pictures: page and margin in dots; for each shape and height half its width, lowest and highest point in metres, then left, top, width and height of its first picture in dots */
interface Far { page: [number, number]; edge: number; shapes: Record<string, [half: number, low: number, high: number, left: number, top: number, width: number, height: number][]> }

const HEAD = 'varying vec4 vTint; varying vec3 vCrown; varying float vKind;'
const COMMON = /* glsl */ `
vTint = fract(aLook.y * vec4(1., 17.31, 53.7, 131.3)); vCrown = P; vKind = aLook.z;
// no two are alike: wider one way than the other, high or flat
vec3 grow = aLook.x * vec3(.86 + .28 * vTint.y, .86 + .3 * vTint.z, .86 + .28 * vTint.w);
`
const near = /* glsl */ `
P *= ${METRES}.;
${COMMON}
P *= grow;
// the whole crown leans with the wind, the leaves tremble
float t = sfTime, phase = aLook.y * 60.; float reach = color.g * (.35 + .08 * min(P.y, 12.));
P.xz += vec2(sin(t * 1.13 + phase) + .5 * sin(t * 2.31 + phase * 1.7), .6 * sin(t * 1.47 + phase * 1.3)) * .028 * reach;
P.y += sin(t * 5.1 + dot(vCrown, vec3(4.1, 2.3, 3.7)) + phase) * .012 * color.g;
P = turned(P) + aPlace.xyz; N = turned(N);
`
const far = /* glsl */ `
${COMMON}
int kind = int(vKind + .5); bool fromSun = projectionMatrix[3][3] > .5; vec3 base = aPlace.xyz, body = uBody[kind];
// towards the camera; in the shadow map the camera is the sun
vec3 to = fromSun ? vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]) : normalize(cameraPosition - base);
int high = to.y > .73 ? 1 : 0; vec3 size = uSize[kind * 2 + high]; float sine = high == 1 ? SIN1 : SIN0, cosine = high == 1 ? COS1 : COS0;
vec3 right = normalize(vec3(to.z, 0., -to.x)), up = cross(to, right);
float c = cos(aPlace.w), s = sin(aPlace.w); vec2 own = vec2(to.x * c - to.z * s, to.z * c + to.x * s), side = vec2(right.x * c - right.z * s, right.z * c + right.x * s);
float turn = atan(own.x, own.y) / 6.2831853 * VIEWS, k = floor(turn);
// one view is shown, near the border to the next one they melt into each other
vec4 cell = uCell[kind * 2 + high]; vec2 dot_ = cell.xy + uEdge + vec2(position.x * .5 + .5, 1. - position.y) * (cell.zw - 2. * uEdge);
vView = vec4(dot_ + vec2(mod(k, VIEWS) * cell.z, 0.), dot_ + vec2(mod(k + 1., VIEWS) * cell.z, 0.)); vMelt = smoothstep(.38, .62, turn - k);
float wide = length(side * grow.xz), tall = (body.x * up.y * grow.y + 2. * body.y * to.y * grow.x) / (body.x * cosine + 2. * body.y * sine);
P = base + right * position.x * size.x * wide + up * mix(size.y, size.z, position.y) * tall;
// the card stands in front of the crown for the camera and behind it for the sun: a tree must not shade its own picture
P += to * (fromSun ? body.z * to.y - 1.1 * body.y : mix(.5 * body.y, .92 * body.x * to.y, position.y)) * aLook.x;
vRight = right; vUp = up; vTo = to; N = normalize(vec3(0., 1., 0.) + .25 * to);
`
/** what a point of a tree is made of, close by from leaf and corners, far away from the pictures */
const NEAR_LEAF = /* glsl */ `
vec3 d = texture(tLeaf, LEAF_AT(vUv)).rgb; float matter = vColor.a, shade = vColor.r;
s.alpha = matter > .6 ? d.g : 1.;
float tone = clamp(d.r * mix(.62, 1.3, vColor.b), 0., 1.2), young = smoothstep(.45, .95, d.b * .6 + vColor.b * .55);
bool wood = matter < .4, dry = matter > .6 && matter < .9;
// each leaf looks its own way: seen from far this is only a little roughness
s.normal = normalize(vNormal + .55 * (vec3(sfHash(floor(vCrown * 9.)), sfHash(floor(vCrown.zxy * 9.) + 5.), sfHash(floor(vCrown.yzx * 9.) + 9.)) - .5) + (d.r - .5) * .35 * vec3(.3, 1., .2));
`
const FAR_LEAF = /* glsl */ `
vec2 at = vView.xy, next = vView.zw; float level = clamp(log2(max(length(dFdx(at) * PAGE), length(dFdy(at) * PAGE)) + 1e-6) - .4, 0., 2.4); // a little sharper than the rule says
vec3 a = FAR_A(at), b = FAR_B(at);
if (vMelt > .01) { vec3 a2 = FAR_A(next), b2 = FAR_B(next); float w = vMelt * b2.g / max(vMelt * b2.g + (1. - vMelt) * b.g, 1e-3); a = mix(a, a2, w); b = vec3(mix(b.r, b2.r, w), mix(b.g, b2.g, vMelt), mix(b.b, b2.b, w)); }
s.alpha = b.g; float shade = min(a.g * 1.22 + .03, 1.), tone = a.r * 1.2, young = clamp(a.b * 2. - 1., 0., 1.); bool wood = a.b < .18, dry = a.b < .42 && !wood;
vec2 e = b.rb * 2. - 1.; s.normal = normalize(vRight * e.x + vUp * e.y + vTo * sqrt(max(1. - dot(e, e), .04)));
`
const LEAF = /* glsl */ `
int species = int(vKind + .5) / 2; vec4 trait = uTrait[species];
vec3 leaf = mix(uDark[species], uLight[species], tone); leaf = mix(leaf, uYoung[species], .55 * young * tone);
// each tree has its own green: dark and bluish, fresh, dusty grey, or yellow from the dry summer
vec3 own = vTint.w < .34 ? vec3(.72, .8, .86) : vTint.w < .62 ? vec3(.98, 1.02, .9) : vTint.w < .82 ? vec3(1.16, 1.06, 1.06) : vec3(1.34, 1.1, .78);
leaf *= mix(vec3(1.), own, trait.x) * (.8 + .34 * vTint.x);
// a palm whose heart has died is brown; a bush in flower is pink
if (vTint.z > trait.y) leaf = mix(vec3(.06, .04, .022), vec3(.27, .185, .1), clamp(tone, 0., 1.));
if (vTint.z < trait.z) leaf = mix(leaf, vTint.x < .6 ? vec3(.5, .035, .2) : vec3(.62, .34, .3), smoothstep(.52, .68, tone) * smoothstep(.25, .6, shade));
if (wood) leaf = mix(vec3(.05, .042, .034), mix(vec3(.2, .16, .12), vec3(.24, .2, .165), vTint.y), clamp(tone, 0., 1.)); else if (dry) leaf = mix(vec3(.07, .045, .025), vec3(.3, .2, .11), clamp(tone, 0., 1.));
s.albedo = leaf * mix(.17, .98, shade); s.ao = mix(.12, 1., shade);
#ifndef SF_HEAT
s.roughness = wood ? .9 : dry ? .8 : uGloss[species]; s.translucency = wood ? 0. : dry ? .15 : trait.w;
#endif
#if defined(SF_HEAT) || !defined(SF_MAPS)
// by day leaves drink and stay cooler than the air, most of all in the shade; by night they keep the air's temperature. Wood keeps a little of the day
s.heat = wood ? -.5 : mix(-2.9 + .8 * tone, .5 + .5 * shade, sfNight); s.sunWarm = wood ? 6. : 3.; s.mirror = .015;
#endif
`

/** how the pictures are read: phones have them as blocks, both pages in one array */
const BLOCKS = /* glsl */ `
#ifdef BLOCKS
uniform mediump sampler2DArray tLeaf, tFar;
#define LEAF_AT(uv) vec3(uv, 0.)
#define FAR_A(at) textureLod(tFar, vec3(at, 0.), level).rgb
#define FAR_B(at) textureLod(tFar, vec3(at, 1.), level).rgb
#define PAGE vec2(textureSize(tFar, 0).xy)
#else
uniform sampler2D tLeaf, tFarA, tFarB;
#define LEAF_AT(uv) uv
#define FAR_A(at) textureLod(tFarA, at, level).rgb
#define FAR_B(at) textureLod(tFarB, at, level).rgb
#define PAGE vec2(textureSize(tFarA, 0))
#endif
`
const all = Object.values(SPECIES), names = Object.keys(SPECIES), shapes = names.flatMap((n) => [`${n}_0`, `${n}_1`])

export class Trees {
  readonly object = new THREE.Group()
  private field!: Field
  private readonly models: Model[] = []
  /** so many trees of the city stand here already */
  private known = 0
  private readonly pictures: Record<'tLeaf' | 'tFar' | 'tFarA' | 'tFarB', THREE.IUniform<THREE.Texture | null>> = { tLeaf: { value: null }, tFar: { value: null }, tFarA: { value: null }, tFarB: { value: null } }
  private readonly places = { uSize: { value: Array.from({ length: shapes.length * 2 }, () => new THREE.Vector3()) }, uCell: { value: Array.from({ length: shapes.length * 2 }, () => new THREE.Vector4()) }, uEdge: { value: new THREE.Vector2() } }
  private readonly close: ReturnType<typeof surfaceMaterial>
  private readonly wide: ReturnType<typeof surfaceMaterial>

  private static ready: Trees | null = null
  private constructor(private readonly options: Options) {
    const v3 = (k: 'dark' | 'light' | 'young') => all.map((s) => new THREE.Vector3(...s[k])), { tLeaf, tFar, tFarA, tFarB } = this.pictures, blocks: Record<string, number> = options.blocks ? { BLOCKS: 1 } : {}
    const colours = {
      uDark: { value: v3('dark') }, uLight: { value: v3('light') }, uYoung: { value: v3('young') }, uGloss: { value: all.map((s) => s.gloss) },
      uTrait: { value: all.map((s) => new THREE.Vector4(s.mood, s.dead ?? 2, s.flower ?? -1, s.through)) },
    }
    const palette = `uniform vec3 uDark[8], uLight[8], uYoung[8]; uniform vec4 uTrait[8]; uniform float uGloss[8]; ${BLOCKS}`
    this.close = surfaceMaterial({ name: 'trees', world: true, cutout: 0.42, defines: blocks, uniforms: { tLeaf, ...colours }, vertexHead: `${PLACE} uniform float sfTime; ${HEAD}`, vertex: near, fragmentHead: `${HEAD} ${palette}`, surface: NEAR_LEAF + LEAF })
    // both sides of a leaf are lit like the crown it belongs to, so its normal must not be turned round
    this.close.material.side = THREE.DoubleSide
    const FAR_HEAD = 'varying vec4 vView; varying float vMelt; varying vec3 vRight, vUp, vTo;', of = (f: (a: number) => number, i: 0 | 1): string => f(THREE.MathUtils.degToRad(HEIGHTS[i])).toFixed(5)
    this.wide = surfaceMaterial({
      name: 'far trees', world: true, cutout: 0.42, defines: { ...blocks, VIEWS: VIEWS.toFixed(1), SIN0: of(Math.sin, 0), SIN1: of(Math.sin, 1), COS0: of(Math.cos, 0), COS1: of(Math.cos, 1) },
      uniforms: {
        tFar, tFarA, tFarB, ...this.places, ...colours,
        /** top of the crown, half its width, height of its middle */
        uBody: { value: all.flatMap((s) => { const b = new THREE.Vector3(s.top, s.wide, (s.top + Math.max(s.top - 2 * s.wide, 0)) / 2); return [b, b] }) },
      },
      vertexHead: `${PLACE} ${HEAD} ${FAR_HEAD} uniform vec3 uSize[${shapes.length * 2}], uBody[${shapes.length}]; uniform vec4 uCell[${shapes.length * 2}]; uniform vec2 uEdge;`, vertex: far, fragmentHead: `${HEAD} ${FAR_HEAD} ${palette}`, surface: FAR_LEAF + LEAF,
    })
  }

  /** makes the materials before any file is here, so that their shaders are built in the meantime; `load` keeps them */
  static early(options: Options): void { Trees.ready = new Trees(options) }

  static async load(base: string, city: CityData, options: Options = {}): Promise<Trees> {
    const made = Trees.ready ?? new Trees(options), { blocks } = made.options, { tLeaf, tFar, tFarA, tFarB } = made.pictures; Trees.ready = null
    const picture = (f: string, size = 0) => loadPicture(`${base}trees/${f}.webp`, { linear: true, size }), clamp = { wrap: THREE.ClampToEdgeWrapping }
    const [{ about, shapes: simple }] = await Promise.all([
      loadMeshes<Far>(`${base}trees/trees.bin`, METRES),
      ...(blocks ? [loadBlocks(`${base}trees/leaves.bin`, { anisotropy: 2 }).then((t) => { tLeaf.value = t }), loadBlocks(`${base}trees/far.bin`, clamp).then((t) => { tFar.value = t })]
        : [picture('leaves', made.options.phone ? 512 : 0).then((t) => { tLeaf.value = t }), picture('far_a').then((t) => { tFarA.value = t }), picture('far_b').then((t) => { tFarB.value = t })]),
    ])
    made.plant(city, about, simple)
    if (!blocks) await made.finish(base)
    return made
  }

  private plant(city: CityData, { page: [w, h], edge, shapes: views }: Far, simple: Record<string, THREE.BufferGeometry>): void {
    const { uSize, uCell, uEdge } = this.places, { phone } = this.options
    uEdge.value.set(edge / w, edge / h)
    shapes.forEach((n, i) => views[n]!.forEach(([half, low, high, left, top, width, height], k) => { uSize.value[i * 2 + k]!.set(half, low, high); uCell.value[i * 2 + k]!.set(left / w, top / h, width / w, height / h) }))
    const card = new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0), picture: Level = { geometry: card, ...this.wide }; card.setAttribute('color', new THREE.BufferAttribute(new Float32Array(16).fill(1), 4))
    for (const n of shapes) {
      const s = SPECIES[n.slice(0, -2)]!, [, second, third] = s.top < 2 ? FROM_LOW : FROM[phone ? 'phone' : 'computer']
      // single leaves come later (`finish`)
      this.models.push({ levels: [null, { geometry: simple[n]!, ...this.close }, picture], from: [Infinity, second!, third!], middle: s.middle, radius: s.radius })
    }
    this.field = new Field(this.models, phone ? BUDGET.phone : BUDGET.computer, 'trees'); this.object.add(this.field.object)
    this.grow(city)
  }

  /** the trees that have come to the end of the list since the last time */
  grow(city: CityData): void {
    const from = this.known, count = this.known = city.trees.length, things = new Float32Array((count - from) * 8), kinds = city.species.map((s) => Math.max(0, names.indexOf(s)))
    for (let i = from; i < count; i++) {
      const t = city.trees[i]!, seed = (i * 0.61803399) % 1, o = (i - from) * 8
      things[o] = t[0]; things[o + 1] = 0.12; things[o + 2] = t[1]; things[o + 3] = t[4]; things[o + 4] = t[3] * (0.7 + 0.36 * ((i * 0.75487767) % 1)); things[o + 5] = seed; things[o + 6] = kinds[t[2]]! * 2 + ((seed * 7) % 1 < 0.5 ? 0 : 1)
    }
    this.field.add(things)
  }

  /** the detailed trees; the game can start without them, they are only seen from near by */
  async finish(base: string): Promise<void> {
    const { shapes: fine } = await loadMeshes(`${base}trees/trees_near.bin`, METRES), { phone } = this.options
    shapes.forEach((n, i) => this.field.bring(i, { geometry: fine[n]!, ...this.close, thrower: this.models[i]!.levels[1]!.geometry }, (SPECIES[n.slice(0, -2)]!.top < 2 ? FROM_LOW : FROM[phone ? 'phone' : 'computer'])[0]!))
  }

  /** the wind comes from `sfTime`, which all materials share */
  update(camera: THREE.PerspectiveCamera, pixelsPerMetre: (distance: number) => number, _time?: number): void { this.field.update(camera, pixelsPerMetre) }
}
