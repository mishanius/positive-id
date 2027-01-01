/** Roofs: what a drone sees most. The same plan of stair heads and equipment serves the detailed and the simple house. */
import { hall, type Design } from './design.ts'
import { Frame, MAT, type MeshWriter, type RGB } from './mesh.ts'
import { boxAround, centre, edgeDistance, inset, inside, mainAxis, signedArea, triangulate } from './poly.ts'
import { hash, part, Rand } from './rand.ts'

export interface RoofItem { name: string; x: number; y: number; z: number; heading: number; scale?: number }
/** a small house on the roof: axes of its frame, extent along u and d, height over the roof */
interface Head { ox: number; oz: number; tx: number; tz: number; u0: number; u1: number; d0: number; d1: number; from: number; high: number; lift: boolean; paint: RGB; /** people live or work in it */ windows: boolean }
/** beams over a terrace on the roof: middle, axis, half sizes */
interface Pergola { x: number; z: number; tx: number; tz: number; a: number; b: number; wood: boolean }
interface Pipe { x0: number; z0: number; x1: number; z1: number; r: number; dark: boolean }
/** a long box that lies on the roof of a hall: a duct of sheet metal, or a skylight; middle, axis, half sizes, height */
interface Crate { x: number; z: number; tx: number; tz: number; a: number; b: number; high: number; light: boolean; /** masonry: a chimney */ wall?: boolean }
export interface RoofPlan { heads: Head[]; items: RoofItem[]; pipes: Pipe[]; pergolas: Pergola[]; crates: Crate[]; axis: number }

const plans = new WeakMap<Design, RoofPlan>()
export function roofPlan(d: Design): RoofPlan {
  let plan = plans.get(d)
  if (!plan) plans.set(d, (plan = d.tiled ? tiledPlan(d) : flatPlan(d)))
  return plan
}

/** the point farthest from all edges */
function pole(p: number[]): { x: number; z: number; r: number } {
  const c = boxAround(p, 0), best = { x: c.x, z: c.z, r: 0 }
  for (let i = -8; i <= 8; i++) for (let k = -8; k <= 8; k++) {
    const x = c.x + (c.a * i) / 9, z = c.z + (c.b * k) / 9
    if (!inside(p, x, z)) continue
    const r = edgeDistance(p, x, z) - 0.02 * Math.hypot(i, k)
    if (r > best.r) { best.x = x; best.z = z; best.r = r }
  }
  return best
}

function flatPlan(d: Design): RoofPlan {
  const { p, b } = d, r = new Rand(hash(d.seed, 501)), axis = mainAxis(p), heads: Head[] = [], items: RoofItem[] = [], pipes: Pipe[] = [], pergolas: Pergola[] = [], crates: Crate[] = []
  const y = d.deck, tall = b.floors > 9, flats = b.kind === 'tower' || b.kind === 'slab', ax = Math.cos(axis), az = Math.sin(axis)
  if (b.kind === 'kiosk' || d.area < 28) return { heads, items: d.area > 14 && r.chance(0.6) ? [{ name: 'ac_unit_big', ...at(pole(p)), y, heading: -axis, scale: 0.8 }] : [], pipes, pergolas, crates, axis }

  const fits = (h: Head): boolean => [[h.u0, h.d0], [h.u1, h.d0], [h.u0, h.d1], [h.u1, h.d1]].every(([u, e]) => {
    const x = h.ox + h.tx * u! - h.tz * e!, z = h.oz + h.tz * u! + h.tx * e!
    return inside(p, x, z)
  })
  const pale: RGB = r.chance(0.6) ? d.style.wall : [0.84, 0.82, 0.76]
  if (tall) {
    // the top floors stand back and are darker; on them the machines of the lifts
    const c = centre(p), q = inside(p, c[0], c[1]) && edgeDistance(p, c[0], c[1]) > 4.2 ? { x: c[0], z: c[1], r: edgeDistance(p, c[0], c[1]) } : pole(p)
    const o = boxAround(p, axis), top = r.next(), dark: RGB = top < 0.45 ? d.style.accent : d.style.wall
    let a = Math.min(q.r * 0.72, r.range(3.4, 4.6)), e = Math.min(q.r * 0.6, r.range(2.5, 3.3)), from = 0
    if (r.chance(0.62)) {
      const wide: Head = { ox: q.x, oz: q.z, tx: ax, tz: az, u0: -Math.min(o.a - 2.4, q.r * 1.5), u1: Math.min(o.a - 2.4, q.r * 1.5), d0: -Math.min(o.b - 2.2, q.r * 0.8), d1: Math.min(o.b - 2.2, q.r * 0.8), from: 0, high: 3.1, lift: true, paint: dark, windows: true }
      if (wide.u1 > 3 && wide.d1 > 2.6 && fits(wide)) { heads.push(wide); from = 3.1; a = Math.min(a, wide.u1 * 0.6); e = Math.min(e, wide.d1 * 0.65) }
    }
    heads.push({ ox: q.x, oz: q.z, tx: ax, tz: az, u0: -a, u1: a, d0: -e, d1: e, from, high: from + 3.2, lift: true, paint: d.style.wall, windows: false })
    if (a > 2) heads.push({ ox: q.x, oz: q.z, tx: ax, tz: az, u0: -a * 0.5, u1: a * 0.35, d0: -e * 0.7, d1: e * 0.6, from: from + 3.2, high: from + 5.2, lift: true, paint: d.style.wall, windows: false })
  } else {
    for (const s of d.stairs) {
      for (const deep of [5.6, 4.6, 3.6, 2.8]) {
        const h: Head = { ox: s.x, oz: s.z, tx: s.tx, tz: s.tz, u0: -1.6, u1: 1.6, d0: -deep, d1: -0.24, from: 0, high: r.pick([2.45, 2.45, 2.7, 3.1]), lift: false, paint: pale, windows: false }
        if (!fits({ ...h, d0: -deep - 0.8, d1: -0.3 })) continue
        heads.push(h); break
      }
    }
    const q = pole(p)
    if (!heads.length && (flats || b.kind === 'public') && b.floors > 1 && q.r > 2.6) heads.push({ ox: q.x, oz: q.z, tx: ax, tz: az, u0: -1.6, u1: 1.6, d0: -Math.min(2.4, q.r - 0.6), d1: Math.min(2.4, q.r - 0.6), from: 0, high: 2.45, lift: false, paint: pale, windows: false })
    // on some houses the uppermost flats have grown a room on the roof, with a terrace under beams
    if (flats && b.floors > 2 && r.chance(0.34)) for (let i = 0; i < 1 + r.int(2); i++) {
      const o = boxAround(p, axis), a = r.range(2.4, 4.2), e = Math.min(o.b - 1.6, r.range(1.8, 3)), u = r.range(-o.a + a + 1.4, o.a - a - 1.4), f = r.range(-1, 1) * Math.max(0, o.b - e - 1.4)
      const h: Head = { ox: o.x + ax * u - az * f, oz: o.z + az * u + ax * f, tx: ax, tz: az, u0: -a, u1: a, d0: -e, d1: e, from: 0, high: 2.75, lift: false, paint: r.chance(0.5) ? d.style.wall : [0.86, 0.84, 0.79], windows: true }
      const clear = heads.every((g) => Math.hypot(g.ox - g.tz * (g.d0 + g.d1) / 2 - h.ox, g.oz + g.tx * (g.d0 + g.d1) / 2 - h.oz) > a + 3)
      if (e < 1.4 || !fits({ ...h, u0: h.u0 - 0.6, u1: h.u1 + 0.6, d0: h.d0 - 0.6, d1: h.d1 + 0.6 }) || !clear) continue
      heads.push(h)
      const side = r.chance(0.5) ? 1 : -1, t = a + 1.9, x = h.ox + ax * t * side, z = h.oz + az * t * side
      if (r.chance(0.65) && inside(p, x + ax * 1.7 * side, z + az * 1.7 * side) && edgeDistance(p, x, z) > 1.9) pergolas.push({ x, z, tx: ax, tz: az, a: 1.7, b: Math.min(e, 1.9), wood: r.chance(0.5) })
    }
  }

  // ------------------------------------------------------------------ equipment
  const taken: { x: number; z: number; r: number }[] = []
  const free = (x: number, z: number, room: number): boolean => {
    if (!inside(p, x, z) || edgeDistance(p, x, z) < room + 0.45 || pergolas.some((q) => Math.hypot(q.x - x, q.z - z) < q.a + room)) return false
    for (const h of heads) {
      const dx = x - h.ox, dz = z - h.oz, u = dx * h.tx + dz * h.tz, e = -dx * h.tz + dz * h.tx
      if (u > h.u0 - room - 0.25 && u < h.u1 + room + 0.25 && e > h.d0 - room - 0.25 && e < h.d1 + room + 0.25) return false
    }
    return taken.every((t) => Math.hypot(t.x - x, t.z - z) > t.r + room)
  }
  const put = (name: string, x: number, z: number, heading: number, room: number, scale?: number): void => {
    items.push({ name, x, y, z, heading, ...(scale ? { scale } : {}) }); taken.push({ x, z, r: room })
  }
  const box = boxAround(p, axis)
  /** places on a grid along direction `h`, nearest to the stairs first: pipes are kept short */
  const grid = (h: number, across: number, along: number, room: number): { x: number; z: number; row: number }[] => {
    const fx = Math.sin(h), fz = Math.cos(h), out: { x: number; z: number; row: number; k: number }[] = [], R = Math.hypot(box.a, box.b), o = [r.range(0, across), r.range(0, along)]
    for (let i = -Math.ceil(R / across); i <= R / across; i++) for (let k = -Math.ceil(R / along); k <= R / along; k++) {
      const u = i * across + o[0]!, v = k * along + o[1]!, x = box.x + fz * u + fx * v, z = box.z - fx * u + fz * v
      if (!free(x, z, room)) continue
      const near = heads.length ? Math.min(...heads.map((q) => Math.hypot(q.ox - q.tz * (q.d0 + q.d1) / 2 - x, q.oz + q.tx * (q.d0 + q.d1) / 2 - z))) : 0
      out.push({ x, z, row: k, k: Math.floor(near / 5) * 3 + Math.abs(k) * 1.6 + r.range(0, 1.6) })
    }
    return out.sort((a, c) => a.k - c.k)
  }

  if (b.floors <= 9 && (flats || b.kind === 'villa')) {
    // all glass looks south; where the house is nearly in line with the sun, the rows follow the walls
    const off = nearSouth(axis), south = Math.abs(off) < 0.42 ? off : r.range(-0.05, 0.05)
    // 8 to 12 on a long house, 4 to 8 on a compact one, 1 or 2 on a villa
    const want = b.kind === 'villa' ? 1 + r.int(2) : Math.round(Math.min(13, Math.max(3, 2.5 + (b.floors * d.area) / 420)) * r.range(0.8, 1.2)), double = r.chance(0.2)
    const spots = grid(south, 2.28, 3.05, 1.12)
    let done = 0
    for (const s of spots) {
      if (done >= want || !taken.every((t) => Math.hypot(t.x - s.x, t.z - s.z) > 2.05) || r.chance(0.06)) continue
      const two = double && r.chance(0.6)
      put(two ? 'solar_heater_double' : 'solar_heater', s.x, s.z, south + r.range(-0.045, 0.045), 0.95, r.range(0.94, 1.04)); done++
      const h = heads.length ? heads.reduce((a, c) => (Math.hypot(a.ox - s.x, a.oz - s.z) < Math.hypot(c.ox - s.x, c.oz - s.z) ? a : c)) : null
      if (h) {
        // first along the row, then to the stairs, a hand's width from the next pipe
        const o = (done % 9) * 0.09, bx = s.x - Math.sin(south) * 1.25, bz = s.z - Math.cos(south) * 1.25
        const hx = h.ox - (h.tz * (h.d0 + h.d1)) / 2, hz = h.oz + (h.tx * (h.d0 + h.d1)) / 2
        const u = (hx - bx) * ax + (hz - bz) * az + o, mx = bx + ax * u, mz = bz + az * u
        if (inside(p, mx, mz)) pipes.push({ x0: bx, z0: bz, x1: mx, z1: mz, r: 0.028, dark: r.chance(0.35) }, { x0: mx, z0: mz, x1: hx + ax * o, z1: hz + az * o, r: 0.028, dark: r.chance(0.35) })
      }
    }
  }
  const spread = (name: string, n: number, room: number, heading: () => number, scale?: () => number): void => {
    for (let i = 0, tries = 0; i < n && tries < n * 14; tries++) {
      const x = box.x + ax * r.range(-box.a, box.a) - az * r.range(-box.b, box.b), z = box.z + az * r.range(-box.a, box.a) + ax * r.range(-box.b, box.b)
      if (free(x, z, room)) { put(name, x, z, heading(), room, scale?.()); i++ }
    }
  }
  const straight = (): number => -axis + (Math.PI / 2) * r.int(4)
  if (hall(b) && !tall && d.area > 220) {
    // every shop has its own machines, in a row over it, with a duct beside them; and light from above for what lies deep inside
    const n = d.sections, lit = d.area > 5000 || r.chance(0.4), rows = Math.min(6, Math.max(1, Math.round((2 * box.b) / 14))), place = (u: number, v: number): [number, number] => [box.x + ax * u - az * v, box.z + az * u + ax * v]
    for (let i = 0; i < n; i++) for (let row = 0; row < rows; row++) {
      const mid = -box.a + (2 * box.a * (i + 0.5)) / n, half = box.a / n, v = rows === 1 ? r.range(-0.55, 0.55) * box.b : -box.b + (2 * box.b * (row + r.range(0.3, 0.7))) / rows, many = 1 + r.int(Math.min(5, 1 + Math.round(d.area / n / rows / 70)))
      for (let k = 0; k < many; k++) { const [x, z] = place(mid + (k - (many - 1) / 2) * 1.75 + r.range(-0.1, 0.1), v); if (free(x, z, 0.72)) put('ac_unit_big', x, z, -axis + (r.chance(0.5) ? Math.PI : 0), 0.72, r.range(0.9, 1.25)) }
      for (const light of [false, lit]) {
        if (light ? r.chance(0.25) : !r.chance(0.55)) continue
        const along = r.chance(0.5), a = (light ? r.range(1.2, 2.6) : r.range(1.6, 4.5)), e = light ? r.range(0.7, 1) : 0.28, [x, z] = place(mid + r.range(-0.4, 0.4) * half, v + (v > 0 ? -1 : 1) * r.range(1.8, 4.5)), t = along ? axis : axis + Math.PI / 2, tx = Math.cos(t), tz = Math.sin(t)
        if (![-1, -0.5, 0, 0.5, 1].every((k) => free(x + tx * a * k, z + tz * a * k, e + 0.15))) continue
        crates.push({ x, z, tx, tz, a, b: e, high: light ? 0.45 : r.range(0.5, 0.75), light }); for (const k of [-0.8, -0.4, 0, 0.4, 0.8]) taken.push({ x: x + tx * a * k, z: z + tz * a * k, r: e })
      }
    }
  } else if (tall || b.kind === 'commercial' || b.kind === 'public') {
    const want = tall ? 5 + r.int(9) : Math.min(26, Math.round(d.area / (b.kind === 'public' ? 170 : 75)))
    for (const s of grid(-axis, 2.1, 1.7, 0.8)) { if (items.length >= want) break; if (r.chance(0.85) && free(s.x, s.z, 0.72)) put('ac_unit_big', s.x, s.z, -axis + (r.chance(0.5) ? Math.PI : 0), 0.72) }
  }
  if (tall) spread('water_tank', 2 + r.int(3), 1.0, straight)
  else if (b.kind === 'villa') { spread('ac_unit_big', 1 + r.int(3), 0.72, straight, () => r.range(0.8, 1.1)); if (r.chance(0.5)) spread('water_tank', 1, 0.8, straight) }
  else if (flats && d.style.mixed && r.chance(0.45)) spread('water_tank', 1 + r.int(3), 0.8, straight)
  spread('vent_pipe', Math.min(9, 2 + Math.round(d.area / 90)), 0.25, () => 0, () => r.range(0.8, 1.2))
  spread('satellite_dish', flats ? Math.min(7, 1 + Math.round(b.floors * r.range(0.2, 0.8))) : r.int(2), 0.4, () => 0.62 + r.range(-0.12, 0.12))
  spread('antenna', 1 + r.int(2), 0.3, straight)
  if (d.area > 130) spread('roof_hatch', 1, 0.6, straight)
  if (flats && !tall && d.style.mixed && r.chance(0.3)) spread('laundry_line', 1, 1.6, straight)
  for (const h of heads) if (h.high > 2 && r.chance(0.7)) {
    const u = r.range(h.u0 + 0.4, h.u1 - 0.4), e = r.range(h.d0 + 0.4, h.d1 - 0.4)
    if (!heads.some((q) => q !== h && q.high > h.high)) items.push({ name: r.chance(0.65) ? 'antenna' : 'satellite_dish', x: h.ox + h.tx * u - h.tz * e, z: h.oz + h.tz * u + h.tx * e, y: y + h.high, heading: 0.62 })
  }
  return { heads, items, pipes, pergolas, crates, axis }

  function at(q: { x: number; z: number }): { x: number; z: number } { return { x: q.x, z: q.z } }
}

/** the direction of the house's walls that is nearest to south, as a heading */
function nearSouth(axis: number): number {
  const q = Math.PI / 2
  return -(axis - Math.round(axis / q) * q)
}

// ---------------------------------------------------------------------------------------------- drawing

/** an inset outline, or null where the house is too narrow for it */
export function sound(p: number[], d: number): number[] | null {
  const q = inset(p, d), n = p.length
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n
    if ((p[j]! - p[i]!) * (q[j]! - q[i]!) + (p[j + 1]! - p[i + 1]!) * (q[j + 1]! - q[i + 1]!) <= 0) return null
  }
  return signedArea(q) > signedArea(p) * 0.3 ? q : null
}

export function roof(w: MeshWriter, d: Design, close: boolean): void {
  if (d.tiled) { tiledRoof(w, d, close); return }
  const { p, style: s } = d, plan = roofPlan(d), y = d.deck, top = d.b.h, n = p.length, c = Math.cos(plan.axis), k = Math.sin(plan.axis), o = boxAround(p, plan.axis)
  const lie = (x: number, h: number, z: number, dirt: number): number => w.add(x, h, z, 0, 1, 0, (x - o.x) * c + (z - o.z) * k, -(x - o.x) * k + (z - o.z) * c, dirt)
  w.dirt = 0; w.ao = 1; w.warm = 0

  // the shader paints every section of a long roof in its own way: it needs the half length and their number
  w.e2 = Math.min(1, o.a / 64); w.e3 = d.sections / 8
  const inner = sound(p, 0.2), edge = inner && sound(p, 0.95)
  const deck = (): void => { w.paint(MAT.deck, s.top, s.deck, d.seed) }
  deck()
  const floor = edge ?? inner ?? p, first = w.count
  for (let i = 0; i < n; i += 2) lie(floor[i]!, y, floor[i + 1]!, edge ? 0 : 0.35)
  const t = triangulate(floor)
  for (let i = 0; i < t.length; i += 3) w.tri(first + t[i]!, first + t[i + 1]!, first + t[i + 2]!)
  if (edge && inner) for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n
    w.ao = 0.8; const a = lie(inner[i]!, y, inner[i + 1]!, 1); lie(inner[j]!, y, inner[j + 1]!, 1); w.ao = 1
    lie(edge[j]!, y, edge[j + 1]!, 0); lie(edge[i]!, y, edge[i + 1]!, 0); w.quad(a)
  }
  w.e2 = 0; w.e3 = 0
  // low walls between the sections
  if (d.sections > 1 && edge) for (let i = 1; i < d.sections; i++) {
    const u = -o.a + (2 * o.a * i) / d.sections, f = new Frame(w, o.x + c * u, o.z + k * u, -k, c, y)
    let v0 = -o.b, v1 = o.b
    while (v0 < v1 && !inside(edge, o.x + c * u - k * v0, o.z + k * u + c * v0)) v0 += 0.3
    while (v1 > v0 && !inside(edge, o.x + c * u - k * v1, o.z + k * u + c * v1)) v1 -= 0.3
    const high = 0.22 + 0.5 * part(hash(d.seed, 40 + i), 0)
    if (v1 - v0 > 2) { w.paint(MAT.plaster, s.wall, 1, d.seed); w.dirt = 0.6; f.block(v0 - 0.7, v1 + 0.7, 0, high, -0.09, 0.09); w.paint(MAT.coping, s.trim); w.dirt = 0.3; f.top(v0 - 0.7, v1 + 0.7, -0.12, 0.12, high + 0.015); w.dirt = 0 }
  }
  if (inner) {
    // the wall round the roof, its inside usually painted like the roof
    const lip = inset(p, 0.235), out = inset(p, -0.035)
    for (let i = 0; i < n; i += 2) {
      const j = (i + 2) % n, l = Math.hypot(inner[j]! - inner[i]!, inner[j + 1]! - inner[i + 1]!), f = new Frame(w, inner[j]!, inner[j + 1]!, (inner[i]! - inner[j]!) / l, (inner[i + 1]! - inner[j + 1]!) / l)
      w.paint(MAT.plaster, s.deck === 0 ? [0.84, 0.83, 0.8] : s.wall, 1, d.seed); w.ao = 0.85; f.front(0, y, l, top - 0.05, 0, 0.8, 0.4); w.ao = 1
      if (close) { w.paint(MAT.deck, s.top, s.deck, d.seed); w.dirt = 0.7; f.front(0, y, l, y + 0.22, 0.012); w.dirt = 0 }
      w.paint(MAT.coping, s.trim, 0, d.seed)
      const a = lie(out[i]!, top, out[i + 1]!, 0.25); lie(out[j]!, top, out[j + 1]!, 0.25); lie(lip[j]!, top, lip[j + 1]!, 0.25); lie(lip[i]!, top, lip[i + 1]!, 0.25); w.quad(a)
      const m = Math.hypot(out[j]! - out[i]!, out[j + 1]! - out[i + 1]!)
      new Frame(w, out[i]!, out[i + 1]!, (out[j]! - out[i]!) / m, (out[j + 1]! - out[i + 1]!) / m).front(0, top - 0.09, m, top, 0, 0.6, 0.2)
      if (close) { const q = Math.hypot(lip[j]! - lip[i]!, lip[j + 1]! - lip[i + 1]!); new Frame(w, lip[j]!, lip[j + 1]!, (lip[i]! - lip[j]!) / q, (lip[i + 1]! - lip[j + 1]!) / q).front(0, top - 0.06, q, top, 0) }
    }
  }
  for (const h of plan.heads) head(w, d, h, close)
  crates(w, d)
  beams(w, d, plan, close)
  if (close) { clutter(w, d, plan); cables(w, d, plan) }
  if (close) for (const q of plan.pipes) pipe(w, q, y)
}

/** ducts, skylights and chimneys, the same in every form */
export function crates(w: MeshWriter, d: Design): void {
  for (const q of roofPlan(d).crates) {
    if (q.wall) w.paint(MAT.plaster, d.style.wall, 1, d.seed); else w.paint(MAT.metal, q.light ? [0.8, 0.85, 0.87] : [0.7, 0.71, 0.71]); w.dirt = q.light ? 0.1 : 0.35; w.warm = q.light ? 0 : 0.2
    new Frame(w, q.x, q.z, q.tx, q.tz, d.deck).block(-q.a, q.a, 0, q.high, -q.b, q.b)
  }
  w.dirt = 0; w.warm = 0
}

/** Black cables that run from the masts over the roof and down at its edge. */
function cables(w: MeshWriter, d: Design, plan: RoofPlan): void {
  const r = new Rand(hash(d.seed, 919))
  for (const q of plan.items) {
    if ((q.name !== 'antenna' && q.name !== 'satellite_dish') || r.chance(0.25)) continue
    let x = q.x, z = q.z, u = r.range(-1, 1), v = r.range(-1, 1)
    for (let i = 0; i < 7; i++) {
      // it lies in lazy bends, more or less along the house
      const l = r.range(0.9, 2.2), a = plan.axis + (u > 0 ? 0 : Math.PI) + v * 0.6 * Math.sin(i * 1.3 + v * 3), nx = x + Math.cos(a) * l, nz = z + Math.sin(a) * l
      if (!inside(d.p, nx, nz) || edgeDistance(d.p, nx, nz) < 0.25 || plan.heads.some((h) => { const e = (nx - h.ox) * h.tx + (nz - h.oz) * h.tz, g = -(nx - h.ox) * h.tz + (nz - h.oz) * h.tx; return e > h.u0 - 0.1 && e < h.u1 + 0.1 && g > h.d0 - 0.1 && g < h.d1 + 0.1 })) { u = -u; v = r.range(-1, 1); continue }
      const f = new Frame(w, x, z, (nx - x) / l, (nz - z) / l, d.deck)
      w.paint(MAT.metal, [0.16, 0.16, 0.17]); w.dirt = 0.2; f.top(-0.01, l + 0.01, -0.014, 0.014, 0.035); f.front(-0.01, 0, l + 0.01, 0.035, 0.014); f.back(-0.01, 0, l + 0.01, 0.035, -0.014)
      x = nx; z = nz
    }
  }
  w.dirt = 0
}

/** What people have left up there: crates, buckets, boards, an old chair. */
function clutter(w: MeshWriter, d: Design, plan: RoofPlan): void {
  const r = new Rand(hash(d.seed, 611)), o = boxAround(d.p, plan.axis), c = Math.cos(plan.axis), k = Math.sin(plan.axis)
  const paint: RGB[] = [[0.7, 0.69, 0.66], [0.6, 0.57, 0.5], [0.4, 0.4, 0.4], [0.8, 0.79, 0.76], [0.5, 0.52, 0.54], [0.66, 0.6, 0.52]]
  for (let i = 0; i < 4 + d.area / 45; i++) {
    const u = r.range(-o.a, o.a), v = r.range(-o.b, o.b), x = o.x + c * u - k * v, z = o.z + k * u + c * v, a = r.range(0.1, 0.45), b = r.range(0.08, 0.3), high = r.range(0.04, 0.34)
    if (!inside(d.p, x, z) || edgeDistance(d.p, x, z) < 0.4 || plan.items.some((q) => Math.hypot(q.x - x, q.z - z) < 1.3)) continue
    if (plan.heads.some((h) => { const dx = x - h.ox, dz = z - h.oz, e = dx * h.tx + dz * h.tz, f = -dx * h.tz + dz * h.tx; return e > h.u0 - 0.7 && e < h.u1 + 0.7 && f > h.d0 - 0.7 && f < h.d1 + 0.7 })) continue
    const t = plan.axis + (r.chance(0.6) ? 0 : r.range(-0.6, 0.6)), f = new Frame(w, x, z, Math.cos(t), Math.sin(t), d.deck)
    w.paint(MAT.metal, r.pick(paint), 0, i); w.dirt = 0.5; f.block(-a, a, 0, high, -b, b)
  }
  w.dirt = 0
}

/** the lid of a stair head is often whitened when the roof below is not */
export const lidOf = (d: Design, h: Head): RGB => (part(hash(d.seed, Math.round(h.ox * 7) + Math.round(h.oz * 13)), 0) < 0.55 ? [0.76, 0.75, 0.71] : d.style.top)

function head(w: MeshWriter, d: Design, h: Head, close: boolean): void {
  const f = new Frame(w, h.ox, h.oz, h.tx, h.tz, d.deck), s = d.style, v0 = h.from, v1 = h.high
  w.paint(MAT.plaster, h.paint, 1, d.seed); w.dirt = 0.4
  f.front(h.u0, v0, h.u1, v1, h.d1, 0.5, 0.5); f.back(h.u0, v0, h.u1, v1, h.d0); f.left(h.u0, h.d0, h.d1, v0, v1); f.right(h.u1, h.d0, h.d1, v0, v1)
  w.paint(MAT.deck, lidOf(d, h), s.deck === 2 ? 1 : s.deck, hash(d.seed, 3) & 0xffff); w.dirt = 0.3; f.top(h.u0 + 0.1, h.u1 - 0.1, h.d0 + 0.1, h.d1 - 0.1, v1 + 0.02)
  w.paint(MAT.coping, s.trim, 0, d.seed); w.dirt = 0.3
  // an edge all round, a little higher than the roof of the box
  const e = 0.12, o = 0.05, r = v1 + 0.14
  f.front(h.u0 - o, v1 - 0.06, h.u1 + o, r, h.d1 + o); f.back(h.u0 - o, v1 - 0.06, h.u1 + o, r, h.d0 - o); f.left(h.u0 - o, h.d0 - o, h.d1 + o, v1 - 0.06, r); f.right(h.u1 + o, h.d0 - o, h.d1 + o, v1 - 0.06, r)
  f.top(h.u0 - o, h.u1 + o, h.d1 - e, h.d1 + o, r); f.top(h.u0 - o, h.u1 + o, h.d0 - o, h.d0 + e, r); f.top(h.u0 - o, h.u0 + e, h.d0 + e, h.d1 - e, r); f.top(h.u1 - e, h.u1 + o, h.d0 + e, h.d1 - e, r)
  w.dirt = 0
  if (h.windows) {
    // big panes towards the terrace, smaller ones at the ends
    const n = Math.max(1, Math.round((h.u1 - h.u0 - 0.8) / 2.6)), step = (h.u1 - h.u0 - 0.8) / n
    for (let i = 0; i < n; i++) for (const back of [false, true]) {
      const a = h.u0 + 0.4 + i * step + 0.25, b = a + step - 0.5, g = hash(d.seed, i * 2 + (back ? 1 : 0) + 700), low = part(g, 0) < 0.5 ? v0 + 0.08 : v0 + 0.95
      w.paint(MAT.metal, s.frame)
      const e = back ? h.d0 - 0.015 : h.d1 + 0.015, face = (x0: number, y0: number, x1: number, y1: number, o: number): void => { if (back) f.back(x0, y0, x1, y1, e - o); else f.front(x0, y0, x1, y1, e + o) }
      face(a, low, b, v0 + 2.25, 0)
      if (part(g, 1) < 0.35) { w.paint(MAT.shutter, s.shutter, 0, g & 0xffff); face(a + 0.06, low + 0.06, b - 0.06, v0 + 2.19, 0.01) }
      else { w.paint(MAT.glass, [0.5, 0.5, 0.5], 4, g & 0xffff); face(a + 0.06, low + 0.06, b - 0.06, v0 + 2.19, 0.01) }
    }
  }
  if (!close || h.from > 0 || h.windows) return
  const seed = hash(d.seed, 9), side = part(seed, 0) < 0.5, z = h.d0 + (h.d1 - h.d0) * 0.3
  if (h.d1 - h.d0 > 2) {
    // the door to the roof
    w.paint(MAT.door, part(seed, 1) < 0.5 ? [0.45, 0.47, 0.48] : [0.6, 0.55, 0.45]); w.dirt = 0.4
    if (side) { f.left(h.u0 - 0.02, z, z + 0.95, 0.12, 2.1); w.paint(MAT.metal, [0.6, 0.6, 0.6]); f.left(h.u0 - 0.03, z - 0.05, z, 0.12, 2.15); f.left(h.u0 - 0.03, z + 0.95, z + 1, 0.12, 2.15) }
    else { f.right(h.u1 + 0.02, z, z + 0.95, 0.12, 2.1); w.paint(MAT.metal, [0.6, 0.6, 0.6]); f.right(h.u1 + 0.03, z - 0.05, z, 0.12, 2.15); f.right(h.u1 + 0.03, z + 0.95, z + 1, 0.12, 2.15) }
    w.paint(MAT.concrete, [0.6, 0.59, 0.56]); f.top(side ? h.u0 - 0.9 : h.u1, side ? h.u0 : h.u1 + 0.9, z - 0.1, z + 1.05, 0.1)
    w.paint(MAT.louver, [0.62, 0.62, 0.6]); f.back(-0.4, v1 - 0.75, 0.4, v1 - 0.3, h.d0 - 0.015)
    w.dirt = 0
  }
}

function pipe(w: MeshWriter, q: Pipe, y: number): void {
  const l = Math.hypot(q.x1 - q.x0, q.z1 - q.z0)
  if (l < 0.3) return
  const f = new Frame(w, q.x0, q.z0, (q.x1 - q.x0) / l, (q.z1 - q.z0) / l, y), r = q.r
  w.paint(MAT.metal, q.dark ? [0.2, 0.2, 0.21] : [0.78, 0.78, 0.76]); w.warm = 0.35; w.dirt = 0.4
  f.front(0, 0.05, l, 0.05 + r * 2, r); f.back(0, 0.05, l, 0.05 + r * 2, -r); f.top(0, l, -r, r, 0.05 + r * 2)
  w.warm = 0; w.dirt = 0
}

// ---------------------------------------------------------------------------------------------- red tiled roofs

export interface Rect { x: number; z: number; a: number; b: number }

/** The largest rectangles along the walls that together cover the house; they may overlap: the roofs then meet in valleys by themselves. */
export function rectangles(p: number[], angle: number): Rect[] | null {
  const c = Math.cos(angle), s = Math.sin(angle), us: number[] = [], vs: number[] = []
  const snap = (list: number[], v: number): void => { if (!list.some((q) => Math.abs(q - v) < 0.6)) list.push(v) }
  for (let i = 0; i < p.length; i += 2) { snap(us, p[i]! * c + p[i + 1]! * s); snap(vs, -p[i]! * s + p[i + 1]! * c) }
  us.sort((x, y) => x - y); vs.sort((x, y) => x - y)
  if (us.length > 9 || vs.length > 9) return null
  const full = (i: number, k: number): boolean => { const u = (us[i]! + us[i + 1]!) / 2, v = (vs[k]! + vs[k + 1]!) / 2; return inside(p, u * c - v * s, u * s + v * c) }
  const cell = us.slice(1).map((_, i) => vs.slice(1).map((__, k) => full(i, k)))
  const open = new Set<string>(), all: { i0: number; i1: number; k0: number; k1: number; area: number }[] = []
  cell.forEach((col, i) => col.forEach((yes, k) => { if (yes) open.add(`${i},${k}`) }))
  for (let i0 = 0; i0 < cell.length; i0++) for (let k0 = 0; k0 < vs.length - 1; k0++) for (let i1 = i0; i1 < cell.length; i1++) for (let k1 = k0; k1 < vs.length - 1; k1++) {
    let ok = true
    for (let i = i0; i <= i1 && ok; i++) for (let k = k0; k <= k1 && ok; k++) ok = cell[i]![k]!
    if (ok) all.push({ i0, i1, k0, k1, area: (us[i1 + 1]! - us[i0]!) * (vs[k1 + 1]! - vs[k0]!) })
  }
  all.sort((x, y) => y.area - x.area)
  const out: Rect[] = []
  let covered = 0
  for (const q of all) {
    if (!open.size) break
    let fresh = false
    for (let i = q.i0; i <= q.i1; i++) for (let k = q.k0; k <= q.k1; k++) if (open.delete(`${i},${k}`)) { fresh = true; covered += (us[i + 1]! - us[i]!) * (vs[k + 1]! - vs[k]!) }
    if (!fresh) continue
    const u = (us[q.i0]! + us[q.i1 + 1]!) / 2, v = (vs[q.k0]! + vs[q.k1 + 1]!) / 2
    out.push({ x: u * c - v * s, z: u * s + v * c, a: (us[q.i1 + 1]! - us[q.i0]!) / 2, b: (vs[q.k1 + 1]! - vs[q.k0]!) / 2 })
  }
  return Math.abs(covered / signedArea(p) - 1) < 0.12 && out.length <= 6 ? out : null
}

/** hip: slopes on all sides, gable: two slopes between upright ends, flat: a terrace */
interface Part extends Rect { kind: 'hip' | 'gable' | 'flat' }

/**
 * The parts of a tiled roof. A large square house is really two or more villas wall to wall: each has its own hips, with a valley between them, and most
 * have given one end to a terrace.
 */
export function tiledParts(p: number[], seed: number): { rects: Part[]; axis: number } {
  const axis = mainAxis(p), r = new Rand(hash(seed, 303)), pitched = r.chance(0.3) ? 'gable' : 'hip', rects: Part[] = []
  for (const [i, q] of (rectangles(p, axis) ?? [boxAround(p, axis)]).entries()) {
    if (i > 0 && r.chance(0.5)) { rects.push({ ...q, kind: 'flat' }); continue }
    // u along the longer side
    const along = q.a >= q.b, t = along ? axis : axis + Math.PI / 2, c = Math.cos(t), s = Math.sin(t), long = Math.max(q.a, q.b), deep = Math.min(q.a, q.b), n = deep > 5.4 ? Math.max(long > 7.5 ? 2 : 1, Math.round(long / (deep * 1.25))) : Math.max(1, Math.round(long / 9))
    const part = (u: number, v: number, a: number, b: number, kind: Part['kind']): Part => ({ x: q.x + c * u - s * v, z: q.z + s * u + c * v, a: along ? a : b, b: along ? b : a, kind })
    let end = r.chance(0.5) ? 1 : -1
    for (let k = 0; k < n; k++, end = r.chance(0.7) ? -end : end) {
      const half = long / n, mid = -long + half * (2 * k + 1)
      if (n === 1 && long > 5 && r.chance(0.55)) { const cut = long * r.range(0.24, 0.42); rects.push(part(-end * cut, 0, long - cut, deep, pitched), part(end * (long - cut), 0, cut, deep, 'flat')) }
      else if (n > 1 && deep > 4.6 && r.chance(0.75)) { const cut = deep * r.range(0.2, 0.36); rects.push(part(mid, -end * cut, half, deep - cut, r.chance(0.8) ? 'hip' : 'gable'), part(mid, end * (deep - cut), half, cut, 'flat')) }
      else rects.push(part(mid, 0, half, deep, pitched))
    }
  }
  return { rects, axis }
}

/** the point of a pitched part that looks south, a little under half way up; its height over the eaves */
export function southSlope(q: Rect, axis: number, aside: number): { x: number; z: number; y: number; heading: number } {
  const turn = nearSouth(axis), sx = Math.sin(turn), sz = Math.cos(turn), along = Math.abs(sx * Math.cos(axis) + sz * Math.sin(axis)) > 0.7, e = Math.min(q.a, q.b) + 0.45, reach = (along ? q.a : q.b) + 0.45 - e * 0.55, o = aside * (along ? q.b : q.a) * 0.4
  return { x: q.x + sx * reach + sz * o, z: q.z + sz * reach - sx * o, y: e * 0.55 * SLOPE, heading: turn }
}

function tiledPlan(d: Design): RoofPlan {
  const { rects, axis } = tiledParts(d.p, d.seed), r = new Rand(hash(d.seed, 77)), items: RoofItem[] = [], pergolas: Pergola[] = [], crates: Crate[] = [], south = nearSouth(axis)
  for (const q of rects) {
    const wide = Math.min(q.a, q.b)
    if (q.kind === 'flat') {
      if (q.a * q.b > 3 && r.chance(0.5)) items.push({ name: 'solar_heater', x: q.x + r.range(-0.4, 0.4), z: q.z + r.range(-0.4, 0.4), y: d.deck, heading: south })
      else if (wide > 1.6 && r.chance(0.5)) pergolas.push({ x: q.x, z: q.z, tx: Math.cos(axis), tz: Math.sin(axis), a: q.a - 0.35, b: q.b - 0.35, wood: r.chance(0.5) })
      continue
    }
    if (q.a * q.b > 9 && r.chance(0.72)) { const o = southSlope(q, axis, r.range(-1, 1)); items.push({ name: 'solar_heater', x: o.x, z: o.z, y: d.deck + o.y - 0.3, heading: o.heading }) }
    // a chimney near the ridge, plastered like the house
    if (wide > 2.5 && r.chance(0.6)) { const u = r.range(-0.5, 0.5), v = r.range(0.15, 0.4) * (r.chance(0.5) ? 1 : -1), c = Math.cos(axis), s = Math.sin(axis); crates.push({ x: q.x + c * q.a * u - s * q.b * v, z: q.z + s * q.a * u + c * q.b * v, tx: c, tz: s, a: 0.3, b: 0.24, high: (wide + 0.45) * SLOPE + r.range(0.3, 0.8), light: false, wall: true }) }
    if (r.chance(0.35)) items.push({ name: 'satellite_dish', x: q.x - Math.cos(axis) * q.a * 0.3, z: q.z - Math.sin(axis) * q.a * 0.3, y: d.deck + wide * SLOPE * 0.9, heading: 0.6 })
  }
  return { heads: [], items, pipes: [], pergolas, crates, axis }
}

export const SLOPE = 0.52
/** from pale orange to dark brown, as they come out of thirty years of sun; in the shader each roof gets its own patches */

function tiledRoof(w: MeshWriter, d: Design, close: boolean): void {
  const { rects, axis } = tiledParts(d.p, d.seed), eave = 0.45, y0 = d.deck, s = d.style, plan = roofPlan(d)
  const red = d.style.top
  for (const q of rects) {
    // u along the longer side
    const long = q.a >= q.b, ang = long ? axis : axis + Math.PI / 2, half = Math.max(q.a, q.b), deep = Math.min(q.a, q.b)
    const f = new Frame(w, q.x, q.z, Math.cos(ang), Math.sin(ang), y0)
    if (q.kind === 'flat') {
      w.paint(MAT.deck, [0.75, 0.73, 0.69], (d.seed >>> 12) % 3 === 0 ? 3 : 0, d.seed); w.dirt = 0.15; w.ao = 1; f.top(-half + 0.1, half - 0.1, -deep + 0.1, deep - 0.1, 0.02)
      w.paint(MAT.plaster, s.wall, 1, d.seed); w.dirt = 0.5
      for (const [u0, u1, d0, d1] of [[-half, half, deep - 0.18, deep], [-half, half, -deep, -deep + 0.18], [-half, -half + 0.18, -deep + 0.18, deep - 0.18], [half - 0.18, half, -deep + 0.18, deep - 0.18]] as const) f.block(u0, u1, 0, 0.88, d0, d1)
      w.paint(MAT.coping, s.trim); w.dirt = 0.2
      for (const [u0, u1, d0, d1] of [[-half, half, deep - 0.2, deep + 0.03], [-half, half, -deep - 0.03, -deep + 0.2], [-half - 0.03, -half + 0.2, -deep, deep], [half - 0.2, half + 0.03, -deep, deep]] as const) f.top(u0, u1, d0, d1, 0.9)
      w.dirt = 0
      continue
    }
    const a = half + (q.kind === 'gable' ? 0.25 : eave), b = deep + eave, h = b * SLOPE, ridge = q.kind === 'gable' ? a : a - b
    w.dirt = 0.2
    w.paint(MAT.tiles, red, 0, d.seed)
    slope(f, [-a, 0, b], [a, 0, b], [ridge, h, 0], [-ridge, h, 0])
    slope(f, [a, 0, -b], [-a, 0, -b], [-ridge, h, 0], [ridge, h, 0])
    if (q.kind === 'hip') { slope(f, [a, 0, b], [a, 0, -b], [ridge, h, 0]); slope(f, [-a, 0, -b], [-a, 0, b], [-ridge, h, 0]) }
    else {
      // upright ends under the ridge
      w.paint(MAT.plaster, s.wall, 0, d.seed); w.dirt = 0.4
      for (const k of [1, -1]) {
        const x = half * k, i = w.add(f.x(x, k * deep), y0, f.z(x, k * deep), f.tx * k, 0, f.tz * k, 0, 0); w.add(f.x(x, -k * deep), y0, f.z(x, -k * deep), f.tx * k, 0, f.tz * k, 2 * deep, 0); w.add(f.x(x, 0), y0 + deep * SLOPE + 0.2, f.z(x, 0), f.tx * k, 0, f.tz * k, deep, deep * SLOPE)
        w.tri(i, i + 1, i + 2)
      }
      w.dirt = 0.2
    }
    // the board and the gutter along the eaves
    w.paint(MAT.metal, [0.85, 0.83, 0.78])
    f.front(-a, -0.2, a, 0.02, b); f.back(-a, -0.2, a, 0.02, -b)
    if (q.kind === 'hip') { f.left(-a, -b, b, -0.2, 0.02); f.right(a, -b, b, -0.2, 0.02) }
    w.ao = 0.5; w.paint(MAT.wood, [0.6, 0.5, 0.4]); f.under(-a, a, -b, b, -0.02); w.ao = 1
    if (close) {
      w.paint(MAT.tiles, [red[0] * 0.95, red[1] * 0.95, red[2] * 0.95], 1, d.seed)
      ridgeCap(f, [-ridge, h, 0], [ridge, h, 0])
      if (q.kind === 'hip') for (const [x, z, k] of [[-a, b, -ridge], [a, b, ridge], [a, -b, ridge], [-a, -b, -ridge]] as const) ridgeCap(f, [x, 0, z], [k, h, 0])
    }
  }
  w.dirt = 0
  beams(w, d, plan, close); crates(w, d)
}

function beams(w: MeshWriter, d: Design, plan: RoofPlan, close: boolean): void {
  for (const q of plan.pergolas) {
    const f = new Frame(w, q.x, q.z, q.tx, q.tz, d.deck), n = close ? 9 : 5
    w.paint(MAT.floor, [0.72, 0.62, 0.5], 0, d.seed & 0xffff); f.top(-q.a, q.a, -q.b, q.b, 0.03)
    pergola(f, -q.a, q.a, -q.b, q.b, 2.5, n, q.wood)
  }
}
/** beams on four posts */
export function pergola(f: Frame, u0: number, u1: number, d0: number, d1: number, high: number, n: number, wood: boolean): void {
  f.w.paint(MAT.wood, wood ? [0.52, 0.4, 0.28] : [0.88, 0.87, 0.84])
  for (let i = 0; i < n; i++) { const u = u0 + ((u1 - u0) * i) / (n - 1), t = n > 6 ? 0.05 : 0.09; f.front(u - t, high - 0.18, u + t, high, d1); f.top(u - t, u + t, d0, d1, high); f.right(u + t, d0, d1, high - 0.18, high); f.left(u - t, d0, d1, high - 0.18, high) }
  for (const [u, e] of [[u0, d1 - 0.1], [u1, d1 - 0.1], [u0, d0 + 0.1], [u1, d0 + 0.1]] as const) f.block(u - 0.06, u + 0.06, 0, high - 0.18, e - 0.06, e + 0.06)
}

/** The yard of a villa: walls with a gate, a paved place by the house, sometimes a pool or a roof of beams. */
export function yard(w: MeshWriter, d: Design, level: 'near' | 'far' | 'shadow'): void {
  const g = d.garden
  if (!g) return
  const r = new Rand(hash(d.seed, 808)), f = new Frame(w, g.x, g.z, Math.cos(g.axis), Math.sin(g.axis), 0.14), t = 0.1, h = g.high, s = d.style, stone = r.chance(0.4)
  const hedge = r.chance(0.35)
  w.dirt = 0.5; w.ao = 1
  const piece = (u0: number, u1: number, d0: number, d1: number): void => {
    if (u1 - u0 < 0.1 || d1 - d0 < 0.1) return
    w.paint(stone ? MAT.stone : MAT.plaster, stone ? s.stone : s.wall, 0, d.seed)
    if (level === 'far') { f.front(u0, 0, u1, h, d1); f.back(u0, 0, u1, h, d0); f.left(u0, d0, d1, 0, h); f.right(u1, d0, d1, 0, h) } else f.block(u0, u1, 0, h, d0, d1)
    w.paint(MAT.coping, s.trim); f.top(u0 - 0.02, u1 + 0.02, d0 - 0.02, d1 + 0.02, h + 0.02)
    if (!hedge || level === 'shadow' || Math.max(u1 - u0, d1 - d0) < 1) return
    // a hedge on the inner side of the wall
    const e = 0.55, lower = (a0: number, a1: number): [number, number] => (a0 < 0 ? [a1, a1 + e] : [a0 - e, a0])
    w.paint(MAT.plant, [0.24, 0.32, 0.16], 0, d.seed & 0xffff); w.dirt = 0
    if (u1 - u0 > d1 - d0) f.block(u0 + 0.25, u1 - 0.25, 0, h + 0.45, ...lower(d0, d1)); else f.block(...lower(u0, u1), 0, h + 0.45, d0 + 0.25, d1 - 0.25)
    w.dirt = 0.5
  }
  const gate = r.range(0.25, 0.6), wide = r.chance(0.5) ? 3.1 : 1.2
  const run = (k: number, a0: number, a1: number, draw: (x0: number, x1: number) => void): void => {
    if (!g.walls[k]) return
    if (k !== g.street) { draw(a0, a1); return }
    const m = a0 + (a1 - a0) * gate; draw(a0, m); draw(m + wide, a1)
    if (level !== 'shadow') { w.paint(MAT.metal, [0.4, 0.42, 0.43]) }
  }
  run(2, g.u0, g.u1, (a, b) => piece(a, b, g.v0 - t, g.v0 + t)); run(3, g.u0, g.u1, (a, b) => piece(a, b, g.v1 - t, g.v1 + t))
  // the frame's d axis runs against v for these two: draw them as short thick pieces
  run(0, g.v0, g.v1, (a, b) => piece(g.u0 - t, g.u0 + t, a, b)); run(1, g.v0, g.v1, (a, b) => piece(g.u1 - t, g.u1 + t, a, b))
  if (level === 'shadow') { w.dirt = 0; return }
  w.dirt = 0
  // the widest side is where people sit
  const room = [-g.a - g.u0, g.u1 - g.a, -g.b - g.v0, g.v1 - g.b], best = room.indexOf(Math.max(...room)), space = room[best]!
  if (space > 2.2) {
    const deep = Math.min(space - 0.4, 3.4), side = best < 2, reach = side ? g.b * 0.7 : g.a * 0.7, sign = best % 2 ? 1 : -1, near = side ? g.a : g.b
    const span = (a0: number, a1: number): [number, number] => (sign > 0 ? [near + a0, near + a1] : [-near - a1, -near - a0])
    const [p0, p1] = span(0, deep)
    w.paint(MAT.floor, r.chance(0.5) ? [0.72, 0.6, 0.47] : [0.76, 0.74, 0.69], 0, d.seed & 0xffff)
    if (side) f.top(p0, p1, -reach, reach, 0.03); else f.top(-reach, reach, p0, p1, 0.03)
    if (r.chance(0.5)) { const [q0, q1] = span(0.05, Math.min(deep - 0.2, 2.9)); if (side) pergola(f, q0, q1, -reach * 0.8, reach * 0.4, 2.6, level === 'near' ? 8 : 4, r.chance(0.5)); else pergola(f, -reach * 0.8, reach * 0.4, q0, q1, 2.6, level === 'near' ? 8 : 4, r.chance(0.5)) }
    if (space > 5.4 && r.chance(0.4)) {
      const [q0, q1] = span(space - 3.6, space - 0.8), l = Math.min(reach, 3.6)
      w.paint(MAT.coping, [0.8, 0.78, 0.72]); if (side) f.top(q0 - 0.35, q1 + 0.35, -l - 0.35, l + 0.35, 0.05); else f.top(-l - 0.35, l + 0.35, q0 - 0.35, q1 + 0.35, 0.05)
      w.paint(MAT.pool, [0.3, 0.7, 0.75]); if (side) f.top(q0, q1, -l, l, 0.07); else f.top(-l, l, q0, q1, 0.07)
    }
  }
}

type P3 = readonly [u: number, v: number, d: number]
/** a face of the roof with u along the eaves and v up the slope */
export function slope(f: Frame, ...q: P3[]): void {
  const w = f.w, pt = q.map((c) => [f.x(c[0], c[2]), f.y + c[1], f.z(c[0], c[2])] as const), [a, b] = pt as [P3, P3], c = pt[2]!
  let ux = b[0] - a[0], uz = b[2] - a[2]
  const l = Math.hypot(ux, uz); ux /= l; uz /= l
  const e = [c[0] - b[0], c[1] - b[1], c[2] - b[2]] as const
  let nx = -uz * e[1], ny = uz * e[0] - ux * e[2], nz = ux * e[1]
  const m = Math.hypot(nx, ny, nz) * Math.sign(ny || 1); nx /= m; ny /= m; nz /= m
  // up the slope: normal x along
  const vx = ny * uz, vy = nz * ux - nx * uz, vz = -ny * ux, up = Math.sign(vy) || 1
  const i = w.count
  for (const s of pt) {
    const dx = s[0] - a[0], dy = s[1] - a[1], dz = s[2] - a[2]
    w.add(s[0], s[1], s[2], nx, ny, nz, dx * ux + dz * uz, (dx * vx + dy * vy + dz * vz) * up)
  }
  w.tri(i, i + 1, i + 2); if (pt.length === 4) w.tri(i, i + 2, i + 3)
}

function ridgeCap(f: Frame, a: P3, b: P3): void {
  const w = f.w, ax = f.x(a[0], a[2]), az = f.z(a[0], a[2]), bx = f.x(b[0], b[2]), bz = f.z(b[0], b[2]), l = Math.hypot(bx - ax, bz - az)
  if (l < 0.2) return
  const tx = (bx - ax) / l, tz = (bz - az) / l, r = 0.13, y0 = f.y + a[1], y1 = f.y + b[1], long = Math.hypot(l, y1 - y0)
  for (const k of [1, -1]) {
    const nx = -tz * k * 0.7, nz = tx * k * 0.7
    const i = w.add(ax - tz * k * r, y0 - 0.03, az + tx * k * r, nx, 0.7, nz, 0, 0); w.add(bx - tz * k * r, y1 - 0.03, bz + tx * k * r, nx, 0.7, nz, long, 0)
    w.add(bx, y1 + 0.09, bz, nx, 0.7, nz, long, 0.15); w.add(ax, y0 + 0.09, az, nx, 0.7, nz, 0, 0.15)
    if (k > 0) w.quad(i); else { w.tri(i, i + 2, i + 1); w.tri(i, i + 3, i + 2) }
  }
}
