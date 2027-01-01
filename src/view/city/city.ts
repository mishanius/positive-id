/**
 * Ground and buildings. A whole district is a handful of draw calls; what is seen larger is built when it comes into the picture and put away again
 * when nobody has looked at it for a while, so that a phone never holds more than it shows.
 *
 * A house has these forms, chosen by the pixels a metre has on the screen:
 *   far       flat walls, windows and balconies drawn by the shader; all houses, always there, finished at home (tools/city)
 *   near      from 2.4: balconies, air conditioners and screens stand out as plain boxes, and it throws their shadows
 *   detailed  from 13: every window and rail is real; towers in parts of eight floors
 * Around the centre, out to `reach`, the far form is still lighter (outer.ts); seen close these houses are as good as those in the centre. Behind them
 * boxes go on to the horizon.
 *
 * Three files, in the order of need: houses.bin is all that the first picture takes, ground.bin with the surfaces makes the ground sharp, ring.bin brings
 * the city around the centre. The last two are waited for by nobody: they go to the chip in short jobs, one for every picture.
 *
 * What stands on the roofs is offered as `roofItems` to whoever draws such things. Whoever takes the list draws them from ROOF_ITEMS_FROM pixels
 * a metre on; smaller ones stay part of the houses, a few faces each. If nobody takes it, the simple ones are always there.
 */
import * as THREE from 'three'
import type { CityData } from '../../contracts.ts'
import { blocksWork, loadBlocks } from '../../load/blocks.ts'
import { needed, shared } from '../surface.ts'
import { detail, floorsOf, partsOf } from './detail.ts'
import { findPlans, Footprints, makeDesign, type Garden, type Site } from './design.ts'
import { Ground, type Job } from './ground.ts'
import { forget, MeshWriter } from './mesh.ts'
import { Pieces } from './pieces.ts'
import type { RoofItem } from './roof.ts'
import { LOOK_BYTES, readLook, type Look } from './looks.ts'
import { Sections } from './sections.ts'
import { caster, simple, things } from './simple.ts'
import { builds, early, skins, type Skins } from './skins.ts'
import { forgetTexture, loadAtlas, makeNoise } from './textures.ts'

const NEAR = 2.4, DETAILED = 13
/** pixels a metre from which other code draws the things on the roofs */
export const ROOF_ITEMS_FROM = 9
/** half side of the land in ground.bin */
const CENTRE = 700
/**
 * triangles that are kept of the near and of the detailed form, 55 bytes each; milliseconds to build new ones in one picture, usually and after a
 * jump; how many houses may stand there in their near form and throw its shadow: each is a draw call, the nearest to the cross come first; and how many
 * triangles of detailed houses one picture may hold: a low view through the towers would take in half a district
 */
const PHONE = { near: 80_000, detailed: 90_000, calm: 7, jump: 24, most: 28, shadows: 12, rich: 170_000 }, COMPUTER = { near: 500_000, detailed: 900_000, calm: 5, jump: 34, most: 70, shadows: 30, rich: 900_000 }

/** something that was built for the picture and may be put away again */
interface Built { mesh: Pieces; shadow: Pieces | null; triangles: number; used: number; /** indices without the things on the roof, and with them */ plain: number; whole: number }
interface House { index: number; /** its far form and its shadow: which piece of which mesh */ far: Pieces; dark: Pieces; piece: number; floors: number; x: number; y: number; z: number; r: number; /** half of the width, without the height */ wide: number; near: Built | null; parts: (Built | null)[]; form: number; /** triangles of its detailed form in the picture, as far as known */ cost: number }

export class City {
  readonly object = new THREE.Group()
  /** false while parts of the last picture were still coarse: just loaded, or the camera has jumped */
  settled = false
  /** everything has arrived, the ring too */
  whole = false
  private things: RoofItem[] = []
  private taken = false
  /** taking the list means: drawing them */
  get roofItems(): RoofItem[] { this.taken = true; const list = this.things; this.things = []; return list }

  private readonly data: CityData
  private readonly skins: Skins
  private readonly ground: Ground
  private readonly limits: typeof PHONE
  private readonly houses: House[] = []
  /** the far form of the houses in the centre */
  private readonly shown: Pieces
  /** walls and hedges round the gardens of the blocks */
  private fences: Pieces | null = null
  private readonly built = new THREE.Group()
  private readonly writer = new MeshWriter()
  /** what the grammar has to know to draw a house from near by; null until that is there. And of how many houses it knows */
  private site: Site | null = null
  private known = 0
  private readonly gardens = new Map<number, Garden>()
  private readonly looks = new Map<number, Look>()
  private ready = false
  private renderer: THREE.WebGLRenderer | null = null
  /** what still has to go to the chip, one for every picture */
  private readonly jobs: Job[] = []
  private tick = 0
  private readonly kept = { near: 0, detailed: 0 }
  private readonly spot = new THREE.Vector3(1e9, 0, 0)
  private jump = true
  /** from here on a detailed house throws its own shadow, down to its window sills */
  private readonly exact: number

  /**
   * The materials, before there is a city: small meshes made like the real ones, to build the shaders with while the files are on their way. `first` is
   * all that the first picture needs. (The shader that paints the ground is built by the city itself, once it is on the screen.)
   */
  static early(options: { phone: boolean }): { first: THREE.Mesh[]; later: THREE.Mesh[] } { return early(options.phone) }

  /** `blocks`: the chip reads ASTC (load/blocks.ts) */
  static async load(data: CityData, base: string, options: { phone?: boolean; blocks?: boolean } = {}): Promise<City> {
    const phone = options.phone ?? false, blocks = options.blocks ?? asks(), made = skins(phone), file = async (name: string): Promise<Sections> => {
      const r = await fetch(`${base}city/${name}.bin`)
      if (!r.ok) throw new Error(`city/${name}.bin: ${r.status}`)
      return new Sections(await r.arrayBuffer(), name)
    }
    const houses = file('houses')
    // while the line is busy
    made.common.cClouds!.value = makeNoise()
    const first = await houses, stamp = (data as { stamp?: string }).stamp
    if (stamp && first.head.stamp !== stamp) console.error(`the houses belong to map ${first.head.stamp || 'without a stamp'}, this is ${stamp}: run tools/city/finish.ts`)
    made.common.cSize!.value = first.head.numbers.sizes!
    if (phone && blocks) made.pages.setOver(flat(await loadBlocks(`${base}city/over.bin`, { wrap: THREE.ClampToEdgeWrapping, min: THREE.LinearFilter })))
    const city = new City(data, first, made)
    void city.rest(base, file, blocks).catch((e: unknown) => console.error('the city stays coarse', e))
    return city
  }

  private constructor(data: CityData, file: Sections, made: Skins) {
    this.data = data; this.skins = made; this.limits = made.phone ? PHONE : COMPUTER; this.exact = made.phone ? 45 : DETAILED * 0.8
    this.shown = file.pieces('houses', made.far, false)
    const dark = file.pieces('shadows', made.far, true), ranges = file.ranges('houses')
    // drawn from the sun only (shadow.ts looks at layer 1)
    dark.layers.set(1)
    // an empty piece: somebody else draws this house
    ranges.forEach((q, i) => { if (q.count) this.house(i, i, this.shown, dark, q, data.buildings[i]!.floors, data.buildings[i]!.h) })
    const where = file.get<Float32Array>('items.where'), name = file.get<Uint8Array>('items.name'), turn = file.get<Uint16Array>('items.turn'), scale = file.get<Uint8Array>('items.scale'), names = file.head.words.items!
    for (let i = 0; i < name.length; i++) this.things.push({ name: names[name[i]!]!, x: where[i * 3]!, y: where[i * 3 + 1]!, z: where[i * 3 + 2]!, heading: (turn[i]! / 32768) * Math.PI, scale: scale[i]! / 100 })
    this.ground = new Ground(made, file)
    for (const m of [this.shown, dark]) forget(m.geometry)
    this.object.add(this.shown, dark, this.built, this.ground.object)
    forgetTexture(made.common.cClouds!.value as THREE.Texture)
    // the jobs need the renderer, which nobody hands over: the first thing that is drawn brings it along
    this.shown.onBeforeRender = (renderer, _scene, camera) => { this.renderer = renderer; this.shown.cull(camera) }
  }

  private house(index: number, piece: number, far: Pieces, dark: Pieces, q: { x: number; z: number; r: number }, floors: number, h: number): void {
    const top = h + 9
    this.houses.push({ index, far, dark, piece, floors, x: q.x, y: top / 2, z: q.z, r: Math.hypot(q.r, top / 2), wide: q.r, near: null, parts: Array(partsOf(floors)).fill(null), form: 0, cost: 9000 })
  }

  /** what comes while the menu stands: surfaces and ground of the centre, then the city around it */
  private async rest(base: string, file: (name: string) => Promise<Sections>, blocks: boolean): Promise<void> {
    const { common, phone, pages, bake, near } = this.skins, skin = blocks && phone ? loadBlocks(`${base}city/skins.bin`, { anisotropy: 4 }).then((colour) => ({ colour, bump: null })) : loadAtlas(base, phone)
    const fine = await file('ground'), put = (u: THREE.IUniform, t: THREE.Texture): Job => (r) => { r.initTexture(t); (u.value as THREE.Texture).dispose(); u.value = t }
    const { colour, bump } = await skin
    for (const t of [colour, bump]) if (t && (t as THREE.DataArrayTexture).isDataArrayTexture) forgetTexture(t)
    this.jobs.push(put(common.cColour!, colour), ...(bump ? [put(common.cBump!, bump)] : []), ...this.ground.centre(fine), () => {
      const list = fine.get<Float32Array>('gardens')
      for (let i = 0; i < list.length; i += 13) {
        const [index, x, z, axis, u0, u1, v0, v1, walls, street, high, a, b] = [...list.subarray(i, i + 13)] as [number, number, number, number, number, number, number, number, number, number, number, number, number]
        this.gardens.set(index, { x, z, axis, u0, u1, v0, v1, walls: [(walls & 1) > 0, (walls & 2) > 0, (walls & 4) > 0, (walls & 8) > 0], street, high, a, b })
      }
      const looks = fine.get<Uint8Array>('looks')
      for (let i = 0; i < looks.length / LOOK_BYTES; i++) this.looks.set(i, readLook(looks, i * LOOK_BYTES))
      this.ready = true
      this.fences = fine.pieces('fences', this.skins.far, true); forget(this.fences.geometry); this.object.add(this.fences)
    }, ...(builds ? [] : [this.build(this.painterMesh(), bake), this.build(early(phone).later[0]!, near.material)]))

    const ring = await file('ring'), numbers = ring.get<Float32Array>('numbers'), seen = ring.get<Uint8Array>('looks')
    this.jobs.push(...this.ground.ring(ring), () => { const sky = ring.pieces('horizon', this.skins.far, false); forget(sky.geometry); this.object.add(sky) })
    for (let k = 0, at = 0; at < numbers.length; k++) {
      const from = at
      while (at < numbers.length && numbers[at] === k) at += 4
      this.jobs.push(() => {
        const far = ring.pieces(`houses ${k}`, this.skins.far, false), dark = ring.pieces(`shadows ${k}`, this.skins.far, true)
        dark.layers.set(1); for (const m of [far, dark]) forget(m.geometry)
        ring.ranges(`houses ${k}`).forEach((q, i) => { this.looks.set(numbers[from + i * 4 + 1]!, readLook(seen, (from / 4 + i) * LOOK_BYTES)); this.house(numbers[from + i * 4 + 1]!, i, far, dark, q, numbers[from + i * 4 + 2]!, numbers[from + i * 4 + 3]!) })
        this.object.add(far, dark)
      })
    }
    // a computer paints the small picture itself, as soon as it has the brush
    const when = (job: Job): Job => { const again: Job = (r) => { if (bake.visible) job(r); else this.jobs.unshift(again) }; return again }
    this.jobs.push(...(blocks && phone ? [] : pages.paintOver().map(when)), () => { this.whole = true })
  }

  /** a mesh of nothing for the shader that paints the ground */
  painterMesh(): THREE.Mesh {
    const { bake } = this.skins, g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)).setAttribute('aMat', new THREE.BufferAttribute(new Uint8Array(12), 4))
    return new Pieces(g.setIndex([0, 1, 2]), [{ start: 0, count: 3, x: 0, y: 0, z: 0, r: 1e6 }], { material: bake, depth: bake }, false)
  }
  /** for tools/city: steps that paint the small picture of all the ground, anew and in this size */
  painter(px: number): ReturnType<Ground['pages']['paintOver']> { return this.ground.pages.paintOver(px) }
  get pages(): Ground['pages'] { return this.ground.pages }

  /** builds a shader while the page goes on; what wears it stays away until then */
  private build(mesh: THREE.Mesh, material: THREE.Material): Job {
    material.visible = false
    const into = new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType })
    return (r) => {
      material.visible = true
      const before = r.getRenderTarget(); r.setRenderTarget(into); const ready = r.compileAsync(mesh, new THREE.PerspectiveCamera()); r.setRenderTarget(before)
      material.visible = false; void ready.then(() => { material.visible = true; into.dispose() })
    }
  }

  /** The neighbours, for those houses that the page itself has to draw. */
  private survey(): void {
    const { buildings, entrances } = this.data, prints = new Footprints(buildings), plans = findPlans(buildings), doors: Site['doors'] = new Map()
    for (const [x, z, heading, i] of entrances) { const list = doors.get(i); if (list) list.push({ x, z, heading }); else doors.set(i, [{ x, z, heading }]) }
    this.site = { built: (x, z) => { const i = prints.at(x, z); return i < 0 ? 0 : buildings[i]!.h }, plan: (i) => plans[i]!, doors, garden: (i) => this.gardens.get(i) ?? null, look: (i) => this.looks.get(i) ?? {} }
    this.known = buildings.length
  }

  /** `time` and `night` reach the materials through surface.ts */
  update(camera: THREE.PerspectiveCamera, pixelsPerMetre: (distance: number) => number, _time: number, _night: number): void {
    this.tick++
    const eye = camera.position, down = camera.getWorldDirection(new THREE.Vector3()), reach = down.y < -0.05 ? eye.y / -down.y : 3000, middle = pixelsPerMetre(reach)
    const spot = eye.clone().addScaledVector(down, reach)
    if (spot.distanceTo(this.spot) * middle > 1500) this.jump = true
    this.spot.copy(spot)
    this.ground.setWide(middle < 1.5)
    if (this.fences) this.fences.visible = middle > 1.5
    // again when the map has got its whole ring: `reach` is the last thing that it brings
    if (this.ready && (!this.site || (this.data.reach !== undefined && this.known !== this.data.buildings.length))) this.survey()
    if (this.renderer) {
      const { pages, bake } = this.skins
      this.jobs.shift()?.(this.renderer)
      pages.reach = !bake.visible || !this.ground.fine ? 0 : this.ground.all ? Infinity : CENTRE
      pages.update(this.renderer, camera, shared.sfFine.value / middle)
    }

    // the nearest to the cross first; what is not ready is stood in for by the simpler form
    const until = performance.now() + (this.jump ? this.limits.jump : this.limits.calm), waiting: { h: House; part: number; d: number }[] = []
    const close = this.closest(spot, eye, pixelsPerMetre), able = this.site && this.skins.near.material.visible
    for (const h of this.houses) {
      const scale = pixelsPerMetre(Math.hypot(h.x - eye.x, h.y - eye.y, h.z - eye.z)), seen = scale > NEAR * 0.7 ? needed(h.x, h.y, h.z, h.r) : 0
      let form = 0
      if (seen === 2 && able && this.stands(h)) {
        const d = Math.hypot(h.x - spot.x, h.z - spot.z)
        if (d <= close.near) {
          if (!h.near) waiting.push({ h, part: -1, d })
          else { h.near.used = this.tick; if (scale > NEAR * (h.form ? 0.9 : 1)) form = 1 }
        }
        if (scale > DETAILED * (h.form === 2 ? 0.85 : 0.94) && d <= close.detailed) {
          let whole = true, cost = 0
          for (let p = 0; p < h.parts.length; p++) {
            const [a, b] = floorsOf(h.floors, p), y0 = a * 3.05, y1 = b * 3.05 + (b === h.floors ? 9 : 0), part = h.parts[p]
            const here = h.parts.length === 1 || needed(h.x, (y0 + y1) / 2, h.z, Math.hypot(h.wide, (y1 - y0) / 2)) === 2
            if (part && here) { part.used = this.tick; cost += part.triangles }
            if (part) part.mesh.visible = here
            if (here && !part) { whole = false; if (h.near) waiting.push({ h, part: p, d }) }
          }
          if (whole) h.cost = cost
          if (whole && scale > DETAILED * (h.form === 2 ? 0.85 : 1)) form = 2
        }
      }
      if (form !== 2) for (const p of h.parts) if (p?.mesh.visible) p.mesh.visible = false
      h.form = form
      // the shadow of balconies is worth its draw calls only when it is some pixels wide
      const fine = form > 0 && scale > 5 && Math.hypot(h.x - spot.x, h.z - spot.z) <= close.shadows
      h.far.show(h.piece, form === 0); h.dark.show(h.piece, !fine)
      if (h.near) {
        // nobody else knows the roofs of the outer houses
        const { mesh, shadow, plain, whole } = h.near
        mesh.visible = form === 1; shadow!.visible = fine
        mesh.ranges[0]!.count = h.far !== this.shown || !(this.taken && scale > ROOF_ITEMS_FROM) ? whole : plain
      }
      if (form === 2) for (const p of h.parts) if (p) p.mesh.castShadow = scale > this.exact
    }
    waiting.sort((a, b) => a.d - b.d)
    let open = waiting.length
    for (const { h, part } of waiting) { if (performance.now() > until) break; this.construct(h, part); open-- }
    if (this.kept.near > this.limits.near) this.forgetOld('near')
    if (this.kept.detailed > this.limits.detailed) this.forgetOld('detailed')
    this.settled = !!able && this.ground.pages.complete && !open && !waiting.length
    if (this.settled) this.jump = false
  }

  private readonly far: number[] = []
  private readonly rich: { d: number; cost: number }[] = []
  /** how far from the cross the detailed and the near forms and their shadows reach, so that there are never too many of them */
  private closest(spot: THREE.Vector3, eye: THREE.Vector3, pixelsPerMetre: (distance: number) => number): { detailed: number; near: number; shadows: number } {
    const d = this.far, rich = this.rich, { most, shadows } = this.limits
    d.length = 0; rich.length = 0
    for (const h of this.houses) if (needed(h.x, h.y, h.z, h.r) === 2) {
      const away = Math.hypot(h.x - spot.x, h.z - spot.z)
      d.push(away); if (pixelsPerMetre(Math.hypot(h.x - eye.x, h.y - eye.y, h.z - eye.z)) > DETAILED * 0.85) rich.push({ d: away, cost: h.cost })
    }
    rich.sort((a, b) => a.d - b.d)
    let detailed = Infinity, sum = 0
    for (const q of rich) { sum += q.cost; if (sum > this.limits.rich && q !== rich[0]) { detailed = q.d - 0.01; break } }
    if (d.length <= shadows) return { detailed, near: Infinity, shadows: Infinity }
    d.sort((a, b) => a - b)
    return { detailed, near: d[most] ?? Infinity, shadows: d[shadows] ?? Infinity }
  }

  /** has the map brought this house yet? (After a fall the page may keep a shorter list, with other numbers.) */
  private stands(h: House): boolean {
    const p = this.data.buildings[h.index]?.p
    return !!p && Math.hypot(p[0]! - h.x, p[1]! - h.z) < h.wide + 2
  }

  /** part -1: the near form */
  private construct(h: House, part: number): void {
    const w = this.writer, design = makeDesign(this.data.buildings[h.index]!, h.index, this.site!)
    const mesh = (bare: boolean): Pieces => {
      const { geometry, matrix } = w.packed(true, bare), m = new Pieces(forget(geometry), [{ start: 0, count: w.indices, x: h.x, y: h.y, z: h.z, r: h.r + 3 }], { material: this.skins.near.material, depth: this.skins.far.depth }, false, true, matrix)
      m.visible = false; this.built.add(m)
      return m
    }
    w.reset(); w.calm()
    if (part >= 0) {
      detail(w, design, part)
      h.parts[part] = { mesh: mesh(false), shadow: null, triangles: w.indices / 3, used: this.tick, plain: w.indices, whole: w.indices }; this.kept.detailed += w.indices / 3
      return
    }
    simple(w, design); const plain = w.indices; w.calm(); things(w, design, 0)
    const seen = mesh(false), whole = w.indices
    w.reset(); w.calm(); caster(w, design, true)
    const shadow = mesh(true); shadow.castShadow = true; shadow.layers.set(1)
    h.near = { mesh: seen, shadow, triangles: whole / 3 + w.indices / 6, used: this.tick, plain, whole }; this.kept.near += h.near.triangles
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

/** one picture out of a file of layers */
function flat(t: THREE.CompressedArrayTexture): THREE.CompressedTexture {
  const { width, height } = t.image, one = new THREE.CompressedTexture(t.mipmaps!.slice(0, 1) as THREE.CompressedTextureMipmap[], width, height, t.format)
  one.colorSpace = t.colorSpace; one.minFilter = one.magFilter = THREE.LinearFilter; one.needsUpdate = true
  one.onUpdate = () => { one.mipmaps = []; one.onUpdate = null }
  return one
}

/** until somebody tells: a small canvas asks the chip */
function asks(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2')
  if (!gl) return false
  const yes = blocksWork(gl); gl.getExtension('WEBGL_lose_context')?.loseContext()
  return yes
}
