import type { HudState } from '../contracts.ts'
import { el, flag, put } from './dom.ts'
import { marks } from './glyphs.ts'

/** seconds the card stands */
const STANDS = 4

/** The beginning of a level: two lines over the lower part of the picture. Fingers go through it, and one can already look around. */
export class Card {
  private title = el('b'); private text = el('span')
  readonly root = el('div.card', ...marks(), this.title, this.text)
  private left = 0
  /** it stands at the moment */
  get up(): boolean { return this.left > 0 }

  show(s: HudState): void {
    put(this.title, `LEVEL ${s.mission.number}: ${s.mission.name.toUpperCase()}`)
    put(this.text, s.mission.brief)
    this.left = STANDS
    this.tick(0)
  }

  /** Every picture. A page that stands still for a moment while the level begins must not use up the time to read. */
  tick(dt: number): void { this.left -= Math.min(dt, 0.1); flag(this.root, 'show', this.up) }
}
