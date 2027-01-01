/**
 * Things that stand still, by the thousand. They are kept in blocks of 100 m; for every picture the blocks (and close by the single things)
 * that can be seen are copied into one list for each model and level, and each list is one instanced call. A list that did not change is not sent again.
 */
import * as THREE from 'three'
import { needed } from '../surface.ts'
import { Budget, many, triangles } from './files.ts'

export interface Level {
  geometry: THREE.BufferGeometry; material: THREE.Material; depth: THREE.Material
  /** a simpler shape that throws the shadow; without it the level throws its own */
  thrower?: THREE.BufferGeometry
  /** drawn after everything with a smaller number */
  order?: number
}
export interface Model {
  /** finest first; a level may be null: then nothing is drawn, or it comes later (`bring`). Models that share the same level object are drawn in one call */
  levels: (Level | null)[]
  /** pixels a metre from which each level is drawn; under the last one nothing is */
  from: number[]
  /** a ball around it at scale 1: height of the middle, radius */
  middle: number; radius: number
  /** in a field that melts (three levels): 0 or 1, models with the same limits */
  group?: number
}
/**
 * What stands somewhere, eight numbers each: x, y, z, turn, scale, one number 0..1 for all that is accidental about it, index of the model, one more for
 * its own use. In a field that `melts` the shader finds up to 0.49 added to the index: this level is coming, and draws so large a share of its dots; or
 * taken from it: it is going, and draws the others.
 */
export type Things = Float32Array

const BLOCK = 100
/** from this scale on every single thing is tested, below it whole blocks are taken */
const SINGLE = 3
/** in a field that melts one level takes the place of the other in so many seconds, and never turns back for less than this share of a limit */
const MELT = 0.35, FIRM = 0.03
interface List { meshes: THREE.Mesh<THREE.InstancedBufferGeometry>[]; data: THREE.InstancedInterleavedBuffer; count: number; mark: number; sent: number; triangles: number }
interface Block { x: number; y: number; z: number; r: number; first: number; count: number; /** model, how many of it, next model ... */ share: number[]; /** how far the first and the second level have come, for both groups; the picture in which that was last true */ mix: [number, number, number, number]; last: number }

export class Field {
  readonly object = new THREE.Group()
  private readonly models: Model[]
  private readonly name: string
  private readonly melts: boolean
  private readonly lists: (List | null)[][]
  private readonly flat: List[] = []
  private readonly blocks: Block[] = []
  /** the things block by block; the shader sees their numbers as aPlace and aLook */
  private all: Things = new Float32Array(0)
  private readonly budget: Budget
  /** for each model the triangles of its levels */
  private readonly weight: number[][]
  /** under this many pixels a metre nothing is drawn at all */
  private readonly least: number
  /** by group: the limits of its models */
  private readonly limits: number[][] = []
  /** what `needed` said about each thing in this picture */
  private sight = new Uint8Array(0)

  /** `budget`: triangles in one picture; over it the simpler levels come sooner */
  constructor(models: Model[], limit: number, name: string, melts = false) {
    this.models = models; this.name = name; this.melts = melts
    this.budget = new Budget(limit)
    this.least = Math.min(...models.map((m) => (m.levels.length > m.from.length && m.levels.at(-1) ? 0 : m.from.at(-1)!)))
    for (const m of models) this.limits[m.group ?? 0] ??= m.from
    const made = new Map<object, List>()
    this.lists = models.map((m) => m.levels.map((level) => {
      if (!level) return null
      const l = made.get(level) ?? this.list(level)
      made.set(level, l)
      return l
    }))
    this.weight = this.lists.map((levels) => levels.map((l) => l?.triangles ?? 0))
  }

  /** More things, at the start and later. They are put in the order of their blocks: counted first, then each goes straight to its place. */
  add(things: Things): void {
    const n = things.length / 8, before = this.all.length / 8, all = new Float32Array(this.all.length + things.length), { models, blocks } = this
    all.set(this.all)
    let left = Infinity, right = -Infinity, near = Infinity, away = -Infinity
    for (let o = 0; o < things.length; o += 8) { const x = things[o]!, z = things[o + 2]!; if (x < left) left = x; if (x > right) right = x; if (z < near) near = z; if (z > away) away = z }
    const wide = n ? Math.floor((right - left) / BLOCK) + 1 : 0, deep = n ? Math.floor((away - near) / BLOCK) + 1 : 0, next = new Uint32Array(wide * deep + 1), of = new Uint32Array(n)
    for (let i = 0; i < n; i++) next[(of[i] = Math.floor((things[i * 8]! - left) / BLOCK) + wide * Math.floor((things[i * 8 + 2]! - near) / BLOCK)) + 1]!++
    for (let k = 1; k < next.length; k++) next[k]! += next[k - 1]!
    for (let k = 0; k < next.length; k++) next[k]! += before
    const first = next.slice()
    for (let i = 0; i < n; i++) { const to = next[of[i]!]!++ * 8; for (let k = 0; k < 8; k++) all[to + k] = things[i * 8 + k]! }
    const tally = new Uint32Array(models.length)
    for (let k = 0; k < wide * deep; k++) {
      const count = first[k + 1]! - first[k]!
      if (!count) continue
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity
      tally.fill(0)
      for (let o = first[k]! * 8; o < first[k + 1]! * 8; o += 8) {
        const m = models[all[o + 6]!]!, size = all[o + 4]!, r = m.radius * size, x = all[o]!, y = all[o + 1]! + m.middle * size, z = all[o + 2]!
        x0 = Math.min(x0, x - r); x1 = Math.max(x1, x + r); y0 = Math.min(y0, y - r); y1 = Math.max(y1, y + r); z0 = Math.min(z0, z - r); z1 = Math.max(z1, z + r); tally[all[o + 6]!]!++
      }
      const share: number[] = []
      tally.forEach((c, m) => { if (c) share.push(m, c) })
      blocks.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, r: Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2, first: first[k]!, count, share, mix: [0, 0, 0, 0], last: -2 })
    }
    this.all = all; this.sight = new Uint8Array(all.length / 8)
  }

  private list(level: Level): List {
    const meshes = (level.thrower ? [level.geometry, level.thrower] : [level.geometry]).map((shape, k) => {
      const mesh = new THREE.Mesh(many(shape), level.material); mesh.name = this.name; mesh.renderOrder = level.order ?? 0; mesh.frustumCulled = false; mesh.visible = false; mesh.customDepthMaterial = level.depth
      // the simpler shape is drawn from the sun only (shadow.ts looks at layer 1)
      mesh.castShadow = k === 1 || !level.thrower; if (k === 1) mesh.layers.set(1)
      this.object.add(mesh)
      return mesh
    })
    const l: List = { meshes, data: null as unknown as THREE.InstancedInterleavedBuffer, count: 0, mark: 0, sent: 0, triangles: triangles(level.geometry) }
    this.room(l, 32); this.flat.push(l)
    return l
  }

  /** a level that comes after the start: until now its place was empty and its limit out of reach */
  bring(model: number, place: number, level: Level, from: number): void {
    const l = this.lists[model]![place] = this.list(level)
    this.weight[model]![place] = l.triangles; this.models[model]!.from[place] = from
  }

  private room(l: List, n: number): void {
    const to = new Float32Array(n * 8)
    if (l.data) to.set(l.data.array as Float32Array)
    l.data = new THREE.InstancedInterleavedBuffer(to, 8, 1); l.data.setUsage(THREE.DynamicDrawUsage); l.sent = 0
    for (const { geometry } of l.meshes) {
      geometry.setAttribute('aPlace', new THREE.InterleavedBufferAttribute(l.data, 4, 0)); geometry.setAttribute('aLook', new THREE.InterleavedBufferAttribute(l.data, 4, 4))
      ;(geometry as { _maxInstanceCount?: number })._maxInstanceCount = undefined
    }
  }

  /** blocks in the picture, with how large they appear; filled anew for every picture */
  private readonly near: { block: Block; seen: number; scale: number }[] = []

  private picture = 0
  private time = 0
  /** dots of a metre a kilometre away, in the last picture */
  private lens = 0

  update(camera: THREE.PerspectiveCamera, pixelsPerMetre: (distance: number) => number, time = 0): void {
    const eye = camera.position, { all, near, budget, models, weight } = this
    for (const l of this.flat) { l.count = 0; l.mark = 17 }
    near.length = 0; budget.clear()
    for (const b of this.blocks) {
      const scale = pixelsPerMetre(Math.hypot(b.x - eye.x, b.y - eye.y, b.z - eye.z))
      if (scale < this.least) continue
      const seen = needed(b.x, b.y, b.z, b.r)
      if (!seen) continue
      near.push({ block: b, seen, scale })
      if (scale <= SINGLE) { for (let k = 0; k < b.share.length; k += 2) budget.count(scale, models[b.share[k]!]!.from, weight[b.share[k]!]!, seen === 1 ? 1 : 0, b.share[k + 1]!); continue }
      for (let i = b.first; i < b.first + b.count; i++) {
        const see = this.sight[i] = this.seen(i)
        if (see) { const model = all[i * 8 + 6]!; budget.count(scale, models[model]!.from, weight[model]!, see === 1 ? 1 : 0) }
      }
    }
    // a clock that stands still or jumps belongs to a single picture, and with another lens at once nobody sees anything melt: then everything is in its place at once
    const lens = pixelsPerMetre(1000), jump = Math.abs(Math.log2(lens / (this.lens || lens))) > 0.5; this.lens = lens
    const stretch = budget.stretch(), passed = time - this.time, step = !jump && passed > 0 && passed < 1 ? passed / MELT : 1; this.time = time; this.picture++
    for (const { block: b, seen, scale } of near) {
      if (this.melts) this.settle(b, scale / stretch, step)
      for (let i = b.first; i < b.first + b.count; i++) {
        const see = scale > SINGLE ? this.sight[i]! : seen
        if (!see) continue
        const o = i * 8, model = all[o + 6]!, { from } = models[model]!
        const s = scale / stretch, lists = this.lists[model]!
        // what only throws its shadow into the picture may be simple
        let level = see === 1 ? 1 : 0
        while (level < from.length && s < from[level]!) level++
        if (this.melts) {
          const g = (models[model]!.group ?? 0) * 2, first = see === 2 ? b.mix[g]! : 0, second = b.mix[g + 1]!, fine = lists[first > 0.5 ? 0 : 1]
          if (level > 2) continue
          if (second < 1) { if (second > 0 && fine) this.put(fine, i, second); this.put(lists[2]!, i, -second) } else if (first < 1) { if (first > 0) this.put(lists[0]!, i, first); this.put(lists[1]!, i, -first) } else this.put(lists[0]!, i, 0)
          continue
        }
        if (lists[level]) this.put(lists[level]!, i, 0)
      }
    }
    for (const l of this.flat) {
      for (const m of l.meshes) { m.visible = l.count > 0; m.geometry.instanceCount = l.count }
      const mark = (Math.imul(l.mark, 31) + l.count) | 0 || 1
      if (!l.count || mark === l.sent) continue
      l.sent = mark; l.data.clearUpdateRanges(); l.data.addUpdateRange(0, l.count * 8); l.data.needsUpdate = true
    }
  }

  /** which levels a block shows, and how far one has taken the place of the other */
  private settle(b: Block, s: number, step: number): void {
    const fresh = step >= 1 || b.last !== this.picture - 1; b.last = this.picture
    for (let k = 0; k < 4; k++) {
      const limit = this.limits[k >> 1]?.[k & 1] ?? Infinity, now = b.mix[k]!, want = s > limit * (1 + FIRM) ? 1 : s < limit * (1 - FIRM) ? 0 : Math.round(now)
      b.mix[k] = fresh ? want : now + Math.max(-step, Math.min(step, want - now))
    }
  }

  /** one more copy of thing i in a list; `share` of its dots, or below 0 all but that share */
  private put(l: List, i: number, share: number): void {
    if ((l.count + 1) * 8 > l.data.array.length) this.room(l, l.count * 2)
    const to = l.data.array, k = l.count++ * 8, o = i * 8
    for (let j = 0; j < 8; j++) to[k + j] = this.all[o + j]!
    to[k + 6]! += 0.49 * share
    l.mark = (Math.imul(l.mark, 31) + i + share * 2 ** 21) | 0
  }

  private seen(i: number): 0 | 1 | 2 {
    const o = i * 8, m = this.models[this.all[o + 6]!]!, size = this.all[o + 4]!
    return needed(this.all[o]!, this.all[o + 1]! + m.middle * size, this.all[o + 2]!, m.radius * size)
  }
}

/** for the vertex code of everything in a field: `turned(v)` puts an object's vector into the world */
export const PLACE = /* glsl */ `
attribute vec4 aPlace, aLook;
vec3 turned(vec3 v) { float c = cos(aPlace.w), s = sin(aPlace.w); return vec3(v.x * c + v.z * s, v.y, v.z * c - v.x * s); }
`
