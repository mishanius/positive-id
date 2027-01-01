import type { HudState, SensorMode } from '../contracts.ts'
import { clamp, clock, draw, el, flag, hold, press, put } from './dom.ts'
import { arrow, bars } from './glyphs.ts'
import type { HudActions } from './hud.ts'

/** The widest and the narrowest view, across the short side of the screen, in degrees; a small screen may look closer (the same rule as in the simulation). */
const WIDE = 30
const narrow = (w: number, h: number): number => 0.45 * clamp(Math.min(w, h) / 1080, 0.33, 1)
const TURN = 2 * Math.PI * 38
const FILM: [SensorMode, string, string][] = [['day', 'DAY', ''], ['whot', 'WHITE', ' HOT'], ['bhot', 'BLACK', ' HOT']]

/** 0 for the widest view, 1 for the narrowest, in equal steps for equal factors. */
export function nearness(fov: number, w: number, h: number): number {
  const half = (fov * Math.PI) / 360, short = (Math.atan(Math.tan(half) * Math.min(1, w / h)) * 360) / Math.PI
  return clamp(Math.log(WIDE / short) / Math.log(WIDE / narrow(w, h)), 0, 1)
}

/** Everything round the picture: the counts at the top, and what the thumbs reach at the bottom and at the left edge. */
export class Panel {
  readonly root = el('div.panel')
  private time = el('b.time')
  private armed = el('span.armed')
  private boxes = [el('i'), el('i'), el('i')]
  private killed = el('b.count')
  private film = FILM.map(([, word, more]) => el('button', word, el('span', more)))
  private fire = el('button.fire')
  private word = el('b'); private left = el('span')
  private ring = draw('-42 -42 84 84', '<circle r="38" class="spent"/><circle r="38" class="ready"/>')
  private unlock = el('button.unlock', 'LET GO')
  private lens = el('div.lens')
  private turn: HTMLElement
  private thumb = el('b.thumb')
  private air = el('p.air')

  private near = 0
  /** while a finger is on the slider: where it wants to be, and what the game has been told */
  private want = -1
  private rail = 1
  private seen = ''
  private touch = false
  /** the fire button steers the laser away at the moment */
  private away = false

  constructor(private on: HudActions, pause: () => void) {
    const stop = el('button.pause', bars())
    stop.setAttribute('aria-label', 'Pause')
    press(stop, pause)
    const left = el('button', arrow(-1), 'FLY'), right = el('button', 'FLY', arrow(1))
    left.setAttribute('aria-label', 'Fly left'); right.setAttribute('aria-label', 'Fly right')
    press(left, () => on.circle(-1), () => on.circle(0))
    press(right, () => on.circle(1), () => on.circle(0))
    this.film.forEach((b, i) => press(b, () => on.mode(FILM[i][0])))
    press(this.fire, () => { if (this.away) on.steer?.(); else on.fire() })
    press(this.unlock, () => on.lock())
    this.fire.append(this.ring, this.word, this.left)
    this.lens.append(el('i.rail'), this.thumb)
    this.lens.setAttribute('aria-label', 'Zoom')
    this.slide()
    this.root.append(
      el('div.top.west', stop, el('div', this.time, this.armed)),
      el('div.top.east', el('div', el('div.killed', ...this.boxes, this.killed), el('span', 'UNARMED KILLED'))),
      this.lens, this.turn = el('div.turn', left, right), el('div.film', ...this.film), this.unlock, this.fire, this.air)
  }

  /** The slider runs with the finger from wherever it was touched: nobody has to hit the small handle. */
  private slide(): void {
    const e = this.lens
    let from = 0, start = 0
    e.addEventListener('pointerdown', (p) => {
      p.preventDefault(); e.setPointerCapture(p.pointerId)
      this.rail = e.clientHeight - this.thumb.offsetHeight
      from = p.clientY; start = this.want = this.near
      e.classList.add('down')
      hold(end)
    })
    e.addEventListener('pointermove', (p) => {
      if (this.want < 0) return
      const next = clamp(start - (p.clientY - from) / this.rail, 0, 1)
      if (next !== this.want) this.on.zoom((WIDE / narrow(innerWidth, innerHeight)) ** (next - this.want))
      this.want = next
    })
    const end = (): void => { this.want = -1; e.classList.remove('down') }
    e.addEventListener('pointerup', end); e.addEventListener('pointercancel', end); e.addEventListener('lostpointercapture', end)
  }

  size(touch: boolean): void { this.rail = this.lens.clientHeight - this.thumb.offsetHeight; this.seen = ''; this.touch = touch }

  /** The heat camera is what the player needs now. */
  hot(wanted: boolean): void { flag(this.film[1], 'wanted', wanted) }

  /** A few times a second. `fly`: the player has met a house in the way, so he has a use for the other side. `close`: somebody would be hit too. `away`: the laser can be steered away from him. */
  update(s: HudState, near: number, fly: boolean, close: boolean, away: boolean): void {
    flag(this.turn, 'show', fly)
    this.near = near
    const at = Math.round((this.want < 0 ? near : this.want) * 500) / 500
    const key = `${at} ${this.rail}`
    if (key !== this.seen) { this.seen = key; this.thumb.style.transform = `translateY(${((1 - at) * this.rail).toFixed(1)}px)` }
    put(this.thumb, `×${s.zoom < 9.95 ? s.zoom.toFixed(1) : Math.round(s.zoom)}`)

    put(this.time, clock(s.mission.timeLeft))
    flag(this.time, 'late', s.mission.timeLeft < 60)
    put(this.armed, `${s.armed.left} ARMED ${s.armed.left === 1 ? 'MAN' : 'MEN'} LEFT`)
    put(this.killed, `${s.unarmedKilled} / ${s.unarmedLimit}`)
    this.boxes.forEach((b, i) => flag(b, 'full', i < s.unarmedKilled))
    this.film.forEach((b, i) => flag(b, 'chosen', FILM[i][0] === s.mode))

    const held = s.lock.state === 'locked' || s.lock.state === 'blocked', m = s.missiles
    // the wanted man is followed by hand, and the order to fire comes at the end
    const wait = !m.inFlight && /alert|door|car|lost/.test(s.chase?.phase ?? '')
    flag(this.fire, 'not-yet', wait)
    // one clear thing to do at a time: letting go would leave the laser on him
    flag(this.unlock, 'show', held && !away)
    flag(this.fire, 'aimed', held && !m.inFlight && m.left > 0)
    flag(this.fire, 'care', close)
    flag(this.fire, 'flying', m.inFlight)
    flag(this.fire, 'empty', m.left === 0 && !m.inFlight)
    this.away = away
    flag(this.fire, 'away', away)
    put(this.word, away ? 'STEER' : m.inFlight ? String(Math.ceil(m.tgo)) : 'FIRE')
    put(this.left, away ? 'AWAY' : m.inFlight ? 'SEC' : wait ? 'NOT YET' : `${m.left} LEFT`)
    this.arcs(m)
    // height, range and place are only atmosphere, and only a large screen has room for it
    if (!this.touch) put(this.air, `${Math.round(s.drone.altitude)} m up   ${Math.round(s.sight.range)} m away   ${s.sight.lat.toFixed(4)} N  ${s.sight.lon.toFixed(4)} E`)
  }

  /** The rim of the button: one piece for each missile; in flight it closes in ten seconds. */
  private arcs(m: HudState['missiles']): void {
    const [spent, ready] = this.ring.children as unknown as SVGCircleElement[]
    const n = Math.max(1, m.total), piece = TURN / n, space = n > 1 ? Math.min(6, piece * 0.4) : 0
    const all = `${(piece - space).toFixed(2)} ${space}`
    const now = m.inFlight ? `${(clamp(1 - m.tgo / 10, 0, 1) * TURN).toFixed(1)} ${TURN * 2}` : m.left > 0 ? `${`${all} `.repeat(m.left - 1)}${(piece - space).toFixed(2)} ${TURN * 2}` : `0 ${TURN}`
    if (ready.getAttribute('stroke-dasharray') !== now) ready.setAttribute('stroke-dasharray', now)
    const back = m.inFlight ? `${TURN} 0` : all
    if (spent.getAttribute('stroke-dasharray') !== back) spent.setAttribute('stroke-dasharray', back)
  }
}
