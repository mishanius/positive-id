import type { CityData, Lane } from '../contracts.ts'
import { buckets, type Buckets, clamp, flat, RAD, turn } from './math.ts'
import type { Walks } from './walks.ts'

/** Two ways through a junction come too close to each other: only one of them can have a car. */
export interface Meet { lane: number; from: number; to: number; theirFrom: number; theirTo: number; /** cars on the other lane go first */ first: boolean }

export interface Way {
  id: number
  kind: Lane['kind']
  /** points x, z, and how far each is from the start */
  p: Float64Array
  s: Float64Array
  length: number
  /** how far it turns between its two ends */
  bend: number
  speed: number
  next: number[]
  prev: number[]
  /** the speed that is comfortable here, every STEP metres: slower in curves */
  limit: Float32Array
  /** how much the lane turns there, in radians per metre */
  turns: Float32Array
  meets: Meet[]
  /** lanes that begin where this one does, and how long they stay together */
  forks: { lane: number; until: number }[]
  zebras: { s: number; edge: number }[]
  stops: { s: number; stop: number }[]
  /** parking bays beside this lane, in driving order */
  bays: number[]
  /** all lanes of the roundabout this one belongs to */
  ring: number[]
  /** from here a car can always go on without leaving the map */
  endless: boolean
  /** it lies inside the playable square; and a car on it can always go on without leaving the square */
  inner: boolean
  stays: boolean
}

export interface Bay {
  x: number; z: number; heading: number
  lane: number; s: number
  /** metres to the right of the lane's middle, negative: to the left */
  side: number
  /** the car stands along the street, not across */
  along: boolean
  /** only a bus stands here, always the same one */
  bus: boolean
  car: number
}

export interface BusStop { x: number; z: number; heading: number; lane: number; s: number }
export interface Place { lane: number; s: number; side: number; distance: number }

const STEP = 2, CELL = 6
/** two middle lines closer than this cannot both have a car */
const CLEAR = 2.4
/** sideways push that passengers like, m/s² */
const SIDEWAYS = 2.3

/** The lanes for cars: positions along them, comfortable speeds, junctions, crossings, bays and bus stops. */
export class Lanes {
  readonly ways: Way[]
  readonly bays: Bay[] = []
  readonly stops: BusStop[] = []
  /** lanes on which cars come into the map */
  readonly entries: number[]
  // a point of the last `at`, and the direction of driving there
  x = 0; z = 0; dx = 0; dz = 1

  private half: number
  private cols: number
  private grid: Buckets
  private sampleLane: Int32Array
  private sampleS: Float64Array
  private sampleX: Float64Array
  private sampleZ: Float64Array

  /** Knows the lanes; what they have to do with each other comes with `join`. */
  constructor(city: CityData) {
    this.ways = city.lanes.map((l, id) => {
      const p = Float64Array.from(l.p), n = p.length / 2, s = new Float64Array(n)
      for (let i = 1; i < n; i++) s[i] = s[i - 1] + flat(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1])
      return { id, kind: l.kind, p, s, length: s[n - 1], bend: Math.abs(turn(Math.atan2(p[2] - p[0], p[3] - p[1]), Math.atan2(p[n * 2 - 2] - p[n * 2 - 4], p[n * 2 - 1] - p[n * 2 - 3]))), speed: l.speed, next: [...l.next], prev: [], limit: new Float32Array(0), turns: new Float32Array(0), meets: [], forks: [], zebras: [], stops: [], bays: [], ring: [], endless: true, inner: true, stays: true }
    })
    for (const w of this.ways) for (const n of w.next) this.ways[n].prev.push(w.id)
    for (const w of this.ways) w.limit = this.comfort(w)
    for (const w of this.ways) {
      if (w.kind !== 'roundabout' || w.ring.length) continue
      const ring = [w.id]
      for (let i = 0; i < ring.length; i++) for (const n of [...this.ways[ring[i]].next, ...this.ways[ring[i]].prev]) if (this.ways[n].kind === 'roundabout' && !ring.includes(n)) ring.push(n)
      for (const id of ring) this.ways[id].ring = ring
    }
    this.entries = this.ways.filter((w) => !w.prev.length && w.next.length && w.length > 12).map((w) => w.id)
    // without a larger city around it the streets turn round at the edge, and all of them belong to the square
    const edge = city.reach ? city.half : Infinity
    for (const w of this.ways) for (let i = 0; i < w.p.length; i++) if (Math.abs(w.p[i]) > edge) { w.inner = w.stays = false; break }
    for (let changed = true; changed;) {
      changed = false
      for (const w of this.ways) {
        if (w.endless && !w.next.some((n) => this.ways[n].endless)) { w.endless = false; changed = true }
        if (w.stays && !w.next.some((n) => this.ways[n].stays)) { w.stays = false; changed = true }
      }
    }

    // points along all lanes in a grid, to find what is near what
    const lane: number[] = [], at: number[] = []
    for (const w of this.ways) for (let s = 0, n = Math.max(1, Math.ceil(w.length)); s <= n; s++) { lane.push(w.id); at.push((w.length * s) / n) }
    this.sampleLane = Int32Array.from(lane); this.sampleS = Float64Array.from(at)
    this.sampleX = new Float64Array(lane.length); this.sampleZ = new Float64Array(lane.length)
    for (let i = 0; i < lane.length; i++) { this.at(lane[i], at[i]); this.sampleX[i] = this.x; this.sampleZ[i] = this.z }
    this.half = (city.reach ?? city.half) + 200
    this.cols = Math.ceil((this.half * 2) / CELL)
    this.grid = buckets(this.cols * this.cols, (add) => { for (let i = 0; i < lane.length; i++) add(this.cell(this.sampleX[i], this.sampleZ[i]), i) })
  }

  /** Junctions, crossings, bays and bus stops, in steps of a few milliseconds. */
  *join(city: CityData, walks: Walks): Generator<void> {
    yield* this.findMeets(city)
    yield
    this.findZebras(walks)
    yield
    for (const [x, z, heading, bus] of city.parking) {
      const bay: Bay = { x, z, heading, lane: -1, s: 0, side: 0, along: true, bus: !!bus, car: -1 }
      const place = bus ? null : this.nearest(x, z, 11, (w) => w.kind === 'lane')
      if (place) {
        this.at(place.lane, place.s)
        const off = Math.abs(turn(heading, Math.atan2(this.dx, this.dz)))
        bay.along = off < 35 * RAD || off > 145 * RAD
        // a car does not turn round in the street to park
        if (off < 145 * RAD && Math.abs(place.side) > 1.9) { bay.lane = place.lane; bay.s = place.s; bay.side = place.side }
      }
      this.bays.push(bay)
      if (this.bays.length % 300 === 0) yield
    }
    this.bays.forEach((b, i) => { if (b.lane >= 0) this.ways[b.lane].bays.push(i) })
    for (const w of this.ways) w.bays.sort((a, b) => this.bays[a].s - this.bays[b].s)

    for (const [name, x, z, heading] of city.props) {
      if (name !== 'bus_stop') continue
      const place = this.nearest(x, z, 12, (w, s, side) => w.kind === 'lane' && side > 0.5 && s > 14 && s < w.length - 8)
      if (!place) continue
      this.stops.push({ x, z, heading, lane: place.lane, s: place.s })
      this.ways[place.lane].stops.push({ s: place.s, stop: this.stops.length - 1 })
    }
  }

  private cell(x: number, z: number): number {
    return clamp(Math.floor((z + this.half) / CELL), 0, this.cols - 1) * this.cols + clamp(Math.floor((x + this.half) / CELL), 0, this.cols - 1)
  }

  /** The point `s` metres along a lane, in x, z, and the direction in dx, dz. */
  at(lane: number, s: number): void {
    const w = this.ways[lane], { p } = w
    let low = 0, high = w.s.length - 2
    while (low < high) { const mid = (low + high + 1) >> 1; if (w.s[mid] <= s) low = mid; else high = mid - 1 }
    const k = low * 2, len = w.s[low + 1] - w.s[low] || 1
    this.dx = (p[k + 2] - p[k]) / len; this.dz = (p[k + 3] - p[k + 1]) / len
    this.x = p[k] + this.dx * (s - w.s[low]); this.z = p[k + 1] + this.dz * (s - w.s[low])
  }

  limit(lane: number, s: number): number {
    const { limit } = this.ways[lane]
    return limit[clamp(Math.round(s / STEP), 0, limit.length - 1)]
  }

  /** How much the lane turns at this place, in radians per metre. */
  turns(lane: number, s: number): number {
    const { turns } = this.ways[lane]
    return turns[clamp(Math.round(s / STEP), 0, turns.length - 1)]
  }

  /** The nearest lane to a point; `side` is positive when the point lies to the right of the driver. */
  nearest(x: number, z: number, reach: number, ok?: (way: Way, s: number, side: number) => boolean): Place | null {
    let best: Place | null = null
    for (let r = -Math.ceil(reach / CELL); r <= Math.ceil(reach / CELL); r++) {
      for (let c = -Math.ceil(reach / CELL); c <= Math.ceil(reach / CELL); c++) {
        const cell = this.cell(x + c * CELL, z + r * CELL)
        for (let i = this.grid.start[cell]; i < this.grid.start[cell + 1]; i++) {
          const k = this.grid.items[i], lane = this.sampleLane[k], ox = x - this.sampleX[k], oz = z - this.sampleZ[k], distance = flat(ox, oz)
          if (distance > reach || (best && distance >= best.distance)) continue
          this.at(lane, this.sampleS[k])
          const side = -ox * this.dz + oz * this.dx
          if (ok && !ok(this.ways[lane], this.sampleS[k], side)) continue
          best = { lane, s: this.sampleS[k], side, distance }
        }
      }
    }
    return best
  }

  private comfort(w: Way): Float32Array {
    const out = new Float32Array(Math.ceil(w.length / STEP) + 1), reach = 3
    w.turns = new Float32Array(out.length)
    for (let i = 0; i < out.length; i++) {
      const a = clamp(i * STEP - reach, 0, w.length), b = clamp(i * STEP + reach, 0, w.length)
      this.at(w.id, a)
      const h = Math.atan2(this.dx, this.dz)
      this.at(w.id, b)
      const bend = w.turns[i] = Math.abs(turn(h, Math.atan2(this.dx, this.dz))) / Math.max(b - a, 1)
      out[i] = Math.min(w.speed, bend > 0.004 ? Math.max(1.6, Math.sqrt(SIDEWAYS / bend)) : Infinity)
    }
    return out
  }

  /** Lanes that follow this one directly, or after pieces so short that the ends still touch: that is a queue and not a crossing. */
  private follows(from: number): Set<number> {
    const out = new Set<number>(), stack: [number, number][] = [[from, 0]]
    while (stack.length) {
      const [id, gone] = stack.pop()!
      for (const n of this.ways[id].next) {
        if (out.has(n)) continue
        out.add(n)
        if (gone + this.ways[n].length < CLEAR * 2.5) stack.push([n, gone + this.ways[n].length])
      }
    }
    return out
  }

  private *findMeets(city: CityData): Generator<void> {
    const after = this.ways.map((w) => this.follows(w.id))
    for (const w of this.ways) {
      if (w.id % 500 === 0) yield
      if (w.kind === 'lane') continue
      const found = new Map<number, Meet>()
      for (let s = 0, n = Math.max(1, Math.ceil(w.length)); s <= n; s++) {
        const mine = (w.length * s) / n
        this.at(w.id, mine)
        const x = this.x, z = this.z, low = this.cell(x - CLEAR, z - CLEAR), high = this.cell(x + CLEAR, z + CLEAR), wide = (high - low) % this.cols
        for (let row = low; row <= high; row += this.cols) for (let cell = row; cell <= row + wide; cell++) {
          for (let i = this.grid.start[cell]; i < this.grid.start[cell + 1]; i++) {
            const k = this.grid.items[i], o = this.sampleLane[k]
            if (o === w.id || (this.sampleX[k] - x) ** 2 + (this.sampleZ[k] - z) ** 2 >= CLEAR * CLEAR || this.ways[o].kind === 'lane' || after[w.id].has(o) || after[o].has(w.id)) continue
            const m = found.get(o)
            if (!m) found.set(o, { lane: o, from: mine, to: mine, theirFrom: this.sampleS[k], theirTo: this.sampleS[k], first: false })
            else { m.from = Math.min(m.from, mine); m.to = Math.max(m.to, mine); m.theirFrom = Math.min(m.theirFrom, this.sampleS[k]); m.theirTo = Math.max(m.theirTo, this.sampleS[k]) }
          }
        }
      }
      const yields = city.lanes[w.id].yield ?? []
      for (const m of found.values()) {
        const o = this.ways[m.lane]
        if (w.prev.some((p) => o.prev.includes(p))) { w.forks.push({ lane: o.id, until: m.to }); continue }
        m.first = yields.includes(o.id) || o.prev.some((p) => yields.includes(p))
        w.meets.push(m)
      }
    }
    // a yield between lanes that never come close is a mistake in the map: nothing to do here
    for (const w of this.ways) for (const m of w.meets) if (m.first && this.ways[m.lane].meets.some((o) => o.lane === w.id && o.first) && w.id < m.lane) m.first = false
  }

  private findZebras(walks: Walks): void {
    walks.edges.forEach((e, edge) => {
      if (e.kind !== 1) return
      const ax = walks.x[e.a], az = walks.z[e.a], bx = walks.x[e.b], bz = walks.z[e.b], near = new Set<number>()
      for (let u = 0, n = Math.ceil(e.length / 3); u <= n; u++) {
        const x = ax + ((bx - ax) * u) / n, z = az + ((bz - az) * u) / n
        for (let r = -1; r <= 1; r++) for (let c = -1; c <= 1; c++) {
          const cell = this.cell(x + c * CELL, z + r * CELL)
          for (let i = this.grid.start[cell]; i < this.grid.start[cell + 1]; i++) near.add(this.sampleLane[this.grid.items[i]])
        }
      }
      for (const id of near) {
        const w = this.ways[id]
        for (let i = 0; i + 1 < w.s.length; i++) {
          const px = w.p[i * 2], pz = w.p[i * 2 + 1], qx = w.p[i * 2 + 2] - px, qz = w.p[i * 2 + 3] - pz
          const det = qx * (bz - az) - qz * (bx - ax)
          if (Math.abs(det) < 1e-9) continue
          const t = ((ax - px) * (bz - az) - (az - pz) * (bx - ax)) / det, u = ((ax - px) * qz - (az - pz) * qx) / det
          if (t < 0 || t > 1 || u < 0 || u > 1) continue
          w.zebras.push({ s: w.s[i] + t * (w.s[i + 1] - w.s[i]), edge })
          break
        }
      }
    })
    for (const w of this.ways) w.zebras.sort((a, b) => a.s - b.s)
  }
}
