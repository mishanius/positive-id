/** What the survey has seen of the real houses, turned into what the grammar of the game understands. */
import type { Building, CityData } from '../../src/contracts.ts'
import { SHUTTERS } from '../../src/view/city/design.ts'
import type { Look } from '../../src/view/city/looks.ts'
import type { RGB } from '../../src/view/city/mesh.ts'
import { inside } from '../../src/view/city/poly.ts'
import { hash, Rand } from '../../src/view/city/rand.ts'

interface Seen {
  at: [number, number]; wall?: string; wall_lit?: boolean; second?: string; sure_looks?: number; stone?: number; balconies?: string; rail?: string; closed?: string; shutters?: string; frames?: string; ground?: string; special?: string
  roof?: { kind: string; colour: string; sure: number }
}
export interface Facts { buildings: Record<string, Seen>; ground?: { raster?: Raster; areas?: { kind: string; x: number; z: number; area: number; colour: string }[] }; ring?: { roofs?: Record<string, [string, string]>; raster?: Raster } }
/** a letter for every few metres of ground, rows from north to south: L lawn, D dry grass …; small letters lie under a tree */
export interface Raster { x0: number; z0: number; cell: number; rows: string[] }

const light = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), dark = (v: number): number => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)
/**
 * From above the darker things look brighter than they are: haze, and the curve of the picture. With this law asphalt, earth, lawns, sand and paving come
 * out in the finished picture of the game as they do in the real one.
 */
const above = (hex: string): [number, number, number] => [1, 3, 5].map((i) => 0.8 * light(parseInt(hex.slice(i, i + 2), 16) / 255) ** 1.465) as [number, number, number]
/** a photograph shows how bright something is in the sun; paint is less: `k` is measured, white plaster has 0.62 */
const paint = (hex: string, k: number, most = 0.7): RGB => {
  const c = [1, 3, 5].map((i) => light(parseInt(hex.slice(i, i + 2), 16) / 255) * k), m = Math.max(...c)
  return c.map((v) => dark(m > most ? (v * most) / m : v)) as unknown as RGB
}
/**
 * The paint of a wall. In drone pictures of the place white and cream houses in the sun are nearly white, whatever the street pictures say: those are
 * darker, and yellowed by the ground before the house. `grey`: how much of the colour is taken out.
 */
const wallPaint = (hex: string, grey = 0.35): RGB => {
  const c = [1, 3, 5].map((i) => light(parseInt(hex.slice(i, i + 2), 16) / 255) * 1.14), l = 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!, v = c.map((q) => q + (l - q) * grey), m = Math.max(...v)
  return v.map((q) => dark(m > 0.8 ? (q * 0.8) / m : q)) as unknown as RGB
}
/** the survey's notes on single houses; gates and single arched windows do not count */
const FRONTS: [RegExp, NonNullable<Look['front']>][] = [
  [/arched windows/i, 'arches'], [/arcade|arched ground/i, 'arcade'], [/dark glass from foot to top/i, 'glass'], [/floors turn/i, 'turn'], [/run in waves/i, 'waves'], [/step from floor to floor/i, 'steps'], [/leans out/i, 'lean'], [/level bands of balconies/i, 'level'], [/rounded corner tower with curved/i, 'round'], [/upright ribs|dome crown|stepped crown/i, 'ribs'], [/straight, small box/i, 'sides'],
]
/** how bright a colour looks, 0..255 */
const shine = (hex: string): number => [1, 3, 5].reduce((a, k, j) => a + parseInt(hex.slice(k, k + 2), 16) * [0.299, 0.587, 0.114][j]!, 0)
const nearest = (hex: string): number => { const c = paint(hex, 1, 1), d = SHUTTERS.map((s) => Math.hypot(s[0] - c[0], s[1] - c[1], s[2] - c[2])); return d.indexOf(Math.min(...d)) }
const word = <T extends string>(v: string | undefined, ...known: T[]): T | undefined => known.find((k) => k === v)

/** one look for every house out to `reach`; what nobody has seen is borrowed from a house of the same kind and about the same height */
export function looksOf(data: CityData, facts: Facts, reach: number): (Look | null)[] {
  const seen = new Map<number, Look>()
  for (const [k, f] of Object.entries(facts.buildings)) {
    const i = +k, b = data.buildings[i]
    if (!b?.near) continue
    const n = b.p.length / 2, x = b.p.reduce((a, v, q) => a + (q % 2 ? 0 : v), 0) / n, z = b.p.reduce((a, v, q) => a + (q % 2 ? v : 0), 0) / n
    if (Math.hypot(x - f.at[0], z - f.at[1]) > 25 || (f.sure_looks ?? 0) < 0.4 || !f.wall) continue
    const l: Look = {
      // only seen in the shade: half of the difference to a common wall is a guess
      wall: f.wall_lit ? wallPaint(f.wall) : wallPaint(f.wall).map((v, q) => v * 0.6 + [0.88, 0.87, 0.84][q]! * 0.4) as unknown as RGB,
      balconies: word(f.balconies, 'none', 'full', 'middle', 'sides'), rail: word(f.rail, 'glass', 'solid', 'bars'), closed: word(f.closed, 'none', 'some', 'most'), frames: word(f.frames, 'white', 'brown', 'dark', 'silver'), ground: word(f.ground, 'wall', 'lobby', 'shops', 'flats', 'columns'),
    }
    // the darker part of a wall: nine times of ten that is the shade in its recesses, and only the others are paint
    if (f.second && shine(f.second) > 0.6 * shine(f.wall)) l.second = wallPaint(f.second, 0.15)
    const front = b.kind === 'villa' ? undefined : FRONTS.find(([words]) => words.test(f.special ?? ''))?.[1]
    if (front) l.front = front
    if (f.stone !== undefined) l.stone = f.stone
    if (f.shutters) l.shutters = nearest(f.shutters)
    seen.set(i, l)
  }
  const roof = (i: number, b: Building): RGB | undefined => {
    const own = facts.buildings[i]?.roof, [kind, colour] = b.near ? [own && own.sure > 0.5 ? own.kind : '', own?.colour] : (facts.ring?.roofs?.[i] ?? ['', ''])
    if (!kind || !colour) return undefined
    // both are measured on the finished picture: the shader darkens tiles by its pattern and brightens whitewash
    // fresh whitewash burns out in that picture: in the drone's it is as bright as a white wall, more than twice as light as the roofs just below it
    const white = Math.min(1, Math.max(0, (shine(colour) - 200) / 14))
    return b.roof === 'tiled' && kind !== 'tiled' ? undefined : (above(colour).map((v) => dark(Math.min(0.8, v * (b.roof === 'tiled' ? 1.12 : 0.76 + 0.92 * white)))) as unknown as RGB)
  }
  const lend = [...seen].map(([i, l]) => ({ b: data.buildings[i]!, l }))
  return data.buildings.map((b, i) => {
    if (!b.near && Math.hypot(b.p[0]!, b.p[1]!) >= reach) return null
    let l = seen.get(i)
    if (!l) {
      const r = new Rand(hash(i, 2027)), same = lend.filter((q) => q.b.kind === b.kind), from = (same.length > 4 ? same : lend).slice().sort((p, q) => Math.abs(p.b.floors - b.floors) - Math.abs(q.b.floors - b.floors)).slice(0, 14)
      const k = r.range(0.95, 1.04), o = from.length ? r.pick(from).l : {}
      l = { ...o, ...(o.wall ? { wall: o.wall.map((v) => Math.min(0.92, v * k)) as unknown as RGB } : {}) }
    }
    const top = roof(i, b)
    return top ? { ...l, roof: top } : l
  })
}

/** the same in 5, 6 and 5 bits of red, green and blue: that fits into the number of a piece of ground */
export const above565 = (hex: string): number => { const [r, g, b] = above(hex).map(dark) as [number, number, number]; return (Math.round(r * 31) << 11) | (Math.round(g * 63) << 5) | Math.round(b * 31) }

/** What a sports court (or the floor of a playground) is painted with, as 5, 6 and 5 bits of red, green and blue: as it was seen (in the map, or in the survey's list), or by chance one of the usual ones. */
export function floors(data: CityData, facts: Facts & { courts?: { x: number; z: number; border: string }[] }): (court: boolean, x: number, z: number) => number {
  const usual = { court: ['#8a8883', '#9d9a92', '#5f7a66', '#5b7488', '#93705f'], play: ['#b3b1a8', '#bab6ae', '#a98d78'] }
  return (court, x, z) => {
    const round = court ? facts.courts?.find((c) => Math.hypot(c.x - x, c.z - z) < 15) : undefined
    if (round) return above565(round.border)
    const kind = court ? 'court' : 'playground', own = (data.areas as { kind: string; p: number[]; colour?: number }[]).find((a) => a.kind === kind && a.colour !== undefined && inside(a.p, x, z)), seen = (facts.ground?.areas ?? []).filter((a) => a.kind === kind).map((a) => ({ a, d: Math.hypot(a.x - x, a.z - z) })).sort((p, q) => p.d - q.d)[0]
    const hex = own ? `#${own.colour!.toString(16).padStart(6, '0')}` : seen && seen.d < 30 ? seen.a.colour : new Rand(hash(Math.round(x), Math.round(z))).pick(usual[court ? 'court' : 'play'])
    return above565(hex)
  }
}

/** 1 lawn, 2 dry grass, 0 nobody knows, for a point on the ground */
export function greens(facts: Facts): (x: number, z: number) => number {
  const at = (r: Raster | undefined, x: number, z: number): string => (r && r.rows[Math.floor((z - r.z0) / r.cell)]?.[Math.floor((x - r.x0) / r.cell)]) || '.'
  return (x, z) => { let c = at(facts.ground?.raster, x, z); if (c === '.') c = at(facts.ring?.raster, x, z); return c === 'L' || c === 'l' ? 1 : c === 'D' || c === 'd' || c === 'B' || c === 'b' ? 2 : 0 }
}
