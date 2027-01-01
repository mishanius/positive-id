/**
 * Reads the map as tools/world/pack.py packs it: centre.bin (all inside 680 m, a complete small city) and ring.bin (the city around it, comes
 * later). Pure code: no fetch, no DOM, for the page, a worker and Node. Nothing keeps a view into the file, its memory can be given back.
 *
 *   const centre = whole(readCentre(await (await fetch(`${base}world/centre.bin`)).arrayBuffer()))      // at once: tests, workers
 *   for (const _ of readRing(file, centre.city)) await breathe()                                         // or in steps of a few milliseconds
 *
 * The ring only adds at the end of the lists of `city` (buildings, trees, props, parking, lanes, walk nodes and edges), and to `next` and `yield`
 * of lanes that lead outwards; then it sets `city.reach`. No number of the centre changes.
 */
import type { Area, Building, CityData, Lane, WalkKind } from '../contracts.ts'

/** What lies where: one number for each cell, in rows from north to south. */
export interface Sheet {
  /** the map is a square that reaches so many metres from the middle; cells of `cell` metres, `n` in a row */
  half: number; cell: number; n: number
  /** two cells a byte, the even one in the lower four bits: index into SHEET_LAYERS, 15 where there is nothing */
  kinds: Uint8Array
  /** the height of sand in metres, one number for 4 x 4 cells: ceil(n / 4) in a row */
  beach: Float32Array
  /** the height of every layer in metres, in the order of SHEET_LAYERS */
  levels: number[]
}
export const SHEET_LAYERS = ['asphalt', 'parking', 'pavement', 'plaza', 'path', 'grass', 'soil', 'sand', 'court', 'playground', 'water'] as const

/** a flat piece of water: x, y, z of its corners, and triangles that look up */
export interface Surface { position: Float32Array; index: Uint32Array }
export interface Centre { city: CityData; sheet: Sheet; sea: Surface; lakes: Surface; stamp: string }
export interface Ring { sheet: Sheet; stamp: string }

/** Runs a reader to its end. */
export function whole<T>(steps: Generator<void, T>): T {
  for (;;) { const s = steps.next(); if (s.done) return s.value }
}

const KINDS: Building['kind'][] = ['tower', 'slab', 'villa', 'public', 'commercial', 'industrial', 'kiosk']
const FLOOR: Partial<Record<Building['kind'], number>> = { commercial: 420, public: 370, industrial: 550, kiosk: 300 }
const WAYS: Lane['kind'][] = ['lane', 'turn', 'roundabout']
const AREAS: Area['kind'][] = ['park', 'plaza', 'beach', 'playground', 'court', 'schoolyard', 'parking', 'market']
const TURN = 2 * Math.PI

interface Head {
  stamp: string; unit: number; props: string[]; sheet: { half: number; cell: number; n: number; levels: number[] }
  origin?: CityData['origin']; half?: number; species?: string[]; reach?: number; sea?: number; lake?: number; names?: CityData['names']
  columns: [name: string, count: number, bytes: number, order: number, signed: number][]
}

/** The rows of whole numbers in a file: each is unpacked when it is asked for. */
class Columns {
  readonly head: Head
  private at = new Map<string, { start: number; count: number; bytes: number; order: number; signed: number }>()
  private data: Uint8Array

  constructor(file: ArrayBuffer) {
    const view = new DataView(file), long = view.getUint32(4, true)
    if (String.fromCharCode(...new Uint8Array(file, 0, 4)) !== 'PID2') throw new Error('not a map file')
    this.head = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 8, long)))
    this.data = new Uint8Array(file)
    let start = 8 + long
    for (const [name, count, bytes, order, signed] of this.head.columns) { this.at.set(name, { start, count, bytes, order, signed }); start += count * bytes }
    if (start !== file.byteLength) throw new Error(`map file: ${file.byteLength} bytes, ${start} expected`)
  }

  /** a row of single bytes as it is, for the longest one: a copy, not a view */
  bytes(name: string): Uint8Array {
    const c = this.at.get(name)!
    if (c.bytes !== 1 || c.order || c.signed) throw new Error(`${name} is not a row of bytes`)
    return this.data.slice(c.start, c.start + c.count)
  }

  has(name: string): boolean { return this.at.has(name) }

  get(name: string): Int32Array {
    const c = this.at.get(name)
    if (!c) return new Int32Array(0)
    const { start, count, bytes, order, signed } = c, out = new Int32Array(count), d = this.data
    for (let b = 0; b < bytes; b++) for (let i = 0, p = start + b * count, s = 8 * b; i < count; i++) out[i] |= d[p + i] << s
    if (signed) for (let i = 0; i < count; i++) out[i] = (out[i] >>> 1) ^ -(out[i] & 1)
    for (let o = 0; o < order; o++) for (let i = 1; i < count; i++) out[i] += out[i - 1]
    return out
  }
}

/** many lines: x0, z0, x1, z1 … in metres */
function shapes(c: Columns, name: string, unit: number): number[][] {
  const n = c.get(`${name}.n`), x = c.get(`${name}.x`), z = c.get(`${name}.z`), out: number[][] = new Array(n.length)
  for (let i = 0, k = 0; i < n.length; i++) {
    const p: number[] = new Array(n[i] * 2)
    for (let j = 0; j < n[i]; j++, k++) { p[j * 2] = x[k] / unit; p[j * 2 + 1] = z[k] / unit }
    out[i] = p
  }
  return out
}

function* houses(c: Columns, to: Building[], near: boolean): Generator<void> {
  const unit = c.head.unit, p = shapes(c, 'house', unit), floors = c.get('house.floors'), kind = c.get('house.kind'), h = c.get('house.h'), look = c.get('house.look'), seed = c.get('house.seed')
  yield
  for (let i = 0; i < p.length; i++) {
    const k = KINDS[kind[i]], usual = floors[i] * (FLOOR[k] ?? 305) + (k === 'kiosk' ? 0 : 100)
    // the ring is rounded to decimetres, in the file and in the full map at home
    to.push({ p: p[i], h: near ? (usual + h[i]) / 100 : (Math.floor((usual + 5) / 10) + h[i]) / 10, floors: floors[i], kind: k, colour: look[i] >> 1, roof: look[i] & 1 ? 'tiled' : 'flat', seed: seed[i] / (near ? 10000 : 100), near })
    if (i % 700 === 699) yield
  }
}

function* trees(c: Columns, to: CityData['trees']): Generator<void> {
  const unit = c.head.unit, many = c.get('tree.of'), x = c.get('tree.x'), z = c.get('tree.z'), scale = c.get('tree.scale'), turn = c.get('tree.turn')
  const green = c.get('tree.green'), red = c.get('tree.red'), blue = c.get('tree.blue'), full = (v: number): number => (v << 3) | (v >> 2)
  yield
  for (let k = 0, i = 0; k < many.length; k++) for (let j = 0; j < many[k]; j++, i++) { to.push([x[i] / unit, z[i] / unit, k, scale[i] / 40, (turn[i] / 64) * TURN, (full(green[i] + red[i]) << 16) | (full(green[i]) << 8) | full(green[i] + blue[i])]); if (i % 2500 === 2499) yield }
}

function props(c: Columns, to: CityData['props']): void {
  const { unit, props: names } = c.head, many = c.get('prop.of'), x = c.get('prop.x'), z = c.get('prop.z'), heading = c.get('prop.heading'), high = c.get('prop.high'), y = c.get('prop.y'), first = to.length, turn = high.length || c.has('prop.high') ? 1024 : 256
  for (let k = 0, i = 0; k < many.length; k++) for (let j = 0; j < many[k]; j++, i++) to.push([names[k], x[i] / unit, z[i] / unit, (heading[i] / turn) * TURN])
  // the few that do not stand on the ground
  high.forEach((i, n) => { (to[first + i]! as (string | number)[]).push(y[n]! / 100) })
}

function bays(c: Columns, to: CityData['parking']): void {
  const unit = c.head.unit, x = c.get('bay.x'), z = c.get('bay.z'), heading = c.get('bay.heading')
  for (let i = 0; i < x.length; i++) to.push([x[i] / unit, z[i] / unit, (heading[i] / 1024) * TURN])
  // where a bus stands
  const busX = c.get('bus.x'), busZ = c.get('bus.z'), turn = c.get('bus.heading')
  for (let i = 0; i < busX.length; i++) to.push([busX[i] / 10, busZ[i] / 10, turn[i] / 100, 1])
}

function* lanes(c: Columns, to: Lane[]): Generator<void> {
  const p = shapes(c, 'lane', 100), kind = c.get('lane.kind'), width = c.get('lane.width'), speed = c.get('lane.speed'), from = c.get('lane.from'), lead = c.get('lane.to')
  yield
  const first = to.length
  for (let i = 0; i < p.length; i++) to.push({ p: p[i], width: width[i] / 100, speed: speed[i] / 10, next: [], kind: WAYS[kind[i]] })
  yield
  // a way through a junction knows the street it comes from; the street learns it here, in order
  for (let i = 0; i < p.length; i++) if (from[i]) { to[from[i] - 1].next.push(first + i); to[first + i].next.push(lead[i]) }
  yield
  const who = c.get('yield.who'), whom = c.get('yield.whom')
  for (let i = 0; i < who.length; i++) (to[who[i]].yield ??= []).push(who[i] + whom[i])
}

function* walks(c: Columns, to: CityData['walks']): Generator<void> {
  const x = c.get('walk.x'), z = c.get('walk.z'), long = c.get('walk.n'), at = c.get('walk.at'), kind = c.get('walk.kind')
  yield
  let top = to.nodes.length
  for (let i = 0; i < x.length; i++) to.nodes.push([x[i] / 100, z[i] / 100])
  yield
  // chains: every word is the next new node, or a known one counted back from there
  for (let k = 0, i = 0, e = 0; k < long.length; k++) {
    let last = -1
    for (let j = 0; j <= long[k]; j++, i++) {
      const n = at[i] ? top - at[i] : top++
      if (j) to.edges.push([last, n, kind[e++] as WalkKind])
      last = n
    }
  }
}

function* sheet(c: Columns): Generator<void, Sheet> {
  const { half, cell, n, levels } = c.head.sheet, row = c.get('sheet.row'), col = c.get('sheet.col'), what = c.get('sheet.what'), long = c.get('sheet.long')
  yield
  const move = c.bytes('sheet.move'), kinds = new Uint8Array(Math.ceil((n * n) / 2)), m = Math.ceil(n / 4), beach = new Float32Array(m * m)
  yield
  // the borders first, as what changes there; summed up along the rows they give the map
  for (let k = 0, i = 0, busy = 0; k < row.length; k++) {
    let x = col[k], cellAt = row[k] * n
    const w = what[k], w4 = w << 4
    for (let j = 0; ; j++) {
      const c2 = cellAt + x
      kinds[c2 >> 1] |= c2 & 1 ? w4 : w
      if (j === long[k]) break
      x += move[i++] - 3; cellAt += n
    }
    if ((busy += long[k] + 12) > 100000) { busy = 0; yield }
  }
  yield
  for (let r = 0; r < n; r++) {
    let now = 15
    for (let k = r * n, end = k + n; k < end; k++) {
      const b = k >> 1
      if (k & 1) { now ^= kinds[b] >> 4; kinds[b] = (kinds[b] & 15) | (now << 4) } else { now ^= kinds[b] & 15; kinds[b] = (kinds[b] & 240) | now }
    }
    if (r % 200 === 199) yield
  }
  const heights = c.get('sheet.beach'), SAND = SHEET_LAYERS.indexOf('sand')
  let h = 0
  for (let r = 0; r < m; r++) {
    for (let q = 0; q < m; q++) {
      let sand = false
      for (let a = r * 4; a < Math.min(n, r * 4 + 4) && !sand; a++) for (let b = q * 4; b < Math.min(n, q * 4 + 4); b++) { const k = a * n + b; if ((k & 1 ? kinds[k >> 1] >> 4 : kinds[k >> 1] & 15) === SAND) { sand = true; break } }
      if (sand) beach[r * m + q] = heights[h++] / 100
    }
    if (r % 60 === 59) yield
  }
  return { half, cell, n, kinds, beach, levels }
}

function surface(c: Columns, name: string, y: number): Surface {
  const x = c.get(`${name}.x`), z = c.get(`${name}.z`), back = c.get(`${name}.back`), position = new Float32Array(x.length * 3), index = new Uint32Array(back.length)
  for (let i = 0; i < x.length; i++) { position[i * 3] = x[i] / 10; position[i * 3 + 1] = y; position[i * 3 + 2] = z[i] / 10 }
  // a corner is new when its word is 0 and the highest one so far has been used
  for (let i = 0, top = -1; i < back.length; i++) { if (back[i] === 0) index[i] = ++top; else index[i] = top + 1 - back[i] }
  return { position, index }
}

export function* readCentre(file: ArrayBuffer): Generator<void, Centre> {
  const c = new Columns(file), { head } = c
  const city: CityData = {
    origin: head.origin!, half: head.half!, buildings: [], trees: [], species: head.species!, props: [], parking: [], lanes: [], walks: { nodes: [], edges: [] }, areas: [], entrances: [], curbs: [], marks: [], ground: [], names: head.names ?? [],
  }
  yield* houses(c, city.buildings, true)
  yield* trees(c, city.trees)
  props(c, city.props); bays(c, city.parking)
  yield
  yield* lanes(c, city.lanes)
  yield
  yield* walks(c, city.walks)
  yield
  const kind = c.get('area.kind'), colour = c.get('area.colour'), x = c.get('door.x'), z = c.get('door.z'), heading = c.get('door.heading'), house = c.get('door.house')
  shapes(c, 'area', 10).forEach((p, i) => city.areas.push({ kind: AREAS[kind[i]], p, ...(colour[i] ? { colour: colour[i] } : {}) }))
  for (let i = 0; i < x.length; i++) city.entrances.push([x[i] / 100, z[i] / 100, heading[i] / 1000, house[i]])
  const sea = surface(c, 'sea', head.sea!), lakes = surface(c, 'lake', head.lake!)
  yield
  return { city, sheet: yield* sheet(c), sea, lakes, stamp: head.stamp }
}

export function* readRing(file: ArrayBuffer, city: CityData): Generator<void, Ring> {
  const c = new Columns(file)
  yield* houses(c, city.buildings, false)
  yield* trees(c, city.trees)
  props(c, city.props); bays(c, city.parking)
  yield
  yield* lanes(c, city.lanes)
  yield
  yield* walks(c, city.walks)
  yield
  const map = yield* sheet(c)
  city.reach = c.head.reach
  return { sheet: map, stamp: c.head.stamp }
}
