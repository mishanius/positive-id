import type { Vec3 } from '../contracts.ts'
import { clamp, flat, RAD, space } from './math.ts'

/** Steps of 1/60 s from the shot to the impact: exactly ten seconds. */
export const FLIGHT = 600
const STEPS = 60

/** One missile. It flies to a point that follows the laser spot, and the later it is the less it can still turn. */
export class Missile {
  active = false
  /** steps left */
  left = 0
  /** the point it flies to */
  readonly aim: Vec3 = [0, 0, 0]
  readonly position: Vec3 = [0, 0, 0]
  readonly velocity: Vec3 = [0, 0, 0]
  /** direction of the last part of the way, length 1 */
  readonly dive: Vec3 = [0, -1, 0]
  private from: Vec3 = [0, 0, 0]

  get tgo(): number { return this.left / STEPS }

  launch(from: Vec3, spot: Vec3): void {
    this.active = true; this.left = FLIGHT
    this.from = [from[0], from[1] - 12, from[2]]
    this.aim[0] = spot[0]; this.aim[1] = spot[1]; this.aim[2] = spot[2]
    this.fly(from)
  }

  /** One step towards the spot; true when it arrives. */
  step(spot: Vec3, drone: Vec3): boolean {
    const dx = spot[0] - this.aim[0], dy = spot[1] - this.aim[1], dz = spot[2] - this.aim[2], far = space(dx, dy, dz)
    const reach = (9 + 13 * this.tgo) / STEPS, k = far > reach ? reach / far : 1
    this.aim[0] += dx * k; this.aim[1] += dy * k; this.aim[2] += dz * k
    this.left--
    this.fly(drone)
    if (this.left > 0) return false
    this.active = false
    return true
  }

  private fly(drone: Vec3): void {
    // it comes from the side of the drone but steeper than the drone looks: what the laser reaches, the missile reaches too
    const { aim, dive, position: p, velocity: v, from } = this
    const hx = aim[0] - drone[0], hz = aim[2] - drone[2], h = flat(hx, hz) || 1
    const down = clamp(Math.atan2(drone[1] - aim[1], h) + 8 * RAD, 62 * RAD, 80 * RAD)
    dive[0] = (hx / h) * Math.cos(down); dive[1] = -Math.sin(down); dive[2] = (hz / h) * Math.cos(down)
    // a curve from the drone up to a point above the target and then straight down the dive, 300 m/s at its end
    const t = 1 - this.left / FLIGHT, s = 1 - t, far = 1500
    for (let i = 0; i < 3; i++) {
      const top = aim[i] - dive[i] * far
      p[i] = s * s * from[i] + 2 * s * t * top + t * t * aim[i]
      v[i] = (2 * s * (top - from[i]) + 2 * t * (aim[i] - top)) / 10
    }
  }
}
