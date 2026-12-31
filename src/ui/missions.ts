import type { TimeOfDay } from '../contracts.ts'

/** What the mission list says. `clock` is the local time at the start, in minutes: the drawing of the sun follows it. */
export interface MissionText { number: number; name: string; light: TimeOfDay; when: string; clock: number; line: string }

export const MISSIONS: MissionText[] = [
  { number: 1, name: 'First light', light: 'morning', when: 'Morning', clock: 6 * 60 + 50, line: 'Long shadows and quiet streets. A few armed men on foot: a good place to begin.' },
  { number: 2, name: 'Rush hour', light: 'noon', when: 'Noon', clock: 12 * 60 + 8, line: 'Heavy traffic, and some of them ride in it. Watch the open windows.' },
  { number: 3, name: 'Market day', light: 'afternoon', when: 'Afternoon', clock: 15 * 60 + 40, line: 'Crowds everywhere, and from up here a broom looks a lot like a rifle.' },
  { number: 4, name: 'Blackout', light: 'night', when: 'Night', clock: 23 * 60 + 17, line: 'No street light burns. Only their warmth gives them away.' },
  { number: 5, name: 'Dust', light: 'dust', when: 'Dust storm', clock: 10 * 60 + 26, line: 'Yellow air, and the day camera is nearly blind. Thermal still sees.' },
  { number: 6, name: 'Endless watch', light: 'dusk', when: 'Dusk', clock: 18 * 60 + 3, line: 'Wave after wave, each a little harder. How long can you hold?' },
]
