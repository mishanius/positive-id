/**
 * Things that stand still, by the thousand. They are kept in blocks of 100 m; for every picture the blocks (and close by the single things)
 * that can be seen are copied into one list for each model and level, and each list is one instanced call. A list that did not change is not sent again.
 */
import * as THREE from 'three'
import { needed } from '../surface.ts'

export interface Model {
  /** finest first; a level may be null: then nothing is drawn */
  levels: ({ geometry: THREE.BufferGeometry; material: THREE.Material; depth: THREE.Material } | null)[]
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
interface List { mesh: THREE.Mesh; geometry: THREE.InstancedBufferGeometry; data: THREE.InstancedInterleavedBuffer; count: number; mark: number; sent: number; triangles: number }
interface Block { x: number; y: number; z: number; r: number; first: number; count: number }

export class Field {
  readonly object = new THREE.Group()
  private readonly lists: (List | null)[][]
  private readonly flat: List[] = []
  private readonly blocks: Block[] = []
  /** 8 numbers for each thing, block by block: x, y, z, turn, scale, seed, model, 0 */
  private readonly all: Float32Array
  private stretch = 1

  /** `budget`: triangles in one picture; over it the simpler levels come sooner */
  constructor(private readonly models: Model[], things: Thing[], private readonly budget: number, name: string) {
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
    this.lists = models.map((m, i) => m.levels.map((level) => {
      if (!level) return null
      const geometry = new THREE.InstancedBufferGeometry(); geometry.index = level.geometry.index
      for (const [k, a] of Object.entries(level.geometry.attributes)) geometry.setAttribute(k, a)
      const mesh = new THREE.Mesh(geometry, level.material); mesh.name = `${name} ${i}`; mesh.frustumCulled = false; mesh.castShadow = true; mesh.customDepthMaterial = level.depth; mesh.visible = false
      const l: List = { mesh, geometry, data: null as unknown as THREE.InstancedInterleavedBuffer, count: 0, mark: 0, sent: 0, triangles: level.geometry.index!.count / 3 }
      this.room(l, 32); this.flat.push(l); this.object.add(mesh)
      return l
    }))
  }

  private room(l: List, n: number): void {
    const to = new Float32Array(n * 8)
    if (l.data) to.set(l.data.array as Float32Array)
    l.data = new THREE.InstancedInterleavedBuffer(to, 8, 1); l.data.setUsage(THREE.DynamicDrawUsage); l.sent = 0
    l.geometry.setAttribute('aPlace', new THREE.InterleavedBufferAttribute(l.data, 4, 0)); l.geometry.setAttribute('aLook', new THREE.InterleavedBufferAttribute(l.data, 4, 4))
    ;(l.geometry as { _maxInstanceCount?: number })._maxInstanceCount = undefined
  }

  update(camera: THREE.PerspectiveCamera, pixelsPerMetre: (distance: number) => number): void {
    const eye = camera.position, all = this.all
    for (const l of this.flat) { l.count = 0; l.mark = 17 }
    let triangles = 0
    for (const b of this.blocks) {
      const block = needed(b.x, b.y, b.z, b.r)
      if (!block) continue
      const scale = pixelsPerMetre(Math.hypot(b.x - eye.x, b.y - eye.y, b.z - eye.z)), coarse = scale / this.stretch
      for (let i = b.first; i < b.first + b.count; i++) {
        const o = i * 8, model = all[o + 6]!, m = this.models[model]!, size = all[o + 4]!
        let seen: number = block
        if (scale > SINGLE) { seen = needed(all[o]!, all[o + 1]! + m.middle * size, all[o + 2]!, m.radius * size); if (!seen) continue }
        let level = 0
        while (level < m.from.length && coarse < m.from[level]!) level++
        // what only throws its shadow into the picture may be simple
        if (seen === 1 && level === 0) level = 1
        const l = this.lists[model]![Math.min(level, level < m.from.length ? level : 99)]
        if (!l) continue
        if ((l.count + 1) * 8 > l.data.array.length) this.room(l, l.count * 2)
        const to = l.data.array, k = l.count++ * 8
        for (let j = 0; j < 8; j++) to[k + j] = all[o + j]!
        l.mark = (Math.imul(l.mark, 31) + i) | 0; triangles += l.triangles
      }
    }
    for (const l of this.flat) {
      l.mesh.visible = l.count > 0; l.geometry.instanceCount = l.count
      const mark = (Math.imul(l.mark, 31) + l.count) | 0 || 1
      if (!l.count || mark === l.sent) continue
      l.sent = mark; l.data.clearUpdateRanges(); l.data.addUpdateRange(0, l.count * 8); l.data.needsUpdate = true
    }
    if (triangles > this.budget) this.stretch = Math.min(this.stretch * 1.12, 6); else if (triangles < this.budget * 0.7) this.stretch = Math.max(this.stretch / 1.04, 1)
  }
}

/** for the vertex code of everything in a field: `turned(v)` puts an object's vector into the world */
export const PLACE = /* glsl */ `
attribute vec4 aPlace, aLook;
vec3 turned(vec3 v) { float c = cos(aPlace.w), s = sin(aPlace.w); return vec3(v.x * c + v.z * s, v.y, v.z * c - v.x * s); }
`
