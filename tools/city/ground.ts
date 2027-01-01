/** The ground, worked out at home from the full map: its pieces in blocks, the lines and maps that the shader asks, and everything that lies on it. */
import type { CityData, GroundLayer } from '../../src/contracts.ts'
import { BED, BELT, DECAL, DRY, DUNES, GREY, GRID, HALF, LAWN, LAYER, SQUARE } from '../../src/view/city/layers.ts'
import { eachLine, REACH, type Lines } from '../../src/view/city/lines.ts'
import type { Range } from '../../src/view/city/pieces.ts'
import { inside } from '../../src/view/city/poly.ts'
import { hash, Rand } from '../../src/view/city/rand.ts'
import { courts, promenade, type Court, type Walk } from './fields.ts'
import { above565 } from './looks.ts'
import type { Run } from './tracks.ts'

/** the fine maps: this many points along a side; the map of the nearest lines is half as fine */
const N = 2048, CELL = (2 * HALF) / N, ROUGH = 1024
/** blocks of 100 m belong to the centre when their middle lies inside this square; no triangle there crosses a line of the 100 m grid */
export const CENTRE = 700

/** a flat piece of ground: x, y, z; layer, nothing, a number for the whole piece in two bytes */
export interface Land { position: Float32Array; mat: Uint8Array; index: Uint32Array; ranges: Range[] }
/** rectangles on the ground, sorted into blocks: middle, direction, half length and half width in mm, what it is (kind + 16 * layer), number of the piece it lies on */
export interface Marks { where: Float32Array; turn: Uint16Array; size: Uint16Array; what: Uint8Array; seed: Uint16Array; ranges: Range[] }
interface Mesh { layer: number; v: Float32Array; ix: Uint32Array; seed: Uint16Array; /** second byte of the material, for each triangle */ kind: Uint8Array | null }

export interface Ground {
  land: { centre: Land; ring: Land }
  /** few large pieces for the widest pictures, and the true outline at the water */
  plain: { position: Float32Array; index: Uint32Array }
  marks: { centre: Marks; ring: Marks }
  lines: Lines
  /** for every 1.4 m of the centre the number of the nearest kerb, lane and wall, three maps after each other */
  nearest: Uint16Array
  zone: { side: number; data: Uint8Array }
  belt: { side: number; data: Uint8Array }
  shore: number[]
  /** number of the layer at a point near the centre (LAYER), or -1 */
  layerAt(x: number, z: number): number
  /** the number of the piece that every corner belongs to, for each entry of the map's list of ground */
  seeds: Uint16Array[]
}

const snap = (v: number): number => Math.round(v / GRID) * GRID

/** `green`: what grows at a point, as far as somebody has seen it: 1 lawn, 2 dry grass; `floor`: the colour of a court or playground, in 16 bits; `runs`: where wheels and feet have worn the open land; `measured`: courts and the walk by the sea */
export function makeGround(data: CityData, bin: ArrayBuffer, green: (x: number, z: number) => number, floor: (court: boolean, x: number, z: number) => number, runs: Run[], measured: { courts: Court[]; promenade: Walk[] }): Ground {
  const meshes: Mesh[] = [], layerMap = new Uint8Array(N * N), seeds: Uint16Array[] = []
  for (const g of data.ground) {
    if (g.layer === 'water') { seeds.push(new Uint16Array()); continue }
    const layer = LAYER[g.layer as Exclude<GroundLayer, 'water'>], v = new Float32Array(bin, g.vertexByte, g.vertices * 3), ix = new Uint32Array(bin, g.indexByte, g.indices), seed = pieceSeeds(v, ix, layer)
    if (layer === LAYER.court || layer === LAYER.playground) paintFloors(v, ix, seed, (x, z) => (layer === LAYER.court && x > -95 && x < 75 && z > -670 && z < -140 ? RED_TRACK : floor(layer === LAYER.court, x, z)))
    for (let t = 0; t < ix.length; t += 3) { const [a, b, c] = [ix[t]! * 3, ix[t + 1]! * 3, ix[t + 2]! * 3]; fill(layerMap, layer + 1, v[a]!, v[a + 2]!, v[b]!, v[b + 2]!, v[c]!, v[c + 2]!) }
    meshes.push({ layer, v, ix, seed, kind: layer === LAYER.grass ? lawns(v, ix, seed, green) : layer === LAYER.plaza ? squares(v, ix, data) : layer === LAYER.sand ? dunes(v, ix, seed) : layer === LAYER.pavement ? greyOnes(v, ix) : null }); seeds.push(seed)
  }
  const layerAt = (x: number, z: number): number => { const i = Math.floor((x + HALF) / CELL), k = Math.floor((z + HALF) / CELL); return i < 0 || k < 0 || i >= N || k >= N ? -1 : layerMap[k * N + i]! - 1 }
  // which piece lies where, in steps of 86 cm: whoever paints a mark has to know what shows through it
  const n = 4096, pieces = new Uint32Array(n * n), cell = (v: number): number => Math.floor(((v + BELT) / (2 * BELT)) * n)
  for (const { layer, v, ix, seed } of meshes) for (let t = 0; t < ix.length; t += 3) { const [a, b, c] = [ix[t]! * 3, ix[t + 1]! * 3, ix[t + 2]! * 3]; fill(pieces, ((layer + 1) << 16) | seed[ix[t]!]!, v[a]!, v[a + 2]!, v[b]!, v[b + 2]!, v[c]!, v[c + 2]!, n, BELT) }
  const lies = (x: number, z: number): number => (pieces[cell(z) * n + cell(x)] ?? 0) >> 16
  for (const m of meshes) if (m.layer === LAYER.grass && m.kind) beds(m.v, m.ix, m.kind, (x, z) => lies(x, z) - 1)
  const seedAt = (x: number, z: number, layer: number): number => {
    const i = cell(x), k = cell(z)
    for (const [a, b] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) { const v = pieces[(k + b) * n + i + a] ?? 0; if (v >> 16 === layer + 1) return v & 65535 }
    return 0
  }
  const lines = allLines(data), { nearest, wall } = nearestMaps(lines), around = belt(data, bin)
  return {
    land: landOf(meshes), plain: plain(data, bin), marks: marksOf(data, bin, layerAt, around.at, seedAt, lines, nearest, runs, measured), lines, nearest, zone: zoneMap(data, layerMap, wall), belt: around, shore: shore(data, bin), layerAt, seeds,
  }
}

// ---------------------------------------------------------------------------------------------- pieces of ground

function landOf(meshes: Mesh[]): Ground['land'] {
  const blocks = new Map<string, [mesh: number, triangle: number][]>()
  meshes.forEach(({ v, ix }, m) => {
    for (let t = 0; t < ix.length; t += 3) {
      const x = (v[ix[t]! * 3]! + v[ix[t + 1]! * 3]! + v[ix[t + 2]! * 3]!) / 3, z = (v[ix[t]! * 3 + 2]! + v[ix[t + 1]! * 3 + 2]! + v[ix[t + 2]! * 3 + 2]!) / 3, far = Math.max(Math.abs(x), Math.abs(z))
      const s = far < CENTRE ? 100 : far < 3000 ? 600 : 6000, key = `${s} ${Math.floor(x / s)} ${Math.floor(z / s)}`, list = blocks.get(key)
      if (list) list.push([m, t]); else blocks.set(key, [[m, t]])
    }
  })
  const make = (centre: boolean): Land => {
    const position: number[] = [], mat: number[] = [], index: number[] = [], ranges: Range[] = []
    if (centre) {
      // first of all what one sees through the thin gaps between two heights: the pages are painted in this order, without depth
      const e = 15000; position.push(-e, -0.8, e, e, -0.8, e, e, -0.8, -e, -e, -0.8, -e); for (let i = 0; i < 4; i++) mat.push(LAYER.under, 0, 0, 0)
      index.push(0, 1, 2, 0, 2, 3); ranges.push({ start: 0, count: 6, x: 0, y: 0, z: 0, r: 2.2 * e })
    }
    for (const [key, list] of [...blocks].sort(([a], [b]) => order(a) - order(b))) {
      if (key.startsWith('100 ') !== centre) continue
      const at = new Map<number, number>(), start = index.length
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
      for (const [m, t] of list) for (let c = 0; c < 3; c++) {
        const { v, ix, seed, layer, kind } = meshes[m]!, i = ix[t + c]!, what = kind?.[t / 3] ?? 0, id = (i * 16 + m) * 32 + what
        let n = at.get(id)
        if (n === undefined) {
          at.set(id, (n = position.length / 3))
          const x = snap(v[i * 3]!), z = snap(v[i * 3 + 2]!); position.push(x, v[i * 3 + 1]!, z); mat.push(layer, what, seed[i]! & 255, seed[i]! >> 8)
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z
        }
        index.push(n)
      }
      ranges.push({ start, count: index.length - start, x: (x0 + x1) / 2, y: 0, z: (z0 + z1) / 2, r: Math.hypot(x1 - x0, z1 - z0) / 2 + 1 })
    }
    return { position: Float32Array.from(position), mat: Uint8Array.from(mat), index: Uint32Array.from(index), ranges }
  }
  return { centre: make(true), ring: make(false) }
}
/** blocks in lines from west to east: neighbours follow each other, that packs better */
const order = (key: string): number => { const [s, x, z] = key.split(' ').map(Number) as [number, number, number]; return s * 1e6 + (z + 200) * 1000 + x }

/** The land for the widest pictures: big squares, and near the water the real pieces, because of their outline. */
function plain(data: CityData, bin: ArrayBuffer): Ground['plain'] {
  const position: number[] = [], index: number[] = [], kept = new Set<string>()
  const quad = (x0: number, z0: number, x1: number, z1: number, y: number): void => { const i = position.length / 3; position.push(x0, y, z1, x1, y, z1, x1, y, z0, x0, y, z0); index.push(i, i + 1, i + 2, i, i + 2, i + 3) }
  // fine squares out to 3 km, coarse ones to the horizon
  for (const [C, E, hole] of [[50, 3000, 0], [500, 15000, 3000]] as const) {
    const M = (2 * E) / C, wet = new Uint8Array(M * M), F = 10, dry = new Uint8Array(M * M * F * F), done = new Uint8Array(M * M), to = (v: number): number => Math.min(M - 1, Math.max(0, Math.floor((v + E) / C)))
    const cells = (t: number[], use: (i: number, x: number, z: number) => void): void => {
      const [x0, x1, z0, z1] = [Math.min(t[0]!, t[2]!, t[4]!), Math.max(t[0]!, t[2]!, t[4]!), Math.min(t[1]!, t[3]!, t[5]!), Math.max(t[1]!, t[3]!, t[5]!)]
      if (x0 > E || x1 < -E || z0 > E || z1 < -E) return
      for (let z = to(z0); z <= to(z1); z++) for (let x = to(x0); x <= to(x1); x++) {
        // apart when all corners of the square lie outside one side of the triangle
        const px = x * C - E, pz = z * C - E, apart = [0, 2, 4].some((a) => {
          const b = (a + 2) % 6, c = (a + 4) % 6, side = (q: number, r: number): number => (t[b]! - t[a]!) * (r - t[a + 1]!) - (t[b + 1]! - t[a + 1]!) * (q - t[a]!), s = Math.sign(side(t[c]!, t[c + 1]!))
          return side(px, pz) * s < 0 && side(px + C, pz) * s < 0 && side(px, pz + C) * s < 0 && side(px + C, pz + C) * s < 0
        })
        if (!apart) use(z * M + x, px, pz)
      }
    }
    const triangles = (water: boolean, use: (t: number[], y: number[], key: string) => void): void => {
      for (const g of data.ground) {
        if ((g.layer === 'water') !== water) continue
        const v = new Float32Array(bin, g.vertexByte, g.vertices * 3), ix = new Uint32Array(bin, g.indexByte, g.indices)
        for (let i = 0; i < ix.length; i += 3) { const [a, b, c] = [ix[i]! * 3, ix[i + 1]! * 3, ix[i + 2]! * 3]; use([v[a]!, v[a + 2]!, v[b]!, v[b + 2]!, v[c]!, v[c + 2]!], [v[a + 1]!, v[b + 1]!, v[c + 1]!], `${g.layer} ${i}`) }
      }
    }
    // a square is replaced only when land fills it: neither water nor the end of the map
    triangles(false, (t) => fill(dry, 1, t[0]!, t[1]!, t[2]!, t[3]!, t[4]!, t[5]!, M * F, E))
    for (let i = 0; i < dry.length; i++) if (!dry[i]) wet[Math.floor(Math.floor(i / (M * F)) / F) * M + Math.floor((i % (M * F)) / F)] = 1
    triangles(true, (t) => cells(t, (i) => { wet[i] = 1 }))
    const inner = (i: number): boolean => { const x = (i % M) * C - E, z = Math.floor(i / M) * C - E; return x >= -hole && x < hole && z >= -hole && z < hole }
    for (let i = 0; i < M * M; i++) if (wet[i] || inner(i)) done[i] = 1
    for (let z = 0; z < M; z++) for (let x = 0; x < M; x++) {
      if (done[z * M + x]) continue
      let w = 1, h = 1
      while (x + w < M && !done[z * M + x + w]) w++
      const row = (r: number): boolean => { for (let k = 0; k < w; k++) if (done[r * M + x + k]) return false; return true }
      while (z + h < M && row(z + h)) h++
      for (let r = z; r < z + h; r++) for (let k = x; k < x + w; k++) done[r * M + k] = 1
      quad(x * C - E, z * C - E, (x + w) * C - E, (z + h) * C - E, 0.05)
    }
    const at = new Map<string, number>()
    triangles(false, (t, y, key) => {
      let keep = false
      cells(t, (i) => { if (wet[i] && !inner(i)) keep = true })
      if (!keep || kept.has(key)) return
      kept.add(key)
      for (let c = 0; c < 3; c++) { const spot = `${t[c * 2]} ${y[c]} ${t[c * 2 + 1]}`; let n = at.get(spot); if (n === undefined) { at.set(spot, (n = position.length / 3)); position.push(t[c * 2]!, y[c]!, t[c * 2 + 1]!) } index.push(n) }
    })
  }
  quad(-15000, -15000, 15000, 15000, -0.8)
  return { position: Float32Array.from(position), index: Uint32Array.from(index) }
}

/** Pieces that hang together (one pavement round a block, one lawn) get one random number: it chooses their stones and colours. */
function pieceSeeds(v: Float32Array, ix: Uint32Array, layer: number): Uint16Array {
  const n = v.length / 3, up = new Int32Array(n).map((_, i) => i), out = new Uint16Array(n)
  const root = (a: number): number => { while (up[a] !== a) { up[a] = up[up[a]!]!; a = up[a]! } return a }
  for (let t = 0; t < ix.length; t += 3) { const a = root(ix[t]!); up[root(ix[t + 1]!)] = a; up[root(ix[t + 2]!)] = root(a) }
  // the position of a corner, not its number: the same after every new build of the map
  for (let i = 0; i < n; i++) { const r = root(i); out[i] = hash(Math.round(v[r * 3]! * 10) + layer * 7e5, Math.round(v[r * 3 + 2]! * 10)) & 0xffff }
  return out
}

/** the running track beside the boulevard is brick red */
const RED_TRACK = (19 << 11) | (25 << 5) | 10
/** Courts and playgrounds carry their colour where other pieces have a number by chance. */
function paintFloors(v: Float32Array, ix: Uint32Array, seed: Uint16Array, colour: (x: number, z: number) => number): void {
  const box = new Map<number, [number, number, number, number]>()
  for (const i of ix) { const x = v[i * 3]!, z = v[i * 3 + 2]!, b = box.get(seed[i]!); if (b) { b[0] = Math.min(b[0], x); b[1] = Math.max(b[1], x); b[2] = Math.min(b[2], z); b[3] = Math.max(b[3], z) } else box.set(seed[i]!, [x, x, z, z]) }
  const to = new Map([...box].map(([k, [x0, x1, z0, z1]]) => [k, colour((x0 + x1) / 2, (z0 + z1) / 2)]))
  for (let i = 0; i < seed.length; i++) seed[i] = to.get(seed[i]!) ?? seed[i]!
}

/** Each piece of grass is a lawn or dry, whatever covers more of it; LAWN and DRY for the shader, 0 where nobody has looked. */
function lawns(v: Float32Array, ix: Uint32Array, seed: Uint16Array, green: (x: number, z: number) => number): Uint8Array {
  const votes = new Map<number, [number, number]>(), out = new Uint8Array(ix.length / 3)
  for (let t = 0; t < ix.length; t += 3) {
    const [a, b, c] = [ix[t]! * 3, ix[t + 1]! * 3, ix[t + 2]! * 3], [ax, az, bx, bz, cx, cz] = [v[a]!, v[a + 2]!, v[b]!, v[b + 2]!, v[c]!, v[c + 2]!] as const, area = Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) / 2, many = Math.min(40, Math.ceil(area / 20)), id = seed[ix[t]!]!
    let o = votes.get(id); if (!o) votes.set(id, (o = [0, 0]))
    for (let k = 0; k < many; k++) { let p = ((k + 0.5) * 0.7549) % 1, q = ((k + 0.5) * 0.5698) % 1; if (p + q > 1) { p = 1 - p; q = 1 - q } const g = green(ax + (bx - ax) * p + (cx - ax) * q, az + (bz - az) * p + (cz - az) * q); if (g) o[g - 1]! += area / many }
  }
  for (let i = 0; i < out.length; i++) { const o = votes.get(seed[ix[i * 3]!]!); if (o && o[0] + o[1] > 4) out[i] = o[0] > o[1] ? LAWN : DRY }
  return out
}

/** Small pieces of green with asphalt or paving all round are no lawns: shrubs grow there between kerbs. */
function beds(v: Float32Array, ix: Uint32Array, kind: Uint8Array, layerAt: (x: number, z: number) => number): void {
  const up = Int32Array.from({ length: v.length / 3 }, (_, i) => i), root = (a: number): number => { while (up[a] !== a) { up[a] = up[up[a]!]!; a = up[a]! } return a }, once = new Map<number, number>()
  for (let t = 0; t < ix.length; t++) { const a = ix[t]!, b = ix[t - (t % 3) + ((t + 1) % 3)]!, key = Math.min(a, b) * 4e6 + Math.max(a, b); up[root(a)] = root(b); once.set(key, once.has(key) ? -1 : t) }
  // area, border, and how much of it lies against asphalt and against paving
  const all = new Map<number, [number, number, number, number]>(), of = (i: number): [number, number, number, number] => { const r = root(i); let q = all.get(r); if (!q) all.set(r, (q = [0, 0, 0, 0])); return q }
  for (let t = 0; t < ix.length; t += 3) { const [a, b, c] = [ix[t]! * 3, ix[t + 1]! * 3, ix[t + 2]! * 3]; of(ix[t]!)[0] += Math.abs((v[b]! - v[a]!) * (v[c + 2]! - v[a + 2]!) - (v[c]! - v[a]!) * (v[b + 2]! - v[a + 2]!)) / 2 }
  for (const t of once.values()) {
    if (t < 0) continue
    const a = ix[t]! * 3, b = ix[t - (t % 3) + ((t + 1) % 3)]! * 3, dx = v[b]! - v[a]!, dz = v[b + 2]! - v[a + 2]!, l = Math.hypot(dx, dz)
    if (l < 0.05) continue
    const q = of(ix[t]!), out = layerAt((v[a]! + v[b]!) / 2 - (dz / l) * 1.2, (v[a + 2]! + v[b + 2]!) / 2 + (dx / l) * 1.2); q[1] += l
    if (out === LAYER.asphalt || out === LAYER.parking) q[2] += l; else if (out === LAYER.plaza || out === LAYER.pavement) q[3] += l
  }
  for (let t = 0; t < ix.length; t += 3) {
    const [area, border, cars, paved] = of(ix[t]!)
    if ((area < 60 && cars > 0.5 * border && cars + paved > 0.8 * border) || (area < 150 && paved > 0.8 * border)) kind[t / 3] = BED
  }
}

/** Paving is a public square, or the yards of many houses, each with its own. */
function squares(v: Float32Array, ix: Uint32Array, data: CityData): Uint8Array {
  const out = new Uint8Array(ix.length / 3), areas = data.areas.filter((a) => a.kind === 'plaza' || a.kind === 'market')
  for (let t = 0; t < ix.length; t += 3) {
    const [a, b, c] = [ix[t]! * 3, ix[t + 1]! * 3, ix[t + 2]! * 3], x = (v[a]! + v[b]! + v[c]!) / 3, z = (v[a + 2]! + v[b + 2]! + v[c + 2]!) / 3
    if (areas.some((q) => inside(q.p, x, z))) out[t / 3] = SQUARE
  }
  return out
}

/** Pavements are laid with red-brown stones, only those of the diagonal street in the north-east are grey. */
function greyOnes(v: Float32Array, ix: Uint32Array): Uint8Array {
  const [x0, z0, dx, dz] = [121, -192, Math.sin(1.204), -Math.cos(1.204)] as const
  return Uint8Array.from({ length: ix.length / 3 }, (_, t) => {
    const [a, b, c] = [ix[t * 3]! * 3, ix[t * 3 + 1]! * 3, ix[t * 3 + 2]! * 3], x = (v[a]! + v[b]! + v[c]!) / 3 - x0, z = (v[a + 2]! + v[b + 2]! + v[c + 2]!) / 3 - z0, along = x * dx + z * dz
    return along > -15 && along < 900 && Math.abs(x * dz - z * dx) < 24 ? GREY : 0
  })
}

/** Sand that never comes down to the water is no beach. */
function dunes(v: Float32Array, ix: Uint32Array, seed: Uint16Array): Uint8Array {
  const low = new Map<number, number>()
  for (const i of ix) low.set(seed[i]!, Math.min(low.get(seed[i]!) ?? 9, v[i * 3 + 1]!))
  return Uint8Array.from({ length: ix.length / 3 }, (_, t) => (low.get(seed[ix[t * 3]!]!)! < -0.1 ? 0 : DUNES))
}

/** marks all map points inside a triangle; the map is a square of n points a side that reaches `half` metres from the middle */
export function fill(map: Uint8Array | Uint32Array, value: number, ax: number, az: number, bx: number, bz: number, cx: number, cz: number, n = N, half = HALF): void {
  const cell = (2 * half) / n, g = (q: number): number => (q + half) / cell - 0.5
  ax = g(ax); az = g(az); bx = g(bx); bz = g(bz); cx = g(cx); cz = g(cz)
  const z0 = Math.max(0, Math.ceil(Math.min(az, bz, cz))), z1 = Math.min(n - 1, Math.floor(Math.max(az, bz, cz)))
  for (let z = z0; z <= z1; z++) {
    let lo = Infinity, hi = -Infinity
    const cross = (px: number, pz: number, qx: number, qz: number): void => {
      if (pz > z === qz > z) return
      const x = px + ((z - pz) / (qz - pz)) * (qx - px)
      if (x < lo) lo = x; if (x > hi) hi = x
    }
    cross(ax, az, bx, bz); cross(bx, bz, cx, cz); cross(cx, cz, ax, az)
    for (let x = Math.max(0, Math.ceil(lo)); x <= Math.min(n - 1, Math.floor(hi)); x++) map[z * n + x] = value
  }
}

// ---------------------------------------------------------------------------------------------- lines and maps

/** kerbs sorted by blocks of 100 m, lanes, walls; on the grid that the file can hold, so that the page counts exactly the same lines */
function allLines(data: CityData): Lines {
  const points: number[] = [], runs: number[] = [], kinds: number[] = [], sets: number[] = []
  const set = (list: { p: number[]; kind: number }[], reach: number): void => {
    let many = 0
    for (const { p, kind } of list) {
      const q: number[] = []
      for (let i = 0; i < p.length; i += 2) { const x = snap(p[i]!), z = snap(p[i + 1]!); if (!q.length || x !== q[q.length - 2] || z !== q[q.length - 1]) q.push(x, z) }
      // what no point of the maps can reach
      if (q.length < 4 || !q.some((_, i) => !(i & 1) && Math.max(Math.abs(q[i]!), Math.abs(q[i + 1]!)) < HALF + reach)) continue
      points.push(...q); runs.push(q.length / 2); kinds.push(kind); many++
    }
    sets.push(many)
  }
  const block = (p: number[]): number => { const m = p.length >> 2 << 1; return Math.floor((p[m]! + 2000) / 100) * 64 + Math.floor((p[m + 1]! + 2000) / 100) }
  set(data.curbs.map((c) => ({ p: c.p, kind: { redwhite: 1, bluewhite: 2, blackwhite: 3 }[c.c as string] ?? 0 })).sort((a, b) => block(a.p) - block(b.p)), REACH[0])
  set(data.lanes.map((l) => ({ p: l.p, kind: l.kind === 'lane' ? 0 : l.kind === 'turn' ? 1 : 2 })), REACH[1])
  set(data.buildings.filter((b) => b.near).map((b) => ({ p: b.p, kind: 0 })), REACH[2])
  return { points: Float32Array.from(points), runs: Uint16Array.from(runs), kinds: Uint8Array.from(kinds), sets }
}

/** For every point of the map the number of the nearest line of each kind; and, finer, the distance to the nearest wall. */
function nearestMaps(lines: Lines): { nearest: Uint16Array; wall: Float32Array } {
  const nearest = new Uint16Array(ROUGH * ROUGH * 3), wall = new Float32Array(N * N).fill(1e9), best = [0, 1, 2].map(() => new Float32Array(ROUGH * ROUGH).fill(1e9))
  const last = eachLine(lines, (l) => {
    const reach = REACH[l.set]!, dx = l.bx - l.ax, dz = l.bz - l.az, l2 = dx * dx + dz * dz
    const near = (n: number, use: (at: number, d: number) => void): void => {
      const cell = (2 * HALF) / n, from = (a: number, b: number): number => Math.max(0, Math.ceil((Math.min(a, b) - reach + HALF) / cell - 0.5)), to = (a: number, b: number): number => Math.min(n - 1, Math.floor((Math.max(a, b) + reach + HALF) / cell - 0.5))
      for (let r = from(l.az, l.bz); r <= to(l.az, l.bz); r++) for (let c = from(l.ax, l.bx); c <= to(l.ax, l.bx); c++) {
        const qx = (c + 0.5) * cell - HALF - l.ax, qz = (r + 0.5) * cell - HALF - l.az, t = Math.min(1, Math.max(0, (qx * dx + qz * dz) / l2)), d = (qx - dx * t) ** 2 + (qz - dz * t) ** 2
        if (d < reach * reach) use(r * n + c, d)
      }
    }
    near(ROUGH, (at, d) => { if (d < best[l.set]![at]!) { best[l.set]![at] = d; nearest[l.set * ROUGH * ROUGH + at] = l.id } })
    if (l.set === 2) near(N, (at, d) => { if (d < wall[at]!) wall[at] = d })
  })
  if (last > 65535) throw new Error(`${last} lines: a map of 16 bits cannot name them`)
  return { nearest, wall }
}

/** red: sand (all of it) and soil (two thirds) near by, green: grass near by, blue: under a tree, alpha: near a house. Soft things need no fine grid. */
function zoneMap(data: CityData, layerMap: Uint8Array, wall: Float32Array): Ground['zone'] {
  const fine = new Float32Array(N * N * 4), tmp = new Float32Array(N * N), side = 512, k0 = N / side, out = new Uint8Array(side * side * 4)
  const soften = (k: number, of: (l: number) => number): void => {
    const at = (x: number, z: number): number => of(layerMap[Math.min(N - 1, Math.max(0, z)) * N + Math.min(N - 1, Math.max(0, x))]! - 1)
    for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) tmp[z * N + x] = (at(x - 1, z) + 2 * at(x, z) + at(x + 1, z)) / 4
    for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) fine[(z * N + x) * 4 + k] = (tmp[Math.max(0, z - 1) * N + x]! + 2 * tmp[z * N + x]! + tmp[Math.min(N - 1, z + 1) * N + x]!) / 4
  }
  soften(0, bareness); soften(1, (l) => (l === LAYER.grass ? 255 : 0))
  for (const [x, z, species, scale] of data.trees) {
    const name = data.species[species] ?? '', R = (name.includes('palm') ? 1.3 : name === 'hedge' || name === 'bush' ? 1 : name === 'cypress' ? 1.2 : 2.9) * scale + 0.5, from = (v: number): number => Math.max(0, Math.floor((v - R + HALF) / CELL)), to = (v: number): number => Math.min(N - 1, Math.ceil((v + R + HALF) / CELL))
    for (let k = from(z); k <= to(z); k++) for (let i = from(x); i <= to(x); i++) {
      const d = Math.hypot((i + 0.5) * CELL - HALF - x, (k + 0.5) * CELL - HALF - z) / R, at = (k * N + i) * 4 + 2
      if (d < 1) fine[at] = Math.max(fine[at]!, 255 * (1 - d * d))
    }
  }
  for (let i = 0; i < N * N; i++) if (wall[i]! < 25) fine[i * 4 + 3] = 255 * Math.exp(-Math.sqrt(wall[i]!) * 0.9)
  for (let z = 0; z < side; z++) for (let x = 0; x < side; x++) for (let k = 0; k < 4; k++) {
    let sum = 0
    for (let j = 0; j < k0; j++) for (let i = 0; i < k0; i++) sum += fine[((z * k0 + j) * N + x * k0 + i) * 4 + k]!
    out[(z * side + x) * 4 + k] = few(sum / (k0 * k0))
  }
  return { side, data: out }
}
/** the shader tells dunes from earth by this, without a line between them */
const bareness = (layer: number): number => (layer === LAYER.sand ? 255 : layer === LAYER.soil ? 170 : 0)
/** 26 steps are enough for something soft, and pack better than 256 */
const few = (v: number): number => Math.min(255, Math.round(v / 10) * 10)

/** the same for the city around the centre, coarser: enough for the shade at the foot of houses and for soft borders */
function belt(data: CityData, bin: ArrayBuffer): Ground['belt'] & { at: (x: number, z: number) => number } {
  const n = 768, kinds = new Uint8Array(n * n), houses = new Uint8Array(n * n), out = new Uint8Array(n * n * 4), tmp = new Uint8Array(n * n)
  for (const g of data.ground) {
    const value = g.layer === 'water' ? 0 : LAYER[g.layer as Exclude<GroundLayer, 'water'>] + 1, v = new Float32Array(bin, g.vertexByte, g.vertices * 3), ix = new Uint32Array(bin, g.indexByte, g.indices)
    for (let t = 0; t < ix.length; t += 3) {
      const [a, b, c] = [ix[t]! * 3, ix[t + 1]! * 3, ix[t + 2]! * 3]
      if (Math.min(Math.abs(v[a]!), Math.abs(v[b]!), Math.abs(v[c]!)) < BELT && Math.min(Math.abs(v[a + 2]!), Math.abs(v[b + 2]!), Math.abs(v[c + 2]!)) < BELT) fill(kinds, value, v[a]!, v[a + 2]!, v[b]!, v[b + 2]!, v[c]!, v[c + 2]!, n, BELT)
    }
  }
  for (const b of data.buildings) {
    if (Math.max(Math.abs(b.p[0]!), Math.abs(b.p[1]!)) > BELT) continue
    // a fan is good enough for a shadow at the foot
    for (let k = 2; k + 3 < b.p.length; k += 2) fill(houses, 255, b.p[0]!, b.p[1]!, b.p[k]!, b.p[k + 1]!, b.p[k + 2]!, b.p[k + 3]!, n, BELT)
  }
  const soften = (k: number, at: (i: number) => number): void => {
    for (let z = 0; z < n; z++) for (let x = 0, r = z * n; x < n; x++) tmp[r + x] = (at(r + Math.max(0, x - 1)) + 2 * at(r + x) + at(r + Math.min(n - 1, x + 1))) >> 2
    for (let z = 0; z < n; z++) { const r = z * n, u = Math.max(0, z - 1) * n, d = Math.min(n - 1, z + 1) * n; for (let x = 0; x < n; x++) out[(r + x) * 4 + k] = few((tmp[u + x]! + 2 * tmp[r + x]! + tmp[d + x]!) >> 2) }
  }
  soften(0, (i) => bareness(kinds[i]! - 1)); soften(1, (i) => (kinds[i] === LAYER.grass + 1 ? 255 : 0)); soften(3, (i) => houses[i]!)
  const cell = (v: number): number => Math.floor(((v + BELT) / (2 * BELT)) * n)
  for (const [x, z, , scale] of data.trees) { const i = cell(x), k = cell(z); if (i >= 0 && k >= 0 && i < n && k < n) out[(k * n + i) * 4 + 2] = few(Math.min(255, 170 * scale)) }
  return { side: n, data: out, at: (x, z) => { const i = cell(x), k = cell(z); return i < 0 || k < 0 || i >= n || k >= n ? -1 : kinds[k * n + i]! - 1 } }
}

/** where the water begins, every 22 m */
function shore(data: CityData, bin: ArrayBuffer): number[] {
  const out: number[] = Array(65).fill(-1e5), g = data.ground.find((q) => q.layer === 'water')
  if (!g) return out
  const v = new Float32Array(bin, g.vertexByte, g.vertices * 3), ix = new Uint32Array(bin, g.indexByte, g.indices)
  for (let t = 0; t < ix.length; t++) {
    const a = ix[t]! * 3, b = ix[t - (t % 3) + ((t + 1) % 3)]! * 3, za = v[a + 2]!, zb = v[b + 2]!
    if (za === zb) continue
    for (let i = 0; i < 65; i++) { const z = -704 + 22 * i, k = (z - za) / (zb - za); if (k >= 0 && k <= 1) out[i] = Math.max(out[i]!, +(v[a]! + (v[b]! - v[a]!) * k).toFixed(2)) }
  }
  return out
}

// ---------------------------------------------------------------------------------------------- things on the ground

/** l along the heading, b across it */
type Put = (kind: number, x: number, z: number, heading: number, l: number, b: number, layer?: number, colour?: number) => void

function marksOf(data: CityData, bin: ArrayBuffer, layerAt: (x: number, z: number) => number, beltAt: (x: number, z: number) => number, seedAt: (x: number, z: number, layer: number) => number, all: Lines, nearest: Uint16Array, runs: Run[], measured: { courts: Court[]; promenade: Walk[] }): Ground['marks'] {
  const r = new Rand(4711), list: { x: number; z: number; heading: number; l: number; b: number; what: number; colour: number | undefined }[] = []
  // the later ones lie on the earlier ones
  const put: Put = (kind, x, z, heading, l, b, layer = layerAt(x, z), colour) => { if (layer >= 0 && layer <= LAYER.playground) list.push({ x, z, heading, l, b, what: kind + 16 * layer, colour }) }
  const draw = (layer: number): Parameters<typeof courts>[1] => ({ fill: (x, z, h, l, b, colour, how) => put(DECAL.fill, x, z, h, (Math.round(l * 125) * 4 + how) / 500, b, layer, colour), line: (x, z, h, l, below) => put(DECAL.paint, x, z, h, l, 0.1, layer, below) })
  promenade(measured.promenade, draw(LAYER.plaza)); courts(measured.courts, draw(LAYER.court))
  const at = (p: number[], s: number): [number, number, number] => {
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2]! - p[i]!, dz = p[i + 3]! - p[i + 1]!, l = Math.hypot(dx, dz)
      if (s <= l || i + 5 >= p.length) { const k = l ? Math.min(1, s / l) : 0; return [p[i]! + dx * k, p[i + 1]! + dz * k, Math.atan2(dx, dz)] }
      s -= l
    }
    return [p[0]!, p[1]!, 0]
  }
  const length = (p: number[]): number => { let l = 0; for (let i = 2; i < p.length; i += 2) l += Math.hypot(p[i]! - p[i - 2]!, p[i + 1]! - p[i - 1]!); return l }

  // half its length in mm: the last two bits say at which end it fades out; half its width: the last bit says that it is dark. It needs room for its soft edges
  for (const t of runs) put(DECAL.track, t.x, t.z, t.heading, (Math.round((t.length + 0.12) * 125) * 4 + (t.first ? 1 : 0) + (t.last ? 2 : 0)) / 500, (Math.round(t.width * 1.5 * 250) * 2 + (t.dark ? 1 : 0)) / 500, LAYER[t.layer])
  const roads = data.lanes.filter((l) => l.kind !== 'turn'), bends = data.lanes.filter((l) => l.kind === 'turn')
  const along = (every: number, chance: number, draw: (x: number, z: number, h: number, width: number) => void, lanes = roads): void => {
    for (const lane of lanes) { const l = length(lane.p); for (let s = r.range(1, every); s < l - 1; s += every * r.range(0.6, 1.4)) if (r.chance(chance)) { const [x, z, h] = at(lane.p, s); draw(x, z, h, lane.width) } }
  }
  const shift = (x: number, z: number, h: number, o: number): [number, number] => [x + Math.cos(h) * o, z - Math.sin(h) * o]
  // people cut corners: from one path to the next, straight over the grass
  const { nodes, edges } = data.walks, at0 = new Map<number, number[]>(), trail = (ax: number, az: number, bx: number, bz: number, wide: number): boolean => {
    const l = Math.hypot(bx - ax, bz - az), layer = layerAt((ax + bx) / 2, (az + bz) / 2)
    if (l < 4 || (layer !== LAYER.grass && layer !== LAYER.soil)) return false
    for (let t = 0.12; t < 0.9; t += Math.min(0.2, 1.5 / l)) if (layerAt(ax + (bx - ax) * t, az + (bz - az) * t) !== layer) return false
    put(DECAL.trail, (ax + bx) / 2, (az + bz) / 2, Math.atan2(bx - ax, bz - az), l, wide * 2.4, layer); return true
  }
  edges.forEach(([a, b, kind], i) => { if (kind !== 1) for (const n of [a, b]) { const e = at0.get(n); if (e) e.push(i); else at0.set(n, [i]) } })
  const away = (n: number, e: number): [number, number, number] => { const [a, b] = edges[e]!, o = nodes[n]!, q = nodes[a === n ? b : a]!, l = Math.hypot(q[0] - o[0], q[1] - o[1]) || 1; return [(q[0] - o[0]) / l, (q[1] - o[1]) / l, l] }
  for (const [n, e] of at0) for (let i = 0; i < e.length; i++) for (let k = i + 1; k < e.length; k++) {
    const u = away(n, e[i]!), v = away(n, e[k]!), dot = u[0] * v[0] + u[1] * v[1]
    if (dot > 0.55 || dot < -0.6 || !r.chance(0.5)) continue
    const p = Math.min(u[2] * 0.95, r.range(4, 11)), q = Math.min(v[2] * 0.95, r.range(4, 11)), o = nodes[n]!
    trail(o[0] + u[0] * p, o[1] + u[1] * p, o[0] + v[0] * q, o[1] + v[1] * q, r.range(0.4, 0.8))
  }
  for (let i = 0, done = 0; i < 4000 && done < 90; i++) {
    const a = nodes[r.int(nodes.length)]!, t = r.range(0, 6.283), l = r.range(14, 46)
    if (Math.abs(a[0]) < HALF && Math.abs(a[1]) < HALF && trail(a[0], a[1], a[0] + Math.sin(t) * l, a[1] + Math.cos(t) * l, r.range(0.35, 0.7))) done++
  }
  along(13, 0.55, (x, z, h) => { const b = r.range(0.5, 1.7), [px, pz] = shift(x, z, h, r.range(-0.9, 0.9)); put(DECAL.patch, px, pz, r.chance(0.8) ? h : h + Math.PI / 2, r.chance(0.3) ? r.range(6, 15) : r.range(1, 4.5), b) })
  along(9, 0.62, (x, z, h) => { const [px, pz] = shift(x, z, h, r.range(-1.6, 1.6)); put(DECAL.crack, px, pz, r.chance(0.62) ? h + r.range(-0.1, 0.1) : h + Math.PI / 2 + r.range(-0.25, 0.25), r.range(2.2, 7.5), 0.6) })
  // junctions are mended and cracked like the rest; and now and then a trench for a pipe crosses the whole street
  along(12, 0.10, (x, z, h) => put(DECAL.patch, x + r.range(-1, 1), z + r.range(-1, 1), h + r.range(-0.2, 0.2), r.range(1, 5), r.range(0.6, 2.2)), bends)
  along(9, 0.14, (x, z, h) => put(DECAL.crack, x + r.range(-2, 2), z + r.range(-2, 2), h + r.range(0, 3), r.range(2, 7), 0.6), bends)
  along(70, 0.30, (x, z, h) => put(DECAL.patch, x, z, h + Math.PI / 2, r.range(6, 9), r.range(0.45, 0.8)))
  along(14, 0.05, (x, z, h) => put(DECAL.skid, x, z, h, r.range(4, 9), 1.8), bends)
  along(60, 0.12, (x, z, h) => put(DECAL.skid, x, z, h + r.range(-0.03, 0.03), r.range(5, 14), 1.8))
  for (const [x, z, h] of data.parking) if (r.chance(0.78)) {
    const beyond = Math.max(Math.abs(x), Math.abs(z)) > HALF - 8, k = r.chance(0.8) ? 1.2 : -1, [px, pz] = [x + Math.sin(h) * k * r.range(0.8, 1.2), z + Math.cos(h) * k * r.range(0.8, 1.2)]
    put(DECAL.oil, px + r.range(-0.2, 0.2), pz + r.range(-0.2, 0.2), r.range(0, 3), r.range(0.7, 1.9), r.range(0.5, 1.2), beyond ? LAYER.parking : undefined)
  }
  along(34, 0.8, (x, z, h) => { const [px, pz] = shift(x, z, h, r.range(-1, 1)); put(DECAL.manhole, px, pz, h, 1.06, 1.02) })
  // the yards: covers of the drains that run along the houses, trenches from the walls outwards, repairs and cracks in the paving
  const under = (x: number, z: number): number => { const l = layerAt(x, z); return l >= 0 || Math.max(Math.abs(x), Math.abs(z)) < HALF ? l : beltAt(x, z) }, paved = (x: number, z: number): boolean => under(x, z) === LAYER.plaza
  for (const b of data.buildings) {
    if (Math.max(Math.abs(b.p[0]!), Math.abs(b.p[1]!)) > (data.reach ?? 1600) || b.kind === 'kiosk' || (!b.near && b.kind === 'villa')) continue
    const n = b.p.length, every = b.near ? 11 : 38
    let rest = r.range(2, every)
    for (let i = 0; i < n; i += 2) {
      const ax = b.p[i]!, az = b.p[i + 1]!, dx = b.p[(i + 2) % n]! - ax, dz = b.p[(i + 3) % n]! - az, l = Math.hypot(dx, dz), h = Math.atan2(dx, dz), nx = -dz / l, nz = dx / l
      for (; rest < l; rest += every * r.range(0.7, 1.3)) {
        const o = r.range(1.9, 3.4), x = ax + (dx * rest) / l + nx * o, z = az + (dz * rest) / l + nz * o, on = under(x, z)
        if (on === LAYER.plaza || on === LAYER.pavement || on === LAYER.soil || on === LAYER.grass) put(DECAL.manhole, x, z, h, 1.06, 1.02, on)
      }
      rest -= l
      // a pipe has been laid from the house to the street
      if (l > 8 && r.chance(b.near ? 0.16 : 0.05)) { const s = r.range(2, l - 2), long = r.range(5, 14), at = (d: number): [number, number] => [ax + (dx * s) / l + nx * d, az + (dz * s) / l + nz * d]; if ([0.6, 0.35, 0.7, 1].every((k) => paved(...at(0.3 + long * k)))) { const [x, z] = at(0.3 + long / 2); put(DECAL.patch, x, z, h + Math.PI / 2, long, r.range(0.5, 0.9), LAYER.plaza) } }
    }
  }
  for (let i = 0; i < 9000; i++) {
    const x = r.range(-HALF, HALF), z = r.range(-HALF, HALF), h = r.range(0, 6.283), l = r.range(1.4, 6)
    if (!paved(x, z) || !paved(x + Math.sin(h) * l * 0.55, z + Math.cos(h) * l * 0.55) || !paved(x - Math.sin(h) * l * 0.55, z - Math.cos(h) * l * 0.55)) continue
    if (i % 3) put(DECAL.crack, x, z, h, l * 1.2, 0.6, LAYER.plaza); else put(DECAL.patch, x, z, h, l, r.range(0.7, 2.2), LAYER.plaza)
  }
  for (const c of data.curbs) {
    const l = length(c.p)
    for (let s = r.range(4, 30); s < l - 1; s += r.range(26, 44)) {
      const [x, z, h] = at(c.p, s)
      for (const side of [1, -1]) { const [px, pz] = shift(x, z, h, side * 0.23); if (layerAt(x + Math.cos(h) * side * 0.9, z - Math.sin(h) * side * 0.9) === LAYER.asphalt) { put(DECAL.gully, px, pz, h, 0.6, 0.28, LAYER.asphalt); break } }
    }
  }
  // MarkKind: 0 dash, 1 line, 2 stop line, 3 zebra bar, 4 arrow, 5 parking line, 6 give-way triangles, 7 a field of red-brown paint under the bars
  for (const [kind, x, z, h, l, b] of data.marks as [number, number, number, number, number, number][]) {
    if (kind === 7) { draw(LAYER.asphalt).fill(x, z, h, l, b, above565('#a8705a'), 0); continue }
    const layer = layerAt(x, z)
    put(kind === 4 ? DECAL.arrow : kind === 6 ? DECAL.triangles : DECAL.paint, x, z, h, l, kind === 4 ? Math.max(b, 0.7) : b, layer === LAYER.parking ? layer : LAYER.asphalt)
  }
  // both ends of every crossing: a bar without a neighbour on one side
  const bars = data.marks.filter((m) => m[0] === 3), cell = (x: number, z: number): number => Math.floor(x / 4) * 10007 + Math.floor(z / 4), near = new Map<number, number[]>()
  bars.forEach((m, i) => { const k = cell(m[1], m[2]), e = near.get(k); if (e) e.push(i); else near.set(k, [i]) })
  for (const [, x, z, h, l, b] of bars) for (const side of [1, -1]) {
    const cx = Math.cos(h) * side, cz = -Math.sin(h) * side
    let more = false
    for (const [ox, oz] of [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4], [4, 4], [4, -4], [-4, 4], [-4, -4]] as const) for (const i of near.get(cell(x + ox, z + oz)) ?? []) {
      const m = bars[i]!, u = (m[1] - x) * cx + (m[2] - z) * cz, v = (m[1] - x) * cz - (m[2] - z) * cx
      if (u > 0.3 && u < 1.9 && Math.abs(v) < 1) more = true
    }
    if (more) continue
    for (let d = b / 2 + 0.2; d < 1.6; d += 0.15) if (layerAt(x + cx * (d + 0.35), z + cz * (d + 0.35)) === LAYER.pavement) { put(DECAL.studs, x + cx * (d + 0.75), z + cz * (d + 0.75), h, l, 0.6, LAYER.pavement); break }
  }
  // the trees of the pavements stand in square pits that follow the kerb
  const headings = new Map<number, number>()
  eachLine(all, (l) => { if (l.set === 0) headings.set(l.id, Math.atan2(l.bx - l.ax, l.bz - l.az)) })
  for (const [x, z, species, scale] of data.trees) {
    const layer = layerAt(x, z), name = data.species[species] ?? '', i = Math.floor(((x + HALF) / (2 * HALF)) * ROUGH), k = Math.floor(((z + HALF) / (2 * HALF)) * ROUGH)
    if ((layer === LAYER.pavement || layer === LAYER.plaza) && name !== 'hedge' && name !== 'bush') { const s = r.range(1.05, 1.35) * Math.min(1.2, Math.max(0.9, scale)); put(DECAL.pit, x, z, headings.get(nearest[k * ROUGH + i]!) ?? 0, s, s, layer) }
  }
  // around the centre the kerbs are only painted: a line of stones wherever a street or a row of parked cars meets a pavement or a lawn
  for (const g of data.ground) {
    if (g.layer !== 'asphalt' && g.layer !== 'parking') continue
    const v = new Float32Array(bin, g.vertexByte, g.vertices * 3), ix = new Uint32Array(bin, g.indexByte, g.indices), once = new Map<number, number>()
    for (let t = 0; t < ix.length; t++) { const a = ix[t]!, b = ix[t - (t % 3) + ((t + 1) % 3)]!, far = Math.max(Math.abs(v[a * 3]!), Math.abs(v[a * 3 + 2]!)); if (far < 680 || far > 1720) continue; const key = Math.min(a, b) * 4e6 + Math.max(a, b); once.set(key, once.has(key) ? -1 : t) }
    for (const t of once.values()) {
      if (t < 0) continue
      const a = ix[t]! * 3, b = ix[t - (t % 3) + ((t + 1) % 3)]! * 3, ax = v[a]!, az = v[a + 2]!, dx = v[b]! - ax, dz = v[b + 2]! - az, l = Math.hypot(dx, dz), x = ax + dx / 2, z = az + dz / 2
      if (l < 0.8 || Math.max(Math.abs(x), Math.abs(z)) < 681) continue
      const nx = -dz / l, nz = dx / l, layer = beltAt(x + nx * 2.4, z + nz * 2.4)
      if (layer !== LAYER.pavement && layer !== LAYER.plaza && layer !== LAYER.grass) continue
      // a mark is at most 130 m long
      for (let k = 0, many = Math.ceil(l / 100); k < many; k++) { const o = (k + 0.5) / many - 0.5; put(DECAL.kerb, x + dx * o + nx * 0.08, z + dz * o + nz * 0.08, Math.atan2(dx, dz), l / many, 0.17, layer) }
    }
  }
  for (const c of data.areas) if (c.kind === 'court' && !measured.courts.some((q) => inside(c.p, q.x, q.z))) courtLines(c.p, put)
  // white lines along both edges of the running track and down its middle
  const g = data.ground.find((q) => q.layer === 'court')
  if (g) {
    const v = new Float32Array(bin, g.vertexByte, g.vertices * 3), ix = new Uint32Array(bin, g.indexByte, g.indices), sides = new Map<string, [number, number, number] | null>(), at3 = (i: number): string => `${v[i * 3]!.toFixed(2)},${v[i * 3 + 2]!.toFixed(2)}`
    for (let t = 0; t < ix.length; t += 3) for (let e = 0; e < 3; e++) {
      const a = ix[t + e]!, b = ix[t + ((e + 1) % 3)]!, c = ix[t + ((e + 2) % 3)]!, x = v[a * 3]!, z = v[a * 3 + 2]!
      if (x < -95 || x > 75 || z < -670 || z > -140) continue
      const key = [at3(a), at3(b)].sort().join(' '); sides.set(key, sides.has(key) ? null : [a, b, c])
    }
    for (const side of sides.values()) {
      if (!side) continue
      const [a, b, c] = side.map((i) => [v[i * 3]!, v[i * 3 + 2]!] as const) as [readonly [number, number], readonly [number, number], readonly [number, number]]
      const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz)
      // the short ends and the cuts at the lines of the 100 m grid are not edges of the track
      if (l < 0.3 || (Math.abs(dz) < 0.02 && l > 2.5) || (Math.abs(dx) < 0.02 && Math.abs(a[0] % 100) < 0.02)) continue
      const nx = -dz / l, nz = dx / l, inner = nx * (c[0] - a[0]) + nz * (c[1] - a[1]) > 0 ? 1 : -1
      for (const o of inner * nx > 0 ? [0.14, 1.72] : [0.14]) put(DECAL.paint, (a[0] + b[0]) / 2 + nx * inner * o, (a[1] + b[1]) / 2 + nz * inner * o, Math.atan2(dx, dz), l + 0.03, 0.07, LAYER.court)
    }
  }

  // sorted into squares of 100 m, so that a page draws only its own; inside a square they keep their order: the later one lies on top
  const S = 100, blocks = new Map<string, typeof list>()
  for (const m of list) { const key = `100 ${Math.floor(m.x / S)} ${Math.floor(m.z / S)}`, e = blocks.get(key); if (e) e.push(m); else blocks.set(key, [m]) }
  const make = (centre: boolean): Marks => {
    const where: number[] = [], turn: number[] = [], size: number[] = [], what: number[] = [], seed: number[] = [], ranges: Range[] = []
    for (const [key, some] of [...blocks].sort(([a], [b]) => order(a) - order(b))) {
      const [, bx, bz] = key.split(' ').map(Number) as [number, number, number], x = (bx + 0.5) * S, z = (bz + 0.5) * S
      if (Math.max(Math.abs(x), Math.abs(z)) < CENTRE !== centre) continue
      ranges.push({ start: what.length, count: some.length, x, y: 0, z, r: S * 0.71 + 25 })
      for (const m of tidy(some)) { where.push(m.x, m.z); turn.push(Math.round((m.heading / (2 * Math.PI)) * 65536) & 65535); size.push(Math.round(m.l * 500), Math.round(m.b * 500)); what.push(m.what); seed.push(m.colour ?? seedAt(m.x, m.z, m.what >> 4)) }
    }
    return { where: Float32Array.from(where), turn: Uint16Array.from(turn), size: Uint16Array.from(size), what: Uint8Array.from(what), seed: Uint16Array.from(seed), ranges }
  }
  return { centre: make(true), ring: make(false) }
}

/** Neighbours of the same kind one after the other: then the way from one to the next is short, or the same as the last, and packs well. */
function tidy<T extends { x: number; z: number; what: number }>(list: T[]): T[] {
  const out: T[] = []
  for (let i = 0; i < list.length;) {
    let k = i; while (k < list.length && list[k]!.what === list[i]!.what) k++
    const rest = list.slice(i, k); i = k
    let last = rest.shift()!
    out.push(last)
    while (rest.length) {
      let best = 0, d = Infinity
      rest.forEach((m, j) => { const e = (m.x - last.x) ** 2 + (m.z - last.z) ** 2; if (e < d) { d = e; best = j } })
      last = rest.splice(best, 1)[0]!; out.push(last)
    }
  }
  return out
}

/** the lines of a basketball or football court, fitted into its outline */
function courtLines(p: number[], put: Put): void {
  let best = 0, angle = 0
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const l = Math.hypot(p[i]! - p[j]!, p[i + 1]! - p[j + 1]!); if (l > best) { best = l; angle = Math.atan2(p[i]! - p[j]!, p[i + 1]! - p[j + 1]!) } }
  const s = Math.sin(angle), c = Math.cos(angle)
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity
  for (let i = 0; i < p.length; i += 2) { const u = p[i]! * s + p[i + 1]! * c, v = p[i]! * c - p[i + 1]! * s; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v) }
  const long = Math.min(u1 - u0 - 2.4, 38), wide = Math.min(v1 - v0 - 2.4, long * 0.56), mu = (u0 + u1) / 2, mv = (v0 + v1) / 2
  if (long < 12 || wide < 7) return
  const W = 0.05, line = (u: number, v: number, l: number, across: boolean): void => put(DECAL.paint, (mu + u) * s + (mv + v) * c, (mu + u) * c - (mv + v) * s, across ? angle + Math.PI / 2 : angle, l, W * 2, LAYER.court)
  const arc = (u: number, v: number, r: number, from: number, to: number): void => { const n = Math.max(6, Math.round(((to - from) * r) / 0.55)); for (let i = 0; i < n; i++) { const a = from + ((to - from) * (i + 0.5)) / n, x = u + Math.cos(a) * r, t = v + Math.sin(a) * r; put(DECAL.paint, (mu + x) * s + (mv + t) * c, (mu + x) * c - (mv + t) * s, angle + a + Math.PI / 2, ((to - from) * r) / n + 0.02, W * 2, LAYER.court) } }
  line(0, -wide / 2, long, false); line(0, wide / 2, long, false); line(-long / 2, 0, wide, true); line(long / 2, 0, wide, true); line(0, 0, wide, true); arc(0, 0, 1.8, 0, Math.PI * 2)
  for (const k of [1, -1]) { const e = (k * long) / 2; line(e - k * 2.9, 2.45, 5.8, false); line(e - k * 2.9, -2.45, 5.8, false); line(e - k * 5.8, 0, 4.9, true); arc(e - k * 5.8, 0, 1.8, k > 0 ? Math.PI / 2 : -Math.PI / 2, k > 0 ? Math.PI * 1.5 : Math.PI / 2); if (wide > 13) arc(e - k * 1.6, 0, 6.75, k > 0 ? Math.PI / 2 : -Math.PI / 2, k > 0 ? Math.PI * 1.5 : Math.PI / 2) }
}
