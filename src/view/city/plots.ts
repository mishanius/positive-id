/** Low walls and hedges where the gardens of the blocks meet the pavement. They leave a gap wherever somebody walks through. */
import type { CityData } from '../../contracts.ts'
import { LAYER } from './layers.ts'
import { Frame, MAT, type MeshWriter, type RGB } from './mesh.ts'
import type { Range } from './pieces.ts'
import { hash, part } from './rand.ts'

/** a side of a garden: from, to, a number that all sides of this garden share */
interface Side { ax: number; az: number; bx: number; bz: number; l: number; plot: number }

const REACH = 640, CELL = 1

/** `seeds`: the number of the piece that every corner belongs to, for each entry in the map's list of ground */
export async function plots(
  w: MeshWriter, data: CityData, bin: ArrayBuffer, seeds: (entry: number) => Uint16Array | undefined, layerAt: (x: number, z: number) => number, breathe: () => Promise<void> | undefined,
): Promise<Range[]> {
  // where people walk, to within a metre and a half
  const n = (2 * REACH) / CELL, walked = new Uint8Array(n * n)
  const tread = (x: number, z: number): void => { for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) { const a = Math.floor(x + REACH) + i, b = Math.floor(z + REACH) + k; if (a >= 0 && b >= 0 && a < n && b < n) walked[b * n + a] = 1 } }
  for (const [a, b, kind] of data.walks.edges) {
    if (kind === 1) continue
    const p = data.walks.nodes[a]!, q = data.walks.nodes[b]!, l = Math.hypot(q[0] - p[0], q[1] - p[1])
    for (let s = 0; s <= l; s += 0.7) tread(p[0] + ((q[0] - p[0]) * s) / (l || 1), p[1] + ((q[1] - p[1]) * s) / (l || 1))
  }
  for (const [x, z, h] of data.entrances) for (let s = 0; s < 7; s++) tread(x + Math.sin(h) * s, z + Math.cos(h) * s)
  await breathe()

  const blocks = new Map<number, Side[]>(), ends = new Map<string, number>(), at = (x: number, z: number): string => `${x.toFixed(1)},${z.toFixed(1)}`
  for (const [entry, g] of data.ground.entries()) {
    if (g.layer !== 'grass' && g.layer !== 'soil') continue
    const v = new Float32Array(bin, g.vertexByte, g.vertices * 3), ix = new Uint32Array(bin, g.indexByte, g.indices), seed = seeds(entry), once = new Map<number, number>()
    for (let t = 0; t < ix.length; t++) { const a = ix[t]!, b = ix[t - (t % 3) + ((t + 1) % 3)]!, key = Math.min(a, b) * 4e6 + Math.max(a, b); if (once.has(key)) once.set(key, -1); else once.set(key, t) }
    await breathe()
    for (const t of once.values()) {
      if (t < 0) continue
      const a = ix[t]! * 3, b = ix[t - (t % 3) + ((t + 1) % 3)]! * 3, ax = v[a]!, az = v[a + 2]!, bx = v[b]!, bz = v[b + 2]!, l = Math.hypot(bx - ax, bz - az)
      if (l < 0.25 || Math.max(Math.abs(ax), Math.abs(az)) > REACH - 2) continue
      // the triangles look up, so the garden lies to the left and the street to the right
      const nx = -(bz - az) / l, nz = (bx - ax) / l, mx = (ax + bx) / 2, mz = (az + bz) / 2
      if (layerAt(mx + nx * 0.8, mz + nz * 0.8) !== LAYER.pavement) continue
      let free = true
      for (let s = 0; s <= l && free; s += 0.6) free = !walked[Math.floor(az + ((bz - az) * s) / l + REACH) * n + Math.floor(ax + ((bx - ax) * s) / l + REACH)]
      if (!free) continue
      const key = Math.floor((mx + REACH) / 100) * 64 + Math.floor((mz + REACH) / 100), list = blocks.get(key), side = { ax, az, bx, bz, l, plot: seed ? seed[ix[t]!]! : 0 }
      if (list) list.push(side); else blocks.set(key, [side])
      for (const e of [at(ax, az), at(bx, bz)]) ends.set(e, (ends.get(e) ?? 0) + 1)
    }
    await breathe()
  }

  const ranges: Range[] = [], PAINT: RGB[] = [[0.82, 0.79, 0.71], [0.76, 0.7, 0.6], [0.72, 0.71, 0.68], [0.8, 0.72, 0.6]]
  for (const sides of blocks.values()) {
    for (const s of sides) {
      const h = hash(s.plot, 5), kind = part(h, 0)
      if (kind < 0.4) continue
      const f = new Frame(w, s.ax, s.az, (s.bx - s.ax) / s.l, (s.bz - s.az) / s.l, 0.1), open = [ends.get(at(s.ax, s.az))! < 2, ends.get(at(s.bx, s.bz))! < 2] as const
      const hedge = kind > 0.82, high = hedge ? 0.85 + 0.5 * part(h, 1) : 0.42 + 0.5 * part(h, 1) * part(h, 2), wide = hedge ? 0.6 : 0.2, colour = PAINT[(h >>> 24) & 3]!
      w.calm(); w.dirt = 0.7
      w.paint(hedge ? MAT.plant : kind < 0.64 ? MAT.stone : MAT.plaster, hedge ? [0.25, 0.33, 0.17] : colour, 0, s.plot)
      f.front(0, 0, s.l, high, 0, 0.9, 0.4); f.back(0, 0, s.l, high, -wide)
      if (open[0]) f.left(0, -wide, 0, 0, high)
      if (open[1]) f.right(s.l, -wide, 0, 0, high)
      if (!hedge) { w.paint(MAT.coping, [0.8, 0.78, 0.72], 0, s.plot); w.dirt = 0.4; f.front(-0.01, high - 0.05, s.l + 0.01, high + 0.03, 0.025) }
      f.top(-0.01, s.l + 0.01, hedge ? -wide : -wide - 0.025, hedge ? 0 : 0.025, hedge ? high : high + 0.03)
    }
    ranges.push(w.piece())
  }
  return ranges
}

