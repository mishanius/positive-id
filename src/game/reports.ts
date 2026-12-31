import type { Person } from '../sim/crowd.ts'
import { flat, Rng, TAU } from '../sim/math.ts'
import type { Simulation } from '../sim/simulation.ts'

export interface Area { x: number; z: number; r: number; fresh: number }
/** Men who count as one: close together, or in one car. `due`: when the next report about them comes. */
interface Group { men: Person[]; area: Area | null; at: number; due: number }

/** metres: closer than this they are one group, further than that they are two */
const TOGETHER = 40, APART = 55
/** a car is quick: its area is larger, and a report comes every so many seconds */
const RIDE = 130, RHYTHM = 12
/** the man is off the middle by this share of the radius */
const LEAST = 0.25, MOST = 0.65
const FRESH = 6

/**
 * What the player is told about the armed men: areas on the small map in which they are thought to be. An area is never
 * exact, and it stays where it is until somebody leaves it: then a new report comes a few seconds later.
 */
export class Reports {
  readonly areas: Area[] = []
  private groups: Group[] = []
  private sim: Simulation
  private radius: number
  private rng: Rng
  private time = 0

  constructor(sim: Simulation, radius: number, seed: number) {
    this.sim = sim; this.radius = radius; this.rng = new Rng(seed ^ 0x5eed)
    this.sort(0)
    for (const g of this.groups) this.report(g)
    this.list()
  }

  /** The area in which this man is thought to be. */
  about(p: Person): Area | null { return this.groups.find((g) => g.men.includes(p))?.area ?? null }

  step(dt: number): void {
    const before = Math.floor(this.time * 5)
    this.time += dt
    for (const g of this.groups) if (g.area) g.area.fresh = Math.max(0, 1 - (this.time - g.at) / FRESH)
    if (Math.floor(this.time * 5) === before) return
    this.sort(3)
    for (const g of this.groups) {
      const { area: a } = g, soon = () => { if (g.due === Infinity) g.due = this.time + this.rng.range(3, 6) }
      if (!a || g.men.some((p) => flat(p.x - a.x, p.z - a.z) > a.r * 0.9)) soon()
      if (this.driving(g.men[0]) && this.time - g.at >= RHYTHM) g.due = Math.min(g.due, this.time)
      // while the player follows him there is nothing to report
      if (this.time >= g.due && !this.followed(g)) this.report(g)
    }
    this.list()
  }

  private driving(p: Person): boolean { return p.car >= 0 && this.sim.traffic.cars[p.car].speed > 1 }

  private together(p: Person, q: Person, far: number): boolean {
    if (p.car >= 0 && p.car === q.car) return true
    return !this.driving(p) && !this.driving(q) && flat(p.x - q.x, p.z - q.z) <= far
  }

  private followed(g: Group): boolean {
    const m = this.sim.drone.mark
    return !!m && g.men.some((p) => (m.kind === 'person' ? p.id === m.id : p.car === m.id))
  }

  /** Who is dead leaves his group, who comes close joins one, and those who go away get a report of their own. `later`: the least wait for it. */
  private sort(later: number): void {
    const { rng, time } = this, group = (men: Person[]): Group => ({ men, area: null, at: time, due: later ? time + rng.range(later, later * 2) : time })
    for (const g of this.groups) g.men = g.men.filter((p) => p.alive)
    this.groups = this.groups.filter((g) => g.men.length)
    for (const p of this.sim.armed.men) if (p.alive && !this.groups.some((g) => g.men.includes(p))) this.groups.push(group([p]))
    for (const g of [...this.groups]) {
      // the part of the first man stays the group; two who drive away from two who walk are another one
      for (let rest = g.men, own = true; rest.length; own = false) {
        const part = [rest[0]]
        for (const p of part) part.push(...rest.filter((q) => !part.includes(q) && this.together(p, q, APART)))
        rest = rest.filter((p) => !part.includes(p))
        // who leaves does not wait longer than the others for a report that is already due
        if (own) g.men = part; else { const n = group(part); this.groups.push({ ...n, due: Math.min(n.due, g.due) }) }
      }
    }
    for (let i = 0; i < this.groups.length; i++) for (let k = this.groups.length - 1; k > i; k--) {
      const a = this.groups[i], b = this.groups[k]
      if (!a.men.some((p) => b.men.some((q) => this.together(p, q, TOGETHER)))) continue
      a.men.push(...b.men); a.area ??= b.area; a.due = Math.min(a.due, b.due)
      this.groups.splice(k, 1)
    }
  }

  /** A new circle: everybody of the group is inside, and nobody at its middle. */
  private report(g: Group): void {
    const { rng } = this, first = g.men[0], ride = this.driving(first), r = ride ? RIDE : this.radius, edge = this.sim.town.world.half
    let x = 0, z = 0
    for (const p of g.men) { x += p.x / g.men.length; z += p.z / g.men.length }
    const area = { x, z, r, fresh: 1 }
    for (let tries = 0; tries < 60; tries++) {
      // a car is reported where it is going to
      const a = ride ? first.heading + rng.range(-1, 1) : rng.range(0, TAU), off = r * rng.range(LEAST, MOST)
      area.x = x + Math.sin(a) * off; area.z = z + Math.cos(a) * off
      if (Math.max(Math.abs(area.x), Math.abs(area.z)) < edge && g.men.every((p) => { const d = flat(p.x - area.x, p.z - area.z); return d > r * 0.22 && d < r * 0.86 })) break
    }
    g.area = area; g.at = this.time; g.due = Infinity
  }

  private list(): void {
    this.areas.length = 0
    for (const g of this.groups) if (g.area) this.areas.push(g.area)
  }
}
