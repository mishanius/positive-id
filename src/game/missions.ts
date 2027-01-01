import type { TimeOfDay } from '../contracts.ts'
import type { Setup } from '../sim/simulation.ts'

export interface Mission {
  name: string
  brief: string
  light: TimeOfDay
  minutes: number
  missiles: number
  /** radius of the areas on the small map in which armed men are thought to be, in metres */
  hint: number
  /** passers-by stop before they walk into the circle of a missile that flies: a little luck for whoever has been careful */
  lucky?: boolean
  /** the first view across the short side of the screen, in degrees: close in the first missions, so that people are there from the first moment */
  view: number
  /** everything about people, cars and armed men; the seed comes with every start */
  setup: Omit<Setup, 'seed'>
}

const PARKED = 1400
/** life in the streets around the square, the same in every mission */
const AROUND = { people: 60, driving: 55, parked: 2200 }

/** All numbers of the game in one place. It starts easy and gets fuller and trickier; there are about two missiles for every target. */
export const MISSIONS: Mission[] = [
  {
    name: 'First light', light: 'morning', minutes: 10, missiles: 8, hint: 80, view: 3,
    brief: 'Three armed men walk in the streets below you. They carry their weapons openly. Find them, be sure, and stop them.',
    setup: { people: 60, driving: 24, parked: PARKED, around: AROUND, alike: 0.05, gathered: 0.35, night: false, foot: 3, pickups: 0, cars: 0, skill: 0, area: 260 },
  },
  {
    name: 'Rush hour', light: 'noon', minutes: 10, missiles: 8, hint: 80, view: 3,
    brief: 'Two armed men are on foot. Two more stand in the back of a pickup, somewhere in the traffic.',
    setup: { people: 90, driving: 70, parked: PARKED, around: AROUND, alike: 0.1, gathered: 0.4, night: false, foot: 2, pickups: 1, cars: 0, skill: 0, area: 330 },
  },
  {
    name: 'Market day', light: 'afternoon', lucky: true, minutes: 10, missiles: 10, hint: 100, view: 3.75,
    brief: 'Five armed men hide among many people. Look twice: a broom, a tube or an umbrella looks a lot like a rifle from up here.',
    setup: { people: 220, driving: 45, parked: PARKED, around: AROUND, alike: 0.28, gathered: 0.75, night: false, foot: 5, pickups: 0, cars: 0, skill: 1, area: 420 },
  },
  {
    name: 'Blackout', light: 'night', lucky: true, minutes: 10, missiles: 12, hint: 100, view: 3.75,
    brief: 'No street light burns. Five are on foot, and two ride in a car like any other: from time to time one of them leans out. Use the thermal camera.',
    setup: { people: 100, driving: 40, parked: PARKED, around: AROUND, alike: 0.16, gathered: 0.5, night: true, foot: 5, pickups: 0, cars: 1, skill: 1, area: 480 },
  },
  {
    name: 'Dust', light: 'dust', minutes: 12, missiles: 16, hint: 100, view: 3.75,
    brief: 'Dust has come in from the desert and the day camera is nearly blind. Six are on foot, four ride in a pickup and in a car.',
    setup: { people: 140, driving: 60, parked: PARKED, around: AROUND, alike: 0.22, gathered: 0.55, night: false, foot: 6, pickups: 1, cars: 1, skill: 1, area: 520 },
  },
  {
    name: 'Endless watch', light: 'dusk', minutes: 8, missiles: 8, hint: 120, view: 3.75,
    brief: 'They keep coming, and every wave is larger. Each wave brings two new missiles and more fuel. How long can you hold?',
    setup: { people: 130, driving: 50, parked: PARKED, around: AROUND, alike: 0.2, gathered: 0.5, night: false, foot: 3, pickups: 0, cars: 0, skill: 1, area: 480 },
  },
]

/** The endless mission: what comes with wave n (2, 3 …), and what the player gets for the one before. */
export const wave = (n: number): { foot: number; pickups: number; cars: number; missiles: number; seconds: number } => ({
  foot: 2 + n, pickups: n % 3 === 2 ? 1 : 0, cars: n >= 3 && n % 3 !== 2 ? 1 : 0, missiles: 2 + Math.ceil(n * 1.5), seconds: 120,
})

/** The city behind the menu: people, cars and nobody armed. */
export const MENU: Omit<Setup, 'seed'> = { people: 120, driving: 55, parked: PARKED, around: AROUND, alike: 0.12, gathered: 0.6, night: false, foot: 0, pickups: 0, cars: 0, skill: 0, area: 400 }
