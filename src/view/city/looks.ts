/** What a house really looks like, as far as somebody has seen it; the rest is thrown with the dice of design.ts. 20 bytes a house. */
import type { RGB } from './mesh.ts'

export interface Look {
  /** paint of the walls, a second colour (balconies, edges, single columns), and the roof */
  wall?: RGB; second?: RGB; roof?: RGB
  /** the lowest floors that are clad in stone; 99: all */
  stone?: number
  balconies?: 'none' | 'full' | 'middle' | 'sides'
  rail?: 'glass' | 'solid' | 'bars'
  /** balconies that have been closed with windows */
  closed?: 'none' | 'some' | 'most'
  frames?: 'white' | 'brown' | 'dark' | 'silver'
  /** number of the shutters' colour in SHUTTERS (design.ts) */
  shutters?: number
  ground?: 'wall' | 'lobby' | 'shops' | 'flats' | 'columns'
  /** something special: round arches along the street or on every floor; the towers of towers.ts; ribs of stone; balconies only to the east and west */
  front?: 'arcade' | 'arches' | 'glass' | 'turn' | 'waves' | 'steps' | 'lean' | 'level' | 'round' | 'ribs' | 'sides'
}
export const LOOK_BYTES = 20
/** 0 is always: nobody knows */
const WORDS = {
  balconies: ['', 'none', 'full', 'middle', 'sides'], rail: ['', 'glass', 'solid', 'bars'], closed: ['', 'none', 'some', 'most'], frames: ['', 'white', 'brown', 'dark', 'silver'], ground: ['', 'wall', 'lobby', 'shops', 'flats', 'columns'], front: ['', 'arcade', 'arches', 'glass', 'turn', 'waves', 'steps', 'lean', 'level', 'round', 'ribs', 'sides'],
} as const

export function writeLook(l: Look, out: Uint8Array, at: number): void {
  const rgb = (c: RGB | undefined, k: number): void => { if (c) { out[at + k] = 1; for (let i = 0; i < 3; i++) out[at + k + 1 + i] = Math.round(Math.min(1, Math.max(0, c[i]!)) * 255) } }
  rgb(l.wall, 0); rgb(l.second, 4); rgb(l.roof, 8)
  out[at + 12] = l.stone === undefined ? 0 : l.stone + 1; out[at + 13] = l.shutters === undefined ? 0 : l.shutters + 1
  ;(['balconies', 'rail', 'closed', 'frames', 'ground', 'front'] as const).forEach((k, i) => { out[at + 14 + i] = Math.max(0, (WORDS[k] as readonly string[]).indexOf(l[k] ?? '')) })
}

export function readLook(b: Uint8Array, at: number): Look {
  const l: Look = {}, rgb = (k: number): RGB | undefined => (b[at + k] ? [b[at + k + 1]! / 255, b[at + k + 2]! / 255, b[at + k + 3]! / 255] : undefined)
  l.wall = rgb(0); l.second = rgb(4); l.roof = rgb(8)
  if (b[at + 12]) l.stone = b[at + 12]! - 1
  if (b[at + 13]) l.shutters = b[at + 13]! - 1
  ;(['balconies', 'rail', 'closed', 'frames', 'ground', 'front'] as const).forEach((k, i) => { const w = WORDS[k][b[at + 14 + i]!]; if (w) (l as Record<string, string>)[k] = w })
  return l
}
