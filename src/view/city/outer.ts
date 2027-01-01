/**
 * The city around the centre, out to `reach`: every house with its true outline, floors, colours, roof edge and a few things on the roof, in 40 to
 * 60 triangles. Its windows and balconies are worked out by the shader (cWallOf in walls.ts), so it stays sharp when the camera comes close.
 */
import type { Building } from '../../contracts.ts'
import { habitsOf, hall, makeStyle, sectionsOf } from './design.ts'
import type { Look } from './looks.ts'
import { Frame, MAT, type MeshWriter, type RGB } from './mesh.ts'
import { boxAround, clean, edgeDistance, inside, mainAxis, triangulate } from './poly.ts'
import { hash, part, Rand } from './rand.ts'
import { slope, SLOPE, sound, southSlope, tiledParts } from './roof.ts'
import { KIND } from './simple.ts'

/** a dark plate that looks south, and a white tank behind its upper edge */
function heater(w: MeshWriter, f: Frame, seed: number, shade?: RGB): void {
  w.calm(); if (shade) { w.paint(MAT.coping, shade); new Frame(w, f.ox, f.oz, 1, 0, f.y).top(-1, 1, -2.2, 0.15, 0.035) }
  w.paint(MAT.panel, [0.09, 0.12, 0.2], 0, seed)
  const up = 0.79, out = 0.6, a = w.add(f.x(-0.95, 1), f.y + 0.18, f.z(-0.95, 1), f.nx * out, up, f.nz * out, 0, 0); w.e2 = 1; w.add(f.x(0.95, 1), f.y + 0.18, f.z(0.95, 1), f.nx * out, up, f.nz * out, 1, 0); w.e3 = 1; w.add(f.x(0.95, -0.45), f.y + 1.25, f.z(0.95, -0.45), f.nx * out, up, f.nz * out, 1, 1); w.e2 = 0; w.add(f.x(-0.95, -0.45), f.y + 1.25, f.z(-0.95, -0.45), f.nx * out, up, f.nz * out, 0, 1); w.e3 = 0; w.quad(a)
  w.paint(MAT.metal, [0.88, 0.88, 0.86]); w.warm = 0.3; f.top(-0.62, 0.62, -1, -0.5, 1.5); w.warm = 0
}

/** `t`: the shadow, positions only. The dice are those of makeDesign, so the house keeps its colours and its kind of roof when it comes close. */
export function outer(w: MeshWriter, t: MeshWriter, b: Building, index: number, plan: number, look: Look): void {
  const p = clean(b.p), n = p.length
  if (n < 6) return
  const own = hash(index, Math.floor(b.seed * 1e6)), seed = own & 0xffff, r = new Rand(hash(own, 6)), s = makeStyle(b, new Rand(plan), new Rand(own), look), tiled = b.roof === 'tiled'
  const base = 0.15, rise = Math.min(5.5, Math.max(2.7, (b.h - 1) / Math.max(1, b.floors))), deck = base + rise * b.floors
  // the top of a tower stands back, once or twice
  const steps: { p: number[]; from: number; to: number }[] = [{ p, from: 0, to: b.floors }]
  if (b.floors > 9 && r.chance(0.75)) {
    const top = 1 + r.int(3), one = sound(p, r.range(1.6, 2.6))
    if (one) {
      steps[0]!.to = b.floors - top; steps.push({ p: one, from: b.floors - top, to: b.floors })
      const two = b.floors > 16 && r.chance(0.5) ? sound(one, r.range(1.8, 3)) : null
      if (two) { steps[1]!.to = b.floors - Math.floor(top / 2); if (steps[1]!.to < b.floors) steps.push({ p: two, from: steps[1]!.to, to: b.floors }) }
    }
  }
  const skin = b.kind === 'industrial' ? 3 : b.floors <= s.stoneFloors ? 1 : b.colour === 7 ? 2 : 0, light = s.trim[0] + s.trim[1] + s.trim[2] - (s.wall[0] + s.wall[1] + s.wall[2])
  const code = KIND[b.kind] | ((s.band ? (light > -0.05 ? 1 : light > -0.45 ? 3 : 2) : 0) << 3) | (skin << 5), habits = habitsOf(s)
  // how wide the rooms are differs from house to house
  const span = 2.85 + 0.9 * part(hash(own, 58), 0)
  const axis = mainAxis(p), c = Math.cos(axis), k = Math.sin(axis), dir = (a: number, z: number): [number, number, number] => { const l = Math.hypot(a, z) || 1; return [a / l, z / l, l] }

  steps.forEach((step, level) => {
    const last = level === steps.length - 1, q = step.p, y0 = level ? base + rise * step.from - 0.05 : -0.3, roof = base + rise * step.to, top = tiled ? roof : roof + (last ? b.h - deck : 0.9)
    for (let i = 0; i < n; i += 2) {
      const [tx, tz, l] = dir(q[(i + 2) % n]! - q[i]!, q[(i + 3) % n]! - q[i + 1]!)
      if (l < 0.15) continue
      const f = new Frame(w, q[i]!, q[i + 1]!, tx, tz), columns = Math.min(60, Math.max(1, Math.round(l / (b.kind === 'industrial' ? 5 : span)))), nx = -tz, nz = tx
      w.calm(); w.paint(MAT.outer, level && s.accent[0] < s.wall[0] && r.chance(0.3) ? s.accent : s.wall, code, seed)
      w.dirt = Math.min(1, l / columns / 8); w.ao = step.to / 255; w.warm = columns / 255; w.e2 = habits / 255
      const at = (u: number, y: number): number => w.add(f.x(u, 0), y, f.z(u, 0), nx, 0, nz, (u / l) * columns, (y - base) / rise), a = at(0, y0)
      at(l, y0); at(l, top); at(0, top); w.quad(a)
      new Frame(t, q[i]!, q[i + 1]!, tx, tz).front(0, level ? y0 : -0.8, l, top - 0.02, 0)
    }
    w.calm()
    if (tiled) return
    // the roof with a wall round it: a light edge from above, and its inner side
    const o = boxAround(q, axis), lie = (m: MeshWriter, x: number, y: number, z: number): number => m.add(x, y, z, 0, 1, 0, (x - o.x) * c + (z - o.z) * k, -(x - o.x) * k + (z - o.z) * c), tri = triangulate(q), lip = sound(q, 0.24)
    const long = 2 * Math.max(o.a, o.b), sections = sectionsOf(b, long)
    w.paint(MAT.deck, s.top, s.deck, seed); w.dirt = 0.12; w.e2 = Math.min(1, o.a / 64); w.e3 = sections / 8
    for (const [m, y] of [[w, roof], [t, roof - 0.05]] as const) { const first = m.count; for (let i = 0; i < n; i += 2) lie(m, q[i]!, y, q[i + 1]!); for (let i = 0; i < tri.length; i += 3) m.tri(first + tri[i]!, first + tri[i + 1]!, first + tri[i + 2]!) }
    w.e2 = 0; w.e3 = 0
    if (!lip) return
    for (let i = 0; i < n; i += 2) {
      const j = (i + 2) % n
      w.paint(MAT.coping, s.trim, 0, seed); w.dirt = 0.2
      const a = lie(w, q[i]!, top, q[i + 1]!); lie(w, q[j]!, top, q[j + 1]!); lie(w, lip[j]!, top, lip[j + 1]!); lie(w, lip[i]!, top, lip[i + 1]!); w.quad(a)
      const [tx, tz, l] = dir(lip[i]! - lip[j]!, lip[i + 1]! - lip[j + 1]!)
      w.paint(MAT.plaster, s.wall, 1, seed); w.dirt = 0.5; w.ao = 0.8; new Frame(w, lip[j]!, lip[j + 1]!, tx, tz).front(0, roof, l, top, 0); w.ao = 1
    }
  })
  w.calm()
  const top = steps[steps.length - 1]!.p, o = boxAround(top, axis)
  if (tiled) {
    const clay = s.top, { rects } = tiledParts(p, seed)
    for (const q of rects) {
      const long = q.a >= q.b, ang = long ? axis : axis + Math.PI / 2, a0 = Math.max(q.a, q.b), e0 = Math.min(q.a, q.b)
      if (q.kind === 'flat') {
        // a terrace behind a low wall
        const f = new Frame(w, q.x, q.z, Math.cos(ang), Math.sin(ang), deck)
        w.calm(); w.paint(MAT.deck, [0.72, 0.7, 0.66], 0, seed); f.top(-a0, a0, -e0, e0, 0.05); w.paint(MAT.plaster, s.wall, 1, seed); w.dirt = 0.4
        f.front(-a0, 0, a0, 0.88, e0); f.back(-a0, 0, a0, 0.88, -e0); f.left(-a0, -e0, e0, 0, 0.88); f.right(a0, -e0, e0, 0, 0.88); f.back(-a0, 0, a0, 0.88, e0 - 0.2); f.front(-a0, 0, a0, 0.88, -e0 + 0.2)
        continue
      }
      for (const m of [w, t]) {
        const a = a0 + 0.45, e = e0 + 0.45, h = e * SLOPE, ridge = a - e, f = new Frame(m, q.x, q.z, Math.cos(ang), Math.sin(ang), deck)
        m.calm(); m.paint(MAT.tiles, clay, 0, seed); m.dirt = 0.2
        slope(f, [-a, 0, e], [a, 0, e], [ridge, h, 0], [-ridge, h, 0]); slope(f, [a, 0, -e], [-a, 0, -e], [-ridge, h, 0], [ridge, h, 0]); slope(f, [a, 0, e], [a, 0, -e], [ridge, h, 0]); slope(f, [-a, 0, -e], [-a, 0, e], [-ridge, h, 0])
        m.dirt = 0
      }
      // nobody here is without a water heater: on the slope that looks south
      if (e0 > 2 && r.chance(0.8)) { const o = southSlope(q, axis, r.range(-1, 1)); heater(w, new Frame(w, o.x, o.z, Math.cos(o.heading), -Math.sin(o.heading), deck + o.y - 0.2), seed) }
      w.calm()
    }
    return
  }
  // a stair head, and what else stands up there
  const room = (u: number, v: number, need: number): boolean => { const x = o.x + c * u - k * v, z = o.z + k * u + c * v; return inside(top, x, z) && edgeDistance(top, x, z) > need }
  const taken: [number, number, number][] = [], box = (m: MeshWriter, u: number, v: number, a: number, e: number, y0: number, y1: number): void => { new Frame(m, o.x + c * u - k * v, o.z + k * u + c * v, c, k, deck).block(-a, a, y0, y1, -e, e) }
  const heads = b.kind === 'kiosk' || b.kind === 'industrial' || b.floors < 2 ? 0 : b.floors > 9 ? 1 : Math.min(3, Math.max(1, Math.round((2 * o.a) / 22)))
  for (let i = 0; i < heads; i++) {
    const tall = b.floors > 9, a = tall ? Math.min(4, o.a * 0.45) : 1.6, e = tall ? Math.min(2.8, o.b * 0.5) : Math.min(2.5, o.b * 0.5), u = heads > 1 ? -o.a + (2 * o.a * (i + 0.5)) / heads : r.range(-0.3, 0.3) * o.a, v = tall ? 0 : r.range(-0.3, 0.3) * o.b
    if (!room(u, v, Math.min(e, 1.2))) continue
    w.paint(MAT.plaster, r.chance(0.5) ? s.wall : ([0.84, 0.82, 0.76] as RGB), 1, seed); w.dirt = 0.4
    for (const m of [w, t]) box(m, u, v, a, e, 0, tall ? 3.4 : 2.5)
    taken.push([u, v, Math.hypot(a, e)])
  }
  // what makes these roofs: rows of water heaters along the house, all looking south, a white tank behind a dark plate; between them machines, tanks, a dish
  // their shade on the roof, painted, as in simple.ts; farther out nobody can see it
  const dim = Math.hypot(b.p[0]!, b.p[1]!) < 1100 ? (s.top.map((v) => v * 0.52) as unknown as RGB) : undefined
  const flats = b.kind === 'slab' || b.kind === 'tower' || b.kind === 'villa', south = -(axis - Math.round(axis / (Math.PI / 2)) * (Math.PI / 2)), area = o.a * o.b * 4, low = flats && b.floors < 10
  const put = (u: number, v: number, need: number): Frame | null => {
    if (Math.abs(u) > o.a - 1.2 || Math.abs(v) > o.b - 1.2 || !room(u, v, need) || taken.some((q) => Math.hypot(q[0] - u, q[1] - v) < q[2] + need)) return null
    taken.push([u, v, 0.75])
    return new Frame(w, o.x + c * u - k * v, o.z + k * u + c * v, Math.cos(-south), Math.sin(-south), deck)
  }
  if (low) {
    const most = b.kind === 'villa' ? 2 : Math.min(14, 3 + Math.round(area / 48)), rows = o.b > 5 ? 2 : 1, every = r.range(2.3, 3.2), full = r.range(0.6, 0.95)
    let done = 0
    for (let row = 0; row < rows; row++) {
      const v = rows === 1 ? r.range(-0.3, 0.3) * o.b : (row ? 1 : -1) * r.range(0.3, 0.6) * o.b
      for (let u = -o.a + r.range(1.4, 3); u < o.a - 1.3 && done < most; u += every * r.range(0.9, 1.1)) {
        const f = r.chance(full) ? put(u, v, 1.05) : null
        if (f) heater(w, f, hash(seed, ++done) & 0xffff, dim)
      }
    }
  }
  if (hall(b) && area > 220) {
    // as in roof.ts: machines in a row over every few shops, with a duct beside some of them
    const n = sectionsOf(b, 2 * Math.max(o.a, o.b))
    for (let i = 0; i < n; i++) {
      const mid = -o.a + (2 * o.a * (i + 0.5)) / n, v = r.range(-0.55, 0.55) * o.b, many = 1 + r.int(Math.min(4, 1 + Math.round(area / n / 90)))
      for (let m = 0; m < many; m++) { const f = put(mid + (m - (many - 1) / 2) * 1.9, v, 0.9); if (!f) continue; w.calm(); w.paint(MAT.ac, [0.9, 0.9, 0.88], 0, i); w.warm = 0.7; w.dirt = 0.2; const e = r.range(0.5, 0.75); f.top(-e, e, -0.5, 0.5, 1.15); f.front(-e, 0, e, 1.15, 0.5) }
      if (r.chance(0.5)) { const f = put(mid, v + (v > 0 ? -2.6 : 2.6), 1.6), e = r.range(1.6, 4); if (f) { w.calm(); w.paint(MAT.metal, r.chance(0.3) ? [0.8, 0.85, 0.87] : [0.7, 0.71, 0.71]); w.dirt = 0.3; f.top(-e, e, -0.35, 0.35, 0.6); f.front(-e, 0, e, 0.6, 0.35) } }
    }
    w.calm()
  }
  const more = !flats ? Math.min(6, 1 + Math.round(area / 400)) : low ? Math.min(5, 1 + r.int(2) + Math.round(area / 300)) : 4 + r.int(3)
  for (let i = 0, done = 0; i < more * 4 && done < more; i++) {
    const f = put(r.range(-1, 1) * (o.a - 1.3), r.range(-1, 1) * (o.b - 1.3), 0.9), kind = r.next()
    if (!f) continue
    done++; w.calm()
    if (low && kind < 0.35) { w.paint(MAT.metal, [0.8, 0.8, 0.79]); f.top(-0.42, 0.42, 0.05, 0.45, 1.35, 0.7); continue }
    const g = hash(seed, i + 50), tank = low && kind < 0.7, a = tank ? 0.55 : 0.5 + 0.7 * part(g, 0), e = tank ? 0.55 : 0.45 + 0.4 * part(g, 1)
    w.paint(tank ? MAT.metal : MAT.ac, tank ? (part(g, 2) < 0.6 ? [0.84, 0.84, 0.82] : [0.2, 0.21, 0.22]) : [0.78, 0.78, 0.75], 0, i); w.warm = tank ? 0.15 : 0.7; w.dirt = 0.3; f.block(-a, a, 0, tank ? 1.2 : 0.8 + 0.7 * part(g, 2), -e, e); w.calm()
  }
}
