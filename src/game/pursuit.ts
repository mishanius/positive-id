import type { ChaseState, Vec3 } from '../contracts.ts'
import type { Chase, Ways } from '../sim/chase.ts'
import { clamp, ease, flat, turn } from '../sim/math.ts'
import { type Simulation, STEP } from '../sim/simulation.ts'
import { paint, point } from '../sim/traffic.ts'

/** The numbers of a chase. */
export interface Plan extends Ways {
  /** seconds until he comes out of the house, and seconds the cross has to be near his car before the order comes */
  alert: number; follow: number
  /** the ring in which his car has to stay, its radius as a share of the height of the picture; and seconds from the start of the car until he is out of town */
  ring: number; limit: number
  /** how much of the speed of the car the camera takes over by itself while the cross is near it, 0 to 1 */
  help: number
  /** the order comes when he has a stretch before him on which no house hides him, and he stays in the open */
  open?: boolean
}

/** a car smaller than so many pixels cannot be followed */
const SMALL = 10
/** further away than this he is out of sight; so many seconds of that, and he is lost: before the order and after it */
const SIGHT = 45, PATIENCE = 10, HASTE = 5
/** seconds to find him again after a report; seconds from the order until he is out of town */
const SEARCH = 15, ESCAPES = 75
/** in the open: seconds ahead in which no house may hide him for longer than the lock can bear, and how long the order waits for that */
const CLEAR = 16, BEARS = 1.3, WAITS = 12
/** seconds the last word stays */
const LAST = 3

/** The stage in the middle of a level, as the player lives it: the alert, the man at the door, his car followed by hand, the order, the hit. */
export class Pursuit {
  readonly state: ChaseState
  /** the wanted man has been stopped */
  won = false
  over = false
  private sim: Simulation; private chase: Chase; private plan: Plan; private day: boolean
  /** seconds without him in sight, reports so far, seconds since the order (-1: not yet), and whether the player saw him before he drove off */
  private missing = 0; private reports = 0; private ordered = -1; private met = false
  /** seconds until he is out of town, as long as there is no order */
  private road: number
  /** seconds the order has waited for an open street */
  private held = 0
  /** the speed the camera has taken over */
  private vx = 0; private vz = 0
  private at: Vec3 = [0, 0, 0]

  constructor(sim: Simulation, chase: Chase, plan: Plan, day: boolean) {
    this.sim = sim; this.chase = chase; this.plan = plan; this.day = day; this.road = plan.limit; chase.easy = !!plan.open
    this.state = { phase: 'alert', x: chase.door[0], z: chase.door[2], left: plan.alert, of: plan.alert, metres: 0, follow: 0, near: false, ring: plan.ring }
  }

  step(): void {
    const { state: s, chase, sim } = this, { drone } = sim
    s.metres = flat(s.x - drone.target[0], s.z - drone.target[2])
    if (s.phase === 'stopped' || s.phase === 'away') { if ((s.left -= STEP) <= 0) this.over = true; return }
    if (chase.stage === 'over') { this.won = true; this.end('stopped'); return }
    if (s.phase === 'alert') {
      if ((s.left -= STEP) > 0) return
      // from now on there is only him; what is locked stays so while a missile needs it
      if (!sim.missile.active && drone.mark) drone.drop()
      chase.byHand = true; chase.go(); this.to('door', 0)
      return
    }
    if (s.phase === 'door') {
      if (this.off(chase.man.x, chase.man.y + 1, chase.man.z) < SIGHT) this.met = true
      if (chase.stage !== 'drives') return
      s.car = paint(chase.car, this.day)
      if (this.met) this.to('car', 0); else this.report()
      return
    }
    this.follow()
  }

  /** The cross and the car. */
  private follow(): void {
    const { state: s, chase, plan, sim } = this, { car: c } = chase, { drone } = sim
    const far = this.off(c.x, c.y + c.height / 2, c.z), large = (c.length / drone.height) * sim.lines >= SMALL
    s.near = far < plan.ring * drone.height && large
    this.missing = far > SIGHT || !large ? this.missing + STEP : 0
    // the hand does most of it, the camera a little: the ground under the cross goes along with him
    const on = far < SIGHT && large && !drone.mark ? plan.help : 0, k = ease(STEP, 0.6)
    this.vx += (Math.sin(c.heading) * c.speed * on - this.vx) * k; this.vz += (Math.cos(c.heading) * c.speed * on - this.vz) * k
    if (!drone.mark) drone.drift(this.vx * STEP, this.vz * STEP)
    const free = this.ordered >= 0
    if (free) this.ordered += STEP; else this.road -= STEP
    if (s.phase === 'car') {
      s.left = Math.max(0, this.road); s.of = plan.limit
      s.follow = clamp(s.follow + STEP * (s.near ? 1 / plan.follow : -1 / (plan.follow * 5)), 0, 1)
      if (plan.open && s.follow > 0.4) chase.show()
      if (s.follow >= 1 && plan.open && this.held < WAITS && chase.hidden(CLEAR) > BEARS) { this.held += STEP; s.follow = 0.99 }
      if (s.follow >= 1) { chase.byHand = false; chase.cleared = true; this.ordered = 0; this.to('approved', ESCAPES) }
    } else s.left -= STEP
    if (s.phase === 'lost' && s.near) { this.missing = 0; if (free) { this.to('approved', ESCAPES); s.left = ESCAPES - this.ordered } else this.to('car', 0) }
    // while a missile flies nobody gives up
    if (sim.missile.active) return
    if (this.ordered > ESCAPES || (!free && this.road <= 0) || (s.phase === 'lost' && s.left <= 0)) this.away()
    else if (s.phase !== 'lost' && this.missing > (free ? HASTE : PATIENCE)) { if (this.reports && !free) this.away(); else this.report() }
  }

  /** The radio says where he was last seen: the place he will be at in a moment. */
  private report(): void {
    const { state: s, chase } = this
    if (this.met) this.reports++
    this.met = true; this.missing = 0
    // he has just got in, or he drives: what counts is the way he takes
    const { car: c } = chase, [x, z] = chase.ahead(70), way = Math.atan2(x - c.x, z - c.z)
    ;[s.x, s.z] = chase.ahead(c.speed * 3)
    s.report = `GOING ${point(way)}${this.towards(way)}`
    this.to('lost', SEARCH)
  }

  /** A place with a name that lies ahead of him. */
  private towards(way: number): string {
    const { car: c } = this.chase
    let best = '', near = 500
    for (const [name, x, z] of this.sim.town.world.city.names ?? []) {
      const far = flat(x - c.x, z - c.z)
      if (far > 90 && far < near && Math.abs(turn(way, Math.atan2(x - c.x, z - c.z))) < 0.6) { near = far; best = name }
    }
    return best && `, TOWARDS THE ${best.toUpperCase()}`
  }

  private away(): void { this.chase.leave(); this.end('away') }
  /** The order to stop him is there. */
  get free(): boolean { return this.chase.cleared }
  /** From the alert on no missile starts before the order: it would need the camera for ten seconds. */
  get waits(): boolean { return !this.free && this.state.phase !== 'stopped' && this.state.phase !== 'away' }

  private end(phase: 'stopped' | 'away'): void { this.chase.byHand = false; this.chase.cleared = false; delete this.state.mark; this.to(phase, LAST) }
  private to(phase: ChaseState['phase'], seconds: number): void { const s = this.state; s.phase = phase; s.left = s.of = seconds; s.near = false }

  /** Metres from the cross to a point, as the picture shows them. */
  private off(x: number, y: number, z: number): number {
    const { drone } = this.sim
    drone.project(x, y, z, this.at)
    return flat(this.at[0], this.at[1]) * drone.height
  }

  /** The frame round the door, then round the wanted man until he sits in his car, as shares of the picture. */
  show(width: number, height: number): ChaseState {
    const { state: s, chase: { man, stage, door }, sim: { drone } } = this, alert = s.phase === 'alert'
    delete s.mark
    if (!alert && (s.phase !== 'door' || stage === 'drives')) return s
    drone.project(alert ? door[0] : man.x, alert ? door[1] + 1.1 : man.y + 0.9, alert ? door[2] : man.z, this.at)
    const h = (alert ? 3 : 2.3) / drone.height, x = 0.5 + (this.at[0] * height) / width, y = 0.5 + this.at[1]
    if (x > 0 && x < 1 && y > 0 && y < 1) s.mark = { x, y, w: (h * height) / width, h }
    return s
  }
}
