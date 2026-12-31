import type { CityData, HudState } from '../contracts.ts'
import { clock, draw, el, flag, put } from './dom.ts'
import { sky } from './glyphs.ts'
import type { HudActions } from './hud.ts'
import { MISSIONS } from './missions.ts'
import { credits, manual, settings } from './pages.ts'
import { Plan } from './plan.ts'
import type { Store } from './store.ts'

const WHY = {
  unarmed: ['Four unarmed people were killed. Three is the limit.', 'Wait until the target stands alone, or steer the laser away at the last moment.'],
  fuel: ['The drone ran out of fuel.', 'Start wide, find people who walk alone, then zoom in and look at the hands.'],
  missiles: ['No missile is left, and armed men still are.', 'Keep the cross still until the ring has closed.'],
}

/** The four corners of the lock. */
const marks = (): SVGSVGElement[] => [0, 1, 2, 3].map((i) => draw('0 0 14 14', '<path d="M1 13V1H13"/>', `mark m${i}`))

/** Here they are the cursor of a list: they close round the row that is chosen. */
function cursor(rows: HTMLElement): (to: HTMLElement) => void {
  const corners = marks()
  rows.append(...corners)
  return (to) => {
    const a = to.offsetLeft, b = a + to.offsetWidth - 14, c = to.offsetTop, d = c + to.offsetHeight - 14
    corners.forEach((q, i) => { q.style.transform = `translate(${i === 1 || i === 2 ? b : a}px, ${i > 1 ? d : c}px) rotate(${i * 90}deg)` })
  }
}

/** All screens over the living city: loading, title, brief, pause, result, and the pages behind them. */
export class Menu {
  readonly root = el('div.menu')
  /** hides the empty picture until the city is there, with the plan of the city on it */
  private plan: Plan | null = new Plan()
  private cover = el('div.cover', this.plan!.root)
  private bar = el('i'); private what = el('p.what')
  private state: HudState | null = null
  private chosen = 1
  private place: (() => void) | null = null

  constructor(private on: HudActions, private store: Store, private touch: () => boolean) {
    this.root.append(this.cover, el('section.page.loading', this.head(), el('div.progress', this.bar), this.what))
    this.root.addEventListener('keydown', (e) => this.keys(e))
  }

  private head(): HTMLElement { return el('header', el('h1', 'POSITIVE ID'), el('p', 'Find them. Be sure. Hold the laser.')) }

  loading(progress: number, what: string): void {
    this.bar.style.transform = `scaleX(${Math.max(0.004, progress).toFixed(3)})`
    put(this.what, what)
  }

  city(data: CityData): void { this.plan?.city(data) }

  /** The game draws the city from now on. */
  ready(): void {
    const plan = this.plan
    if (!plan) return
    this.plan = null
    this.cover.classList.add('gone')
    setTimeout(() => { plan.end(); this.cover.remove() }, 1200)
  }

  /** The window has another shape: the corners have to follow the rows. */
  size(): void { this.place?.(); this.plan?.size() }

  /** A new phase or mission. */
  show(s: HudState): void {
    this.state = s
    this.home()
  }

  /** The screen that belongs to the phase. */
  private home(): void {
    const s = this.state!
    this.place = null
    if (s.phase === 'menu') this.title()
    else if (s.phase === 'brief') this.brief(s)
    else if (s.phase === 'paused') this.pause()
    else if (s.phase === 'won' || s.phase === 'lost') this.result(s)
    else this.open(null)
  }

  private open(page: HTMLElement | null, focus?: HTMLElement): void {
    for (const p of this.root.querySelectorAll('.page')) p.remove()
    flag(this.root, 'open', !!page)
    if (!page) { (document.activeElement as HTMLElement | null)?.blur(); return }
    this.root.append(page)
    this.place?.()
    // a keyboard starts where it is needed; a finger has no use for a focus ring
    if (focus && !this.touch()) focus.focus({ preventScroll: true })
  }

  private button(spec: 'button' | `button.${string}`, text: string, act: () => void): HTMLButtonElement {
    const b = el(spec, text)
    b.addEventListener('click', (e) => { e.stopPropagation(); act() })
    return b
  }

  private title(): void {
    this.chosen = MISSIONS.find((m) => !this.store.best(m.number))?.number ?? 1
    const start = (): void => this.on.start(this.chosen)
    const line = el('p.line'), main = this.button('button.main', 'Start', start), rows = el('div.rows')
    rows.setAttribute('role', 'radiogroup'); rows.setAttribute('aria-label', 'Mission')
    const list = MISSIONS.map((m) => {
      const best = this.store.best(m.number)
      const b = this.button('button.row', '', () => (this.chosen === m.number ? start() : choose(m.number)))
      b.append(sky(m), el('span.name', m.name), el('span.when', m.when), el('span.best', ...(best ? ['Best ', el('b', best)] : [])))
      b.setAttribute('role', 'radio')
      if (best) b.setAttribute('aria-label', `${m.name}, ${m.when}, best grade ${best}`)
      return b
    })
    rows.append(...list)
    const move = cursor(rows)
    const choose = (n: number): void => {
      this.chosen = n
      list.forEach((b, i) => { const mine = i === n - 1; b.setAttribute('aria-checked', String(mine)); b.tabIndex = mine ? 0 : -1 })
      put(line, MISSIONS[n - 1].line)
      move(list[n - 1])
      list[n - 1].scrollIntoView({ block: 'nearest' })
    }
    rows.addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0
      if (!step) return
      e.preventDefault()
      choose(((this.chosen - 1 + step + list.length) % list.length) + 1)
      list[this.chosen - 1].focus()
    })
    this.place = () => choose(this.chosen)
    this.open(el('section.page.title', this.head(), rows, line, main,
      el('nav', this.button('button', 'How to play', () => this.manual()), this.button('button', 'Settings', () => this.settings()), this.button('button', 'Credits', () => this.credits())),
      el('p.osm', 'Map data © OpenStreetMap contributors')), list[this.chosen - 1])
  }

  private brief(s: HudState): void {
    const m = MISSIONS.find((q) => q.number === s.mission.number), go = (): void => this.on.resume()
    const main = this.button('button.main', this.touch() ? 'Tap to start' : 'Click to start', go)
    const fact = (n: string, what: string): HTMLElement => el('div', el('b', n), el('span', what))
    const page = el('section.page.brief.two',
      el('div.say', ...(m ? [el('p.when', sky(m), m.when)] : []), el('h2', s.mission.name), el('p.text', s.mission.brief)),
      el('div.act', el('div.facts', fact(String(s.armed.total), 'armed'), fact(String(s.missiles.total), 'missiles'), fact(clock(s.mission.timeLeft), 'minutes')),
        main, el('nav', this.button('button', 'All missions', () => this.on.menu()))))
    // the whole picture is the button; only the way back is not
    page.addEventListener('click', go)
    this.open(page, main)
  }

  private pause(): void {
    const main = this.button('button.main', 'Resume', () => this.on.resume())
    const rows = this.list([['Start again', () => this.on.restart()], ['How to play', () => this.manual()], ['Settings', () => this.settings()], ['All missions', () => this.on.menu()]])
    this.open(el('section.page.paused.two', el('div.say', el('h2', 'Paused')), el('div.act', rows, main)), main)
  }

  private list(items: [string, () => void][]): HTMLElement {
    return el('div.list', ...items.map(([text, act]) => this.button('button.row', text, act)))
  }

  private result(s: HudState): void {
    const won = s.phase === 'won', r = s.result, n = s.mission.number, endless = n === MISSIONS.length
    const better = !!r && (won || endless) && this.store.record(n, r.grade)
    const again = (): void => this.on.restart(), next = (): void => this.on.start(n + 1)
    const forward = won && n < MISSIONS.length
    const main = this.button('button.main', forward ? 'Next mission' : 'Again', forward ? next : again)
    const [why, tip] = won ? ['No armed man is left.', ''] : WHY[s.lostBecause ?? 'fuel']
    const act = el('div.act')
    if (r) {
      const row = (what: string, value: string): HTMLElement => el('div', el('dt', what), el('dd', value))
      const list = el('dl', row('Armed stopped', s.armed.total ? `${r.armedKilled} of ${s.armed.total}` : String(r.armedKilled)), row('Unarmed killed', String(r.unarmedKilled)),
        row('Missiles', `${r.shots} fired, ${r.hits} hit`), row('Time', clock(r.seconds)), row('Score', r.score.toLocaleString('en-US')))
      act.append(list)
    }
    act.append(main, el('nav', ...(forward ? [this.button('button', 'Again', again)] : []), this.button('button', 'All missions', () => this.on.menu())))
    const page = el(`section.page.result.two.${won ? 'won' : 'lost'}`, el('div.say',
      ...(r && (won || endless) ? [el('div.letter', ...marks(), el('b', r.grade), el('span', better ? 'Your best' : 'Grade'))] : []),
      el('div', el('h2', won ? 'Area clear' : endless ? 'Watch over' : 'Mission lost'), el('p.text', why), ...(tip ? [el('p.tip', tip)] : []))), act)
    this.open(page, main)
  }

  private back(page: HTMLElement): void {
    const b = this.button('button.main', 'Back', () => this.home())
    this.place = null
    page.append(b)
    this.open(page, b)
  }
  private manual(): void { this.back(manual(this.touch())) }
  private settings(): void { this.back(settings(this.store, this.on, this.touch())) }
  private credits(): void { this.back(credits()) }

  private keys(e: KeyboardEvent): void {
    if (e.key !== 'Escape' || !this.root.querySelector('.leaf')) return
    e.preventDefault(); e.stopPropagation()
    this.home()
  }
}
