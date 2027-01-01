import type { Vec3 } from '../contracts.ts'
import type { Simulation } from '../sim/simulation.ts'

/** a missile that is fired now comes down after so many seconds; it looks at every so many of them */
const FLIGHT = 10.4, EVERY = 0.8
/** longer than this the lock does not wait for him; and at the end the laser must lie on him */
const BEARS = 2.4
/** seconds until it is said, and how long it stays at least: so that it never flickers */
const SURE = 0.3, STAYS = 1

/**
 * Will a house hide the locked man, or the car, while a missile flies to him? People go on along their way, and the drone on its circle. It says so about
 * everybody: if it did so only about armed men, everybody would know who is armed.
 */
export class Forecast {
  hides = false
  private sim: Simulation
  private since = 0; private left = 0
  private at: [x: number, z: number] = [0, 0]; private eye: Vec3 = [0, 0, 0]

  constructor(sim: Simulation) { this.sim = sim }

  /** Ten times a second. */
  step(dt: number): void {
    this.since = this.hidden() ? this.since + dt : 0
    if (this.since > SURE) this.left = STAYS
    else this.left -= dt
    this.hides = this.left > 0 && !this.sim.missile.active && !!this.sim.drone.mark
  }

  private hidden(): boolean {
    const { drone, missile, crowd, traffic, armed, chase, town: { world } } = this.sim, { at, eye } = this, m = drone.mark
    if (!m || missile.active || drone.state !== 'locked') return false
    const p = m.kind === 'person' ? crowd.list[m.id] : null, c = m.kind === 'car' ? traffic.cars[m.id] : null
    // in the first levels the drone almost stands while a missile flies, and a man stops before he walks out of sight
    const easy = armed.easy || !!chase?.easy
    let run = 0
    for (let t = EVERY; t < FLIGHT + 0.01; t += EVERY) {
      if (p) crowd.later(p, armed.easy ? 0 : t, at)
      else if (c && c.mode === 'drive') { traffic.along(c, c.s + Math.min(c.speed * t, 95)); at[0] = traffic.x; at[1] = traffic.z } else if (c) { at[0] = c.x; at[1] = c.z }
      drone.later(easy ? t * 0.25 : t, eye)
      run = world.between(at[0], world.ground.height(at[0], at[1]) + 1.3, at[1], eye[0], eye[1], eye[2], false) ? run + EVERY : 0
      if (run > BEARS) return true
    }
    return run > 0
  }
}
