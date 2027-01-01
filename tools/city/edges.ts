/** What stands at the outer edge of a pavement: walls, fences and hedges that the survey has seen from the street, each side of each street for itself. */
import type { Edge } from '../../src/view/city/plots.ts'

/** a street: its middle line, and for each side (seen in the direction of the line) what its edge is and how high, how far from the line it stands … */
export interface Street {
  where: string; p: [number, number][]
  left_edge?: [string, number]; left_edge_at?: number; left_edge_colour?: string; left_open?: number; left_above?: string
  right_edge?: [string, number]; right_edge_at?: number; right_edge_colour?: string; right_open?: number; right_above?: string
}
const KINDS = ['stone wall', 'white wall', 'bar fence', 'hedge'] as const

export function edgesOf(strips: Street[]): (x: number, z: number) => Edge | undefined {
  /** start, direction and length of a straight piece; 1: the left side is meant, -1: the right one; metres to the edge where they are known */
  const sides: { x: number; z: number; ex: number; ez: number; l: number; sign: number; at: number | undefined; edge: Edge }[] = []
  for (const s of strips) if (s.where === 'street') for (const side of ['left', 'right'] as const) {
    const seen = s[`${side}_edge`]
    if (!seen) continue
    const what = KINDS.find((k) => k === seen[0]) ?? 'open', edge: Edge = { what, high: seen[1], open: s[`${side}_open`] ?? 0, hedge: s[`${side}_above`] === 'hedge', colour: s[`${side}_edge_colour`] }
    for (let i = 1; i < s.p.length; i++) {
      const [ax, az] = s.p[i - 1]!, [bx, bz] = s.p[i]!, l = Math.hypot(bx - ax, bz - az)
      if (l > 0.5) sides.push({ x: ax, z: az, ex: (bx - ax) / l, ez: (bz - az) / l, l, sign: side === 'left' ? 1 : -1, at: what === 'open' ? undefined : s[`${side}_edge_at`], edge })
    }
  }
  return (x, z) => {
    let best: Edge | undefined, least = 3.6
    for (const s of sides) {
      // north is up: for a street to the north, west is left
      const dx = x - s.x, dz = z - s.z, along = dx * s.ex + dz * s.ez, off = s.sign * (dx * s.ez - dz * s.ex)
      if (off < 1 || along < -2 || along > s.l + 2) continue
      const miss = s.at === undefined ? (off < 11 ? 3.5 : 99) : Math.abs(off - s.at)
      if (miss < least) { least = miss; best = s.edge }
    }
    return best
  }
}
