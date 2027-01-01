/**
 * The same house with fewer triangles. `simple`: flat walls whose windows are drawn by the shader, plain boxes for balconies, for the middle
 * distance. `wide`: balconies drawn as well, for a whole district. `caster`: only what throws a shadow, never seen itself. `things`: what stands
 * on the roof, a few faces each.
 */
import type { Building } from '../../contracts.ts'
import { blindOf, flatOf, flatPaint, habitsOf, hasMachine, isClosed, K, type Column, type Design, type Style, type Wall } from './design.ts'
import { Frame, MAT, type MeshWriter, type RGB } from './mesh.ts'
import { boxAround, clean, mainAxis, triangulate } from './poly.ts'
import { hash, part } from './rand.ts'
import { crates, lidOf, roof, roofPlan, sound, yard } from './roof.ts'
import { drawTower, pool } from './towers.ts'

const TILE: RGB = [0.72, 0.67, 0.58]
/** the front of a balcony from far away: glass and bars let some of the shade behind them through */
const parapet = (s: Style): RGB => (s.rail === 'solid' ? s.front : (s.front.map((v, i) => v + ((s.rail === 'glass' ? s.railColour : ([0.5, 0.49, 0.47] as const))[i]! - v) * (s.rail === 'half' ? 0.12 : 0.2)) as unknown as RGB))

export function simple(w: MeshWriter, d: Design): void {
  const s = d.style, floors = d.b.floors
  w.grime = s.grime
  if (d.tower) { drawTower(w, d, 0, floors, false); pool(w, d.tower, d.deck) }
  if (!d.tower?.glass) for (const wall of d.walls) {
    const f = new Frame(w, wall.ox, wall.oz, wall.tx, wall.tz), L = wall.length
    w.dirt = 0; w.ao = 1; w.warm = 0; w.e2 = 0; w.e3 = 0
    if (!d.tiled) { paint(w, d, floors, false); f.front(0, d.deck, L, d.b.h - 0.05, 0, 0.35, 0.75) }
    if (wall.hidden) { paint(w, d, floors, false); f.front(0, -0.3, L, d.deck, 0, 0.3, 0.3); continue }
    runs(wall.low, (a, b) => strip(f, d, a, b, 0, 1))
    if (floors > 1) {
      const stone = Math.min(s.stoneFloors, floors)
      runs(wall.up, (a, b) => { if (stone > 1) strip(f, d, a, b, 1, stone); if (stone < floors) strip(f, d, a, b, Math.max(1, stone), floors) })
    }
    for (let k = 1; k <= floors; k++) balconies(f, d, wall, k)
    for (const c of wall.up) for (let k = 1; k < floors; k++) extras(f, d, c, k)
  }
  roof(w, d, false); yard(w, d, 'near')
}

function paint(w: MeshWriter, d: Design, floor: number, accent: boolean): void {
  const s = d.style, [m, c] = d.b.kind === 'industrial' ? [MAT.sheet, s.wall] : floor < s.stoneFloors ? [MAT.stone, accent && s.stoneFloors === 99 ? s.accent : s.stone] : [d.b.colour === 7 ? MAT.concrete : MAT.plaster, accent ? s.accent : s.wall]
  w.paint(m as number, c as RGB, 0, d.seed)
}

/** blank columns side by side are one piece */
function runs(cols: Column[], draw: (first: Column, last: Column) => void): void {
  for (let i = 0; i < cols.length; i++) {
    let k = i
    while (!cols[i]!.hole && cols[i]!.kind === K.blank && k + 1 < cols.length && cols[k + 1]!.kind === K.blank && cols[k + 1]!.accent === cols[i]!.accent) k++
    draw(cols[i]!, cols[k]!); i = k
  }
}

/** Floors `from` to `to` of a column. The shader finds the floor and the opening by itself: uv.y counts floors, aExt is the opening. */
function strip(f: Frame, d: Design, a: Column, b: Column, from: number, to: number, drawn = false): void {
  const w = f.w, s = d.style, y0 = from === 0 ? -0.3 : d.base + from * d.rise, y1 = d.base + to * d.rise, wide = b.u1 - a.u0
  f.y = 0
  const hole = a.hole ?? (a.kind === K.open ? ([0.36, 0, wide, d.rise - 0.5] as const) : null)
  if (!hole && !s.band) { paint(w, d, from, a.accent); f.front(a.u0, y0, b.u1, y1, 0, 0.12, 0.12); return }
  const stone = from < s.stoneFloors, skin = d.b.kind === 'industrial' ? 3 : stone ? 1 : d.b.colour === 7 ? 2 : 0
  const base = drawn && a.kind === K.balcony ? parapet(s) : stone ? (a.accent && s.stoneFloors === 99 ? s.accent : s.stone) : a.accent ? s.accent : s.wall
  const light = s.trim[0] + s.trim[1] + s.trim[2] - (s.wall[0] + s.wall[1] + s.wall[2])
  const band = !s.band || stone || a.kind === K.balcony ? 0 : light > -0.05 ? 1 : light > -0.45 ? 3 : 2
  // 12: a balcony that is only drawn
  w.paint(MAT.facade, base, (drawn && a.kind === K.balcony ? 12 : a.kind) | (band << 4) | (skin << 6), a.seed)
  // the shader needs the width of the column, and beside uv.x the habits of the house: whole numbers, and half a one across the column
  const grime = w.grime, step = habitsOf(s) - 128
  w.grime = 1; w.dirt = Math.min(1, wide / 8)
  if (hole) { w.ao = hole[0] / wide; w.warm = hole[1] / d.rise; w.e2 = hole[2] / wide; w.e3 = hole[3] / d.rise } else { w.ao = 0; w.warm = 0; w.e2 = 0; w.e3 = 0 }
  const i = w.count, v0 = from === 0 ? (y0 - d.base) / d.rise : from
  const p = (u: number, y: number, s0: number, t: number): number => w.add(f.x(u, 0), y, f.z(u, 0), f.nx, 0, f.nz, s0, t)
  p(a.u0, y0, step, v0); p(b.u1, y0, step + 0.5, v0); p(b.u1, y1, step + 0.5, to); p(a.u0, y1, step, to)
  w.quad(i)
  w.ao = 1; w.warm = 0; w.e2 = 0; w.e3 = 0; w.dirt = 0; w.grime = grime
}

function balconies(f: Frame, d: Design, wall: Wall, k: number): void {
  const w = f.w, s = d.style, D = s.balcony, top = k === d.b.floors, cols = wall.up
  f.y = d.base + k * d.rise
  for (let c = 0; c < cols.length; c++) {
    if (cols[c]!.kind !== K.balcony) continue
    let e = c
    while (e + 1 < cols.length && cols[e + 1]!.kind === K.balcony) e++
    const openL = c === 0 && wall.wrap[0], openR = e === cols.length - 1 && wall.wrap[1]
    const u0 = cols[c]!.u0 + (openL ? 0 : 0.06), u1 = cols[e]!.u1 - (openR ? 0 : 0.06), r1 = openR ? u1 + D : u1, r0 = openL ? u0 - D : u0
    if (top) { w.paint(MAT.plaster, s.trim, 0, d.seed); f.front(r0, -0.2, r1, 0.02, D); f.top(u0, r1, 0, D, 0.02); if (!openL) f.left(u0, 0, D, -0.2, 0.02); if (!openR) f.right(u1, 0, D, -0.2, 0.02); c = e; continue }
    w.paint(MAT.floor, TILE, 0, cols[c]!.seed); w.ao = 0.6; f.top(u0, r1, 0, D, 0); w.ao = 1
    for (let q = c, last = c; q <= e; q = last + 1) {
      last = q < e && cols[q + 1]!.seed & 1 ? q + 1 : q
      const v0 = q === c ? r0 : cols[q]!.u0, v1 = last === e ? r1 : cols[last]!.u1, h = flatOf(cols[q]!.seed, k)
      const closed = isClosed(d, h), kind = closed ? 'solid' : s.rail
      const body = kind === 'solid' ? 1.01 : kind === 'half' ? 0.5 : 0.08
      const sides = [q === c && !openL, last === e && !openR] as const
      w.paint(d.b.colour === 7 ? MAT.concrete : MAT.plaster, flatPaint(s, s.front, cols[q]!.seed, k, true), 0, d.seed)
      f.front(v0, -0.2, v1, body, D, 0.35, 0.5)
      if (sides[0]) f.left(v0, 0, D, -0.2, body)
      if (sides[1]) f.right(v1, 0, D, -0.2, body)
      if (q > c) f.top(v0 - 0.06, v0 + 0.06, 0, D, body + 0.4)
      w.paint(MAT.coping, s.trim); w.dirt = 0.3; f.top(v0, v1, D - 0.13, D + 0.02, body)
      if (sides[0]) f.top(v0, v0 + 0.13, 0, D - 0.13, body)
      if (sides[1]) f.top(v1 - 0.13, v1, 0, D - 0.13, body)
      w.dirt = 0; w.ao = 0.7; w.paint(MAT.plaster, s.wall, 0, d.seed); f.back(v0, 0, v1, body, D - 0.1); w.ao = 1
      if (kind !== 'solid') {
        w.paint(MAT.rail, s.railColour, kind === 'glass' ? 0 : 1)
        f.front(v0, body, v1, 1.04, D - 0.04); f.back(v0, body, v1, 1.04, D - 0.06)
        if (sides[0]) f.left(v0 + 0.03, 0, D - 0.05, body, 1.04)
        if (sides[1]) f.right(v1 - 0.03, 0, D - 0.05, body, 1.04)
      }
      const blind = closed ? null : blindOf(h)
      if (blind) { w.paint(MAT.awning, blind, h & 1); f.front(v0 + 0.05, 1.05 + 0.9 * part(h, 2), v1 - 0.05, d.rise - 0.2, D - 0.02) }
      if (closed) {
        w.paint(MAT.glass, [0.5, 0.5, 0.5], 4 + (part(h, 1) < 0.45 ? 1 : 0), h & 0xffff)
        f.front(v0, body, v1, d.rise - 0.2, D - 0.05)
        w.paint(MAT.shutter, [0.8, 0.79, 0.74], 0, h & 0xffff)
        if (sides[0]) f.left(v0 + 0.03, 0, D - 0.05, body, d.rise - 0.2)
        if (sides[1]) f.right(v1 - 0.03, 0, D - 0.05, body, d.rise - 0.2)
      }
    }
    c = e
  }
}

/** What stands out from the wall: air conditioners and the screens of the laundry places, exactly where detail.ts puts them. */
function extras(f: Frame, d: Design, c: Column, k: number): void {
  if (!c.hole) return
  const w = f.w, s = d.style, h = hash(c.seed, k), [x0, b0, x1, b1] = c.hole, a0 = c.u0 + x0, a1 = c.u0 + x1
  f.y = d.base + k * d.rise
  if (c.kind === K.laundry) {
    w.paint(MAT.louver, s.mixed && part(h, 2) < 0.4 ? [0.7, 0.69, 0.65] : s.shutter, 1); f.front(a0, b0, a1, b1, 0.46)
    w.paint(MAT.plaster, s.wall, 0, d.seed); f.left(a0 - 0.1, 0, 0.46, b0 - 0.1, b1 + 0.1); f.right(a1 + 0.1, 0, 0.46, b0 - 0.1, b1 + 0.1); f.top(a0 - 0.1, a1 + 0.1, 0, 0.46, b1 + 0.08)
  } else if (c.kind === K.window && hasMachine(d, h)) {
    const u = part(h, 3) < 0.5 ? a0 - 0.05 : a1 - 0.75, v = b0 - 0.86
    w.paint(MAT.ac, [0.83, 0.82, 0.78], 1); w.warm = 0.8; f.front(u, v, u + 0.8, v + 0.56, 0.42)
    w.paint(MAT.ac, [0.83, 0.82, 0.78], 0); w.warm = 0.55; f.top(u, u + 0.8, 0.12, 0.42, v + 0.56); f.left(u, 0.12, 0.42, v, v + 0.56); f.right(u + 0.8, 0.12, 0.42, v, v + 0.56)
    w.warm = 0
  }
}

/** A house among hundreds: walls with drawn windows and balconies, roof, stair heads. */
export function wide(w: MeshWriter, d: Design): void {
  const s = d.style, floors = d.b.floors, tiled = d.tiled
  w.grime = s.grime
  if (d.tower) { drawTower(w, d, 0, floors, true); pool(w, d.tower, d.deck) }
  if (!d.tower?.glass) for (const wall of d.walls) {
    const f = new Frame(w, wall.ox, wall.oz, wall.tx, wall.tz), L = wall.length
    w.dirt = 0; w.ao = 1; w.warm = 0; w.e2 = 0; w.e3 = 0
    if (wall.hidden) { paint(w, d, floors, false); f.front(0, -0.3, L, tiled ? d.deck : d.b.h, 0, 0.3, 0.3); continue }
    if (!tiled) { paint(w, d, floors, false); f.front(0, d.deck, L, d.b.h, 0, 0.35, 0.75) }
    runs(wall.low, (a, b) => strip(f, d, a, b, 0, 1))
    if (floors < 2) continue
    const stone = Math.min(s.stoneFloors, floors)
    runs(wall.up, (a, b) => { if (stone > 1) strip(f, d, a, b, 1, stone, true); if (stone < floors) strip(f, d, a, b, Math.max(1, stone), floors, true) })
  }
  yard(w, d, 'far')
  if (tiled) { roof(w, d, false); return }
  const { p } = d, plan = roofPlan(d), o = boxAround(p, plan.axis), c = Math.cos(plan.axis), k = Math.sin(plan.axis), n = p.length
  const lie = (x: number, y: number, z: number): number => w.add(x, y, z, 0, 1, 0, (x - o.x) * c + (z - o.z) * k, -(x - o.x) * k + (z - o.z) * c)
  w.dirt = 0.12; w.paint(MAT.deck, s.top, s.deck, d.seed)
  w.e2 = Math.min(1, o.a / 64); w.e3 = d.sections / 8
  const first = w.count, t = triangulate(p), lip = sound(p, 0.24)
  for (let i = 0; i < n; i += 2) lie(p[i]!, d.deck, p[i + 1]!)
  for (let i = 0; i < t.length; i += 3) w.tri(first + t[i]!, first + t[i + 1]!, first + t[i + 2]!)
  w.e2 = 0; w.e3 = 0
  if (lip) {
    w.paint(MAT.coping, s.trim, 0, d.seed)
    for (let i = 0; i < n; i += 2) { const j = (i + 2) % n, a = lie(p[i]!, d.b.h, p[i + 1]!); lie(p[j]!, d.b.h, p[j + 1]!); lie(lip[j]!, d.b.h, lip[j + 1]!); lie(lip[i]!, d.b.h, lip[i + 1]!); w.quad(a) }
    // the inside of the parapet, so that it has thickness from any side
    w.paint(MAT.plaster, s.wall, 1, d.seed); w.ao = 0.8
    for (let i = 0; i < n; i += 2) { const j = (i + 2) % n, l = Math.hypot(lip[j]! - lip[i]!, lip[j + 1]! - lip[i + 1]!); new Frame(w, lip[j]!, lip[j + 1]!, (lip[i]! - lip[j]!) / l, (lip[i + 1]! - lip[j + 1]!) / l).front(0, d.deck, l, d.b.h, 0, 0.8, 0.4) }
    w.ao = 1
    // the shade of its south side on the roof: too narrow for the shadow map of a wide picture, so it is painted
    w.paint(MAT.coping, dim(d)); w.dirt = 0
    for (let i = 0; i < n; i += 2) {
      const j = (i + 2) % n, l = Math.hypot(lip[j]! - lip[i]!, lip[j + 1]! - lip[i + 1]!), f = new Frame(w, lip[i]!, lip[i + 1]!, (lip[j]! - lip[i]!) / l, (lip[j + 1]! - lip[i + 1]!) / l, d.deck)
      if (f.nz > 0.35 && l > 1) f.top(0.3, l - 0.3, -0.85 * (d.b.h - d.deck) * f.nz - 0.1, 0, 0.03)
    }
  }
  for (const h of plan.heads) {
    const f = new Frame(w, h.ox, h.oz, h.tx, h.tz, d.deck)
    if (!h.from) { const c = (h.u0 + h.u1) / 2, e = (h.d0 + h.d1) / 2, g = new Frame(w, f.x(c, e), f.z(c, e), 1, 0, d.deck), a = Math.abs(h.tx) * (h.u1 - h.u0) / 2 + Math.abs(h.tz) * (h.d1 - h.d0) / 2, b = Math.abs(h.tz) * (h.u1 - h.u0) / 2 + Math.abs(h.tx) * (h.d1 - h.d0) / 2; w.paint(MAT.coping, dim(d)); w.dirt = 0; g.top(-a * 0.9, a * 0.9, -b - 0.7 * (h.high - h.from), 0, 0.032) }
    w.paint(MAT.plaster, h.paint, 1, d.seed); w.dirt = 0.4; f.block(h.u0, h.u1, h.from, h.high, h.d0, h.d1)
    if (h.windows) { w.paint(MAT.glass, [0.5, 0.5, 0.5], 4, d.seed & 0xffff); w.dirt = 0; f.front(h.u0 + 0.6, h.from + 0.9, h.u1 - 0.6, h.high - 0.6, h.d1 + 0.02); f.back(h.u0 + 0.6, h.from + 0.9, h.u1 - 0.6, h.high - 0.6, h.d0 - 0.02) }
    w.paint(MAT.deck, lidOf(d, h), s.deck, h.lift ? 3 : 1); w.dirt = 0.1; f.top(h.u0 + 0.12, h.u1 - 0.12, h.d0 + 0.12, h.d1 - 0.12, h.high + 0.03)
  }
  w.dirt = 0
  crates(w, d)
}

/**
 * What stands in the sun. The walls stand back behind the deepest window, so that a pane is not dark because of the flat wall in front of it;
 * the edges of the openings are worked out by the shader, or thrown by the detailed house itself when it is really near.
 */
export function caster(w: MeshWriter, d: Design, near: boolean): void {
  const p = d.p, n = p.length, s = d.style, tiled = d.tiled, back = (near && sound(p, 0.36)) || sound(p, 0.1) || p, rim = sound(p, 0.1) ?? p
  const open = s.ground === 'open' && d.walls.some((q) => q.low.some((c) => c.kind === K.open)), foot = open ? d.base + d.rise - 0.5 : -1
  w.paint(0, [1, 1, 1])
  const wall = (q: number[], y0: number, y1: number): void => { for (let i = 0; i < n; i += 2) { const j = (i + 2) % n, l = Math.hypot(q[j]! - q[i]!, q[j + 1]! - q[i + 1]!); if (l > 0.05) new Frame(w, q[i]!, q[i + 1]!, (q[j]! - q[i]!) / l, (q[j + 1]! - q[i + 1]!) / l).front(0, y0, l, y1, 0) } }
  const lid = (q: number[], y: number): void => { const first = w.count, t = triangulate(q); for (let i = 0; i < n; i += 2) w.add(q[i]!, y, q[i + 1]!, 0, 1, 0, 0, 0); for (let i = 0; i < t.length; i += 3) w.tri(first + t[i]!, first + t[i + 1]!, first + t[i + 2]!) }
  if (d.tower) drawTower(w, d, 0, d.b.floors, true)
  if (!d.tower?.glass) wall(back, foot, d.deck)
  yard(w, d, 'shadow')
  if (tiled) { roof(w, d, false); return }
  wall(rim, d.deck - 0.1, d.b.h - 0.02); lid(p, d.deck - 0.07)
  if (open && near) lid(p, foot)
  for (const h of roofPlan(d).heads) { const f = new Frame(w, h.ox, h.oz, h.tx, h.tz, d.deck), e = 0.05; f.block(h.u0 + e, h.u1 - e, h.from, h.high - e, h.d0 + e, h.d1 - e) }
  crates(w, d)
  if (!near || d.tower?.glass) return
  for (const q of d.walls) {
    if (q.hidden) continue
    const f = new Frame(w, q.ox, q.oz, q.tx, q.tz), D = s.balcony - 0.04, body = s.rail === 'solid' ? 1 : s.rail === 'half' ? 0.5 : 0.06
    for (let k = 1; k <= d.b.floors; k++) {
      f.y = d.base + k * d.rise
      for (let c = 0; c < q.up.length; c++) {
        if (q.up[c]!.kind !== K.balcony) continue
        let e = c
        while (e + 1 < q.up.length && q.up[e + 1]!.kind === K.balcony) e++
        const u0 = q.up[c]!.u0 + (c === 0 && q.wrap[0] ? -D : 0.1), u1 = q.up[e]!.u1 + (e === q.up.length - 1 && q.wrap[1] ? D : -0.1), high = k === d.b.floors ? -0.02 : body
        f.top(Math.max(u0, q.up[c]!.u0), u1, -0.3, D, -0.03); f.front(u0, -0.18, u1, high, D)
        if (high > 0.2) { f.right(u1, 0, D, -0.1, high); f.left(u0, 0, D, -0.1, high) }
        c = e
      }
      if (k < d.b.floors) for (const c of q.up) {
        if (!c.hole) continue
        const h = hash(c.seed, k), [x0, b0, x1, b1] = c.hole, a0 = c.u0 + x0, a1 = c.u0 + x1
        if (c.kind === K.laundry) { f.front(a0 - 0.08, b0 - 0.1, a1 + 0.08, b1 + 0.08, 0.43); f.top(a0 - 0.08, a1 + 0.08, 0, 0.43, b1 + 0.06) }
        else if (c.kind === K.window && hasMachine(d, h)) { const u = part(h, 3) < 0.5 ? a0 - 0.05 : a1 - 0.75, v = b0 - 0.86; f.front(u + 0.02, v, u + 0.78, v + 0.54, 0.39); f.top(u + 0.02, u + 0.78, 0.14, 0.39, v + 0.54) }
      }
    }
  }
  things(w, d, 1)
}

/** the roof where no sun comes */
const dim = (d: Design): RGB => d.style.top.map((v) => v * 0.5) as unknown as RGB
/** half the width of its shade, and how far it reaches */
const SHADE: Record<string, [number, number]> = { solar_heater: [1, 1.75], solar_heater_double: [1.25, 1.75], water_tank: [0.62, 1.2], ac_unit_big: [0.66, 1.05], satellite_dish: [0.4, 0.9] }

/** What stands on the roof, in a few faces. rough: 0 for the middle distance, 1 as a shadow, 2 for a whole district */
export function things(w: MeshWriter, d: Design, rough: 0 | 1 | 2): void {
  w.grime = 1; w.dirt = 0; w.ao = 1; w.warm = 0; w.e2 = 0; w.e3 = 0
  for (const q of roofPlan(d).items) {
    const k = q.scale ?? 1, sin = Math.sin(q.heading), cos = Math.cos(q.heading)
    // d runs to where the thing looks, u to its side
    const f = new Frame(w, q.x, q.z, cos, -sin, q.y), seed = hash(Math.round(q.x * 20), Math.round(q.z * 20))
    // from far away nothing so small throws a shadow of its own: its shade is painted beside it, to the north, where it always lies
    if (rough === 2 && !d.tiled && SHADE[q.name]) { const [a, e] = SHADE[q.name]!, g = new Frame(w, q.x, q.z, 1, 0, d.deck); w.paint(MAT.coping, dim(d)); g.top(-a * k, a * k, -e * k - 0.45, 0.15, 0.035) }
    const pole = (r: number, high: number): void => { f.front(-r, 0, r, high, 0); f.right(0, -r, r, 0, high); f.back(-r, 0, r, high, 0); f.left(0, -r, r, 0, high) }
    switch (q.name) {
      case 'solar_heater': case 'solar_heater_double': {
        const two = q.name === 'solar_heater_double', half = (two ? 1.0 : 0.95) * k
        w.paint(MAT.panel, [0.09, 0.12, 0.2], two ? 1 : 0, seed & 0xffff); sheet(f, -half, half, -0.45 * k, 1.0 * k, 1.25 * k, 0.18 * k)
        if (rough < 2) { w.paint(MAT.metal, [0.62, 0.63, 0.63]); f.back(-half, 0.1, half, 1.25 * k, -0.46 * k) }
        w.paint(MAT.metal, [0.88, 0.88, 0.86]); w.warm = 0.3; w.dirt = 0.25 * part(seed, 1)
        const a = 0.62 * k, y0 = 1.0 * k, y1 = 1.52 * k, d0 = -1.02 * k, d1 = -0.5 * k
        for (const o of two ? [-0.02 - a, 0.02 + a] : [part(seed, 0) < 0.8 ? 0 : 0.2]) {
          f.top(o - a, o + a, d0 + 0.1, d1 - 0.1, y1); f.front(o - a, y0, o + a, y1 - 0.12, d1)
          if (rough < 2) { f.back(o - a, y0, o + a, y1 - 0.12, d0); slant(f, o - a, o + a, d1 - 0.1, y1, d1, y1 - 0.12); slant(f, o + a, o - a, d0 + 0.1, y1, d0, y1 - 0.12); f.left(o - a, d0 + 0.04, d1 - 0.04, y0, y1 - 0.04); f.right(o + a, d0 + 0.04, d1 - 0.04, y0, y1 - 0.04) }
        }
        w.warm = 0; w.dirt = 0
        break
      }
      case 'water_tank': {
        const r = 0.55 * k, white = part(seed, 0) < 0.6, high = 1.25 * k
        w.paint(MAT.metal, white ? [0.84, 0.84, 0.82] : [0.2, 0.21, 0.22]); w.dirt = 0.4; w.warm = 0.15
        for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.2832, b = ((i + 1) / 6) * 6.2832; side(f, r * Math.cos(a), r * Math.sin(a), r * Math.cos(b), r * Math.sin(b), 0, high) }
        const c = w.count; for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.2832; w.add(f.x(r * Math.cos(a), r * Math.sin(a)), q.y + high, f.z(r * Math.cos(a), r * Math.sin(a)), 0, 1, 0, 0, 0) }
        for (let i = 1; i < 5; i++) w.tri(c, c + i + 1, c + i)
        w.warm = 0; w.dirt = 0
        break
      }
      case 'ac_unit_big':
        w.paint(MAT.ac, rough === 2 ? [0.9, 0.9, 0.88] : [0.84, 0.84, 0.81], 0, seed & 0xffff); w.warm = 0.8; w.dirt = 0.2
        if (rough === 2) { f.top(-0.6 * k, 0.6 * k, -0.45 * k, 0.45 * k, 1.05 * k); f.front(-0.6 * k, 0, 0.6 * k, 1.05 * k, 0.45 * k) } else f.block(-0.6 * k, 0.6 * k, 0.08, 1.05 * k, -0.45 * k, 0.45 * k)
        w.warm = 0; w.dirt = 0
        break
      case 'satellite_dish':
        if (rough === 2) { w.paint(MAT.metal, [0.78, 0.78, 0.77]); f.top(-0.42 * k, 0.42 * k, 0.05, 0.45 * k, 1.35 * k, 0.72 * k); break }
        w.paint(MAT.metal, [0.78, 0.78, 0.77]); f.top(-0.4 * k, 0.4 * k, 0.05, 0.42 * k, 1.35 * k, 0.72 * k); f.back(-0.03, 0, 0.03, 1, 0.12); f.front(-0.03, 0, 0.03, 1, 0.12)
        break
      case 'antenna':
        if (rough === 2) break
        w.paint(MAT.metal, [0.5, 0.5, 0.5]); pole(0.03, 3.1 * k); for (const v of [2.2, 2.6, 3.0]) f.top(-0.5, 0.5, -0.02, 0.02, v * k)
        break
      case 'vent_pipe':
        if (rough === 2) break
        w.paint(MAT.metal, [0.7, 0.7, 0.68]); f.block(-0.07, 0.07, 0, 0.75 * k, -0.07, 0.07)
        break
      case 'roof_hatch': w.paint(MAT.metal, [0.6, 0.61, 0.61]); if (rough < 2) f.block(-0.45, 0.45, 0, 0.32, -0.45, 0.45); break
      case 'laundry_line':
        if (rough === 2) break
        for (let i = 0; i < 6; i++) { const h = hash(seed, i), c = ([[0.85, 0.85, 0.84], [0.4, 0.5, 0.64], [0.72, 0.36, 0.32], [0.82, 0.76, 0.6]] as RGB[])[h & 3]!; w.paint(MAT.cloth, c, 0, h & 0xffff); f.front(-1.5 + i * 0.5, 1.7 - 0.7 - 0.4 * part(h, 1), -1.1 + i * 0.5, 1.7, 0); f.back(-1.5 + i * 0.5, 1.7 - 0.7 - 0.4 * part(h, 1), -1.1 + i * 0.5, 1.7, -0.01) }
        break
    }
  }
}
/** a leaning plate that knows where it is in itself (aExt zw from 0 to 1) */
function sheet(f: Frame, u0: number, u1: number, d0: number, d1: number, v0: number, v1: number): void {
  const w = f.w, l = Math.hypot(d1 - d0, v0 - v1), up = (d1 - d0) / l, out = (v0 - v1) / l, nx = f.nx * out, nz = f.nz * out
  w.e2 = 0; w.e3 = 0; const i = w.add(f.x(u0, d1), f.y + v1, f.z(u0, d1), nx, up, nz, 0, 0)
  w.e2 = 1; w.add(f.x(u1, d1), f.y + v1, f.z(u1, d1), nx, up, nz, 1, 0); w.e3 = 1; w.add(f.x(u1, d0), f.y + v0, f.z(u1, d0), nx, up, nz, 1, 1)
  w.e2 = 0; w.add(f.x(u0, d0), f.y + v0, f.z(u0, d0), nx, up, nz, 0, 1); w.e3 = 0
  w.quad(i)
}
/** an upright face from one point of the plan to another */
function side(f: Frame, u0: number, d0: number, u1: number, d1: number, v0: number, v1: number): void {
  const w = f.w, l = Math.hypot(u1 - u0, d1 - d0), nu = (u1 - u0) / l, nd = (d1 - d0) / l, nx = f.tx * nd - f.nx * nu, nz = f.tz * nd - f.nz * nu
  const i = w.add(f.x(u1, d1), f.y + v0, f.z(u1, d1), nx, 0, nz, l, v0); w.add(f.x(u0, d0), f.y + v0, f.z(u0, d0), nx, 0, nz, 0, v0); w.add(f.x(u0, d0), f.y + v1, f.z(u0, d0), nx, 0, nz, 0, v1); w.add(f.x(u1, d1), f.y + v1, f.z(u1, d1), nx, 0, nz, l, v1)
  w.quad(i)
}
/** a narrow face that leans outwards, from its upper edge at (d0, v0) down to (d1, v1) */
function slant(f: Frame, u0: number, u1: number, d0: number, v0: number, d1: number, v1: number): void {
  const w = f.w, out = Math.sign(d1 - d0), nx = f.nx * out * 0.7, nz = f.nz * out * 0.7
  const i = w.add(f.x(u0, d1), f.y + v1, f.z(u0, d1), nx, 0.7, nz, u0, v1); w.add(f.x(u1, d1), f.y + v1, f.z(u1, d1), nx, 0.7, nz, u1, v1); w.add(f.x(u1, d0), f.y + v0, f.z(u1, d0), nx, 0.7, nz, u1, v0); w.add(f.x(u0, d0), f.y + v0, f.z(u0, d0), nx, 0.7, nz, u0, v0)
  w.quad(i)
}

const FAR: RGB[] = [[0.9, 0.89, 0.87], [0.89, 0.86, 0.8], [0.84, 0.78, 0.68], [0.82, 0.81, 0.8], [0.88, 0.85, 0.79], [0.9, 0.9, 0.88], [0.89, 0.82, 0.75], [0.66, 0.64, 0.61]]

/** A house on the horizon: its outline, pulled up; windows and balconies are thrown by the shader, as in outer.ts. */
export function distant(w: MeshWriter, b: Building): void {
  const p = clean(b.p), n = p.length, seed = Math.floor(b.seed * 65535)
  if (n < 6) return
  const axis = mainAxis(p), cos = Math.cos(axis), sin = Math.sin(axis), o = boxAround(p, axis), rise = Math.min(5.5, Math.max(2.7, (b.h - 1) / Math.max(1, b.floors)))
  w.paint(MAT.outer, FAR[b.colour & 7]!, KIND[b.kind], seed)
  for (let i = 0; i < n; i += 2) {
    const ox = p[i]!, oz = p[i + 1]!, dx = p[(i + 2) % n]! - ox, dz = p[(i + 3) % n]! - oz, l = Math.hypot(dx, dz), columns = Math.min(60, Math.max(1, Math.round(l / 3.2)))
    if (l < 0.2) continue
    w.dirt = Math.min(1, l / columns / 8); w.ao = b.floors / 255; w.warm = columns / 255; w.e2 = 9 / 255; w.e3 = 0
    const at = (u: number, y: number): number => w.add(ox + dx * u, y, oz + dz * u, -dz / l, 0, dx / l, u * columns, (y - 0.15) / rise), a = at(0, -0.5)
    at(1, -0.5); at(1, b.h); at(0, b.h); w.quad(a)
  }
  w.calm()
  w.paint(b.roof === 'tiled' ? MAT.tiles : MAT.farDeck, b.roof === 'tiled' ? [0.67, 0.46, 0.35] : ([[0.76, 0.75, 0.71], [0.62, 0.61, 0.57], [0.83, 0.82, 0.79], [0.55, 0.53, 0.49]] as RGB[])[(hash(seed, 1) >>> 8) & 3]!, hash(seed, 1) % 4 === 3 ? 1 : 0, seed)
  const first = w.count
  for (let i = 0; i < n; i += 2) w.add(p[i]!, b.h, p[i + 1]!, 0, 1, 0, (p[i]! - o.x) * cos + (p[i + 1]! - o.z) * sin, -(p[i]! - o.x) * sin + (p[i + 1]! - o.z) * cos)
  const t = triangulate(p)
  for (let i = 0; i < t.length; i += 3) w.tri(first + t[i]!, first + t[i + 1]!, first + t[i + 2]!)
}
/** what the shader takes a house for: flats, tower, offices and shops, villa, works */
export const KIND: Record<Building['kind'], number> = { slab: 0, tower: 1, public: 2, commercial: 2, villa: 3, industrial: 4, kiosk: 4 }
