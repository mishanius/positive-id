import type { CityData, GameEvent, Vec3 } from '../contracts.ts'
import { Armed, type Band } from './armed.ts'
import type { Chase } from './chase.ts'
import { CLIP, Crowd, type Person, shown, TURNS_A_ROUND } from './crowd.ts'
import { type Control, Drone, type Mark, type Prey } from './drone.ts'
import { Ground } from './ground.ts'
import { Lanes } from './lanes.ts'
import { Life, type Mood } from './life.ts'
import { flat, Rng, space, TAU } from './math.ts'
import { Missile } from './missile.ts'
import type { Sizes } from './sizes.ts'
import { type Car, KIND, Traffic } from './traffic.ts'
import { Walks } from './walks.ts'
import { World } from './world.ts'

export const STEP = 1 / 60
/** the blast: people in the open, and cars, in metres */
export const DEADLY = 5.5, CRUSHES = 3

/** The parts of the city that never change, shared by all missions. */
export class Town {
  readonly world: World
  readonly walks: Walks
  readonly lanes: Lanes
  private constructor(world: World, walks: Walks, lanes: Lanes) { this.world = world; this.walks = walks; this.lanes = lanes }

  /** in steps, none of them longer than the page may stand still */
  static *make(city: CityData, ground = new Ground()): Generator<void, Town> {
    const world = new World(city, ground)
    yield
    const walks = new Walks(city, world)
    yield
    const lanes = new Lanes(city)
    yield
    yield* lanes.join(city, walks)
    return new Town(world, walks, lanes)
  }
}

export interface Setup extends Mood, Band {
  seed: number; driving: number; parked: number
  /** the middle of what happens; without it a lively place is chosen */
  at?: readonly [x: number, z: number]
  /** life in the streets around the square, where the map has any */
  around?: { people: number; driving: number; parked: number }
}

/** Everything that happens in one mission. No graphics, no clock of its own: the same seed and the same hands give the same run. */
export class Simulation {
  readonly town: Town
  readonly crowd: Crowd
  readonly traffic: Traffic
  readonly life: Life
  readonly armed: Armed
  readonly drone: Drone
  readonly missile = new Missile()
  /** the wanted man and his car, while there is a chase */
  chase: Chase | null = null
  /** what has happened since the last picture */
  readonly events: GameEvent[] = []
  time = 0
  steps = 0
  /** where the light of the laser lies, when it is on */
  readonly spot: Vec3 = [0, 0, 0]
  private eyes: Vec3 = [0, -1, 0]
  // filled again and again instead of made new
  private found: Prey = { x: 0, y: 0, z: 0, vx: 0, vz: 0, alive: true, seen: true, dx: 0, dy: 0, dz: 0 }
  private corners: Vec3[] = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]]
  /** size of the screen in CSS pixels: the reach of a finger and the size of a man on the screen are measured in them */
  lines = 1080
  /** seconds the cross has rested on an armed man who can be recognised, and who he is */
  resting = 0
  suspect = -1

  constructor(town: Town, sizes: Sizes, setup: Setup) {
    this.town = town
    const { world, walks, lanes } = town, seeds = new Rng(setup.seed * 2654435761 + 12345), rng = () => new Rng(seeds.next() * 4294967296)
    for (const b of lanes.bays) b.car = -1
    this.crowd = new Crowd(world, walks, sizes, rng(), 900)
    this.traffic = new Traffic(world, lanes, this.crowd, sizes, rng())
    this.crowd.meetTraffic(this.traffic)
    this.life = new Life(this.crowd, this.traffic, walks, world, rng())
    this.armed = new Armed(this.crowd, this.life, this.traffic, walks, world, rng())
    this.drone = new Drone(world)
    const own = rng()
    const around = world.reach > world.half + 40 ? setup.around : undefined
    this.traffic.fill(setup.driving, setup.parked)
    if (around) this.traffic.fill(around.driving, around.parked, true)
    this.life.populate(setup)
    if (around) this.life.around(around.people)
    for (const c of [...this.traffic.cars]) if (c.mode === 'drive') this.board(c, own)
    const [x, z] = setup.at ?? this.middle(own)
    this.armed.populate(setup, x, z)
    this.drone.place(x, z, own.range(0, TAU), 14)
    this.sort()
    for (const p of this.crowd.list) this.carry(p, 0)
  }

  /** A good place for a mission: in the middle of streets, not at the edge of the map. */
  private middle(rng: Rng): [number, number] {
    const { walks, world } = this.town, reach = Math.max(0, world.half - 260)
    let best: [number, number] = [0, 0], most = -1
    for (let i = 0; i < 30; i++) {
      const n = rng.pick(walks.main), x = walks.x[n], z = walks.z[n]
      if (Math.abs(x) > reach || Math.abs(z) > reach) continue
      const life = Math.min(60, walks.near(x, z, 130).length) + rng.range(0, 15)
      if (life > most) { most = life; best = [x, z] }
    }
    return best
  }

  /** Somebody sits at the wheel. */
  driver(c: Car): void { const p = this.crowd.add(c.x, c.z, false); p.car = c.id; p.doing = 'ride'; p.visible = false; c.people.push(p.id) }

  private board(c: Car, rng: Rng): void {
    const n = c.outer ? 1 : c.kind === KIND.bus ? 4 + rng.int(6) : c.kind === KIND.scooter ? 1 : 1 + (rng.chance(0.35) ? 1 : 0) + (rng.chance(0.12) ? 1 : 0)
    for (let i = 0; i < n; i++) {
      const p = this.crowd.add(c.x, c.z, false)
      p.car = c.id; p.doing = 'ride'; p.visible = false
      if (c.kind === KIND.scooter) { p.visible = true; p.place = 0; p.clip = CLIP.sit }
      c.people.push(p.id)
    }
  }

  screen(width: number, height: number): void { this.lines = height; this.drone.screen(width, height) }

  // ------------------------------------------------------------------------------------------ time

  step(control: Control): void {
    const dt = STEP, { crowd, traffic, chase } = this, round = this.steps % TURNS_A_ROUND
    if (round === 0) this.sort()
    this.armed.eye = this.drone.position
    if (round === 0) this.drone.later(11, this.armed.soon)
    this.armed.hunted = this.missile.active && this.drone.mark?.kind === 'person' ? this.drone.mark.id : -1
    if (this.armed.hunted >= 0) this.drone.later(this.missile.tgo, this.armed.then)
    for (const p of crowd.list) {
      if (p.car >= 0 || !p.alive) { this.carry(p, dt); continue }
      if (p.slow && (p.id + this.steps) % 4) continue
      if (p.id % TURNS_A_ROUND === round) {
        if (p === chase?.man) chase.think(); else if (p.armed) this.armed.think(p); else this.life.think(p)
        if (p.visible) { p.road = p.zebra < 0 && !p.outer && this.town.world.ground.layer(p.x, p.z) === 'asphalt'; crowd.steer(p) }
      }
      if (p.visible && p.car < 0 && !(p === chase?.man && chase.held)) crowd.move(p, p.slow ? dt * 4 : dt)
    }
    const { watched } = traffic, { drone } = this
    watched[0] = drone.target[0]; watched[1] = drone.target[2]; watched[2] = Math.min(260, drone.height * 1.6 + 25)
    traffic.step(dt, this.steps)
    this.life.step(dt)
    this.armed.step(dt)
    chase?.step(dt)
    this.time += dt; this.steps++

    this.drone.steady = this.missile.active && (this.armed.easy || !!chase?.easy)
    this.drone.step(dt, control, this.prey, this.nearest)
    if (control.fire && !this.missile.active) { this.laser(); this.missile.launch(this.drone.position, this.spot); this.events.push({ type: 'launch' }) }
    else if (this.missile.active) { this.laser(); if (this.missile.step(this.spot, this.drone.position)) this.impact() }
    this.recognise(dt)
  }

  private sort(): void { this.crowd.sort(this.drone.target[0], this.drone.target[2]); this.traffic.sort() }

  /** Those who do not walk themselves: in cars, or dead. */
  private carry(p: Person, dt: number): void {
    if (!p.alive) {
      p.phase += dt
      if (p.clip === CLIP.fall && p.phase > 1.2) { p.clip = CLIP.lie; p.phase = 0 }
      return
    }
    if (p.car < 0) return
    const c = this.traffic.cars[p.car]
    p.speed = c.speed
    if (!p.visible) { p.x = c.x; p.z = c.z; return }
    const at = this.traffic.placesOf(c)[p.place], s = Math.sin(c.heading), k = Math.cos(c.heading)
    p.x = c.x + s * at.z + k * at.x; p.z = c.z + k * at.z - s * at.x; p.y = c.y + at.y
    p.heading = c.heading + at.heading
    if (at.kind === 'bed') p.clip = CLIP.standBed
    p.phase += dt
  }

  // ------------------------------------------------------------------------------------------ what the camera sees

  /** Which part of the person or car is in view, the middle first; -1: none. Only buildings hide it: leaves, lamps and people do not matter. */
  private part(x: number, y: number, z: number, points: Points): number {
    const [px, py, pz] = this.drone.position
    for (let i = 0; i < points.length; i++) if (!this.town.world.between(px, py, pz, x + points[i][0], y + points[i][1], z + points[i][2], false)) return i
    return -1
  }

  private inView(x: number, y: number, z: number, points: Points): boolean { return this.part(x, y, z, points) >= 0 }

  private prey = (m: Mark): Prey => {
    const { found: f } = this
    if (m.kind === 'person') {
      const p = this.crowd.list[m.id], k = p.visible && p.car < 0 ? this.part(p.x, p.y, p.z, BODY) : -1
      f.x = p.x; f.y = p.y + (p.alive ? 0.95 : 0.2); f.z = p.z; f.vx = Math.sin(p.heading) * p.speed; f.vz = Math.cos(p.heading) * p.speed
      f.alive = p.alive; f.seen = k >= 0; f.dx = f.dz = 0; f.dy = k > 0 ? BODY[k][1] - 0.95 : 0
      return f
    }
    const c = this.traffic.cars[m.id], hull = this.hull(c), k = this.part(c.x, c.y, c.z, hull)
    f.x = c.x; f.y = c.y + c.height / 2; f.z = c.z; f.vx = Math.sin(c.heading) * c.speed; f.vz = Math.cos(c.heading) * c.speed
    f.alive = c.mode !== 'wreck'; f.seen = k >= 0
    if (k > 0) { f.dx = hull[k][0]; f.dy = hull[k][1] - c.height / 2; f.dz = hull[k][2] } else f.dx = f.dy = f.dz = 0
    return f
  }

  /** Middle of the roof, then the four upper corners. */
  private hull(c: Car): Points {
    const s = Math.sin(c.heading), k = Math.cos(c.heading), l = c.length * 0.42, w = c.width * 0.42, y = c.height * 0.8, h = this.corners
    h[0][1] = c.height
    for (let i = 0; i < 4; i++) { const a = i < 2 ? l : -l, b = i % 2 ? w : -w, q = h[i + 1]; q[0] = s * a - k * b; q[1] = y; q[2] = k * a + s * b }
    return h
  }

  /** How far a point is from the line through the cross (or another line of sight), in metres. */
  private off(x: number, y: number, z: number, v: Vec3 = this.drone.view): number {
    const { position: p } = this.drone, dx = x - p[0], dy = y - p[1], dz = z - p[2], t = dx * v[0] + dy * v[1] + dz * v[2]
    return space(dx - v[0] * t, dy - v[1] * t, dz - v[2] * t)
  }

  /** A person on the screen is a line from the feet to the head: how far is it from this line of sight? */
  private offBody(p: Person, v: Vec3): number {
    return Math.min(this.off(p.x, p.y + 0.2, p.z, v), this.off(p.x, p.y + 0.6, p.z, v), this.off(p.x, p.y + 1, p.z, v), this.off(p.x, p.y + 1.4, p.z, v), this.off(p.x, p.y + 1.7, p.z, v))
  }

  /**
   * The person or car nearest to a place of the picture that can be seen. A tap reaches 28 CSS pixels, a click at the
   * cross 7% of the picture height; never less than what a hand can hit. What is only a dot counts when it is alive: a
   * parked car has to be 16 pixels long, or every tap from far away would find one of a thousand of them.
   */
  readonly nearest = (x: number, y: number, tap: boolean): Mark | null => {
    const { drone, eyes: v, chase } = this, tall = drone.height, pixel = tall / this.lines
    if (chase?.byHand) return null
    drone.ray(x, y, v)
    let best: Mark | null = null, near = tap ? Math.max(28 * pixel, 0.8) : Math.max(0.07 * tall, 4)
    for (const p of this.crowd.list) {
      if (!p.alive || !p.visible || p.car >= 0 || p === chase?.man) continue
      const d = this.offBody(p, v)
      if (d < near && this.inView(p.x, p.y, p.z, BODY)) { near = d; best = { kind: 'person', id: p.id } }
    }
    for (const c of this.traffic.cars) {
      if (c.mode === 'wreck' || (c.mode === 'parked' && c.length < 16 * pixel) || (c === chase?.car && !chase.cleared)) continue
      // half a metre is for the people beside it: who stands at a car is easier to take than the car
      const d = Math.max(0, this.off(c.x, c.y + c.height / 2, c.z, v) - c.width / 2) + 0.5 + (c.mode === 'parked' && !c.armed ? 1.5 : 0)
      if (d < near && this.inView(c.x, c.y, c.z, this.hull(c))) { near = d; best = { kind: 'car', id: c.id } }
    }
    return best
  }

  /** The first thing the ray through the cross meets, always calculated: a wall, a roof, the street, a car, a person. */
  private laser(): void {
    const { position: p, view: v } = this.drone, { world } = this.town
    let t = world.far(p, v, 9000, false)
    t = Math.min(t, this.hitCar(p, v, t).t, this.hitPerson(p, v, t))
    this.spot[0] = p[0] + v[0] * t; this.spot[1] = p[1] + v[1] * t; this.spot[2] = p[2] + v[2] * t
  }

  private hitCar(p: Vec3, v: Vec3, max: number): { t: number; car: Car | null; n: Vec3 } {
    let t = max, car: Car | null = null, n: Vec3 = [0, 1, 0]
    const low = p[1] + v[1] * max
    if (low > 4 || v[1] >= 0) return { t, car, n }
    const at = (1.2 - p[1]) / v[1]
    this.traffic.near(p[0] + v[0] * at, p[2] + v[2] * at, (c) => {
      const s = Math.sin(c.heading), k = Math.cos(c.heading), ox = p[0] - c.x, oy = p[1] - c.y, oz = p[2] - c.z
      // in the frame of the car: ahead, up, right
      const o = [ox * s + oz * k, oy, -ox * k + oz * s], d = [v[0] * s + v[2] * k, v[1], -v[0] * k + v[2] * s]
      const low = [-c.length / 2, 0, -c.width / 2], high = [c.length / 2, c.height, c.width / 2]
      let from = 0, to = t, axis = 1
      for (let i = 0; i < 3; i++) {
        if (Math.abs(d[i]) < 1e-9) { if (o[i] < low[i] || o[i] > high[i]) return; continue }
        const a = (low[i] - o[i]) / d[i], b = (high[i] - o[i]) / d[i], enter = Math.min(a, b)
        if (enter > from) { from = enter; axis = i }
        to = Math.min(to, Math.max(a, b))
        if (from > to) return
      }
      t = from; car = c
      const sign = -Math.sign(d[axis])
      n = axis === 1 ? [0, 1, 0] : axis === 0 ? [s * sign, 0, k * sign] : [-k * sign, 0, s * sign]
    })
    return { t, car, n }
  }

  private hitPerson(p: Vec3, v: Vec3, max: number): number {
    let t = max
    if (p[1] + v[1] * max > 4 || v[1] >= 0) return t
    const at = (1 - p[1]) / v[1], slope = v[0] * v[0] + v[2] * v[2]
    this.crowd.around(p[0] + v[0] * at, p[2] + v[2] * at, 5, (q) => {
      const ox = p[0] - q.x, oz = p[2] - q.z, b = ox * v[0] + oz * v[2], disc = b * b - slope * (ox * ox + oz * oz - 0.35 * 0.35)
      if (disc < 0) return
      const e = (-b - Math.sqrt(disc)) / slope, y = p[1] + v[1] * e - q.y
      if (y < 1.8 && y > 0 && e < t) t = e
      // from above, onto head and shoulders
      const h = (q.y + 1.75 - p[1]) / v[1]
      if (y >= 1.8 && h < t && flat(ox + v[0] * h, oz + v[2] * h) < 0.35) t = h
    })
    return t
  }

  /** Has the cross rested on an armed man for a second, near enough to see what he carries? Who hides it has to be watched until it shows. */
  private recognise(dt: number): void {
    const { drone } = this
    const tall = ((1.75 * Math.sqrt(1 - drone.view[1] ** 2) + 0.3) / drone.height) * this.lines
    let who = -1
    if (tall > 35) for (const p of this.armed.men) {
      if (!p.alive || !p.visible) continue
      const c = this.traffic.cars[p.car], off = c ? Math.min(this.off(p.x, p.y + 0.9, p.z), this.off(c.x, c.y + 1, c.z) - c.width / 2) : this.off(p.x, p.y + 0.95, p.z)
      if (off < 1.5 && this.inView(p.x, p.y, p.z, BODY)) { who = c ? this.crowd.list.length + c.id : p.id; break }
    }
    const p = this.crowd.list[who]
    this.resting = who < 0 || who !== this.suspect ? 0 : this.resting + (!p || shown(p) ? dt : 0)
    this.suspect = who
  }

  // ------------------------------------------------------------------------------------------ the impact

  private impact(): void {
    const { aim, dive } = this.missile, { world } = this.town, far = 400
    const from: Vec3 = [aim[0] - dive[0] * far, aim[1] - dive[1] * far, aim[2] - dive[2] * far]
    const hit = world.raycast(from, dive, far + 200, { trees: false }), car = this.hitCar(from, dive, hit.distance), t = car.t
    const x = from[0] + dive[0] * t, y = from[1] + dive[1] * t, z = from[2] + dive[2] * t, n = car.car ? car.n : hit.normal
    this.events.push({ type: 'impact', x, y, z, nx: n[0], ny: n[1], nz: n[2], surface: car.car ? 'vehicle' : hit.kind === 'building' ? 'building' : 'ground' })
    this.blast(x, y, z, n)
  }

  /** People in the open die, walls protect them; cars close by are destroyed with everybody in them. */
  blast(x: number, y: number, z: number, n: Vec3 = [0, 1, 0]): void {
    const { world } = this.town, { crowd, traffic } = this
    // the test for walls starts a metre above the point, and a little away from the wall it hit
    const ox = x + n[0] * 0.4, oy = y + 1, oz = z + n[2] * 0.4
    for (const c of traffic.cars) {
      if (c.mode === 'wreck') continue
      const dx = x - c.x, dz = z - c.z, s = Math.sin(c.heading), k = Math.cos(c.heading)
      const ahead = Math.max(0, Math.abs(dx * s + dz * k) - c.length / 2), right = Math.max(0, Math.abs(-dx * k + dz * s) - c.width / 2), up = Math.max(0, y - c.y - c.height)
      if (space(ahead, right, up) > CRUSHES || world.between(ox, oy, oz, c.x, c.y + 1, c.z, false)) continue
      const people = c.people.map((id) => crowd.list[id])
      traffic.destroy(c)
      this.events.push({ type: 'wreck', vehicle: c.id })
      for (const p of people) {
        const open = p.visible
        p.car = -1
        // who stood on it lies beside it
        if (open) { const a = Math.atan2(p.x - x, p.z - z) + 0.4; p.x = c.x + Math.sin(a) * (c.width + 1.4); p.z = c.z + Math.cos(a) * (c.width + 1.4); if (world.keepOut(p.x, p.z, 0.4)) { p.x = world.px; p.z = world.pz } }
        this.kill(p, open)
      }
    }
    for (const p of crowd.list) {
      if (!p.alive || !p.visible || space(p.x - x, p.y - y, p.z - z) > DEADLY) continue
      if (world.between(ox, oy, oz, p.x, p.y + 1, p.z, false)) continue
      const c = traffic.cars[p.car]
      if (c) { c.people = c.people.filter((id) => id !== p.id); p.car = -1 }
      p.heading = Math.atan2(p.x - x, p.z - z) + Math.PI // thrown backwards, away from it
      this.kill(p, true)
    }
    this.life.fright(x, z)
    traffic.fright(x, z)
    this.armed.fright(x, z)
  }

  private kill(p: Person, visible: boolean): void {
    this.crowd.release(p)
    p.alive = false; p.doing = 'dead'; p.visible = visible; p.clip = CLIP.fall; p.phase = 0; p.pace = 0
    p.y = this.town.world.ground.height(p.x, p.z)
    this.events.push({ type: 'death', person: p.id, armed: p.armed })
  }
}

type Points = readonly (readonly [number, number, number])[]
/** middle, head, feet */
const BODY: Points = [[0, 0.95, 0], [0, 1.6, 0], [0, 0.3, 0]]
