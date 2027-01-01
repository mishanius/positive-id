import type { HudState } from '../contracts.ts'
import { MISSIONS } from './missions.ts'

type Stars = NonNullable<HudState['result']>['stars']
const KEY = 'pid.stars', ORDER = ['won', 'clean', 'fast', 'chase'] as const
/** before the levels had names of their own a list of numbers was kept, in this order */
const OLD = { key: 'pid.levels', order: ['light', 'rush', 'market', 'blackout', 'dust', 'watch'] }

function read(key: string): unknown { try { return JSON.parse(localStorage.getItem(key) ?? 'null') } catch { return null } } // unreadable or forbidden: as if nothing was there

/** What the player has reached, one bit for every star of a level, kept on this phone under the name of the level. Without storage it lives as long as the page. */
export class Progress {
  private bits: Record<string, number> = {}
  /** the names of the levels, in the order in which they are played */
  private ids: string[]

  constructor(ids = MISSIONS.map((m) => m.id)) {
    this.ids = ids
    const now = read(KEY), old = read(OLD.key)
    if (now && typeof now === 'object' && !Array.isArray(now)) for (const [id, bits] of Object.entries(now)) this.bits[id] = Number(bits) || 0
    else if (Array.isArray(old)) OLD.order.forEach((id, i) => { this.bits[id] = Number(old[i + 1]) || 0 })
  }

  has(level: number, star: (typeof ORDER)[number]): boolean { return !!((this.bits[this.ids[level - 1]] ?? 0) & (1 << ORDER.indexOf(star))) }
  stars(level: number): number { return ORDER.filter((s) => this.has(level, s)).length }

  /** Stars that were won once stay. */
  add(level: number, stars: Stars): void {
    const id = this.ids[level - 1]
    this.bits[id] ??= 0
    ORDER.forEach((s, i) => { if (stars[s]) this.bits[id] |= 1 << i })
    try { localStorage.setItem(KEY, JSON.stringify(this.bits)) } catch { /* storage full or forbidden */ }
  }

  /** The first level that is not won yet; the last one when all are. */
  next(last: number): number { for (let n = 1; n < last; n++) if (!this.has(n, 'won')) return n; return last }
}
