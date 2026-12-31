import type { CityData } from '../contracts.ts'

/** Seconds until the whole plan is drawn. */
const TIME = 2.6

/**
 * The plan of the city in thin lines, houses and streets, from the middle outwards: what one sees until the real city is there.
 * It is drawn once and never again, and its memory is given back when the cover goes.
 */
export class Plan {
  readonly root = document.createElement('canvas')
  private parts: { far: number; draw: (c: CanvasRenderingContext2D) => void }[] = []
  private done = 0
  private begun = 0

  city(city: CityData): void {
    const reach = city.half * 1.5, line = (c: CanvasRenderingContext2D, p: number[]): void => { c.beginPath(); for (let i = 0; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]) }
    const add = (p: number[], draw: (c: CanvasRenderingContext2D) => void): void => {
      const far = Math.hypot(p[0], p[1])
      if (far < reach) this.parts.push({ far, draw })
    }
    for (const b of city.buildings) add(b.p, (c) => { line(c, b.p); c.closePath(); c.fillStyle = 'rgb(255 255 255 / .13)'; c.fill() })
    for (const l of city.lanes) {
      const wide = l.speed > 9
      add(l.p, (c) => { line(c, l.p); c.lineWidth = wide ? 2.6 : 1.4; c.strokeStyle = `rgb(255 255 255 / ${wide ? 0.42 : 0.24})`; c.stroke() })
    }
    this.parts.sort((a, b) => a.far - b.far)
    this.size()
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) this.upTo(this.parts.length)
    else { this.begun = performance.now(); this.grow() }
  }

  /** The window has another shape: everything that was there is there again at once. */
  size(): void {
    if (!this.parts.length) return
    const w = innerWidth, h = innerHeight, dpr = Math.min(devicePixelRatio || 1, 1.5), scale = (Math.max(w, h) / 1250) * dpr
    this.root.width = Math.round(w * dpr); this.root.height = Math.round(h * dpr)
    const c = this.root.getContext('2d')!
    c.setTransform(scale, 0, 0, scale, this.root.width / 2, this.root.height / 2)
    c.lineJoin = c.lineCap = 'round'
    const before = this.done
    this.done = 0
    this.upTo(before)
  }

  private upTo(n: number): void {
    const c = this.root.getContext('2d')!
    while (this.done < n) this.parts[this.done++].draw(c)
  }

  private grow(): void {
    if (!this.parts.length) return
    // outwards at an even speed, so there is more to draw the further it gets
    const t = (performance.now() - this.begun) / 1000 / TIME, far = Math.min(1, t) * this.parts[this.parts.length - 1].far
    let n = this.done
    while (n < this.parts.length && this.parts[n].far <= far) n++
    this.upTo(n)
    if (t < 1) requestAnimationFrame(() => this.grow())
  }

  /** The real city is there. */
  end(): void { this.parts = []; this.root.width = this.root.height = 0; this.root.remove() }
}
