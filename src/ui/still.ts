import type { LevelState } from '../contracts.ts'

/**
 * After a win: the page begins with another level next time, so its still picture is asked for now. The worker keeps what comes,
 * and then it is on the phone. index.html makes the names and follows the same rule: the first level that is not won, or the last one.
 */
export function ahead(levels: LevelState[] = []): void {
  const { stillName, LEVELS } = globalThis as { stillName?: (way: 'up' | 'side', id: string) => string; LEVELS?: string[] }, next = levels.find((l) => !l.won) ?? levels.at(-1), id = next && LEVELS?.[next.number - 1]
  if (stillName && id && navigator.serviceWorker?.controller) void fetch(stillName(innerWidth > innerHeight ? 'side' : 'up', id)).catch(() => { /* then it comes with the next visit */ })
}
