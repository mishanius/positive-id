import type { HudState } from '../contracts.ts'
import type { Outlook } from './areas.ts'
import { el, flag } from './dom.ts'
import type { Store } from './store.ts'

type Line = [what: string, word: string, more: string]
/** The first shot, step by step: closer, lock, fire. Only then the search begins. */
const PHONE: Line[] = [['zoom', 'PINCH OR TAP TWICE', 'Zoom in, people are small from up here.'], ['lock', 'TAP A PERSON', 'The camera holds on to him.'], ['fire', 'FIRE', 'The missile needs ten seconds.']]
const PHONE_LATER: Line[] = [['area', 'AMBER AREAS ON THE MAP: LOOK THERE', 'Tap the map to go there.'], ['look', 'DRAG', 'Look around.']]
const COMPUTER: Line[] = [['look', 'MOUSE', 'look around'], ['zoom', 'WHEEL', 'zoom in, people are small from up here'], ['lock', 'CLICK', 'lock the person in the middle'], ['fire', 'SPACE', 'fire'], ['film', '1 2 3', 'day, white hot, black hot']]
const COMPUTER_LATER: Line[] = [['area', 'AMBER AREAS ON THE MAP: LOOK THERE', 'TAB takes you to the next one.']]
const FLY: Record<'touch' | 'keys', Line> = { touch: ['fly', 'FLY', 'Look from the other side.'], keys: ['fly', 'Q E', 'fly: look from the other side'] }
/** CSS pixels: a person is large enough to be looked at */
const TALL = 20

/** What to do, until it has been done once. A phone shows one line at a time, a computer has room for all. */
export class Hints {
  readonly root = el('div.hints')
  private lines: { what: string; e: HTMLElement }[] = []
  private touch = true
  private live = false
  private way = 0
  private since = 0
  private mode = ''
  /** how many were armed at the start, to notice the first hit; 0 once the search has been explained */
  private armed = 0

  constructor(private store: Store) {
    // the hand on the mouse is only seen here; the rest shows in the state
    addEventListener('mousemove', (e) => { if (this.live) this.way += Math.abs(e.movementX) + Math.abs(e.movementY) })
    addEventListener('keydown', (e) => { if (this.live && (e.code === 'KeyQ' || e.code === 'KeyE')) this.done('fly') })
  }

  /** A new mission: what has never been done comes back. */
  begin(touch: boolean, armed: number): void {
    this.way = 0; this.mode = ''; this.touch = touch; this.armed = armed
    this.lines = []
    this.root.replaceChildren()
    this.add(touch ? PHONE : COMPUTER)
  }

  private add(lines: Line[], first = false): void {
    this.since = performance.now()
    const fresh = lines.filter(([what]) => !this.store.learned(what) && !this.lines.some((l) => l.what === what)).map(([what, word, more]) => ({
      what, e: el(what === 'area' ? 'p.area' : 'p', el('b', ...(this.touch || what === 'area' ? [word] : word.split(' ').map((k) => el('kbd', k)))), el('span', more)),
    }))
    if (first) { this.lines.unshift(...fresh); this.root.prepend(...fresh.map((l) => l.e)) } else { this.lines.push(...fresh); this.root.append(...fresh.map((l) => l.e)) }
  }

  /** The view was blocked for the first time: now there is a reason to fly to the other side. */
  fly(): void { this.add([FLY[this.touch ? 'touch' : 'keys']], true) }

  done(what: string): void {
    const i = this.lines.findIndex((l) => l.what === what)
    if (i < 0) return
    const [{ e }] = this.lines.splice(i, 1)
    this.store.learn(what)
    e.classList.add('done')
    setTimeout(() => e.remove(), 700)
  }

  /** `tall`: how large a person is in the picture now, in CSS pixels. */
  update(s: HudState, look: Outlook, tall: number): void {
    this.live = s.phase === 'playing'
    if (!this.live) return
    if (this.armed && s.armed.left < this.armed) { this.armed = 0; this.add(this.touch ? PHONE_LATER : COMPUTER_LATER) }
    if (!this.lines.length) return
    this.mode ||= s.mode
    const read = performance.now() - this.since
    // the camera may be inside an area already: the line has to stand long enough to be read
    if (read > 7000 && (look.inside >= 0 || !s.hints?.length)) this.done('area')
    if (read > 12000) this.done('fly')
    if (this.way > 500) this.done('look')
    if (tall >= TALL) this.done('zoom')
    if (s.mode !== this.mode) this.done('film')
    if (s.lock.state === 'locked') this.done('lock')
    if (s.missiles.inFlight) this.done('fire')
    // on a phone the word FIRE only makes sense when there is something to fire at
    if (this.touch) flag(this.root, 'wait', this.lines[0]?.what === 'fire' && s.lock.state !== 'locked')
  }
}
