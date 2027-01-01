/** What the survey has measured on the ground itself: the fields of the sports courts with their colours, and the walk by the sea, strip by strip. */
import type { Net } from '../../src/view/city/plots.ts'
import { above565 } from './looks.ts'

export interface Court { x: number; z: number; what: string; size: [number, number]; turn: number; colour: string; border: string; fields?: { x: number; z: number; size: [number, number]; turn: number; colour: string }[] }
/** a line along the edge to the sand, and strips beside it: from, to (metres towards the land), what, colour */
export interface Walk { p: [number, number][]; section: [number, number, string, string][] }

/** `fill`: a rectangle of a colour (565), how: 0 paint, 1 small stones, 2 slabs, 3 cast concrete; `line`: white paint; where it is worn the colour below shows */
export interface Draw {
  fill(x: number, z: number, heading: number, length: number, width: number, colour: number, how: 0 | 1 | 2 | 3): void
  line(x: number, z: number, heading: number, length: number, below?: number): void
}

/** degrees from east towards south, as a heading */
const heading = (turn: number): number => Math.PI / 2 - (turn * Math.PI) / 180

export function courts(list: Court[], draw: Draw): void {
  for (const c of list) {
    if (c.what === 'skate') continue
    const fields = c.fields ?? [{ x: c.x, z: c.z, size: [c.size[0] * 0.9, c.size[1] * 0.86] as [number, number], turn: c.turn, colour: '' }]
    for (const f of fields) if (f.colour) draw.fill(f.x, f.z, heading(f.turn), f.size[0], f.size[1], above565(f.colour), 0)
    for (const f of fields) lines(c.what, f.x, f.z, heading(f.turn), f.size[0], f.size[1], f.colour ? above565(f.colour) : undefined, draw)
  }
}

/** where a net is stretched across the field, 91 cm beyond its lines */
export const nets = (list: Court[]): Net[] => list.filter((c) => c.what === 'tennis').flatMap((c) => (c.fields ?? []).map((f) => { const h = heading(f.turn); return { x: f.x, z: f.z, tx: Math.cos(h), tz: -Math.sin(h), half: 6.4 } }))

function lines(what: string, x: number, z: number, h: number, long: number, wide: number, below: number | undefined, draw: Draw): void {
  const s = Math.sin(h), c = Math.cos(h)
  // u along the field, v across it
  const along = (u: number, v: number, l: number): void => draw.line(x + s * u + c * v, z + c * u - s * v, h, l, below), across = (u: number, v: number, l: number): void => draw.line(x + s * u + c * v, z + c * u - s * v, h + Math.PI / 2, l, below)
  const arc = (u: number, v: number, r: number, from: number, to: number): void => {
    const n = Math.max(6, Math.round(((to - from) * r) / 0.6))
    // `a` from the direction of the field towards its left side
    for (let i = 0; i < n; i++) { const a = from + ((to - from) * (i + 0.5)) / n, p = u + Math.cos(a) * r, q = v + Math.sin(a) * r; draw.line(x + s * p + c * q, z + c * p - s * q, h + a + Math.PI / 2, ((to - from) * r) / n + 0.03, below) }
  }
  const frame = (a: number, b: number): void => { along(0, b, 2 * a); along(0, -b, 2 * a); across(a, 0, 2 * b); across(-a, 0, 2 * b) }
  if (what === 'tennis') {
    frame(11.88, 5.48); along(0, 4.11, 23.77); along(0, -4.11, 23.77); across(6.4, 0, 8.23); across(-6.4, 0, 8.23); along(0, 0, 12.8)
    return
  }
  const a = long / 2 - 0.6, b = wide / 2 - 0.5
  if (a < 5 || b < 3.5) return
  frame(a, b)
  if (what === 'football') {
    across(0, 0, 2 * b); arc(0, 0, Math.min(3, b * 0.4), 0, 2 * Math.PI)
    for (const k of [1, -1]) arc(k * a, 0, Math.min(6, b * 0.7), k > 0 ? Math.PI / 2 : -Math.PI / 2, k > 0 ? Math.PI * 1.5 : Math.PI / 2)
    return
  }
  // one basket on a square field, two on a long one
  const two = long > wide * 1.35
  if (two) { across(0, 0, 2 * b); arc(0, 0, 1.8, 0, 2 * Math.PI) }
  for (const k of two ? [1, -1] : [1]) {
    along(k * (a - 2.9), 2.45, 5.8); along(k * (a - 2.9), -2.45, 5.8); across(k * (a - 5.8), 0, 4.9); arc(k * (a - 5.8), 0, 1.8, k > 0 ? Math.PI / 2 : -Math.PI / 2, k > 0 ? Math.PI * 1.5 : Math.PI / 2)
    if (b > 6.6) arc(k * (a - 1.6), 0, Math.min(6.75, b - 0.3), k > 0 ? Math.PI / 2 : -Math.PI / 2, k > 0 ? Math.PI * 1.5 : Math.PI / 2)
  }
}

/** Only what is paved: the lawns and hedges between the strips are pieces of the map. */
export function promenade(list: Walk[], draw: Draw): void {
  for (const { p, section } of list) for (const [d0, d1, what, colour] of section) {
    if (d0 < 0 || /lawn|hedge|shrub|wall/.test(what)) continue
    const how = /paver/.test(what) ? 1 : /slabs/.test(what) ? 2 : 3, mid = (d0 + d1) / 2
    // the middle of the strip, moved to the side of the land: east
    const q = p.map(([x, z], i): [number, number] => {
      const n = [i - 1, i].filter((k) => k >= 0 && k + 1 < p.length).map((k) => { const dx = p[k + 1]![0] - p[k]![0], dz = p[k + 1]![1] - p[k]![1], l = Math.hypot(dx, dz), t = dz > 0 ? 1 : -1; return [(t * dz) / l, (-t * dx) / l] as const }), nx = n.reduce((a, v) => a + v[0], 0) / n.length, nz = n.reduce((a, v) => a + v[1], 0) / n.length, l2 = nx * nx + nz * nz
      return [x + (nx * mid) / l2, z + (nz * mid) / l2]
    })
    for (let i = 1; i < q.length; i++) {
      const [ax, az] = q[i - 1]!, [bx, bz] = q[i]!, l = Math.hypot(bx - ax, bz - az), many = Math.ceil(l / 60)
      // a little longer than it is: the joints at the bends are covered
      for (let k = 0; k < many; k++) { const o = (k + 0.5) / many; draw.fill(ax + (bx - ax) * o, az + (bz - az) * o, Math.atan2(bx - ax, bz - az), l / many + (many > 1 ? 0.02 : Math.min(2.4, (d1 - d0) * 0.16)), d1 - d0, above565(colour), how) }
    }
  }
}
