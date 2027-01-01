import type { Vec3 } from '../contracts.ts'
import type { Person } from './crowd.ts'
import { AtDoor, beside, WITH_DOOR } from './door.ts'
import { clamp, flat, type Rng } from './math.ts'
import { Racer } from './racer.ts'
import type { Simulation } from './simulation.ts'
import type { Car } from './traffic.ts'

/** seconds from the hit to the second explosion, that of his tank: in the slow picture nearly half a second */
const BURST = 0.13
/** m/s: the first steps out of the house, and then */
const HURRY = 2, RUN = 3.6

/** How he flees: metres a second on a free street; 0: where one can see him, 1: under trees and behind high houses; how often he stops under trees, and how often he turns round in the street; whether a double leaves with him; how many others drive a car like his. */
export interface Ways { top: number; shy: number; naps?: number; backs?: number; double?: boolean; same?: number }
interface Start { x: number; z: number; heading: number; lane: number; s: number; kind: number }

/** A wanted man comes out of a house, runs to a car that waits for him with its engine on, and is gone. */
export class Chase {
  readonly man: Person
  readonly car: Car
  /** a second car like his that starts together with him */
  double: Car | null = null
  /** the door he comes out of */
  readonly door: Vec3
  stage: 'inside' | 'walks' | 'runs' | 'enters' | 'drives' | 'over' = 'inside'
  /** nothing can be locked while the player follows the car by hand; and the car only when the order is there */
  byHand = false; cleared = false
  /** the first one: no house slides in front of him while a missile flies */
  easy = false
  private sim: Simulation
  private racer: Racer
  /** the way round the car to its door */
  private way: [x: number, z: number][] = []
  private gate: AtDoor | null = null
  private age = 0
  /** seconds since the hit, until his tank blows up as well; -1: it has */
  private burns = 0

  private constructor(sim: Simulation, at: Start, ways: Ways) {
    this.sim = sim
    const { crowd, traffic, town: { world } } = sim
    const c = this.car = traffic.create(at.kind)
    c.armed = true; c.door = 0; traffic.start(c, at.lane, at.s); c.side = c.tail = c.sideTo = 0.35; c.halt = Infinity; c.heat = 1; traffic.hurdles.push(c)
    traffic.settle(c)
    this.racer = new Racer(traffic, c, ways.top, (s, out) => sim.drone.later(s, out), ways.shy)
    this.racer.naps = ways.naps ?? 0; this.racer.backs = ways.backs ?? 0
    if (ways.double) this.twin(at, c)
    if (ways.same) this.others(at, c, ways.same)
    // a man like any other, with nothing in his hands
    const p = this.man = crowd.add(at.x, at.z, true)
    p.visible = false; p.doing = 'inside'; p.heading = at.heading; p.prop = 0; p.face = NaN
    this.door = [at.x, world.ground.height(at.x, at.z), at.z]
    const ahead = (at.x - c.x) * Math.sin(c.heading) + (at.z - c.z) * Math.cos(c.heading) > 0 ? c.length / 2 + 0.9 : -c.length / 2 - 0.9
    this.way = [beside(c, -c.width / 2 - 0.5, ahead), beside(c, c.width / 2 + 0.6, ahead), beside(c, 1.5, -0.35 + Math.sign(ahead) * 0.5)]
  }

  /**
   * Looks for a house with a street in front of it, `least` to `most` metres from the cross: somebody who comes out there in `soon` seconds can be seen from
   * above all the way to his car. Nobody should see now that the car appears: not in the picture, or `near` not in its middle. Null when there is none.
   */
  static find(sim: Simulation, rng: Rng, least: number, most: number, soon: number, ways: Ways, near = 0.7): Chase | null {
    const { life, traffic, drone, armed, town: { world, lanes } } = sim, [cx, , cz] = drone.target, eye: Vec3 = [0, 0, 0], out: Vec3 = [0, 0, 0]
    drone.later(soon + 4, eye)
    const seen = (x: number, z: number, y = 1.2): boolean => !world.between(x, y, z, eye[0], eye[1], eye[2], true)
    const doors = life.doors.filter((d) => { const far = flat(d.x - cx, d.z - cz); return far > least && far < most }).map((d) => ({ d, turn: rng.next() })).sort((a, b) => a.turn - b.turn)
    for (const { d } of doors) {
      const at = lanes.nearest(d.x, d.z, 22, (w, s, side) => w.kind === 'lane' && w.stays && w.endless && w.length > 60 && side > 3 && s > 20 && s < w.length - 40)
      if (!at) continue
      for (const along of [7, -7, 10, -10, 3]) {
        const s = at.s + along, way = lanes.ways[at.lane]
        if (s < 12 || s > way.length - 30 || way.zebras.some((z) => Math.abs(z.s - s) < 9) || traffic.on[at.lane].some((o) => Math.abs(o.s - s) < 14)) continue
        lanes.at(at.lane, s)
        const { x, z, dx, dz } = lanes, rear = [x - dx * 3.3 - dz * 1.5, z - dz * 3.3 + dx * 1.5] as const
        if (armed.views(x, z, 1.2, 2) < 5 || !seen(x, z) || !seen(d.x + Math.sin(d.heading), d.z + Math.cos(d.heading)) || !seen((d.x + x) / 2, (d.z + z) / 2) || world.between(d.x + Math.sin(d.heading) * 0.6, 0.8, d.z + Math.cos(d.heading) * 0.6, rear[0], 0.8, rear[1], true)) continue
        // parked cars would be in his way
        let free = true
        for (let k = 0.15; k <= 1; k += 0.2) traffic.near(d.x + (rear[0] - d.x) * k, d.z + (rear[1] - d.z) * k, (o) => { if (flat(o.x - d.x - (rear[0] - d.x) * k, o.z - d.z - (rear[1] - d.z) * k) < o.length / 2 + 0.3) free = false })
        drone.project(x, 1, z, out)
        // a car that suddenly stands there is only a dot, or outside the picture
        if (!free || (Math.abs(out[0]) < near && Math.abs(out[1]) < near && (4.6 / drone.height) * sim.lines > 7)) continue
        return new Chase(sim, { x: d.x, z: d.z, heading: d.heading, lane: at.lane, s, kind: rng.pick(WITH_DOOR) }, ways)
      }
    }
    return null
  }

  /** A second car of the same kind and colour, a few metres behind, with its engine on. */
  private twin(at: Start, c: Car): void {
    const { traffic } = this.sim, d = traffic.create(c.kind), s = at.s - c.length - 3.5
    if (s < d.length / 2 + 1) { traffic.cars.pop(); return }
    d.colour = c.colour; d.armed = true; traffic.start(d, at.lane, s); d.side = d.tail = d.sideTo = 0.35; d.halt = Infinity; d.heat = 1; traffic.hurdles.push(d); traffic.settle(d)
    this.sim.driver(d); this.double = d
  }

  /** Cars of the same kind and colour in the streets nearby, where nobody looks now. */
  private others(at: Start, c: Car, many: number): void {
    const { traffic, town: { lanes }, drone } = this.sim, [x, , z] = drone.target
    for (let i = 0; i < many; i++) {
      const o = traffic.create(c.kind)
      o.colour = c.colour
      if (traffic.drop(o, (lane) => { lanes.at(lane, lanes.ways[lane].length / 2); return flat(lanes.x - at.x, lanes.z - at.z) < 260 && flat(lanes.x - x, lanes.z - z) > 120 })) this.sim.driver(o); else traffic.cars.pop()
    }
  }

  /** The time is over: he comes out. */
  go(): void {
    const p = this.man
    p.visible = true; p.doing = 'walk'; p.y = this.door[1]; this.stage = 'walks'; this.age = 0
  }

  /** Ten times a second: where he wants to go. */
  think(): void {
    const { man: p } = this
    if (this.stage !== 'walks' && this.stage !== 'runs') { p.want = 0; return }
    const [x, z] = this.way[0], last = this.way.length === 1
    if (flat(x - p.x, z - p.z) < (last ? 0.45 : 0.7)) { this.way.shift(); if (last) this.enters(); else this.think(); return }
    p.tx = x; p.tz = z; p.want = this.stage === 'walks' ? HURRY : last ? 2.4 : RUN
  }

  private enters(): void { this.stage = 'enters'; this.gate = new AtDoor(this.sim.crowd, this.man, this.car, 'in') }

  step(dt: number): void {
    const { man: p, car: c } = this
    this.age += dt
    if (c.mode === 'wreck' || !p.alive) {
      c.door = -1; p.held = false; this.stage = 'over'; c.racer = null; this.part()
      if (c.mode === 'wreck' && this.burns >= 0 && (this.burns += dt) > BURST) { this.burns = -1; this.sim.events.push({ type: 'impact', x: c.x, y: c.y + 0.8, z: c.z, nx: 0, ny: 1, nz: 0, surface: 'vehicle' }) }
      return
    }
    if (this.stage === 'walks' && this.age > 2.2) this.stage = 'runs'
    // whatever holds him up on twenty metres, he is not late for ever
    if (this.stage === 'runs' && this.age > 16) this.enters()
    if (this.stage === 'enters' && this.gate!.step(dt)) this.drive()
    else if (this.stage === 'drives') {
      // some seconds side by side, then they part at the next corner whose way is not chosen yet
      const r = this.double?.racer
      if (r && this.age > 3) r.apart = true
      if (this.age > 32) this.part()
    }
  }

  private drive(): void {
    const { man: p, car: c, sim: { crowd, traffic } } = this
    crowd.release(p)
    p.visible = false; p.doing = 'ride'; p.car = c.id; p.place = -1; c.people = [p.id]
    this.stage = 'drives'; this.age = 0
    traffic.hurdles.splice(traffic.hurdles.indexOf(c), 1)
    c.halt = 0; c.racer = this.racer
    const d = this.double
    if (d && d.mode !== 'wreck') {
      traffic.hurdles.splice(traffic.hurdles.indexOf(d), 1)
      const r = d.racer = new Racer(traffic, d, this.racer.top, (s, out) => this.sim.drone.later(s, out), 0.3)
      r.twin = this.racer; d.halt = 0; d.route = []; traffic.extend(d)
    }
  }

  /** The double becomes a car like any other. */
  private part(): void { const d = this.double; if (d?.racer) { d.racer = null; d.keen = 1.1 } }

  /** Nobody follows him any more: he drives on like everybody else. */
  leave(): void { if (this.stage === 'drives') { this.car.racer = null; this.car.keen = 1.1; this.stage = 'over'; this.part() } }

  /** From now on he takes only streets in which one sees him from above; and how long he would be out of sight in the next so many seconds. */
  show(): void { this.racer.open = true }
  hidden(seconds: number): number { return this.stage === 'drives' ? this.racer.hidden(seconds) : 0 }

  /** Where he will be so many metres further on his way. */
  ahead(metres: number): [x: number, z: number] {
    const { traffic } = this.sim, { car: c } = this
    if (this.stage !== 'drives') return [c.x, c.z]
    traffic.along(c, c.s + clamp(metres, 0, 90))
    return [traffic.x, traffic.z]
  }
}
