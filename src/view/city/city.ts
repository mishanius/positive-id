/**
 * Ground and buildings. A whole district is a handful of draw calls; what is seen larger is built when it comes into the picture and put away again
 * when nobody has looked at it for a while, so that a phone never holds more than it shows.
 *
 * A house has these forms, chosen by the pixels a metre has on the screen:
 *   wide      flat walls, windows and balconies drawn by the shader; all houses, always there
 *   near      from 2.4: balconies, air conditioners and screens stand out as plain boxes, and it throws their shadows
 *   detailed  from 13: every window and rail is real; towers in parts of eight floors
 * What stands on the roofs is offered as `roofItems` to whoever draws such things. Whoever takes the list draws them from ROOF_ITEMS_FROM pixels
 * a metre on; smaller ones stay part of the houses, a few faces each. If nobody takes it, the simple ones are always there.
 */
import * as THREE from 'three'
import type { CityData } from '../../contracts.ts'
import { needed } from '../surface.ts'
import { detail, floorsOf, partsOf } from './detail.ts'
import { findPlans, Footprints, makeDesign, type Design, type Site } from './design.ts'
import { buildGround, type Breathe, type Ground } from './ground.ts'
import { LAYER } from './groundShader.ts'
import { forget, MeshWriter } from './mesh.ts'
import { Pieces, type Range } from './pieces.ts'
import { roofPlan, type RoofItem } from './roof.ts'
import { caster, distant, simple, things, wide } from './simple.ts'
import { forgetTexture, loadAtlas, makeNoise, textureUniforms } from './textures.ts'
import { wallMaterial } from './walls.ts'

const NEAR = 2.4, DETAILED = 13
/** pixels a metre from which other code draws the things on the roofs */
export const ROOF_ITEMS_FROM = 9
/**
 * triangles that are kept of the near and of the detailed form, 63 bytes each; milliseconds to build new ones in one picture, usually and after a
 * jump; and how many houses may stand there in their near form and throw its shadow: each is a draw call, the nearest to the cross come first
 */
const PHONE = { near: 110_000, detailed: 120_000, calm: 7, jump: 24, most: 28, shadows: 12 }, COMPUTER = { near: 500_000, detailed: 900_000, calm: 5, jump: 34, most: 70, shadows: 30 }

/** something that was built for the picture and may be put away again */
interface Built { mesh: THREE.Mesh; shadow: THREE.Mesh | null; triangles: number; used: number; /** indices without the things on the roof */ plain: number }
interface House { index: number; floors: number; x: number; y: number; z: number; r: number; /** half of the width, without the height */ wide: number; near: Built | null; parts: (Built | null)[]; form: number }

export class City {
  readonly object = new THREE.Group()
  /** false while parts of the last picture were still coarse: just loaded, or the camera has jumped */
  settled = false
  private things: RoofItem[] = []
  private taken = false
  /** taking the list means: drawing them */
  get roofItems(): RoofItem[] { this.taken = true; const list = this.things; this.things = []; return list }

  private readonly houses: House[] = []
  private data!: CityData
  private site!: Site
  private limits: typeof PHONE = COMPUTER
  private shown!: Pieces
  private thrown!: Pieces
  private ground!: Ground
  private readonly built = new THREE.Group()
  private readonly writer = new MeshWriter()
  private made!: ReturnType<typeof wallMaterial>
  private renderer: THREE.WebGLRenderer | null = null
  /** what still has to go to the chip, a portion for every picture */
  private portions: ((r: THREE.WebGLRenderer) => void)[] = []
  private tick = 0
  private readonly kept = { near: 0, detailed: 0 }
  private readonly spot = new THREE.Vector3(1e9, 0, 0)
  private jump = true
  /** from here on a detailed house throws its own shadow, down to its window sills */
  private exact = DETAILED

  static async load(data: CityData, base: string, options: { phone?: boolean } = {}): Promise<City> {
    const city = new City(), phone = options.phone ?? false
    let last = performance.now()
    const breathe: Breathe = () => {
      if (performance.now() - last < 25) return undefined
      return new Promise((done) => setTimeout(() => { last = performance.now(); done() }))
    }
    const atlas = await loadAtlas(base, phone), bin = await fetch(`${base}world/ground.bin`).then((r) => r.arrayBuffer())
    await city.build(data, bin, textureUniforms(atlas, makeNoise()), phone, breathe)
    return city
  }

  private async build(data: CityData, bin: ArrayBuffer, common: Record<string, THREE.IUniform>, phone: boolean, breathe: Breathe): Promise<void> {
    this.data = data; this.limits = phone ? PHONE : COMPUTER; this.exact = phone ? 45 : DETAILED * 0.8
    const ground = (this.ground = await buildGround(data, bin, common, phone, breathe))
    this.made = wallMaterial(common, phone)

    const prints = new Footprints(data.buildings), plans = findPlans(data.buildings), doors: Site['doors'] = new Map()
    for (const [x, z, heading, i] of data.entrances) { const list = doors.get(i); if (list) list.push({ x, z, heading }); else doors.set(i, [{ x, z, heading }]) }
    const soft = (x: number, z: number): boolean => { const l = ground.layerAt(x, z); return l === LAYER.grass || l === LAYER.soil }
    const site: Site = (this.site = { built: (x, z) => prints.at(x, z) >= 0, soft, plan: (i) => plans[i]!, doors })

    let w = new MeshWriter()
    const t = new MeshWriter(), shown: Range[] = [], thrown: Range[] = [], horizon: Range[] = [], far = new Map<string, number[]>()
    for (const [i, b] of data.buildings.entries()) {
      if (!b.near) { const key = `${Math.floor(b.p[0]! / 500)},${Math.floor(b.p[1]! / 500)}`, list = far.get(key); if (list) list.push(i); else far.set(key, [i]); continue }
      const design = makeDesign(b, i, site)
      w.calm(); wide(w, design); things(w, design, 2); const q = w.piece(); shown.push(q)
      t.calm(); caster(t, design, false); thrown.push(t.piece())
      const top = b.h + 9
      this.houses.push({ index: i, floors: b.floors, x: q.x, y: top / 2, z: q.z, r: Math.hypot(q.r, top / 2), wide: q.r, near: null, parts: Array(partsOf(b.floors)).fill(null), form: 0 })
      this.things.push(...roofPlan(design).items)
      await breathe()
    }
    const pieces = (m: MeshWriter, ranges: Range[], bare: boolean, casts: boolean): Pieces => {
      const { geometry, matrix } = m.packed(false, bare)
      return new Pieces(forget(geometry), ranges, this.made, casts, true, matrix)
    }
    this.shown = pieces(w, shown, false, false); await breathe()
    this.thrown = pieces(t, thrown, true, true)
    // drawn from the sun only (shadow.ts looks at layer 1)
    this.thrown.layers.set(1)
    w = new MeshWriter()
    for (const list of far.values()) { for (const i of list) distant(w, data.buildings[i]!); horizon.push(w.piece()); await breathe() }
    const skyline = pieces(w, horizon, false, true)
    this.object.add(this.shown, this.thrown, skyline, this.built, ground.object)
    this.thrown.visible = skyline.visible = ground.object.visible = false

    const colour = common.cColour!.value as THREE.DataArrayTexture, bump = common.cBump?.value as THREE.DataArrayTexture | undefined, half = colour.image.depth / 2
    for (const a of [phone ? undefined : colour, bump, common.cClouds!.value as THREE.Texture]) if (a) forgetTexture(a)
    const layers = (a: THREE.DataArrayTexture, from: number) => (r: THREE.WebGLRenderer): void => {
      if (from) forgetTexture(a)
      for (let k = from; k < from + half; k++) a.addLayerUpdate(k)
      a.needsUpdate = true; r.initTexture(a)
    }
    this.portions = [
      ...(phone ? [layers(colour, 0), layers(colour, half)] : [colour, bump!].map((a) => (r: THREE.WebGLRenderer) => r.initTexture(a))),
      (r) => { r.initTexture(common.cClouds!.value as THREE.Texture); this.thrown.visible = true }, ...ground.portions, () => { skyline.visible = true; ground.object.visible = true },
    ]
    // the pages of the ground need the renderer, which nobody hands over: the first thing that is drawn brings it along
    this.shown.onBeforeRender = (renderer, _scene, camera) => { this.renderer = renderer; this.shown.cull(camera) }
  }

  /** `time` and `night` reach the materials through surface.ts */
  update(camera: THREE.PerspectiveCamera, pixelsPerMetre: (distance: number) => number, _time: number, _night: number): void {
    this.tick++
    const eye = camera.position, down = camera.getWorldDirection(new THREE.Vector3()), reach = down.y < -0.05 ? eye.y / -down.y : 3000, middle = pixelsPerMetre(reach)
    const spot = eye.clone().addScaledVector(down, reach)
    if (spot.distanceTo(this.spot) * middle > 1500) this.jump = true
    this.spot.copy(spot)
    this.ground.setWide(middle < 1.5)
    const next = this.renderer ? this.portions.shift() : undefined
    if (next) next(this.renderer!)
    else if (this.renderer && !this.portions.length) this.ground.pages.update(this.renderer, camera, 1 / middle)

    // the nearest to the cross first; what is not ready is stood in for by the simpler form
    const until = performance.now() + (this.jump ? this.limits.jump : this.limits.calm), waiting: { h: House; part: number; d: number }[] = []
    const close = this.closest(spot)
    for (let k = 0; k < this.houses.length; k++) {
      const h = this.houses[k]!, scale = pixelsPerMetre(Math.hypot(h.x - eye.x, h.y - eye.y, h.z - eye.z)), seen = scale > NEAR * 0.7 ? needed(h.x, h.y, h.z, h.r) : 0
      let form = 0
      if (seen === 2) {
        const d = Math.hypot(h.x - spot.x, h.z - spot.z)
        if (d <= close.near) {
          if (!h.near) waiting.push({ h, part: -1, d })
          else { h.near.used = this.tick; if (scale > NEAR * (h.form ? 0.9 : 1)) form = 1 }
        }
        if (scale > DETAILED * (h.form === 2 ? 0.85 : 0.94)) {
          let whole = true
          for (let p = 0; p < h.parts.length; p++) {
            const [a, b] = floorsOf(h.floors, p), y0 = a * 3.05, y1 = b * 3.05 + (b === h.floors ? 9 : 0), part = h.parts[p]
            const here = h.parts.length === 1 || needed(h.x, (y0 + y1) / 2, h.z, Math.hypot(h.wide, (y1 - y0) / 2)) === 2
            if (part && here) part.used = this.tick
            if (part) part.mesh.visible = here
            if (here && !part) { whole = false; if (h.near) waiting.push({ h, part: p, d }) }
          }
          if (whole && scale > DETAILED * (h.form === 2 ? 0.85 : 1)) form = 2
        }
      }
      if (form !== 2) for (const p of h.parts) if (p?.mesh.visible) p.mesh.visible = false
      h.form = form
      // the shadow of balconies is worth its draw calls only when it is some pixels wide
      const fine = form > 0 && scale > 5 && Math.hypot(h.x - spot.x, h.z - spot.z) <= close.shadows
      this.shown.show(k, form === 0); this.thrown.show(k, !fine)
      if (h.near) {
        const { mesh, shadow, plain } = h.near, items = !(this.taken && scale > ROOF_ITEMS_FROM)
        mesh.visible = form === 1; shadow!.visible = fine
        mesh.geometry.setDrawRange(0, items ? Infinity : plain)
      }
      if (form === 2) for (const p of h.parts) if (p) p.mesh.castShadow = scale > this.exact
    }
    waiting.sort((a, b) => a.d - b.d)
    let open = waiting.length
    for (const { h, part } of waiting) { if (performance.now() > until) break; this.construct(h, part); open-- }
    if (this.kept.near > this.limits.near) this.forgetOld('near')
    if (this.kept.detailed > this.limits.detailed) this.forgetOld('detailed')
    this.settled = !!this.renderer && !this.portions.length && this.ground.pages.complete && !open && !waiting.length
    if (this.settled) this.jump = false
  }

  private readonly far: number[] = []
  /** how far from the cross the near forms and their shadows reach, so that there are never too many of them */
  private closest(spot: THREE.Vector3): { near: number; shadows: number } {
    const d = this.far, { most, shadows } = this.limits
    d.length = 0
    for (const h of this.houses) if (needed(h.x, h.y, h.z, h.r) === 2) d.push(Math.hypot(h.x - spot.x, h.z - spot.z))
    if (d.length <= shadows) return { near: Infinity, shadows: Infinity }
    d.sort((a, b) => a - b)
    return { near: d[most] ?? Infinity, shadows: d[shadows] ?? Infinity }
  }

  /** part -1: the near form */
  private construct(h: House, part: number): void {
    const w = this.writer, design: Design = makeDesign(this.data.buildings[h.index]!, h.index, this.site)
    const mesh = (bare: boolean): THREE.Mesh => {
      const { geometry, matrix } = w.packed(true, bare), m = new THREE.Mesh(forget(geometry), this.made.material)
      m.matrixAutoUpdate = false; m.matrix.copy(matrix); m.matrixWorldNeedsUpdate = true; m.customDepthMaterial = this.made.depth; m.visible = false
      this.built.add(m)
      return m
    }
    w.reset(); w.calm()
    if (part >= 0) {
      detail(w, design, part)
      h.parts[part] = { mesh: mesh(false), shadow: null, triangles: w.indices / 3, used: this.tick, plain: w.indices }; this.kept.detailed += w.indices / 3
      return
    }
    simple(w, design); const plain = w.indices; w.calm(); things(w, design, 0)
    const seen = mesh(false), triangles = w.indices / 3
    w.reset(); w.calm(); caster(w, design, true)
    const shadow = mesh(true); shadow.castShadow = true; shadow.layers.set(1)
    h.near = { mesh: seen, shadow, triangles: triangles + w.indices / 6, used: this.tick, plain }; this.kept.near += h.near.triangles
  }

  /** puts away what has not been looked at for the longest time */
  private forgetOld(kind: 'near' | 'detailed'): void {
    const all: { b: Built; drop: () => void }[] = []
    for (const h of this.houses) {
      if (kind === 'near') { if (h.near) all.push({ b: h.near, drop: () => { h.near = null } }) } else h.parts.forEach((p, i) => { if (p) all.push({ b: p, drop: () => { h.parts[i] = null } }) })
    }
    all.sort((a, b) => a.b.used - b.b.used)
    for (const { b, drop } of all) {
      if (this.kept[kind] < this.limits[kind] * 0.85 || b.used > this.tick - 3) break
      for (const m of [b.mesh, b.shadow]) if (m) { this.built.remove(m); m.geometry.dispose() }
      this.kept[kind] -= b.triangles; drop()
    }
  }
}
