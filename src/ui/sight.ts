import type { HudState } from '../contracts.ts'
import type { Outlook } from './areas.ts'
import { clamp, draw, el, flag, press, put } from './dom.ts'
import { tick } from './glyphs.ts'

/** Seconds a missile flies, the whole turn of the ring. */
const FLIGHT = 10
const four = (): SVGSVGElement[] => [0, 1, 2, 3].map(() => draw('0 0 20 20', '<path d="M0 17V0H17" class="ink"/><path d="M0 17V0H17" class="line"/>', 'corner'))
const quick = (t: number): number => 1 - (1 - clamp(t, 0, 1)) ** 4

/**
 * The middle of the picture: the open cross, the gate of four corners round the target, the ring of the flight, and the
 * few words around them. Everything that moves here is moved by a transform, so nothing is painted again while playing.
 */
export class Sight {
  readonly root = el('div.sight')
  private arms = [0, 90, 180, 270].map((turn) => {
    const a = draw('0 0 14 40', '<path d="M7 0V40M4 13H10M4 26H10" class="ink"/><path d="M7 0V40M4 13H10M4 26H10" class="line"/>', 'arm')
    a.dataset.turn = String(turn)
    return a
  })
  private pip = el('i.pip')
  private corners = four()
  private gate = el('div.gate', ...this.corners)
  /** the thin frame round a door and round a wanted man, and its word */
  private edges = four()
  private tag = el('b')
  private bracket = el('div.bracket', ...this.edges, this.tag)
  private arc: SVGPathElement
  private ring = draw('-52 -52 104 104', '<circle r="48" class="ink"/><circle r="48" class="faint"/><path d="M0-48A48 48 0 0 1 0 48A48 48 0 0 1 0-48" class="arc" pathLength="100"/>', 'ring')
  private sure = el('p.sure', tick(), 'WEAPON CONFIRMED')
  private laser = el('p.laser')
  private message = el('p.message')
  /** shows the way to the nearest marked area while none is in the picture */
  private arrow = draw('-12 -12 24 24', '<path d="M-6-7L7 0L-6 7L-2.6 0z"/>')
  private far = el('span')
  private guide = el('button.guide', this.arrow, this.far)
  private goal: Outlook['way'] = null
  /** the ground round a locked man that the blast reaches */
  private reach = draw('-1 -1 2 2', '<ellipse rx="1" ry="1" class="ink"/><ellipse rx="1" ry="1" class="line"/>', 'reach')
  private oval = ''

  private w = 1; private h = 1; private dpr = 1
  /** size of the cross against a phone, and how far its arms stand off the middle */
  private k = 1; private gap = -1
  private box = { x: 0.5, y: 0.5, w: 0, h: 0 }
  private lock: HudState['lock']['state'] = 'off'
  private moved = 1
  /** 0: nobody is held, 1: the gate is closed */
  private grip = 0
  private shut = -1
  private calm = matchMedia('(prefers-reduced-motion: reduce)')
  /** a word of the interface itself, shown in the place of the messages */
  private own: HudState['messages'][number] | null = null
  /** the radius of the ring when it is not the usual one */
  private round = 0
  /** seconds for which the followed car still counts as near */
  private by = 0

  constructor(go: (x: number, z: number) => void) {
    this.guide.setAttribute('aria-label', 'To the nearest marked area')
    press(this.guide, () => { if (this.goal) go(this.goal.x, this.goal.z) })
    this.root.append(this.reach, this.guide, this.gate, this.bracket, ...this.arms, this.pip, this.ring, this.sure, this.laser, this.message)
    this.arc = this.ring.querySelector('.arc')!
    this.message.setAttribute('role', 'status')
  }

  size(w: number, h: number, dpr: number): void {
    this.w = w; this.h = h; this.dpr = dpr; this.gap = -1
    this.k = clamp((Math.min(w, h) / 390) ** 0.65, 0.9, 3.2)
    // on a coarse screen a line of one pixel is only sharp when it lies on a pixel, not between two
    const half = dpr === 1 ? 0.5 : 0
    this.root.style.setProperty('--k', this.k.toFixed(3))
    this.root.style.setProperty('--x', `${this.snap(w / 2) + half}px`)
    this.root.style.setProperty('--y', `${this.snap(h / 2) + half}px`)
  }

  private snap(v: number): number { return Math.round(v * this.dpr) / this.dpr }

  /** Every picture. `near` is 0 for the widest view and 1 for the narrowest. */
  frame(s: HudState, near: number, dt: number): void {
    this.follow(s.lock, dt)
    this.ground(s.danger)
    this.wanted(s.chase)
    this.measure(s.chase?.phase === 'car' ? s.chase.ring : undefined)
    // the arms open as the picture gets closer, so that they never lie on the hands of the person in the middle, and
    // once more when the gate closes round somebody: then the camera follows by itself and the cross can step back
    const open = 9 + 25 * near, held = this.grip
    // while a car is followed they stand as short ticks round the ring
    const gap = this.snap(this.round ? this.round + 4 * this.k : this.k * (open + (48 - open) * held)), long = this.round ? 0.5 : 1 - 0.5 * held
    if (gap !== this.gap) {
      this.gap = gap
      for (const a of this.arms) a.style.transform = `rotate(${a.dataset.turn}deg) translate(-50%, ${gap}px) scaleY(${long.toFixed(3)})`
      flag(this.root, 'is-near', near > 0.6)
    }
    // one ring for both: the missile on its way, and how long the car has been followed
    const share = s.missiles.inFlight ? 1 - s.missiles.tgo / FLIGHT : s.chase?.phase === 'car' ? s.chase.follow : -1
    if (share >= 0 || this.shut >= 0) {
      const shut = Math.round((share < 0 ? 1 : clamp(share, 0, 1)) * 200) / 2
      if (shut !== this.shut) { this.arc.setAttribute('stroke-dasharray', `${shut} 200`); this.shut = shut }
      if (share < 0) this.shut = -1
    }
  }

  /** While a car is followed the ring is exactly as large as the car may be away from the cross (a share of the height of the picture): what one sees is what counts. The words around it make room. */
  private measure(share: number | undefined): void {
    const r = share === undefined ? 0 : Math.round(clamp(share * this.h, 12, 0.44 * Math.min(this.w, this.h)))
    if (r === this.round) return
    this.round = r
    const put = (e: SVGSVGElement | HTMLElement, name: string, value: string): void => { if (r) e.style.setProperty(name, value); else e.style.removeProperty(name) }
    put(this.root, '--size', `${Math.round(r + 16 * this.k)}px`); put(this.ring, '--size', `${r}px`); put(this.ring, '--thin', (70 / r).toFixed(3))
  }

  /** The door he will come out of, then the man himself, as long as the game marks him. */
  private wanted(c: HudState['chase']): void {
    const m = c?.mark
    flag(this.root, 'is-marked', !!m)
    if (!m) return
    const least = 19 * this.k, x = m.x * this.w, y = m.y * this.h, h = Math.max(least, (m.h * this.h) / 2)
    this.fit(this.edges, x, y, Math.max(least, (m.w * this.w) / 2), h)
    this.tag.style.transform = `translate(${this.snap(x)}px, ${this.snap(y + h)}px) translate(-50%, .35em)`
  }

  /** The ring lies on the ground: an oval as wide and as high as the camera sees it. Its lines stay thin, so it is drawn anew when it changes. */
  private ground(d: HudState['danger']): void {
    flag(this.root, 'is-round', !!d)
    if (!d) return
    const place = `translate(${this.snap(d.x * this.w)}px, ${this.snap(d.y * this.h)}px)`
    if (this.reach.style.transform !== place) this.reach.style.transform = place
    const rx = ((d.w * this.w) / 2).toFixed(0), ry = ((d.h * this.h) / 2).toFixed(0), oval = `${rx} ${ry}`
    if (oval === this.oval) return
    this.oval = oval
    for (const e of this.reach.children) { e.setAttribute('rx', rx); e.setAttribute('ry', ry) }
  }

  private follow(l: HudState['lock'], dt: number): void {
    const held = l.state === 'locked' || l.state === 'blocked'
    if (l.state !== this.lock) {
      if (held !== (this.lock === 'locked' || this.lock === 'blocked')) this.moved = 0
      this.gate.dataset.state = this.lock = l.state
    }
    if (held) this.box = { x: l.x, y: l.y, w: l.w, h: l.h }
    else if (this.moved >= 1) return
    this.moved = Math.min(1, this.moved + dt / (held ? 0.19 : 0.26))
    const e = quick(this.moved), still = this.calm.matches
    this.grip = held ? e : 1 - e
    const scale = still ? 1 : held ? 1.9 - 0.9 * e : 1 + 0.35 * e
    const pad = 2 * this.k, least = 46 * this.k
    const w = (Math.max(least, this.box.w * this.w + pad * 2) * scale) / 2, h = (Math.max(least, this.box.h * this.h + pad * 2) * scale) / 2
    const x = this.box.x * this.w, y = this.box.y * this.h
    this.fit(this.corners, x, y, w, h)
    this.gate.style.opacity = (held ? e : 1 - e).toFixed(2)
  }

  /** Puts four corners round a place in the picture; `w` and `h`: half of the width and the height. */
  private fit(corners: SVGSVGElement[], x: number, y: number, w: number, h: number): void {
    const a = this.snap(x - w), b = this.snap(x + w), c = this.snap(y - h), d = this.snap(y + h)
    const place = [[a, c, 1, 1], [b, c, -1, 1], [b, d, -1, -1], [a, d, 1, -1]]
    corners.forEach((q, i) => { const [px, py, sx, sy] = place[i]; q.style.transform = `translate(${px}px, ${py}px) scale(${sx}, ${sy})` })
  }

  /** The way to the nearest area: a small arrow on an oval that keeps clear of the counts and the buttons. `air` is what they take at the sides and at the top; `loud`: it is the way to a wanted man. */
  point(look: Outlook, busy: boolean, air: { x: number; y: number }, loud: boolean): void {
    const way = busy ? null : look.way
    this.goal = way
    flag(this.guide, 'show', !!way)
    flag(this.guide, 'loud', loud)
    if (!way) return
    const a = this.w / 2 - air.x, b = this.h / 2 - air.y, x = Math.cos(way.angle), y = Math.sin(way.angle), r = 1 / Math.hypot(x / a, y / b)
    this.guide.style.transform = `translate(${this.snap(this.w / 2 + x * r)}px, ${this.snap(this.h / 2 + y * r)}px)`
    this.arrow.style.transform = `rotate(${way.angle.toFixed(2)}rad)`
    put(this.far, `${Math.max(10, Math.round(way.metres / 10) * 10)} m`)
  }

  note(text: string): void { this.own = { text, tone: 'info', age: 0 } }

  /** Words and colours, a few times a second. */
  words(s: HudState, close: boolean, away: boolean): void {
    const c = s.chase, byHand = c?.phase === 'car'
    // who comes and goes at the edge of the ring must not make the words flicker
    this.by = c?.near ? 0.4 : Math.max(0, this.by - 0.05)
    const off = byHand && !this.by
    flag(this.root, 'has-ring', s.missiles.inFlight || byHand)
    flag(this.root, 'is-lit', s.laser.on)
    flag(this.root, 'is-dark', s.laser.blocked || off || !!s.hides)
    if (c?.mark) { flag(this.bracket, 'door', c.phase === 'alert'); put(this.tag, c.phase === 'alert' ? `OUT IN ${Math.ceil(c.left)} S` : 'WANTED') }
    flag(this.root, 'is-sure', !!s.confirmed)
    const held = s.lock.state === 'locked' || s.lock.state === 'blocked'
    flag(this.root, 'is-close', close)
    // nobody is told to wait while somebody walks in, and a laser that was moved away has nobody under it
    // the frame of the lock says what is held: a man gets 2.3 m, a car more
    const car = s.lock.h * 2 * s.sight.range * Math.tan((s.fov * Math.PI) / 360) > 3
    const line = byHand ? (off ? 'CLOSER TO THE CAR' : 'FOLLOW') : s.hides ? `WAIT: A HOUSE WILL HIDE ${car ? 'IT' : 'HIM'}` : !s.laser.on || s.steered || close ? '' : s.laser.blocked ? 'LASER BLOCKED' : held ? 'THE LASER FOLLOWS HIM. WAIT.' : 'KEEP THE CROSS ON HIM.'
    if (line) put(this.laser, line)
    flag(this.root, 'has-line', !!line)
    if (this.own && (this.own.age += 0.05) > 2) this.own = null
    const m = this.own ?? s.messages.reduce<HudState['messages'][number] | null>((a, b) => (!a || b.age < a.age ? b : a), null)
    // the confirmation has its own place at the cross
    const news = !!m && m.age < 1.8 + m.text.length * 0.05 && m.text.toUpperCase() !== 'WEAPON CONFIRMED'
    // somebody in the danger area matters more than a word that has been there for a second
    const care = close && !(news && m.age < 1), text = care ? (away ? 'UNARMED PERSON WALKS IN' : 'SOMEBODY IS CLOSE') : news ? m.text : '', tone = care ? 'warn' : m?.tone ?? 'info'
    if (text) { put(this.message, text); if (this.message.dataset.tone !== tone) this.message.dataset.tone = tone }
    flag(this.message, 'show', !!text)
  }
}
