import type { CityData, HudState } from '../contracts.ts'
import type { Outlook } from './areas.ts'
import { el } from './dom.ts'

/** Amber for an area that waits, the colour of the own system for the one the camera looks into. */
const AMBER = '255 184 56', OWN = '61 242 201'

/**
 * The small map: north is up, streets as faint lines, the piece of ground in the picture, the drone at the edge it looks in from,
 * and the areas in which somebody armed is thought to be. A tap on it takes the camera there.
 */
export class SmallMap {
  readonly root = el('canvas.map')
  private c = this.root.getContext('2d')!
  private streets = document.createElement('canvas')
  private city: CityData | null = null
  private side = 0; private dpr = 1
  private last = ''

  constructor(go: (x: number, z: number) => void) {
    this.root.setAttribute('role', 'button')
    this.root.setAttribute('aria-label', 'Map: tap to look there')
    this.root.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      const r = this.root.getBoundingClientRect(), half = this.city?.half ?? 600, at = (v: number) => (Math.min(1, Math.max(0, v)) * 2 - 1) * half
      go(at((e.clientX - r.left) / r.width), at((e.clientY - r.top) / r.height))
    })
  }

  load(city: CityData): void { this.city = city; this.paint() }

  size(dpr: number): void {
    const side = this.root.clientWidth
    if (!side || (side === this.side && dpr === this.dpr)) return
    this.side = side; this.dpr = dpr
    this.root.width = this.root.height = this.streets.width = this.streets.height = Math.round(side * dpr)
    this.paint()
  }

  private paint(): void {
    this.last = ''
    if (!this.city || !this.side) return
    const c = this.streets.getContext('2d')!, m = (this.side * this.dpr) / (2 * this.city.half), o = this.city.half
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.clearRect(0, 0, this.streets.width, this.streets.height)
    c.setTransform(m, 0, 0, m, o * m, o * m)
    c.lineJoin = c.lineCap = 'round'
    c.strokeStyle = '#fff'
    for (const l of this.city.lanes) {
      c.globalAlpha = l.speed > 9 ? 0.36 : 0.2
      c.lineWidth = (l.speed > 9 ? 1 : 0.8) * (this.dpr / m)
      c.beginPath()
      for (let i = 0; i < l.p.length; i += 2) c.lineTo(l.p[i], l.p[i + 1])
      c.stroke()
    }
  }

  draw(s: HudState, look: Outlook): void {
    const f = s.footprint, hints = s.hints ?? []
    if (!this.city || !this.side || f.length < 8) return
    const key = f.map((v) => v.toFixed(0)).join() + s.sight.azimuth.toFixed(2) + look.inside + hints.map((h) => `${h.x.toFixed(0)},${h.z.toFixed(0)},${h.r.toFixed(0)},${h.fresh.toFixed(2)}`).join()
    if (key === this.last) return
    this.last = key
    const { c, dpr, city } = this, px = this.root.width, m = px / (2 * city.half), at = (v: number) => (v + city.half) * m
    c.clearRect(0, 0, px, px)
    c.drawImage(this.streets, 0, 0)
    hints.forEach((h, i) => {
      const mine = i === look.inside, tone = mine ? OWN : AMBER, r = h.r * m
      const soft = c.createRadialGradient(at(h.x), at(h.z), 0, at(h.x), at(h.z), r)
      soft.addColorStop(0, `rgb(${tone} / .34)`); soft.addColorStop(1, `rgb(${tone} / .2)`)
      c.beginPath(); c.arc(at(h.x), at(h.z), r, 0, 7); c.fillStyle = soft; c.fill()
      c.lineWidth = (mine ? 2 : 1.5) * dpr; c.strokeStyle = `rgb(${tone} / .9)`; c.stroke()
      // a new report: one calm ring that grows out of the area
      if (h.fresh > 0) { c.beginPath(); c.arc(at(h.x), at(h.z), r * (1 + 0.8 * (1 - h.fresh)), 0, 7); c.lineWidth = 1.5 * dpr; c.strokeStyle = `rgb(${tone} / ${(h.fresh * 0.9).toFixed(2)})`; c.stroke() }
    })
    const x = at(look.x), y = at(look.z)
    const ax = Math.sin(s.sight.azimuth), ay = Math.cos(s.sight.azimuth)
    // the drone flies far outside the map: it is shown where its line of sight comes in
    const edge = 5 * dpr
    const reach = Math.min(ax ? (ax > 0 ? x - edge : px - edge - x) / Math.abs(ax) : 1e9, ay ? (ay > 0 ? y - edge : px - edge - y) / Math.abs(ay) : 1e9)
    const dx = x - ax * reach, dy = y - ay * reach
    const line = (w: number, colour: string) => { c.lineWidth = w * dpr; c.strokeStyle = colour; c.stroke() }
    c.lineJoin = 'round'
    c.beginPath(); c.moveTo(dx, dy); c.lineTo(x, y); line(3, 'rgb(0 0 0 / .5)'); line(1.2, '#3df2c9')
    c.beginPath()
    for (let i = 0; i < 8; i += 2) c.lineTo(at(f[i]), at(f[i + 1]))
    c.closePath(); c.fillStyle = 'rgb(255 255 255 / .22)'; c.fill(); line(3, 'rgb(0 0 0 / .5)'); line(1.4, '#fff')
    const size = Math.hypot(f[0] - f[4], f[1] - f[5]) * m
    if (size < 9 * dpr) { c.beginPath(); c.arc(x, y, 3.2 * dpr, 0, 7); c.fillStyle = '#fff'; c.fill(); line(1.4, 'rgb(0 0 0 / .7)') }
    c.save(); c.translate(dx, dy); c.rotate(-s.sight.azimuth)
    c.beginPath(); c.moveTo(0, 5 * dpr); c.lineTo(4 * dpr, -4 * dpr); c.lineTo(-4 * dpr, -4 * dpr); c.closePath()
    line(2.4, 'rgb(0 0 0 / .7)'); c.fillStyle = '#3df2c9'; c.fill(); c.restore()
  }
}
