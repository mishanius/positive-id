import type { Crowd, Person } from './crowd.ts'
import type { Life } from './life.ts'
import { flat, type Rng } from './math.ts'
import type { Walks } from './walks.ts'
import type { World } from './world.ts'

/** m/s in the open; and how far it is from one wall to the next, in metres */
const SPRINT = 5.6, NEAR = 18, FAR = 60
/** seconds in a house, and before the way out at another side */
const INSIDE = [8, 16] as const

/** How restless he is: seconds at a wall, and the share of his ways that lead through a house. */
export interface Restless { rest: readonly [number, number]; through: number; /** the first thing the first of them does is to go through a house */ first?: boolean }

/** `x`, `z`, `since`: where he was a moment ago, to see whether he gets on; `dark`: seconds since the drone could see him */
interface Run {
  until: number; door: number; been: number[]; trips: number; x: number; z: number; since: number; dark: number
  /** the other one of a pair, whether it is his turn to run, and whether he leads to a new house or follows the other */
  mate: Person | null; turn: boolean; leads: boolean
  /** he was the first of them */
  first: boolean
}

/** An armed man who never walks: he waits at the wall of a house until the way is free, sprints to the next one, goes in at one door and comes out at another. */
export class Runner {
  private runs = new Map<number, Run>()
  private crowd: Crowd; private life: Life; private walks: Walks; private world: World; private rng: Rng
  private way: Restless

  constructor(crowd: Crowd, life: Life, walks: Walks, world: World, rng: Rng, way: Restless) { this.crowd = crowd; this.life = life; this.walks = walks; this.world = world; this.rng = rng; this.way = way }

  has(p: Person): boolean { return this.runs.has(p.id) }

  /** He begins at the door of a house near x, z from which there is a way on, seen from the drone; false when there is none. */
  begin(p: Person, x: number, z: number, seen: (x: number, z: number) => boolean, first: number): boolean {
    const { doors } = this.life
    let best = -1, near = 300
    doors.forEach((d, i) => { const far = flat(d.x - x, d.z - z); if (far < near && seen(d.x, d.z) && this.ways(d.x, d.z).length) { near = far; best = i } })
    if (best < 0) return false
    const d = doors[best]
    this.runs.set(p.id, { until: first, door: best, been: [best], trips: 0, x: d.x, z: d.z, since: 0, dark: 0, mate: null, turn: true, leads: true, first: !this.runs.size })
    p.x = d.x; p.z = d.z; p.heading = d.heading
    this.wait(p, first)
    return true
  }

  /** He is in this house now, and comes out later. */
  enter(p: Person, door: { x: number; z: number }, until: number): void {
    const run = this.runs.get(p.id)!
    run.door = this.life.doors.findIndex((d) => d.x === door.x && d.z === door.z); run.until = until
    p.visible = false; p.doing = 'inside'; p.x = door.x; p.z = door.z
  }

  /** Two work together: this one comes to the house of the other, and waits beside him until he has run ahead. */
  join(p: Person, first: Person): void {
    const run = this.runs.get(p.id)!, other = this.runs.get(first.id)!
    run.mate = first; other.mate = p; run.door = other.door; run.turn = false; run.leads = false
    ;[p.x, p.z] = this.beside(other.door); p.heading = this.life.doors[other.door].heading
  }

  /** The place beside a door, a step along the wall, for the second man. */
  private beside(door: number): [x: number, z: number] {
    const d = this.life.doors[door], s = Math.sin(d.heading), c = Math.cos(d.heading)
    for (const k of [1.4, -1.4]) { const x = d.x + c * k, z = d.z - s * k; if (this.world.insideBuilding(x, z) < 0 && this.world.insideBuilding(x - s * 1.5, z - c * 1.5) >= 0) return [x, z] }
    return [d.x + s * 0.8, d.z + c * 0.8]
  }

  /** Doors to which one can run straight from here: nothing between but streets, grass and low things. */
  private ways(x: number, z: number): number[] {
    const { doors } = this.life, out: number[] = []
    doors.forEach((o, i) => { const far = flat(o.x - x, o.z - z); if (far > NEAR && far < FAR && this.free(x, z, o.x, o.z)) out.push(i) })
    return out
  }

  /** No house, however low, and no water in between. Both ends stand close to a wall. */
  private free(ax: number, az: number, bx: number, bz: number): boolean {
    const { world } = this, n = Math.ceil(flat(bx - ax, bz - az) / 1.5)
    for (let i = 1; i < n; i++) {
      const x = ax + ((bx - ax) * i) / n, z = az + ((bz - az) * i) / n
      if (world.insideBuilding(x, z) >= 0 || world.ground.layer(x, z) === 'water') return false
    }
    return true
  }

  private wait(p: Person, until: number): void {
    const run = this.runs.get(p.id)!, d = this.life.doors[run.door]
    run.until = until
    p.doing = 'wall'; p.want = p.pace = 0; p.face = run.door >= 0 ? d.heading : p.heading
  }

  /** Ten times a second. `stays`: a missile is on its way to him, and in the first levels he does not run away from it. */
  think(p: Person, now: number, seen: (x: number, z: number) => boolean, stays: boolean): void {
    const run = this.runs.get(p.id)!, { rng } = this
    run.dark = p.visible && seen(p.x, p.z) ? 0 : run.dark + 0.1
    if (p.doing === 'wall' || p.doing === 'aim') {
      p.want = 0
      // where nobody can see him he does not stay
      if (run.dark) run.until -= 0.4
      // alone again: then it is always his turn
      if (run.mate && !run.mate.alive) { run.mate = null; run.turn = run.leads = true; run.until = now + 4 }
      if (run.mate) p.doing = run.turn ? 'wall' : 'aim'
      if (now < run.until || stays || !run.turn) return
      if (!run.mate && run.door >= 0 && run.dark < 8 && (run.trips ? rng.chance(this.way.through) : this.way.first && run.first)) { this.crowd.release(p); p.visible = false; p.doing = 'inside'; run.until = now + rng.range(...INSIDE); return }
      this.dash(p, run, now, seen)
    } else if (p.doing === 'inside') {
      if (now > run.until) this.comeOut(p, run, now, seen)
    } else if (p.doing === 'walk') {
      if (!this.crowd.follow(p, SPRINT, true)) {
        // against a fence or between parked cars: another way
        if (now - run.since > 1) { const moved = flat(p.x - run.x, p.z - run.z); run.x = p.x; run.z = p.z; run.since = now; if (moved < 1) this.dash(p, run, now, seen) }
        return
      }
      p.x += (p.endX - p.x) * 0.5; p.z += (p.endZ - p.z) * 0.5
      this.wait(p, now + rng.range(...this.way.rest))
      // who led lets the other come after him; who came after him leads next
      const other = run.mate && this.runs.get(run.mate.id)
      if (other) { if (run.leads) { run.turn = run.leads = false; other.turn = true; other.leads = false; other.until = now + rng.range(1.5, 3) } else { run.turn = run.leads = true; other.turn = other.leads = false } }
    } else this.wait(p, now + 1)
  }

  /** Over the open ground to the next house: where the drone sees him, and best over a street. */
  private dash(p: Person, run: Run, now: number, seen: (x: number, z: number) => boolean): void {
    const { doors } = this.life, { ground } = this.world
    const other = run.mate && !run.leads ? this.runs.get(run.mate.id) : null
    if (other && other.door >= 0) {
      const [x, z] = this.beside(other.door), path = this.free(p.x, p.z, x, z) ? [] : this.walks.path(this.life.nodeOf(p), doors[other.door].node, p.id)
      if (path) { run.door = other.door; this.go(p, run, now, path, x, z); return }
    }
    // nobody may stay out of sight for long: then to the nearest open place
    if (run.dark > 16) {
      const { walks } = this, start = this.life.nodeOf(p), spot = walks.nearest(p.x, p.z, 130, (n) => walks.inside(n) && seen(walks.x[n], walks.z[n])), path = spot >= 0 && start >= 0 && spot !== start ? walks.path(start, spot, p.id) : null
      if (path) { run.door = -1; this.go(p, run, now, path, walks.x[spot], walks.z[spot]); return }
    }
    let best = -1, liking = -Infinity
    // the longer nobody could see him, the more it counts
    const light = 2 + run.dark / 4
    for (const i of this.ways(p.x, p.z)) {
      const d = doors[i], mx = (d.x + p.x) / 2, mz = (d.z + p.z) / 2
      let street = 0
      for (let k = 0.2; k < 0.9; k += 0.15) if (ground.layer(p.x + (d.x - p.x) * k, p.z + (d.z - p.z) * k) === 'asphalt') street = 1
      const l = (seen(d.x, d.z) ? light : 0) + (seen(mx, mz) ? light : 0) + street - (run.been.includes(i) ? 2.5 : 0) + this.rng.next()
      if (l > liking) { liking = l; best = i }
    }
    // nothing straight ahead: along the footpaths to a door further away
    let path: number[] | null = []
    if (best < 0) {
      const start = this.life.nodeOf(p), some = doors.map((_, i) => i).filter((i) => { const far = flat(doors[i].x - p.x, doors[i].z - p.z); return far > 25 && far < 130 && (run.dark < 10 || seen(doors[i].x, doors[i].z)) })
      path = null
      for (let i = 0; i < 6 && !path && start >= 0 && some.length; i++) { best = this.rng.pick(some); path = this.walks.path(start, doors[best].node, p.id + i) }
    }
    if (!path) { this.wait(p, now + 3); return }
    run.door = best
    run.been.push(best); if (run.been.length > 3) run.been.shift()
    this.go(p, run, now, path, doors[best].x, doors[best].z)
  }

  private go(p: Person, run: Run, now: number, path: number[], x: number, z: number): void {
    run.trips++; run.x = p.x; run.z = p.z; run.since = now
    p.doing = 'walk'; p.goal = 0
    this.crowd.route(p, path, x, z)
  }

  /** At another side of the house, where one can go on. */
  private comeOut(p: Person, run: Run, now: number, seen: (x: number, z: number) => boolean): void {
    const { world, life: { doors } } = this, d = doors[run.door], house = world.insideBuilding(d.x - Math.sin(d.heading) * 1.5, d.z - Math.cos(d.heading) * 1.5)
    let x = d.x, z = d.z, heading = d.heading, liking = 0
    const other = doors.findIndex((o, i) => i !== run.door && flat(o.x - d.x, o.z - d.z) < 70 && world.insideBuilding(o.x - Math.sin(o.heading) * 1.5, o.z - Math.cos(o.heading) * 1.5) === house)
    if (other >= 0) { run.door = other; x = doors[other].x; z = doors[other].z; heading = doors[other].heading } else if (house >= 0) {
      const { p: q } = world.city.buildings[house]
      for (let i = 0, j = q.length - 2; i < q.length; j = i, i += 2) {
        const ex = q[i] - q[j], ez = q[i + 1] - q[j + 1], long = flat(ex, ez)
        if (long < 3) continue
        for (const side of [1, -1]) {
          const nx = (ez / long) * side, nz = (-ex / long) * side, mx = (q[i] + q[j]) / 2 + nx * 0.5, mz = (q[i + 1] + q[j + 1]) / 2 + nz * 0.5, far = flat(mx - d.x, mz - d.z)
          if (far < 8 || Math.max(Math.abs(mx), Math.abs(mz)) > world.half - 5 || world.insideBuilding(mx + nx * 0.3, mz + nz * 0.3) >= 0 || world.insideBuilding(mx - nx, mz - nz) !== house || world.ground.layer(mx, mz) === 'water') continue
          // not into a courtyard without a way out
          const out = this.walks.nearest(mx, mz, 16, (m) => this.free(mx, mz, this.walks.x[m], this.walks.z[m]))
          if (out < 0) continue
          const l = 1 + (seen(mx, mz) ? 2 : 0) + this.rng.next()
          if (l > liking) { liking = l; x = mx; z = mz; heading = Math.atan2(nx, nz) }
        }
      }
      // this side has no door of its own on the map: from here he runs to the nearest one he can see
      if (liking) run.door = -1
    }
    p.visible = true; p.x = x; p.z = z; p.y = world.ground.height(x, z); p.heading = heading; p.speed = 0
    this.wait(p, now + this.rng.range(1.5, 3.5))
  }
}
