/**
 * Things that stand still, by the thousand. They are kept in blocks of 100 m; for every picture the blocks (and close by the single things)
 * that can be seen are copied into one list for each model and level, and each list is one instanced call. A list that did not change is not sent again.
 */
import * as THREE from 'three'
import { needed } from '../surface.ts'
import { Budget } from './files.ts'

export interface Level {
  geometry: THREE.BufferGeometry; material: THREE.Material; depth: THREE.Material
  /** a simpler shape that throws the shadow; without it the level throws its own */
  thrower?: THREE.BufferGeometry
}
export interface Model {
  /** finest first; a level may be null: then nothing is drawn. Models that share the same level object are drawn in one call */
  levels: (Level | null)[]
  /** pixels a metre from which each level is drawn; under the last one nothing is */
  from: number[]
  /** a ball around it at scale 1: height of the middle, radius */
  middle: number; radius: number
}
/** x, y, z, turn, scale, one number 0..1 for all that is accidental about it, index of the model */
export type Thing = [x: number, y: number, z: number, turn: number, scale: number, seed: number, model: number]

const BLOCK = 100
/** from this scale on every single thing is tested, below it whole blocks are taken */
const SINGLE = 3
interface List { meshes: THREE.Mesh<THREE.InstancedBufferGeometry>[]; data: THREE.InstancedInterleavedBuffer; count: number; mark: number; sent: number; triangles: number }
interface Block { x: number; y: number; z: number; r: number; first: number; count: number }

export class Field {
  readonly object = new THREE.Group()
  private readonly lists: (List | null)[][]
  private readonly flat: List[] = []
  private readonly blocks: Block[] = []
  /** 8 numbers for each thing, block by block: x, y, z, turn, scale, seed, model, 0; the shader sees them as aPlace and aLook */
  private readonly all: Float32Array
  private readonly budget: Budget
  /** for each model the triangles of its levels */
  private readonly weight: number[][]

  /** `budget`: triangles in one picture; over it the simpler levels come sooner */
  constructor(private readonly models: Model[], things: Thing[], limit: number, name: string) {
    this.budget = new Budget(limit)
    const byBlock = new Map<string, Thing[]>()
    for (const t of things) { const k = `${Math.floor(t[0] / BLOCK)},${Math.floor(t[2] / BLOCK)}`, list = byBlock.get(k); if (list) list.push(t); else byBlock.set(k, [t]) }
    this.all = new Float32Array(things.length * 8)
    let at = 0
    for (const list of byBlock.values()) {
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], first = at
      for (const t of list) {
        this.all.set([t[0], t[1], t[2], t[3], t[4], t[5], t[6], 0], at++ * 8)
        const m = models[t[6]]!, r = m.radius * t[4], p = [t[0], t[1] + m.middle * t[4], t[2]]
        for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k]!, p[k]! - r); hi[k] = Math.max(hi[k]!, p[k]! + r) }
      }
      this.blocks.push({ x: (lo[0]! + hi[0]!) / 2, y: (lo[1]! + hi[1]!) / 2, z: (lo[2]! + hi[2]!) / 2, r: Math.hypot(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!) / 2, first, count: list.length })
    }
    const made = new Map<object, List>()
    this.lists = models.map((m, i) => m.levels.map((level) => {
      if (!level) return null
      const known = made.get(level)
      if (known) return known
      const meshes = (level.thrower ? [level.geometry, level.thrower] : [level.geometry]).map((shape, k) => {
        const geometry = new THREE.InstancedBufferGeometry(); geometry.index = shape.index; geometry.instanceCount = 0
        // three asks for it when it sorts; the corners may be gone from memory by then
        geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5)
        for (const [name, a] of Object.entries(shape.attributes)) geometry.setAttribute(name, a)
        const mesh = new THREE.Mesh(geometry, level.material); mesh.name = `${name} ${i}`; mesh.frustumCulled = false; mesh.visible = false; mesh.customDepthMaterial = level.depth
        // the simpler shape is drawn from the sun only (shadow.ts looks at layer 1)
        mesh.castShadow = k === 1 || !level.thrower; if (k === 1) mesh.layers.set(1)
        this.object.add(mesh)
        return mesh
      })
      const l: List = { meshes, data: null as unknown as THREE.InstancedInterleavedBuffer, count: 0, mark: 0, sent: 0, triangles: level.geometry.index!.count / 3 }
      this.room(l, 32); this.flat.push(l); made.set(level, l)
      return l
    }))
    this.weight = this.lists.map((levels) => levels.map((l) => l?.triangles ?? 0))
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

  update(camera: THREE.PerspectiveCamera, pixelsPerMetre: (distance: number) => number): void {
    const eye = camera.position, { all, near, budget, models, weight } = this
    for (const l of this.flat) { l.count = 0; l.mark = 17 }
    near.length = 0; budget.clear()
    for (const b of this.blocks) {
      const seen = needed(b.x, b.y, b.z, b.r)
      if (!seen) continue
      const scale = pixelsPerMetre(Math.hypot(b.x - eye.x, b.y - eye.y, b.z - eye.z))
      near.push({ block: b, seen, scale })
      for (let i = b.first; i < b.first + b.count; i++) {
        const see = scale > SINGLE ? this.seen(i) : seen
        if (see) { const model = all[i * 8 + 6]!; budget.count(scale, models[model]!.from, weight[model]!, see === 1 ? 1 : 0) }
      }
    }
    const stretch = budget.stretch()
    for (const { block: b, seen, scale } of near) {
      for (let i = b.first; i < b.first + b.count; i++) {
        const see = scale > SINGLE ? this.seen(i) : seen
        if (!see) continue
        const o = i * 8, model = all[o + 6]!, { from } = models[model]!
        // what only throws its shadow into the picture may be simple
        let level = see === 1 ? 1 : 0
        while (level < from.length && scale / stretch < from[level]!) level++
        const l = this.lists[model]![level]
        if (!l) continue
        if ((l.count + 1) * 8 > l.data.array.length) this.room(l, l.count * 2)
        const to = l.data.array, k = l.count++ * 8
        for (let j = 0; j < 8; j++) to[k + j] = all[o + j]!
        l.mark = (Math.imul(l.mark, 31) + i) | 0
      }
    }
    for (const l of this.flat) {
      for (const m of l.meshes) { m.visible = l.count > 0; m.geometry.instanceCount = l.count }
      const mark = (Math.imul(l.mark, 31) + l.count) | 0 || 1
      if (!l.count || mark === l.sent) continue
      l.sent = mark; l.data.clearUpdateRanges(); l.data.addUpdateRange(0, l.count * 8); l.data.needsUpdate = true
    }
  }

  private seen(i: number): number {
    const o = i * 8, m = this.models[this.all[o + 6]!]!, size = this.all[o + 4]!
    return needed(this.all[o]!, this.all[o + 1]! + m.middle * size, this.all[o + 2]!, m.radius * size)
  }
}

/** for the vertex code of everything in a field: `turned(v)` puts an object's vector into the world */
export const PLACE = /* glsl */ `
attribute vec4 aPlace, aLook;
vec3 turned(vec3 v) { float c = cos(aPlace.w), s = sin(aPlace.w); return vec3(v.x * c + v.z * s, v.y, v.z * c - v.x * s); }
`
