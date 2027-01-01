import type { ChaseState, HudState } from '../contracts.ts'
import { clamp, el, flag, put } from './dom.ts'
import { marks, star } from './glyphs.ts'

const plain = (report = ''): string => (report ? `${report[0]}${report.slice(1).toLowerCase()}.` : '')
/** What each part of the chase says: what to do, and a word about it. `met`: he has been in the picture since he came out. */
const WORDS: Record<ChaseState['phase'], (c: ChaseState, s: HudState, met: boolean, touch: boolean) => [string, string]> = {
  // a computer holds the mouse, so the arrow cannot be clicked there
  alert: (_, __, ___, touch) => ['GO! A WANTED MAN', touch ? 'He leaves a house in seconds.' : 'He leaves a house. TAB takes you there.'],
  door: (_, __, met) => (met ? ['STAY ON HIM', 'He walks to a car. Do not fire yet.'] : ['HE IS OUT. GO!', 'He walks to a car.']),
  car: (c) => [`FOLLOW THE ${c.car ?? 'CAR'}`, 'Keep it inside the ring.'],
  lost: (c) => [`FIND THE ${c.car ?? 'CAR'}`, plain(c.report)],
  approved: (c, s) => ['CLEARED TO ENGAGE', s.missiles.inFlight ? 'He keeps driving.' : `Lock the ${(c.car ?? 'car').toLowerCase()}, then fire.`],
  stopped: () => ['WANTED MAN STOPPED', ''],
  away: () => ['HE IS GONE', 'Back to the others.'],
}

/** The plate beside the map during a chase: what is asked now, and under it a line that runs out, or fills up while the car is followed. */
export class Orders {
  private title = el('b'); private text = el('span'); private rest = el('i.rest'); private star = star()
  readonly root = el('div.card.orders', ...marks(), this.title, this.text, this.star, this.rest)
  /** the edge of the picture, for who has the sound off: two pulses when the radio breaks in */
  readonly alarm = el('i.alarm')
  /** where the plate ends, in CSS pixels from the top: the arrow keeps clear of it */
  low = 0
  private phase = ''
  private met = false

  constructor() { this.star.classList.add('got'); this.root.setAttribute('role', 'status') }

  /** A few times a second. */
  update(s: HudState, touch: boolean): void {
    const c = s.chase
    flag(this.root, 'show', !!c)
    if (!c) { this.phase = ''; return }
    const fresh = c.phase !== this.phase
    if (fresh) {
      this.root.dataset.phase = this.phase = c.phase
      this.met = false
      if (c.phase === 'alert') this.alarm.animate([{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 0 }], { duration: 650, iterations: 2, easing: 'ease-out' })
    }
    this.met ||= !!c.mark
    const [title, text] = WORDS[c.phase](c, s, this.met, touch)
    put(this.title, title); put(this.text, text)
    this.rest.style.transform = `scaleX(${clamp(c.phase === 'car' ? c.follow : c.of ? c.left / c.of : 0, 0, 1).toFixed(3)})`
    if (fresh) this.low = this.root.offsetTop + this.root.offsetHeight
  }
}
