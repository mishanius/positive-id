import type { HudState } from '../contracts.ts'

export interface Before { phase: string; mission: number; time: number }

/**
 * Has a level just begun? After another screen, with another number, or because the clock is full again: who starts the same level
 * once more may never leave the picture. A new wave fills the clock too, but then some have been stopped already.
 */
export function begun(s: HudState, was: Before): boolean {
  if (s.phase !== 'playing') return false
  if (s.mission.number !== was.mission || (was.phase !== 'playing' && was.phase !== 'paused')) return true
  return s.mission.timeLeft > was.time + 0.5 && s.armed.left === s.armed.total && !s.unarmedKilled
}
