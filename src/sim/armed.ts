import type { Vec3 } from '../contracts.ts'
import { CLIP, type Crowd, type Person, PROP } from './crowd.ts'
import { AtDoor, beside, WITH_DOOR } from './door.ts'
import type { Life } from './life.ts'
import type { Rng } from './math.ts'
import { type Restless, Runner } from './runner.ts'
import { type Car, KIND, type Traffic } from './traffic.ts'
import type { Walks } from './walks.ts'
import type { World } from './world.ts'
import { flat } from './math.ts'

export interface Band {
  foot: number
  /** how many of them blend in: they live like everybody else, the weapon under the coat or along the leg */
  blend?: number
  /** of those: how many walk beside somebody unarmed at first, and how many carry the rifle in a long bag that they open now and then */
  friends?: number; sacks?: number
  /** and how many wait at a bus stop among others at first */
  waits?: number
  /** how many of them never walk but run from house to house, and how */
  run?: number; restless?: Restless
  /** how many pairs of them work together: one looks out while the other runs */
  pairs?: number
  /** pickups with two men standing in the bed, and cars like any other with two men inside */
  pickups: number; cars: number
  /** the first car stands at the kerb in the beginning, and after a few seconds two men get out */
  parks?: boolean
  /** 0: they walk in the open and show their weapons; 1: they also hide under trees and in doorways, meet, and run for cover */
  skill: 0 | 1
  /** metres around the middle of the mission in which they stay */
  area: number
}

/** An armed man's intention. */
const PATROL = 0, SHADE = 1, DOORWAY = 2, MEET = 3, COVER = 4, CAR = 5

/** What one car with armed men is doing. */
interface Ride {
  car: Car; men: Person[]; open: boolean
  /** when somebody leans out next, and until when he does */
  next: number; until: number; side: number; shown: number
  /** when it stops next to let them out; when they are out they come back at `back` */
  stop: number; out: boolean; back: number
  /** the driver, while he gets out or in */
  gate: AtDoor | null
}

/** how the first runners are: they stay at a wall for long, and never go into a house */
const CALM: Restless = { rest: [12, 20], through: 0 }
/** directions of the drone's circle that are tried for a clear view */
const WAYS = 16
const LOOKS: Vec3[] = Array.from({ length: WAYS }, (_, i) => {
  const a = (i / WAYS) * Math.PI * 2, r = 1500, h = 1300, d = flat(r, h)
  return [(Math.cos(a) * r) / d, h / d, (Math.sin(a) * r) / d]
})

/** The armed men: on patrol, meeting, hiding, in cars. Nothing marks them, but the player always gets a fair chance to see each of them. */
export class Armed {
  readonly men: Person[] = []
  readonly rides: Ride[] = []
  /** where the drone is: cover means out of its sight */
  eye: Vec3 = [0, 1300, 1500]
  /** the man whom the player sees first: he does what is new in this level */
  star: Person | null = null
  /** middle of the mission */
  x = 0; z = 0
  /** the man the camera has locked while a missile is on its way, -1: nobody; and where the drone will be when it arrives */
  hunted = -1
  readonly then: Vec3 = [0, 1300, 1500]
  /** and where it will be after the flight of a missile that is fired now */
  readonly soon: Vec3 = [0, 1300, 1500]

  private crowd: Crowd; private life: Life; private traffic: Traffic; private walks: Walks; private world: World; private rng: Rng
  private band: Band = { foot: 0, pickups: 0, cars: 0, skill: 0, area: 1e9 }
  private time = 0
  /** per man: seconds since he could last be seen from somewhere, and since when he is careful */
  private hidden = new Map<number, number>()
  /** and since when somebody unarmed has been beside him */
  private among = new Map<number, number>()
  /** who is on his way out of a crowd, and stays where it is empty for a while */
  private apart = new Set<number>()
  private shows: Uint8Array
  private runner!: Runner
  /** when somebody opens his bag next */
  private opens = new Map<number, number>()

  constructor(crowd: Crowd, life: Life, traffic: Traffic, walks: Walks, world: World, rng: Rng) {
    this.crowd = crowd; this.life = life; this.traffic = traffic; this.walks = walks; this.world = world; this.rng = rng
    this.shows = new Uint8Array(walks.count).fill(255)
  }

  /** From how many of the 16 directions a man at this point can be seen, leaves counted as cover. */
  views(x: number, z: number, y = 1.2, step = 1): number {
    let n = 0
    for (let i = 0; i < WAYS; i += step) { const [dx, dy, dz] = LOOKS[i]; if (!this.world.between(x, y, z, x + dx * 260, y + dy * 260, z + dz * 260, true)) n++ }
    return n
  }

  private openness(node: number): number {
    if (this.shows[node] === 255) this.shows[node] = this.views(this.walks.x[node], this.walks.z[node])
    return this.shows[node]
  }

  // ------------------------------------------------------------------------------------------ the start

  populate(band: Band, x: number, z: number): void {
    this.band = band; this.x = x; this.z = z
    const { zone } = this.traffic; zone[0] = x; zone[1] = z; zone[2] = band.area
    this.runner = new Runner(this.crowd, this.life, this.walks, this.world, this.rng, band.restless ?? CALM)
    this.come(band)
  }

  /** More of them, some time later: they come out of houses, and by car from far away. Tells how many. */
  reinforce(more: Partial<Band> & { foot: number; pickups: number; cars: number }): number {
    const before = this.men.length
    this.come(more)
    for (const p of this.men.slice(before)) {
      if (p.car >= 0) continue
      const doors = this.life.doors.filter((d) => flat(d.x - p.x, d.z - p.z) < 90)
      if (!doors.length) continue
      const d = this.rng.pick(doors)
      // who lives like everybody comes out of the door as everybody does, and who runs begins at it
      if (this.runner.has(p)) { this.runner.enter(p, d, this.time + this.rng.range(3, 12)); continue }
      p.visible = false; p.doing = 'inside'; p.endX = d.x; p.endZ = d.z; p.x = d.x; p.z = d.z; p.goalIndex = p.blends ? this.life.doors.indexOf(d) : d.node; p.until = this.time + this.rng.range(3, 16)
    }
    return this.men.length - before
  }

  private come(band: Partial<Band> & { foot: number; pickups: number; cars: number }): void {
    const { rng } = this, places: [number, number][] = [], { blend = 0, friends = 0, sacks = 0, waits = 0, run = 0, pairs = 0 } = band
    let first: Person | null = null
    for (let i = 0; i < band.foot; i++) {
      let node = -1
      for (let tries = 0; tries < 400; tries++) {
        const n = this.anywhere(), nx = this.walks.x[n], nz = this.walks.z[n], apart = tries < 200 ? 110 : 50
        if (this.openness(n) < 7 - tries / 80 || places.some(([a, b]) => flat(a - nx, b - nz) < apart)) continue
        node = n
        break
      }
      if (node < 0) node = this.anywhere()
      places.push([this.walks.x[node], this.walks.z[node]])
      const p = this.arm(this.walks.x[node], this.walks.z[node], i < blend), k = i - (band.foot - run)
      if (k >= 0 && this.runner.begin(p, p.x, p.z, this.sees, this.time + rng.range(5, 7))) {
        p.prop = PROP.rifle
        // the second of a pair stands at the door of the first
        if (k < pairs * 2) { if (k % 2 && first) this.runner.join(p, first); else first = p }
        if (pairs || band.restless?.first) this.star ??= p
        continue
      }
      if (!p.blends) { this.patrol(p); continue }
      p.home = this.nearHeart(p.x, p.z)
      if (i >= blend - sacks) { p.prop = PROP.rifleBag; this.opens.set(p.id, this.time + (this.star ? rng.range(3, 9) : 6)) }
      if (i < friends) this.life.pair(p, this.life.create(p.x + 0.7, p.z, p.home))
      if (i >= friends && i < friends + waits && this.life.atStop(p)) { this.among.set(p.id, -30); this.star ??= p } else this.life.choose(p)
      if (!waits && p.prop === PROP.rifleBag) this.star ??= p
    }
    for (let i = 0; i < band.pickups + band.cars; i++) {
      const open = i < band.pickups, car = this.traffic.create(open ? KIND.pickup : KIND.sedan)
      if (!open) car.door = 0
      car.armed = true; car.keen = 0.82; car.polite = true
      const waits = !!band.parks && !open && i === band.pickups && this.traffic.drop(car, (lane) => this.inArea(lane) && this.canStop(lane))
      if (!waits && !this.traffic.drop(car, (lane) => this.inArea(lane))) this.traffic.drop(car)
      const men = [this.arm(car.x, car.z), this.arm(car.x, car.z)]
      const windows = this.places(car, 'window'), beds = this.places(car, 'bed')
      men.forEach((p, k) => {
        this.enter(p, car)
        if (open) { p.place = beds[k % beds.length] ?? -1; p.visible = true; p.prop = k ? PROP.rifle : rng.pick([PROP.rifle, PROP.machinegun]) } else p.prop = PROP.rifle
      })
      this.rides.push({ car, men, open: open || !windows.length, next: rng.range(5, 14), until: 0, side: 0, shown: 0, stop: waits ? this.time + 6 : rng.range(35, 70), out: false, back: 0, gate: null })
      if (waits) { car.speed = 0; car.halt = this.time + 60; this.star = men[0] }
    }
  }

  /** A street in which a car can stand for a while, and people can walk away from it. */
  private canStop(lane: number): boolean {
    const { lanes } = this.traffic, w = lanes.ways[lane]
    if (w.kind !== 'lane' || w.length < 70 || w.zebras.length) return false
    lanes.at(lane, w.length / 2)
    return this.sees(lanes.x, lanes.z) && this.close(lanes.x, lanes.z, 50).length > 5
  }

  private inArea(lane: number): boolean {
    this.traffic.lanes.at(lane, this.traffic.lanes.ways[lane].length / 2)
    return flat(this.traffic.lanes.x - this.x, this.traffic.lanes.z - this.z) < this.band.area
  }

  places(car: Car, kind: 'bed' | 'window' | 'seat'): number[] {
    return this.traffic.placesOf(car).map((p, i) => (p.kind === kind ? i : -1)).filter((i) => i >= 0)
  }

  private arm(x: number, z: number, blends = false): Person {
    const p = this.crowd.add(x, z, true, !blends && this.rng.chance(this.band.skill ? 0.35 : 0.7))
    p.prop = blends ? (this.rng.chance(0.5) ? PROP.rifleCoat : PROP.rifleLeg) : [PROP.rifle, PROP.launcher, PROP.machinegun][this.rng.weighted([78, 11, 11])]
    if (blends) { p.blends = true; p.comfort = this.rng.range(1.15, 1.5) }
    this.men.push(p)
    this.hidden.set(p.id, 0)
    return p
  }

  /** The busy place to which somebody here belongs. */
  private nearHeart(x: number, z: number): number {
    let best = -1, near = 260
    this.life.hearts.forEach((h, i) => { const d = flat(h.x - x, h.z - z); if (d < near) { near = d; best = i } })
    return best
  }

  private enter(p: Person, car: Car): void {
    this.crowd.release(p)
    p.car = car.id; p.place = -1; p.visible = false; p.doing = 'ride'
    car.people.push(p.id)
  }

  /** Nodes near a point, inside the square: armed men never leave it. */
  private close(x: number, z: number, reach: number): number[] { return this.walks.near(x, z, reach).filter((n) => this.walks.inside(n)) }

  private anywhere(): number {
    const near = (n: number) => flat(this.walks.x[n] - this.x, this.walks.z[n] - this.z) < this.band.area
    for (let i = 0; i < 40; i++) {
      // the clever ones stay where people are
      const n = this.band.skill && this.rng.chance(0.85) ? this.life.somewhere() : this.rng.pick(this.walks.main)
      if (near(n)) return n
    }
    return this.walks.nearest(this.x, this.z, 400, (n) => this.walks.inside(n))
  }

  // ------------------------------------------------------------------------------------------ intentions on foot

  private go(p: Person, node: number, goal: number, x?: number, z?: number): boolean {
    const start = this.life.nodeOf(p), path = start >= 0 && node >= 0 ? this.walks.path(start, node, p.id * 13) : null
    if (!path || !path.every((n) => this.walks.inside(n))) return false
    p.goal = goal; p.goalIndex = node; p.doing = 'walk'
    this.crowd.route(p, path, x, z)
    return true
  }

  /** Off to somewhere else, on a way where he is seen: the more open of a few. */
  private patrol(p: Person): void {
    // the clever ones stay in the crowd they are in, most of the time
    const start = this.life.nodeOf(p), stays = this.band.skill > 0 && this.rng.chance(0.75), least = stays ? 15 : 45, most = stays ? 80 : 260
    let best: number[] | null = null, liking = -1
    for (let tries = 0, found = 0; tries < 24 && found < 4 && start >= 0; tries++) {
      const node = this.anywhere(), d = flat(this.walks.x[node] - p.x, this.walks.z[node] - p.z)
      if (d < least || d > (tries < 16 ? most : 260)) continue
      const path = this.walks.path(start, node, p.id * 13 + tries)
      if (!path || path.length < 2 || !path.every((n) => this.walks.inside(n))) continue
      found++
      let open = 0
      for (const n of path) open += this.openness(n)
      open /= path.length
      if (open > liking) { liking = open; best = path }
    }
    if (!best) { p.doing = 'look'; p.want = 0; p.until = this.time + 3; return }
    p.goal = PATROL; p.goalIndex = best[best.length - 1]; p.doing = 'walk'
    this.crowd.route(p, best)
  }

  /** What to do after arriving. */
  private choose(p: Person): void {
    const { rng, walks } = this
    if (this.band.skill && (this.hidden.get(p.id) ?? 0) < 8) {
      const plan = rng.weighted([50, 18, 14, 18])
      if (plan === SHADE) {
        const spots = this.close(p.x, p.z, 70).filter((n) => walks.shade[n] && this.openness(n) < 10)
        if (spots.length && this.go(p, rng.pick(spots), SHADE)) return
      } else if (plan === DOORWAY) {
        const doors = this.life.doors.filter((d) => flat(d.x - p.x, d.z - p.z) < 80)
        if (doors.length) { const d = rng.pick(doors); if (this.go(p, d.node, DOORWAY, d.x, d.z)) return }
      } else if (plan === MEET) {
        const other = this.men.find((o) => o !== p && o.alive && o.car < 0 && o.doing === 'walk' && o.goal === PATROL && flat(o.x - p.x, o.z - p.z) < 220)
        if (other) {
          const spot = walks.nearest((p.x + other.x) / 2, (p.z + other.z) / 2, 120, (n) => walks.inside(n) && this.openness(n) > 5 && walks.degree(n) > 1)
          if (spot >= 0 && this.go(p, spot, MEET, walks.x[spot] - 0.6, walks.z[spot])) { this.go(other, spot, MEET, walks.x[spot] + 0.6, walks.z[spot]); return }
        }
      }
    }
    this.patrol(p)
  }

  /** Ten times a second for everybody on foot. */
  think(p: Person): void {
    const { rng } = this, now = this.time
    this.watch(p)
    if (p.blends) { this.blend(p); return }
    if (this.runner.has(p)) { this.runner.think(p, now, this.sees, p.id === this.hunted); return }
    switch (p.doing) {
      case 'walk': {
        const leg = p.leg, run = p.goal === COVER
        if (p.id === this.hunted && this.stops(p)) { this.lookRound(p, 'look'); p.until = now + 9; break }
        if (this.crowd.follow(p, run ? 3.1 : p.comfort, run)) { this.arrive(p); break }
        if (p.stuck > 12) { this.patrol(p); break }
        // at a corner he stops and looks round
        if (!run && p.goal !== CAR && !p.road && p.leg !== leg && p.leg > 1 && p.zebra < 0 && p.leg < p.path.length && this.walks.degree(p.path[p.leg - 1]) > 2 && now - p.rested > 12 && rng.chance(this.band.skill ? 0.3 : 0.6)) this.lookRound(p, rng.chance(this.band.skill ? 0.15 : 0.35) ? 'aim' : 'look')
        break
      }
      case 'look': case 'aim':
        if (p.doing === 'look' && rng.chance(0.09)) p.face = p.heading + rng.range(-1.3, 1.3)
        if (now > p.until) { if (p.leg < p.path.length + (p.end ? 1 : 0)) p.doing = 'walk'; else this.choose(p) }
        break
      case 'meet': case 'hide':
        p.want = 0
        if (now > p.until) this.choose(p)
        break
      case 'inside':
        if (now > p.until) { p.visible = true; p.x = p.endX; p.z = p.endZ; p.y = this.world.ground.height(p.x, p.z); p.heading = Math.atan2(this.walks.x[p.goalIndex] - p.x, this.walks.z[p.goalIndex] - p.z); this.patrol(p) }
        break
      case 'cover':
        p.want = 0
        if (now > p.until) this.patrol(p)
        // the drone has moved on and can see him again: to the other side of the house
        else if (Math.floor(now * 10) % 10 === 0 && this.inSight(p.x, p.z) && rng.chance(0.5)) this.takeCover(p)
        break
    }
  }

  /** He does what everybody does; only his bag is opened now and then, and that is how one knows him. */
  private blend(p: Person): void {
    const now = this.time, next = this.opens.get(p.id)
    if (p.doing === 'check') { p.want = 0; if (now > p.until) p.doing = 'walk'; return }
    // where nobody sees it he does not open it
    if (next !== undefined && now > next && p.doing === 'walk' && !this.hidden.get(p.id) && !p.road && p.zebra < 0 && p.mate < 0) { p.doing = 'check'; p.want = p.pace = 0; p.phase = 0; p.until = now + 4; this.opens.set(p.id, now + this.rng.range(10, 12)); return }
    // in the easy levels he does not walk behind a house while a missile comes to him
    if (p.id === this.hunted && p.doing === 'walk' && this.stops(p)) { this.life.pause(p, 9); return }
    this.life.think(p)
    if (p.doing !== 'walk') this.apart.delete(p.id)
  }

  get easy(): boolean { return !this.band.skill }

  /** In the easy missions: he is locked, the missile is coming, and in a moment he would be behind a house. So he stops here and looks round the corner. */
  private stops(p: Person): boolean {
    if (!this.easy) return false
    // the drone flies on meanwhile, and a house can slide in front of him: it counts what is seen now and at the end
    const s = Math.sin(p.heading), c = Math.cos(p.heading), { eye: a, then: b, world } = this
    const seen = (far: number): boolean => {
      const x = p.x + s * far, z = p.z + c * far
      return !world.between(x, 1.2, z, a[0], a[1], a[2], false) && !world.between(x, 1.2, z, b[0], b[1], b[2], false)
    }
    return seen(0) && !(seen(1.5) && seen(3) && seen(4.5))
  }

  private lookRound(p: Person, how: 'look' | 'aim'): void {
    p.doing = how; p.want = 0; p.rested = this.time
    // the simple ones stand on guard for a while, the clever ones do not stay longer than they must
    const calm = this.band.skill ? 1 : 2
    p.face = p.heading + this.rng.range(-1, 1); p.until = this.time + calm * (how === 'aim' ? this.rng.range(2, 3.5) : this.rng.range(2, 5))
  }

  private arrive(p: Person): void {
    const { rng } = this, now = this.time
    p.want = 0
    if (this.apart.delete(p.id)) { this.lookRound(p, 'look'); p.until = now + rng.range(14, 24); return }
    if (p.goal === SHADE) { p.doing = 'hide'; p.until = now + rng.range(8, 18) }
    else if (p.goal === MEET) { p.doing = 'meet'; p.face = Math.atan2(this.walks.x[p.goalIndex] - p.x, this.walks.z[p.goalIndex] - p.z); p.until = now + rng.range(12, 28) }
    else if (p.goal === COVER) { p.doing = 'cover'; p.until = now + rng.range(12, 24) }
    else if (p.goal === DOORWAY) {
      this.crowd.release(p)
      p.visible = false; p.doing = 'inside'; p.until = now + rng.range(7, 18)
    } else if (p.goal === CAR) {
      const ride = this.rides.find((r) => r.men.includes(p))
      if (ride && ride.car.mode !== 'wreck' && flat(ride.car.x - p.x, ride.car.z - p.z) < 5) { if (p === ride.men[0] && !ride.gate && WITH_DOOR.includes(ride.car.kind) && !ride.open) ride.gate = new AtDoor(this.crowd, p, ride.car, 'in'); else this.enter(p, ride.car) }
      else this.patrol(p)
    } else if (rng.chance(this.band.skill ? 0.5 : 0.95)) this.lookRound(p, 'look')
    else this.choose(p)
  }

  /** Nobody may stay out of sight for long: after 18 seconds he goes to where he can be seen. */
  private watch(p: Person): void {
    if (Math.floor(this.time * 10) % 10 !== p.id % 10) return
    // who lives like everybody has no reason to show himself: so for him it counts where the drone is now
    const seen = p.visible && (p.blends ? this.inSight(p.x, p.z) : this.views(p.x, p.z, p.y + 1.2, 2) > 0), old = this.hidden.get(p.id) ?? 0
    this.hidden.set(p.id, seen ? 0 : old + 1)
    if (this.runner.has(p) || p.doing === 'check') return
    if (seen) this.leaveCrowd(p)
    if (seen || old < 18 || p.goal === CAR) return
    if (p.doing === 'inside') { p.until = 0; return }
    const spot = this.walks.nearest(p.x, p.z, 90, (n) => this.walks.inside(n) && this.openness(n) >= 6 && (!p.blends || this.inSight(this.walks.x[n], this.walks.z[n])))
    if (spot >= 0 && !(p.doing === 'walk' && p.goal === PATROL && p.goalIndex === spot)) this.go(p, spot, PATROL)
  }

  /** Nor does anybody stay among people for long: after 12 seconds he goes to where it is emptier, and who has waited gets a clean shot. */
  private leaveCrowd(p: Person): void {
    const { walks } = this, others = (x: number, z: number, r: number): number => this.crowd.list.reduce((n, q) => n + (!q.armed && q.alive && q.visible && q.car < 0 && Math.abs(q.x - x) < r && Math.abs(q.z - z) < r ? 1 : 0), 0)
    const among = others(p.x, p.z, 7) ? (this.among.get(p.id) ?? 0) + 1 : 0
    this.among.set(p.id, among)
    // his companion is always there: after a while they go different ways
    if (p.mate >= 0) { if (among < 16) return; this.life.part(p) }
    // whoever walks beside him is let past: he stops and looks round
    if (among % 9 === 6 && p.doing === 'walk' && p.zebra < 0 && !p.road && this.crowd.list.every((q) => q.armed || !q.alive || !q.visible || q.car >= 0 || q.doing === 'walk' || flat(q.x - p.x, q.z - p.z) > 8)) { const long = this.rng.range(5, 8); if (p.blends) this.life.pause(p, long); else { this.lookRound(p, 'look'); p.until = this.time + long } return }
    // on his way out he does not think again
    if (among < 12 || p.goal === CAR || this.apart.has(p.id)) return
    let best = -1, few = Infinity
    const near = this.close(p.x, p.z, 80).filter((n) => flat(walks.x[n] - p.x, walks.z[n] - p.z) > 15 && this.openness(n) >= 5)
    for (let i = 0; i < 14 && near.length; i++) { const n = this.rng.pick(near), k = others(walks.x[n], walks.z[n], 22) * 12 + flat(walks.x[n] - p.x, walks.z[n] - p.z); if (k < few) { few = k; best = n } }
    if (best >= 0 && this.go(p, best, PATROL)) { this.among.set(p.id, 0); this.apart.add(p.id) }
  }

  /** Here the drone sees him, and goes on seeing him while a missile flies: whoever fires at a man at such a place hits him. */
  private sees = (x: number, z: number): boolean => this.inSight(x, z) && !this.world.between(x, 1.2, z, this.soon[0], this.soon[1], this.soon[2], true)
  /** He runs from house to house. */
  runs(p: Person): boolean { return this.runner.has(p) }

  /** Can the drone see this point now? */
  private inSight(x: number, z: number): boolean { return !this.world.between(x, 1.2, z, this.eye[0], this.eye[1], this.eye[2], true) }

  private takeCover(p: Person): void {
    const { walks } = this
    let best = -1, near = Infinity
    for (const n of this.close(p.x, p.z, 95)) {
      const d = flat(walks.x[n] - p.x, walks.z[n] - p.z)
      if (d < near && d > 4 && this.openness(n) >= 2 && !this.inSight(walks.x[n], walks.z[n])) { near = d; best = n }
    }
    if (best < 0 || !this.go(p, best, COVER)) this.patrol(p)
  }

  // ------------------------------------------------------------------------------------------ in cars

  step(dt: number): void {
    this.time += dt
    for (const r of this.rides) { if (r.gate?.step(dt)) this.through(r, r.gate); if (r.car.mode === 'drive') this.ride(r) }
  }

  /** The driver stands beside his car now, or sits in it. */
  private through(r: Ride, { man: p, way }: AtDoor): void {
    r.gate = null
    if (!p.alive || r.car.mode === 'wreck') return
    if (way === 'in') this.enter(p, r.car); else this.patrol(p)
  }

  private ride(r: Ride): void {
    const { rng } = this, now = this.time, { car } = r, men = r.men.filter((p) => p.alive)
    if (Math.floor(now * 60) % 60 === 0) for (const p of men) if (p.car >= 0) this.hidden.set(p.id, p.visible && this.views(p.x, p.z, p.y + 1, 2) > 0 ? 0 : (this.hidden.get(p.id) ?? 0) + 1)
    if (!men.length) { this.traffic.hurdles.splice(0, this.traffic.hurdles.length, ...this.traffic.hurdles.filter((h) => h !== car)); car.halt = Math.min(car.halt, now); car.keen = 1.1; return }
    if (r.gate) { car.halt = now + 1; return }
    if (r.out) {
      if (now > r.back) for (const p of men) if (p.car < 0 && p.goal !== CAR) this.callBack(p, car)
      const back = men.filter((p) => p.car === car.id)
      // who is back first is not hidden until the last one comes
      if (back.length && !r.open) this.lean(r, back)
      if (back.length === men.length) this.driveOn(r)
      else { car.halt = now + 1; if (now > r.back + 45) { r.men = men.filter((p) => p.car === car.id); this.driveOn(r) } }
      return
    }
    if (!r.open) this.lean(r, men)
    // now and then it stops at the side of the street; from cars like any other the men get out
    if (now > r.stop && r.until < now && (r.open || this.inArea(car.lane))) {
      const w = this.traffic.lanes.ways[car.lane]
      if (w.kind !== 'lane' || w.length < 45 || car.s < 14 || car.s > w.length - 28 || w.zebras.some((z) => Math.abs(z.s - car.s) < 12) || car.speed > 14) return
      if (car.halt < now) { car.halt = now + 4; return }
      if (car.speed > 0.1) { car.halt = now + 1; return }
      this.traffic.hurdles.push(car)
      if (r.open || !this.getOut(r, men)) { car.halt = now + rng.range(8, 14); r.out = true; r.back = car.halt - 1 }
    }
  }

  private driveOn(r: Ride): void {
    const { hurdles } = this.traffic, i = hurdles.indexOf(r.car)
    if (i >= 0) hurdles.splice(i, 1)
    r.out = false; r.car.halt = this.time + (r.open ? 0.5 : 2); r.stop = this.time + this.rng.range(45, 90); r.next = this.time + this.rng.range(6, 14)
  }

  /** Every 10 to 15 seconds one of them leans out of a rear window with his rifle, in turns, and best where he can be seen. */
  private lean(r: Ride, men: Person[]): void {
    const { rng } = this, now = this.time, windows = this.places(r.car, 'window')
    if (r.until > 0) {
      if (now < r.until) return
      for (const p of men) { p.visible = false; p.place = -1 }
      // the more they are, the shorter the breaks: nobody stays inside for more than 40 seconds
      r.until = 0; r.next = now + rng.range(7, 11) * Math.min(1, 2 / men.length)
      return
    }
    if (now < r.next || !windows.length) return
    // who has been inside for longest is next
    const p = men.reduce((a, b) => ((this.hidden.get(b.id) ?? 0) > (this.hidden.get(a.id) ?? 0) ? b : a)), views = this.views(r.car.x, r.car.z, 1.6, 2)
    if (views < ((this.hidden.get(p.id) ?? 0) > 20 ? 1 : 4)) return
    p.place = windows[r.side++ % windows.length]; p.visible = true; p.clip = CLIP.leanWindow; p.phase = 0
    r.until = now + rng.range(3.5, 6)
  }

  /** They get out, walk a little, and come back. */
  private getOut(r: Ride, men: Person[]): boolean {
    const { rng, walks } = this, { car } = r, s = Math.sin(car.heading), k = Math.cos(car.heading), right = car.width / 2 + 0.45
    const x = car.x - k * right, z = car.z + s * right, start = walks.nearest(x, z, 16)
    if (start < 0) return false
    const goals = this.close(x, z, 60).filter((n) => flat(walks.x[n] - x, walks.z[n] - z) > 18 && this.openness(n) >= 6)
    if (!goals.length) return false
    const goal = rng.pick(goals)
    men.forEach((p, i) => {
      this.life.leaveCar(p, x - s * (i * 1.3 - 0.4), z - k * (i * 1.3 - 0.4))
      // the driver gets out on his own side, and one sees how
      if (p === r.men[0] && WITH_DOOR.includes(car.kind)) { r.gate = new AtDoor(this.crowd, p, car, 'out'); return }
      p.side = 0.2 + i * 0.7
      if (!this.go(p, goal, PATROL)) this.patrol(p)
    })
    car.people = car.people.filter((id) => !men.some((p) => p.id === id))
    r.out = true; r.back = this.time + rng.range(26, 45)
    return true
  }

  private callBack(p: Person, car: Car): void {
    const driver = this.rides.some((r) => r.men[0] === p) && WITH_DOOR.includes(car.kind), [x, z] = driver ? beside(car, 1.5, -0.4) : beside(car, -car.width / 2 - 0.5, 0)
    if (!this.go(p, this.walks.nearest(x, z, 16), CAR, x, z)) p.goal = PATROL
  }

  // ------------------------------------------------------------------------------------------ after an explosion

  fright(x: number, z: number): void {
    const { rng } = this
    for (const p of this.men) {
      const d = flat(p.x - x, p.z - z)
      if (!p.alive || p.car >= 0 || !p.visible || d > 150 || p.blends || p.held || this.runner.has(p)) continue
      if (this.band.skill) this.takeCover(p)
      else if (p.doing === 'walk') { this.lookRound(p, 'look'); p.face = Math.atan2(x - p.x, z - p.z); p.until = this.time + rng.range(2, 4) }
    }
    if (this.band.skill) for (const r of this.rides) if (flat(r.car.x - x, r.car.z - z) < 150) { r.car.halt = Math.min(r.car.halt, this.time); r.car.keen = 1.2; r.stop = this.time + rng.range(40, 60) }
  }
}
