import type { HudState } from '../contracts.ts'

/** What the marked areas mean for the picture at this moment. */
export interface Outlook {
  /** the ground under the cross */
  x: number; z: number
  /** the area the camera looks into, as a number in `hints`, or -1 */
  inside: number
  /** when no area is in the picture: the way to the nearest one, as an angle on the screen (0 right, clockwise) and in metres to its edge; x, z is its middle */
  way: { angle: number; metres: number; x: number; z: number } | null
}

/** The ground under the cross: where the diagonals of the ground in the picture meet. */
export function under(f: number[]): [number, number] {
  const [ax, az, bx, bz, cx, cz, dx, dz] = f
  const px = cx - ax, pz = cz - az, qx = dx - bx, qz = dz - bz, n = px * qz - pz * qx
  if (Math.abs(n) < 1e-6) return [(ax + bx + cx + dx) / 4, (az + bz + cz + dz) / 4]
  const t = ((bx - ax) * qz - (bz - az) * qx) / n
  return [ax + px * t, az + pz * t]
}

function within(f: number[], x: number, z: number): boolean {
  let odd = false
  for (let i = 0, j = 6; i < 8; j = i, i += 2) if (f[i + 1] > z !== f[j + 1] > z && x < ((f[j] - f[i]) * (z - f[i + 1])) / (f[j + 1] - f[i + 1]) + f[i]) odd = !odd
  return odd
}

export function outlook(s: Pick<HudState, 'footprint' | 'hints' | 'sight'>): Outlook {
  const f = s.footprint, [x, z] = under(f)
  let inside = -1, best = -1, near = Infinity, seen = false
  s.hints?.forEach((h, i) => {
    const far = Math.hypot(h.x - x, h.z - z), edge = far - h.r
    if (edge < near) { near = edge; best = i; if (edge <= 0) inside = i }
    // the place of the area that is nearest to the cross: when it is in the picture, a part of the area is
    const k = Math.max(0, edge) / Math.max(far, 1e-6)
    if (edge <= 0 || within(f, x + (h.x - x) * k, z + (h.z - z) * k)) seen = true
  })
  if (best < 0 || seen) return { x, z, inside, way: null }
  const h = s.hints![best], dx = h.x - x, dz = h.z - z, sin = Math.sin(s.sight.azimuth), cos = Math.cos(s.sight.azimuth)
  // on the screen up is the direction of view, and the ground is seen at an angle: what lies ahead looks nearer
  const right = -dx * cos + dz * sin, up = (dx * sin + dz * cos) * Math.sin(s.sight.depression)
  return { x, z, inside, way: { angle: Math.atan2(-up, right), metres: near, x: h.x, z: h.z } }
}
