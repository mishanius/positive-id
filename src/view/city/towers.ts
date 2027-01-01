/**
 * The towers that people know the place by. Each floor has an outline of its own: slabs that turn, shift, step or lean out, with a rail round them,
 * before a wall of glass; or the whole tower is glass; or ribs of stone run up to its top. All forms of such a house are drawn from the same plan.
 */
import type { Design } from './design.ts'
import type { Look } from './looks.ts'
import { Frame, MAT, type MeshWriter, type RGB } from './mesh.ts'
import { boxAround, mainAxis, signedArea } from './poly.ts'

/** one slab: its outline, how high it lies, and the strips round its edge: from, to (metres against the slab), paint */
interface Slab { p: number[]; y: number; edges: { from: number; to: number; paint: RGB }[] }
/** an upright rib: where it stands, the direction of the wall, half its width, how far it comes forward */
interface Rib { x: number; z: number; tx: number; tz: number; half: number; out: number; paint: RGB }
export interface Tower {
  /** outline of the wall of glass, what the glass gives back, every how many floors machines stand behind louvers */
  glass: { p: number[]; paint: RGB; every: number } | null
  slabs: Slab[]; ribs: Rib[]
  /** outline of the roof */
  top: number[]
  pool: { x: number; z: number; tx: number; tz: number; a: number; b: number } | null
}

const DARK: RGB = [0.385, 0.415, 0.475], CHARCOAL: RGB = [0.27, 0.28, 0.33], WHITE: RGB = [0.83, 0.82, 0.8], CREAM: RGB = [0.8, 0.79, 0.765], PALE: RGB = [0.76, 0.76, 0.765], GREY: RGB = [0.55, 0.58, 0.63]

const OURS: Look['front'][] = ['glass', 'turn', 'waves', 'steps', 'lean', 'level', 'round']

export function towerOf(front: Look['front'], p: number[], base: number, rise: number, floors: number, wall: RGB): Tower | null {
  if (!OURS.includes(front)) return null
  if (front === 'glass') return { glass: { p, paint: DARK, every: 13 }, slabs: [], ribs: [], top: p, pool: null }
  const axis = mainAxis(p), o = boxAround(p, axis), along = o.a >= o.b, t0 = along ? axis : axis + Math.PI / 2, A = Math.max(o.a, o.b), B = Math.min(o.a, o.b)
  /** from the tower's own axes, turned by `turn` and moved by du, dv */
  const place = (q: [number, number][], turn = 0, du = 0, dv = 0): number[] => {
    const c = Math.cos(t0 + turn), s = Math.sin(t0 + turn), cx = o.x + Math.cos(t0) * du - Math.sin(t0) * dv, cz = o.z + Math.sin(t0) * du + Math.cos(t0) * dv, out = q.flatMap(([u, v]) => [cx + c * u - s * v, cz + s * u + c * v])
    if (signedArea(out) > 0) return out
    const back: number[] = []; for (let i = out.length - 2; i >= 0; i -= 2) back.push(out[i]!, out[i + 1]!)
    return back
  }
  const round = (n: number, r: (t: number) => number): [number, number][] => Array.from({ length: n }, (_, i) => { const t = (i / n) * 2 * Math.PI; return [Math.cos(t) * r(t), Math.sin(t) * r(t)] })
  /** two ovals grown together */
  const eight = (t: number): number => {
    const c = Math.cos(t), s = Math.sin(t), rx = 0.6 * A, rz = 0.97 * B, e = 0.4 * A, a = (c / rx) ** 2 + (s / rz) ** 2
    return Math.max(...[e, -e].map((m) => { const b = (-2 * m * c) / rx ** 2, q = (m / rx) ** 2 - 1, d = b * b - 4 * a * q; return d < 0 ? 0 : (-b + Math.sqrt(d)) / (2 * a) }))
  }
  const soft = (t: number, e = 4): number => (Math.abs(Math.cos(t) / A) ** e + Math.abs(Math.sin(t) / B) ** e) ** (-1 / e), thin = (paint: RGB): Slab['edges'] => [{ from: -0.26, to: 0.14, paint }, { from: 0.14, to: 1, paint: GREY }]
  const slabs: Slab[] = [], at = (k: number): number => base + k * rise, rail = (paint: RGB): Slab['edges'] => [{ from: -0.28, to: 1, paint }]
  for (let k = 1; k <= floors; k++) {
    const y = at(k)
    if (front === 'turn') { const s = 1 + 0.03 * Math.max(0, k - floors + 4); slabs.push({ p: place(round(32, eight).map(([u, v]) => [u * 0.96 * s, v * 0.96 * s]), (k - floors / 2) * 0.022), y, edges: rail(CHARCOAL) }) }
    else if (front === 'waves') slabs.push({ p: place(round(32, (t) => soft(t) * (0.94 + 0.045 * Math.sin(3 * t + k * 0.55))), 0, 0.055 * A * Math.sin(k * 0.5), 0.05 * B * Math.sin(k * 0.38 + 1)), y, edges: rail(WHITE) })
    else if (front === 'level') slabs.push({ p: place([[-A, -B], [A, -B], [A, B], [-A, B]]), y, edges: rail(wall) })
    else if (front === 'round') slabs.push({ p: place(round(28, (t) => soft(t, 6) * 0.99)), y, edges: thin(wall) })
    else if (front === 'steps') {
      // the edge over the full width is slanting; from floor to floor the slant goes to and fro
      const e = 1.7 * (0.5 + 0.5 * Math.sin((k * 2 * Math.PI) / 7)), f = 1.7 - e
      slabs.push({ p: place([[-A, -B + e], [A, -B + f], [A, B - e], [-A, B - f]]), y, edges: rail(CREAM) })
    } else { const s = 0.94 + (0.06 * k) / floors, q = 1.6; slabs.push({ p: place([[-A * s + q, -B * s], [A * s - q, -B * s], [A * s, -B * s + q], [A * s, B * s - q], [A * s - q, B * s], [-A * s + q, B * s], [-A * s, B * s - q], [-A * s, -B * s + q]]), y, edges: thin(PALE) }) }
  }
  const core = front === 'turn' ? place(round(28, eight).map(([u, v]) => [u * 0.8, v * 0.78])) : front === 'waves' ? place(round(24, (t) => soft(t) * 0.8)) : front === 'round' ? place(round(24, (t) => soft(t, 6) * 0.86)) : front === 'steps' ? place([[-A + 0.9, -B + 2.5], [A - 0.9, -B + 2.5], [A - 0.9, B - 2.5], [-A + 0.9, B - 2.5]]) : place([[-A * 0.87, -B * 0.87], [A * 0.87, -B * 0.87], [A * 0.87, B * 0.87], [-A * 0.87, B * 0.87]])
  const ribs: Rib[] = []
  // upright bands of glass: pale piers stand between them
  if (front === 'lean') for (let i = 0; i < core.length; i += 2) {
    const j = (i + 2) % core.length, l = Math.hypot(core[j]! - core[i]!, core[j + 1]! - core[i + 1]!), tx = (core[j]! - core[i]!) / l, tz = (core[j + 1]! - core[i + 1]!) / l, n = Math.max(2, Math.round(l / 5))
    for (let k = 0; k <= n; k++) ribs.push({ x: core[i]! + (tx * l * k) / n, z: core[i + 1]! + (tz * l * k) / n, tx, tz, half: 0.55, out: 0.5, paint: PALE })
  }
  const last = slabs[slabs.length - 1]!.p
  return { glass: { p: core, paint: front === 'turn' ? [0.36, 0.38, 0.42] : [0.52, 0.55, 0.6], every: 0 }, slabs, ribs, top: last, pool: front === 'turn' ? { x: o.x + Math.cos(t0) * A * 0.42, z: o.z + Math.sin(t0) * A * 0.42, tx: Math.cos(t0), tz: Math.sin(t0), a: 4.6, b: 2.3 } : null }
}

/** upright ribs at both ends of every column of every wall */
export function ribsOf(walls: { ox: number; oz: number; tx: number; tz: number; length: number; up: unknown[]; hidden: boolean }[], paint: RGB): Rib[] {
  return walls.flatMap((w) => (w.hidden || w.length < 3 ? [] : Array.from({ length: w.up.length + 1 }, (_, c) => ({ x: w.ox + (w.tx * w.length * c) / w.up.length, z: w.oz + (w.tz * w.length * c) / w.up.length, tx: w.tx, tz: w.tz, half: 0.42, out: 0.75, paint }))))
}

/** Everything but the roof, for the floors `from` to `to`. `rough`: for the far form and the shadow, without what is thinner than a hand. */
export function drawTower(w: MeshWriter, d: Design, from: number, to: number, rough: boolean): void {
  const t = d.tower!, { base, rise } = d, seed = d.seed & 0xffff, y0 = from ? base + from * rise : -0.3, y1 = base + to * rise
  w.calm(); w.dirt = 0
  // from far away the edges of the floors are a dot high: glass and concrete come closer to each other there, or the whole tower sparkles
  const pale = t.slabs[0]?.edges[0]?.paint, deep = t.glass?.paint, calm = (c: RGB, to: RGB | undefined, k: number): RGB => (rough && to ? (c.map((v, i) => v + (to[i]! - v) * k) as unknown as RGB) : c)
  if (t.glass) {
    const { p, every } = t.glass, n = p.length, paint = calm(t.glass.paint, pale, 0.3)
    w.paint(MAT.curtain, paint, 0, seed); w.ao = t.slabs.length ? 0.7 : 1; w.e2 = rise / 8; w.e3 = every / 64
    // where nothing hides it the glass goes on round the roof
    const top = to === d.b.floors && !t.slabs.length ? d.b.h : y1
    let u = 0
    for (let i = 0; i < n; i += 2) {
      const j = (i + 2) % n, l = Math.hypot(p[j]! - p[i]!, p[j + 1]! - p[i + 1]!), nx = -(p[j + 1]! - p[i + 1]!) / l, nz = (p[j]! - p[i]!) / l
      // only the way along the wall is written down; the shader knows the height
      const a = w.add(p[i]!, y0, p[i + 1]!, nx, 0, nz, u, 0); w.add(p[j]!, y0, p[j + 1]!, nx, 0, nz, u + l, 0); w.add(p[j]!, top, p[j + 1]!, nx, 0, nz, u + l, 0); w.add(p[i]!, top, p[i + 1]!, nx, 0, nz, u, 0); w.quad(a)
      u = (u + l) % 60
    }
    w.calm()
  }
  for (const s of t.slabs) {
    if (s.y < base + from * rise + 0.1 || s.y > y1 + 0.1) continue
    // the highest slab is the roof: roof.ts draws its floor, its rim and the inside of its rail
    const { p, y } = s, n = p.length, roof = s === t.slabs[t.slabs.length - 1]
    for (const e of s.edges) {
      w.paint(MAT.plaster, calm(e.paint, deep, 0.25), 1, seed); w.dirt = 0.12
      for (let i = 0; i < n; i += 2) {
        const j = (i + 2) % n, l = Math.hypot(p[j]! - p[i]!, p[j + 1]! - p[i + 1]!), f = new Frame(w, p[i]!, p[i + 1]!, (p[j]! - p[i]!) / l, (p[j + 1]! - p[i + 1]!) / l, y)
        f.front(0, e.from, l, roof ? Math.min(e.to, d.b.h - d.deck - 0.1) : e.to, 0); if (!rough && !roof) { f.back(0, 0, l, e.to, -0.14); f.top(0, l, -0.14, 0, e.to) }
      }
    }
    if (roof) continue
    // the floor of the balconies; these outlines are all convex or nearly so, a fan from the middle will do
    w.paint(MAT.floor, calm([0.74, 0.72, 0.68], deep, 0.3), 0, seed); w.dirt = 0.2; w.ao = 0.8
    let cx = 0, cz = 0; for (let i = 0; i < n; i += 2) { cx += (2 * p[i]!) / n; cz += (2 * p[i + 1]!) / n }
    const c = w.add(cx, y, cz, 0, 1, 0, 0, 0); for (let i = 0; i < n; i += 2) w.add(p[i]!, y, p[i + 1]!, 0, 1, 0, p[i]! - cx, p[i + 1]! - cz)
    for (let i = 0; i < n / 2; i++) w.tri(c, c + 1 + i, c + 1 + ((i + 1) % (n / 2)))
    w.calm()
  }
  for (const q of t.ribs) {
    const f = new Frame(w, q.x, q.z, q.tx, q.tz)
    w.paint(MAT.plaster, q.paint, 1, seed); w.dirt = 0.15
    f.front(-q.half, y0, q.half, y1, q.out); f.left(-q.half, 0, q.out, y0, y1); f.right(q.half, 0, q.out, y0, y1)
  }
  w.calm()
}

/** the pool on the roof, with its pale edge */
export function pool(w: MeshWriter, t: Tower, y: number): void {
  const q = t.pool
  if (!q) return
  const f = new Frame(w, q.x, q.z, q.tx, q.tz, y)
  w.calm(); w.paint(MAT.coping, [0.82, 0.8, 0.76]); f.block(-q.a - 0.7, q.a + 0.7, 0, 0.35, -q.b - 0.7, q.b + 0.7); w.paint(MAT.pool, [0.3, 0.7, 0.75]); f.top(-q.a, q.a, -q.b, q.b, 0.37); w.calm()
}
