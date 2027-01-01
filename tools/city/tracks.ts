/**
 * Open land. Tracks are narrow paths with hard edges in the map; in truth they are the land itself, driven bare. And where the survey took a pale spot
 * for paving, a small corner of paving lies alone in the sand. `bare` gives all those triangles back to the sand or soil around them, and `runs` says
 * where the wheels go: smooth lines in short straight pieces, for marks with soft edges.
 */
import type { CityData, GroundLayer } from '../../src/contracts.ts'
import { BELT } from '../../src/view/city/layers.ts'
import { fill } from './ground.ts'

/** x and z of the corners of a line that wheels or feet have worn, its width, and whether it is lighter or darker than the land */
export interface Track { p: [number, number][]; width: number; tone: string }
/** a straight piece: its middle, direction, length and width; the first and the last one of a track fade out; what it lies on */
export interface Run { x: number; z: number; heading: number; length: number; width: number; dark: boolean; first: boolean; last: boolean; layer: 'soil' | 'sand' | 'grass' }

export function bare(data: CityData, bin: ArrayBuffer, tracks: Track[]): { data: CityData; bin: ArrayBuffer; runs: Run[] } {
  // what lies where, in steps of 86 cm
  const n = 4096, map = new Uint8Array(n * n), cell = (v: number): number => Math.floor(((v + BELT) / (2 * BELT)) * n)
  const lists = data.ground.map((g) => ({ v: new Float32Array(bin, g.vertexByte, g.vertices * 3), ix: new Uint32Array(bin, g.indexByte, g.indices) }))
  lists.forEach(({ v, ix }, i) => { for (let t = 0; t < ix.length; t += 3) { const [a, b, c] = [ix[t]! * 3, ix[t + 1]! * 3, ix[t + 2]! * 3]; fill(map, i + 1, v[a]!, v[a + 2]!, v[b]!, v[b + 2]!, v[c]!, v[c + 2]!, n, BELT) } })
  const at = (x: number, z: number): GroundLayer | undefined => { const i = cell(x), k = cell(z); return i < 0 || k < 0 || i >= n || k >= n ? undefined : data.ground[map[k * n + i]! - 1]?.layer }

  // straight pieces of the light tracks, by squares of 20 m
  const near = new Map<number, [number, number, number, number, number][]>(), square = (x: number, z: number): number => Math.floor(x / 20) * 4096 + Math.floor(z / 20)
  for (const t of tracks) if (t.tone === 'light') for (let i = 1; i < t.p.length; i++) {
    const [ax, az] = t.p[i - 1]!, [bx, bz] = t.p[i]!, keys = new Set<number>()
    for (let k = 0, m = Math.ceil(Math.hypot(bx - ax, bz - az) / 5); k <= m; k++) for (const dx of [-3, 3]) for (const dz of [-3, 3]) keys.add(square(ax + ((bx - ax) * k) / m + dx, az + ((bz - az) * k) / m + dz))
    for (const key of keys) { const e = near.get(key), s = [ax, az, bx, bz, t.width / 2] as [number, number, number, number, number]; if (e) e.push(s); else near.set(key, [s]) }
  }
  const around = (x: number, z: number): 'soil' | 'sand' | null => {
    for (const [ax, az, bx, bz, half] of near.get(square(x, z)) ?? []) {
      const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1, k = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (l * l))), px = ax + dx * k, pz = az + dz * k
      if (Math.hypot(x - px, z - pz) > half + 0.5) continue
      for (const o of [half + 1.6, half + 3.5]) { const sides = [1, -1].map((s) => at(px - (dz / l) * o * s, pz + (dx / l) * o * s)); if (sides.includes('sand')) return 'sand'; if (sides.includes('soil') || sides.includes('grass')) return 'soil' }
    }
    return null
  }
  /** small pieces that lie in open land: what their triangles become */
  const lonely = ({ v, ix }: { v: Float32Array; ix: Uint32Array }): ('soil' | 'sand' | null)[] => {
    const up = new Int32Array(v.length / 3).map((_, i) => i), root = (a: number): number => { while (up[a] !== a) { up[a] = up[up[a]!]!; a = up[a]! } return a }, once = new Map<number, number>()
    for (let t = 0; t < ix.length; t++) { const a = ix[t]!, b = ix[t - (t % 3) + ((t + 1) % 3)]!, key = Math.min(a, b) * 4e6 + Math.max(a, b); up[root(a)] = root(b); once.set(key, once.has(key) ? -1 : t) }
    // of each piece: its area, the length of its border, and how much of that lies against sand and against soil
    const pieces = new Map<number, [area: number, border: number, sand: number, soil: number]>(), of = (i: number): [number, number, number, number] => { const r = root(i); let q = pieces.get(r); if (!q) pieces.set(r, (q = [0, 0, 0, 0])); return q }
    for (let t = 0; t < ix.length; t += 3) { const [a, b, c] = [ix[t]! * 3, ix[t + 1]! * 3, ix[t + 2]! * 3]; of(ix[t]!)[0] += Math.abs((v[b]! - v[a]!) * (v[c + 2]! - v[a + 2]!) - (v[c]! - v[a]!) * (v[b + 2]! - v[a + 2]!)) / 2 }
    for (const t of once.values()) {
      if (t < 0) continue
      const a = ix[t]! * 3, b = ix[t - (t % 3) + ((t + 1) % 3)]! * 3, dx = v[b]! - v[a]!, dz = v[b + 2]! - v[a + 2]!, l = Math.hypot(dx, dz)
      if (l < 0.05) continue
      // the triangles look up, so the outside lies to the right
      const q = of(ix[t]!), out = at((v[a]! + v[b]!) / 2 + (dz / l) * 1.2, (v[a + 2]! + v[b + 2]!) / 2 - (dx / l) * 1.2)
      q[1] += l; if (out === 'sand') q[2] += l; else if (out === 'soil' || out === 'grass') q[3] += l
    }
    return Array.from({ length: ix.length / 3 }, (_, t) => { const [area, border, sand, soil] = of(ix[t * 3]!); return area < 260 && sand + soil > 0.66 * border ? (sand > soil ? 'sand' : 'soil') : null })
  }
  const ground: CityData['ground'] = [], more: Uint32Array[] = []
  let end = bin.byteLength
  const list = (ix: number[]): { indexByte: number; indices: number } => { const a = Uint32Array.from(ix), where = end; more.push(a); end += a.byteLength; return { indexByte: where, indices: a.length } }
  const added: CityData['ground'] = []
  data.ground.forEach((g, i) => {
    if (g.layer !== 'path' && g.layer !== 'plaza') { ground.push(g); return }
    const { v, ix } = lists[i]!, to: Record<'rest' | 'soil' | 'sand', number[]> = { rest: [], soil: [], sand: [] }, alone = g.layer === 'plaza' ? lonely(lists[i]!) : []
    for (let t = 0; t < ix.length; t += 3) { const [a, b, c] = [ix[t]!, ix[t + 1]!, ix[t + 2]!]; to[alone[t / 3] ?? (g.layer === 'path' ? around((v[a * 3]! + v[b * 3]! + v[c * 3]!) / 3, (v[a * 3 + 2]! + v[b * 3 + 2]! + v[c * 3 + 2]!) / 3) : null) ?? 'rest'].push(a, b, c) }
    ground.push({ ...g, ...list(to.rest) })
    for (const layer of ['soil', 'sand'] as const) if (to[layer].length) added.push({ ...g, layer, ...list(to[layer]) })
  })
  const all = new Uint8Array(end)
  all.set(new Uint8Array(bin)); let o = bin.byteLength
  for (const a of more) { all.set(new Uint8Array(a.buffer), o); o += a.byteLength }
  // the old entries keep their places in the list
  return { data: { ...data, ground: [...ground, ...added] }, bin: all.buffer, runs: tracks.flatMap((t) => pieces(t, at)) }
}

function pieces(t: Track, at: (x: number, z: number) => GroundLayer | undefined): Run[] {
  let p = t.p
  // cut the corners twice: wheels turn in curves
  for (let k = 0; k < 2; k++) p = [p[0]!, ...p.slice(1).flatMap(([bx, bz], i) => { const [ax, az] = p[i]!; return [[ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25], [ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75]] as [number, number][] }), p[p.length - 1]!]
  // no piece longer than what a block of marks reaches over its edge
  p = [p[0]!, ...p.slice(1).flatMap(([bx, bz], i) => { const [ax, az] = p[i]!, n = Math.ceil(Math.hypot(bx - ax, bz - az) / 18); return Array.from({ length: n }, (_, k) => [ax + ((bx - ax) * (k + 1)) / n, az + ((bz - az) * (k + 1)) / n] as [number, number]) })]
  const out: Run[] = []
  for (let i = 0; i < p.length - 1;) {
    const [ax, az] = p[i]!
    let k = i + 1
    // as long as the line stays straight to within 10 cm
    for (let m = k + 1; m < p.length; m++) {
      const [bx, bz] = p[m]!, l = Math.hypot(bx - ax, bz - az)
      if (l > 18.01 || p.slice(i + 1, m).some(([x, z]) => Math.abs((x - ax) * (bz - az) - (z - az) * (bx - ax)) > 0.1 * l)) break
      k = m
    }
    const [bx, bz] = p[k]!, length = Math.hypot(bx - ax, bz - az), x = (ax + bx) / 2, z = (az + bz) / 2, layer = at(x, z), under = layer === 'path' ? at(x + ((bz - az) / (length || 1)) * (t.width / 2 + 1.6), z - ((bx - ax) / (length || 1)) * (t.width / 2 + 1.6)) : layer
    if (length > 0.05 && (under === 'soil' || under === 'sand' || under === 'grass')) out.push({ x, z, heading: Math.atan2(bx - ax, bz - az), length, width: t.width, dark: t.tone === 'dark', first: i === 0, last: k === p.length - 1, layer: under })
    i = k
  }
  return out
}
