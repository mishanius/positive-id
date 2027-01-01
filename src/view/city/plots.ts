/** Low walls and hedges where the gardens of the blocks meet the pavement. They leave a gap wherever somebody walks through. */
import type { CityData } from '../../contracts.ts'
import { LAYER } from './layers.ts'
import { Frame, MAT, type MeshWriter, type RGB } from './mesh.ts'
import type { Range } from './pieces.ts'
import { hash, part } from './rand.ts'

/** what the survey has seen at the edge of a pavement: `open`: the share of its length where nothing stands; `hedge`: one looks over the wall */
export interface Edge { what: 'stone wall' | 'white wall' | 'bar fence' | 'hedge' | 'open'; high: number; open: number; hedge: boolean; colour?: string | undefined }
/** a wall along the sea or a rail on it: x and z of its corners; `wide` metres towards `land` */
export interface SeaWall { p: [number, number][]; wide: number; high: number; rail: boolean }

/** a net across a tennis court: its middle, and the direction in which it is stretched */
export interface Net { x: number; z: number; tx: number; tz: number; half: number }

/** one straight piece: from, to, a number that the whole garden shares, what was seen there; `bed`: the kerb of a planted bed */
interface Side { ax: number; az: number; bx: number; bz: number; l: number; plot: number; seen: Edge | undefined; bed: boolean }

const REACH = 640, CELL = 1

/** `seeds`: the number of the piece that every corner belongs to, for each entry in the map's list of ground; `seen`: what stands at a point of the edge of a pavement */
export async function plots(
  w: MeshWriter, data: CityData, bin: ArrayBuffer, seeds: (entry: number) => Uint16Array | undefined, layerAt: (x: number, z: number) => number, seen: (x: number, z: number) => Edge | undefined, sea: SeaWall[], nets: Net[],
): Promise<Range[]> {
  // where people walk, to within a metre and a half
  const n = (2 * REACH) / CELL, walked = new Uint8Array(n * n), treads = (x: number, z: number): boolean => walked[Math.floor(z + REACH) * n + Math.floor(x + REACH)] === 1
  const tread = (x: number, z: number): void => { for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) { const a = Math.floor(x + REACH) + i, b = Math.floor(z + REACH) + k; if (a >= 0 && b >= 0 && a < n && b < n) walked[b * n + a] = 1 } }
  for (const [a, b, kind] of data.walks.edges) {
    if (kind === 1) continue
    const p = data.walks.nodes[a]!, q = data.walks.nodes[b]!, l = Math.hypot(q[0] - p[0], q[1] - p[1])
    for (let s = 0; s <= l; s += 0.7) tread(p[0] + ((q[0] - p[0]) * s) / (l || 1), p[1] + ((q[1] - p[1]) * s) / (l || 1))
  }
  for (const [x, z, h] of data.entrances) for (let s = 0; s < 7; s++) tread(x + Math.sin(h) * s, z + Math.cos(h) * s)

  /** x, z, radius, a number by chance */
  const shrubs: [number, number, number, number][] = []
  const blocks = new Map<number, Side[]>(), ends = new Map<string, number>(), at = (x: number, z: number): string => `${x.toFixed(1)},${z.toFixed(1)}`
  const keep = (side: Side): void => {
    const key = Math.floor(((side.ax + side.bx) / 2 + REACH) / 100) * 64 + Math.floor(((side.az + side.bz) / 2 + REACH) / 100), list = blocks.get(key)
    if (list) list.push(side); else blocks.set(key, [side])
    for (const e of [at(side.ax, side.az), at(side.bx, side.bz)]) ends.set(e, (ends.get(e) ?? 0) + 1)
  }
  for (const [entry, g] of data.ground.entries()) {
    if (g.layer !== 'grass' && g.layer !== 'soil' && g.layer !== 'plaza') continue
    const v = new Float32Array(bin, g.vertexByte, g.vertices * 3), ix = new Uint32Array(bin, g.indexByte, g.indices), seed = seeds(entry), once = new Map<number, number>(), area = new Map<number, number>(), inYard = new Map<number, number>(), inLot = new Map<number, number>(), border = new Map<number, number>()
    for (let t = 0; t < ix.length; t++) { const a = ix[t]!, b = ix[t - (t % 3) + ((t + 1) % 3)]!, key = Math.min(a, b) * 4e6 + Math.max(a, b); if (once.has(key)) once.set(key, -1); else once.set(key, t) }
    const sides: { ax: number; az: number; bx: number; bz: number; l: number; plot: number; out: number }[] = []
    for (let t = 0; t < ix.length; t += 3) { const [a, b, c] = [ix[t]! * 3, ix[t + 1]! * 3, ix[t + 2]! * 3], q = seed?.[ix[t]!] ?? 0; area.set(q, (area.get(q) ?? 0) + Math.abs((v[b]! - v[a]!) * (v[c + 2]! - v[a + 2]!) - (v[c]! - v[a]!) * (v[b + 2]! - v[a + 2]!)) / 2) }
    for (const t of once.values()) {
      if (t < 0) continue
      const a = ix[t]! * 3, b = ix[t - (t % 3) + ((t + 1) % 3)]! * 3, ax = v[a]!, az = v[a + 2]!, bx = v[b]!, bz = v[b + 2]!, l = Math.hypot(bx - ax, bz - az), plot = seed?.[ix[t]!] ?? 0
      if (l < 0.25 || Math.max(Math.abs(ax), Math.abs(az), Math.abs(bx), Math.abs(bz)) > REACH - 2) continue
      // the triangles look up, so the garden lies to the left and the street to the right
      const nx = -(bz - az) / l, nz = (bx - ax) / l, out = layerAt((ax + bx) / 2 + nx * 0.8, (az + bz) / 2 + nz * 0.8)
      border.set(plot, (border.get(plot) ?? 0) + l); if (out === LAYER.parking || out === LAYER.asphalt) inLot.set(plot, (inLot.get(plot) ?? 0) + l)
      if (out === LAYER.plaza) inYard.set(plot, (inYard.get(plot) ?? 0) + l); else inYard.set(plot, (inYard.get(plot) ?? 0) - 3 * l)
      if (out === LAYER.pavement || ((out === LAYER.plaza || out === LAYER.parking || out === LAYER.asphalt) && g.layer === 'grass')) sides.push({ ax, az, bx, bz, l, plot, out })
    }
    // shrubs in the beds: on the same pieces that the ground paints as beds (tools/city/ground.ts)
    const island = (plot: number): boolean => area.get(plot)! < 60 && (inLot.get(plot) ?? 0) > 0.5 * border.get(plot)!, bed = (plot: number): boolean => island(plot) || (area.get(plot)! < 150 && inYard.get(plot)! > 0)
    if (g.layer === 'grass') for (let t = 0; t < ix.length; t += 3) {
      const plot = seed?.[ix[t]!] ?? 0
      if (!border.has(plot) || !bed(plot)) continue
      const [a, b, c] = [ix[t]! * 3, ix[t + 1]! * 3, ix[t + 2]! * 3], size = Math.abs((v[b]! - v[a]!) * (v[c + 2]! - v[a + 2]!) - (v[c]! - v[a]!) * (v[b + 2]! - v[a + 2]!)) / 2, h0 = hash(Math.round(v[a]! * 10), Math.round(v[a + 2]! * 10) + t)
      for (let i = 0, many = Math.floor(size / 2.1 + part(h0, 3)); i < many && i < 24; i++) {
        const h = hash(h0, i), p = Math.sqrt(part(h, 0)), q = part(h, 1), x = v[a]! * (1 - p) + v[b]! * p * (1 - q) + v[c]! * p * q, z = v[a + 2]! * (1 - p) + v[b + 2]! * p * (1 - q) + v[c + 2]! * p * q
        shrubs.push([x, z, 0.3 + 0.32 * part(h, 2), h])
      }
    }
    for (const s of sides) {
      // a piece of green with paving all round it is a planted bed
      if (s.out !== LAYER.pavement) { if (s.out === LAYER.plaza ? inYard.get(s.plot)! > 0 && area.get(s.plot)! < 400 : island(s.plot)) keep({ ...s, seen: undefined, bed: true }); continue }
      const k = Math.ceil(s.l / 5), dx = (s.bx - s.ax) / k, dz = (s.bz - s.az) / k, free = Array.from({ length: k }, (_, i) => {
        for (let q = 0; q <= 1; q += 0.12) if (treads(s.ax + dx * (i + q), s.az + dz * (i + q))) return null
        const e = seen(s.ax + dx * (i + 0.5), s.az + dz * (i + 0.5))
        // the edge of a yard has a wall only where one was seen
        if (g.layer === 'plaza' && (!e || e.what === 'open')) return null
        return e && part(hash(Math.floor((s.ax + dx * i) / 7), Math.floor((s.az + dz * i) / 7)), 0) < e.open * 0.9 ? { ...e, what: 'open' as const } : e
      })
      // pieces that carry the same are drawn as one
      for (let i = 0; i < k;) {
        const e = free[i]; let m = i + 1
        if (e === null) { i = m; continue }
        while (m < k && free[m] !== null && free[m]?.what === e?.what && free[m]?.high === e?.high) m++
        if (e?.what !== 'open') keep({ ax: s.ax + dx * i, az: s.az + dz * i, bx: s.ax + dx * m, bz: s.az + dz * m, l: (s.l * (m - i)) / k, plot: s.plot, seen: e, bed: false })
        i = m
      }
    }
  }

  const green = new Map<number, [number, number, number, number][]>(); for (const q of shrubs) { const key = Math.floor((q[0] + REACH) / 100) * 64 + Math.floor((q[1] + REACH) / 100), list = green.get(key); if (list) list.push(q); else green.set(key, [q]) }
  const ranges: Range[] = [], PAINT: RGB[] = [[0.82, 0.79, 0.71], [0.76, 0.7, 0.6], [0.72, 0.71, 0.68], [0.8, 0.72, 0.6]], FENCE: RGB[] = [[0.2, 0.3, 0.24], [0.16, 0.17, 0.18], [0.62, 0.62, 0.6]]
  for (const sides of blocks.values()) {
    for (const s of sides) {
      const h = hash(s.plot, 5), kind = part(h, 0), f = new Frame(w, s.ax, s.az, (s.bx - s.ax) / s.l, (s.bz - s.az) / s.l, 0.1), open = [ends.get(at(s.ax, s.az))! < 2, ends.get(at(s.bx, s.bz))! < 2] as const
      /** an upright thing along the whole piece, from d1 back to d0 */
      const bar = (d0: number, d1: number, y0: number, y1: number): void => { f.front(0, y0, s.l, y1, d1, 0.9, 0.4); f.back(0, y0, s.l, y1, d0); f.top(-0.01, s.l + 0.01, d0, d1, y1); if (open[0]) f.left(0, d0, d1, y0, y1); if (open[1]) f.right(s.l, d0, d1, y0, y1) }
      w.calm()
      if (s.bed) { w.paint(MAT.coping, [0.8, 0.78, 0.72], 0, s.plot); w.dirt = 0.5; bar(-0.3, 0, 0, 0.19); continue }
      if (!s.seen && kind < 0.4) continue
      const what = s.seen ? s.seen.what : kind > 0.82 ? 'hedge' : kind < 0.64 ? 'stone wall' : 'white wall', some = part(h, 1)
      const high = s.seen ? Math.min(2.2, Math.max(0.35, s.seen.high)) * (0.9 + 0.2 * some) : what === 'hedge' ? 0.85 + 0.5 * some : 0.42 + 0.5 * some * part(h, 2)
      w.dirt = 0.7
      if (what === 'hedge') { w.paint(MAT.plant, [0.25, 0.33, 0.17], 0, s.plot); bar(-0.6, 0, 0, high); continue }
      if (what === 'bar fence') {
        const paint = FENCE[(h >>> 24) % 3]!
        w.paint(MAT.plaster, PAINT[2]!, 0, s.plot); bar(-0.16, 0, 0, 0.28); w.paint(MAT.metal, paint); w.dirt = 0.2
        for (let u = 0.03, k = Math.max(1, Math.round(s.l / 2.1)), i = 0; i <= k; i++) { const e = u + ((s.l - 0.06) * i) / k; f.block(e - 0.03, e + 0.03, 0.28, high + 0.03, -0.11, -0.05) }
        for (const y of [0.4, high - 0.05]) { f.front(0, y, s.l, y + 0.045, -0.06); f.back(0, y, s.l, y + 0.045, -0.1); f.top(0, s.l, -0.1, -0.06, y + 0.045) }
        // thin bars, each a strip that is seen from both sides
        for (let u = 0.16; u < s.l; u += 0.15) { f.front(u - 0.011, 0.4, u + 0.011, high, -0.07); f.back(u - 0.011, 0.4, u + 0.011, high, -0.09) }
        continue
      }
      const wide = s.seen ? 0.3 : 0.2
      w.paint(what === 'stone wall' ? MAT.stone : MAT.plaster, what === 'stone wall' ? (s.seen ? [0.72, 0.66, 0.54] : PAINT[(h >>> 24) & 3]!) : s.seen ? [0.86, 0.84, 0.79] : PAINT[(h >>> 24) & 3]!, 0, s.plot); bar(-wide, 0, 0, high)
      w.paint(MAT.coping, [0.8, 0.78, 0.72], 0, s.plot); w.dirt = 0.4; f.front(-0.01, high - 0.05, s.l + 0.01, high + 0.03, 0.025); f.top(-0.01, s.l + 0.01, -wide - 0.025, 0.025, high + 0.03)
      if (s.seen?.hedge) { w.paint(MAT.plant, [0.25, 0.33, 0.17], 0, s.plot); w.dirt = 0.4; bar(-wide - 0.75, -wide + 0.08, high * 0.6, high + 0.35 + 0.4 * part(h, 3)) }
    }
    ranges.push(w.piece())
  }
  for (const list of green.values()) {
    w.calm()
    for (const [x, z, r, h] of list) {
      // a low round shrub: two rings of five corners and a top
      const high = r * (1.1 + 0.6 * part(h, 3)), turn = part(h, 2) * 6.28, tone = 0.8 + 0.5 * part(h, 1), o = w.count
      w.paint(MAT.plant, [0.24 * tone, 0.33 * tone, 0.16 * tone], 0, h & 0xffff)
      for (const [k, y, out, up] of [[1, 0.1, 0.9, 0.4], [0.74, 0.1 + high * 0.72, 0.6, 0.8]] as const) for (let i = 0; i < 5; i++) { const t = turn + (i * 2 * Math.PI) / 5, c = Math.cos(t), e = Math.sin(t); w.add(x + c * r * k, y, z + e * r * k, c * out, up, e * out, i, k) }
      w.add(x, 0.1 + high, z, 0, 1, 0, 0, 0)
      for (let i = 0; i < 5; i++) { const j = (i + 1) % 5; w.tri(o + i, o + 5 + i, o + j); w.tri(o + j, o + 5 + i, o + 5 + j); w.tri(o + 5 + i, o + 10, o + 5 + j) }
    }
    ranges.push(w.piece())
  }
  for (const q of sea) {
    for (let i = 1; i < q.p.length; i++) {
      const [ax, az] = q.p[i - 1]!, [bx, bz] = q.p[i]!, l = Math.hypot(bx - ax, bz - az), k = Math.max(1, Math.round(l / 2)), f = new Frame(w, ax, az, (bx - ax) / l, (bz - az) / l, 0.1), side = f.nx > 0 ? 1 : -1
      const [d0, d1] = side > 0 ? [0.2, 0.2 + q.wide] : [-0.2 - q.wide, -0.2], walks = (j: number): boolean => [0.1, 0.5, 0.9].some((o) => [0, 1].some((d) => treads(f.x((l * (j + o)) / k, d * side), f.z((l * (j + o)) / k, d * side))))
      for (let j = 0; j < k;) {
        if (walks(j)) { j++; continue }
        let m = j + 1; while (m < k && !walks(m)) m++
        const u0 = (l * j) / k, u1 = (l * m) / k
        w.calm(); w.dirt = 0.5; w.paint(MAT.plaster, [0.8, 0.77, 0.7], 0, i); f.block(u0, u1, 0, q.high, d0, d1); w.paint(MAT.coping, [0.87, 0.84, 0.78], 0, i); w.dirt = 0.3; f.top(u0 - 0.02, u1 + 0.02, d0 - 0.04, d1 + 0.04, q.high + 0.01)
        if (q.rail) { const e = (d0 + d1) / 2; w.paint(MAT.metal, [0.68, 0.69, 0.7]); w.dirt = 0.1; for (let o = j; o <= m; o++) { const u = Math.min(u1 - 0.03, Math.max(u0 + 0.03, (l * o) / k)); f.block(u - 0.025, u + 0.025, q.high, q.high + 1, e - 0.025, e + 0.025) } for (const y of [0.5, 0.97]) f.block(u0, u1, q.high + y, q.high + y + 0.045, e - 0.022, e + 0.022) }
        j = m
      }
    }
    ranges.push(w.piece())
  }
  for (const q of nets) {
    const f = new Frame(w, q.x, q.z, q.tx, q.tz, 0.14), a = q.half
    w.calm(); w.paint(MAT.metal, [0.24, 0.26, 0.25]); f.front(-a, 0.03, a, 0.88, 0.005); f.back(-a, 0.03, a, 0.88, -0.005)
    w.paint(MAT.metal, [0.86, 0.86, 0.84]); f.block(-a, a, 0.88, 0.95, -0.02, 0.02); w.paint(MAT.metal, [0.3, 0.36, 0.32]); for (const u of [-a, a]) f.block(u - 0.05, u + 0.05, 0, 1.07, -0.05, 0.05)
    ranges.push(w.piece())
  }
  return ranges
}
