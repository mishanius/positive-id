/** The ground: flat pieces from ground.bin, kerb stones, everything painted on it or let into it, and maps of what is near every point. */
import * as THREE from 'three'
import type { CityData, GroundLayer } from '../../contracts.ts'
import { bakeMaterial, DECAL, LAYER } from './groundShader.ts'
import { forget, MeshWriter } from './mesh.ts'
import { Pages } from './pages.ts'
import { Pieces, type Range } from './pieces.ts'
import { hash, Rand } from './rand.ts'
import { forgetTexture } from './textures.ts'

/** the maps cover the square with its margin; N: pixels along a side, set for the whole module by buildGround */
const HALF = 704
let N = 2048, CELL = (2 * HALF) / N
/** the coarser map round it reaches this far */
const BELT = 1760

export interface Ground {
  object: THREE.Group
  pages: Pages
  /** from far away the kerbs and the many small pieces are replaced by a few large ones; the pages carry all that can be seen */
  setWide(wide: boolean): void
  /** what goes to the chip, in portions of at most 9 MB: one for every picture while loading */
  portions: ((r: THREE.WebGLRenderer) => void)[]
  /** number of the layer at a point near the square (LAYER), or -1 */
  layerAt(x: number, z: number): number
  /** the number of the piece that every corner of a layer belongs to; only until the city is built */
  seeds: Map<number, Uint16Array>
}
/** lets the browser draw the loading bar when 30 ms have gone by */
export type Breathe = () => Promise<void> | undefined

/** For every 70 cm of ground the number of the nearest line of each kind. */
class Nearest {
  readonly ids = new Uint16Array(N * N * 3)
  readonly best = new Float32Array(N * N)
  private lines: number[] = [0, 0, 0, 1, 0, 0, 0, 0]
  private set = 0
  begin(set: number): void { this.set = set; this.best.fill(1e9) }
  /** along: metres from the start of the whole line, total: its length */
  line(ax: number, az: number, bx: number, bz: number, reach: number, along: number, total: number, number: number, kind: number): void {
    const id = this.lines.length / 8, dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz)
    if (len < 0.02 || id > 65535 || Math.min(Math.abs(ax), Math.abs(bx)) > HALF + reach || Math.min(Math.abs(az), Math.abs(bz)) > HALF + reach) return
    this.lines.push(ax, az, bx, bz, along, total, number, kind)
    const pieces = Math.ceil(len / 12), ids = this.ids, best = this.best, l2 = len * len, shift = this.set * N * N
    for (let k = 0; k < pieces; k++) {
      const t0 = k / pieces, t1 = (k + 1) / pieces, x0 = ax + dx * t0, x1 = ax + dx * t1, z0 = az + dz * t0, z1 = az + dz * t1
      const i0 = Math.max(0, Math.ceil((Math.min(x0, x1) - reach + HALF) / CELL - 0.5)), i1 = Math.min(N - 1, Math.floor((Math.max(x0, x1) + reach + HALF) / CELL - 0.5))
      const k0 = Math.max(0, Math.ceil((Math.min(z0, z1) - reach + HALF) / CELL - 0.5)), k1 = Math.min(N - 1, Math.floor((Math.max(z0, z1) + reach + HALF) / CELL - 0.5))
      for (let r = k0; r <= k1; r++) {
        const qz = (r + 0.5) * CELL - HALF - az
        for (let c = i0; c <= i1; c++) {
          const qx = (c + 0.5) * CELL - HALF - ax
          let t = (qx * dx + qz * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t
          const ex = qx - dx * t, ez = qz - dz * t, d = ex * ex + ez * ez, at = r * N + c
          if (d < best[at]!) { best[at] = d; ids[at + shift] = id }
        }
      }
    }
  }
  polyline(p: number[], closed: boolean, reach: number, number: number, kind: number): void {
    const n = p.length, end = closed ? n : n - 2
    let total = 0
    for (let i = 0; i < end; i += 2) total += Math.hypot(p[(i + 2) % n]! - p[i]!, p[(i + 3) % n]! - p[i + 1]!)
    let along = 0
    for (let i = 0; i < end; i += 2) {
      const x = p[(i + 2) % n]!, z = p[(i + 3) % n]!
      this.line(p[i]!, p[i + 1]!, x, z, reach, along, total, number, kind)
      along += Math.hypot(x - p[i]!, z - p[i + 1]!)
    }
  }
  /** heading of the nearest line of a set, or null when there is none in reach */
  heading(set: number, x: number, z: number): number | null {
    const i = Math.floor((x + HALF) / CELL), k = Math.floor((z + HALF) / CELL), id = i < 0 || k < 0 || i >= N || k >= N ? 0 : this.ids[k * N + i + set * N * N]!
    return id ? Math.atan2(this.lines[id * 8 + 2]! - this.lines[id * 8]!, this.lines[id * 8 + 3]! - this.lines[id * 8 + 1]!) : null
  }
  textures(): { near: THREE.DataArrayTexture; line: THREE.DataTexture } {
    const near = new THREE.DataArrayTexture(this.ids, N, N, 3)
    near.format = THREE.RedIntegerFormat; near.type = THREE.UnsignedShortType; near.internalFormat = 'R16UI'; near.magFilter = near.minFilter = THREE.NearestFilter; near.unpackAlignment = 2; near.needsUpdate = true
    const rows = Math.ceil(this.lines.length / 8 / 1024), data = new Float32Array(rows * 2048 * 4)
    data.set(this.lines)
    const line = new THREE.DataTexture(data, 2048, rows, THREE.RGBAFormat, THREE.FloatType)
    line.magFilter = line.minFilter = THREE.NearestFilter; line.needsUpdate = true
    return { near, line }
  }
}

export async function buildGround(data: CityData, bin: ArrayBuffer, common: Record<string, THREE.IUniform>, phone: boolean, breathe: Breathe): Promise<Ground> {
  N = phone ? 1024 : 2048; CELL = (2 * HALF) / N
  const layerMap = new Uint8Array(N * N), layerAt = (x: number, z: number): number => {
    const i = Math.floor((x + HALF) / CELL), k = Math.floor((z + HALF) / CELL)
    return i < 0 || k < 0 || i >= N || k >= N ? -1 : layerMap[k * N + i]! - 1
  }
  const known = new Map<number, Uint16Array>(), pieces = await readPieces(data, bin, layerMap, known, breathe)

  // ------------------------------------------------------------------ maps
  const nearest = new Nearest()
  nearest.begin(0)
  for (const [i, c] of data.curbs.entries()) { nearest.polyline(c.p, false, 7.6, i, 0); if (!(i & 63)) await breathe() }
  nearest.begin(1)
  for (const [i, l] of data.lanes.entries()) { nearest.polyline(l.p, false, 2.9, i, l.kind === 'lane' ? 0 : l.kind === 'turn' ? 1 : 2); if (!(i & 63)) await breathe() }
  nearest.begin(2)
  for (const [i, b] of data.buildings.entries()) if (b.near) { nearest.polyline(b.p, true, 5, i, 0); if (!(i & 31)) await breathe() }
  const zone = await zoneMap(data, layerMap, nearest.best, phone, breathe)
  const around = await belt(data, bin, breathe), flat = await decals(data, bin, layerAt, around.at, nearest, breathe)
  const { near, line } = nearest.textures()
  const baking = bakeMaterial({ ...common, cNear: { value: near }, cLine: { value: line }, cZone: { value: zone }, cBelt: { value: around.map }, cMap: { value: new THREE.Vector4(-HALF, -HALF, 1 / (2 * HALF), N) }, cShore: { value: shore(data, bin) } }, phone)
  await breathe()

  const object = new THREE.Group()
  // painted one after the other without depth; each by itself, so that nobody else's drawing order can turn them round
  let parts: THREE.Mesh[] = []
  const pages = new Pages((r, eye, fine) => {
    for (const mesh of parts) {
      if (!fine && mesh !== land) continue
      const shown = mesh.visible, worn = mesh.material
      mesh.visible = true; mesh.material = baking
      r.render(mesh, eye)
      mesh.visible = shown; mesh.material = worn
    }
  }, phone)
  const kerb = kerbs(data), lying = new Pieces(flat.geometry, flat.ranges, { material: baking, depth: baking }, false)
  const land = new Pieces(pieces.geometry, pieces.ranges, pages.material, false), stones = new Pieces(kerb.geometry, kerb.ranges, pages.material, true), plain = new THREE.Mesh(coarse(data, bin), pages.material.material)
  lying.visible = land.visible = stones.visible = plain.visible = false; plain.frustumCulled = false
  for (const m of [land, lying, stones, plain]) forget(m.geometry)
  for (const t of [near, line, zone, around.map]) forgetTexture(t)
  object.add(land, lying, stones, plain)
  object.matrixAutoUpdate = false
  const go = (...now: THREE.Mesh[]) => (r: THREE.WebGLRenderer): void => { parts = now; pages.warm(r); parts = [land, lying, stones] }
  return {
    object, pages, layerAt, seeds: known, setWide(wide) { plain.visible = wide; land.visible = stones.visible = !wide },
    portions: [(r) => r.initTexture(near), (r) => { r.initTexture(zone); r.initTexture(line); r.initTexture(around.map) }, go(land), go(lying, stones, plain), ...[0, 1, 2, 3].map((k) => (r: THREE.WebGLRenderer) => pages.overview(r, k))],
  }
}

// ---------------------------------------------------------------------------------------------- pieces of ground

async function readPieces(data: CityData, bin: ArrayBuffer, layerMap: Uint8Array, known: Map<number, Uint16Array>, breathe: Breathe): Promise<{ geometry: THREE.BufferGeometry; ranges: Range[] }> {
  const number = new Map<number, number>(), triangles: number[] = [], parts: { layer: number; v: Float32Array; ix: Uint32Array; seed: Uint16Array; block: Int32Array }[] = []
  for (const g of data.ground) {
    if (g.layer === 'water') continue
    const layer = LAYER[g.layer as Exclude<GroundLayer, 'water'>], v = new Float32Array(bin, g.vertexByte, g.vertices * 3), ix = new Uint32Array(bin, g.indexByte, g.indices), block = new Int32Array(ix.length / 3)
    for (let t = 0; t < ix.length; t += 3) {
      const a = ix[t]! * 3, b = ix[t + 1]! * 3, c = ix[t + 2]! * 3, x = (v[a]! + v[b]! + v[c]!) / 3, z = (v[a + 2]! + v[b + 2]! + v[c + 2]!) / 3, far = Math.max(Math.abs(x), Math.abs(z))
      const s = far < HALF ? 100 : far < 3000 ? 600 : 6000, key = (Math.floor(x / s) + 100) * 1000 + Math.floor(z / s) + 100 + (s === 100 ? 0 : s === 600 ? 1e6 : 2e6)
      if (far < HALF + 60) fill(layerMap, layer + 1, v[a]!, v[a + 2]!, v[b]!, v[b + 2]!, v[c]!, v[c + 2]!)
      let n = number.get(key); if (n === undefined) { number.set(key, (n = triangles.length)); triangles.push(0) }
      block[t / 3] = n; triangles[n]!++
    }
    await breathe()
    const seed = seeds(v, ix, layer)
    known.set(layer, seed); parts.push({ layer, v, ix, seed, block })
    await breathe()
  }
  // all triangles sorted by block in one go: where each block begins, then every layer writes its own
  const start = new Int32Array(triangles.length + 1)
  triangles.forEach((n, i) => { start[i + 1] = start[i]! + n })
  const next = start.slice(), from = new Uint8Array(start[triangles.length]!), which = new Int32Array(from.length)
  parts.forEach((p, k) => { for (let t = 0; t < p.block.length; t++) { const n = next[p.block[t]!]!++; from[n] = k; which[n] = t * 3 } })
  const seen = parts.map((p) => new Int32Array(p.v.length / 3)), ranges: Range[] = [], total = from.length * 3
  // position and layer only, 16 bytes a corner; a corner on the border of two blocks is there twice
  let room = parts.reduce((n, p) => n + p.v.length / 3, 0) + 60000, position = new Float32Array(room * 3), mat = new Uint8Array(room * 4)
  const index = new Uint32Array(total + 6), e = 15000
  // first of all what one sees through the thin gaps between two heights: the pages are painted in this order, without depth
  position.set([-e, -0.8, e, e, -0.8, e, e, -0.8, -e, -e, -0.8, -e]); for (let i = 0; i < 4; i++) mat[i * 4] = LAYER.under
  index.set([0, 1, 2, 0, 2, 3]); ranges.push({ start: 0, count: 6, x: 0, y: 0, z: 0, r: 2.2 * e })
  let n = 4, at = 6
  for (let b = 0; b < triangles.length; b++) {
    const first = n, begin = at
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
    if (room - n < triangles[b]! * 3) { room = Math.max(room * 1.4, n + triangles[b]! * 3) | 0; const p = new Float32Array(room * 3), m = new Uint8Array(room * 4); p.set(position); m.set(mat); position = p; mat = m }
    for (let t = start[b]!; t < start[b + 1]!; t++) {
      const k = from[t]!, p = parts[k]!, mark = seen[k]!
      for (let c = 0; c < 3; c++) {
        const i = p.ix[which[t]! + c]!
        if (mark[i]! <= first) {
          const x = p.v[i * 3]!, z = p.v[i * 3 + 2]!
          position[n * 3] = x; position[n * 3 + 1] = p.v[i * 3 + 1]!; position[n * 3 + 2] = z
          mat[n * 4] = p.layer; mat[n * 4 + 2] = p.seed[i]! & 255; mat[n * 4 + 3] = p.seed[i]! >> 8
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z
          mark[i] = ++n
        }
        index[at++] = mark[i]! - 1
      }
    }
    ranges.push({ start: begin, count: at - begin, x: (x0 + x1) / 2, y: 0, z: (z0 + z1) / 2, r: Math.hypot(x1 - x0, z1 - z0) / 2 + 1 })
    if (!(b & 7)) await breathe()
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(position.slice(0, n * 3), 3)); geometry.setAttribute('aMat', new THREE.BufferAttribute(mat.slice(0, n * 4), 4)); geometry.setIndex(new THREE.BufferAttribute(index, 1))
  return { geometry, ranges }
}

/** The land for the widest pictures: big squares, and near the water the real pieces, because of their outline. */
function coarse(data: CityData, bin: ArrayBuffer): THREE.BufferGeometry {
  const C = 50, M = 120, E = (C * M) / 2, wet = new Uint8Array(M * M), position: number[] = [], index: number[] = []
  const cells = (x0: number, x1: number, z0: number, z1: number, use: (i: number, x: number, z: number) => void): void => {
    for (let z = Math.max(0, Math.floor((z0 + E) / C)); z <= Math.min(M - 1, Math.floor((z1 + E) / C)); z++) for (let x = Math.max(0, Math.floor((x0 + E) / C)); x <= Math.min(M - 1, Math.floor((x1 + E) / C)); x++) use(z * M + x, x * C - E, z * C - E)
  }
  for (const g of data.ground) {
    if (g.layer !== 'water') continue
    const v = new Float32Array(bin, g.vertexByte, g.vertices * 3), ix = new Uint32Array(bin, g.indexByte, g.indices)
    for (let t = 0; t < ix.length; t += 3) {
      const p = [0, 1, 2].map((k) => [v[ix[t + k]! * 3]!, v[ix[t + k]! * 3 + 2]!] as const)
      cells(Math.min(...p.map((q) => q[0])), Math.max(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[1])), (i, x, z) => {
        // apart when all corners of the square lie outside one side of the triangle
        for (let k = 0; k < 3; k++) {
          const a = p[k]!, b = p[(k + 1) % 3]!, c = p[(k + 2) % 3]!, side = (q: number, r: number) => (b[0] - a[0]) * (r - a[1]) - (b[1] - a[1]) * (q - a[0]), s = Math.sign(side(c[0], c[1]))
          if (side(x, z) * s < 0 && side(x + C, z) * s < 0 && side(x, z + C) * s < 0 && side(x + C, z + C) * s < 0) return
        }
        wet[i] = 1
      })
    }
  }
  const quad = (x0: number, z0: number, x1: number, z1: number, y: number): void => { const i = position.length / 3; position.push(x0, y, z1, x1, y, z1, x1, y, z0, x0, y, z0); index.push(i, i + 1, i + 2, i, i + 2, i + 3) }
  const done = wet.slice()
  for (let z = 0; z < M; z++) for (let x = 0; x < M; x++) {
    if (done[z * M + x]) continue
    let w = 1, h = 1
    while (x + w < M && !done[z * M + x + w]) w++
    const row = (r: number): boolean => { for (let k = 0; k < w; k++) if (done[r * M + x + k]) return false; return true }
    while (z + h < M && row(z + h)) h++
    for (let r = z; r < z + h; r++) for (let k = x; k < x + w; k++) done[r * M + k] = 1
    quad(x * C - E, z * C - E, (x + w) * C - E, (z + h) * C - E, 0.05)
  }
  for (const g of data.ground) {
    if (g.layer === 'water') continue
    const v = new Float32Array(bin, g.vertexByte, g.vertices * 3), ix = new Uint32Array(bin, g.indexByte, g.indices), at = new Map<number, number>()
    for (let t = 0; t < ix.length; t += 3) {
      const a = ix[t]! * 3, b = ix[t + 1]! * 3, c = ix[t + 2]! * 3
      const x0 = Math.min(v[a]!, v[b]!, v[c]!), x1 = Math.max(v[a]!, v[b]!, v[c]!), z0 = Math.min(v[a + 2]!, v[b + 2]!, v[c + 2]!), z1 = Math.max(v[a + 2]!, v[b + 2]!, v[c + 2]!)
      let keep = x0 < -E || x1 > E || z0 < -E || z1 > E
      if (!keep) cells(x0, x1, z0, z1, (i) => { if (wet[i]) keep = true })
      if (!keep) continue
      for (const i of [ix[t]!, ix[t + 1]!, ix[t + 2]!]) { let n = at.get(i); if (n === undefined) { at.set(i, (n = position.length / 3)); position.push(v[i * 3]!, v[i * 3 + 1]!, v[i * 3 + 2]!) } index.push(n) }
    }
  }
  quad(-15000, -15000, 15000, 15000, -0.8)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(position), 3)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(index), 1))
  return g
}

/** Pieces that hang together (one pavement round a block, one lawn) get one random number: it chooses their stones and colours. */
function seeds(v: Float32Array, ix: Uint32Array, layer: number): Uint16Array {
  const n = v.length / 3, up = new Int32Array(n).map((_, i) => i), out = new Uint16Array(n)
  const root = (a: number): number => { while (up[a] !== a) { up[a] = up[up[a]!]!; a = up[a]! } return a }
  for (let t = 0; t < ix.length; t += 3) { const a = root(ix[t]!); up[root(ix[t + 1]!)] = a; up[root(ix[t + 2]!)] = root(a) }
  // the position of a corner, not its number: the same after every new build of the map
  for (let i = 0; i < n; i++) { const r = root(i); out[i] = hash(Math.round(v[r * 3]! * 10) + layer * 7e5, Math.round(v[r * 3 + 2]! * 10)) & 0xffff }
  return out
}

/** marks all map points inside a triangle; the map is a square of n points a side that reaches `half` metres from the middle */
function fill(map: Uint8Array, value: number, ax: number, az: number, bx: number, bz: number, cx: number, cz: number, n = N, half = HALF): void {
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

/** red: sand and soil near by, green: grass near by, blue: under a tree, alpha: near a house */
async function zoneMap(data: CityData, layerMap: Uint8Array, wall: Float32Array, phone: boolean, breathe: Breathe): Promise<THREE.DataTexture> {
  const out = new Uint8Array(N * N * 4), tmp = new Uint8Array(N * N)
  const soften = (k: number, is: (l: number) => boolean): void => {
    const yes = Uint8Array.from({ length: 256 }, (_, l) => (is(l - 1) ? 255 : 0))
    for (let z = 0; z < N; z++) for (let x = 0, r = z * N; x < N; x++) {
      const a = yes[layerMap[r + Math.max(0, x - 1)]!]!, b = yes[layerMap[r + x]!]!, c = yes[layerMap[r + Math.min(N - 1, x + 1)]!]!
      tmp[r + x] = (a + 2 * b + c) >> 2
    }
    for (let z = 0; z < N; z++) {
      const r = z * N, u = Math.max(0, z - 1) * N, d = Math.min(N - 1, z + 1) * N
      for (let x = 0; x < N; x++) out[(r + x) * 4 + k] = (tmp[u + x]! + 2 * tmp[r + x]! + tmp[d + x]!) >> 2
    }
  }
  soften(0, (l) => l === LAYER.sand || l === LAYER.soil); await breathe(); soften(1, (l) => l === LAYER.grass); await breathe()
  for (const [x, z, species, scale] of data.trees) {
    const name = data.species[species] ?? '', R = (name.includes('palm') ? 1.3 : name === 'hedge' || name === 'bush' ? 1 : name === 'cypress' ? 1.2 : 2.9) * scale + 0.5
    const i0 = Math.max(0, Math.floor((x - R + HALF) / CELL)), i1 = Math.min(N - 1, Math.ceil((x + R + HALF) / CELL)), k0 = Math.max(0, Math.floor((z - R + HALF) / CELL)), k1 = Math.min(N - 1, Math.ceil((z + R + HALF) / CELL))
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
      const d = Math.hypot((i + 0.5) * CELL - HALF - x, (k + 0.5) * CELL - HALF - z) / R, at = (k * N + i) * 4 + 2
      if (d < 1) out[at] = Math.max(out[at]!, 255 * (1 - d * d))
    }
  }
  await breathe()
  for (let i = 0; i < N * N; i++) { const d = wall[i]!; if (d < 25) out[i * 4 + 3] = 255 * Math.exp(-Math.sqrt(d) * 0.9) }
  let side = N, data8 = out
  if (phone) {
    // soft things need no fine grid
    side = N / 2; data8 = new Uint8Array(side * side * 4)
    for (let z = 0; z < side; z++) for (let x = 0; x < side; x++) for (let k = 0; k < 4; k++) { const i = (z * 2 * N + x * 2) * 4 + k; data8[(z * side + x) * 4 + k] = (out[i]! + out[i + 4]! + out[i + N * 4]! + out[i + N * 4 + 4]!) >> 2 }
  }
  const t = new THREE.DataTexture(data8, side, side)
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true
  return t
}

/** the same for the city around the centre, coarser: enough for the shade at the foot of houses and for soft borders */
async function belt(data: CityData, bin: ArrayBuffer, breathe: Breathe): Promise<{ map: THREE.DataTexture; at: (x: number, z: number) => number }> {
  const n = 768, kinds = new Uint8Array(n * n), houses = new Uint8Array(n * n), out = new Uint8Array(n * n * 4), tmp = new Uint8Array(n * n)
  for (const g of data.ground) {
    const value = g.layer === 'water' ? 0 : LAYER[g.layer as Exclude<GroundLayer, 'water'>] + 1, v = new Float32Array(bin, g.vertexByte, g.vertices * 3), ix = new Uint32Array(bin, g.indexByte, g.indices)
    for (let t = 0; t < ix.length; t += 3) {
      const a = ix[t]! * 3, b = ix[t + 1]! * 3, c = ix[t + 2]! * 3
      if (Math.min(Math.abs(v[a]!), Math.abs(v[b]!), Math.abs(v[c]!)) < BELT && Math.min(Math.abs(v[a + 2]!), Math.abs(v[b + 2]!), Math.abs(v[c + 2]!)) < BELT) fill(kinds, value, v[a]!, v[a + 2]!, v[b]!, v[b + 2]!, v[c]!, v[c + 2]!, n, BELT)
    }
    await breathe()
  }
  for (const [i, b] of data.buildings.entries()) {
    if (Math.max(Math.abs(b.p[0]!), Math.abs(b.p[1]!)) > BELT) continue
    // a fan is good enough for a shadow at the foot
    for (let k = 2; k + 3 < b.p.length; k += 2) fill(houses, 255, b.p[0]!, b.p[1]!, b.p[k]!, b.p[k + 1]!, b.p[k + 2]!, b.p[k + 3]!, n, BELT)
    if (!(i & 255)) await breathe()
  }
  const soften = (k: number, at: (i: number) => number): void => {
    for (let z = 0; z < n; z++) for (let x = 0, r = z * n; x < n; x++) tmp[r + x] = (at(r + Math.max(0, x - 1)) + 2 * at(r + x) + at(r + Math.min(n - 1, x + 1))) >> 2
    for (let z = 0; z < n; z++) { const r = z * n, u = Math.max(0, z - 1) * n, d = Math.min(n - 1, z + 1) * n; for (let x = 0; x < n; x++) out[(r + x) * 4 + k] = (tmp[u + x]! + 2 * tmp[r + x]! + tmp[d + x]!) >> 2 }
  }
  soften(0, (i) => (kinds[i] === LAYER.soil + 1 || kinds[i] === LAYER.sand + 1 ? 255 : 0)); await breathe(); soften(1, (i) => (kinds[i] === LAYER.grass + 1 ? 255 : 0)); await breathe(); soften(3, (i) => houses[i]!); await breathe()
  for (const [x, z, , scale] of data.trees) { const i = Math.floor(((x + BELT) / (2 * BELT)) * n), k = Math.floor(((z + BELT) / (2 * BELT)) * n); if (i >= 0 && k >= 0 && i < n && k < n) out[(k * n + i) * 4 + 2] = Math.min(255, 170 * scale) }
  const t = new THREE.DataTexture(out, n, n); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true
  return { map: t, at: (x, z) => { const i = Math.floor(((x + BELT) / (2 * BELT)) * n), k = Math.floor(((z + BELT) / (2 * BELT)) * n); return i < 0 || k < 0 || i >= n || k >= n ? -1 : kinds[k * n + i]! - 1 } }
}

/** where the water begins, every 22 m */
function shore(data: CityData, bin: ArrayBuffer): Float32Array {
  const out = new Float32Array(65).fill(-1e5), g = data.ground.find((q) => q.layer === 'water')
  if (!g) return out
  const v = new Float32Array(bin, g.vertexByte, g.vertices * 3), ix = new Uint32Array(bin, g.indexByte, g.indices)
  for (let t = 0; t < ix.length; t++) {
    const a = ix[t]! * 3, b = ix[t - (t % 3) + ((t + 1) % 3)]! * 3, za = v[a + 2]!, zb = v[b + 2]!
    if (za === zb) continue
    for (let i = 0; i < 65; i++) { const z = -704 + 22 * i, k = (z - za) / (zb - za); if (k >= 0 && k <= 1) out[i] = Math.max(out[i]!, v[a]! + (v[b]! - v[a]!) * k) }
  }
  return out
}

// ---------------------------------------------------------------------------------------------- kerbs

function kerbs(data: CityData): { geometry: THREE.BufferGeometry; ranges: Range[] } {
  const blocks = new Map<number, number[]>(), w = new MeshWriter(), ranges: Range[] = [], half = 0.075, top = 0.152, low = -0.12
  data.curbs.forEach((c, i) => {
    const m = c.p.length >> 2 << 1, key = Math.floor((c.p[m]! + 2000) / 100) * 64 + Math.floor((c.p[m + 1]! + 2000) / 100), list = blocks.get(key)
    if (list) list.push(i); else blocks.set(key, [i])
  })
  for (const list of blocks.values()) {
    for (const id of list) {
      const { p, c } = data.curbs[id]!, n = p.length
      if (n < 4) continue
      const closed = Math.hypot(p[0]! - p[n - 2]!, p[1]! - p[n - 1]!) < 0.01
      w.paint(LAYER.kerb, [1, 1, 1], c === 'redwhite' ? 1 : c === 'bluewhite' ? 2 : 0, hash(id, 41) & 0xffff)
      let along = 0, before: number[] | null = null
      for (let i = 0; i < n; i += 2) {
        const x = p[i]!, z = p[i + 1]!, a = i > 0 ? i - 2 : closed ? n - 4 : -1, b = i + 2 < n ? i + 2 : closed ? 2 : -1
        let ux = 0, uz = 0, k = 0
        for (const [q, s] of [[a, 1], [b, -1]] as const) {
          if (q < 0) continue
          const dx = (x - p[q]!) * s, dz = (z - p[q + 1]!) * s, l = Math.hypot(dx, dz) || 1
          ux += dx / l; uz += dz / l; k++
        }
        const l = Math.hypot(ux, uz) || 1; ux /= l; uz /= l
        const wide = half / Math.max(0.5, l / k), nx = -uz, nz = ux
        if (i > 0) along += Math.hypot(x - p[i - 2]!, z - p[i - 1]!)
        // left foot, left edge (its side, its top), right edge (its top, its side), right foot
        const row: number[] = []
        const put = (s: number, y: number, ox: number, oy: number, v: number): void => { row.push(w.add(x + nx * wide * s, y, z + nz * wide * s, nx * ox, oy, nz * ox, along, v)) }
        put(1.12, low, 1, 0.1, half + top - low); put(1, top - 0.02, 0.95, 0.3, half + 0.02); put(0.75, top, 0.3, 0.95, half * 0.75)
        put(-0.75, top, -0.3, 0.95, -half * 0.75); put(-1, top - 0.02, -0.95, 0.3, -half - 0.02); put(-1.12, low, -1, 0.1, -half - top + low)
        if (before) for (let q = 0; q < 5; q++) { w.tri(before[q]!, before[q + 1]!, row[q + 1]!); w.tri(before[q]!, row[q + 1]!, row[q]!) }
        before = row
      }
    }
    ranges.push(w.piece())
  }
  return { geometry: w.geometry('color', 'aExt'), ranges }
}

// ---------------------------------------------------------------------------------------------- things on the ground

async function decals(data: CityData, bin: ArrayBuffer, layerAt: (x: number, z: number) => number, beltAt: (x: number, z: number) => number, nearest: Nearest, breathe: Breathe): Promise<{ geometry: THREE.BufferGeometry; ranges: Range[] }> {
  const w = new MeshWriter(), r = new Rand(4711)
  let n = 0
  /** l along the heading, b across it; the later ones lie on the earlier ones */
  const put = (kind: number, x: number, z: number, heading: number, l: number, b: number, y: number, layer = layerAt(x, z)): void => {
    if (layer < 0 || layer > LAYER.playground) return
    const sx = Math.sin(heading), sz = Math.cos(heading), hl = l / 2, hb = b / 2, a = Math.round(hl * 1000), c = Math.round(hb * 1000), level = layer === LAYER.asphalt || layer === LAYER.parking ? 0 : 0.14
    w.paint(layer, [(a >> 8) / 255, (a & 255) / 255, (c >> 8) / 255], kind, hash(n++, 83) & 0xffff)
    const v = (u: number, t: number): number => w.add(x + sx * u + sz * t, level + y, z + sz * u - sx * t, 0, 1, 0, u, t, (c & 255) / 255)
    const i = v(-hl, -hb); v(hl, -hb); v(hl, hb); v(-hl, hb)
    w.quad(i)
  }
  const at = (p: number[], s: number): [number, number, number] => {
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2]! - p[i]!, dz = p[i + 3]! - p[i + 1]!, l = Math.hypot(dx, dz)
      if (s <= l || i + 5 >= p.length) { const k = l ? Math.min(1, s / l) : 0; return [p[i]! + dx * k, p[i + 1]! + dz * k, Math.atan2(dx, dz)] }
      s -= l
    }
    return [p[0]!, p[1]!, 0]
  }
  const length = (p: number[]): number => { let l = 0; for (let i = 2; i < p.length; i += 2) l += Math.hypot(p[i]! - p[i - 2]!, p[i + 1]! - p[i - 1]!); return l }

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
    put(DECAL.trail, (ax + bx) / 2, (az + bz) / 2, Math.atan2(bx - ax, bz - az), l, wide * 2.4, 0.002, layer); return true
  }
  edges.forEach(([a, b, kind], i) => { if (kind !== 1) for (const n of [a, b]) { const list = at0.get(n); if (list) list.push(i); else at0.set(n, [i]) } })
  const away = (n: number, e: number): [number, number, number] => { const [a, b] = edges[e]!, o = nodes[n]!, q = nodes[a === n ? b : a]!, l = Math.hypot(q[0] - o[0], q[1] - o[1]) || 1; return [(q[0] - o[0]) / l, (q[1] - o[1]) / l, l] }
  for (const [n, list] of at0) for (let i = 0; i < list.length; i++) for (let k = i + 1; k < list.length; k++) {
    const u = away(n, list[i]!), v = away(n, list[k]!), dot = u[0] * v[0] + u[1] * v[1]
    if (dot > 0.55 || dot < -0.6 || !r.chance(0.5)) continue
    const p = Math.min(u[2] * 0.95, r.range(4, 11)), q = Math.min(v[2] * 0.95, r.range(4, 11)), o = nodes[n]!
    trail(o[0] + u[0] * p, o[1] + u[1] * p, o[0] + v[0] * q, o[1] + v[1] * q, r.range(0.4, 0.8))
  }
  for (let i = 0, done = 0; i < 4000 && done < 90; i++) {
    const a = nodes[r.int(nodes.length)]!, t = r.range(0, 6.283), l = r.range(14, 46)
    if (Math.abs(a[0]) < HALF && Math.abs(a[1]) < HALF && trail(a[0], a[1], a[0] + Math.sin(t) * l, a[1] + Math.cos(t) * l, r.range(0.35, 0.7))) done++
  }
  await breathe()
  along(16, 0.42, (x, z, h) => { const b = r.range(0.5, 1.7), [px, pz] = shift(x, z, h, r.range(-0.9, 0.9)); put(DECAL.patch, px, pz, r.chance(0.8) ? h : h + Math.PI / 2, r.chance(0.3) ? r.range(6, 15) : r.range(1, 4.5), b, 0.003) })
  along(11, 0.48, (x, z, h) => { const [px, pz] = shift(x, z, h, r.range(-1.6, 1.6)); put(DECAL.crack, px, pz, r.chance(0.62) ? h + r.range(-0.1, 0.1) : h + Math.PI / 2 + r.range(-0.25, 0.25), r.range(2.2, 7.5), 0.6, 0.0045) })
  await breathe()
  // junctions are mended and cracked like the rest; and now and then a trench for a pipe crosses the whole street
  along(12, 0.10, (x, z, h) => put(DECAL.patch, x + r.range(-1, 1), z + r.range(-1, 1), h + r.range(-0.2, 0.2), r.range(1, 5), r.range(0.6, 2.2), 0.003), bends)
  along(9, 0.14, (x, z, h) => put(DECAL.crack, x + r.range(-2, 2), z + r.range(-2, 2), h + r.range(0, 3), r.range(2, 7), 0.6, 0.0045), bends)
  along(70, 0.30, (x, z, h) => put(DECAL.patch, x, z, h + Math.PI / 2, r.range(6, 9), r.range(0.45, 0.8), 0.0035))
  along(14, 0.05, (x, z, h) => put(DECAL.skid, x, z, h, r.range(4, 9), 1.8, 0.005), bends)
  along(60, 0.12, (x, z, h) => put(DECAL.skid, x, z, h + r.range(-0.03, 0.03), r.range(5, 14), 1.8, 0.005))
  for (const [x, z, h] of data.parking) if (r.chance(0.5)) {
    const beyond = Math.max(Math.abs(x), Math.abs(z)) > HALF - 8; const k = r.chance(0.8) ? 1.2 : -1, [px, pz] = [x + Math.sin(h) * k * r.range(0.8, 1.2), z + Math.cos(h) * k * r.range(0.8, 1.2)]; put(DECAL.oil, px + r.range(-0.2, 0.2), pz + r.range(-0.2, 0.2), r.range(0, 3), r.range(0.5, 1.5), r.range(0.4, 1), 0.006, beyond ? LAYER.parking : undefined) }
  along(34, 0.8, (x, z, h) => { const [px, pz] = shift(x, z, h, r.range(-1, 1)); put(DECAL.manhole, px, pz, h, 1.06, 1.02, 0.007) })
  for (const c of data.curbs) {
    const l = length(c.p)
    for (let s = r.range(4, 30); s < l - 1; s += r.range(26, 44)) {
      const [x, z, h] = at(c.p, s)
      for (const side of [1, -1]) { const [px, pz] = shift(x, z, h, side * 0.23); if (layerAt(x + Math.cos(h) * side * 0.9, z - Math.sin(h) * side * 0.9) === LAYER.asphalt) { put(DECAL.gully, px, pz, h, 0.6, 0.28, 0.007, LAYER.asphalt); break } }
    }
  }
  // MarkKind: 0 dash, 1 line, 2 stop line, 3 zebra bar, 4 arrow, 5 parking line, 6 give-way triangles
  for (const [kind, x, z, h, l, b] of data.marks) {
    const layer = layerAt(x, z)
    put(kind === 4 ? DECAL.arrow : kind === 6 ? DECAL.triangles : DECAL.paint, x, z, h, l, kind === 4 ? Math.max(b, 0.7) : b, 0.009, layer === LAYER.parking ? layer : LAYER.asphalt)
  }
  // both ends of every crossing: a bar without a neighbour on one side
  const bars = data.marks.filter((m) => m[0] === 3), cell = (x: number, z: number): number => Math.floor(x / 4) * 10007 + Math.floor(z / 4), near = new Map<number, number[]>()
  bars.forEach((m, i) => { const k = cell(m[1], m[2]), list = near.get(k); if (list) list.push(i); else near.set(k, [i]) })
  for (const [, x, z, h, l, b] of bars) for (const side of [1, -1]) {
    const cx = Math.cos(h) * side, cz = -Math.sin(h) * side
    let more = false
    for (const [ox, oz] of [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4], [4, 4], [4, -4], [-4, 4], [-4, -4]] as const) for (const i of near.get(cell(x + ox, z + oz)) ?? []) {
      const m = bars[i]!, u = (m[1] - x) * cx + (m[2] - z) * cz, v = (m[1] - x) * cz - (m[2] - z) * cx
      if (u > 0.3 && u < 1.9 && Math.abs(v) < 1) more = true
    }
    if (more) continue
    for (let d = b / 2 + 0.2; d < 1.6; d += 0.15) if (layerAt(x + cx * (d + 0.35), z + cz * (d + 0.35)) === LAYER.pavement) { put(DECAL.studs, x + cx * (d + 0.75), z + cz * (d + 0.75), h, l, 0.6, 0.01, LAYER.pavement); break }
  }
  await breathe()
  for (const [x, z, species, scale] of data.trees) {
    const layer = layerAt(x, z), name = data.species[species] ?? ''
    if ((layer === LAYER.pavement || layer === LAYER.plaza) && name !== 'hedge' && name !== 'bush') { const s = r.range(1.05, 1.35) * Math.min(1.2, Math.max(0.9, scale)); put(DECAL.pit, x, z, nearest.heading(0, x, z) ?? 0, s, s, 0.012, layer) }
  }
  // around the centre the kerbs are only painted: a line of stones wherever a street or a row of parked cars meets a pavement or a lawn
  for (const g of data.ground) {
    if (g.layer !== 'asphalt' && g.layer !== 'parking') continue
    const v = new Float32Array(bin, g.vertexByte, g.vertices * 3), ix = new Uint32Array(bin, g.indexByte, g.indices), once = new Map<number, number>()
    for (let t = 0; t < ix.length; t++) { const a = ix[t]!, b = ix[t - (t % 3) + ((t + 1) % 3)]!, far = Math.max(Math.abs(v[a * 3]!), Math.abs(v[a * 3 + 2]!)); if (far < 680 || far > 1720) continue; const key = Math.min(a, b) * 4e6 + Math.max(a, b); once.set(key, once.has(key) ? -1 : t) }
    await breathe()
    for (const t of once.values()) {
      if (t < 0) continue
      const a = ix[t]! * 3, b = ix[t - (t % 3) + ((t + 1) % 3)]! * 3, ax = v[a]!, az = v[a + 2]!, dx = v[b]! - ax, dz = v[b + 2]! - az, l = Math.hypot(dx, dz), x = ax + dx / 2, z = az + dz / 2
      if (l < 0.8 || Math.max(Math.abs(x), Math.abs(z)) < 681) continue
      const nx = -dz / l, nz = dx / l, layer = beltAt(x + nx * 2.4, z + nz * 2.4)
      if (layer !== LAYER.pavement && layer !== LAYER.plaza && layer !== LAYER.grass) continue
      put(DECAL.kerb, x + nx * 0.08, z + nz * 0.08, Math.atan2(dx, dz), l, 0.17, 0.004, layer)
    }
    await breathe()
  }
  for (const c of data.areas) if (c.kind === 'court') lines(c.p, put)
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
      for (const o of inner * nx > 0 ? [0.14, 1.72] : [0.14]) put(DECAL.paint, (a[0] + b[0]) / 2 + nx * inner * o, (a[1] + b[1]) / 2 + nz * inner * o, Math.atan2(dx, dz), l + 0.03, 0.07, 0.01, LAYER.court)
    }
  }
  await breathe()
  return inBlocks(w.geometry('normal', 'aExt'))
}

/** Rectangles sorted into squares of 100 m, so that a page draws only its own; inside a square they keep their order: the later one lies on top. */
function inBlocks(geometry: THREE.BufferGeometry): { geometry: THREE.BufferGeometry; ranges: Range[] } {
  const S = 100, p = geometry.getAttribute('position').array, count = p.length / 12, blocks = new Map<number, number[]>()
  for (let i = 0; i < count; i++) { const key = Math.floor((p[i * 12]! + p[i * 12 + 6]!) / 2 / S) * 4096 + Math.floor((p[i * 12 + 2]! + p[i * 12 + 8]!) / 2 / S), list = blocks.get(key); if (list) list.push(i); else blocks.set(key, [i]) }
  const index = new Uint32Array(count * 6), ranges: Range[] = []
  let at = 0
  for (const [key, list] of blocks) {
    const z = ((key % 4096) + 4096 + 2048) % 4096 - 2048, x = (key - z) / 4096
    ranges.push({ start: at, count: list.length * 6, x: (x + 0.5) * S, y: 0, z: (z + 0.5) * S, r: S * 0.71 + 25 })
    for (const q of list) { const a = q * 4; index[at++] = a; index[at++] = a + 1; index[at++] = a + 2; index[at++] = a; index[at++] = a + 2; index[at++] = a + 3 }
  }
  geometry.setIndex(new THREE.BufferAttribute(index, 1))
  return { geometry, ranges }
}

/** the lines of a basketball or football court, fitted into its outline */
function lines(p: number[], put: (kind: number, x: number, z: number, heading: number, l: number, b: number, y: number, layer?: number) => void): void {
  let best = 0, angle = 0
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const l = Math.hypot(p[i]! - p[j]!, p[i + 1]! - p[j + 1]!); if (l > best) { best = l; angle = Math.atan2(p[i]! - p[j]!, p[i + 1]! - p[j + 1]!) } }
  const s = Math.sin(angle), c = Math.cos(angle)
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity
  for (let i = 0; i < p.length; i += 2) { const u = p[i]! * s + p[i + 1]! * c, v = p[i]! * c - p[i + 1]! * s; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v) }
  const long = Math.min(u1 - u0 - 2.4, 38), wide = Math.min(v1 - v0 - 2.4, long * 0.56), mu = (u0 + u1) / 2, mv = (v0 + v1) / 2
  if (long < 12 || wide < 7) return
  const W = 0.05, y = 0.01, line = (u: number, v: number, l: number, across: boolean): void => put(DECAL.paint, (mu + u) * s + (mv + v) * c, (mu + u) * c - (mv + v) * s, across ? angle + Math.PI / 2 : angle, l, W * 2, y, LAYER.court)
  const arc = (u: number, v: number, r: number, from: number, to: number): void => { const n = Math.max(6, Math.round(((to - from) * r) / 0.55)); for (let i = 0; i < n; i++) { const a = from + ((to - from) * (i + 0.5)) / n, x = u + Math.cos(a) * r, t = v + Math.sin(a) * r; put(DECAL.paint, (mu + x) * s + (mv + t) * c, (mu + x) * c - (mv + t) * s, angle + a + Math.PI / 2, ((to - from) * r) / n + 0.02, W * 2, y, LAYER.court) } }
  line(0, -wide / 2, long, false); line(0, wide / 2, long, false); line(-long / 2, 0, wide, true); line(long / 2, 0, wide, true); line(0, 0, wide, true); arc(0, 0, 1.8, 0, Math.PI * 2)
  for (const k of [1, -1]) { const e = (k * long) / 2; line(e - k * 2.9, 2.45, 5.8, false); line(e - k * 2.9, -2.45, 5.8, false); line(e - k * 5.8, 0, 4.9, true); arc(e - k * 5.8, 0, 1.8, k > 0 ? Math.PI / 2 : -Math.PI / 2, k > 0 ? Math.PI * 1.5 : Math.PI / 2); if (wide > 13) arc(e - k * 1.6, 0, 6.75, k > 0 ? Math.PI / 2 : -Math.PI / 2, k > 0 ? Math.PI * 1.5 : Math.PI / 2) }
}

