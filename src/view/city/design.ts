/**
 * What a house looks like, worked out from its outline, floors, colour and seed: a small grammar of columns that run up the walls.
 * The detailed mesh (detail.ts), the simple one (simple.ts) and the roof (roof.ts) are three drawings of the same design.
 */
import type { Building } from '../../contracts.ts'
import { boxAround, clean, mainAxis, signedArea } from './poly.ts'
import type { Look } from './looks.ts'
import { ribsOf, towerOf, type Tower } from './towers.ts'
import { hash, part, Rand } from './rand.ts'
import type { RGB } from './mesh.ts'

export const K = {
  blank: 0, window: 1, small: 2, laundry: 3, balcony: 4, stair: 5, glass: 6, shop: 7, lobby: 8, open: 9, gate: 10, garden: 11, arch: 13,
} as const
export type Kind = (typeof K)[keyof typeof K]

/** An opening in a column: from the left edge of the column and from the floor, in metres. */
export type Hole = readonly [a0: number, b0: number, a1: number, b1: number]
export interface Column { kind: Kind; u0: number; u1: number; seed: number; hole: Hole | null; accent: boolean }
export interface Wall {
  ox: number; oz: number; tx: number; tz: number; length: number
  up: Column[]
  low: Column[]
  /** does the house turn away at the start and the end of this wall (an outer corner)? */
  outer: [boolean, boolean]
  /** a balcony goes round the corner at the start and the end */
  wrap: [boolean, boolean]
  /** hidden behind the house next door */
  hidden: boolean
}
export interface Style {
  wall: RGB; accent: RGB; trim: RGB; stone: RGB
  /** the parapets of the balconies: large, and the first thing an owner paints in another colour */
  front: RGB
  /** the lowest floors that are clad in stone; 99: all */
  stoneFloors: number
  /** 0 none, 1 painted, 2 standing out from the wall */
  band: 0 | 1 | 2
  frame: RGB; shutter: RGB
  /** number of the shutter's colour in SHUTTERS */
  tone: number
  rail: 'solid' | 'bars' | 'glass' | 'half'
  railColour: RGB
  balcony: number
  ground: 'flats' | 'open' | 'shops' | 'solid'
  /** 0 white paint, 1 bitumen sheets, 2 gravel, 3 concrete tiles, 4 reddish-brown paint; and its colour on the whole */
  deck: 0 | 1 | 2 | 3 | 4
  top: RGB
  /** old house: every flat has changed its own windows, closed its balcony, hung up its air conditioner */
  mixed: boolean
  /** 0..1: share of the balconies that have been closed with windows */
  closed: number
  /** 0..1: how long ago it was painted */
  grime: number
}
/** The walled yard of a villa: a rectangle along the house's axis, metres from the middle of the house. */
export interface Garden {
  x: number; z: number; axis: number
  u0: number; u1: number; v0: number; v1: number
  /** which borders have a wall: low u, high u, low v, high v; the street side has the gate */
  walls: [boolean, boolean, boolean, boolean]; street: number; high: number
  /** the house itself, half sizes */
  a: number; b: number
}
export interface Design {
  b: Building
  /** a roof of red tiles */
  tiled: boolean
  garden: Garden | null
  /** long houses: every staircase looks after its own piece of roof */
  sections: number
  p: number[]
  walls: Wall[]
  style: Style
  seed: number
  /** height of the lowest floor, of one floor, and of the roof surface */
  base: number; rise: number; deck: number
  area: number
  /** floors with outlines of their own, a wall of glass, ribs (towers.ts); with slabs or glass it stands for the walls */
  tower: Tower | null
  /** where stairs come out on the roof: x, z, direction of the wall they lie at */
  stairs: { x: number; z: number; tx: number; tz: number }[]
}

/** What the grammar has to know about the surroundings. */
export interface Site {
  /** how high the house at this point is, 0 where there is none */
  built(x: number, z: number): number
  /** at home: may a garden lie here (grass or earth, no street, no pavement)? In the page the gardens are known: `garden` */
  soft?(x: number, z: number): boolean
  garden?(index: number): Garden | null
  /** seed of the first house with the same outline near by: houses of one estate are built from one plan */
  plan(index: number): number
  /** what somebody has seen at the real house */
  look(index: number): Look
  doors: Map<number, { x: number; z: number; heading: number }[]>
}

/** from linear albedo (docs/reference.md) to paint */
const lin = (r: number, g: number, b: number): RGB => [r, g, b].map((v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)) as unknown as RGB
const shade = (c: RGB, k: number): RGB => [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)]
const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]

/** roller shutters: cream, beige, white, grey, and what single flats have put in later: brown, dark green (the shader has the same list) */
export const SHUTTERS: RGB[] = [lin(0.62, 0.59, 0.52), lin(0.55, 0.5, 0.41), lin(0.66, 0.65, 0.61), lin(0.42, 0.41, 0.38), lin(0.17, 0.11, 0.07), lin(0.16, 0.2, 0.16)]
/** in old houses most flats have another one than the house, in new ones few; h: hash of the window */
export function shutterTone(s: Style, h: number): number {
  const t = hash(h, 21)
  // wood goes, white plastic comes
  return (t & 255) < (s.tone > 3 ? 130 : s.mixed ? 100 : 215) ? s.tone : ((t >>> 8) & 255) % (s.tone > 3 ? 3 : 6)
}

const WALL: RGB[] = [lin(0.64, 0.62, 0.56), lin(0.58, 0.52, 0.405), lin(0.47, 0.39, 0.28), lin(0.45, 0.45, 0.43), lin(0.5, 0.44, 0.34), lin(0.62, 0.61, 0.57), lin(0.56, 0.445, 0.345), lin(0.3, 0.29, 0.27)]
const STONE: RGB[] = [lin(0.61, 0.55, 0.45), lin(0.55, 0.48, 0.38), lin(0.66, 0.62, 0.53), lin(0.54, 0.49, 0.41)]
const BAND = lin(0.24, 0.24, 0.25)

/** window frames, by what the survey calls them */
const FRAMES: Record<NonNullable<Look['frames']>, RGB> = { white: lin(0.66, 0.65, 0.62), brown: lin(0.1, 0.062, 0.04), dark: lin(0.06, 0.065, 0.07), silver: lin(0.42, 0.43, 0.44) }
const CLOSED = { none: 0.03, some: 0.34, most: 0.78 } as const
/** the usual colours of tiled roofs */
const CLAY: RGB[] = [[0.80, 0.66, 0.53], [0.72, 0.52, 0.39], [0.66, 0.41, 0.28], [0.52, 0.32, 0.24], [0.40, 0.28, 0.23], [0.63, 0.54, 0.46], [0.74, 0.47, 0.37], [0.47, 0.38, 0.32], [0.70, 0.58, 0.44], [0.58, 0.36, 0.26]]
/** the usual colours of flat roofs, in the order of `deck` */
const ROOFS: RGB[] = [lin(0.56, 0.54, 0.475), lin(0.3, 0.29, 0.245), lin(0.36, 0.34, 0.305), lin(0.42, 0.405, 0.38), lin(0.34, 0.21, 0.155)]
const lightness = (c: RGB): number => 0.2126 * c[0] ** 2.2 + 0.7152 * c[1] ** 2.2 + 0.0722 * c[2] ** 2.2

/** `plan`: what all houses of an estate share, `own`: how this one was painted and has aged, `look`: what somebody has seen */
export function makeStyle(b: Building, r: Rand, own: Rand, look: Look): Style {
  const c = b.colour & 7, tall = b.floors > 9, old = b.kind === 'slab' && b.floors < 10 && r.chance(0.85)
  // houses of one estate were painted in different years: some have faded, some have been done again in a warmer or a paler colour
  const again = own.next(), base = b.kind === 'villa' || b.roof === 'tiled' ? own.pick([WALL[0]!, WALL[0]!, WALL[1]!, WALL[2]!, WALL[6]!, lin(0.5, 0.33, 0.24), lin(0.52, 0.42, 0.2), lin(0.42, 0.32, 0.24)]) : again < 0.62 ? WALL[c]! : mix(WALL[c]!, WALL[own.int(3)]!, own.range(0.35, 0.85))
  const thrown = shade(mix(base, [0.72, 0.68, 0.6], own.range(0, 0.14)), own.range(0.93, 1.035)), wall = look.wall ?? thrown
  const accents: RGB[] = [shade(wall, 0.86), lin(0.4, 0.39, 0.36), lin(0.36, 0.26, 0.17), lin(0.44, 0.27, 0.17), shade(wall, 0.8), lin(0.5, 0.42, 0.28), lin(0.3, 0.3, 0.3)]
  // bolder ones, from the seventies and from the last renovation
  const bold: RGB[] = [lin(0.40, 0.21, 0.12), lin(0.48, 0.35, 0.15), lin(0.21, 0.28, 0.34), lin(0.26, 0.31, 0.23), lin(0.15, 0.145, 0.14), lin(0.30, 0.19, 0.13), lin(0.42, 0.42, 0.40), lin(0.47, 0.30, 0.22)]
  // a second colour that nobody has seen is a quiet one
  const loud = own.next(), dice = c === 5 ? BAND : loud < (look.wall ? 0.06 : 0.34) ? own.pick(bold) : own.chance(0.6) ? accents[r.int(accents.length)]! : own.pick(accents), accent = look.second ?? (look.wall && loud > 0.4 ? shade(wall, own.range(0.84, 0.95)) : dice)
  const railDice = r.next(), rail = look.rail ?? (tall ? (railDice < 0.45 ? 'glass' : railDice < 0.7 ? 'solid' : railDice < 0.88 ? 'half' : 'bars') : railDice < 0.66 ? 'solid' : railDice < 0.82 ? 'half' : railDice < 0.94 ? 'bars' : 'glass')
  const on = own.next(), tone = look.shutters ?? own.int(4), light = look.roof ? lightness(look.roof) : 0, floor = r.next()
  // seven roofs of ten are whitened, every fourth one long ago; where the colour is known, it says what lies there
  const deck = look.roof ? (look.roof[0] > look.roof[1] * 1.12 ? 4 : light > 0.4 || on < 0.45 ? 0 : light < 0.12 || on < 0.75 ? 1 : on < 0.9 ? 2 : 3)
    : b.kind === 'commercial' || b.kind === 'industrial' ? (on < 0.6 ? 0 : 1) : on < 0.66 ? 0 : on < 0.82 ? 1 : on < 0.88 ? 2 : on < 0.92 ? 3 : 4
  const mixed = look.closed ? look.closed !== 'none' : old
  return {
    wall, accent, front: look.second && own.chance(0.6) ? look.second : own.chance(0.22) ? lin(0.62, 0.61, 0.57) : own.chance(0.24) ? accent : wall, stone: look.stone === 99 && look.wall ? wall : shade(r.pick(STONE), own.range(0.95, 1.05)),
    trim: c === 5 ? BAND : own.chance(0.5) ? shade(wall, 1.06) : own.pick([lin(0.62, 0.6, 0.54), lin(0.42, 0.4, 0.36), shade(wall, 0.87)]),
    stoneFloors: look.stone ?? (c === 4 ? 1 + r.int(3) : tall && c !== 3 && c !== 7 && c !== 0 && r.chance(0.5) ? 99 : 0),
    band: c === 5 ? 2 : r.chance(0.72) ? 0 : r.chance(0.55) ? 2 : 1,
    frame: look.frames ? FRAMES[look.frames] : old ? lin(0.62, 0.61, 0.58) : r.pick([lin(0.66, 0.65, 0.62), lin(0.36, 0.37, 0.38), lin(0.1, 0.075, 0.055), lin(0.06, 0.065, 0.07)]),
    shutter: SHUTTERS[tone]!, tone,
    rail,
    railColour: rail === 'glass' ? r.pick([lin(0.2, 0.25, 0.25), lin(0.3, 0.34, 0.33), lin(0.11, 0.15, 0.16)]) : r.pick([lin(0.6, 0.59, 0.56), lin(0.24, 0.25, 0.26), lin(0.09, 0.1, 0.11), lin(0.42, 0.4, 0.36)]),
    balcony: tall ? r.range(1.6, 2.05) : r.range(1.35, 1.8),
    ground: look.ground ? ({ wall: 'solid', lobby: 'flats', shops: 'shops', flats: 'flats', columns: 'open' } as const)[look.ground] : b.kind === 'commercial' ? 'shops' : tall ? 'solid' : b.kind === 'slab' && floor < 0.1 ? 'open' : 'flats',
    deck, top: look.roof ?? (b.roof === 'tiled' ? own.pick(CLAY) : shade(ROOFS[deck]!, deck === 1 && own.chance(0.16) ? 0.52 : own.range(0.8, 1.13))),
    mixed, closed: look.closed ? CLOSED[look.closed] : mixed ? 0.34 : 0.05, grime: age(b, own),
  }
}
/** 0.1 just painted .. 1 untouched for thirty years: a few are new, most are somewhere in between; towers are younger and washed */
const age = (b: Building, own: Rand): number => (b.kind === 'tower' ? own.range(0.12, 0.55) : own.chance(0.22) ? own.range(0.1, 0.3) : own.range(0.4, 1))
/**
 * What the shaders have to know about a house beside its colours, in eight bits: how dirty it is (0..3), the colour of its shutters (0..5), whether
 * flats have changed their own things and most balconies are closed, dark window frames.
 */
export const habitsOf = (s: Style): number => Math.min(3, Math.floor(s.grime * 4)) + 4 * s.tone + (s.mixed ? 32 : 0) + (s.closed > 0.6 ? 64 : 0) + (lightness(s.frame) < 0.2 ? 128 : 0)

// one letter a column, from the corner (or the stairs) inwards
const TALL = ['BBWB', 'BWBB', 'BWBS', 'BWSW', 'WBBS', 'BWLS', 'BBWS', 'SBBW']
/** fronts without any balcony */
const PLAIN = ['W.WS', 'WWS.', 'SW.W', 'W.W', 'WSW.', 'W.SW', 'WW.S', '.WSW', 'WS.W', 'W.WL', 'WLS.']
const FRONT = ['LSWB', 'SLWW', 'LWBB', 'SWWB', 'LSBB', 'WLSW']
const BACK = ['BWWS', 'BBWS', 'BWSW', 'WBBW', 'BBWW']
const SIDE = ['.S', 'W.', 'S.W', '.W', '..', '.SW']
const LETTER: Record<string, Kind> = { B: K.balcony, W: K.window, S: K.small, L: K.laundry, '.': K.blank }

export function makeDesign(b: Building, index: number, site: Site): Design {
  const plan = site.plan(index), r = new Rand(plan), outline = clean(b.p)
  const own = hash(index, Math.floor(b.seed * 1e6)), look = site.look(index), style = makeStyle(b, r, new Rand(own), look)
  const rise = Math.min(5.5, Math.max(2.7, (b.h - 1) / Math.max(1, b.floors))), base = 0.15, deck = base + rise * b.floors
  let tower = towerOf(look.front, outline, base, rise, b.floors, style.wall)
  const p = tower ? tower.top : outline, n = p.length
  const area = signedArea(p)

  let longest = 0
  for (let i = 0; i < n; i += 2) longest = Math.max(longest, Math.hypot(p[(i + 2) % n]! - p[i]!, p[(i + 3) % n]! - p[i + 1]!))
  const pattern = { tall: r.pick(TALL), front: r.pick(FRONT), back: r.pick(BACK), side: r.pick(SIDE), nook: r.pick(['S', 'S.', 'LS', 'W']) }
  const accentOn = r.pick([K.stair, K.small, K.laundry, K.blank, K.stair, K.stair, -1])
  const window = { w: r.range(1.35, 1.75), sill: hash(plan, 59) % 4 ? r.range(0.88, 1.02) : 0.42, top: r.range(2.2, 2.34), shift: r.pick([0, 0, 0.25, -0.25]) }
  const doors = site.doors.get(index) ?? []
  const walls: Wall[] = [], stairs: Design['stairs'] = []
  const flats = b.kind === 'tower' || b.kind === 'slab', span = 2.85 + 0.9 * part(hash(plan, 58), 0)

  for (let i = 0; i < n; i += 2) {
    const ox = p[i]!, oz = p[i + 1]!, ex = p[(i + 2) % n]!, ez = p[(i + 3) % n]!, length = Math.hypot(ex - ox, ez - oz)
    const tx = (ex - ox) / length, tz = (ez - oz) / length, nx = -tz, nz = tx
    const turn = (ax: number, az: number, bx: number, bz: number) => -ax * bz + az * bx
    const px = ox - p[(i + n - 2) % n]!, pz = oz - p[(i + n - 1) % n]!, qx = p[(i + 4) % n]! - ex, qz = p[(i + 5) % n]! - ez
    const outer: [boolean, boolean] = [turn(px, pz, tx, tz) > 0.3 * Math.hypot(px, pz), turn(tx, tz, qx, qz) > 0.3 * Math.hypot(qx, qz)]
    // a low neighbour hides nothing: the tower goes on over the roof of the shops at its foot
    const at = (u: number, d: number): boolean => site.built(ox + tx * u + nx * d, oz + tz * u + nz * d) > b.h * 0.55
    const hidden = at(length * 0.25, 0.7) && at(length * 0.5, 0.7) && at(length * 0.75, 0.7)

    const count = Math.max(1, Math.round(length / (b.kind === 'industrial' ? 5 : b.kind === 'commercial' ? 4.2 : b.kind === 'public' ? 3.6 : flats ? span : 3.2)))
    // rooms are of different width, the same from both corners; cut: where each column begins, and the end
    const wides = Array.from({ length: count }, (_, c) => (flats && count > 2 ? 0.8 + 0.4 * part(hash(plan, i * 67 + Math.min(c, count - 1 - c)), 1) : 1)), whole = wides.reduce((a, v) => a + v, 0), cut = [0]
    for (const v of wides) cut.push(cut[cut.length - 1]! + (v * length) / whole)
    // columns that hold a door
    const doorAt = doors.map((d) => ({ u: (d.x - ox) * tx + (d.z - oz) * tz, d: Math.abs((d.x - ox) * nx + (d.z - oz) * nz) })).filter((d) => d.d < 2.5 && d.u > -0.5 && d.u < length + 0.5)
      .map((d) => Math.max(0, cut.findLastIndex((u) => u <= d.u && u < length - 0.01)))
    let kinds: Kind[]
    if (hidden || length < 1.7) kinds = Array(count).fill(K.blank)
    else if (flats) kinds = flatColumns(count, length, longest, b.floors > 9, doorAt, pattern, outer, look.balconies, hash(plan, 57))
    else if (b.kind === 'villa') kinds = letters(length > 7 ? 'WBWS'.slice(0, count) : r.pick(['WS', 'SW', '.W', 'W']), count, false)
    else if (b.kind === 'public') kinds = Array.from({ length: count }, (_, k) => (length < 6 ? K.blank : k % 5 === 4 ? K.blank : K.glass))
    else if (b.kind === 'commercial') kinds = Array.from({ length: count }, (_, k) => (length < 6 ? K.blank : hash(plan, i * 31 + k) % 5 === 0 ? K.blank : K.glass))
    else if (b.kind === 'industrial') kinds = Array.from({ length: count }, (_, k) => (k % 3 === 1 ? K.small : K.blank))
    else kinds = Array(count).fill(K.blank)
    if (look.front === 'arches') kinds = kinds.map((k) => (k === K.glass || k === K.window ? K.arch : k))
    // glass between ribs of stone; balconies on two sides only
    if (look.front === 'ribs' && !hidden && length > 3) kinds = kinds.map(() => K.glass)
    if (look.front === 'sides' && !hidden && length > 5) kinds = kinds.map((_, c) => (Math.abs(nx) > 0.7 && c > 0 && c < count - 1 ? K.balcony : c % 2 ? K.window : K.small))

    // a balcony needs air in front of it
    kinds = kinds.map((k, c) => {
      if (k !== K.balcony) return k
      const u0 = cut[c]!, u1 = cut[c + 1]!, d = style.balcony + 1
      if (at(u0 + 0.2, d) || at((u0 + u1) / 2, d) || at(u1 - 0.2, d) || at((u0 + u1) / 2, d * 0.5)) return K.window
      return u1 - u0 < 2.2 ? K.window : k
    })
    if (!outer[0] && i > 0 && kinds[0] === K.balcony && walls[walls.length - 1]!.up.at(-1)?.kind === K.balcony) kinds[0] = K.window

    // two columns side by side belong to one flat: their seeds differ only in the lowest bit, so what a flat does to its front it does to both
    let first = 0
    const seeds = kinds.map((k, c) => { if (!c || c - first > 1 || (k === K.balcony) !== (kinds[c - 1] === K.balcony)) first = c; return (hash(own, i * 4099 + first) & 0xfffe) | (c - first) })
    const make = (kind: Kind, c: number, low: boolean): Column => {
      // kitchens have smaller windows, living rooms larger ones
      const size = hash(plan, i * 31 + Math.min(c, count - 1 - c)) & 15, wide = size < 4 ? 0.74 : size < 7 ? 1.25 : 1
      return { kind, u0: cut[c]!, u1: cut[c + 1]!, seed: seeds[c]!, hole: holeOf(kind, cut[c + 1]! - cut[c]!, rise, wide === 1 ? window : { ...window, w: window.w * wide }, low, b), accent: kind === accentOn }
    }
    const up = kinds.map((k, c) => make(k, c, false))
    const low = kinds.map((k, c) => make(groundKind(k, c, b, style, hidden || length < 1.7, doorAt, length, longest, r, look.front === 'arcade' || look.front === 'arches'), c, true))
    walls.push({ ox, oz, tx, tz, length, up, low, outer, wrap: [false, false], hidden })
    kinds.forEach((k, c) => { if (k === K.stair || (b.floors > 9 && doorAt.includes(c))) stairs.push({ x: ox + (tx * (cut[c]! + cut[c + 1]!)) / 2, z: oz + (tz * (cut[c]! + cut[c + 1]!)) / 2, tx, tz }) })
  }

  // two balconies that meet at an outer corner become one
  walls.forEach((a, i) => {
    const c = walls[(i + 1) % walls.length]!
    const square = Math.abs(a.tx * c.tx + a.tz * c.tz) < 0.12
    if (a.outer[1] && square && a.up.at(-1)?.kind === K.balcony && c.up[0]?.kind === K.balcony) { a.wrap[1] = true; c.wrap[0] = true }
  })
  const axis = mainAxis(p), long = 2 * Math.max(boxAround(p, axis).a, boxAround(p, axis).b), mine = new Rand(hash(own, 91))
  const tiled = b.roof === 'tiled'
  if (look.front === 'ribs') tower = { glass: null, slabs: [], ribs: ribsOf(walls, style.wall), top: p, pool: null }
  return {
    b, p, walls, style, seed: own, base, rise, deck, area, stairs, tiled, tower,
    // a large hall with a roof of tiles has no garden wall
    garden: site.garden ? site.garden(index) : (b.kind === 'villa' || tiled) && area < 600 ? makeGarden(p, axis, site, mine) : null,
    sections: sectionsOf(b, long, flats ? stairs.length : 0),
  }
}

/** a long roof has been done piece by piece: over every staircase, or over every few shops of a hall */
export const sectionsOf = (b: Building, long: number, stairs = 0): number => (b.kind === 'slab' || b.kind === 'tower' ? (b.floors < 10 && long > 26 ? Math.min(7, Math.max(2, stairs || Math.round(long / 17))) : 1) : hall(b) && long > 24 ? Math.min(8, Math.round(long / 13)) : 1)
/** shops, offices, schools, works: wide low roofs full of machines */
export const hall = (b: Building): boolean => b.kind === 'public' || b.kind === 'commercial' || b.kind === 'industrial'

function makeGarden(p: number[], axis: number, site: Site, r: Rand): Garden | null {
  const o = boxAround(p, axis), c = Math.cos(axis), s = Math.sin(axis)
  const at = (u: number, v: number): [number, number] => [o.x + u * c - v * s, o.z + u * s + v * c]
  const good = (u: number, v: number): boolean => { const [x, z] = at(u, v); return !site.built(x, z) && site.soft!(x, z) }
  // outwards from every side of the house until a street begins, or half way to the neighbour
  let street = -1
  const out = ([0, 1, 2, 3] as const).map((side) => {
    const sign = side % 2 ? 1 : -1, reach = side < 2 ? o.a : o.b, across = side < 2 ? o.b : o.a
    for (let d = 0.6; d <= 7; d += 0.4) for (const t of [-0.85, -0.4, 0, 0.4, 0.85]) {
      const [x, z] = side < 2 ? at(sign * (reach + d), t * across) : at(t * across, sign * (reach + d))
      if (site.built(x, z)) return Math.max(0, d / 2 - 0.4)
      if (!site.soft!(x, z)) { if (street < 0 || d > 2) street = side; return Math.max(0, d - 0.75) }
    }
    return r.range(3.5, 7)
  })
  for (const [i, k] of [[0, 2], [0, 3], [1, 2], [1, 3]] as const) {
    let tries = 0
    while (tries++ < 16 && !good((i ? 1 : -1) * (o.a + out[i]!), (k === 3 ? 1 : -1) * (o.b + out[k]!))) { out[i] = Math.max(0, out[i]! - 0.45); out[k] = Math.max(0, out[k]! - 0.45) }
  }
  const walls = out.map((d) => d > 0.9) as [boolean, boolean, boolean, boolean]
  if (walls.filter(Boolean).length < 2 || r.chance(0.12)) return null
  return { x: o.x, z: o.z, axis, u0: -o.a - out[0]!, u1: o.a + out[1]!, v0: -o.b - out[2]!, v1: o.b + out[3]!, walls, street, high: r.range(1.05, 1.85), a: o.a, b: o.b }
}

const letters = (s: string, count: number, mirror: boolean): Kind[] =>
  Array.from({ length: count }, (_, k) => LETTER[s[(mirror ? Math.min(k, count - 1 - k) : k) % s.length]!]!)

function flatColumns(
  count: number, length: number, longest: number, tall: boolean, doors: number[],
  pattern: { tall: string; front: string; back: string; side: string; nook: string }, outer: [boolean, boolean], seen: Look['balconies'], dice: number,
): Kind[] {
  const every = 2 + (dice & 1)
  if (length < 5.5 || (!outer[0] && !outer[1] && length < 9)) return letters(pattern.nook, count, false)
  if (seen && length > longest * (tall ? 0.45 : 0.55)) {
    // where the balconies are has been seen; stairs and windows between them follow the plan. A real front never has them side by side from end to end
    // (bands along the whole wall: 3 percent of its drawing): after one or two comes a column of windows
    const plain = letters(seen === 'none' ? PLAIN[(dice >>> 1) % PLAIN.length]! : pattern.tall.replace(/B/g, 'W').replace(/WWW/, 'WSW'), count, true)
    return plain.map((k, i) => {
      if (!tall && doors.includes(i)) return K.stair
      const m = Math.min(i, count - 1 - i), in_ = (m + 0.5) / count
      if (count > 2 && m % every === every - 1) return k
      return seen === 'full' || (seen === 'middle' && in_ > 0.27) || (seen === 'sides' && in_ < 0.27) ? K.balcony : k
    })
  }
  if (tall) return letters(length > longest * 0.45 ? pattern.tall : pattern.side, count, true)
  if (length < 0.55 * longest && length < 15) return letters(pattern.side, count, true)
  if (doors.length || pattern.back === pattern.front) {
    const at = doors.length ? doors : [Math.floor(count / 2)]
    return Array.from({ length: count }, (_, k) => {
      const d = Math.min(...at.map((s) => Math.abs(s - k)))
      return d === 0 ? K.stair : LETTER[pattern.front[(d - 1) % pattern.front.length]!]!
    })
  }
  // the garden side: units of 6 to 8 columns, mirrored about their middle
  const units = Math.max(1, Math.round(length / 21)), size = count / units
  return Array.from({ length: count }, (_, k) => {
    const middle = (Math.floor(k / size) + 0.5) * size
    return LETTER[pattern.back[Math.floor(Math.abs(k + 0.5 - middle)) % pattern.back.length]!]!
  })
}

function groundKind(k: Kind, c: number, b: Building, s: Style, bare: boolean, doors: number[], length: number, longest: number, r: Rand, arches: boolean): Kind {
  if (bare) return K.blank
  const front = doors.length > 0 || length > 0.7 * longest
  if (b.kind === 'kiosk') return front && length > 1.8 ? K.shop : K.blank
  if (b.kind === 'industrial') return doors.includes(c) || (front && c % 2 === 0) ? K.gate : K.blank
  if (doors.includes(c)) return K.lobby
  if (arches && length > 9) return K.arch
  if (s.ground === 'shops') return front || r.chance(0.35) ? K.shop : K.blank
  if (s.ground === 'open') return doors.some((d) => Math.abs(d - c) === 1) ? K.blank : K.open
  if (s.ground === 'solid') return k === K.balcony ? (r.chance(0.5) ? K.glass : K.window) : k === K.stair ? K.blank : k
  if (k === K.balcony) return K.garden
  return k === K.stair ? K.window : k
}

function holeOf(k: Kind, w: number, rise: number, win: { w: number; sill: number; top: number; shift: number }, low: boolean, b: Building): Hole | null {
  const mid = (wide: number, v0: number, v1: number, shift = 0): Hole => {
    const x = Math.min(wide, w - 0.5), s = Math.max(-1, Math.min(1, shift)) * Math.max(0, (w - x) / 2 - 0.25)
    return [w / 2 - x / 2 + s, v0, w / 2 + x / 2 + s, v1]
  }
  switch (k) {
    case K.window: return mid(b.kind === 'villa' ? 1.3 : win.w, win.sill, win.top, win.shift)
    case K.small: return b.kind === 'industrial' ? mid(3.2, rise - 1.2, rise - 0.4) : mid(0.72, 1.42, 2.22, win.shift * 2)
    case K.laundry: return mid(Math.min(2.1, w - 0.8), 0.42, 2.62)
    case K.balcony: case K.garden: return mid(Math.min(2.7, w - 0.6), 0.06, 2.26)
    case K.stair: return mid(1.15, 1.2, 2.5)
    case K.glass: return b.kind === 'public' && !low ? [0.18, 0.95, w - 0.18, rise - 0.55] : [0.1, low ? 0.3 : 0.75, w - 0.1, rise - 0.5]
    case K.arch: return [0.42, low ? 0.02 : 0.7, w - 0.42, Math.min(low ? 3.6 : 9, rise - 0.4)]
    case K.shop: return [0.14, 0.08, w - 0.14, Math.min(2.65, rise - 0.6)]
    case K.lobby: return mid(Math.min(2.6, w - 0.5), 0.02, 2.45)
    case K.gate: return [0.45, 0.02, w - 0.45, Math.min(3.4, rise * b.floors - 0.8)]
    default: return null
  }
}

/** Most balconies of old houses have been closed with sliding windows, each flat in its own way. h: hash of the flat */
export const isClosed = (d: Design, h: number): boolean => (h & 255) / 255 < d.style.closed

/** dice of a flat on floor k, the same for both of its columns */
export const flatOf = (seed: number, k: number): number => hash(seed & 0xfffe, k)

const unlin = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const COATS = [[0.86, 0.8, 0.7], [0.72, 0.75, 0.78]] as const
/**
 * What one flat has done to its piece of the front: a few have painted it anew, white or in another colour, the others show another year's dirt. The
 * parapet of its balcony has a coat of its own. The shaders throw the same dice (cCoat).
 */
export function flatPaint(s: Style, c: RGB, seed: number, k: number, parapet = false): RGB {
  const t = hash(seed & 0xfffe, k + 91), is = (n: number): number => ((t >>> (8 * n)) & 255) / 255, l = c.map(unlin), y = is(1)
  const again = is(parapet ? 3 : 0) < (s.mixed ? 0.14 : 0.04) + (parapet ? (s.mixed ? 0.08 : 0.03) : 0)
  const q = !again ? l.map((v) => v * (1 + (is(2) - 0.5) * (s.mixed ? 0.22 : 0.13))) : y < 0.5 ? l.map((v, i) => v + ([0.66, 0.65, 0.62][i]! - v) * 0.75) : l.map((v, i) => v * COATS[y < 0.8 ? 0 : 1]![i]!)
  return lin(q[0]!, q[1]!, q[2]!)
}

/** An air conditioner hangs under the window: at every second one of an old house, at every sixth of a newer one. */
export const hasMachine = (d: Design, h: number): boolean => ((h >>> 16) & 255) / 255 < (d.style.mixed ? 0.5 : 0.16)

export const AWNING: RGB[] = [[0.75, 0.7, 0.6], [0.55, 0.6, 0.56], [0.66, 0.52, 0.44], [0.78, 0.76, 0.72], [0.5, 0.54, 0.6]]
/** a blind against the sun before every sixth open balcony */
export const blindOf = (h: number): RGB | null => (((h >>> 8) & 255) / 255 < 0.16 ? AWNING[h % AWNING.length]! : null)

/** What the people in one flat have done to their window or balcony: how far the shutter is down (0..1), and more by its bits. */
export function shutterDown(h: number): number {
  const a = (h & 255) / 255
  return a < 0.25 ? 0 : a < 0.6 ? 0.18 + 0.62 * (((h >>> 8) & 255) / 255) : 1
}

/** A grid over the outlines: which house stands here? */
export class Footprints {
  private cells = new Map<number, number[]>()
  private list: number[][]
  private boxes: Float64Array
  constructor(buildings: Building[]) {
    this.list = buildings.map((b) => b.p); this.boxes = new Float64Array(buildings.length * 4)
    buildings.forEach((b, i) => {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
      for (let k = 0; k < b.p.length; k += 2) { x0 = Math.min(x0, b.p[k]!); x1 = Math.max(x1, b.p[k]!); z0 = Math.min(z0, b.p[k + 1]!); z1 = Math.max(z1, b.p[k + 1]!) }
      this.boxes.set([x0, x1, z0, z1], i * 4)
      for (let gx = x0 >> 5; gx <= x1 >> 5; gx++) for (let gz = z0 >> 5; gz <= z1 >> 5; gz++) {
        const key = gx * 65536 + gz, cell = this.cells.get(key)
        if (cell) cell.push(i); else this.cells.set(key, [i])
      }
    })
  }
  at(x: number, z: number): number {
    for (const i of this.cells.get((x >> 5) * 65536 + (z >> 5)) ?? []) {
      const b = this.boxes
      if (x < b[i * 4]! || x > b[i * 4 + 1]! || z < b[i * 4 + 2]! || z > b[i * 4 + 3]!) continue
      const p = this.list[i]!
      let c = false
      for (let k = 0, j = p.length - 2; k < p.length; j = k, k += 2) {
        const zi = p[k + 1]!, zj = p[j + 1]!
        if (zi > z !== zj > z && x < ((p[j]! - p[k]!) * (z - zi)) / (zj - zi) + p[k]!) c = !c
      }
      if (c) return i
    }
    return -1
  }
}

/** Same kind, floors, colour, number of corners, area and girth within 260 m: built from the same plan. */
export function findPlans(buildings: Building[]): Int32Array {
  const plan = new Int32Array(buildings.length), first = new Map<string, number[]>()
  buildings.forEach((b, i) => {
    plan[i] = hash(Math.floor(b.seed * 1e6), 77)
    if (b.p.length < 6) return
    let girth = 0
    for (let k = 0, j = b.p.length - 2; k < b.p.length; j = k, k += 2) girth += Math.hypot(b.p[k]! - b.p[j]!, b.p[k + 1]! - b.p[j + 1]!)
    const key = [b.kind, b.floors, b.colour, b.p.length, Math.round(Math.log(Math.abs(signedArea(b.p))) * 14), Math.round(Math.log(girth) * 20)].join()
    const same = first.get(key)
    if (!same) { first.set(key, [i]); return }
    const twin = same.find((k) => Math.hypot(buildings[k]!.p[0]! - b.p[0]!, buildings[k]!.p[1]! - b.p[1]!) < 260)
    if (twin === undefined) same.push(i); else plan[i] = plan[twin]!
  })
  return plan
}
