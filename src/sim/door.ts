import { CLIP, type Crowd, type Person } from './crowd.ts'
import { ease, smooth, turn } from './math.ts'
import { type Car, KIND } from './traffic.ts'

/** Where a man stands before he gets in, metres left of the middle of the car and ahead of it; only these kinds have a door that opens. */
const STANDS: Record<number, readonly [left: number, ahead: number]> = { [KIND.sedan]: [1.39, -0.48], [KIND.pickup]: [1.41, -0.16] }
export const WITH_DOOR = Object.keys(STANDS).map(Number)
/** seconds: getting in or out as a whole; when the door begins to open, is open, begins to close, is closed */
const LONG = 2.8, IN = [0.4, 0.85, 2.2, 2.6] as const, OUT = [0.2, 0.6, 1.95, 2.4] as const

/** A point beside a car. */
export function beside(c: Car, left: number, ahead: number): [x: number, z: number] { const s = Math.sin(c.heading), k = Math.cos(c.heading); return [c.x + k * left + s * ahead, c.z - s * left + k * ahead] }

/** One man at the driver's door: he steps up to it, opens it and gets in, or he gets out and closes it. */
export class AtDoor {
  readonly man: Person; readonly way: 'in' | 'out'
  private car: Car; private crowd: Crowd
  private age: number
  private place: [x: number, z: number]; private heading: number

  constructor(crowd: Crowd, man: Person, car: Car, way: 'in' | 'out') {
    this.crowd = crowd; this.man = man; this.car = car; this.way = way
    this.place = beside(car, ...STANDS[car.kind]); this.heading = car.heading - Math.PI / 2
    // who wants to get in stands still for a moment first
    this.age = way === 'in' ? -0.35 : 0
    man.held = true; man.want = man.pace = man.speed = 0
    if (way === 'out') { [man.x, man.z] = this.place; man.heading = this.heading; man.visible = true; man.clip = CLIP.leaveCar; man.phase = 0 }
  }

  /** True when it is done: then he sits inside, or stands beside the car. */
  step(dt: number): boolean {
    const { man: p, car: c, place: [x, z] } = this, [from, open, to, closed] = this.way === 'in' ? IN : OUT
    this.age += dt
    if (!p.alive || c.mode === 'wreck') { p.held = false; if (c.door > 0) c.door = 0; return true }
    if (this.age < 0) {
      const k = ease(dt, 0.08)
      p.x += (x - p.x) * k; p.z += (z - p.z) * k; p.heading += turn(p.heading, this.heading) * k
      this.crowd.play(p, CLIP.idle, dt)
      return false
    }
    p.x = x; p.z = z; p.heading = this.heading; p.clip = this.way === 'in' ? CLIP.enterCar : CLIP.leaveCar; p.phase = this.age
    p.y = this.crowd.world.ground.height(x, z)
    // the seat of the pickup is higher: he steps on the sill
    if (c.kind === KIND.pickup) p.y += 0.25 * (this.way === 'in' ? smooth((this.age - 1.3) / 0.6) : 1 - smooth((this.age - 0.9) / 0.6))
    c.door = this.age < open ? smooth((this.age - from) / (open - from)) : 1 - smooth((this.age - to) / (closed - to))
    if (this.age < LONG) return false
    c.door = 0; p.held = false
    return true
  }
}
