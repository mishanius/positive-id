import type { HudState } from '../contracts.ts'

type Stars = NonNullable<HudState['result']>['stars']
const KEY = 'pid.levels', ORDER = ['won', 'clean', 'fast', 'chase'] as const

/** What the player has reached, one bit for every star of a level, kept on this phone. Without storage it lives as long as the page. */
export class Progress {
  private bits: number[] = []

  constructor() {
    try { const old = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown; if (Array.isArray(old)) this.bits = old.map(Number) } catch { /* unreadable or forbidden: a fresh start */ }
  }

  has(level: number, star: (typeof ORDER)[number]): boolean { return !!((this.bits[level] ?? 0) & (1 << ORDER.indexOf(star))) }
  stars(level: number): number { return ORDER.filter((s) => this.has(level, s)).length }

  /** Stars that were won once stay. */
  add(level: number, stars: Stars): void {
    for (let i = this.bits.length; i <= level; i++) this.bits[i] = 0
    ORDER.forEach((s, i) => { if (stars[s]) this.bits[level]! |= 1 << i })
    try { localStorage.setItem(KEY, JSON.stringify(this.bits)) } catch { /* storage full or forbidden */ }
  }

  /** The first level that is not won yet; the last one when all are. */
  next(last: number): number { for (let n = 1; n < last; n++) if (!this.has(n, 'won')) return n; return last }
}
