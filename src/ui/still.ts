import type { LevelState } from '../contracts.ts'

/**
 * After a win: the page begins with another level next time, so its still picture is asked for now. The worker keeps what comes,
 * and then it is on the phone. index.html makes the names and follows the same rule: the first level that is not won, or the last one.
 */
export function ahead(levels: LevelState[] = []): void {
  const { stillName } = globalThis as { stillName?: (way: 'up' | 'side', level: number) => string }, next = levels.find((l) => !l.won) ?? levels.at(-1)
  if (stillName && next && navigator.serviceWorker?.controller) void fetch(stillName(innerWidth > innerHeight ? 'side' : 'up', next.number)).catch(() => { /* then it comes with the next visit */ })
}
