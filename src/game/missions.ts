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
  /** passers-by stop before they walk into the circle of a missile that flies: a little luck for whoever has been careful */
  lucky?: boolean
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
    id: 'market', name: 'Market day', voice: 'start3', light: 'afternoon', lucky: true, tip: 'radio', minutes: 12, missiles: 10, hint: { radius: 80, helps: [30, 30] }, view: 3.75,
    brief: 'Four armed men in the crowd. Look twice before you fire.', place: 'Market', clock: 940, fast: 330,
    chase: { alert: 15, follow: 10, ring: 0.08, limit: 90, top: 14, shy: 0, help: 0.35, open: true },
    setup: { at: [250, 430], people: 130, driving: 45, parked: PARKED, around: AROUND, alike: 0.25, gathered: 0.55, night: false, foot: 4, blend: 1, run: 1, restless: { rest: [8, 14], through: 0.25 }, pickups: 0, cars: 0, skill: 1, area: 280 },
  },
  {
    id: 'blackout', name: 'Blackout', voice: 'start4', light: 'night', lucky: true, minutes: 10, missiles: 12, hint: { radius: 100 }, view: 3.75,
    brief: 'No light burns. People shine in WHITE HOT and BLACK HOT.', place: 'City park', clock: 1397, fast: 330,
    setup: { at: [-150, 235], people: 100, driving: 40, parked: PARKED, around: AROUND, alike: 0.16, gathered: 0.5, night: true, foot: 5, pickups: 0, cars: 1, skill: 1, area: 480 },
  },
  {
    id: 'getaway', name: 'The getaway', voice: 'ready', light: 'dusk', lucky: true, minutes: 10, missiles: 10, hint: { radius: 100 }, view: 3.75,
    brief: 'Four armed men by the sea. Be ready for the radio.', place: 'Promenade', clock: 1085, fast: 330,
    chase: { alert: 15, follow: 12, ring: 0.065, limit: 50, top: 15.5, shy: 0.1, help: 0.3 },
    setup: { at: [-262, -350], people: 110, driving: 50, parked: PARKED, around: AROUND, alike: 0.15, gathered: 0.5, night: false, foot: 4, blend: 1, run: 1, restless: { rest: [8, 14], through: 0.25 }, pickups: 0, cars: 0, skill: 1, area: 330 },
  },
  {
    id: 'walk', name: 'Morning walk', voice: 'crowd', light: 'morning', lucky: true, minutes: 10, missiles: 11, hint: { radius: 100 }, view: 3.75,
    brief: 'Five armed men, most hide the rifle. Watch what they do.', place: 'Beach', clock: 500, fast: 330,
    setup: { at: [-430, -190], people: 120, driving: 40, parked: PARKED, around: AROUND, alike: 0.2, gathered: 0.55, night: false, foot: 5, blend: 3, run: 1, restless: { rest: [8, 14], through: 0.25 }, pickups: 0, cars: 0, skill: 1, area: 330 },
  },
  {
    id: 'doors', name: 'Door to door', voice: 'doors', light: 'noon', lucky: true, minutes: 10, missiles: 11, hint: { radius: 110 }, view: 3.75,
    brief: 'Five armed men. Most run from house to house.', place: 'Old blocks, south', clock: 765, fast: 330,
    setup: { at: [430, 50], people: 110, driving: 50, parked: PARKED, around: AROUND, alike: 0.15, gathered: 0.5, night: false, foot: 5, blend: 1, run: 3, restless: { rest: [6, 11], through: 0.4 }, pickups: 0, cars: 0, skill: 1, area: 330 },
  },
  {
    id: 'dust', name: 'Dust', voice: 'start5', light: 'dust', tip: 'warm', minutes: 12, missiles: 16, hint: { radius: 100 }, view: 3.75,
    brief: 'The day camera is nearly blind. Six on foot, four in cars.', place: 'Old blocks', clock: 626, fast: 420,
    setup: { at: [430, 50], people: 140, driving: 60, parked: PARKED, around: AROUND, alike: 0.22, gathered: 0.55, night: false, foot: 6, pickups: 1, cars: 1, skill: 1, area: 520 },
  },
  {
    id: 'watch', name: 'Endless watch', voice: 'start6', light: 'dusk', minutes: 8, missiles: 8, hint: { radius: 120 }, view: 3.75,
    brief: 'They keep coming. How many waves can you hold?', place: 'The whole town', clock: 1083, fast: 0,
    setup: { people: 130, driving: 50, parked: PARKED, around: AROUND, alike: 0.2, gathered: 0.5, night: false, foot: 3, pickups: 0, cars: 0, skill: 1, area: 480 },
  },
]

/** The endless mission: what comes with wave n (2, 3 …), and what the player gets for the one before. */
export const wave = (n: number): { foot: number; pickups: number; cars: number; missiles: number; seconds: number } => ({
  foot: 2 + n, pickups: n % 3 === 2 ? 1 : 0, cars: n >= 3 && n % 3 !== 2 ? 1 : 0, missiles: 2 + Math.ceil(n * 1.5), seconds: 120,
})
