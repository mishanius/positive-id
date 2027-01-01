import type { HudState } from '../contracts.ts'
import { clamp, el, put } from './dom.ts'
import { star } from './glyphs.ts'
import type { HudActions } from './hud.ts'
import { levels } from './levels.ts'
import { credits, manual, settings } from './pages.ts'
import type { Store } from './store.ts'

const WHY = {
  unarmed: ['Four unarmed people were killed. Three is the limit.', 'Steer the laser away when somebody walks in.'],
  fuel: ['The drone ran out of fuel.', 'Tap an amber area on the map to get there fast.'],
  missiles: ['No missile is left.', 'Lock him first: then the laser follows him by itself.'],
}
const STARS = [['won', 'Won'], ['clean', 'Nobody else hurt'], ['fast', 'In time'], ['chase', 'The chase']] as const
/** seconds until the next level begins by itself */
const NEXT = 3

/** Everything that is not the picture of the camera: the title while the city comes, the card after a level, the pause and what is behind it. */
export class Menu {
  readonly root = el('div.menu')
  private bar = el('i'); private what = el('p.what')
  private state: HudState | null = null
  /** the line on the button of the next level, how long it still runs, and what comes then */
  private run: { line: HTMLElement; left: number; go: () => void } | null = null

  constructor(private on: HudActions, private store: Store, private touch: () => boolean) {
    // index.html holds the same page, so that nothing jumps when the program is there
    this.root.append(el('section.page.loading', el('header', el('h1', 'POSITIVE ID'), el('p', 'Find them. Be sure. Hold the laser.'), el('div.progress', this.bar), this.what), this.source()))
    this.root.addEventListener('keydown', (e) => this.keys(e))
  }

  /** Every picture. A hidden page draws none, so who looks away for a moment does not find himself in the middle of the next level. */
  tick(dt: number): void {
    const { run } = this
    if (!run) return
    run.left -= Math.min(dt, 0.1)
    run.line.style.transform = `scaleX(${clamp(1 - run.left / NEXT, 0, 1).toFixed(3)})`
    if (run.left <= 0) run.go()
  }

  private source(): HTMLElement { return el('p.osm', 'Map data © OpenStreetMap contributors') }

  loading(progress: number, what: string): void {
    this.bar.style.transform = `scaleX(${Math.max(0.004, progress).toFixed(3)})`
    put(this.what, what)
  }

  /** A new phase or level. */
  show(s: HudState): void {
    this.state = s
    this.home()
  }

  /** The screen that belongs to the phase. */
  private home(): void {
    const s = this.state!
    if (s.phase === 'paused') this.pause(s)
    else if (s.phase === 'won' || s.phase === 'lost') this.after(s)
    else this.open(null)
  }

  private open(page: HTMLElement | null, focus?: HTMLElement): void {
    this.run = null
    for (const p of this.root.querySelectorAll('.page')) {
      // the title goes softly: behind it the picture is moving already
      if (!page && p.matches('.loading')) { p.classList.add('leave'); setTimeout(() => p.remove(), 500) } else p.remove()
    }
    if (!page) { (document.activeElement as HTMLElement | null)?.blur(); return }
    this.root.append(page)
    // a keyboard starts where it is needed; a finger has no use for a focus ring
    if (focus && !this.touch()) focus.focus({ preventScroll: true })
  }

  private button(spec: 'button' | `button.${string}`, text: string, act: () => void): HTMLButtonElement {
    const b = el(spec, el('span', text))
    b.addEventListener('click', (e) => { e.stopPropagation(); act() })
    return b
  }

  /** After a level: a short card. After a win the next one begins by itself; a tap anywhere does not wait. */
  private after(s: HudState): void {
    const won = s.phase === 'won', r = s.result, n = s.mission.number, next = won ? r?.next : undefined
    let gone = false
    const go = (): void => { if (gone) return; gone = true; if (next) this.on.next?.(); else this.on.restart() }
    const main = this.button('button.main', next ? `Next: ${next.name}` : 'Again', go)
    const [why, tip] = won ? ['', ''] : WHY[s.lostBecause ?? 'fuel']
    // the last level has no end: it is over, not lost, and its stars are for how long one has held
    const over = s.levels?.at(-1)?.number === n
    const page = el(`section.page.after.two.${won || over ? 'won' : 'lost'}`,
      el('div.say', el('h2', r?.waves ? `${r.waves} ${r.waves === 1 ? 'wave' : 'waves'} held` : over ? `${s.mission.name} is over` : `Level ${n} ${won ? 'won' : 'lost'}`), ...(over ? [el('p.text', `Score ${(r?.score ?? 0).toLocaleString('en-US')}`)] : won ? [] : [el('p.text', why), el('p.tip', tip)])),
      el('div.act', ...(r && (won || over) ? [el('div.stars', ...STARS.filter(([k]) => r.stars[k] !== undefined).map(([k, text]) => el(`div.star${r.stars[k] ? '.got' : ''}`, star(), ...(over ? [] : [el('span', text)]))))] : []), main))
    page.addEventListener('click', go)
    this.open(page, main)
    if (!next) return
    const line = el('i.fill')
    main.prepend(line)
    this.run = { line, left: NEXT, go }
  }

  private pause(s: HudState): void {
    const main = this.button('button.main', 'Go on', () => this.on.resume())
    const rows: [string, () => void][] = [['Start again', () => this.on.restart()], ['Levels', () => this.levels()], ['How to play', () => this.back(manual(this.touch()))],
      ['Settings', () => this.back(settings(this.store, this.on, this.touch()))], ['Credits', () => this.back(credits())]]
    this.open(el('section.page.paused.two', el('div.say', el('h2', 'Paused'), el('p.text', `Level ${s.mission.number}: ${s.mission.name}`)),
      el('div.act', el('div.list', ...rows.map(([text, act]) => this.button('button.row', text, act))), main, this.source())), main)
  }

  private levels(): void {
    const s = this.state!, page = levels(s.levels ?? [], s.mission.number, (n) => this.on.start(n))
    this.back(page)
    page.querySelector('.now')?.scrollIntoView({ block: 'center' })
  }

  private back(page: HTMLElement): void {
    const b = this.button('button.main', 'Back', () => this.home())
    page.append(b)
    this.open(page, b)
  }

  private keys(e: KeyboardEvent): void {
    if (e.key !== 'Escape' || !this.root.querySelector('.leaf')) return
    e.preventDefault(); e.stopPropagation()
    this.home()
  }
}
