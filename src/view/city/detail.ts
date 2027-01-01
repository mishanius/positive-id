/** A house with everything on it, for when it fills the picture: every window is set into the wall, every balcony can be looked into. */
import { blindOf, flatOf, flatPaint, hasMachine, isClosed, K, shutterDown, SHUTTERS, shutterTone, type Column, type Design, type Wall } from './design.ts'
import { Frame, MAT, type MeshWriter, type RGB } from './mesh.ts'
import { hash, part } from './rand.ts'
import { roof, yard } from './roof.ts'
import { drawTower, pool } from './towers.ts'

const DARK: RGB = [0.16, 0.16, 0.17]
const TILE: RGB = [0.72, 0.67, 0.58]
const WHITE: RGB = [0.86, 0.86, 0.84]
const CLOTH: RGB[] = [[0.86, 0.86, 0.86], [0.36, 0.45, 0.6], [0.7, 0.3, 0.27], [0.85, 0.78, 0.62], [0.25, 0.27, 0.32], [0.62, 0.7, 0.76], [0.55, 0.6, 0.45], [0.8, 0.62, 0.55]]
const SHOP: RGB[] = [[0.62, 0.2, 0.17], [0.18, 0.36, 0.52], [0.2, 0.42, 0.33], [0.82, 0.66, 0.25], [0.8, 0.79, 0.76], [0.24, 0.25, 0.28], [0.7, 0.42, 0.2]]
const GREEN: RGB[] = [[0.3, 0.38, 0.2], [0.36, 0.45, 0.22], [0.26, 0.34, 0.2]]

/** floors in one mesh: of a tower only the part in the picture is built */
const FLOORS = 8
export const partsOf = (floors: number): number => (floors <= 10 ? 1 : Math.ceil(floors / FLOORS))
/** lowest and highest floor of a part, the highest not included */
export const floorsOf = (floors: number, part: number): [number, number] => (floors <= 10 ? [0, floors] : [part * FLOORS, Math.min(floors, (part + 1) * FLOORS)])

export function detail(w: MeshWriter, d: Design, part = -1): void {
  const [from, to] = part < 0 ? [0, d.b.floors] : floorsOf(d.b.floors, part)
  w.grime = d.style.grime
  if (d.tower) { drawTower(w, d, from, to, false); if (to === d.b.floors) pool(w, d.tower, d.deck) }
  if (!d.tower?.glass) for (const wall of d.walls) facade(w, d, wall, from, to)
  if (to === d.b.floors) roof(w, d, true)
  if (!from) yard(w, d, 'near')
}

/** paint of the wall itself on this floor; seed: of the column, where a flat has its own */
function skin(w: MeshWriter, d: Design, floor: number, accent: boolean, seed = -1): void {
  const s = d.style, c = accent ? s.accent : s.wall
  if (d.b.kind === 'industrial') w.paint(MAT.sheet, s.wall, 0, d.seed)
  else if (floor < s.stoneFloors) w.paint(MAT.stone, accent && s.stoneFloors === 99 ? s.accent : s.stone, 0, d.seed)
  else w.paint(d.b.colour === 7 ? MAT.concrete : MAT.plaster, seed < 0 ? c : flatPaint(s, c, seed, floor), 0, d.seed)
}

function facade(w: MeshWriter, d: Design, wall: Wall, from: number, to: number): void {
  const f = new Frame(w, wall.ox, wall.oz, wall.tx, wall.tz), L = wall.length, s = d.style, floors = d.b.floors
  w.dirt = 0; w.ao = 1; w.warm = 0
  // the wall round the roof
  skin(w, d, floors, false)
  f.y = 0
  const y0 = from ? d.base + from * d.rise : -0.3, y1 = d.base + to * d.rise
  if (!d.tiled && to === floors) f.front(0, d.deck, L, d.b.h - 0.05, 0, 0.35, 0.75)
  if (wall.hidden) { f.front(0, y0, L, y1, 0, 0.3, 0.3); return }

  f.y = d.base
  if (!from) for (const c of wall.low) groundCell(f, d, c)
  for (let k = Math.max(1, from); k < to; k++) {
    f.y = d.base + k * d.rise
    for (const c of wall.up) cell(f, d, c, k)
    balconies(f, d, wall, k)
    if (s.band && !(k < s.stoneFloors)) band(f, d, wall, k)
  }
  f.y = d.deck
  if (to === floors) balconies(f, d, wall, floors)

  // drain pipes: dark plastic beside the balconies, where kitchens and baths are, painted over elsewhere; thin cables and gas pipes
  f.y = 0
  for (let c = 1; c < wall.up.length; c++) {
    const a = wall.up[c - 1]!, b = wall.up[c]!, edge = (a.kind === K.balcony) !== (b.kind === K.balcony), dice = hash(b.seed, 77)
    if (wall.low[c]!.kind === K.open || wall.low[c - 1]!.kind === K.open || floors < 2 || (a.kind === K.balcony && b.kind === K.balcony)) continue
    if (part(dice, 0) > (edge ? (s.mixed ? 0.62 : 0.3) : 0.16)) continue
    const u = b.u0 + (edge ? (b.kind === K.balcony ? -0.12 : 0.12) : 0), top = Math.min(y1, d.deck - 0.15), r = edge ? 0.055 : 0.045
    if (edge && part(dice, 1) < 0.55) w.paint(MAT.metal, [0.36, 0.37, 0.38]); else w.paint(MAT.plaster, s.wall)
    w.dirt = 0.35; f.box(u - r, u + r, y0, top, 0.02, 0.02 + 2 * r)
    if (s.mixed && part(dice, 2) < 0.5) { w.paint(MAT.metal, [0.8, 0.8, 0.78]); const low = Math.max(y0, 2.2); f.front(u + 0.13, low, u + 0.155, top, 0.03); f.right(u + 0.155, 0, 0.03, low, top) }
    w.dirt = 0
  }
}

function band(f: Frame, d: Design, wall: Wall, k: number): void {
  const w = f.w, s = d.style, out = s.band === 2 ? 0.045 : 0.012
  w.paint(MAT.plaster, s.trim, 0, d.seed); w.warm = 0.06
  let from = -1
  for (let c = 0; c <= wall.up.length; c++) {
    const open = c < wall.up.length && !(wall.up[c]!.kind === K.balcony)
    if (open && from < 0) from = c
    if (!open && from >= 0) {
      const u0 = wall.up[from]!.u0 - (from === 0 && wall.outer[0] ? out : 0), u1 = wall.up[c - 1]!.u1 + (c === wall.up.length && wall.outer[1] ? out : 0)
      f.front(u0, -0.24, u1, 0.04, out, 0.4, 0.1)
      if (s.band === 2) f.top(u0, u1, 0, out, 0.04)
      from = -1
    }
  }
  w.warm = 0
}

/** One column on one of the upper floors. */
function cell(f: Frame, d: Design, c: Column, k: number): void {
  const w = f.w, h = hash(c.seed, k), H = d.rise, s = d.style
  skin(w, d, k, c.accent, c.hole ? c.seed : -1)
  if (!c.hole) { f.front(c.u0, 0, c.u1, H, 0, 0.08, k === d.b.floors - 1 ? 0.4 : 0.08); return }
  const [x0, b0, x1, b1] = c.hole, a0 = c.u0 + x0, a1 = c.u0 + x1
  switch (c.kind) {
    case K.window: {
      f.ring(c.u0, 0, c.u1, H, a0, b0, a1, b1, 0, s.mixed ? 0.9 : 0.6)
      window(f, d, a0, b0, a1, b1, 0.2, h, c, true)
      if (hasMachine(d, h)) airConditioner(f, part(h, 3) < 0.5 ? a0 - 0.05 : a1 - 0.75, b0 - 0.86, b0)
      else if (s.mixed && part(h, 2) > 0.93) washing(f, a0 - 0.1, a1 + 0.1, b0 - 0.12, h)
      break
    }
    case K.small: f.ring(c.u0, 0, c.u1, H, a0, b0, a1, b1, 0, 0.6); window(f, d, a0, b0, a1, b1, 0.18, h, c, false); break
    case K.stair: f.ring(c.u0, 0, c.u1, H, a0, b0, a1, b1, 0, 0.5); window(f, d, a0, b0, a1, b1, 0.14, h, c, false); break
    case K.glass: f.ring(c.u0, 0, c.u1, H, a0, b0, a1, b1, 0, 0.5); panes(f, d, a0, b0, a1, b1, 0.16, c, k); break
    case K.laundry: f.front(c.u0, 0, c.u1, H, 0, 0.3, 0.05); laundry(f, d, a0, b0, a1, b1, h); break
    case K.balcony: {
      // some have painted the inside white, others keep it full of things
      w.ao = 0.4 + 0.6 * part(flatOf(c.seed, k), 3); f.ring(c.u0, 0, c.u1, H, a0, b0, a1, b1, 0, 0, 0); w.ao = 1
      window(f, d, a0, b0, a1, b1, 0.12, h, c, true)
      break
    }
    case K.arch: archway(f, d, c, k, 0); break
    default: f.front(c.u0, 0, c.u1, H, 0)
  }
}

/** A round arch: the wall around its curve, its inner side, and the glass far behind it. */
function archway(f: Frame, d: Design, c: Column, k: number, v0: number): void {
  const w = f.w, H = d.rise, [x0, b0, x1, b1] = c.hole!, a0 = c.u0 + x0, a1 = c.u0 + x1, m = (a0 + a1) / 2, r = (a1 - a0) / 2, high = Math.min(r, b1 - b0 - 0.3), from = b1 - high, deep = k ? 0.3 : 2.3, n = 8
  const at = (i: number): [number, number] => { const t = Math.PI * (1 - i / n); return [m + r * Math.cos(t), from + high * Math.sin(t)] }
  const quad = (q: [number, number, number][], nu: number, nv: number): void => { const i = w.count; for (const [u, v, e] of q) w.add(f.x(u, e), f.y + v, f.z(u, e), nv || nu ? f.tx * nu : f.nx, nv, nv || nu ? f.tz * nu : f.nz, u, v); w.quad(i) }
  skin(w, d, k, c.accent)
  f.front(c.u0, v0, a0, H, 0, 0.4, 0.1); f.front(a1, v0, c.u1, H, 0, 0.4, 0.1)
  if (b0 > 0.1) f.front(a0, v0, a1, b0, 0)
  for (let i = 0; i < n; i++) {
    const [u, v] = at(i), [q, t] = at(i + 1), l = Math.hypot(q - u, t - v)
    quad([[u, v, 0], [q, t, 0], [q, H, 0], [u, H, 0]], 0, 0)
    // the underside of the curve looks at the middle
    w.ao = 0.6; quad([[u, v, -deep], [q, t, -deep], [q, t, 0], [u, v, 0]], (t - v) / l, -(q - u) / l); w.ao = 1
  }
  w.ao = 0.7; f.right(a0, -deep, 0, b0, from); f.left(a1, -deep, 0, b0, from); w.ao = 1
  w.paint(MAT.floor, [0.7, 0.66, 0.58]); w.ao = 0.7; f.top(k ? a0 : c.u0, k ? a1 : c.u1, -deep, 0, b0); w.ao = 1
  w.paint(MAT.metal, d.style.frame); f.ring(a0 - 0.3, b0, a1 + 0.3, b1 + 0.1, a0 + 0.02, b0 + 0.05, a1 - 0.02, b1 - 0.05, -deep, 0)
  pane(f, a0, b0 + 0.05, m - 0.03, b1, -deep - 0.02, 2, hash(c.seed, k)); pane(f, m + 0.03, b0 + 0.05, a1, b1, -deep - 0.02, 2, hash(c.seed * 13, k))
}

/** Frame, panes and roller shutter of an opening; `depth` is how far they sit in the wall. */
function window(f: Frame, d: Design, a0: number, b0: number, a1: number, b1: number, depth: number, h: number, c: Column, shutter: boolean): void {
  const w = f.w, s = d.style, wide = a1 - a0, door = b0 < 0.2
  const e = w.ao
  skin(w, d, 0, false); w.ao = 0.7 * e
  f.right(a0, -depth, 0, b0, b1); f.left(a1, -depth, 0, b0, b1)
  w.ao = e
  if (!door) {
    w.paint(MAT.coping, [0.78, 0.75, 0.68]); w.dirt = 0.35
    f.top(a0 - 0.05, a1 + 0.05, -depth, 0.05, b0 + 0.03, b0 + 0.012); f.front(a0 - 0.05, b0 - 0.025, a1 + 0.05, b0 + 0.012, 0.05)
    w.dirt = 0
  }
  const g = 0.055 - depth, odd = hash(h, 3)
  const frame: RGB = s.mixed && part(odd, 0) < 0.4 ? ([[0.6, 0.61, 0.62], [0.32, 0.24, 0.18], [0.86, 0.86, 0.84]] as RGB[])[odd % 3]! : s.frame
  w.paint(MAT.metal, frame); w.ao = 0.85 * e
  const b = wide > 1 ? 0.055 : 0.045
  f.ring(a0, b0, a1, b1, a0 + b, b0 + b, a1 - b, b1 - b, g, 0)
  if (wide > 1) {
    const n = wide > 2.3 ? 3 : 2
    for (let k = 1; k < n; k++) { const m = a0 + (wide * k) / n; f.front(m - 0.035, b0 + b, m + 0.035, b1 - b, g + 0.006); f.right(m + 0.035, g - 0.03, g + 0.006, b0 + b, b1 - b); f.left(m - 0.035, g - 0.03, g + 0.006, b0 + b, b1 - b) }
  }
  w.ao = e
  pane(f, a0 + b, b0 + b, a1 - b, b1 - b, g - 0.03, c.kind === K.small || c.kind === K.stair ? 1 : 0, h)
  if (!shutter) return
  const down = shutterDown(h)
  if (down <= 0) return
  const y = b1 - down * (b1 - b0 - 0.02)
  const tone = SHUTTERS[shutterTone(s, h)]!
  w.paint(MAT.shutter, tone, 0, h & 0xffff); w.dirt = 0.25
  f.front(a0 + 0.02, y, a1 - 0.02, b1, g + 0.045)
  w.paint(MAT.metal, tone); f.front(a0 + 0.02, y - 0.035, a1 - 0.02, y + 0.012, g + 0.052)
  w.dirt = 0
}

function pane(f: Frame, u0: number, v0: number, u1: number, v1: number, d: number, kind: number, h: number): void {
  f.w.paint(MAT.glass, [0.5, 0.5, 0.5], kind, h & 0xffff); f.w.dirt = 0
  panel(f, u0, v0, u1, v1, d)
}

/** A face that knows where it is in itself: aExt zw run from 0 to 1 over it. */
function panel(f: Frame, u0: number, v0: number, u1: number, v1: number, d: number): void {
  const { w } = f, x0 = f.x(u0, d), z0 = f.z(u0, d), x1 = f.x(u1, d), z1 = f.z(u1, d)
  w.e2 = 0; w.e3 = 0; const i = w.add(x0, f.y + v0, z0, f.nx, 0, f.nz, u0, v0)
  w.e2 = 1; w.add(x1, f.y + v0, z1, f.nx, 0, f.nz, u1, v0)
  w.e3 = 1; w.add(x1, f.y + v1, z1, f.nx, 0, f.nz, u1, v1)
  w.e2 = 0; w.add(x0, f.y + v1, z0, f.nx, 0, f.nz, u0, v1)
  w.e3 = 0; w.quad(i)
}

/** A long row of panes: schools, offices, shops. */
function panes(f: Frame, d: Design, a0: number, b0: number, a1: number, b1: number, depth: number, c: Column, k: number): void {
  const w = f.w, n = Math.max(1, Math.round((a1 - a0) / 1.25)), g = 0.05 - depth, step = (a1 - a0) / n
  skin(w, d, k, false); w.ao = 0.75
  f.right(a0, -depth, 0, b0, b1); f.left(a1, -depth, 0, b0, b1); w.ao = 1
  w.paint(MAT.coping, [0.75, 0.73, 0.68]); f.top(a0 - 0.02, a1 + 0.02, -depth, 0.04, b0 + 0.02, b0 + 0.005); f.front(a0 - 0.02, b0 - 0.04, a1 + 0.02, b0 + 0.005, 0.04)
  w.paint(MAT.metal, d.style.frame); f.ring(a0, b0, a1, b1, a0 + 0.05, b0 + 0.05, a1 - 0.05, b1 - 0.05, g, 0)
  for (let i = 1; i < n; i++) f.box(a0 + i * step - 0.025, a0 + i * step + 0.025, b0 + 0.05, b1 - 0.05, g - 0.03, g + 0.01)
  for (let i = 0; i < n; i++) pane(f, a0 + i * step + 0.02, b0 + 0.05, a0 + (i + 1) * step - 0.02, b1 - 0.05, g - 0.03, 2, hash(c.seed * 13 + i, k))
}

function airConditioner(f: Frame, u: number, v: number, sill: number): void {
  const w = f.w
  w.paint(MAT.ac, [0.83, 0.82, 0.78], 0); w.warm = 0.55; w.dirt = 0.3
  f.top(u, u + 0.8, 0.12, 0.42, v + 0.56); f.left(u, 0.12, 0.42, v, v + 0.56); f.right(u + 0.8, 0.12, 0.42, v, v + 0.56)
  w.paint(MAT.ac, [0.83, 0.82, 0.78], 1); w.warm = 0.9
  panel(f, u, v, u + 0.8, v + 0.56, 0.42)
  w.warm = 0; w.dirt = 0.2
  w.paint(MAT.metal, [0.8, 0.79, 0.75]); f.box(u + 0.84, u + 0.89, v + 0.1, sill + 0.25, 0, 0.045)
  w.dirt = 0
}

/** Clothes on a line under a window. */
function washing(f: Frame, u0: number, u1: number, v: number, h: number): void {
  const w = f.w
  w.paint(MAT.metal, [0.7, 0.7, 0.7]); f.box(u0, u0 + 0.03, v, v + 0.03, 0, 0.55); f.box(u1 - 0.03, u1, v, v + 0.03, 0, 0.55)
  let u = u0 + 0.08
  for (let i = 0; u < u1 - 0.25; i++) {
    const r = hash(h, 40 + i), wide = 0.24 + 0.34 * part(r, 0), long = 0.45 + 0.5 * part(r, 1), out = i % 2 ? 0.5 : 0.3
    w.paint(MAT.cloth, CLOTH[r % CLOTH.length]!, 0, r & 0xffff)
    f.front(u, v - long, Math.min(u + wide, u1 - 0.05), v + 0.02, out); f.back(u, v - long, Math.min(u + wide, u1 - 0.05), v + 0.02, out - 0.012)
    u += wide + 0.05
  }
}

/** The screen in front of the place where clothes dry and the air conditioner hangs. */
function laundry(f: Frame, d: Design, a0: number, b0: number, a1: number, b1: number, h: number): void {
  const w = f.w, s = d.style, out = 0.46
  skin(w, d, 0, false)
  for (const [x, y] of [[a0 - 0.1, a0], [a1, a1 + 0.1]] as const) { f.front(x, b0 - 0.12, y, b1 + 0.1, out, 0.3, 0.1); f.top(x, y, 0, out, b1 + 0.1) }
  f.left(a0 - 0.1, 0, out, b0 - 0.12, b1 + 0.1); f.right(a1 + 0.1, 0, out, b0 - 0.12, b1 + 0.1)
  w.ao = 0.4; f.right(a0, 0, out - 0.04, b0, b1); f.left(a1, 0, out - 0.04, b0, b1)
  w.paint(MAT.concrete, [0.6, 0.58, 0.54]); f.top(a0, a1, 0, out, b0); w.ao = 1
  w.paint(MAT.void, DARK); w.ao = 0.5; f.front(a0, b0, a1, b1, 0.01); w.ao = 1
  if (part(h, 1) < 0.6) { w.paint(MAT.ac, [0.8, 0.79, 0.75], 0); w.warm = 0.8; w.ao = 0.6; f.box(a0 + 0.12, a0 + 0.9, b0 + 0.05, b0 + 0.62, 0.05, 0.36); w.warm = 0; w.ao = 1 }
  const n = 10, step = (b1 - b0) / n
  w.paint(MAT.louver, s.mixed && part(h, 2) < 0.4 ? [0.7, 0.69, 0.65] : s.shutter); w.dirt = 0.35
  for (let i = 0; i < n; i++) { const v = b0 + i * step; f.front(a0, v + 0.03, a1, v + 0.13, out); f.top(a0, a1, out - 0.07, out, v + 0.16, v + 0.13) }
  w.dirt = 0
}

/** All balconies of one wall on one floor; on the roof's level only the slab that covers the highest ones. */
function balconies(f: Frame, d: Design, wall: Wall, k: number): void {
  const w = f.w, s = d.style, D = s.balcony, top = k === d.b.floors, cols = wall.up
  for (let c = 0; c < cols.length; c++) {
    if (cols[c]!.kind !== K.balcony) continue
    let e = c
    // the flats of old houses are two columns wide; there a wall stands between neighbours
    while (e + 1 < cols.length && cols[e + 1]!.kind === K.balcony) e++
    const openL = c === 0 && wall.wrap[0], openR = e === cols.length - 1 && wall.wrap[1]
    const u0 = cols[c]!.u0 + (openL ? 0 : 0.06), u1 = cols[e]!.u1 - (openR ? 0 : 0.06), r1 = openR ? u1 + D : u1, r0 = openL ? u0 - D : u0
    const slab: RGB = s.trim
    w.paint(MAT.plaster, slab, 0, d.seed); w.warm = 0.05
    f.front(r0, -0.2, r1, top ? 0.02 : 0, D, 0.5, 0.25)
    if (!openL) f.left(u0, 0, D, -0.2, 0)
    if (!openR) f.right(u1, 0, D, -0.2, 0)
    w.warm = 0
    if (top) { w.paint(MAT.coping, s.trim); f.top(u0, r1, 0, D, 0.02); c = e; continue }
    w.paint(MAT.floor, TILE, 0, cols[c]!.seed); w.ao = 0.7; f.top(u0, r1, 0, D, 0); w.ao = 1

    for (let q = c, last = c; q <= e; q = last + 1) {
      last = q < e && cols[q + 1]!.seed & 1 ? q + 1 : q
      const v0 = q === c ? u0 : cols[q]!.u0, v1 = last === e ? u1 : cols[last]!.u1
      const h = flatOf(cols[q]!.seed, k), front = flatPaint(s, s.front, cols[q]!.seed, k, true)
      if (q > c) { w.paint(MAT.plaster, s.wall); w.ao = 0.8; f.box(v0 - 0.06, v0 + 0.06, 0, d.rise - 0.2, 0, D - 0.02); w.ao = 1 }
      const closed = isClosed(d, h)
      balconyFront(f, d, q === c ? r0 : v0, last === e ? r1 : v1, D, q === c && openL, last === e && openR, q === c && !openL, last === e && !openR, closed, h, front)
      if (!closed) things(f, d, v0, v1, D, h)
    }
    c = e
  }
}

function balconyFront(f: Frame, d: Design, u0: number, u1: number, D: number, openL: boolean, openR: boolean, sideL: boolean, sideR: boolean, closed: boolean, h: number, front: RGB): void {
  const w = f.w, s = d.style, t = 0.1, high = 0.98
  const kind = closed ? 'solid' : s.rail, body = kind === 'solid' ? high : kind === 'half' ? 0.48 : 0.06
  const wallPaint = () => { w.paint(d.b.colour === 7 ? MAT.concrete : MAT.plaster, front, 0, d.seed) }
  wallPaint()
  f.front(u0, 0, u1, body, D, 0.25, 0.55); w.ao = 0.7; f.back(u0 + (openL ? 0 : t), 0, u1 - (openR ? 0 : t), body, D - t); w.ao = 1
  if (sideL) { f.left(u0, 0, D, 0, body); w.ao = 0.7; f.right(u0 + t, 0, D - t, 0, body); w.ao = 1 }
  if (sideR) { f.right(u1, 0, D, 0, body); w.ao = 0.7; f.left(u1 - t, 0, D - t, 0, body); w.ao = 1 }
  // the cap of the parapet
  w.paint(MAT.coping, s.trim); w.dirt = 0.4
  const o = 0.025
  f.top(u0 - o, u1 + o, D - t - o, D + o, body + 0.035); f.front(u0 - o, body - 0.01, u1 + o, body + 0.035, D + o)
  if (sideL) { f.top(u0 - o, u0 + t + o, 0, D - t - o, body + 0.035); f.left(u0 - o, 0, D + o, body - 0.01, body + 0.035) }
  if (sideR) { f.top(u1 - t - o, u1 + o, 0, D - t - o, body + 0.035); f.right(u1 + o, 0, D + o, body - 0.01, body + 0.035) }
  w.dirt = 0

  if (kind === 'glass' || kind === 'half' || kind === 'bars') {
    const y0 = body + 0.05, y1 = 1.04, m = D - 0.05
    w.paint(MAT.metal, kind === 'glass' ? [0.72, 0.73, 0.74] : s.railColour)
    f.box(u0, u1, y1 - 0.045, y1, m - 0.025, m + 0.025)
    if (sideL) f.box(u0, u0 + 0.05, y1 - 0.045, y1, 0, m)
    if (sideR) f.box(u1 - 0.05, u1, y1 - 0.045, y1, 0, m)
    const n = Math.max(1, Math.round((u1 - u0) / 1.15))
    for (let i = 0; i <= n; i++) { const u = u0 + ((u1 - u0 - 0.04) * i) / n; f.box(u, u + 0.04, body, y1 - 0.045, m - 0.02, m + 0.02) }
    if (kind === 'glass') {
      w.paint(MAT.rail, s.railColour)
      f.front(u0 + 0.03, y0, u1 - 0.03, y1 - 0.07, m); f.back(u0 + 0.03, y0, u1 - 0.03, y1 - 0.07, m - 0.012)
      if (sideL) { f.left(u0 + 0.02, 0.05, m, y0, y1 - 0.07); f.right(u0 + 0.032, 0.05, m, y0, y1 - 0.07) }
      if (sideR) { f.right(u1 - 0.02, 0.05, m, y0, y1 - 0.07); f.left(u1 - 0.032, 0.05, m, y0, y1 - 0.07) }
    } else {
      const bars = Math.round((y1 - y0) / 0.13)
      for (let i = 0; i < bars; i++) {
        const v = y0 + ((y1 - 0.08 - y0) * i) / bars
        f.front(u0, v, u1, v + 0.03, m + 0.012); f.top(u0, u1, m - 0.012, m + 0.012, v + 0.03)
        if (sideL) { f.left(u0 + 0.01, 0, m, v, v + 0.03); f.top(u0 + 0.01, u0 + 0.034, 0, m, v + 0.03) }
        if (sideR) { f.right(u1 - 0.01, 0, m, v, v + 0.03); f.top(u1 - 0.034, u1 - 0.01, 0, m, v + 0.03) }
      }
    }
  }
  if (closed) {
    // walled up with sliding windows or plastic shutters
    const y0 = high + 0.035, y1 = d.rise - 0.2, m = D - 0.05, plastic = part(h, 1) < 0.45
    const n = Math.max(2, Math.round((u1 - u0) / 1.1)), step = (u1 - u0) / n
    w.paint(MAT.metal, part(h, 2) < 0.5 ? WHITE : [0.62, 0.63, 0.64])
    for (let i = 0; i <= n; i++) f.box(u0 + i * step - (i ? 0.05 : 0), u0 + i * step + (i < n ? 0.02 : 0), y0, y1, m - 0.05, m + 0.02)
    f.front(u0, y1 - 0.06, u1, y1, m + 0.02); f.box(u0, u1, y0, y0 + 0.05, m - 0.04, m + 0.02)
    for (let i = 0; i < n; i++) {
      const g = hash(h, 60 + i)
      if (plastic && part(g, 0) < 0.75) { w.paint(MAT.shutter, [0.8, 0.79, 0.74], 0, g & 0xffff); f.front(u0 + i * step, y0 + 0.05, u0 + (i + 1) * step, y1 - 0.06, m - 0.01) }
      else pane(f, u0 + i * step + 0.02, y0 + 0.05, u0 + (i + 1) * step - 0.05, y1 - 0.06, m - 0.02, 0, g)
    }
    w.paint(MAT.shutter, [0.8, 0.79, 0.74], 0, h & 0xffff)
    if (sideL) f.left(u0 + 0.03, 0, m, y0, y1)
    if (sideR) f.right(u1 - 0.03, 0, m, y0, y1)
    if (part(h, 3) < 0.4) airConditioner(new Frame(w, f.x(0, D), f.z(0, D), f.tx, f.tz, f.y), (u0 + u1) / 2 - 0.4, 0.12, 0.7)
  }
}

/** What stands about on a balcony. */
function things(f: Frame, d: Design, u0: number, u1: number, D: number, h: number): void {
  const w = f.w, wide = u1 - u0, more = hash(h, 15)
  if (d.style.mixed && part(more, 0) < 0.45) airConditioner(f, part(more, 1) < 0.5 ? u0 + 0.1 : u1 - 0.95, 1.55, 2.2)
  if (part(more, 2) < 0.3) {
    // towels and sheets over the rail
    let u = u0 + 0.3 + wide * 0.4 * part(more, 3)
    for (let i = 0; i < 1 + (more & 3) && u < u1 - 0.7; i++) {
      const g = hash(more, i), size = 0.4 + 0.5 * part(g, 0), long = 0.35 + 0.45 * part(g, 1)
      w.paint(MAT.cloth, CLOTH[g % CLOTH.length]!, 0, g & 0xffff); f.front(u, 1.06 - long, u + size, 1.06, D + 0.035); f.top(u, u + size, D - 0.13, D + 0.035, 1.065); u += size + 0.08
    }
  }
  const blind = blindOf(h)
  if (blind) {
    w.paint(MAT.awning, blind, h & 1); const v = 1.05 + 0.9 * part(h, 2)
    f.front(u0 + 0.05, v, u1 - 0.05, d.rise - 0.2, D - 0.02); f.back(u0 + 0.05, v, u1 - 0.05, d.rise - 0.2, D - 0.035)
  }
  if (part(h, 2) < 0.4) {
    // flower boxes and pots along the parapet
    const n = 1 + (h & 3)
    for (let i = 0; i < n; i++) {
      const g = hash(h, 20 + i), u = u0 + 0.25 + (wide - 0.6) * part(g, 0), r = 0.16 + 0.2 * part(g, 1), v = 0.35 + 0.75 * part(g, 2)
      plant(f, u, v, D - 0.12 - r, r, g)
    }
  }
  if (part(h, 3) < 0.42) {
    const u = u0 + 0.3 + (wide - 1.6) * part(h, 0), white = part(h, 1) < 0.6
    w.paint(MAT.metal, white ? WHITE : [0.35, 0.3, 0.26]); w.ao = 0.75
    f.block(u, u + 0.7, 0.66, 0.7, 0.45, 1.05)
    for (const x of [u - 0.5, u + 0.8]) { f.block(x, x + 0.42, 0.4, 0.44, 0.5, 0.92); f.block(x, x + 0.42, 0.44, 0.82, 0.46, 0.5) }
    w.ao = 1
  } else if (part(h, 3) < 0.62) {
    const u = u0 + 0.3 + Math.max(0, wide - 2.1) * part(h, 1)
    for (let i = 0; i < 7; i++) {
      const g = hash(h, 80 + i)
      w.paint(MAT.cloth, CLOTH[g % CLOTH.length]!, 0, g & 0xffff); w.ao = 0.8
      f.front(u + i * 0.2, 0.95 - 0.5 * part(g, 1), u + i * 0.2 + 0.17, 0.98, 0.75 + 0.1 * (i & 1)); f.top(u + i * 0.2, u + i * 0.2 + 0.17, 0.7, 0.75 + 0.1 * (i & 1), 0.98)
    }
    w.ao = 1
  }
}

/** A round bush of a few faces. */
export function plant(f: Frame, u: number, v: number, dOut: number, r: number, seed: number): void {
  const w = f.w, n = 6
  w.paint(MAT.plant, GREEN[seed % GREEN.length]!, 0, seed & 0xffff); w.ao = 1
  const at = (a: number, lat: number) => {
    const c = Math.cos(lat), x = Math.cos(a) * c, y = Math.sin(lat), z = Math.sin(a) * c, k = r * (0.8 + 0.4 * part(hash(seed, Math.round(a * 9 + lat * 40)), 1))
    return w.add(f.x(u + x * k, dOut + z * k), f.y + v + y * k, f.z(u + x * k, dOut + z * k), f.tx * x + f.nx * z, y, f.tz * x + f.nz * z, a, lat)
  }
  const ring = (lat: number) => Array.from({ length: n }, (_, i) => at((i / n) * 6.283, lat))
  const low = ring(-0.6), mid = ring(0.35), tip = at(0, 1.57)
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    w.tri(low[i]!, mid[i]!, mid[j]!); w.tri(low[i]!, mid[j]!, low[j]!); w.tri(mid[i]!, tip, mid[j]!)
  }
}

function groundCell(f: Frame, d: Design, c: Column): void {
  const w = f.w, s = d.style, H = d.rise, h = hash(c.seed, 0), down = -0.45
  if (c.kind === K.open) {
    // the house stands on pillars, the cars stand under it
    w.paint(MAT.plaster, s.trim, 0, d.seed); f.front(c.u0, H - 0.55, c.u1, H, 0, 0.3, 0.1)
    w.paint(d.b.colour === 7 ? MAT.concrete : MAT.plaster, s.wall, 0, d.seed); f.block(c.u0 - 0.02, c.u0 + 0.38, down, H - 0.5, -0.62, -0.02)
    return
  }
  if (c.kind === K.arch) { archway(f, d, c, 0, down); return }
  skin(w, d, 0, c.accent)
  if (!c.hole) { f.front(c.u0, down, c.u1, H, 0, 0.45, 0.08); return }
  const [x0, b0, x1, b1] = c.hole, a0 = c.u0 + x0, a1 = c.u0 + x1
  f.ring(c.u0, down, c.u1, H, a0, b0, a1, b1, 0, 0.5)
  if (c.kind === K.window || c.kind === K.small || c.kind === K.garden || c.kind === K.laundry) {
    window(f, d, a0, b0, a1, b1, 0.2, h, c, c.kind !== K.small)
    if (c.kind === K.window && part(h, 2) < 0.5) {
      // bars in front of the windows people can reach
      w.paint(MAT.metal, [0.82, 0.82, 0.8])
      for (let u = a0 + 0.06; u < a1; u += 0.13) f.front(u, b0, u + 0.022, b1, 0.02)
      f.box(a0, a1, b0 + 0.3, b0 + 0.33, 0, 0.03); f.box(a0, a1, b1 - 0.3, b1 - 0.27, 0, 0.03)
    }
  } else if (c.kind === K.glass) panes(f, d, a0, b0, a1, b1, 0.18, c, 0)
  else if (c.kind === K.shop) shop(f, d, c, a0, b0, a1, b1)
  else if (c.kind === K.gate) {
    w.ao = 0.75; f.right(a0, -0.16, 0, b0, b1); f.left(a1, -0.16, 0, b0, b1); w.ao = 1
    w.paint(MAT.shutter, [0.66, 0.67, 0.66], 1, h); w.dirt = 0.4; f.front(a0, b0, a1, b1, -0.16); w.dirt = 0
  } else {
    // the way in: a glass door set back under a small roof
    w.ao = 0.6; f.right(a0, -0.7, 0, b0, b1); f.left(a1, -0.7, 0, b0, b1); w.ao = 1
    w.paint(MAT.floor, [0.66, 0.62, 0.55]); f.top(a0, a1, -0.7, 0, b0)
    w.paint(MAT.metal, s.frame); f.ring(a0, b0, a1, b1, a0 + 0.06, b0 + 0.04, a1 - 0.06, b1 - 0.06, -0.62, 0)
    const m = (a0 + a1) / 2; f.front(m - 0.04, b0, m + 0.04, b1, -0.615)
    pane(f, a0 + 0.06, b0 + 0.04, a1 - 0.06, b1 - 0.06, -0.66, 3, h)
    w.paint(MAT.plaster, s.trim, 0, d.seed); f.box(a0 - 0.45, a1 + 0.45, b1 + 0.12, b1 + 0.28, 0, 1.5)
    w.paint(MAT.metal, [0.5, 0.5, 0.5]); f.block(a0 - 0.35, a0 - 0.28, down, b1 + 0.12, 1.33, 1.4); f.block(a1 + 0.28, a1 + 0.35, down, b1 + 0.12, 1.33, 1.4)
  }
}

function shop(f: Frame, d: Design, c: Column, a0: number, b0: number, a1: number, b1: number): void {
  const w = f.w, h = hash(c.seed, 5), colour = SHOP[h % SHOP.length]!, shut = part(h, 1) < 0.22
  if (shut) {
    w.ao = 0.75; f.right(a0, -0.12, 0, b0, b1); f.left(a1, -0.12, 0, b0, b1); w.ao = 1
    w.paint(MAT.shutter, [0.62, 0.63, 0.63], 1, h & 0xffff); w.dirt = 0.4; f.front(a0, b0, a1, b1, -0.12); w.dirt = 0
  } else panes(f, d, a0, b0, a1, b1, 0.3, c, 0)
  // the board over the window
  w.paint(MAT.sign, colour, h & 7, h & 0xffff)
  const v0 = b1 + 0.06, v1 = Math.min(b1 + 0.6, d.rise - 0.03)
  panel(f, c.u0 + 0.06, v0, c.u1 - 0.06, v1, 0.16)
  w.paint(MAT.metal, colour); f.top(c.u0 + 0.06, c.u1 - 0.06, 0, 0.16, v1); f.left(c.u0 + 0.06, 0, 0.16, v0, v1); f.right(c.u1 - 0.06, 0, 0.16, v0, v1)
  if (part(h, 2) < 0.62) {
    const out = 1.1 + 0.6 * part(h, 3)
    w.paint(MAT.awning, part(h, 3) < 0.5 ? colour : [0.8, 0.77, 0.7], h & 1)
    f.top(c.u0 + 0.1, c.u1 - 0.1, 0.14, out, b1 + 0.02, b1 - 0.42); f.front(c.u0 + 0.1, b1 - 0.64, c.u1 - 0.1, b1 - 0.42, out)
  }
}
