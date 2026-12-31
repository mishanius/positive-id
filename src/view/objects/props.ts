/** Street and roof things: lamps, benches, bins, shelters, solar heaters, tanks, air conditioners. One picture of 16 materials for all of them. */
import * as THREE from 'three'
import type { CityData } from '../../contracts.ts'
import { surfaceMaterial } from '../surface.ts'
import { Field, PLACE, type Model, type Thing } from './field.ts'
import { join, loadPicture, loadShapes, type Shape } from './files.ts'

export interface RoofItem { name: string; x: number; y: number; z: number; heading: number; scale?: number }
type Info = Record<string, { size: [number, number, number]; middle: number; radius: number; roof?: boolean; meshes: string[] }>

/** the houses draw simple roof things themselves below this many pixels a metre (ROOF_ITEMS_FROM in city.ts) */
const ROOF_FROM = 9
/** triangles in one picture: street, roofs */
const BUDGET = { phone: [30_000, 32_000], computer: [60_000, 70_000] } as const

/** by material, in the order of MATTER in tools/models/things.py: roughness, metal, °C gained in full sun, share of the cold sky mirrored */
const LOOK: [number, number, number, number][] = [
  [0.42, 0, 9, 0.12], [0.12, 0, 15, 0.22], [0.45, 0.75, 9, 0.3], [0.6, 0, 6, 0.05], [0.6, 0, 6, 0.05], [0.8, 0, 9, 0.04], [0.5, 0, 10, 0.05], [0.9, 0, 11, 0.04],
  [0.9, 0, 8, 0.03], [0.85, 0, 13, 0.03], [0.2, 0, 6, 0.1], [0.65, 0, 3, 0.04], [0.06, 0, 5, 0.3], [0.35, 0, 8, 0.1], [0.8, 0, 6, 0.04], [0.85, 0.2, 10, 0.05],
]
/** °C above the air whatever the sun does: the fan of an air conditioner, its fins, leaves */
const WARM = [0.3, 2, 0, 15, 11, 0, 0.3, 0, 0, 0.5, 0, -2.6, -0.5, 0.5, 0, 0]
/** what the painted parts of a thing have on top of that: the tank of a heater keeps the hot water */
const PAINT_WARM: Record<string, number> = { solar_heater: 18, solar_heater_double: 18, ac_unit: 7, ac_unit_big: 5 }
/** the changing colours of a thing (linear), picked by chance for each one */
const OWN: Record<string, [number, number, number][]> = {
  kiosk_awning: [[0.42, 0.05, 0.04], [0.04, 0.12, 0.3], [0.05, 0.22, 0.1], [0.5, 0.32, 0.12], [0.3, 0.29, 0.27]],
  beach_umbrella: [[0.55, 0.05, 0.04], [0.03, 0.16, 0.45], [0.75, 0.45, 0.03], [0.04, 0.32, 0.2], [0.85, 0.83, 0.78]],
  shade_sail: [[0.62, 0.5, 0.3], [0.06, 0.16, 0.36], [0.6, 0.36, 0.05]], laundry_line: [[0.4, 0.1, 0.12], [0.08, 0.2, 0.42], [0.6, 0.5, 0.25], [0.12, 0.3, 0.2]],
}
const SECOND: Record<string, [number, number, number][]> = {
  water_tank: [[0.9, 0.89, 0.84], [0.05, 0.05, 0.055], [0.05, 0.05, 0.055], [0.45, 0.36, 0.2]], laundry_line: [[0.7, 0.68, 0.62], [0.05, 0.06, 0.1], [0.5, 0.2, 0.3]], beach_umbrella: [[0.7, 0.2, 0.15], [0.1, 0.3, 0.5], [0.8, 0.75, 0.6], [0.6, 0.5, 0.1]],
}

const HEAD = 'varying vec3 vOwn; varying float vSeed;'
const vertex = /* glsl */ `
vSeed = aLook.y; vOwn = P; P *= aLook.x;
// cloth moves in the wind
int cell = int(floor(uv.y * 4.)) * 4 + int(floor(uv.x * 4.));
if (cell == 8) P += N * sin(sfTime * 2.3 + P.x * 3. + P.y * 2. + vSeed * 40.) * uFlap * smoothstep(1.9, .6, P.y);
P = turned(P) + aPlace.xyz; N = turned(N);
`
const surface = /* glsl */ `
int cell = int(floor(vUv.y * 4.)) * 4 + int(floor(vUv.x * 4.));
vec4 look = uLook[cell]; vec3 tint = vColor.rgb;
if (tint.r > .9 && tint.g < .1 && tint.b > .9) tint = uOwn[int(vSeed * 97.) % OWNS]; else if (tint.r < .1 && tint.g > .9 && tint.b > .9) tint = uSecond[int(vSeed * 61.) % SECONDS];
s.albedo = texture(tAtlas, vUv).rgb * tint; s.ao = vColor.a; s.roughness = look.x; s.metal = look.y; s.sunWarm = look.z; s.mirror = look.w;
s.heat = uWarm[cell] + (cell == 0 ? uPaintWarm : 0.);
// thin metal, plastic and cloth forget the day at once, stone and wood do not
if (cell != 5 && cell != 7) s.sunWarm *= 1. - .85 * sfNight;
// years on a roof: dust on what faces up, dirt towards the ground
float up = max(vNormal.y, 0.), dirt = sfNoise(vOwn * 3.1 + vSeed * 70.);
s.albedo = mix(s.albedo, vec3(.42, .37, .29) * (.4 + luminance(s.albedo)), up * .3 * dirt * (cell == 12 ? .3 : 1.));
s.albedo *= mix(.62 + .3 * dirt, 1., smoothstep(0., .35, vOwn.y));
if (cell == 8) s.translucency = .4;
if (cell == 11) { s.translucency = .2; s.heat = mix(s.heat + .6 * dirt, .6, sfNight); }
if (cell == 10) {
  if (uSignal > .5) { // red, green, yellow in turn
    float t = fract(sfTime / 34. + vSeed), which = tint.r > .5 ? (tint.g > .2 ? 2. : 0.) : 1.; bool on = t < .48 ? which < .5 : t < .93 ? which == 1. : which > 1.5;
    s.emission = on ? tint * 1.3 : vec3(0.); s.albedo *= on ? 1. : .12; s.heat = on ? 9. : 1.;
  } else { s.emission = vec3(1., .8, .55) * 2. * smoothstep(.2, .4, sfNight) * (1. - smoothstep(.7, .95, sfNight)); s.heat = 25. * smoothstep(.2, .5, sfNight); }
}
if (cell == 0 && uSignal < -.5 && vOwn.y > 7.5) s.heat += 14. * smoothstep(.2, .5, sfNight);
`

export class Props {
  readonly object = new THREE.Group()
  private readonly fields: Field[] = []
  private readonly models: Model[] = []
  private readonly index = new Map<string, number>()
  private phone = false

  static async load(base: string, city: CityData, options: { phone?: boolean } = {}): Promise<Props> {
    const made = new Props(); made.phone = options.phone ?? false
    const [info, shapes, atlas] = await Promise.all([fetch(`${base}props/props.json`).then((r) => r.json()) as Promise<Info>, loadShapes(`${base}props/things.glb`), loadPicture(`${base}props/atlas.webp`, made.phone ? { size: [512, 512] } : {})])
    // materials lie side by side in the picture: far away they must not run into each other
    atlas.minFilter = THREE.LinearMipmapNearestFilter
    for (const [name, i] of Object.entries(info)) made.model(name, i, shapes, atlas)
    const street: Thing[] = []
    city.props.forEach(([name, x, z, heading], i) => { const m = made.index.get(name); if (m !== undefined) street.push([x, name === 'beach_umbrella' ? 0.3 : 0.14, z, heading, 1, (i * 0.61803399) % 1, m]) })
    made.add(street, BUDGET[made.phone ? 'phone' : 'computer'][0], 'things')
    return made
  }

  private model(name: string, i: Info[string], shapes: Record<string, Shape>, atlas: THREE.Texture): void {
    const colours = (list?: [number, number, number][]) => (list ?? [[0.8, 0.8, 0.8]]).map((c) => new THREE.Vector3(...c)), own = colours(OWN[name]), second = colours(SECOND[name])
    const made = surfaceMaterial({
      name: 'things', world: true, defines: { OWNS: own.length, SECONDS: second.length }, vertexHead: `${PLACE} uniform float sfTime, uFlap; ${HEAD}`, vertex, surface,
      fragmentHead: `${HEAD} uniform sampler2D tAtlas; uniform vec4 uLook[16]; uniform float uWarm[16]; uniform float uPaintWarm, uSignal; uniform vec3 uOwn[OWNS], uSecond[SECONDS];`,
      uniforms: { tAtlas: { value: atlas }, uLook: { value: LOOK.map((v) => new THREE.Vector4(...v)) }, uWarm: { value: WARM }, uPaintWarm: { value: PAINT_WARM[name] ?? 0 }, uFlap: { value: name === 'laundry_line' ? 0.05 : 0 }, uSignal: { value: name === 'traffic_light' ? 1 : name === 'street_lamp' ? -1 : 0 }, uOwn: { value: own }, uSecond: { value: second } },
    })
    const tall = Math.max(...i.size), from = i.roof ? [28, ROOF_FROM] : [THREE.MathUtils.clamp(60 / tall, 9, 42), name === 'bollard' || name === 'sign_post' ? 5 : Math.max(0.9, 3 / tall)]
    this.index.set(name, this.models.length)
    this.models.push({ levels: [...i.meshes.map((m) => ({ geometry: join([{ shape: shapes[m]! }]), ...made })), null], from, middle: i.middle, radius: i.radius })
  }

  private add(things: Thing[], budget: number, name: string): void {
    if (!things.length) return
    const f = new Field(this.models, things, budget, name)
    this.fields.push(f); this.object.add(f.object)
  }

  /** what stands on the roofs; drawn only from ROOF_FROM pixels a metre on */
  placeOnRoofs(items: RoofItem[]): void {
    const things: Thing[] = []
    items.forEach((t, i) => { const m = this.index.get(t.name); if (m !== undefined) things.push([t.x, t.y, t.z, t.heading, t.scale ?? 1, (i * 0.75487767) % 1, m]) })
    this.add(things, BUDGET[this.phone ? 'phone' : 'computer'][1], 'roof things')
  }

  update(camera: THREE.PerspectiveCamera, pixelsPerMetre: (distance: number) => number, _time?: number): void { for (const f of this.fields) f.update(camera, pixelsPerMetre) }
}
