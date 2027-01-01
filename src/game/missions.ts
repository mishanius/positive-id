import type { TimeOfDay } from '../contracts.ts'
import type { Setup } from '../sim/simulation.ts'
import type { Plan } from './pursuit.ts'

export interface Mission {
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
  /** radius of the areas on the small map in which armed men are thought to be, in metres */
  hint: number
  /** passers-by stop before they walk into the circle of a missile that flies: a little luck for whoever has been careful */
  lucky?: boolean
  /** the advice that is needed here for the first time */
  tip?: 'radio' | 'warm'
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
    name: 'First light', light: 'morning', minutes: 10, missiles: 8, hint: 80, view: 3,
    brief: 'Three armed men walk the streets. Find them, be sure, fire.', place: 'Villas', clock: 410, fast: 150,
    setup: { at: [75, -210], people: 60, driving: 24, parked: PARKED, around: AROUND, alike: 0.05, gathered: 0.35, night: false, foot: 3, pickups: 0, cars: 0, skill: 0, area: 260 },
  },
  {
    name: 'Rush hour', light: 'noon', minutes: 10, missiles: 8, hint: 80, view: 3,
    brief: 'Two on foot, two in the back of a pickup in the traffic.', place: 'Old blocks', clock: 728, fast: 210,
    setup: { at: [420, -260], people: 90, driving: 70, parked: PARKED, around: AROUND, alike: 0.1, gathered: 0.4, night: false, foot: 2, pickups: 1, cars: 0, skill: 0, area: 330 },
  },
  {
    name: 'Market day', light: 'afternoon', lucky: true, tip: 'radio', minutes: 10, missiles: 10, hint: 100, view: 3.75,
    brief: 'Five armed men in the crowd. Look twice before you fire.', place: 'Market', clock: 940, fast: 300,
    setup: { at: [250, 430], people: 220, driving: 45, parked: PARKED, around: AROUND, alike: 0.28, gathered: 0.75, night: false, foot: 5, pickups: 0, cars: 0, skill: 1, area: 420 },
  },
  {
    name: 'Blackout', light: 'night', lucky: true, minutes: 10, missiles: 12, hint: 100, view: 3.75,
    brief: 'No light burns. People shine in WHITE HOT and BLACK HOT.', place: 'City park', clock: 1397, fast: 300,
    setup: { at: [-150, 235], people: 100, driving: 40, parked: PARKED, around: AROUND, alike: 0.16, gathered: 0.5, night: true, foot: 5, pickups: 0, cars: 1, skill: 1, area: 480 },
  },
  {
    name: 'Dust', light: 'dust', tip: 'warm', minutes: 12, missiles: 16, hint: 100, view: 3.75,
    brief: 'The day camera is nearly blind. Six on foot, four in cars.', place: 'Old blocks', clock: 626, fast: 420,
    setup: { at: [430, 50], people: 140, driving: 60, parked: PARKED, around: AROUND, alike: 0.22, gathered: 0.55, night: false, foot: 6, pickups: 1, cars: 1, skill: 1, area: 520 },
  },
  {
    name: 'Endless watch', light: 'dusk', minutes: 8, missiles: 8, hint: 120, view: 3.75,
    brief: 'They keep coming. How many waves can you hold?', place: 'The whole town', clock: 1083, fast: 0,
    setup: { people: 130, driving: 50, parked: PARKED, around: AROUND, alike: 0.2, gathered: 0.5, night: false, foot: 3, pickups: 0, cars: 0, skill: 1, area: 480 },
  },
]

/** The endless mission: what comes with wave n (2, 3 …), and what the player gets for the one before. */
export const wave = (n: number): { foot: number; pickups: number; cars: number; missiles: number; seconds: number } => ({
  foot: 2 + n, pickups: n % 3 === 2 ? 1 : 0, cars: n >= 3 && n % 3 !== 2 ? 1 : 0, missiles: 2 + Math.ceil(n * 1.5), seconds: 120,
})
