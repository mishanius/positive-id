/** All trees, bushes and hedges. leaves.webp says how light, how covered and how young a leaf is; what colour that means is written here. */
import * as THREE from 'three'
import type { CityData } from '../../contracts.ts'
import { surfaceMaterial } from '../surface.ts'
import { Field, PLACE, type Model, type Thing } from './field.ts'
import { join, loadPicture, loadShapes } from './files.ts'

type Rgb = [number, number, number]
/** linear colours of a leaf in deep shade, in light, and young or old; how much light shines through; middle of the crown and radius around everything */
const SPECIES: Record<string, { dark: Rgb; light: Rgb; young: Rgb; through: number; gloss: number; middle: number; radius: number }> = {
  date_palm: { dark: [0.022, 0.034, 0.018], light: [0.105, 0.135, 0.07], young: [0.15, 0.145, 0.06], through: 0.2, gloss: 0.5, middle: 5.5, radius: 6.8 },
  washington_palm: { dark: [0.02, 0.034, 0.013], light: [0.095, 0.135, 0.045], young: [0.15, 0.15, 0.05], through: 0.25, gloss: 0.5, middle: 7, radius: 7.6 },
  ficus: { dark: [0.012, 0.022, 0.008], light: [0.062, 0.1, 0.03], young: [0.115, 0.14, 0.035], through: 0.2, gloss: 0.42, middle: 4.2, radius: 5.8 },
  broadleaf: { dark: [0.02, 0.034, 0.011], light: [0.09, 0.135, 0.036], young: [0.15, 0.155, 0.035], through: 0.35, gloss: 0.6, middle: 4.2, radius: 5.3 },
  cypress: { dark: [0.01, 0.018, 0.009], light: [0.044, 0.066, 0.03], young: [0.07, 0.08, 0.035], through: 0.12, gloss: 0.7, middle: 5.4, radius: 5.8 },
  olive: { dark: [0.028, 0.035, 0.022], light: [0.13, 0.15, 0.1], young: [0.17, 0.18, 0.13], through: 0.25, gloss: 0.55, middle: 2.7, radius: 3.6 },
  bush: { dark: [0.018, 0.03, 0.01], light: [0.085, 0.125, 0.036], young: [0.13, 0.14, 0.045], through: 0.25, gloss: 0.6, middle: 0.7, radius: 1.2 },
  hedge: { dark: [0.016, 0.028, 0.01], light: [0.08, 0.12, 0.034], young: [0.12, 0.13, 0.04], through: 0.2, gloss: 0.55, middle: 0.65, radius: 1.3 },
}
const BUDGET = { phone: 160_000, computer: 320_000 }

const HEAD = 'varying vec2 vTint; varying vec3 vCrown;'
const vertex = /* glsl */ `
vTint = vec2(aLook.y, fract(aLook.y * 17.31)); vCrown = P;
P *= aLook.x * vec3(1., .94 + .12 * vTint.y, 1.);
// the whole crown leans with the wind, the leaves tremble
float t = sfTime, phase = aLook.y * 60.; float reach = color.g * (.35 + .08 * min(P.y, 12.));
P.xz += vec2(sin(t * 1.13 + phase) + .5 * sin(t * 2.31 + phase * 1.7), .6 * sin(t * 1.47 + phase * 1.3)) * .028 * reach;
P.y += sin(t * 5.1 + dot(vCrown, vec3(4.1, 2.3, 3.7)) + phase) * .012 * color.g;
P = turned(P) + aPlace.xyz; N = turned(N);
`
const surface = /* glsl */ `
vec3 d = texture(tLeaf, vUv).rgb; float matter = vColor.a, shade = vColor.r;
#ifndef SOLID
s.alpha = matter > .6 ? d.g : 1.;
#endif
float tone = clamp(d.r * mix(.62, 1.3, vColor.b), 0., 1.2);
vec3 leaf = mix(uDark, uLight, tone); leaf = mix(leaf, uYoung, .55 * smoothstep(.45, .95, d.b * .6 + vColor.b * .55) * tone);
leaf *= mix(vec3(.82, .86, .9), vec3(1.2, 1.12, 1.), vTint.x);
if (matter > .9 || matter > .4 && matter < .6) { s.translucency = uThrough; s.roughness = uGloss; }
else if (matter > .6) { leaf = mix(vec3(.07, .045, .025), vec3(.3, .2, .11), d.r); s.roughness = .8; s.translucency = .15; }
else { leaf = mix(vec3(.05, .042, .034), mix(vec3(.2, .16, .12), vec3(.24, .2, .165), vTint.y), d.r); s.roughness = .9; s.mirror = .03; }
s.albedo = leaf * mix(.38, 1., shade); s.ao = mix(.3, 1., shade);
// each leaf looks its own way: seen from far this is only a little roughness
s.normal = normalize(vNormal + .7 * (vec3(sfHash(floor(vCrown * 9.)), sfHash(floor(vCrown.zxy * 9.) + 5.), sfHash(floor(vCrown.yzx * 9.) + 9.)) - .5) + (d.r - .5) * .35 * vec3(.3, 1., .2));
// leaves are about as warm as the air, those in the shade cooler; wood keeps a little of the day
s.heat = matter > .3 ? -2.9 + .8 * tone : -.5; s.sunWarm = matter > .3 ? 3. : 6.; s.mirror = .04;
`

export class Trees {
  readonly object: THREE.Object3D
  private constructor(private readonly field: Field) { this.object = field.object }

  static async load(base: string, city: CityData, options: { phone?: boolean } = {}): Promise<Trees> {
    const phone = options.phone ?? false, [shapes, leaves] = await Promise.all([loadShapes(`${base}trees/trees.glb`), loadPicture(`${base}trees/leaves.webp`, phone, true)])
    const index = new Map<string, number>(), models: Model[] = []
    for (const [name, k] of Object.entries(SPECIES)) {
      const make = (solid: boolean) => {
        const made = surfaceMaterial({
          name: solid ? 'far trees' : 'trees', world: true, ...(solid ? { defines: { SOLID: 1 } } : { cutout: 0.42 }), vertexHead: `${PLACE} uniform float sfTime; ${HEAD}`, vertex, surface,
          fragmentHead: `${HEAD} uniform sampler2D tLeaf; uniform vec3 uDark, uLight, uYoung; uniform float uThrough, uGloss;`,
          uniforms: { tLeaf: { value: leaves }, uDark: { value: new THREE.Vector3(...k.dark) }, uLight: { value: new THREE.Vector3(...k.light) }, uYoung: { value: new THREE.Vector3(...k.young) }, uThrough: { value: k.through }, uGloss: { value: k.gloss } },
        })
        // both sides of a leaf are lit like the crown it belongs to, so its normal must not be turned round
        made.material.side = THREE.DoubleSide
        return made
      }
      const near = make(false), far = make(true), level = (shape: number, n: number) => ({ geometry: join([{ shape: shapes[`${name}_${shape}_${n}`]! }]), ...(n < 2 ? near : far) }), low = name === 'bush' || name === 'hedge'
      const simple = [level(0, 2), level(0, 3)]
      for (const shape of [0, 1]) {
        index.set(`${name}${shape}`, models.length)
        models.push({ levels: [level(shape, 0), level(shape, 1), ...simple], from: low ? [45, 11, 3.2, 0.55] : [26, 5.5, 1.9, 0], middle: k.middle, radius: k.radius })
      }
    }
    const things: Thing[] = city.trees.map(([x, z, species, scale, turn], i) => {
      const seed = (i * 0.61803399) % 1, name = city.species[species]!
      return [x, 0.12, z, turn, scale, seed, index.get(`${name in SPECIES ? name : 'broadleaf'}${seed * 7 % 1 < 0.5 ? 0 : 1}`)!]
    })
    return new Trees(new Field(models, things, phone ? BUDGET.phone : BUDGET.computer, 'trees'))
  }

  /** the wind comes from `sfTime`, which all materials share */
  update(camera: THREE.PerspectiveCamera, pixelsPerMetre: (distance: number) => number, _time?: number): void { this.field.update(camera, pixelsPerMetre) }
}
