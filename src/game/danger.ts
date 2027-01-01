import type { Vec3 } from '../contracts.ts'
import type { Person } from '../sim/crowd.ts'
import { flat, TAU } from '../sim/math.ts'
import { CRUSHES, DEADLY, type Simulation } from '../sim/simulation.ts'

/** so long a missile flies, and a moment for the finger: who will be there then counts before the shot */
const AHEAD = 10.5
/** one step more than the blast reaches: nobody walks exactly where he is expected */
const ROOM = DEADLY + 1
const AROUND = [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5]] as const

/**
 * Who would be hurt that should not be. It looks at the circle of the blast round the locked target, or round the laser while a missile flies to it, and
 * asks who will be in there at the moment of the hit: people go on along their way, and so does the target.
 */
export class Danger {
  /** unarmed people in the circle; -1: there is no circle now */
  unarmed = -1
  /** its middle on the ground, now */
  readonly at: Vec3 = [0, 0, 0]
  private sim: Simulation
  /** where the target will be at the hit */
  private tx = 0; private tz = 0
  private then: [x: number, z: number] = [0, 0]
  /** who was found inside last time, without those in cars */
  private found: Person[] = []
  /** passers-by keep away by chance */
  private lucky: boolean

  constructor(sim: Simulation, lucky: boolean) { this.sim = sim; this.lucky = lucky }

  look(): void {
    const { drone, crowd, traffic, missile, spot } = this.sim, { at } = this
    // when a house is in the way the missile goes where the laser lies
    const m = missile.active && drone.blockedFor > 0.2 ? null : drone.mark
    if (!m && !missile.active) { this.unarmed = -1; return }
    const p = m?.kind === 'person' ? crowd.list[m.id] : null, c = m?.kind === 'car' ? traffic.cars[m.id] : p && p.car >= 0 ? traffic.cars[p.car] : null, left = missile.active ? missile.tgo : AHEAD
    const on = c ?? p
    at[0] = on ? on.x : spot[0]; at[1] = on ? on.y : spot[1]; at[2] = on ? on.z : spot[2]
    this.tx = at[0]; this.tz = at[2]
    if (p && !c) { crowd.later(p, left, this.then); [this.tx, this.tz] = this.then }
    this.unarmed = this.count(at[0], at[2], left, p, c?.id ?? -1)
    // who would walk into it stops for a moment before, and looks at his phone
    if (this.lucky && missile.active) for (const q of this.found) {
      if (q.doing !== 'walk' || q.road || q.zebra >= 0 || q.mate >= 0 || Math.min(flat(q.x - this.tx, q.z - this.tz), flat(q.x - at[0], q.z - at[2])) < ROOM + 1.5) continue
      this.sim.life.pause(q, left + 1 + (q.id % 3)); this.unarmed--
    }
  }

  /** How many would be hurt at tx, tz when it comes down in `left` seconds. Before the shot and in the last seconds those count too who stand there now, at x, z. */
  private count(x: number, z: number, left: number, but: Person | null, car: number): number {
    const { crowd, traffic, missile } = this.sim, { world } = this.sim.town, now = !missile.active || left < 2, { then, tx, tz } = this
    let n = 0
    this.found.length = 0
    for (const q of crowd.list) {
      if (q.armed || q === but || !q.alive || !q.visible || (car >= 0 && q.car === car) || flat(q.x - tx, q.z - tz) > 30) continue
      crowd.later(q, left, then)
      const inside = flat(then[0] - tx, then[1] - tz) < ROOM || (now && flat(q.x - x, q.z - z) < ROOM)
      // walls protect
      if (inside && !world.between(tx, 1, tz, then[0], 1, then[1], false)) { n++; this.found.push(q) }
    }
    // a car that comes past at the wrong moment; further ahead nobody can tell
    if (left < 4) for (const c of traffic.cars) {
      if (c.mode !== 'drive' || c.id === car || c.armed || Math.abs(c.x - tx) > 60 || Math.abs(c.z - tz) > 60) continue
      const s = Math.sin(c.heading), k = Math.cos(c.heading), ahead = (tx - c.x) * s + (tz - c.z) * k - c.speed * left, side = -(tx - c.x) * k + (tz - c.z) * s
      if (Math.abs(ahead) < c.length / 2 + CRUSHES + left / 2 && Math.abs(side) < c.width / 2 + CRUSHES) n += c.people.length
    }
    return n
  }

  /** The nearest ground on which nobody will be when the missile comes, which it can still reach and the laser can see; null: nowhere. */
  refuge(out: Vec3): boolean {
    const { drone, missile, traffic } = this.sim, { world } = this.sim.town, { at, position: p } = { at: this.at, position: drone.position }, left = missile.tgo, far = 0.8 * (9 * left + 6.5 * left * left)
    let best = Infinity
    for (let r = 9; r <= Math.min(33, far); r += 4) for (let i = 0; i < 20; i++) {
      const a = (i / 20) * TAU, x = at[0] + Math.sin(a) * r, z = at[2] + Math.cos(a) * r, y = world.ground.height(x, z)
      // the street is for cars, and its edge is too close to them
      let cost = r
      for (const [dx, dz] of AROUND) if (world.ground.layer(x + dx, z + dz) === 'asphalt') cost += 7
      if (cost >= best || world.between(p[0], p[1], p[2], x, y + 0.4, z, false)) continue
      this.tx = x; this.tz = z
      cost += this.count(x, z, left, null, -1) * 100
      traffic.near(x, z, (c) => { if (flat(c.x - x, c.z - z) < c.length / 2 + CRUSHES) cost += 6 })
      if (cost < best) { best = cost; out[0] = x; out[1] = y; out[2] = z }
    }
    return best < Infinity
  }
}
