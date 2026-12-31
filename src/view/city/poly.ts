/** Outlines as flat lists x0, z0, x1, z1 …, seen from above counter-clockwise in (x, -z): the inside is on the left. */
import { ShapeUtils, Vector2 } from 'three'

export const signedArea = (p: number[]): number => {
  let a = 0
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j]! * -p[i + 1]! - p[i]! * -p[j + 1]!
  return a / 2
}

/** Without double points, points on a straight line and needles, in the right order. */
export function clean(p: number[]): number[] {
  const src = signedArea(p) < 0 ? reversed(p) : p
  const out: number[] = []
  const n = src.length / 2
  for (let i = 0; i < n; i++) {
    const x = src[i * 2]!, z = src[i * 2 + 1]!, k = out.length
    if (k && Math.hypot(x - out[k - 2]!, z - out[k - 1]!) < 0.08) continue
    out.push(x, z)
  }
  if (out.length > 2 && Math.hypot(out[0]! - out[out.length - 2]!, out[1]! - out[out.length - 1]!) < 0.08) out.length -= 2
  for (let i = 0; i < out.length && out.length > 6;) {
    const m = out.length, ax = out[(i + m - 2) % m]!, az = out[(i + m - 1) % m]!, bx = out[i]!, bz = out[i + 1]!, cx = out[(i + 2) % m]!, cz = out[(i + 3) % m]!
    const ux = bx - ax, uz = bz - az, vx = cx - bx, vz = cz - bz
    const bend = Math.abs(ux * vz - uz * vx) / (Math.hypot(ux, uz) * Math.hypot(vx, vz) || 1)
    // straight on, or a needle that comes back on itself
    if (ux * vx + uz * vz > 0 ? bend < 0.012 : bend < 0.12) out.splice(i, 2)
    else i += 2
  }
  return out
}

function reversed(p: number[]): number[] {
  const out: number[] = []
  for (let i = p.length - 2; i >= 0; i -= 2) out.push(p[i]!, p[i + 1]!)
  return out
}

/** Moves every side inwards by d (outwards when negative). Good for small d; sharp corners are cut. */
export function inset(p: number[], d: number): number[] {
  const n = p.length, out: number[] = []
  for (let i = 0; i < n; i += 2) {
    const ax = p[(i + n - 2) % n]!, az = p[(i + n - 1) % n]!, bx = p[i]!, bz = p[i + 1]!, cx = p[(i + 2) % n]!, cz = p[(i + 3) % n]!
    const la = Math.hypot(bx - ax, bz - az) || 1, lb = Math.hypot(cx - bx, cz - bz) || 1
    // outward normals of the two sides
    const nax = -(bz - az) / la, naz = (bx - ax) / la, nbx = -(cz - bz) / lb, nbz = (cx - bx) / lb
    const k = Math.max(1 + nax * nbx + naz * nbz, 0.3)
    out.push(bx - ((nax + nbx) * d) / k, bz - ((naz + nbz) * d) / k)
  }
  return out
}

export function inside(p: number[], x: number, z: number): boolean {
  let c = false
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const zi = p[i + 1]!, zj = p[j + 1]!
    if (zi > z !== zj > z && x < ((p[j]! - p[i]!) * (z - zi)) / (zj - zi) + p[i]!) c = !c
  }
  return c
}

/** distance from a point to the nearest side */
export function edgeDistance(p: number[], x: number, z: number): number {
  let best = Infinity
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) best = Math.min(best, segmentDistance(p[j]!, p[j + 1]!, p[i]!, p[i + 1]!, x, z))
  return best
}
export function segmentDistance(ax: number, az: number, bx: number, bz: number, x: number, z: number): number {
  const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz
  const t = l ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / l)) : 0
  return Math.hypot(x - ax - t * dx, z - az - t * dz)
}

/** direction of the long axis, from the sides themselves: most houses have right angles */
export function mainAxis(p: number[]): number {
  let c = 0, s = 0, best = 0, angle = 0
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const dx = p[i]! - p[j]!, dz = p[i + 1]! - p[j + 1]!, l = Math.hypot(dx, dz), a = Math.atan2(dz, dx)
    c += l * Math.cos(4 * a); s += l * Math.sin(4 * a)
    if (l > best) { best = l; angle = a }
  }
  const mean = Math.atan2(s, c) / 4
  // of the four directions the mean allows, the one along the longest side
  return mean + Math.round((angle - mean) / (Math.PI / 2)) * (Math.PI / 2)
}

/** box around the outline along `angle`: centre, half sizes */
export function boxAround(p: number[], angle: number): { x: number; z: number; a: number; b: number } {
  const c = Math.cos(angle), s = Math.sin(angle)
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity
  for (let i = 0; i < p.length; i += 2) {
    const u = p[i]! * c + p[i + 1]! * s, v = -p[i]! * s + p[i + 1]! * c
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v)
  }
  const u = (u0 + u1) / 2, v = (v0 + v1) / 2
  return { x: u * c - v * s, z: u * s + v * c, a: (u1 - u0) / 2, b: (v1 - v0) / 2 }
}

export function centre(p: number[]): [number, number] {
  let x = 0, z = 0
  for (let i = 0; i < p.length; i += 2) { x += p[i]!; z += p[i + 1]! }
  return [(x * 2) / p.length, (z * 2) / p.length]
}

/** triangles as corner numbers, facing up */
export function triangulate(p: number[], hole?: number[]): number[] {
  const ring = (q: number[]) => { const r: Vector2[] = []; for (let i = 0; i < q.length; i += 2) r.push(new Vector2(q[i]!, -q[i + 1]!)); return r }
  return ShapeUtils.triangulateShape(ring(p), hole ? [ring(hole)] : []).flat()
}
