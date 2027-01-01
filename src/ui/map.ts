import type { CityData, HudState } from '../contracts.ts'
import type { Outlook } from './areas.ts'
import { clamp, el, flag, put } from './dom.ts'

/** Amber for an area that waits, the colour of the own system for the one the camera looks into. */
const AMBER = '255 184 56', OWN = '61 242 201'
/** From this zoom on the map shows only the piece round the camera, so many times larger; it goes back a little later than it came. */
const CLOSER = 3, IN = 60, OUT = 48
/** the drawn piece is larger than the shown one, so that it need not be drawn again with every step of the camera */
const SPARE = 1.6

interface Shape { p: number[]; x0: number; z0: number; x1: number; z1: number; wide: boolean }
const shape = (p: number[], wide = false): Shape => {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity
  for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]) }
  return { p, x0, z0, x1, z1, wide }
}

/**
 * The small map: north is up, streets as faint lines, the piece of ground in the picture, the drone at the edge it looks in from,
 * and the areas in which somebody armed is thought to be. A tap on it takes the camera there. When the camera looks closely, the
 * map does the same.
 */
export class SmallMap {
  readonly root = el('canvas.map')
  /** the place under the cross, as a caption of the map */
  readonly place = el('p.place')
  private names: NonNullable<CityData['names']> = []
  private here: NonNullable<CityData['names']>[number] | null = null
  private timer = 0
  /** the map is on its way between the whole city and the piece: draw every picture */
  moving = false
  private c = this.root.getContext('2d')!
  private half = 600
  private streets: Shape[] = []
  private houses: Shape[] = []
  /** the whole city, and the piece round the camera with houses in it: its middle and half its side in metres */
  private whole = document.createElement('canvas')
  private piece = document.createElement('canvas')
  private at = { x: 0, z: 0, reach: 0 }
  private side = 0; private dpr = 1
  /** how much larger than the whole city the map is now, and what it is on its way to */
  private now = 1; private want = 1
  /** what the map shows: the middle and half the side, in metres */
  private view = { x: 0, z: 0, reach: 600 }
  private last = ''
  private calm = matchMedia('(prefers-reduced-motion: reduce)')

  constructor(go: (x: number, z: number) => void) {
    this.root.setAttribute('role', 'button')
    this.root.setAttribute('aria-label', 'Map: tap to look there')
    this.root.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      const r = this.root.getBoundingClientRect(), v = this.view, at = (share: number) => (clamp(share, 0, 1) * 2 - 1) * v.reach
      go(v.x + at((e.clientX - r.left) / r.width), v.z + at((e.clientY - r.top) / r.height))
    })
  }

  load(city: CityData): void {
    this.half = city.half
    this.streets = city.lanes.map((l) => shape(l.p, l.speed > 9))
    this.houses = city.buildings.filter((b) => b.near).map((b) => shape(b.p))
    this.names = city.names ?? []
    this.at.reach = 0
    this.paint(this.whole, 0, 0, city.half, 1)
  }

  size(dpr: number): void {
    const side = this.root.clientWidth
    if (!side || (side === this.side && dpr === this.dpr)) return
    this.side = side; this.dpr = dpr; this.at.reach = 0
    this.root.width = this.root.height = Math.round(side * dpr)
    if (this.streets.length) this.paint(this.whole, 0, 0, this.half, 1)
  }

  /** Streets, and houses when it is close, round a place; `share` is how large the drawing is against the map. */
  private paint(to: HTMLCanvasElement, x: number, z: number, reach: number, share: number): void {
    this.last = ''
    if (!this.side) return
    const px = to.width = to.height = Math.round(this.side * this.dpr * share), c = to.getContext('2d')!, m = px / (2 * reach), close = reach < this.half
    c.setTransform(m, 0, 0, m, px / 2 - x * m, px / 2 - z * m)
    c.lineJoin = c.lineCap = 'round'
    c.strokeStyle = c.fillStyle = '#fff'
    const near = (s: Shape): boolean => s.x1 > x - reach && s.x0 < x + reach && s.z1 > z - reach && s.z0 < z + reach
    const trace = (p: number[]): void => { c.beginPath(); for (let i = 0; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]) }
    if (close) { c.globalAlpha = 0.17; for (const h of this.houses) if (near(h)) { trace(h.p); c.closePath(); c.fill() } }
    for (const s of this.streets) {
      if (!near(s)) continue
      c.globalAlpha = s.wide ? 0.36 : close ? 0.26 : 0.2
      c.lineWidth = ((s.wide ? 1 : 0.8) * (close ? 1.4 : 1) * this.dpr) / m
      trace(s.p); c.stroke()
    }
  }

  draw(s: HudState, look: Outlook, dt: number): void {
    // during a chase there is only one place that counts
    const c0 = s.chase, goal = c0 && (c0.phase === 'alert' || c0.phase === 'door' || c0.phase === 'lost') ? c0 : null
    const f = s.footprint, hints = c0 ? [] : s.hints ?? []
    if (!this.streets.length || !this.side || f.length < 8) return
    this.caption(look)
    if (s.zoom < OUT || goal) this.want = 1
    else if (s.zoom >= IN) this.want = CLOSER
    this.now += (this.want - this.now) * (this.calm.matches ? 1 : 1 - Math.exp(-dt / 0.08))
    if (Math.abs(this.now - this.want) < 0.02) this.now = this.want
    this.moving = this.now !== this.want
    // the piece stays inside the city
    const reach = this.half / this.now, free = this.half - reach, v = this.view
    v.x = clamp(look.x, -free, free); v.z = clamp(look.z, -free, free); v.reach = reach

    const key = `${this.now.toFixed(2)} ${v.x.toFixed(0)} ${v.z.toFixed(0)} ${f.map((q) => q.toFixed(0))} ${s.sight.azimuth.toFixed(2)} ${look.inside} ${this.here?.[0]} ${hints.map((h) => `${h.x.toFixed(0)},${h.z.toFixed(0)},${h.r.toFixed(0)},${h.fresh.toFixed(2)}`)} ${goal ? `${goal.x.toFixed(0)} ${goal.z.toFixed(0)} ${goal.left.toFixed(1)}` : ''}`
    if (key === this.last) return
    const { c, dpr } = this, px = this.root.width, m = px / (2 * reach), sx = (x: number) => (x - v.x + reach) * m, sz = (z: number) => (z - v.z + reach) * m
    c.clearRect(0, 0, px, px)
    this.ground(px, m)
    this.last = key
    hints.forEach((h, i) => {
      const mine = i === look.inside, tone = mine ? OWN : AMBER, r = h.r * m, x = sx(h.x), y = sz(h.z)
      const soft = c.createRadialGradient(x, y, 0, x, y, r)
      soft.addColorStop(0, `rgb(${tone} / .34)`); soft.addColorStop(1, `rgb(${tone} / .2)`)
      c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = soft; c.fill()
      c.lineWidth = (mine ? 2 : 1.5) * dpr; c.strokeStyle = `rgb(${tone} / .9)`; c.stroke()
      // a new report: one calm ring that grows out of the area
      if (h.fresh > 0) { c.beginPath(); c.arc(x, y, r * (1 + 0.8 * (1 - h.fresh)), 0, 7); c.lineWidth = 1.5 * dpr; c.strokeStyle = `rgb(${tone} / ${(h.fresh * 0.9).toFixed(2)})`; c.stroke() }
    })
    if (goal) {
      // a point that calls: rings run out of it, one every second
      const gx = sx(goal.x), gy = sz(goal.z), t = 1 - (goal.left % 1)
      c.beginPath(); c.arc(gx, gy, (5 + 15 * t) * dpr, 0, 7); c.lineWidth = 2 * dpr; c.strokeStyle = `rgb(${AMBER} / ${(1 - t).toFixed(2)})`; c.stroke()
      c.beginPath(); c.arc(gx, gy, 5 * dpr, 0, 7); c.lineWidth = 3 * dpr; c.strokeStyle = 'rgb(0 0 0 / .7)'; c.stroke(); c.fillStyle = `rgb(${AMBER})`; c.fill()
    }
    const x = sx(look.x), y = sz(look.z), ax = Math.sin(s.sight.azimuth), ay = Math.cos(s.sight.azimuth)
    this.words(px, sx, sz, m, x, y, hints)
    // the drone flies far outside the map: it is shown where its line of sight comes in
    const edge = 5 * dpr
    const way = Math.min(ax ? (ax > 0 ? x - edge : px - edge - x) / Math.abs(ax) : 1e9, ay ? (ay > 0 ? y - edge : px - edge - y) / Math.abs(ay) : 1e9)
    const dx = x - ax * way, dy = y - ay * way
    const line = (w: number, colour: string): void => { c.lineWidth = w * dpr; c.strokeStyle = colour; c.stroke() }
    c.lineJoin = 'round'
    c.beginPath(); c.moveTo(dx, dy); c.lineTo(x, y); line(3, 'rgb(0 0 0 / .5)'); line(1.2, `rgb(${OWN})`)
    c.beginPath()
    for (let i = 0; i < 8; i += 2) c.lineTo(sx(f[i]), sz(f[i + 1]))
    c.closePath(); c.fillStyle = 'rgb(255 255 255 / .22)'; c.fill(); line(3, 'rgb(0 0 0 / .5)'); line(1.4, '#fff')
    if (Math.hypot(f[0] - f[4], f[1] - f[5]) * m < 9 * dpr) { c.beginPath(); c.arc(x, y, 3.2 * dpr, 0, 7); c.fillStyle = '#fff'; c.fill(); line(1.4, 'rgb(0 0 0 / .7)') }
    c.save(); c.translate(dx, dy); c.rotate(-s.sight.azimuth)
    c.beginPath(); c.moveTo(0, 5 * dpr); c.lineTo(4 * dpr, -4 * dpr); c.lineTo(-4 * dpr, -4 * dpr); c.closePath()
    line(2.4, 'rgb(0 0 0 / .7)'); c.fillStyle = `rgb(${OWN})`; c.fill(); c.restore()
  }

  /** Says where the cross is, when it is at a place with a name. The old word goes, then the new one comes. */
  private caption(look: Outlook): void {
    let best: typeof this.here = null, near = Infinity
    for (const n of this.names) {
      // who has just come here stays here for a few metres more, so that the word does not flicker at the edge
      const own = n === this.here, far = Math.hypot(n[1] - look.x, n[2] - look.z) * (own ? 0.85 : 1)
      if (far < n[3] && far < near) { near = far; best = n }
    }
    if (best === this.here) return
    this.here = best
    flag(this.place, 'show', false)
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => { put(this.place, this.here?.[0] ?? ''); flag(this.place, 'show', !!this.here) }, 200)
  }

  /** At most three names on the map, the nearest to the cross first, when there is room for words: close, or on a large screen. Never over a marked area. */
  private words(px: number, sx: (x: number) => number, sz: (z: number) => number, m: number, x: number, y: number, hints: NonNullable<HudState['hints']>): void {
    if (!this.names.length || this.moving || (this.now < CLOSER && this.side < 170)) return
    const { c, dpr } = this, size = Math.max(12, this.side / 15) * dpr, taken = [{ x, y, w: 13 * dpr, h: 13 * dpr }]
    c.font = `${size}px B612, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'
    // the place that is the caption already is not said twice
    const all = this.names.filter((n) => n !== this.here).map(([text, nx, nz]) => ({ text, x: sx(nx), y: sz(nz) })).filter((n) => n.x > 0 && n.x < px && n.y > 0 && n.y < px).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))
    let left = 3
    for (const n of all) {
      const w = c.measureText(n.text).width / 2 + 3 * dpr, h = size * 0.7
      if (w * 2 > px) continue
      // a name at the edge moves in, so that it can be read
      const q = { x: clamp(n.x, w, px - w), y: clamp(n.y, h, px - h), w, h }
      if (taken.some((t) => Math.abs(t.x - q.x) < t.w + q.w && Math.abs(t.y - q.y) < t.h + q.h)) continue
      if (hints.some((a) => Math.hypot(Math.max(0, Math.abs(sx(a.x) - q.x) - w), Math.max(0, Math.abs(sz(a.z) - q.y) - h)) < a.r * m)) continue
      taken.push(q)
      c.lineWidth = 3 * dpr; c.lineJoin = 'round'; c.strokeStyle = 'rgb(0 0 0 / .75)'; c.strokeText(n.text, q.x, q.y)
      c.fillStyle = 'rgb(255 255 255 / .82)'; c.fillText(n.text, q.x, q.y)
      if (!--left) return
    }
  }

  /** The streets under everything: on the way the whole city is simply enlarged, at the end comes the sharp piece. */
  private ground(px: number, m: number): void {
    const { c, view: v, at } = this
    if (this.now < CLOSER) {
      const w = 2 * v.reach * (this.whole.width / (2 * this.half)), o = this.whole.width / (2 * this.half)
      c.drawImage(this.whole, (v.x - v.reach + this.half) * o, (v.z - v.reach + this.half) * o, w, w, 0, 0, px, px)
      return
    }
    if (Math.abs(v.x - at.x) + v.reach > at.reach || Math.abs(v.z - at.z) + v.reach > at.reach) {
      this.at = { x: v.x, z: v.z, reach: v.reach * SPARE }
      this.paint(this.piece, v.x, v.z, this.at.reach, SPARE)
    }
    const { x, z, reach } = this.at, size = 2 * reach * m
    c.drawImage(this.piece, (x - reach - v.x + v.reach) * m, (z - reach - v.z + v.reach) * m, size, size)
  }
}
