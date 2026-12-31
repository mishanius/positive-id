/**
 * All trees, bushes and hedges. Close by they are leaf cards on branches. From some distance on each tree is one flat card with a picture of the same tree,
 * taken from 18 directions (tools/models/trees_far.py): the pictures hold tone, shade, matter and direction of the surface, not colours, so the light of
 * the hour falls on them as on everything else. All far trees are one call.
 */
import * as THREE from 'three'
import type { CityData } from '../../contracts.ts'
import { surfaceMaterial } from '../surface.ts'
import { Field, PLACE, type Model, type Thing } from './field.ts'
import { join, loadPicture, loadShapes } from './files.ts'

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
/** pixels a metre: single leaves from the first on, simple cards from the second, below that the picture; low things later */
const FROM = [24, 8.5, 0], FROM_LOW = [45, 15, 0.45]

const HEAD = 'varying vec4 vTint; varying vec3 vCrown; varying float vKind;'
const COMMON = /* glsl */ `
vTint = fract(aLook.y * vec4(1., 17.31, 53.7, 131.3)); vCrown = P; vKind = aLook.z;
// no two are alike: wider one way than the other, high or flat
vec3 grow = aLook.x * vec3(.86 + .28 * vTint.y, .86 + .3 * vTint.z, .86 + .28 * vTint.w);
`
const near = /* glsl */ `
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
vView = vec4(mod(k, VIEWS), mod(k + 1., VIEWS), smoothstep(.38, .62, turn - k), 0.) + vec4(vec2(float(high) * VIEWS), 0., float(kind));
float wide = length(side * grow.xz), tall = (body.x * up.y * grow.y + 2. * body.y * to.y * grow.x) / (body.x * cosine + 2. * body.y * sine);
P = base + right * position.x * size.x * wide + up * mix(size.y, size.z, position.y) * tall;
// the card stands in front of the crown for the camera and behind it for the sun: a tree must not shade its own picture
P += to * (fromSun ? body.z * to.y - 1.1 * body.y : mix(.5 * body.y, .92 * body.x * to.y, position.y)) * aLook.x;
vUv = vec2((position.x * .5 + .5) * (1. - 2. * RIM) + RIM, (1. - position.y) * (1. - 2. * RIM) + RIM);
vRight = right; vUp = up; vTo = to; N = normalize(vec3(0., 1., 0.) + .25 * to);
`
/** what a point of a tree is made of, close by from leaf and corners, far away from the pictures */
const NEAR_LEAF = /* glsl */ `
vec3 d = texture(tLeaf, vUv).rgb; float matter = vColor.a, shade = vColor.r;
s.alpha = matter > .6 ? d.g : 1.;
float tone = clamp(d.r * mix(.62, 1.3, vColor.b), 0., 1.2), young = smoothstep(.45, .95, d.b * .6 + vColor.b * .55);
bool wood = matter < .4, dry = matter > .6 && matter < .9;
// each leaf looks its own way: seen from far this is only a little roughness
s.normal = normalize(vNormal + .55 * (vec3(sfHash(floor(vCrown * 9.)), sfHash(floor(vCrown.zxy * 9.) + 5.), sfHash(floor(vCrown.yzx * 9.) + 9.)) - .5) + (d.r - .5) * .35 * vec3(.3, 1., .2));
`
const FAR_LEAF = /* glsl */ `
vec2 scale = vec2(textureSize(tFarA, 0)), at = (vec2(vView.x, vView.w) + vUv) / GRID, next = (vec2(vView.y, vView.w) + vUv) / GRID;
float level = min(log2(max(length(dFdx(at) * scale), length(dFdy(at) * scale)) + 1e-6), 2.4);
vec3 a = textureLod(tFarA, at, level).rgb, b = textureLod(tFarB, at, level).rgb;
if (vView.z > .01) { vec3 a2 = textureLod(tFarA, next, level).rgb, b2 = textureLod(tFarB, next, level).rgb; float w = vView.z * b2.g / max(vView.z * b2.g + (1. - vView.z) * b.g, 1e-3); a = mix(a, a2, w); b = vec3(mix(b.r, b2.r, w), mix(b.g, b2.g, vView.z), mix(b.b, b2.b, w)); }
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
if (wood) { leaf = mix(vec3(.05, .042, .034), mix(vec3(.2, .16, .12), vec3(.24, .2, .165), vTint.y), clamp(tone, 0., 1.)); s.roughness = .9; }
else if (dry) { leaf = mix(vec3(.07, .045, .025), vec3(.3, .2, .11), clamp(tone, 0., 1.)); s.roughness = .8; s.translucency = .15; }
else { s.translucency = trait.w; s.roughness = uGloss[species]; }
s.albedo = leaf * mix(.17, .98, shade); s.ao = mix(.12, 1., shade);
// by day leaves drink and stay cooler than the air, most of all in the shade; by night they keep the air's temperature. Wood keeps a little of the day
s.heat = wood ? -.5 : mix(-2.9 + .8 * tone, .5 + .5 * shade, sfNight); s.sunWarm = wood ? 6. : 3.; s.mirror = .04;
`

export class Trees {
  readonly object: THREE.Object3D
  private constructor(private readonly field: Field) { this.object = field.object }

  static async load(base: string, city: CityData, options: { phone?: boolean } = {}): Promise<Trees> {
    const phone = options.phone ?? false, names = Object.keys(SPECIES), all = Object.values(SPECIES)
    const [[shapes, leaves, farA, farB], views] = await Promise.all([Promise.all([
      loadShapes(`${base}trees/trees.glb`), loadPicture(`${base}trees/leaves.webp`, { linear: true, ...(phone ? { size: [512, 512] } : {}) }),
      ...(['far_a', 'far_b'] as const).map((f) => loadPicture(`${base}trees/${f}.webp`, { linear: true, ...(phone ? { size: [1080, 960] } : {}) })),
    ] as const), fetch(`${base}trees/far.json`).then((r) => r.json()) as Promise<{ az: number; el: number[]; px: number; edge: number; shapes: Record<string, Rgb[]> }>])
    const v3 = (k: 'dark' | 'light' | 'young') => all.map((s) => new THREE.Vector3(...s[k]))
    const colours = {
      uDark: { value: v3('dark') }, uLight: { value: v3('light') }, uYoung: { value: v3('young') }, uGloss: { value: all.map((s) => s.gloss) },
      uTrait: { value: all.map((s) => new THREE.Vector4(s.mood, s.dead ?? 2, s.flower ?? -1, s.through)) },
    }
    const palette = 'uniform vec3 uDark[8], uLight[8], uYoung[8]; uniform vec4 uTrait[8]; uniform float uGloss[8];'
    const close = surfaceMaterial({
      name: 'trees', world: true, cutout: 0.42, vertexHead: `${PLACE} uniform float sfTime; ${HEAD}`, vertex: near, fragmentHead: `${HEAD} uniform sampler2D tLeaf; ${palette}`, surface: NEAR_LEAF + LEAF,
      uniforms: { tLeaf: { value: leaves }, ...colours },
    })
    // both sides of a leaf are lit like the crown it belongs to, so its normal must not be turned round
    close.material.side = THREE.DoubleSide

    const FAR_HEAD = 'varying vec4 vView; varying vec3 vRight, vUp, vTo;', sine = (i: number) => Math.sin((views.el[i]! * Math.PI) / 180).toFixed(5), cosine = (i: number) => Math.cos((views.el[i]! * Math.PI) / 180).toFixed(5)
    const order = names.flatMap((n) => [`${n}_0`, `${n}_1`])
    const wide = surfaceMaterial({
      name: 'far trees', world: true, cutout: 0.42, vertexHead: `${PLACE} ${HEAD} ${FAR_HEAD} uniform vec3 uSize[32], uBody[16];`, vertex: far, fragmentHead: `${HEAD} ${FAR_HEAD} uniform sampler2D tFarA, tFarB; ${palette}`, surface: FAR_LEAF + LEAF,
      defines: { VIEWS: views.az.toFixed(1), SIN0: sine(0), SIN1: sine(1), COS0: cosine(0), COS1: cosine(1), RIM: (views.edge / views.px).toFixed(5), GRID: `vec2(${(views.az * 2).toFixed(1)}, ${order.length.toFixed(1)})` },
      uniforms: {
        tFarA: { value: farA }, tFarB: { value: farB }, uSize: { value: order.flatMap((n) => views.shapes[n]!.map((s) => new THREE.Vector3(...s))) },
        /** top of the crown, half its width, height of its middle */
        uBody: { value: names.flatMap((n) => { const s = SPECIES[n]!, b = new THREE.Vector3(s.top, s.wide, (s.top + Math.max(s.top - 2 * s.wide, 0)) / 2); return [b, b] }) }, ...colours,
      },
    })
    const card = new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0); card.setAttribute('color', new THREE.BufferAttribute(new Float32Array(16).fill(1), 4))
    const picture = { geometry: card, ...wide }

    const models: Model[] = order.map((n) => {
      const s = SPECIES[n.slice(0, -2)]!
      const [fine, simple] = [0, 1].map((level) => join([{ shape: shapes[`${n}_${level}`]! }]))
      return { levels: [{ geometry: fine!, ...close, thrower: simple! }, { geometry: simple!, ...close }, picture], from: s.top < 2 ? FROM_LOW : FROM, middle: s.middle, radius: s.radius }
    })
    const things: Thing[] = city.trees.map(([x, z, species, scale, turn], i) => {
      const seed = (i * 0.61803399) % 1, k = Math.max(0, names.indexOf(city.species[species]!))
      return [x, 0.12, z, turn, scale * (0.7 + 0.36 * ((i * 0.75487767) % 1)), seed, k * 2 + ((seed * 7) % 1 < 0.5 ? 0 : 1)]
    })
    return new Trees(new Field(models, things, phone ? BUDGET.phone : BUDGET.computer, 'trees'))
  }

  /** the wind comes from `sfTime`, which all materials share */
  update(camera: THREE.PerspectiveCamera, pixelsPerMetre: (distance: number) => number, _time?: number): void { this.field.update(camera, pixelsPerMetre) }
}
