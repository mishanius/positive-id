/** What the ground consists of, and what lies on it: the numbers that the shader, the page and tools/city share. */
import type { GroundLayer } from '../../contracts.ts'

export const LAYER: Record<Exclude<GroundLayer, 'water'> | 'kerb' | 'under', number> = {
  asphalt: 0, parking: 1, pavement: 2, plaza: 3, path: 4, grass: 5, soil: 6, sand: 7, court: 8, playground: 9, kerb: 10, under: 11,
}
export const DECAL = { none: 0, paint: 1, arrow: 2, triangles: 3, manhole: 4, patch: 5, oil: 6, pit: 7, gully: 8, crack: 9, skid: 10, studs: 11, trail: 12, kerb: 13, track: 14, fill: 15 } as const
/** in the same byte of the land itself: this piece of grass is known to be a lawn, or dry; this paving is a public square; this sand lies behind the beach; this pavement is grey; this small
 * piece of green is a planted bed, or an island between parked cars */
export const LAWN = 20, DRY = 21, SQUARE = 22, DUNES = 23, GREY = 24, BED = 25

/** half side of the square with the fine maps, and of the one around it with the coarse map, in metres */
export const HALF = 704, BELT = 1760
/** the map is drawn in centimetres */
export const GRID = 0.01
