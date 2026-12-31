/**
 * Ground and buildings. Everything is in world coordinates and made by a few materials, so that a whole district is a handful of draw calls.
 *
 * A house has these forms, chosen by the pixels a metre has on the screen:
 *   wide      under 2.4: flat walls, windows and balconies drawn by the shader
 *   simple    from 2.4: balconies, air conditioners and screens stand out as plain boxes
 *   detailed  from 13: every window and rail is real; built when it is first needed and kept for a while
 *   shadow    never seen, only thrown (near and far form)
 * What stands on the roofs is offered as `roofItems` to whoever draws such things. Whoever takes the list draws them from ROOF_ITEMS_FROM pixels
 * a metre on; smaller ones stay part of the houses, a few faces each. If nobody takes it, the simple ones are always there.
 */
import * as THREE from 'three'
import type { CityData } from '../../contracts.ts'
import { needed } from '../surface.ts'
import { detail } from './detail.ts'
import { findPlans, Footprints, makeDesign, type Design, type Site } from './design.ts'
import { batch, buildGround, type Breathe, type Ground } from './ground.ts'
import { MeshWriter } from './mesh.ts'
import { roofPlan, type RoofItem } from './roof.ts'
import { caster, distant, simple, things, wide } from './simple.ts'
import { loadAtlas, makeNoise, textureUniforms } from './textures.ts'
import { wallMaterial } from './walls.ts'

const SIMPLE = 2.4, DETAILED = 13
/** pixels a metre from which other code draws the things on the roofs */
export const ROOF_ITEMS_FROM = 9
/** triangles of detailed houses that are kept, about 90 bytes each */
const BUDGET = 1_200_000

/** numbers of the house's forms in the two batches */
interface House { design: Design; x: number; y: number; z: number; r: number; first: number; form: number; close: THREE.Mesh | null; triangles: number; used: number; items: boolean }

export class City {
  readonly object = new THREE.Group()
  /** false while parts of the last picture were still coarse, because the camera has just moved far */
  get settled(): boolean { return this.ground.pages.complete }
  private readonly things: RoofItem[] = []
  private taken = false
  /** taking the list means: drawing them */
  get roofItems(): RoofItem[] { this.taken = true; return this.things }

  private readonly houses: House[] = []
  /** wide, simple and roof things of every house, in this order */
  private shown!: THREE.BatchedMesh
  /** shadows: far and near form */
  private thrown!: THREE.BatchedMesh
  private ground!: Ground
  private readonly detailed = new THREE.Group()
  private readonly writer = new MeshWriter()
  private made!: ReturnType<typeof wallMaterial>
  private renderer: THREE.WebGLRenderer | null = null
  private tick = 0
  private kept = 0
  /** from here on a detailed house throws its own shadow, down to its window sills */
  private exact = DETAILED

  static async load(data: CityData, base: string, options: { phone?: boolean } = {}): Promise<City> {
    const city = new City()
    const [atlas, bin] = await Promise.all([loadAtlas(base), fetch(`${base}world/ground.bin`).then((r) => r.arrayBuffer())])
    let last = performance.now()
    const breathe: Breathe = () => {
      if (performance.now() - last < 30) return undefined
      return new Promise((done) => setTimeout(() => { last = performance.now(); done() }))
    }
    await city.build(data, bin, textureUniforms(atlas, makeNoise()), options.phone ?? false, breathe)
    return city
  }

  private async build(data: CityData, bin: ArrayBuffer, common: Record<string, THREE.IUniform>, phone: boolean, breathe: Breathe): Promise<void> {
    this.ground = await buildGround(data, bin, common, phone, breathe)
    this.object.add(this.ground.object)
    this.made = wallMaterial(common, phone)
    this.exact = phone ? 26 : DETAILED * 0.8

    const prints = new Footprints(data.buildings), plans = findPlans(data.buildings), doors: Site['doors'] = new Map(), w = this.writer
    for (const [x, z, heading, i] of data.entrances) { const list = doors.get(i); if (list) list.push({ x, z, heading }); else doors.set(i, [{ x, z, heading }]) }
    const site: Site = { built: (x, z) => prints.at(x, z) >= 0, plan: (i) => plans[i]!, doors }

    const shown: THREE.BufferGeometry[] = [], thrown: THREE.BufferGeometry[] = [], far = new Map<string, number[]>()
    for (const [i, b] of data.buildings.entries()) {
      if (!b.near) { const key = `${Math.floor(b.p[0]! / 500)},${Math.floor(b.p[1]! / 500)}`, list = far.get(key); if (list) list.push(i); else far.set(key, [i]); continue }
      const design = makeDesign(b, i, site), first = shown.length
      w.reset(); wide(w, design); things(w, design, 2); shown.push(w.geometry())
      w.reset(); simple(w, design); const g = w.geometry(); shown.push(g)
      w.reset(); things(w, design, 0); const items = w.indices > 0; if (!items) w.tri(w.add(0, 0, 0, 0, 1, 0, 0, 0), 0, 0); shown.push(w.geometry())
      w.reset(); caster(w, design, false); thrown.push(w.bare())
      w.reset(); caster(w, design, true); thrown.push(w.bare())
      const s = g.boundingSphere!
      this.houses.push({ design, x: s.center.x, y: s.center.y, z: s.center.z, r: s.radius, first, form: -1, close: null, triangles: 0, used: 0, items })
      this.things.push(...roofPlan(design).items)
      await breathe()
    }
    this.shown = batch(shown, this.made, false)
    this.thrown = batch(thrown, this.made, true)
    // drawn from the sun only (shadow.ts looks at layer 1)
    this.thrown.layers.set(1)
    await breathe()
    const horizon: THREE.BufferGeometry[] = []
    for (const list of far.values()) { w.reset(); for (const i of list) distant(w, data.buildings[i]!); if (w.indices) horizon.push(w.geometry()); await breathe() }
    this.object.add(this.shown, this.thrown, batch(horizon, this.made, true), this.detailed)

    // the pages of the ground need the renderer, which nobody hands over: the first thing that is drawn brings it along
    const mesh = this.shown, cull = mesh.onBeforeRender
    mesh.onBeforeRender = (renderer, scene, camera, geometry, material, group) => {
      if (!this.renderer) { this.renderer = renderer; this.pages() }
      cull.call(mesh, renderer, scene, camera, geometry, material, group)
    }
    this.shown.renderOrder = -1
  }

  private view: { camera: THREE.PerspectiveCamera; metres: number } | null = null
  private pages(): void { if (this.renderer && this.view) this.ground.pages.update(this.renderer, this.view.camera, this.view.metres) }

  /** `time` and `night` reach the materials through surface.ts */
  update(camera: THREE.PerspectiveCamera, pixelsPerMetre: (distance: number) => number, _time: number, _night: number): void {
    this.tick++
    const eye = camera.position, down = camera.getWorldDirection(new THREE.Vector3()), reach = down.y < -0.05 ? eye.y / -down.y : 3000
    const middle = pixelsPerMetre(reach)
    this.view = { camera, metres: 1 / middle }
    this.ground.setWide(middle < 1.5)
    this.pages()

    // after a jump everything in the picture is built at once; while zooming in, one house a picture, before it is needed
    let spare = 1
    for (const h of this.houses) {
      const scale = pixelsPerMetre(Math.hypot(h.x - eye.x, h.y - eye.y, h.z - eye.z)), seen = scale > DETAILED * 0.6 ? needed(h.x, h.y, h.z, h.r) : 0
      const wanted = seen === 2 && scale > (h.close?.visible ? DETAILED * 0.85 : DETAILED)
      if (seen === 2 && !h.close && (wanted || spare-- > 0)) this.construct(h)
      if (h.close && seen === 2) h.used = this.tick
      const form = wanted ? 2 : scale > (h.form > 0 ? SIMPLE * 0.9 : SIMPLE) ? 1 : 0, items = form > 0 && h.items && !(this.taken && scale > ROOF_ITEMS_FROM)
      if (form !== h.form) {
        h.form = form
        if (h.close) h.close.visible = wanted
        this.shown.setVisibleAt(h.first, form === 0); this.shown.setVisibleAt(h.first + 1, form === 1)
        const k = (h.first / 3) * 2
        this.thrown.setVisibleAt(k, form === 0); this.thrown.setVisibleAt(k + 1, form > 0)
      }
      if (h.close) h.close.castShadow = scale > this.exact
      this.shown.setVisibleAt(h.first + 2, items)
    }
    if (this.kept > BUDGET) this.forget()
  }

  private construct(h: House): void {
    const w = this.writer
    w.reset(); detail(w, h.design)
    const mesh = new THREE.Mesh(w.geometry(), this.made.material)
    mesh.customDepthMaterial = this.made.depth; mesh.visible = false; mesh.matrixAutoUpdate = false
    this.detailed.add(mesh)
    h.close = mesh; h.triangles = w.indices / 3; h.used = this.tick; this.kept += h.triangles
  }

  /** drops the detailed houses that have not been looked at for the longest time */
  private forget(): void {
    const old = this.houses.filter((h) => h.close && !h.close.visible && h.used < this.tick - 30).sort((a, b) => a.used - b.used)
    for (const h of old) {
      if (this.kept < BUDGET * 0.8) break
      this.detailed.remove(h.close!); h.close!.geometry.dispose(); h.close = null; this.kept -= h.triangles
    }
  }
}
