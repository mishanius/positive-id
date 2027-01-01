import type { ChaseState, HudState } from '../contracts.ts'
import { clamp, el, flag, put } from './dom.ts'
import { marks, star } from './glyphs.ts'

const plain = (report = ''): string => (report ? `${report[0]}${report.slice(1).toLowerCase()}.` : '')
/** What has happened in this part so far: he has been in the picture; the laser does not reach him, now or a moment ago; a missile has been fired already. */
interface Seen { met: boolean; blind: number; fired: boolean; touch: boolean }
/** the last seconds before he is out of town are said, all others only make nervous */
const soon = (c: ChaseState): boolean => (c.phase === 'car' || c.phase === 'approved') && c.of > 0 && c.left <= 10
const leaves = (c: ChaseState, text: string): string => (soon(c) ? `He leaves town in ${Math.ceil(c.left)} s.` : text)
const named = (c: ChaseState): string => (c.car ?? 'car').toLowerCase()
/** What each part of the chase says: what to do, and a word about it. */
const WORDS: Record<ChaseState['phase'], (c: ChaseState, s: HudState, seen: Seen) => [string, string]> = {
  // a computer holds the mouse, so the arrow cannot be clicked there
  alert: (_, __, { touch }) => ['GO! A WANTED MAN', touch ? 'He leaves a house in seconds.' : 'He leaves a house. TAB takes you there.'],
  door: (_, __, { met }) => (met ? ['STAY ON HIM', 'He walks to a car. Do not fire yet.'] : ['HE IS OUT. GO!', 'He walks to a car.']),
  car: (c) => [`FOLLOW THE ${c.car ?? 'CAR'}`, leaves(c, 'Keep it inside the ring.')],
  lost: (c) => [`FIND THE ${c.car ?? 'CAR'}`, plain(c.report)],
  // who loses him does not know that the next missile costs nothing here
  approved: (c, s, { blind, fired, touch }) => (!s.missiles.inFlight ? (fired ? ['FIRE AGAIN', leaves(c, `Lock the ${named(c)}. This missile is free.`)] : ['CLEARED TO ENGAGE', leaves(c, `Lock the ${named(c)}, then fire.`)])
    : blind ? ['HE IS BEHIND A HOUSE', `${touch ? 'Drag to stay' : 'Stay'} on him, then fire again.`] : s.lock.state === 'locked' ? ['MISSILE ON ITS WAY', 'He keeps driving.'] : ['FOLLOW HIM', 'The missile flies to your cross.']),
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
  private seen: Seen = { met: false, blind: 0, fired: false, touch: true }

  constructor() { this.star.classList.add('got'); this.root.setAttribute('role', 'status') }

  /** A few times a second. */
  update(s: HudState, touch: boolean): void {
    const c = s.chase
    flag(this.root, 'show', !!c)
    if (!c) { this.phase = ''; return }
    const fresh = c.phase !== this.phase
    if (fresh) {
      this.root.dataset.phase = this.phase = c.phase
      this.seen = { met: false, blind: 0, fired: false, touch }
      if (c.phase === 'alert') this.alarm.animate([{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 0 }], { duration: 650, iterations: 2, easing: 'ease-out' })
    }
    const { seen } = this, flies = s.missiles.inFlight
    seen.met ||= !!c.mark
    seen.fired ||= flies
    // a tree that he passes must not make the words flicker
    seen.blind = flies && (s.laser.blocked || s.lock.state === 'blocked' || s.lock.state === 'lost') ? 1.5 : Math.max(0, seen.blind - 0.05)
    const [title, text] = WORDS[c.phase](c, s, seen)
    put(this.title, title); put(this.text, text)
    flag(this.root, 'pressing', seen.blind > 0 || soon(c))
    this.rest.style.transform = `scaleX(${clamp(c.phase === 'car' ? c.follow : c.of ? c.left / c.of : 0, 0, 1).toFixed(3)})`
    if (fresh) this.low = this.root.offsetTop + this.root.offsetHeight
  }
}
