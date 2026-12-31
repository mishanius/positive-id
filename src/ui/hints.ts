import type { HudState, SensorMode } from '../contracts.ts'
import type { Outlook } from './areas.ts'
import { el, flag } from './dom.ts'
import type { Store } from './store.ts'

const PHONE = [['area', 'AMBER AREAS ON THE MAP: LOOK THERE', 'Tap the map to go there.'], ['look', 'DRAG', 'look around'], ['zoom', 'PINCH', 'zoom in'], ['lock', 'TAP A PERSON', 'lock'], ['fire', 'FIRE', 'then stay on target']]
const COMPUTER = [['area', 'AMBER AREAS ON THE MAP: LOOK THERE', 'TAB takes you to the next one.'], ['look', 'MOUSE', 'look around'], ['zoom', 'WHEEL', 'zoom'], ['film', '1 2 3', 'day, white hot, black hot'], ['lock', 'CLICK', 'lock'], ['fire', 'SPACE', 'fire, then stay on target'], ['circle', 'Q E', 'move the drone']]

/** What to do, until it has been done once. A phone shows one line at a time, a computer has room for all. */
export class Hints {
  readonly root = el('div.hints')
  private lines: { what: string; e: HTMLElement }[] = []
  private touch: boolean | null = null
  private way = 0
  private since = 0
  private zoom = 0
  private mode: SensorMode | '' = ''

  constructor(private store: Store) {
    // the hand on the mouse is only seen here; the rest shows in the state
    addEventListener('mousemove', (e) => { if (this.live) this.way += Math.abs(e.movementX) + Math.abs(e.movementY) })
    addEventListener('keydown', (e) => { if (this.live && (e.code === 'KeyQ' || e.code === 'KeyE')) this.done('circle') })
  }
  private live = false

  /** A new mission: the hints that have never been followed come back. */
  begin(touch: boolean): void {
    this.way = this.zoom = 0; this.mode = ''; this.touch = touch; this.since = performance.now()
    this.lines = (touch ? PHONE : COMPUTER).filter(([what]) => !this.store.learned(what)).map(([what, word, more]) => ({
      what, e: el(what === 'area' ? 'p.area' : 'p', el('b', ...(touch || what === 'area' ? [word] : word.split(' ').map((k) => el('kbd', k)))), el('span', more)),
    }))
    this.root.replaceChildren(...this.lines.map((l) => l.e))
  }

  done(what: string): void {
    const i = this.lines.findIndex((l) => l.what === what)
    if (i < 0) return
    const [{ e }] = this.lines.splice(i, 1)
    this.store.learn(what)
    e.classList.add('done')
    setTimeout(() => e.remove(), 700)
  }

  update(s: HudState, look: Outlook): void {
    this.live = s.phase === 'playing'
    if (!this.lines.length || !this.live) return
    this.zoom ||= s.zoom; this.mode ||= s.mode
    // a mission begins inside an area: the line has to stand long enough to be read
    if (performance.now() - this.since > 7000 && (look.inside >= 0 || !s.hints?.length)) this.done('area')
    if (this.way > 500) this.done('look')
    if (Math.abs(Math.log(s.zoom / this.zoom)) > 0.35) this.done('zoom')
    if (s.mode !== this.mode) this.done('film')
    if (s.lock.state === 'locked') this.done('lock')
    if (s.missiles.inFlight) this.done('fire')
    // on a phone the word FIRE only makes sense when there is something to fire at
    if (this.touch) flag(this.root, 'wait', this.lines.length > 0 && this.lines[0].what === 'fire' && s.lock.state !== 'locked')
  }
}
