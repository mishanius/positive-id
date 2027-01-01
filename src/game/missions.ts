import type { Greeting, TimeOfDay } from '../contracts.ts'
import type { Setup } from '../sim/simulation.ts'
import type { Plan } from './pursuit.ts'
import type { Hint } from './reports.ts'

export interface Mission {
  /** a short name that never changes: what has been won is kept under it, wherever the level stands in the list */
  id: string
  name: string
  /** what is asked, in one line of at most 60 letters */
  brief: string
  /** the part of the city in plain words, and the time of day in minutes */
  place: string; clock: number
  light: TimeOfDay
  /** seconds in which the star for time is won */
  fast: number
  minutes: number
  missiles: number
  /** the areas on the small map in which armed men are thought to be, and how much the radio helps */
  hint: Hint
  /** the advice that is needed here for the first time */
  tip?: 'radio' | 'warm'
  /** what the radio says at the start */
  voice?: Greeting
  /** the first view across the short side of the screen, in degrees: close in the first missions, so that people are there from the first moment */
  view: number
  /** in the middle of the level: a wanted man who flees in a car */
  chase?: Plan
  /** everything about people, cars and armed men; the seed comes with every start */
  setup: Omit<Setup, 'seed'>
}

const PARKED = 1800
/** life in the streets around the square, the same in every mission */
const AROUND = { people: 60, driving: 55, parked: 1800 }

/** what most levels have in common; `skill` 1: they also stand in the shade and in doorways, and look for cover after an explosion */
const LIFE = { parked: PARKED, around: AROUND, skill: 1 as const, pickups: 0, cars: 0, night: false }

/** All numbers of the game in one place. It starts easy and gets fuller and trickier; there are about two missiles for every target. */
export const MISSIONS: Mission[] = [
  {
    id: 'light', name: 'First light', voice: 'start1', light: 'morning', minutes: 10, missiles: 8, hint: { radius: 80 }, view: 3,
    brief: 'Three armed men, one of them runs. Find them, be sure, fire.', place: 'Villas', clock: 410, fast: 200,
    setup: { at: [75, -210], people: 60, driving: 24, parked: PARKED, around: AROUND, alike: 0.05, gathered: 0.35, night: false, foot: 3, run: 1, pickups: 0, cars: 0, skill: 0, area: 260 },
  },
  {
    id: 'rush', name: 'Rush hour', voice: 'start2', light: 'noon', minutes: 10, missiles: 8, hint: { radius: 80 }, view: 3,
    brief: 'Two on foot, one hides his rifle. Two ride on a pickup.', place: 'Old blocks', clock: 728, fast: 240,
    setup: { at: [420, -260], people: 90, driving: 70, parked: PARKED, around: AROUND, alike: 0.1, gathered: 0.4, night: false, foot: 2, blend: 1, pickups: 1, cars: 0, skill: 0, area: 330 },
  },
  {
    id: 'market', name: 'Market day', voice: 'start3', light: 'afternoon', tip: 'radio', minutes: 12, missiles: 10, hint: { radius: 80, helps: [30, 30] }, view: 3.75,
    brief: 'Four armed men in the crowd. Look twice before you fire.', place: 'Market', clock: 940, fast: 330,
    chase: { alert: 15, follow: 10, ring: 0.08, limit: 90, top: 14, shy: 0, help: 0.35, open: true },
    setup: { at: [250, 430], people: 130, driving: 45, parked: PARKED, around: AROUND, alike: 0.25, gathered: 0.55, night: false, foot: 4, blend: 1, run: 1, restless: { rest: [8, 14], through: 0.25 }, pickups: 0, cars: 0, skill: 1, area: 280 },
  },
  {
    id: 'blackout', name: 'Blackout', voice: 'start4', light: 'night', minutes: 11, missiles: 12, hint: { radius: 100 }, view: 3.75,
    brief: 'No light burns. People shine in WHITE HOT and BLACK HOT.', place: 'City park', clock: 1397, fast: 330,
    setup: { at: [-150, 235], people: 100, driving: 40, parked: PARKED, around: AROUND, alike: 0.16, gathered: 0.5, night: true, foot: 4, blend: 1, run: 1, restless: { rest: [8, 14], through: 0.25 }, pickups: 0, cars: 1, skill: 1, area: 360 },
  },
  {
    id: 'getaway', name: 'The getaway', voice: 'ready', light: 'dusk', minutes: 10, missiles: 10, hint: { radius: 100 }, view: 3.75,
    brief: 'Four armed men by the sea. Be ready for the radio.', place: 'Promenade', clock: 1085, fast: 330,
    chase: { alert: 15, follow: 12, ring: 0.065, limit: 50, top: 15.5, shy: 0.1, help: 0.3 },
    setup: { at: [-262, -350], people: 110, driving: 50, parked: PARKED, around: AROUND, alike: 0.15, gathered: 0.5, night: false, foot: 4, blend: 1, run: 1, restless: { rest: [8, 14], through: 0.25 }, pickups: 0, cars: 0, skill: 1, area: 330 },
  },
  {
    id: 'walk', name: 'Morning walk', voice: 'crowd', light: 'morning', minutes: 10, missiles: 11, hint: { radius: 100 }, view: 3.75,
    brief: 'Five armed men, most hide the rifle. Watch what they do.', place: 'Beach', clock: 500, fast: 330,
    setup: { at: [-430, -190], people: 120, driving: 40, parked: PARKED, around: AROUND, alike: 0.2, gathered: 0.55, night: false, foot: 5, blend: 3, run: 1, restless: { rest: [8, 14], through: 0.25 }, pickups: 0, cars: 0, skill: 1, area: 330 },
  },
  {
    id: 'doors', name: 'Door to door', voice: 'doors', light: 'noon', minutes: 10, missiles: 11, hint: { radius: 110 }, view: 3.75,
    brief: 'Five armed men. Most run from house to house.', place: 'Old blocks, south', clock: 765, fast: 330,
    setup: { at: [430, 50], people: 110, driving: 50, parked: PARKED, around: AROUND, alike: 0.15, gathered: 0.5, night: false, foot: 5, blend: 1, run: 3, restless: { rest: [6, 11], through: 0.4, first: true }, pickups: 0, cars: 0, skill: 1, area: 330 },
  },
  {
    id: 'stop', name: 'Bus stop', voice: 'coat', light: 'afternoon', minutes: 12, missiles: 13, hint: { radius: 90, helps: [30, 30] }, view: 3.75,
    brief: 'Six armed men. Some wait and talk like everybody else.', place: 'Shopping centre', clock: 970, fast: 360,
    chase: { alert: 15, follow: 12, ring: 0.06, limit: 50, top: 15.5, shy: 0.4, help: 0.3, naps: 1, same: 1 },
    setup: { ...LIFE, at: [245, 430], people: 110, driving: 50, alike: 0.25, gathered: 0.6, foot: 6, blend: 3, friends: 1, waits: 1, run: 2, restless: { rest: [7, 12], through: 0.3 }, area: 300 },
  },
  {
    id: 'dust', name: 'Dust', voice: 'start5', light: 'dust', tip: 'warm', minutes: 11, missiles: 14, hint: { radius: 100, helps: [30, 30] }, view: 3.75,
    brief: 'The day camera is nearly blind. Five on foot, two ride.', place: 'Dunes', clock: 626, fast: 390,
    setup: { ...LIFE, at: [-110, -450], people: 90, driving: 55, alike: 0.2, gathered: 0.5, foot: 5, blend: 1, run: 2, restless: { rest: [7, 12], through: 0.3 }, pickups: 1, area: 340 },
  },
  {
    id: 'fast', name: 'Fast lane', voice: 'ready', light: 'dusk', minutes: 11, missiles: 12, hint: { radius: 90, helps: [30, 30] }, view: 3.75,
    brief: 'Five armed men among the towers. Stay ready.', place: 'High towers', clock: 1100, fast: 390,
    chase: { alert: 15, follow: 13, ring: 0.062, limit: 52, top: 16, shy: 0.4, help: 0.25, same: 2 },
    setup: { ...LIFE, at: [346, 440], people: 105, driving: 60, alike: 0.2, gathered: 0.55, foot: 5, blend: 2, run: 2, restless: { rest: [7, 12], through: 0.3 }, area: 330 },
  },
  {
    id: 'lookout', name: 'Lookout', voice: 'pairs', light: 'noon', minutes: 10, missiles: 12, hint: { radius: 115, most: 4, helps: [45] }, view: 3.75,
    brief: 'Six armed men, four in pairs: one looks out, one runs.', place: 'Amphitheatre', clock: 690, fast: 360,
    setup: { ...LIFE, at: [-137, -5], people: 105, driving: 50, alike: 0.2, gathered: 0.55, foot: 6, blend: 2, run: 4, pairs: 2, restless: { rest: [6, 11], through: 0.3 }, area: 330 },
  },
  {
    id: 'match', name: 'Match day', voice: 'coat', light: 'afternoon', minutes: 12, missiles: 12, hint: { radius: 90, most: 4, helps: [45] }, view: 3.75,
    brief: 'Six armed men. Many carry long bags, two hide a rifle.', place: 'Football field', clock: 1005, fast: 390,
    setup: { ...LIFE, at: [441, 259], people: 85, driving: 50, alike: 0.2, bags: 0.14, gathered: 0.6, foot: 6, blend: 3, sacks: 2, run: 2, restless: { rest: [6, 11], through: 0.3 }, area: 260 },
  },
  {
    id: 'shift', name: 'Night shift', voice: 'little', light: 'night', minutes: 10, missiles: 13, hint: { radius: 110, most: 3, helps: [45] }, view: 3.75,
    brief: 'Six armed men, and the radio knows little. Stay ready.', place: 'Seaside towers', clock: 1360, fast: 360,
    chase: { alert: 12, follow: 12, ring: 0.0605, limit: 53, top: 16, shy: 0.3, help: 0.25, same: 1 },
    setup: { ...LIFE, at: [-330, 385], people: 95, driving: 45, alike: 0.15, gathered: 0.5, night: true, foot: 6, blend: 2, run: 4, pairs: 2, restless: { rest: [6, 11], through: 0.3 }, area: 330 },
  },
  {
    id: 'sand', name: 'Sandstorm', voice: 'orders', light: 'dust', minutes: 13, missiles: 14, hint: { radius: 110, most: 4, helps: [45] }, view: 3.75,
    brief: 'Five on foot, two in a car. They get out and in again.', place: 'Museum', clock: 810, fast: 420,
    setup: { ...LIFE, at: [301, -27], people: 90, driving: 60, alike: 0.2, bags: 0.06, gathered: 0.5, foot: 5, blend: 2, sacks: 1, run: 2, restless: { rest: [6, 11], through: 0.3 }, cars: 1, parks: true, area: 340 },
  },
  {
    id: 'double', name: 'The double', voice: 'ready', light: 'dusk', minutes: 11, missiles: 12, hint: { radius: 110, most: 3, helps: [45] }, view: 3.75,
    brief: 'Six armed men. Later keep your eye on the right car.', place: 'Lake', clock: 1092, fast: 390,
    chase: { alert: 12, follow: 14, ring: 0.0595, limit: 60, top: 17, shy: 0.3, help: 0.2, double: true, same: 1 },
    setup: { ...LIFE, at: [-290, 205], people: 90, driving: 55, alike: 0.2, bags: 0.06, gathered: 0.55, foot: 6, blend: 2, sacks: 1, friends: 1, run: 3, pairs: 1, restless: { rest: [6, 11], through: 0.3 }, area: 330 },
  },
  {
    id: 'coats', name: 'Cold morning', voice: 'coat', light: 'morning', minutes: 11, missiles: 14, hint: { radius: 110, most: 4, helps: [] }, view: 3.75,
    brief: 'Seven armed men, and all of them hide it.', place: 'Rock garden', clock: 390, fast: 420,
    setup: { ...LIFE, at: [-155, 122], people: 90, driving: 50, alike: 0.2, bags: 0.06, gathered: 0.55, foot: 7, blend: 6, sacks: 2, friends: 1, run: 1, restless: { rest: [5, 9], through: 0.35 }, area: 320 },
  },
  {
    id: 'silence', name: 'Radio silence', voice: 'silence', light: 'night', minutes: 12, missiles: 13, hint: { radius: 100, until: 75, helps: [] }, view: 3.75,
    brief: 'Six armed men. After a minute the map is empty.', place: 'Villas, north', clock: 160, fast: 420,
    setup: { ...LIFE, at: [50, -400], people: 75, driving: 40, alike: 0.15, gathered: 0.5, night: true, foot: 6, blend: 1, run: 3, pairs: 1, restless: { rest: [6, 10], through: 0.3 }, area: 230 },
  },
  {
    id: 'notime', name: 'No time', voice: 'ready', light: 'noon', minutes: 12, missiles: 14, hint: { radius: 110, most: 3, helps: [45] }, view: 3.75,
    brief: 'Six on foot, two on a pickup. And then, ten seconds.', place: 'Tennis courts', clock: 785, fast: 420,
    chase: { alert: 10, follow: 12, ring: 0.058, limit: 50, top: 18, shy: 0.3, help: 0.2, same: 2 },
    setup: { ...LIFE, at: [271, -64], people: 80, driving: 75, alike: 0.2, bags: 0.05, gathered: 0.55, foot: 6, blend: 2, sacks: 1, run: 3, pairs: 1, restless: { rest: [5, 9], through: 0.35 }, pickups: 1, area: 330 },
  },
  {
    id: 'shots', name: 'Every shot counts', voice: 'few', light: 'dust', minutes: 10, missiles: 9, hint: { radius: 110, most: 4, helps: [45] }, view: 3.75,
    brief: 'Eight armed men in the dust, and nine missiles.', place: 'South beach', clock: 1010, fast: 420,
    setup: { ...LIFE, at: [-470, 90], people: 80, driving: 45, alike: 0.2, gathered: 0.5, foot: 8, blend: 2, run: 4, pairs: 2, restless: { rest: [6, 10], through: 0.3 }, area: 330 },
  },
  {
    id: 'last', name: 'Last light', voice: 'final', light: 'dusk', minutes: 16, missiles: 15, hint: { radius: 100, most: 4, helps: [45] }, view: 3.75,
    brief: 'Eight armed men, and all they have learned. Good luck.', place: 'Tallest tower', clock: 1110, fast: 510,
    chase: { alert: 10, follow: 15, ring: 0.058, limit: 65, top: 19, shy: 0.4, help: 0.15, naps: 1, backs: 1, same: 3 },
    setup: { ...LIFE, at: [238, 460], people: 95, driving: 60, alike: 0.2, bags: 0.05, gathered: 0.55, foot: 6, blend: 2, sacks: 1, friends: 1, run: 3, pairs: 1, restless: { rest: [5, 9], through: 0.35 }, cars: 1, area: 320 },
  },
  {
    id: 'watch', name: 'Endless watch', voice: 'start6', light: 'dusk', minutes: 8, missiles: 8, hint: { radius: 120 }, view: 3.75,
    brief: 'They keep coming. How many waves can you hold?', place: 'The whole town', clock: 1083, fast: 0,
    setup: { people: 130, driving: 50, parked: PARKED, around: AROUND, alike: 0.2, gathered: 0.5, night: false, foot: 3, blend: 1, run: 1, restless: { rest: [7, 12], through: 0.3 }, pickups: 0, cars: 0, skill: 1, area: 480 },
  },
]

/** The endless mission: what comes with wave n (2, 3 …), and what the player gets for the one before. From wave to wave more of them hide and run; there is half a minute for each man. */
export function wave(n: number): { foot: number; blend: number; run: number; pickups: number; cars: number; missiles: number; seconds: number } {
  const foot = 2 + n, pickups = n % 3 === 2 ? 1 : 0, cars = n >= 3 && n % 3 !== 2 ? 1 : 0
  return { foot, blend: Math.floor(n / 2), run: Math.floor((n + 1) / 3), pickups, cars, missiles: 2 + Math.ceil(n * 1.5), seconds: 30 + 30 * (foot + 2 * (pickups + cars)) }
}
