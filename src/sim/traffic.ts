import { VEHICLES, type VehicleKind } from '../contracts.ts'
import type { Crowd, Person } from './crowd.ts'
import type { Lanes } from './lanes.ts'
import { clamp, ease, flat, type Rng, turn } from './math.ts'
import type { Place, Sizes } from './sizes.ts'
import type { World } from './world.ts'
import type { Racer } from './racer.ts'

export const KIND = Object.fromEntries(VEHICLES.map((name, i) => [name, i])) as Record<VehicleKind, number>

export interface Car {
  id: number; kind: number; colour: number
  length: number; width: number; height: number
  /** axles, metres ahead of the middle */
  front: number; rear: number; radius: number
  x: number; y: number; z: number; heading: number
  speed: number; accel: number; steer: number; roll: number; heat: number; braking: boolean
  mode: 'drive' | 'move' | 'parked' | 'wreck'
  /** lane, metres along it of the car's middle, the lane before, and the lanes to come */
  lane: number; s: number; before: number; route: number[]
  /** metres right of the lane's middle: at the front axle, at the rear axle, and where to */
  side: number; tail: number; sideTo: number
  /** how fast this driver goes, as a share of what is allowed; whether he stops for people who wait */
  keen: number; polite: boolean
  people: number[]
  /** a car with armed men */
  armed: boolean
  /** how far the driver's door is open, 0 to 1; -1: its doors are never used */
  door: number
  /** who flees in it drives by his own rules */
  racer: Racer | null
  /** it belongs to the streets around the square; and it is so far from where the player looks that every fourth step is enough */
  outer: boolean; slow: boolean
  /** stands until this time */
  halt: number
  /** makes room until this time: somebody in a hurry comes; and how far to the right it can go */
  yields: number; aside: number
  /** seconds it has been standing although it wants to go on */
  still: number
  /** the crossing where it stops for people, since when, and the one where it has done so for long enough */
  letting: number; since: number; tired: number
  /** lanes of a junction this car alone may use now, and those it has been waiting for */
  booked: number[]; wants: number[]
  /** the bay it stands in or goes to, the bus stop it will serve */
  bay: number; stop: number; waits: boolean
  /** the bus stop at which this bus stops in any case, -1: none */
  due: number
  curve: Curve | null; u: number
  /** mark of the last count it was part of */
  counted: number
}

/** A manoeuvre in or out of a bay: points x, z, heading, and the way to each of them. */
interface Curve { p: Float64Array; s: Float64Array; length: number; into: boolean; endS: number }

const CELL = 10
/** what is further from the cross than this moves in every fourth step only, four times as far: nobody can see the difference */
export const FAR = 900
/** acceleration and braking that passengers like, m/s² */
const PULL = 1.9, BRAKE = 2.3
/** m/s²: how a wreck comes to a stand when nobody brakes any more but everything drags on the street */
const DRAGS = 11
/** how quickly the one who flees changes his side, in metres per metre */
export const SWERVE = 0.17
/** the share of each kind on the road, and among parked cars */
const DRIVEN: Record<VehicleKind, number> = { hatchback: 25, sedan: 25, suv: 21, van: 8, pickup: 4, taxi: 6, bus: 3, truck: 3, scooter: 5 }
const PARKED: Record<VehicleKind, number> = { hatchback: 34, sedan: 28, suv: 24, van: 6, pickup: 4, taxi: 1, bus: 0, truck: 0, scooter: 3 }
const COLOURS: [number, number[], string][] = [
  [45, [0xf2f2ee, 0xebebe6, 0xf6f5f0], 'WHITE'], [20, [0xb4b7ba, 0xa3a7ab, 0xc2c4c5], 'SILVER'], [14, [0x6a6e73, 0x555a5f, 0x7e8287], 'GREY'], [9, [0x16181b, 0x202327], 'BLACK'],
  [4, [0x8e1b1f, 0xa8272a], 'RED'], [4, [0x24406b, 0x2d5c8c, 0x16294a], 'BLUE'], [4, [0xb9a98a, 0xcdbf9f], 'BEIGE'],
]
/** what people on the radio call it */
const NAMES: Partial<Record<VehicleKind, string>> = { hatchback: 'SMALL CAR', sedan: 'CAR', suv: 'BIG CAR' }

/** A car in words: "WHITE VAN". The colour only when one can see it. */
export function paint(c: Car, colour: boolean): string {
  const paint = colour ? `${COLOURS.find(([, shades]) => shades.includes(c.colour))?.[2] ?? 'WHITE'} ` : '', kind = VEHICLES[c.kind]
  return `${paint}${NAMES[kind] ?? kind.toUpperCase()}`
}
/** "NORTH" */
export const point = (heading: number): string => ['SOUTH', 'EAST', 'NORTH', 'WEST'][Math.round(heading / (Math.PI / 2)) & 3]
/** and where it goes: "GOING NORTH" */
export const course = (c: Car): string => (c.speed < 1 ? 'STANDING' : `GOING ${point(c.heading)}`)

/** All vehicles: they follow lanes, each other and the rules, stop for people, and now and then one of them parks or leaves. */
export class Traffic {
  readonly cars: Car[] = []
  readonly lanes: Lanes
  /** cars per lane, in driving order */
  readonly on: Car[][]
  /** things on the road that others drive round: wrecks, and cars that stand in the lane for long */
  readonly hurdles: Car[] = []
  /** cars that have waited long at a junction: nobody may take the way from them any more */
  private queue: Car[] = []
  /** how many times a car had to push through a junction to end a jam */
  forced = 0
  time = 0
  /** how many should be driving */
  wanted = 0
  /** where armed men stay with their car, most of the time: x, z, radius */
  readonly zone: [x: number, z: number, r: number] = [0, 0, 1e9]
  /** the part of the city the player looks at: x, z, radius */
  readonly watched: [x: number, z: number, r: number] = [0, 0, 0]
  /** cars that have just been parked: their people get out */
  readonly arrived: Car[] = []

  readonly world: World
  private crowd: Crowd
  private rng: Rng
  private sizes: Sizes
  private taken: Car[][]
  private count = 0
  /** lanes on which a car can appear: in the square, and around it */
  private inside: number[]; private outside: number[]
  private crossings = new Map<number, { lane: number; s: number }[]>()
  private gaps = new Map<number, { at: number; gap: number }>()
  private half: number; private cols: number; private head: Int32Array; private link = new Int32Array(0)
  // the point of `along`
  x = 0; z = 0; dx = 0; dz = 1
  /** the lowest acceleration any reason asks for */
  private limit = 0

  constructor(world: World, lanes: Lanes, crowd: Crowd, sizes: Sizes, rng: Rng) {
    this.world = world; this.lanes = lanes; this.crowd = crowd; this.sizes = sizes; this.rng = rng
    this.on = lanes.ways.map(() => [])
    this.taken = lanes.ways.map(() => [])
    for (const w of lanes.ways) for (const z of w.zebras) { let c = this.crossings.get(z.edge); if (!c) this.crossings.set(z.edge, (c = [])); c.push({ lane: w.id, s: z.s }) }
    const long = lanes.ways.filter((w) => w.kind === 'lane' && w.length >= 14 && w.endless)
    this.inside = long.filter((w) => w.inner).map((w) => w.id); this.outside = long.filter((w) => !w.inner).map((w) => w.id)
    this.half = world.reach + 60
    this.cols = Math.ceil((this.half * 2) / CELL)
    this.head = new Int32Array(this.cols * this.cols)
  }

  // ------------------------------------------------------------------------------------------ making cars

  private colour(kind: number): number {
    if (kind === KIND.taxi || kind === KIND.bus) return 0xf4f4f1
    const [, shades] = COLOURS[this.rng.weighted(COLOURS.map((c) => c[0]))]
    return this.rng.pick(shades)
  }

  create(kind: number): Car {
    const { rng } = this, size = this.sizes.vehicles[kind]
    const c: Car = {
      id: this.cars.length, kind, colour: this.colour(kind), length: size.length, width: size.width, height: size.height, front: size.front, rear: size.rear, radius: size.radius,
      x: 0, y: 0, z: 0, heading: 0, speed: 0, accel: 0, steer: 0, roll: rng.range(0, 6), heat: 0, braking: false, mode: 'parked',
      lane: -1, s: 0, before: -1, route: [], side: 0, tail: 0, sideTo: 0, yields: 0, aside: 0, keen: clamp(1 + (rng.next() + rng.next() - 1) * 0.16, 0.86, 1.14), polite: rng.chance(0.78),
      people: [], armed: false, door: -1, racer: null, outer: false, slow: false, halt: 0, still: 0, letting: -1, since: 0, tired: -1, booked: [], wants: [], bay: -1, stop: -1, waits: false, due: -1, curve: null, u: 0, counted: 0,
    }
    this.cars.push(c)
    return c
  }

  /** Fills the streets: `driving` cars on the lanes, `parked` in the bays; in the square or around it. */
  fill(driving: number, parked: number, outer = false): void {
    const { rng, lanes } = this, kinds = VEHICLES.map((k) => DRIVEN[k]), still = VEHICLES.map((k) => PARKED[k])
    if (!outer) this.wanted = driving
    for (let i = 0; i < driving; i++) {
      const c = this.create(rng.weighted(kinds))
      c.outer = outer
      if (!this.drop(c)) this.cars.pop()
    }
    // the map names the bays by importance: the car parks where one looks are full, those far away are empty. A little chance makes every game another one
    const here = lanes.bays.map((b, i) => ({ b, i, turn: i + rng.range(0, 120) })).filter(({ b }) => Math.max(Math.abs(b.x), Math.abs(b.z)) > this.world.half + 40 === outer), free = here.filter(({ b }) => !b.bus).sort((a, b) => a.turn - b.turn)
    for (const { i: b } of free.slice(0, parked)) this.stand(this.create(rng.weighted(still)), b, rng.chance(0.08) ? rng.range(0.2, 0.9) : 0)
    for (const { b, i } of here) if (b.bus) this.stand(this.create(KIND.bus), i, 0)
  }

  /** Puts a car into a bay, a little crooked as in life. */
  stand(c: Car, bay: number, heat: number): void {
    const b = this.lanes.bays[bay], { rng } = this
    c.mode = 'parked'; c.bay = bay; b.car = c.id; c.heat = heat; c.speed = 0
    const wide = rng.range(-0.12, 0.12), long = rng.range(-0.3, 0.3), s = Math.sin(b.heading), k = Math.cos(b.heading)
    c.x = b.x - k * wide + s * long; c.z = b.z + s * wide + k * long; c.heading = b.heading + rng.range(-0.035, 0.035)
    c.y = this.world.ground.height(c.x, c.z)
  }

  /** Puts a car on a free piece of a lane, already driving. */
  drop(c: Car, ok?: (lane: number) => boolean): boolean {
    const { rng } = this, { ways } = this.lanes
    const big = c.kind === KIND.bus || c.kind === KIND.truck, roads = c.outer ? this.outside : this.inside
    for (let tries = 0; tries < 60 && roads.length; tries++) {
      const w = ways[rng.pick(roads)]
      if (rng.next() > (w.length * w.speed) / 1400 || (big && w.speed < 9) || (c.armed && !w.stays) || (ok && !ok(w.id))) continue
      const s = rng.range(c.length / 2 + 1, w.length - c.length / 2 - 1)
      if (this.on[w.id].some((o) => Math.abs(o.s - s) < (o.length + c.length) / 2 + 7) || w.zebras.some((z) => Math.abs(z.s - s) < c.length / 2 + 3)) continue
      this.lanes.at(w.id, s)
      if (Math.max(Math.abs(this.lanes.x), Math.abs(this.lanes.z)) > (c.outer ? this.world.reach : this.world.half)) continue
      this.start(c, w.id, s)
      c.speed = this.lanes.limit(w.id, s) * 0.8; c.heat = 1
      return true
    }
    return false
  }

  start(c: Car, lane: number, s: number): void {
    c.mode = 'drive'; c.lane = lane; c.s = s; c.route = []; c.booked = []; c.before = this.lanes.ways[lane].prev[0] ?? -1; c.bay = -1; c.curve = null
    this.insert(c)
    this.extend(c)
    this.pose(c, 0)
  }

  /** The pose that belongs to a new place across the street. */
  settle(c: Car): void { this.pose(c, 0) }

  /** Turns round in the middle of the street and goes back on the other side: whether it can be done here, or `now`. */
  swing(c: Car, now: boolean): boolean {
    const { lanes } = this, s = Math.sin(c.heading), k = Math.cos(c.heading)
    if (lanes.ways[c.lane].kind !== 'lane') return false
    const at = lanes.nearest(c.x + k * 3.3 + s * 2, c.z - s * 3.3 + k * 2, 2.5, (w, q) => w.kind === 'lane' && w.stays && w.endless && q > 14 && q < w.length - 30 && lanes.dx * s + lanes.dz * k < -0.95)
    if (!at || this.cars.some((o) => o !== c && o.mode !== 'parked' && flat(o.x - c.x, o.z - c.z) < 20) || this.crowd.onRoad.some((p) => flat(p.x - c.x, p.z - c.z) < 14)) return false
    if (!now) return true
    lanes.at(at.lane, at.s)
    const { x, z, dx, dz } = lanes
    this.remove(c)
    c.curve = this.curve(c.x, c.z, c.heading, x, z, Math.atan2(dx, dz), false, 6, false, at.s)
    c.mode = 'move'; c.u = 0; c.lane = at.lane; c.s = at.s; c.route = []; c.before = lanes.ways[at.lane].prev[0] ?? -1; c.side = c.tail = c.sideTo = 0
    this.release(c)
    this.insert(c)
    this.extend(c)
    return true
  }

  /** A bus comes to the stop at x, z: it is so many metres away now; false when there is no room for it. */
  sendBus(x: number, z: number, metres: number): boolean {
    const { ways, stops } = this.lanes, at = stops.findIndex((s) => flat(s.x - x, s.z - z) < 3)
    if (at < 0) return false
    const route: number[] = []
    let { lane, s } = stops[at]
    for (s -= metres; s < 10;) { const p = ways[lane].prev.find((q) => ways[q].inner && !route.includes(q)); if (p === undefined) { s = 10; break } route.unshift(lane); lane = p; s += ways[p].length }
    if (s > ways[lane].length - 7 || this.on[lane].some((o) => Math.abs(o.s - s) < 16)) return false
    const c = this.create(KIND.bus)
    this.start(c, lane, s); c.route = route.length ? route : c.route; this.extend(c); c.speed = 6; c.heat = 1
    if (route.length) c.due = at; else c.stop = at
    return true
  }

  private insert(c: Car): void {
    const list = this.on[c.lane]
    let i = list.length
    while (i > 0 && list[i - 1].s > c.s) i--
    list.splice(i, 0, c)
  }

  private remove(c: Car): void {
    const list = this.on[c.lane], i = list.indexOf(c)
    if (i >= 0) list.splice(i, 1)
  }

  placesOf(c: Car): Place[] { return this.sizes.vehicles[c.kind].places }

  // ------------------------------------------------------------------------------------------ questions of others

  sort(): void {
    if (this.link.length < this.cars.length) this.link = new Int32Array(this.cars.length + 16)
    this.head.fill(-1)
    const [x, z] = this.watched
    for (const c of this.cars) {
      const i = this.cell(c.x, c.z)
      c.slow = !c.armed && Math.abs(c.x - x) + Math.abs(c.z - z) > FAR
      this.link[c.id] = this.head[i]; this.head[i] = c.id
    }
  }

  private cell(x: number, z: number): number {
    return clamp(Math.floor((z + this.half) / CELL), 0, this.cols - 1) * this.cols + clamp(Math.floor((x + this.half) / CELL), 0, this.cols - 1)
  }

  /** Calls `see` for every vehicle that may touch the ten metres around a point. */
  near(x: number, z: number, see: (car: Car) => void): void {
    const c = clamp(Math.floor((x + this.half) / CELL), 0, this.cols - 1), r = clamp(Math.floor((z + this.half) / CELL), 0, this.cols - 1)
    for (let i = Math.max(0, r - 1); i <= Math.min(this.cols - 1, r + 1); i++) for (let k = Math.max(0, c - 1); k <= Math.min(this.cols - 1, c + 1); k++) {
      for (let n = this.head[i * this.cols + k]; n >= 0; n = this.link[n]) see(this.cars[n])
    }
  }

  /** Seconds until a car that is not going to stop reaches this crossing. */
  gap(edge: number): number {
    const old = this.gaps.get(edge)
    if (old && this.time - old.at < 0.15) return old.gap
    let gap = Infinity
    for (const { lane, s } of this.crossings.get(edge) ?? []) gap = Math.min(gap, this.arrival(lane, s, edge, 0))
    this.gaps.set(edge, { at: this.time, gap })
    return gap
  }

  private arrival(lane: number, s: number, edge: number, depth: number): number {
    let gap = Infinity
    const list = this.on[lane]
    for (let i = 0; i < list.length; i++) {
      const c = list[i], nose = s - 1.6 - (c.s + c.length / 2), back = c.s - c.length / 2 - s - 1.2
      if (back > 0) continue
      if (nose <= 0) { if (c.speed > 0.2 || c.still < 4) return 0; continue } // it is on the crossing
      if ((c.letting === edge || c.halt > this.time) && c.speed < 1.2) continue // it stops for us
      gap = Math.min(gap, nose / Math.max(c.speed, c.still > 2 ? 1.5 : 3))
    }
    if (s < 60 && depth < 3) for (const p of this.lanes.ways[lane].prev) gap = Math.min(gap, this.arrivalFrom(p, lane, s, edge, depth))
    return gap
  }

  private arrivalFrom(p: number, lane: number, s: number, edge: number, depth: number): number {
    // of the cars on the lane before only those that come this way
    const w = this.lanes.ways[p]
    let gap = Infinity
    for (const c of this.on[p]) {
      if (c.route[0] !== lane) continue
      const nose = w.length - c.s - c.length / 2 + s - 1.6
      if (nose <= 0) return 0
      if ((c.letting === edge || c.halt > this.time) && c.speed < 1.2) continue
      gap = Math.min(gap, nose / Math.max(c.speed, c.still > 2 ? 1.5 : 3))
    }
    if (s + w.length < 60 && depth < 3) for (const q of w.prev) gap = Math.min(gap, this.arrivalFrom(q, p, s + w.length, edge, depth + 1))
    return gap
  }

  // ------------------------------------------------------------------------------------------ driving

  /** Lanes for the next hundred metres or more, so that a driver knows where he is going. */
  extend(c: Car, far = 100): void {
    let ahead = 0
    for (const r of c.route) ahead += this.lanes.ways[r].length
    while (ahead < far || c.route.length < 3) {
      if (!this.further(c)) return
      ahead += this.lanes.ways[c.route[c.route.length - 1]].length
    }
  }

  /** Chooses one more lane at the end of the route; false when the road ends there. */
  private further(c: Car): boolean {
    const { ways } = this.lanes, last = ways[c.route.length ? c.route[c.route.length - 1] : c.lane], big = c.kind === KIND.bus || c.kind === KIND.truck
    let best = -1, sum = 0, round = 0
    if (last.kind === 'roundabout') {
      // how much of the circle lies behind: most leave at the first, second or third exit, and nobody goes round twice
      let length = 0
      for (const id of last.ring) length += ways[id].length
      for (let i = c.route.length - 1; i >= 0 && ways[c.route[i]].kind === 'roundabout'; i--) round += ways[c.route[i]].length / length
    }
    for (const n of last.next) {
      const w = ways[n]
      if ((!w.endless && last.endless) || (c.armed && !w.stays && last.stays)) continue
      if (round > 0.8 && w.kind === 'roundabout' && last.next.length > 1) continue
      let after = w
      for (let i = 0; i < 6 && (after.kind !== 'lane' || after.length < 12) && after.next.length; i++) after = ways[after.next[0]]
      // straight on is the most usual, turning round the rarest; big streets draw more cars than small ones, and nobody likes a queue
      let queue = 0
      for (const o of this.on[after.id]) queue += o.speed < 2 ? 3 : 1
      const turns = last.kind === 'roundabout' ? (w.kind === 'roundabout' ? 1 : 0.5 + round * 3) : w.bend < 0.5 ? 2.4 : w.bend < 2.2 ? 1.1 : 0.04
      // everybody keeps to his part of the city, so neither of them empties
      let home = after.inner === c.outer ? 0.06 : 1
      if (c.armed) { const [x, z, r] = this.zone; this.lanes.at(after.id, after.length / 2); home = flat(this.lanes.x - x, this.lanes.z - z) < r ? 1 : 0.08 }
      const weight = ((c.racer ? c.racer.likes(w, after, turns) : home * turns * after.speed ** (big ? 4 : 0.9))) / (1 + (queue * 60) / Math.max(after.length, 20)) ** 1.5
      sum += weight
      if (this.rng.next() * sum < weight) best = n
    }
    if (best < 0) return false
    c.route.push(best)
    return true
  }

  /** The intelligent driver model: how hard to brake behind something `gap` metres ahead that moves with `speed`. */
  private follow(c: Car, gap: number, speed: number, space = 1.9): void {
    const v = c.speed, want = space + Math.max(0, v * 1.15 + (v * (v - speed)) / (2 * Math.sqrt(PULL * BRAKE)))
    this.limit = Math.min(this.limit, Math.max(-9, PULL * (1 - (want / Math.max(gap, 0.15)) ** 2)))
  }

  /** Stop with the front at `gap` metres from here. */
  private halt(c: Car, gap: number): void {
    const v = c.speed
    if (gap < 0.25) { this.limit = Math.min(this.limit, v > 0.3 ? -5 : -1); return }
    // brake evenly to the line, and only when it is time to
    const need = (v * v) / (2 * gap)
    if (need > 1.5 || gap < 3) this.limit = Math.min(this.limit, -need * (need > 1.5 ? 1.05 : 1) + (v < 1.2 && gap > 0.6 ? 0.8 : 0))
    else if (need > 1.1) this.limit = Math.min(this.limit, 0)
  }

  private backOf(o: Car): number {
    const back = o.s - o.length / 2
    // who parks backwards needs the room behind him
    return o.bay >= 0 && this.lanes.bays[o.bay].along ? Math.min(back, this.lanes.bays[o.bay].s - 4.6) : back
  }

  /** Decides the acceleration, about twenty times a second. */
  private decide(c: Car): void {
    const { ways } = this.lanes, v = c.speed, nose = c.s + c.length / 2
    const braking = (v * v) / (2 * 1.8) + 3, look = braking + 16
    this.limit = Infinity
    let letting = -1, top = Infinity, base = -nose
    for (let i = 0; i <= c.route.length; i++) {
      const id = i === 0 ? c.lane : c.route[i - 1], w = ways[id]
      // junction ahead: go in only when no one else is in the way
      if (i > 0 && w.meets.length && !c.booked.includes(id)) {
        if (base > (v * v) / 5 + 5) break
        if (!this.book(c, i - 1, base)) { this.halt(c, base - 0.5); break }
      }
      // speed: what is allowed here and comfortable soon
      for (let s = i === 0 ? Math.max(0, c.s + c.rear) : 0; s <= w.length; s += 4) {
        const d = base + s
        if (d > look) break
        const l = this.lanes.limit(id, s) * c.keen
        top = Math.min(top, d <= 0 ? l : Math.sqrt(l * l + 2 * 1.5 * d))
      }
      // the car ahead
      const list = this.on[id]
      let ahead: Car | undefined
      if (i === 0) ahead = list[list.indexOf(c) + 1]
      else ahead = list[0]
      if (ahead && !this.hurdles.includes(ahead)) this.follow(c, base + this.backOf(ahead), ahead.speed)
      // who leaves a roundabout squeezes past the tail of the one who goes on
      if (c.still < 7) for (let k = 0; k < w.forks.length; k++) {
        const f = w.forks[k], beside = this.on[f.lane]
        for (let j = 0; j < beside.length; j++) {
          const o = beside[j], back = o.s - o.length / 2
          if (back < f.until && (i > 0 || o.s > c.s)) this.follow(c, base + back, o.speed)
        }
      }
      // people on crossings
      for (let k = 0; k < w.zebras.length; k++) {
        const z = w.zebras[k], d = base + z.s - 2.4
        if (d < -1.2 || d > braking + 6) continue
        const busy = this.busy(z.edge, id, z.s)
        const kind = c.polite && !c.booked.length && c.tired !== z.edge && (this.crowd.waiting.get(z.edge) ?? 0) > 0 && (v * v) / (2 * Math.max(d, 0.1)) < 2.4
        if (busy || kind) { this.halt(c, d); if (letting < 0) letting = z.edge }
      }
      if (c.stop >= 0 && i === 0 && this.lanes.stops[c.stop].lane === id) this.halt(c, base + this.lanes.stops[c.stop].s + 3)
      if (c.bay >= 0 && i === 0) this.halt(c, base + this.before(c.bay) + c.length / 2)
      base += w.length
      if (base > look || (ahead && ahead.speed < 0.1 && !this.hurdles.includes(ahead))) break
    }
    if (letting !== c.letting) { c.letting = letting; c.since = this.time } else if (letting >= 0 && this.time - c.since > 14) c.tired = letting
    this.limit = Math.min(this.limit, v <= top ? PULL * (1 - (v / Math.max(top, 0.5)) ** 4) : -Math.min(3.2, (v - top) * 1.6))
    this.lookForPeople(c)
    this.goRound(c)
    if (c.halt > this.time) this.limit = Math.min(this.limit, v > 0.2 ? -3.4 : -1)
    if (c.yields > this.time && ways[c.lane].kind === 'lane') this.limit = Math.min(this.limit, v > 4 ? -2.4 : 0.3)
  }

  /** Somebody walks where this lane crosses, or is about to. */
  private busy(edge: number, lane: number, s: number): boolean {
    const walkers = this.crowd.walkers.get(edge)
    if (!walkers || !walkers.length) return false
    this.lanes.at(lane, s)
    const { x, z } = this.lanes
    for (const p of walkers) {
      const ex = p.bx - p.ax, ez = p.bz - p.az, len = flat(ex, ez) || 1
      const ahead = ((x - p.x) * ex + (z - p.z) * ez) / len
      if (ahead > -2 && ahead < 9) return true
    }
    return false
  }

  /** People who run over the road anywhere: everybody brakes for them. */
  private lookForPeople(c: Car): void {
    const s = Math.sin(c.heading), k = Math.cos(c.heading), reach = (c.speed * c.speed) / 8 + 5
    const { onRoad } = this.crowd
    for (let i = 0; i < onRoad.length; i++) {
      const p = onRoad[i], dx = p.x - c.x, dz = p.z - c.z
      if (Math.abs(dx) > 30 || Math.abs(dz) > 30) continue
      const ahead = dx * s + dz * k - c.length / 2, right = Math.abs(-dx * k + dz * s) - c.width / 2
      if (ahead > -0.5 && ahead < reach && right < 0.7) this.halt(c, ahead - 1)
      // he does not see the car: the driver uses the horn
      if (c.still > 2 && ahead < 6 && right < 0.7 && p.speed < 0.3) p.stuck = Math.max(p.stuck, 20)
    }
  }

  /** Passes wrecks and cars that stand in the lane, on the side where there is room. */
  private goRound(c: Car): void {
    let shift = 0, near = Infinity
    for (const h of this.hurdles) {
      if (h === c) continue
      const far = flat(h.x - c.x, h.z - c.z)
      if (far > 34) continue
      // where the way comes closest to it
      let best = Infinity, at = 0, side = 0
      for (let d = -c.length; d < 28; d += 1.5) {
        this.along(c, c.s + d)
        const ox = h.x - this.x, oz = h.z - this.z, q = flat(ox, oz)
        if (q < best) { best = q; at = d; side = -ox * this.dz + oz * this.dx }
      }
      this.along(c, c.s + at)
      const across = Math.abs(Math.sin(turn(h.heading, Math.atan2(this.dx, this.dz))))
      const room = c.width / 2 + (h.width / 2) * (1 - across) + (h.length / 2) * across + 0.45
      if (Math.abs(side) >= room || at > 27) continue
      const left = side - room, right = side + room
      const s = right < 1.3 ? right : left
      if (at < near) { near = at; shift = s }
    }
    if (near === Infinity) { c.sideTo = c.kind === KIND.bus && c.stop >= 0 ? 0.5 : c.yields > this.time && this.lanes.ways[c.lane].kind === 'lane' ? c.aside : 0; return }
    const gap = near - c.length / 2 - 4.5
    this.limit = Math.min(this.limit, c.speed > 4.5 ? -2 : PULL)
    const clear = Math.abs(c.side - shift) < 0.5 // the back follows the front
    if (shift < -0.9 && gap > -2 && !clear && c.still < 16 && this.oncoming(c, near + 8)) { this.halt(c, gap - 2); return }
    if (gap < 9) c.sideTo = shift
    // close behind it: at a walking pace, so that it can still steer out
    if (!clear && gap < 1.5 && c.speed > 0.9) this.follow(c, Math.max(gap + 3, 0.6), 0, 1.2)
  }

  private oncoming(c: Car, reach: number): boolean {
    const s = Math.sin(c.heading), k = Math.cos(c.heading)
    for (const o of this.cars) {
      if (o === c || o.mode !== 'drive') continue
      const dx = o.x - c.x, dz = o.z - c.z
      if (Math.abs(dx) > 45 || Math.abs(dz) > 45) continue
      const ahead = dx * s + dz * k, right = -dx * k + dz * s
      if (ahead > 0 && ahead < reach + o.speed * 3 && right < -0.8 && right > -5 && Math.cos(o.heading - c.heading) < 0) return true
    }
    return false
  }

  // ------------------------------------------------------------------------------------------ junctions

  /**
   * Takes the whole way through the junction for this car alone, up to the next street where it can wait without being in
   * the way, if nobody crosses it and nobody with the right of way is close.
   */
  private book(c: Car, k: number, distance: number): boolean {
    const { ways } = this.lanes, want: number[] = []
    let exit = -1, round = 0
    for (let j = k; j < c.route.length; j++) {
      const w = ways[c.route[j]]
      if (w.kind === 'lane' && w.length > c.length + 1.3) { exit = j; break }
      if (!c.booked.includes(w.id)) want.push(w.id)
      if (w.kind === 'roundabout') {
        // in a ring only the next piece is needed, as long as the ring is never full
        if (round === 0 && ways[c.lane].kind !== 'roundabout' && this.crowded(w.ring, c)) return false
        round += w.length
        if (round > c.length + 5) break
      }
      if (j === c.route.length - 1 && !this.further(c)) break
    }
    // into a roundabout only when there is room behind the point where the ways join: who stands there blocks the ring
    if (round && ways[c.lane].kind !== 'roundabout' && !this.roomInRing(want, c)) return false
    if (c.still < 70) {
      const last = exit >= 0 && c.still < 35 ? this.on[c.route[exit]][0] : undefined
      // do not stop in the middle of the junction because it is full behind it
      if (last && last.speed < 1.5 && last.s - last.length / 2 < c.length + 2.5) { this.unqueue(c); return false }
      let to = distance
      for (const id of want) {
        if (!this.free(c, id, to)) {
          if (c.still > 8 && !c.wants.length) { c.wants = want; this.queue.push(c) }
          return false
        }
        to += ways[id].length
      }
    } else this.forced++
    this.unqueue(c)
    for (const id of want) { this.taken[id].push(c); c.booked.push(id) }
    return true
  }

  private roomInRing(want: number[], c: Car): boolean {
    let along = 0
    for (const id of want) {
      const w = this.lanes.ways[id]
      if (w.kind !== 'roundabout') continue
      const o = this.on[id][0]
      if (o) return o.speed > 3 || along + o.s - o.length / 2 > c.length + 2
      along += w.length
    }
    return true
  }

  /** Would one more car be too much for this roundabout? Counted are those in it and those on their way in. */
  private crowded(ring: number[], c: Car): boolean {
    let length = 0, cars = c.length + 3
    this.count++
    for (const id of ring) {
      length += this.lanes.ways[id].length
      for (const list of [this.on[id], this.taken[id]]) for (const o of list) if (o.counted !== this.count) { o.counted = this.count; cars += o.length + 3 }
    }
    return cars > length * 0.6 && cars > c.length + 3
  }

  private unqueue(c: Car): void { if (c.wants.length) { this.queue.splice(this.queue.indexOf(c), 1); c.wants = [] } }

  private free(c: Car, lane: number, distance: number): boolean {
    const { ways } = this.lanes, v = c.speed, inner = ways[c.lane].kind !== 'lane' || ways[c.lane].length < 22
    for (const m of ways[lane].meets) {
      // who has waited longest is next, except that a car inside the junction must get out first
      if (!inner) for (const q of this.queue) if (q !== c && q.still > c.still && q.wants.includes(m.lane)) return false
      for (const o of this.taken[m.lane]) {
        if (o === c || this.gone(o, m.lane, m.theirTo)) continue
        // it has taken the way but still stands outside, waiting for the one inside
        if (inner && o.speed < 0.5 && ways[o.lane].kind === 'lane') continue
        return false
      }
      if (!m.first || c.still > (inner ? 6 : 28)) continue
      const way = distance + m.to + c.length, time = Math.max(way / 7, (-v + Math.sqrt(v * v + 3.6 * way)) / 1.8) + (c.still > 9 ? -0.6 : 0.7)
      for (const p of ways[m.lane].prev) if (this.comes(p, m.lane, ways[p].length, time, c, 0)) return false
    }
    return true
  }

  /** Does a car with the right of way reach the start of `lane` within `time` seconds? */
  private comes(from: number, lane: number, length: number, time: number, me: Car, depth: number): boolean {
    for (const o of this.on[from]) {
      if (o === me || o.route[0] !== lane || o.halt > this.time || (o.speed < 0.4 && me.still > 4)) continue
      if ((length - o.s - o.length / 2) / Math.max(o.speed, 3) < time) return true
    }
    if (length < 50 && depth < 2) {
      for (const q of this.lanes.ways[from].prev) {
        for (const o of this.on[q]) {
          if (o === me || o.route[0] !== from || o.route[1] !== lane || o.speed < 0.4) continue
          if ((this.lanes.ways[q].length - o.s - o.length / 2 + length) / Math.max(o.speed, 3) < time) return true
        }
      }
    }
    return false
  }

  /** Has the car's end passed this point of the lane? */
  private gone(o: Car, lane: number, to: number): boolean {
    const back = o.s - o.length / 2
    if (o.lane === lane) return back > to
    if (o.route.includes(lane)) return false
    return o.before === lane ? this.lanes.ways[lane].length + back > Math.min(to, this.lanes.ways[lane].length - 0.5) : true
  }

  /** Somebody in a hurry comes: this car pulls over to the kerb for a moment, or to the left when he comes past in the lane on its right. */
  makeRoom(c: Car, who: Car): void {
    c.yields = this.time + 1.2
    const s = Math.sin(c.heading), k = Math.cos(c.heading), edge = c.width / 2 + 0.2, right = -(who.x - c.x) * k + (who.z - c.z) * s + c.side
    if (right > 2 && Math.cos(who.heading - c.heading) > 0) { c.aside = -0.6; return }
    let free = -c.side
    while (free < 3 && this.world.ground.layer(c.x - k * (free + edge), c.z + s * (free + edge)) === 'asphalt') free += 0.4
    c.aside = clamp(c.side + free - 0.4, 0, 3)
  }

  /** Everybody who is on the street within so many metres. */
  walkers(x: number, z: number, reach: number): Person[] {
    return this.crowd.list.filter((p) => p.alive && p.visible && p.car < 0 && (p.crossing || p.road) && Math.abs(p.x - x) < reach && Math.abs(p.z - z) < reach)
  }

  /** The one who flees takes the way through every junction ahead of him: nobody drives into it any more. */
  claim(c: Car, reach: number): void {
    let base = this.lanes.ways[c.lane].length - c.s
    for (const id of c.route) {
      if (base > reach) break
      const w = this.lanes.ways[id]
      if (w.kind !== 'lane' && !c.booked.includes(id)) { this.taken[id].push(c); c.booked.push(id) }
      base += w.length
    }
  }

  private release(c: Car): void {
    for (let i = c.booked.length - 1; i >= 0; i--) {
      const id = c.booked[i]
      if (c.mode !== 'wreck' && (c.lane === id || c.route.includes(id) || (c.before === id && c.s - c.length / 2 < 0))) continue
      const t = this.taken[id]
      t.splice(t.indexOf(c), 1)
      c.booked.splice(i, 1)
    }
  }

  // ------------------------------------------------------------------------------------------ moving

  /** The point `s` metres from the start of the car's present lane, also when that lies on the lane before or after. */
  along(c: Car, s: number): void {
    const { lanes } = this, w = lanes.ways[c.lane]
    if (s < 0 && c.before >= 0) lanes.at(c.before, lanes.ways[c.before].length + s)
    else if (s <= w.length || !c.route.length) lanes.at(c.lane, s)
    else {
      let left = s - w.length, i = 0
      while (i + 1 < c.route.length && left > lanes.ways[c.route[i]].length) { left -= lanes.ways[c.route[i]].length; i++ }
      lanes.at(c.route[i], left)
    }
    this.x = lanes.x; this.z = lanes.z; this.dx = lanes.dx; this.dz = lanes.dz
  }

  /** Both axles on the lane, the body between them: the back cuts the corner as it does in life. */
  private pose(c: Car, moved: number): void {
    const swerve = c.racer ? SWERVE : 0.32
    c.side += clamp(c.sideTo - c.side, -swerve * moved, swerve * moved)
    c.tail += (c.side - c.tail) * Math.min(1, moved / (c.front - c.rear))
    this.along(c, c.s + c.front)
    const fx = this.x - this.dz * c.side, fz = this.z + this.dx * c.side, ahead = Math.atan2(this.dx, this.dz)
    this.along(c, c.s + c.rear)
    const rx = this.x - this.dz * c.tail, rz = this.z + this.dx * c.tail
    const heading = Math.atan2(fx - rx, fz - rz), l = flat(fx - rx, fz - rz) || 1
    c.x = rx - ((fx - rx) / l) * c.rear; c.z = rz - ((fz - rz) / l) * c.rear
    c.steer += (clamp(turn(heading, ahead) + (c.sideTo - c.side) * -0.12, -0.6, 0.6) - c.steer) * Math.min(1, moved * 0.8)
    c.heading = heading
  }

  private drive(c: Car, dt: number): void {
    const { ways } = this.lanes
    const before = c.speed
    c.speed = Math.max(0, c.speed + c.accel * dt)
    if (c.speed < 0.06 && c.accel <= 0) c.speed = 0
    const moved = ((before + c.speed) / 2) * dt
    c.s += moved
    c.roll += moved / c.radius
    while (c.s > ways[c.lane].length && c.route.length) {
      this.remove(c)
      c.s -= ways[c.lane].length; c.before = c.lane; c.lane = c.route.shift()!
      this.insert(c)
      this.extend(c)
      this.arrive(c)
    }
    if (c.booked.length) this.release(c)
    // in a queue nobody can drive aside: then he works his way over on the spot
    const aside = c.yields > this.time && moved < 0.02 && Math.abs(c.sideTo - c.side) > 0.1
    if (moved > 0 || aside) this.pose(c, aside ? 0.03 : moved)
    c.heat = Math.min(1, c.heat + dt / 80)
    c.braking = c.accel < -0.7 || c.speed < 0.1
    c.still = c.speed < 0.15 && c.halt < this.time ? c.still + dt : 0
  }

  /** A new lane begins: is there a bus stop on it? */
  private arrive(c: Car): void {
    if (c.kind !== KIND.bus) return
    const s = this.lanes.ways[c.lane].stops[0]
    c.stop = s && (c.due === s.stop || this.rng.chance(0.85)) ? s.stop : -1
    if (c.due === c.stop) c.due = -1
    c.waits = false
  }

  /** Who has waited for long where nobody looks starts again in another street: so no queue grows for ever. */
  private relieve(): void {
    const [x, z, r] = this.watched, unseen = (a: number, b: number) => flat(a - x, b - z) > r
    for (const c of this.cars) {
      if (c.mode !== 'drive' || c.still < 40 || c.armed || !unseen(c.x, c.z)) continue
      this.remove(c)
      this.unqueue(c)
      const { lane, s, route, before } = c
      c.lane = -1; c.route = []; c.before = -1; c.still = 0
      this.release(c)
      if (c.bay >= 0) this.lanes.bays[c.bay].car = -1
      c.bay = c.stop = -1; c.waits = false
      if (this.drop(c, (id) => { this.lanes.at(id, this.lanes.ways[id].length / 2); return unseen(this.lanes.x, this.lanes.z) && !this.on[id].some((o) => o.still > 3) })) return
      c.lane = lane; c.s = s; c.route = route; c.before = before
      this.insert(c)
      return
    }
  }

  /** One step for everybody; `n` counts them. Decisions are spread over three steps. */
  step(dt: number, n: number): void {
    if (Math.floor(this.time) !== Math.floor(this.time + dt)) this.relieve()
    this.time += dt
    for (const c of this.cars) {
      if (c.mode === 'parked') { if (c.heat > 0 && c.id % 3 === n % 3) c.heat = Math.max(0, c.heat - (dt * 3) / 1100) }
      else if (c.mode === 'wreck') { if (c.speed > 0) this.rollOut(c, dt) }
      else if (!c.slow) this.go(c, dt, c.id % 3 === n % 3)
      else if ((c.id + n) % 4 === 0) this.go(c, dt * 4, true)
    }
  }

  private go(c: Car, dt: number, thinks: boolean): void {
    if (c.mode === 'move') { this.manoeuvre(c, dt); return }
    if (thinks && c.racer) {
      const a = c.racer.decide()
      // he has begun to turn round
      if ((c.mode as Car['mode']) === 'move') { this.manoeuvre(c, dt); return }
      c.accel += clamp(a - c.accel, -2.5, 1)
    }
    else if (thinks) {
      this.decide(c)
      const a = this.limit === Infinity ? 0 : this.limit
      // feet move pedals smoothly, except when somebody jumps in front of the car
      c.accel += clamp(a - c.accel, a < -4 ? -3 : -0.45, 0.3)
    }
    this.drive(c, dt)
    if (c.bay >= 0) this.tryBay(c)
    if (c.stop >= 0 && c.speed < 0.1 && !c.waits && this.lanes.stops[c.stop].lane === c.lane && Math.abs(c.s + c.length / 2 - this.lanes.stops[c.stop].s - 3) < 2) {
      c.waits = true; c.halt = this.time + this.rng.range(8, 15)
    }
    if (c.waits && c.halt < this.time) { c.waits = false; c.stop = -1 }
  }

  // ------------------------------------------------------------------------------------------ parking

  /** Where on the lane a car stops before it goes into this bay. */
  private before(bay: number): number {
    const b = this.lanes.bays[bay]
    if (b.along) return b.s + 6.3
    return this.noseIn(b) ? b.s - 4.8 : b.s + 5.2
  }

  private noseIn(b: { lane: number; s: number; side: number; heading: number }): boolean {
    this.lanes.at(b.lane, b.s)
    return (-this.lanes.dz * Math.sin(b.heading) + this.lanes.dx * Math.cos(b.heading)) * b.side > 0
  }

  /** Can a car get into this bay, or out of it, without touching anybody? The one in front is in the way: its corner lies on the curve. */
  roomy(bay: number, length: number): boolean {
    const b = this.lanes.bays[bay], s = Math.sin(b.heading), k = Math.cos(b.heading)
    // in the middle of a large car park, with others between it and the street
    if (Math.abs(b.side) > 8) return false
    // across to the kerb right beside the lane the curve is too tight
    if (!b.along) return Math.abs(b.side) > 5
    let free = true
    this.near(b.x, b.z, (o) => {
      if (o.mode === 'drive' || o.bay === bay) return
      const dx = o.x - b.x, dz = o.z - b.z, ahead = dx * s + dz * k
      if (ahead > 0.5 && ahead < (length + o.length) / 2 + 3.4 && Math.abs(-dx * k + dz * s) < 1.7) free = false
    })
    return free
  }

  /** Looks for a free bay a little ahead; true when this driver is going to park now. */
  park(c: Car): boolean {
    if (c.bay >= 0 || c.stop >= 0 || c.booked.length || c.length > 5.6) return false
    const w = this.lanes.ways[c.lane], near = (c.speed * c.speed) / 3.4 + c.length / 2 + 4
    const behind = this.on[c.lane][this.on[c.lane].indexOf(c) - 1]
    if (behind && c.s - behind.s < 16 + behind.speed * 2) return false
    for (const i of w.bays) {
      const b = this.lanes.bays[i]
      if (b.car >= 0 || !this.roomy(i, c.length)) continue
      const at = this.before(i)
      if (at - c.s < near || at + 3 > w.length || at - c.s > 60) continue
      c.bay = i; b.car = c.id
      return true
    }
    return false
  }

  private tryBay(c: Car): void {
    const at = this.before(c.bay)
    if (c.s > at + 2) { this.lanes.bays[c.bay].car = -1; c.bay = -1; return } // missed it
    if (c.speed > 0.1 || Math.abs(c.s - at) > 1.6) return
    const b = this.lanes.bays[c.bay]
    c.curve = this.curve(c.x, c.z, c.heading, b.x, b.z, b.heading, b.along || !this.noseIn(b), b.along ? 3.4 : 3, true, b.s)
    c.mode = 'move'; c.u = 0
  }

  /** Leaves its bay when the lane is free; false: not now. */
  leave(c: Car): boolean {
    const b = this.lanes.bays[c.bay]
    if (c.mode !== 'parked' || !b || b.lane < 0 || !this.roomy(c.bay, c.length)) return false
    const w = this.lanes.ways[b.lane], nose = !b.along && this.noseIn(b), to = b.along ? b.s + 7.6 : nose ? b.s + 5.2 : b.s + 5.4
    if (to + c.length / 2 + 1 > w.length || this.crowd.onRoad.some((p) => flat(p.x - c.x, p.z - c.z) < 9)) return false
    for (const o of this.on[b.lane]) if (o.s > b.s - 14 - o.speed * 5 && o.s < to + 10) return false
    if (b.s < 40) for (const p of w.prev) for (const o of this.on[p]) if (o.route[0] === b.lane && this.lanes.ways[p].length - o.s + b.s < 14 + o.speed * 5) return false
    this.lanes.at(b.lane, to)
    const heading = Math.atan2(this.lanes.dx, this.lanes.dz)
    // nose to the wall: backwards out until it stands along the lane behind the bay, then forwards
    if (nose) { this.lanes.at(b.lane, b.s + 5.2); c.curve = this.curve(c.x, c.z, c.heading, this.lanes.x, this.lanes.z, heading, true, 3.4, false, b.s + 5.2) } else c.curve = this.curve(c.x, c.z, c.heading, this.lanes.x, this.lanes.z, heading, false, b.along ? 2.2 : 3.4, false, to)
    b.car = -1
    c.mode = 'move'; c.u = 0; c.lane = b.lane; c.s = b.s; c.bay = -1; c.route = []; c.before = w.prev[0] ?? -1; c.side = c.tail = c.sideTo = 0
    this.insert(c)
    this.extend(c)
    return true
  }

  private curve(x0: number, z0: number, h0: number, x1: number, z1: number, h1: number, back: boolean, pull: number, into: boolean, endS: number): Curve {
    const sign = back ? -1 : 1, n = 24, p = new Float64Array((n + 1) * 3), s = new Float64Array(n + 1)
    const ax = x0 + Math.sin(h0) * pull * sign, az = z0 + Math.cos(h0) * pull * sign, bx = x1 - Math.sin(h1) * pull * sign, bz = z1 - Math.cos(h1) * pull * sign
    for (let i = 0; i <= n; i++) {
      const u = i / n, v = 1 - u
      p[i * 3] = v * v * v * x0 + 3 * v * v * u * ax + 3 * v * u * u * bx + u * u * u * x1
      p[i * 3 + 1] = v * v * v * z0 + 3 * v * v * u * az + 3 * v * u * u * bz + u * u * u * z1
      const tx = v * v * (ax - x0) + 2 * v * u * (bx - ax) + u * u * (x1 - bx), tz = v * v * (az - z0) + 2 * v * u * (bz - az) + u * u * (z1 - bz)
      p[i * 3 + 2] = Math.atan2(tx * sign, tz * sign)
      if (i) s[i] = s[i - 1] + flat(p[i * 3] - p[i * 3 - 3], p[i * 3 + 1] - p[i * 3 - 2])
    }
    return { p, s, length: s[n], into, endS }
  }

  private manoeuvre(c: Car, dt: number): void {
    const { p, s, length, into, endS } = c.curve!
    // who flees throws the car round
    const goal = c.racer ? 6.5 : Math.min(1.9, 0.25 + 1.1 * c.u, 0.2 + 1.2 * (length - c.u))
    c.speed += clamp(goal - c.speed, (c.racer ? -12 : -2) * dt, (c.racer ? 5 : 1.2) * dt)
    // somebody walks behind the car: wait
    if (this.crowd.onRoad.some((q) => flat(q.x - c.x, q.z - c.z) < c.length / 2 + 1.2)) c.speed = 0
    const before = c.heading
    c.u = Math.min(length, c.u + c.speed * dt)
    let i = 1
    while (i < s.length - 1 && s[i] < c.u) i++
    const k = clamp((c.u - s[i - 1]) / (s[i] - s[i - 1] || 1), 0, 1), a = i * 3 - 3, b = i * 3
    c.x = p[a] + (p[b] - p[a]) * k; c.z = p[a + 1] + (p[b + 1] - p[a + 1]) * k
    c.heading = p[a + 2] + turn(p[a + 2], p[b + 2]) * k
    const back = Math.cos(Math.atan2(p[b] - p[a], p[b + 1] - p[a + 1]) - c.heading) < 0
    if (c.speed > 0.05) c.steer += (clamp((turn(before, c.heading) / (c.speed * dt)) * (c.front - c.rear) * (back ? -1 : 1), -0.6, 0.6) - c.steer) * ease(dt, 0.2)
    c.roll += ((back ? -1 : 1) * c.speed * dt) / c.radius
    c.braking = goal < c.speed
    if (c.u < length - 0.02) return
    c.curve = null; c.steer = 0; if (!c.racer) c.speed = 0
    if (into) { this.remove(c); c.mode = 'parked'; c.route = []; c.lane = -1; c.braking = false; this.arrived.push(c); return }
    this.remove(c)
    c.mode = 'drive'; c.s = endS; c.halt = c.racer ? 0 : this.time + 0.5
    this.insert(c)
    this.extend(c)
  }

  // ------------------------------------------------------------------------------------------ explosions

  /** Burns, and rolls out when it was driving. */
  destroy(c: Car): void {
    if (c.mode === 'drive' || c.mode === 'move') this.remove(c)
    if (c.bay >= 0 && c.mode !== 'parked') this.lanes.bays[c.bay].car = -1
    const street = c.mode !== 'parked'
    this.unqueue(c)
    c.mode = 'wreck'; c.accel = 0; c.braking = false; c.route = []; c.people = []; c.heat = 1
    this.release(c)
    if (street && !this.hurdles.includes(c)) this.hurdles.push(c)
  }

  /** Nobody steers any more: a wreck goes straight on until it stands, at the latest before a kerb, another car or a person. It hurts nobody. */
  private rollOut(c: Car, dt: number): void {
    const s = Math.sin(c.heading), k = Math.cos(c.heading), moved = Math.max(0, c.speed * dt - 0.5 * DRAGS * dt * dt), nose = c.length / 2 + moved, x = c.x + s * nose, z = c.z + k * nose, { ground } = this.world
    c.speed = Math.max(0, c.speed - DRAGS * dt)
    let free = [-0.45, 0.45].every((side) => ['asphalt', 'parking'].includes(ground.layer(x - k * side * c.width, z + s * side * c.width) ?? ''))
    if (free) this.near(x, z, (o) => {
      // where the nose would be, seen from the other car: ahead of its middle and right of it
      const a = Math.abs((x - o.x) * Math.sin(o.heading) + (z - o.z) * Math.cos(o.heading)), r = Math.abs(-(x - o.x) * Math.cos(o.heading) + (z - o.z) * Math.sin(o.heading))
      if (o !== c && a < o.length / 2 + 0.3 && r < (o.width + c.width) / 2) free = false
    })
    if (free && this.crowd.list.some((p) => p.alive && p.visible && Math.abs(p.x - x) < 2 && Math.abs(p.z - z) < 2 && flat(p.x - x, p.z - z) < c.width / 2 + 0.5)) free = false
    if (!free) { c.speed = 0; return }
    c.x += s * moved; c.z += k * moved; c.y = ground.height(c.x, c.z); c.roll += moved / c.radius
  }

  /** Drivers near an explosion: who comes towards it stops, who has passed it gets away. */
  fright(x: number, z: number): void {
    for (const c of this.cars) {
      if (c.mode !== 'drive') continue
      const d = flat(c.x - x, c.z - z)
      if (d > 150) continue
      const towards = (x - c.x) * Math.sin(c.heading) + (z - c.z) * Math.cos(c.heading) > 0
      if (towards && d < 90) c.halt = Math.max(c.halt, this.time + this.rng.range(5, 16))
      else c.keen = Math.min(1.45, c.keen * this.rng.range(1.1, 1.3))
    }
  }
}
