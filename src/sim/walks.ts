import type { CityData, WalkKind } from '../contracts.ts'
import { type Buckets, buckets, clamp, flat } from './math.ts'
import type { World } from './world.ts'

export interface Edge { a: number; b: number; kind: WalkKind; length: number }

/** what a metre of each kind of way costs in the head of a walker: pavement, zebra, path, promenade */
const EFFORT = [1, 1.3, 1.08, 0.9]
const CELL = 20

/** The network of pavements and paths, and the search for a way through it. */
export class Walks {
  readonly count: number
  readonly x: Float64Array
  readonly z: Float64Array
  readonly edges: Edge[]
  /** for node n: edge numbers in items[start[n]] … */
  readonly links: Buckets
  /** nodes of the one big connected piece, inside the playable square and around it: only these are places to go to */
  readonly main: number[] = []
  readonly outer: number[] = []
  readonly inMain: Uint8Array
  /** number of the connected piece of every node */
  readonly piece: Int32Array
  /** tree crowns above the node */
  readonly shade: Uint8Array

  private grid: Buckets
  private cols: number
  private half: number
  private square: number
  // the search
  private cost: Float64Array; private from: Int32Array; private round: Uint32Array; private closed: Uint32Array
  private search = 0
  private heap: number[] = []
  private ranks: number[] = []

  constructor(city: CityData, world: World) {
    const { nodes, edges } = city.walks
    this.count = nodes.length
    this.x = Float64Array.from(nodes, (n) => n[0])
    this.z = Float64Array.from(nodes, (n) => n[1])
    this.edges = edges.map(([a, b, kind]) => ({ a, b, kind, length: flat(this.x[a] - this.x[b], this.z[a] - this.z[b]) }))
    this.links = buckets(this.count, (add) => this.edges.forEach((e, i) => { add(e.a, i); if (e.b !== e.a) add(e.b, i) }))
    this.half = world.wide + 40
    this.square = city.half - 3
    this.cols = Math.ceil((this.half * 2) / CELL)
    this.grid = buckets(this.cols * this.cols, (add) => { for (let i = 0; i < this.count; i++) add(this.cell(this.x[i], this.z[i]), i) })
    this.cost = new Float64Array(this.count)
    this.from = new Int32Array(this.count); this.round = new Uint32Array(this.count); this.closed = new Uint32Array(this.count)

    const piece = new Int32Array(this.count).fill(-1), sizes: number[] = []
    for (let i = 0; i < this.count; i++) {
      if (piece[i] >= 0) continue
      const stack = [i]
      piece[i] = sizes.length
      let size = 0
      while (stack.length) {
        const n = stack.pop()!
        size++
        for (let k = this.links.start[n]; k < this.links.start[n + 1]; k++) {
          const m = this.other(this.links.items[k], n)
          if (piece[m] < 0) { piece[m] = sizes.length; stack.push(m) }
        }
      }
      sizes.push(size)
    }
    const big = sizes.indexOf(Math.max(...sizes))
    this.piece = piece
    this.inMain = Uint8Array.from(piece, (p) => (p === big ? 1 : 0))
    this.shade = new Uint8Array(this.count)
    for (let i = 0; i < this.count; i++) {
      const far = Math.max(Math.abs(this.x[i]), Math.abs(this.z[i]))
      // around the square a street with a dozen nodes is enough for a walk, also when no way leads there
      if (far > city.half + 8 && far < world.wide - 5 && (this.inMain[i] || sizes[piece[i]] > 12)) this.outer.push(i)
      if (!this.inMain[i]) continue
      if (far < city.half - 3) this.main.push(i)
      this.shade[i] = world.between(this.x[i], 1.2, this.z[i], this.x[i], 40, this.z[i], true) ? 1 : 0
    }
  }

  private cell(x: number, z: number): number {
    const c = clamp(Math.floor((x + this.half) / CELL), 0, this.cols - 1), r = clamp(Math.floor((z + this.half) / CELL), 0, this.cols - 1)
    return r * this.cols + c
  }

  other(edge: number, node: number): number { const e = this.edges[edge]; return e.a === node ? e.b : e.a }

  /** The edge that joins two neighbours, or -1. */
  edge(a: number, b: number): number {
    for (let k = this.links.start[a]; k < this.links.start[a + 1]; k++) if (this.other(this.links.items[k], a) === b) return this.links.items[k]
    return -1
  }

  /** Is the node inside the playable square? */
  inside(n: number): boolean { return Math.max(Math.abs(this.x[n]), Math.abs(this.z[n])) < this.square }

  degree(n: number): number { return this.links.start[n + 1] - this.links.start[n] }

  /** Nodes of the big piece within `reach` metres; or of every piece. */
  near(x: number, z: number, reach: number, every = false): number[] {
    const out: number[] = [], at = (v: number) => clamp(Math.floor((v + this.half) / CELL), 0, this.cols - 1)
    for (let r = at(z - reach); r <= at(z + reach); r++) {
      for (let c = at(x - reach); c <= at(x + reach); c++) {
        const cell = r * this.cols + c
        for (let i = this.grid.start[cell]; i < this.grid.start[cell + 1]; i++) {
          const n = this.grid.items[i]
          if ((every || this.inMain[n]) && flat(this.x[n] - x, this.z[n] - z) <= reach) out.push(n)
        }
      }
    }
    return out
  }

  /** The nearest node of the big piece, or -1. `ok` may refuse nodes. */
  nearest(x: number, z: number, reach: number, ok?: (node: number) => boolean, every = false): number {
    let best = -1, d = Infinity
    for (const n of this.near(x, z, reach, every)) {
      const e = flat(this.x[n] - x, this.z[n] - z)
      if (e < d && (!ok || ok(n))) { d = e; best = n }
    }
    return best
  }

  /** The way from one node to another as a list of nodes, both ends included. `taste` makes two people choose different ways. */
  path(start: number, goal: number, taste = 0): number[] | null {
    if (start === goal) return [start]
    const s = ++this.search, { heap, cost } = this
    heap.length = this.ranks.length = 0
    cost[start] = 0; this.round[start] = s; this.from[start] = -1
    this.push(start, 0)
    while (heap.length) {
      const n = this.pop()
      if (n === goal) {
        const out = [n]
        for (let k = this.from[n]; k >= 0; k = this.from[k]) out.push(k)
        return out.reverse()
      }
      if (this.closed[n] === s) continue
      this.closed[n] = s
      for (let k = this.links.start[n]; k < this.links.start[n + 1]; k++) {
        const i = this.links.items[k], e = this.edges[i], m = e.a === n ? e.b : e.a
        if (this.closed[m] === s) continue
        const liking = 1 + 0.35 * (Math.imul(i + 1, taste | 1) >>> 24) / 255
        const c = cost[n] + e.length * EFFORT[e.kind] * liking + (e.kind === 1 ? 5 : 0)
        if (this.round[m] === s && c >= cost[m]) continue
        this.round[m] = s; cost[m] = c; this.from[m] = n
        this.push(m, c + flat(this.x[m] - this.x[goal], this.z[m] - this.z[goal]) * 0.9)
      }
    }
    return null
  }

  private push(n: number, rank: number): void {
    const { heap, ranks } = this
    let i = heap.length
    while (i > 0) {
      const up = (i - 1) >> 1
      if (ranks[up] <= rank) break
      heap[i] = heap[up]; ranks[i] = ranks[up]; i = up
    }
    heap[i] = n; ranks[i] = rank
  }

  private pop(): number {
    const { heap, ranks } = this, first = heap[0], last = heap.pop()!, rank = ranks.pop()!, n = heap.length
    let i = 0
    while (n) {
      let down = i * 2 + 1
      if (down >= n) break
      if (down + 1 < n && ranks[down + 1] < ranks[down]) down++
      if (ranks[down] >= rank) break
      heap[i] = heap[down]; ranks[i] = ranks[down]; i = down
    }
    if (n) { heap[i] = last; ranks[i] = rank }
    return first
  }
}
