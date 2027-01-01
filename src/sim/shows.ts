/**
 * When a hidden rifle can be seen. The picture and the rules ask the same two functions, so whatever a man does is true for both.
 * `phase`: his own seconds (CrowdState.phase).
 */
const smooth = (x: number): number => { const s = Math.min(Math.max(x, 0), 1); return s * s * (3 - 2 * s) }

/** Under the coat or along the leg, while he walks or stands: 0 hidden, 1 in full view. He shifts it for about a second in every five to seven. */
export function shows(seed: number, phase: number): number {
  const every = 5 + 2 * ((seed * 53.7) % 1), t = (((phase + seed * 40) % every) + every) % every
  return smooth(t / 0.35) * (1 - smooth((t - 1.15) / 0.35))
}

/** The movement `check`: the bag is opened, the coat too, or the rifle is lifted. In full view from 1.2 to 2.8 s. */
export const checks = (phase: number): number => smooth((phase - 0.9) / 0.3) * (1 - smooth((phase - 2.8) / 0.3))
