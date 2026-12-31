import type { GroundLayer } from '../contracts.ts'
import { type Sheet, SHEET_LAYERS } from '../world/read.ts'

const [ASPHALT, PAVEMENT, SAND] = (['asphalt', 'pavement', 'sand'] as const).map((l) => SHEET_LAYERS.indexOf(l)), NONE = 15
/** so many cells of the map share one height of the beach, the only ground that slopes */
const COARSE = 4

/**
 * What lies where, and how high: one fine map of the centre and a coarser one of the city around it. People stand on it, so a pavement is a
 * pavement and not a line where feet sink in. Without maps (tests) everything is flat ground without a name.
 */
export class Ground {
  private inner: Sheet | null
  private outer: Sheet | null

  constructor(inner: Sheet | null = null, outer: Sheet | null = null) { this.inner = inner; this.outer = outer }

  private sheet(x: number, z: number): Sheet | null { return this.inner && Math.abs(x) < this.inner.half && Math.abs(z) < this.inner.half ? this.inner : this.outer }

  private kind(s: Sheet | null, x: number, z: number): number {
    if (!s) return NONE
    const col = Math.floor((x + s.half) / s.cell), row = Math.floor((z + s.half) / s.cell)
    if (col < 0 || row < 0 || col >= s.n || row >= s.n) return NONE
    const cell = row * s.n + col, two = s.kinds[cell >> 1]
    return cell & 1 ? two >> 4 : two & 15
  }

  height(x: number, z: number): number {
    const s = this.sheet(x, z), kind = this.kind(s, x, z)
    if (kind === NONE) return 0
    return kind === SAND ? s!.beach[Math.floor((z + s!.half) / s!.cell / COARSE) * Math.ceil(s!.n / COARSE) + Math.floor((x + s!.half) / s!.cell / COARSE)] : s!.levels[kind]
  }

  /** The floor under somebody on a way: the map around the centre is too coarse to ask it for a kerb, there the way itself says it. */
  floor(x: number, z: number, crossing: boolean): number {
    const s = this.sheet(x, z)
    return s && s === this.outer ? s.levels[crossing ? ASPHALT : PAVEMENT] : this.height(x, z)
  }

  layer(x: number, z: number): GroundLayer | undefined { return SHEET_LAYERS[this.kind(this.sheet(x, z), x, z)] }
}
