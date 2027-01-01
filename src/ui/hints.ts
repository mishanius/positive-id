import type { HudState } from '../contracts.ts'
import type { Outlook } from './areas.ts'
import { el, flag } from './dom.ts'
import type { Store } from './store.ts'

type Line = [what: string, word: string, more: string]
/** The first shot, step by step: closer, lock, fire. Only then the search begins. */
const PHONE: Line[] = [['zoom', 'PINCH OR TAP TWICE', 'Zoom in, people are small from up here.'], ['lock', 'TAP A PERSON', 'The camera holds on to him.'], ['fire', 'FIRE', 'The missile needs ten seconds.']]
const PHONE_LATER: Line[] = [['area', 'AMBER AREAS ON THE MAP: LOOK THERE', 'Tap the map to go there.'], ['look', 'DRAG', 'Look around.']]
const COMPUTER: Line[] = [['look', 'MOUSE', 'look around'], ['zoom', 'WHEEL', 'zoom in, people are small from up here'], ['lock', 'CLICK', 'lock the person in the middle'], ['fire', 'SPACE', 'fire'], ['film', '1 2 3', 'day, white hot, black hot']]
/** the game begins without a click, and without one the browser keeps the mouse */
const TAKE: Line = ['take', 'CLICK', 'take the camera']
const COMPUTER_LATER: Line[] = [['area', 'AMBER AREAS ON THE MAP: LOOK THERE', 'TAB takes you to the next one.']]
const FLY: Record<'touch' | 'keys', Line> = { touch: ['fly', 'FLY', 'Look from the other side.'], keys: ['fly', 'Q E', 'fly: look from the other side'] }
/** What the first level of its kind needs, once: where it stands in the list (after the line with this name, '' at the top), and the line */
const SPECIAL: Record<NonNullable<HudState['mission']['tip']>, { after: string; line: Line }> = {
  radio: { after: 'zoom', line: ['radio', 'HOLD THE CROSS ON HIM: THE RADIO TELLS YOU IF IT IS A WEAPON', ''] },
  warm: { after: '', line: ['warm', 'DUST: WARM PEOPLE SHINE IN WHITE HOT', ''] },
}
const NOBODY: Record<'touch' | 'keys', Line> = { touch: ['nobody', 'NOBODY? FLY ROUND, OR WAIT', ''], keys: ['nobody', 'NOBODY? FLY ROUND, OR WAIT', 'Q and E fly round.'] }
/** lines that are whole sentences, not the name of a key */
const SENTENCE = ['area', 'radio', 'warm', 'nobody']
/** seconds the last line stays at least, and seconds until it may come back */
const STAY = 4, AGAIN = 30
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
  /** when the line about nobody came, and when it went */
  private came = -99; private went = -99
  /** how many were armed at the start, to notice the first hit; 0 once the search has been explained */
  private armed = 0

  constructor(private store: Store) {
    // the hand on the mouse is only seen here; the rest shows in the state
    addEventListener('mousemove', (e) => { if (this.live && (document.pointerLockElement || e.buttons)) this.way += Math.abs(e.movementX) + Math.abs(e.movementY) })
    addEventListener('pointerdown', () => this.done('take', false), true)
    addEventListener('keydown', (e) => { if (this.live && (e.code === 'KeyQ' || e.code === 'KeyE')) this.done('fly') })
  }

  /** A new level: what has never been done comes back. */
  begin(touch: boolean, s: HudState): void {
    this.way = 0; this.mode = ''; this.touch = touch; this.armed = s.armed.left
    this.lines = []
    this.root.replaceChildren()
    this.came = this.went = -99
    const lines = touch ? [...PHONE] : document.pointerLockElement ? [...COMPUTER] : [TAKE, ...COMPUTER], special = s.mission.tip && SPECIAL[s.mission.tip]
    if (special) lines.splice(lines.findIndex(([what]) => what === special.after) + 1, 0, special.line)
    this.add(lines)
  }

  private add(lines: Line[], first = false): void {
    this.since = performance.now()
    const fresh = lines.filter(([what]) => !this.store.learned(what) && !this.lines.some((l) => l.what === what)).map(([what, word, more]) => ({
      what, e: el(what === 'area' || what === 'nobody' ? 'p.area' : 'p', el('b', ...(this.touch || SENTENCE.includes(what) ? [word] : word.split(' ').map((k) => el('kbd', k)))), ...(more ? [el('span', more)] : [])),
    }))
    if (first) { this.lines.unshift(...fresh); this.root.prepend(...fresh.map((l) => l.e)) } else { this.lines.push(...fresh); this.root.append(...fresh.map((l) => l.e)) }
  }

  /** the line in the dust is being shown: its button should be easy to find */
  get warm(): boolean { return this.lines[0]?.what === 'warm' }

  /** The view was blocked for the first time: now there is a reason to fly to the other side. */
  fly(): void { this.add([FLY[this.touch ? 'touch' : 'keys']], true) }

  /** The camera has looked into an area for a while and nobody armed is to be seen: a word for it, now and then. */
  private search(nobody: boolean): void {
    const now = performance.now() / 1000, there = this.lines.some((l) => l.what === 'nobody')
    if (nobody && !there && now - this.went > AGAIN) { this.came = now; this.add([NOBODY[this.touch ? 'touch' : 'keys']], true) }
    if (there && !nobody && now - this.came > STAY) { this.went = now; this.done('nobody', false) }
  }

  /** The player flies round: the word about nobody has done its work. */
  followed(): void { if (this.lines.some((l) => l.what === 'nobody')) { this.went = performance.now() / 1000; this.done('nobody', false) } }

  /** The line goes; `learned`: for good. */
  done(what: string, learned = true): void {
    const i = this.lines.findIndex((l) => l.what === what)
    if (i < 0) return
    const [{ e }] = this.lines.splice(i, 1)
    if (learned) this.store.learn(what)
    e.classList.add('done')
    setTimeout(() => e.remove(), 700)
  }

  /** `tall`: how large a person is in the picture now, in CSS pixels. `later`: something else is to be read first. */
  update(s: HudState, look: Outlook, tall: number, later: boolean): void {
    this.live = s.phase === 'playing'
    if (!this.live) return
    flag(this.root, 'later', later)
    if (later) this.since = performance.now()
    if (this.armed && s.armed.left < this.armed) { this.armed = 0; this.add(this.touch ? PHONE_LATER : COMPUTER_LATER) }
    this.search(!!s.nobody)
    if (!this.lines.length) return
    this.mode ||= s.mode
    const read = performance.now() - this.since
    // the camera may be inside an area already: the line has to stand long enough to be read
    if (read > 7000 && (look.inside >= 0 || !s.hints?.length)) this.done('area')
    if (read > 12000) this.done('fly')
    if (this.way > 500) this.done('look')
    if (tall >= TALL) this.done('zoom')
    if (s.mode !== this.mode) this.done('film')
    if (s.mode !== 'day' || read > 20000) this.done('warm')
    if (s.confirmed || read > 30000 || (s.missiles.inFlight && read > 5000)) this.done('radio')
    if (s.lock.state === 'locked') this.done('lock')
    if (s.missiles.inFlight) this.done('fire')
    // on a phone the word FIRE only makes sense when there is something to fire at
    // on its way the missile has all the attention
    flag(this.root, 'wait', s.missiles.inFlight || !!s.hides || (this.touch && this.lines[0]?.what === 'fire' && s.lock.state !== 'locked'))
  }
}
