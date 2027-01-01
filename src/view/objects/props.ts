/** Street and roof things: lamps, benches, bins, shelters, solar heaters, tanks, air conditioners. Sixteen materials of one square metre and one shader for all of them. */
import * as THREE from 'three'
import type { CityData } from '../../contracts.ts'
import { loadBlocks } from '../../load/blocks.ts'
import { surfaceMaterial } from '../surface.ts'
import { Field, PLACE, type Model } from './field.ts'
import { loadMeshes, loadPicture, once, settled, type Meshes, type Options } from './files.ts'

export interface RoofItem { name: string; x: number; y: number; z: number; heading: number; scale?: number }
/** `near`: pixels a metre from which a landmark has its near form, `least`: from which the far one is drawn, `times`: it is so many times larger than in the file */
type Info = Record<string, { size: [number, number, number]; middle: number; radius: number; roof: boolean; near?: number; least?: number; times?: number }>

/** the houses draw simple roof things themselves below this many pixels a metre (ROOF_ITEMS_FROM in city.ts) */
const ROOF_FROM = 9
/** triangles in one picture: street, roofs */
const BUDGET = { phone: [30_000, 32_000], computer: [60_000, 70_000] } as const

/** by material, in the order of MATTER in tools/models/things.py: roughness, metal, °C gained in full sun, share of the cold sky mirrored */
const LOOK: [number, number, number, number][] = [
  [0.42, 0, 9, 0.08], [0.12, 0, 26, 0.1], [0.45, 0.75, 24, 0.14], [0.6, 0, 6, 0.05], [0.6, 0, 6, 0.05], [0.8, 0, 9, 0.04], [0.5, 0, 10, 0.05], [0.9, 0, 11, 0.04],
  [0.9, 0, 8, 0.03], [0.85, 0, 13, 0.03], [0.2, 0, 6, 0.1], [0.65, 0, 3, 0.04], [0.06, 0, 5, 0.3], [0.35, 0, 8, 0.1], [0.8, 0, 6, 0.04], [0.85, 0.2, 10, 0.05],
]
/** °C above the air whatever the sun does: the fan of an air conditioner, its fins, leaves */
const WARM = [0.3, 2, 0, 15, 11, 0, 0.3, 0, 0, 0.5, 0, -2.6, -0.5, 0.5, 0, 0]
/** what the painted parts of a thing have on top of that: the tank of a heater keeps the hot water */
const PAINT_WARM: Record<string, number> = { solar_heater: 18, solar_heater_double: 18, ac_unit: 7, ac_unit_big: 5, lattice_mast_box: 9 }
/** the changing colours of a thing (linear), picked by chance for each one */
const OWN: Record<string, [number, number, number][]> = {
  kiosk_awning: [[0.42, 0.05, 0.04], [0.04, 0.12, 0.3], [0.05, 0.22, 0.1], [0.5, 0.32, 0.12], [0.3, 0.29, 0.27]],
  // one café, one colour: cream most of all, and they fade
  beach_umbrella: [[0.78, 0.73, 0.6], [0.72, 0.69, 0.62], [0.36, 0.06, 0.05], [0.84, 0.82, 0.77], [0.07, 0.17, 0.12], [0.55, 0.47, 0.34]],
  recycling_bin: [[0.05, 0.17, 0.08], [0.09, 0.2, 0.11], [0.06, 0.14, 0.09], [0.11, 0.12, 0.12], [0.62, 0.2, 0.03], [0.04, 0.1, 0.3]],
  solar_heater: [[0.95, 0.95, 0.92], [0.9, 0.87, 0.78], [0.72, 0.73, 0.73], [0.95, 0.94, 0.9], [0.8, 0.72, 0.58]], satellite_dish: [[0.85, 0.85, 0.82], [0.58, 0.59, 0.6], [0.75, 0.7, 0.62]],
  ac_unit: [[0.95, 0.95, 0.92], [0.84, 0.82, 0.75], [0.74, 0.74, 0.73], [0.9, 0.85, 0.73]], ac_unit_big: [[0.9, 0.9, 0.87], [0.76, 0.75, 0.7], [0.62, 0.63, 0.63], [0.84, 0.79, 0.67], [0.47, 0.48, 0.48]],
  boat_motor: [[0.02, 0.05, 0.17], [0.03, 0.03, 0.04], [0.9, 0.88, 0.8], [0.05, 0.14, 0.34], [0.5, 0.44, 0.32], [0.95, 0.94, 0.9]], boat_sail: [[0.02, 0.05, 0.17], [0.9, 0.88, 0.8], [0.04, 0.12, 0.32], [0.3, 0.05, 0.05]],
  shade_sail: [[0.62, 0.5, 0.3], [0.06, 0.16, 0.36], [0.6, 0.36, 0.05]], laundry_line: [[0.4, 0.1, 0.12], [0.08, 0.2, 0.42], [0.6, 0.5, 0.25], [0.12, 0.3, 0.2]],
}
const SECOND: Record<string, [number, number, number][]> = {
  recycling_bin: [[0.05, 0.16, 0.08], [0.1, 0.11, 0.11], [0.07, 0.2, 0.1]],
  water_tank: [[0.9, 0.89, 0.84], [0.05, 0.05, 0.055], [0.05, 0.05, 0.055], [0.45, 0.36, 0.2]], laundry_line: [[0.7, 0.68, 0.62], [0.05, 0.06, 0.1], [0.5, 0.2, 0.3]], beach_umbrella: [[0.3, 0.2, 0.12], [0.05, 0.05, 0.055], [0.7, 0.68, 0.62], [0.32, 0.33, 0.34]],
}

OWN.umbrella_closed = OWN.beach_umbrella!; SECOND.umbrella_closed = SECOND.beach_umbrella!; OWN.solar_heater_double = OWN.solar_heater!

/** all these colours in one list, and for each thing: first of its own, how many, first of its second ones, how many */
const TINTS: [number, number, number][] = [[0.8, 0.8, 0.8]], stretch = (list?: [number, number, number][]): [number, number] => (list ? [TINTS.push(...list) - list.length, list.length] : [0, 1])
const COLOURS = new Map([...new Set([...Object.keys(OWN), ...Object.keys(SECOND)])].map((n) => [n, [...stretch(OWN[n]), ...stretch(SECOND[n])] as const]))
/** things at most; places in the files are parts of so many metres: a landmark is a thing that stands there four times as large */
const THINGS = 64, METRES = 16, LARGE = 64

/** vThing: chance, 1 for a traffic light and -1 for a street lamp, °C of its own; vMatter: a line of LOOK; vCell: which of the sixteen */
const HEAD = 'varying vec3 vOwn; flat varying vec3 vThing; flat varying vec4 vMatter; flat varying int vCell;'
const list = (rows: readonly number[][]): string => `vec${rows[0]!.length}[${rows.length}](${rows.map((r) => `vec${r.length}(${r.map((v) => +v.toFixed(3)).join()})`).join()})`
const vertexHead = /* glsl */ `
${PLACE} attribute float aPart; uniform float sfTime; uniform vec4 uColour[${THINGS}], uHabit[${THINGS}];
const vec4 uLook[16] = ${list(LOOK)};
const float uWarm[16] = float[16](${WARM.map((v) => v.toFixed(1)).join()});
const vec3 uTint[${TINTS.length}] = ${list(TINTS)};
${HEAD}`
const vertex = /* glsl */ `
int thing = int(aLook.z + .5), cell = int(aPart + .5); vec4 habit = uHabit[thing]; ivec4 at = ivec4(uColour[thing] + .5);
P *= ${METRES}.; vOwn = P; P.y *= 1. + habit.w * floor(fract(aLook.y * 7.) * 3.); P *= aLook.x;
vCell = cell; vMatter = uLook[cell]; vThing = vec3(aLook.x > 3.5 ? 0. : aLook.y, habit.z, uWarm[cell] + (cell == 0 ? habit.x : 0.));
// magenta and cyan stand for the thing's own changing colours
if (color.r > .9 && color.g < .1 && color.b > .9) vColor.rgb = uTint[at.x + int(aLook.y * 97.) % at.y]; else if (color.r < .1 && color.g > .9 && color.b > .9) vColor.rgb = uTint[at.z + int(aLook.y * 61.) % at.w];
// cloth moves in the wind
if (cell == 8) P += N * sin(sfTime * 2.3 + P.x * 3. + P.y * 2. + aLook.y * 40.) * habit.y * smoothstep(1.9, .6, P.y);
P = turned(P) + aPlace.xyz; N = turned(N);
`
const surface = /* glsl */ `
#ifdef BLOCKS
vec3 c = texture(tAtlas, vec3(vUv, float(vCell))).rgb;
#else
vec3 c = texture(tAtlas, (vec2(vCell % 4, vCell / 4) + vUv) / 4.).rgb;
#endif
int cell = vCell; vec3 tint = vColor.rgb; float seed = vThing.x;
s.albedo = c * tint; s.ao = vColor.a;
// years on a roof: dust on what faces up, dirt towards the ground
float up = max(vNormal.y, 0.), dirt = sfNoise(vOwn * 3.1 + seed * 70.), age = fract(seed * 13.7); age *= age;
if (age > 0. && cell != 10 && cell != 11 && cell != 13) { // paint, plastic and cloth fade in the sun; rain draws dirt down the sides; old paint rusts at its edges
  float grey = luminance(s.albedo), run = smoothstep(.45, .8, sfNoise(vec3(vOwn.x * 11., vOwn.y * .9, vOwn.z * 11.) + seed * 50.)) * (1. - up);
  if (cell == 0 || cell == 6 || cell == 8) s.albedo = mix(s.albedo, vec3(1.06, 1.02, .94) * grey + .025, .45 * age);
  s.albedo *= 1. - (.12 + .4 * age) * run;
  if (cell == 0 || cell == 2) s.albedo = mix(s.albedo, vec3(.17, .075, .03), age * smoothstep(.68, .8, sfNoise(vOwn * 6.3 + seed * 30.)) * .8);
}
s.albedo = mix(s.albedo, vec3(.42, .37, .29) * (.4 + luminance(s.albedo)), up * mix(.25, .8, age) * dirt * (cell == 12 ? .3 : 1.));
s.albedo *= mix(.62 + .3 * dirt, 1., smoothstep(0., .35, vOwn.y));
bool signal = cell == 10 && vThing.y > .5, on = false;
if (signal) { // red, green, yellow in turn
  float t = fract(sfTime / 34. + seed), which = tint.r > .5 ? (tint.g > .2 ? 2. : 0.) : 1.; on = t < .48 ? which < .5 : t < .93 ? which == 1. : which > 1.5; s.albedo *= on ? 1. : .12;
}
#ifndef SF_HEAT
s.roughness = vMatter.x; s.metal = vMatter.y; s.translucency = cell == 8 ? .4 : cell == 11 ? .2 : 0.;
if (signal) s.emission = on ? tint * 1.3 : vec3(0.); else if (cell == 10) s.emission = vec3(1., .8, .55) * 2. * smoothstep(.2, .4, sfNight) * (1. - smoothstep(.7, .95, sfNight));
#endif
#ifdef SF_HEAT
s.sunWarm = vMatter.z; s.mirror = vMatter.w; s.heat = vThing.z;
// thin metal, plastic and cloth forget the day at once, stone and wood do not
if (cell != 5 && cell != 7) s.sunWarm *= 1. - .85 * sfNight;
if (cell == 11) s.heat = mix(s.heat + .6 * dirt, .6, sfNight);
if (signal) s.heat = on ? 9. : 1.; else if (cell == 10) s.heat = 25. * smoothstep(.2, .5, sfNight);
if (cell == 0 && vThing.y < -.5 && vOwn.y > 7.5) s.heat += 14. * smoothstep(.2, .5, sfNight);
#endif
`

export class Props {
  readonly object = new THREE.Group()
  /** in the street, and on the roofs */
  private fields: Field[] = []
  /** so many things of the city stand here already */
  private known = 0
  private readonly models: Model[] = []
  /** what was to be placed before the models were here */
  private readonly waiting: (() => void)[] = []
  private readonly index = new Map<string, number>()
  /** by number of the model: 1, for landmarks 4 */
  private readonly grown: number[] = []
  private readonly atlas: THREE.IUniform<THREE.Texture | null> = { value: null }
  private readonly colour = Array.from({ length: THINGS }, () => new THREE.Vector4(0, 1, 0, 1))
  /** for each thing: °C of its painted parts, how far its cloth moves, 1 for a traffic light and -1 for a street lamp, how much each of two larger sizes is higher */
  private readonly habit = Array.from({ length: THINGS }, () => new THREE.Vector4())
  private readonly wear: ReturnType<typeof surfaceMaterial>

  private static ready: Props | null = null
  private readonly options: Required<Options>
  private constructor(options: Options) {
    const { blocks } = this.options = settled(options)
    this.wear = surfaceMaterial({
      name: 'things', world: true, ...(blocks ? { defines: { BLOCKS: 1 } } : {}), vertexHead, vertex, surface, fragmentHead: `${HEAD} uniform mediump ${blocks ? 'sampler2DArray' : 'sampler2D'} tAtlas;`,
      uniforms: { tAtlas: this.atlas, uColour: { value: this.colour }, uHabit: { value: this.habit } },
    })
  }

  /** makes the material before any file is here, so that its shaders are built in the meantime; `load` keeps it */
  static early(options: Options): void { Props.ready = new Props(options) }

  /** From far nothing of all this is drawn: the files are asked for with the first picture (`finish`), and only a computer waits for them. */
  static async load(base: string, city: CityData, options: Options = {}): Promise<Props> {
    const made = Props.ready ?? new Props(options); Props.ready = null; made.base = base
    made.grow(city)
    if (!made.options.blocks) await made.finish()
    return made
  }

  private base = ''
  readonly finish = once('things', () => this.fill())
  private async fill(): Promise<void> {
    const { base, options: { phone, blocks } } = this
    const [things, landmarks, atlas] = await Promise.all([loadMeshes<Info>(`${base}props/things.bin`, METRES), loadMeshes<Info>(`${base}props/landmarks.bin`, LARGE), blocks ? loadBlocks(`${base}props/atlas.bin`, { anisotropy: 2 }) : loadPicture(`${base}props/atlas.webp`, { size: phone ? 512 : 0 })])
    // sixteen materials side by side in one picture: far away they must not run into each other
    if (!blocks) atlas.minFilter = THREE.LinearMipmapNearestFilter
    this.atlas.value = atlas
    for (const [{ about, shapes }, grown] of [[things, 1], [landmarks, LARGE / METRES]] as const) for (const [name, i] of Object.entries(about)) this.model(name, i, shapes, grown * (i.times ?? 1))
    this.fields = ['things', 'roof things'].map((name, i) => new Field(this.models, BUDGET[phone ? 'phone' : 'computer'][i]!, name))
    for (const f of this.fields) this.object.add(f.object)
    // thousands of things: one lot at a time, and the page can breathe in between
    for (const place of this.waiting.splice(0)) { await new Promise((next) => setTimeout(next)); place() }
  }

  private model(name: string, i: Info[string], shapes: Meshes<Info>['shapes'], grown: number): void {
    const id = this.models.length, tall = Math.max(...i.size), from = i.near ? [i.near, i.least ?? 0] : i.roof ? [28, ROOF_FROM] : [THREE.MathUtils.clamp(60 / tall, 9, 42), name === 'bollard' || name === 'sign_post' ? 5 : Math.max(0.9, 3 / tall)]
    this.colour[id]!.set(...(COLOURS.get(name) ?? [0, 1, 0, 1])); this.habit[id]!.set(PAINT_WARM[name] ?? 0, name === 'laundry_line' ? 0.05 : 0, name === 'traffic_light' ? 1 : name === 'street_lamp' ? -1 : 0, name === 'ac_unit_big' ? 0.2 : 0)
    if (id >= THINGS) throw new Error(`${name}: more things than the shader holds`)
    this.index.set(name, id); this.grown.push(grown)
    this.models.push({ levels: [...[0, 1].map((level) => ({ geometry: shapes[`${name}/${level}`]!, ...this.wear })), null], from, middle: i.middle / grown, radius: i.radius / grown })
  }

  /** `field`: 0 in the street, 1 on the roofs. `step`: how the chance of one thing follows from the one before, so that neighbours are never alike */
  private place(field: 0 | 1, items: RoofItem[], step: number, first = 0): void {
    if (!this.fields.length) { this.waiting.push(() => this.place(field, items, step, first)); return }
    const things = new Float32Array(items.length * 8); let o = 0
    for (let i = 0; i < items.length; i++) {
      const t = items[i]!, here = ((first + i) * step) % 1, umbrella = t.name === 'beach_umbrella', model = this.index.get(umbrella && here < 0.17 ? 'umbrella_closed' : t.name)
      if (model === undefined) continue
      // umbrellas that stand together have one colour, and so have their chairs
      const chance = umbrella ? ((Math.abs(Math.floor(t.x / 45) * 7 + Math.floor(t.z / 45) * 13) % 90) + 0.3) / 97 + here * 0.004 : here
      // no two boats are of the same length
      things[o] = t.x; things[o + 1] = t.y; things[o + 2] = t.z; things[o + 3] = t.heading; things[o + 4] = (t.scale ?? (t.name.startsWith('boat') ? 0.84 + 0.3 * chance : 1)) * this.grown[model]!; things[o + 5] = chance; things[o + 6] = model; o += 8
    }
    this.fields[field]!.add(things.subarray(0, o))
  }

  /** the things in the street that have come to the end of the list since the last time */
  grow(city: CityData): void {
    const from = this.known; this.known = city.props.length
    this.place(0, city.props.slice(from).map(([name, x, z, heading, y]) => ({ name, x, y: y ?? (name === 'beach_umbrella' ? 0.3 : 0.14), z, heading })), 0.61803399, from)
  }

  /** what stands on the roofs, as often as there is something new; drawn only from ROOF_FROM pixels a metre on */
  placeOnRoofs(items: RoofItem[]): void { this.place(1, items, 0.75487767) }

  update(camera: THREE.PerspectiveCamera, pixelsPerMetre: (distance: number) => number, _time?: number): void {
    void this.finish()
    for (const f of this.fields) f.update(camera, pixelsPerMetre)
  }
}
