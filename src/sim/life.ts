import { type Crowd, type Person, PROP } from './crowd.ts'
import { flat, insidePolygon, type Rng } from './math.ts'
import type { Car, Traffic } from './traffic.ts'
import { KIND } from './traffic.ts'
import type { Walks } from './walks.ts'
import type { World } from './world.ts'

/** What a person is on his way to. */
const STROLL = 0, DOOR = 1, BENCH = 2, BUS = 3, SPOT = 4, CAR = 5, TALK = 6
interface Door { x: number; z: number; heading: number; node: number }
interface Bench { x: number; z: number; heading: number; node: number; taken: [number, number] }
interface Spot { x: number; z: number; node: number; beach: boolean }
type Spotted = { x: number; z: number }

export interface Mood {
  people: number
  /** share of people who carry something that looks like a weapon at first sight */
  alike: number
  /** share of people with a long bag like the one in which somebody else hides a rifle */
  bags?: number
  /** 0 .. 1: how much life gathers at a few busy places */
  gathered: number
  night: boolean
  /** where the level is played: most busy places are round it */
  at?: readonly [x: number, z: number]
}

/** Things that can be taken for a weapon, and how often each is seen; board and chair only near the beach. */
const ALIKE: [number, number][] = [
  [PROP.umbrella, 3], [PROP.umbrellaClosed, 3], [PROP.guitarCase, 2], [PROP.broom, 3], [PROP.tube, 3], [PROP.surfboard, 5], [PROP.beachChair, 4],
]
const BULKY = new Set([PROP.guitarCase, PROP.broom, PROP.tube, PROP.surfboard, PROP.beachChair, PROP.umbrella, PROP.rifleLeg])

/** What ordinary people do: they go places, sit, talk, wait for the bus, come and go through doors and by car, and run when something explodes. */
export class Life {
  readonly doors: Door[] = []
  readonly benches: Bench[] = []
  readonly spots: Spot[] = []
  readonly stops: { x: number; z: number; heading: number; node: number }[] = []
  /** busy places, and which nodes, doors, benches, bus stops and squares lie around each */
  readonly hearts: { x: number; z: number; nodes: number[]; near: Map<readonly Spotted[], number[]> }[] = []

  private crowd: Crowd; private walks: Walks; private world: World; private traffic: Traffic; private rng: Rng
  private mood: Mood = { people: 0, alike: 0, gathered: 0, night: false }
  private time = 0
  private change = 3
  /** people in a car that waits to leave its bay or has just come into one */
  private moving: { car: Car; at: number; until: number; out: boolean }[] = []
  private beachSide = -Infinity

  constructor(crowd: Crowd, traffic: Traffic, walks: Walks, world: World, rng: Rng) {
    this.crowd = crowd; this.traffic = traffic; this.walks = walks; this.world = world; this.rng = rng
    const { city } = world, inside = (x: number, z: number) => Math.abs(x) < world.half - 4 && Math.abs(z) < world.half - 4
    const reach = (x: number, z: number, far: number) => walks.nearest(x, z, far, (n) => inside(walks.x[n], walks.z[n]) && this.open(walks.x[n], walks.z[n], x, z))
    for (const [x, z, heading] of city.entrances) {
      if (!inside(x, z)) continue
      const ox = x + Math.sin(heading) * 0.5, oz = z + Math.cos(heading) * 0.5, node = reach(ox, oz, 12)
      if (node >= 0) this.doors.push({ x: ox, z: oz, heading, node })
    }
    for (const [name, x, z, heading] of city.props) {
      if (!inside(x, z)) continue
      if (name === 'bench') { const node = reach(x + Math.sin(heading) * 0.8, z + Math.cos(heading) * 0.8, 15); if (node >= 0) this.benches.push({ x, z, heading, node, taken: [-1, -1] }) }
      if (name === 'bus_stop') { const node = walks.nearest(x, z, 15); if (node >= 0) this.stops.push({ x, z, heading, node }) }
    }
    for (const a of city.areas) {
      if (!['plaza', 'park', 'market', 'beach', 'playground'].includes(a.kind)) continue
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
      for (let i = 0; i < a.p.length; i += 2) { x0 = Math.min(x0, a.p[i]); x1 = Math.max(x1, a.p[i]); z0 = Math.min(z0, a.p[i + 1]); z1 = Math.max(z1, a.p[i + 1]) }
      const beach = a.kind === 'beach', many = Math.min(beach ? 60 : 10, Math.max(2, ((x1 - x0) * (z1 - z0)) / 400))
      if (beach) this.beachSide = Math.max(this.beachSide, x1)
      for (let tries = 0, got = 0; tries < many * 6 && got < many; tries++) {
        const x = rng.range(x0, x1), z = rng.range(z0, z1), layer = world.ground.layer(x, z)
        if (!inside(x, z) || !insidePolygon(a.p, x, z) || world.insideBuilding(x, z) >= 0 || layer === 'water' || layer === 'asphalt') continue
        const node = reach(x, z, beach ? 75 : 30)
        if (node < 0) continue
        this.spots.push({ x, z, node, beach }); got++
      }
    }
  }

  /** Can one walk straight from a to b: no wall, no street, no water between them. */
  private open(ax: number, az: number, bx: number, bz: number): boolean {
    if (this.world.between(ax, 0.9, az, bx, 0.9, bz, false)) return false
    const n = Math.ceil(flat(bx - ax, bz - az) / 2)
    for (let i = 1; i < n; i++) {
      const layer = this.world.ground.layer(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n)
      if (layer === 'asphalt' || layer === 'water' || layer === 'parking') return false
    }
    return true
  }

  // ------------------------------------------------------------------------------------------ the start

  populate(mood: Mood): void {
    this.mood = mood
    const { rng, crowd, walks } = this
    // busy places: squares, the beach, streets with many doors
    const wanted = mood.gathered > 0.7 ? 4 : 5
    for (let tries = 0; tries < 400 && this.hearts.length < wanted; tries++) {
      const spot = this.spots.length && rng.chance(0.6) ? rng.pick(this.spots) : null
      const [x, z] = spot ? [walks.x[spot.node], walks.z[spot.node]] : (() => { const n = rng.pick(walks.main); return [walks.x[n], walks.z[n]] })()
      if (mood.at && this.hearts.length < 3 && tries < 300 && flat(x - mood.at[0], z - mood.at[1]) > 230) continue
      if (this.hearts.some((h) => flat(h.x - x, h.z - z) < (mood.at ? 130 : 170)) || walks.near(x, z, 60).length < 8) continue
      const size = 26 + 80 * (1 - mood.gathered), edge = this.world.half - 3
      const around = (list: readonly Spotted[]): [readonly Spotted[], number[]] => [list, list.map((_, i) => i).filter((i) => flat(list[i].x - x, list[i].z - z) < size + 18)]
      this.hearts.push({
        x, z, nodes: walks.near(x, z, size).filter((n) => Math.abs(walks.x[n]) < edge && Math.abs(walks.z[n]) < edge),
        near: new Map([around(this.doors), around(this.benches), around(this.stops), around(this.spots)]),
      })
    }
    while (crowd.list.length < mood.people) {
      const home = this.hearts.length && rng.chance(0.35 + 0.6 * mood.gathered) ? rng.int(this.hearts.length) : -1, node = this.somewhere(home)
      const x = walks.x[node], z = walks.z[node], p = this.create(x, z, home), left = mood.people - crowd.list.length, r = rng.next()
      if (r < 0.13 && left >= 2 && this.calm(x, z)) {
        // people who already stand and talk
        const more = rng.chance(0.35) ? 2 : 1, group = [p]
        for (let i = 0; i < more; i++) group.push(this.create(x + rng.range(-1, 1), z + rng.range(-1, 1), home))
        this.gather(group, x, z, rng.range(8, 70))
        for (const g of group) { g.x = g.endX; g.z = g.endZ; g.heading = g.face }
        continue
      }
      if (r < 0.21 && !mood.night && !BULKY.has(p.prop) && this.sitDown(p)) continue
      if (r < 0.31) { this.goInside(p); p.until = rng.range(0, 50); continue }
      if (r < 0.37 && this.calm(x, z)) { this.pause(p, rng.range(3, 25)); continue }
      if (r < 0.55 && left >= 1) this.pair(p, this.create(x + 0.7, z, home))
      this.choose(p)
      this.along(p)
      const m = crowd.list[p.mate]
      if (m) { m.x = p.x + 0.4; m.z = p.z + 0.4; m.heading = p.heading; m.leg = p.leg; this.copyLeg(p, m) }
    }
  }

  /** Somebody waits at a bus stop near him, among others; false when there is none. */
  atStop(p: Person): boolean {
    let index = -1, near = 260
    this.stops.forEach((s, i) => { const d = flat(s.x - p.x, s.z - p.z); if (d < near && this.traffic.lanes.stops.some((o) => flat(o.x - s.x, o.z - s.z) < 3) && this.world.ground.layer(s.x + Math.sin(s.heading), s.z + Math.cos(s.heading)) !== 'asphalt') { near = d; index = i } })
    if (index < 0) return false
    const s = this.stops[index], k = Math.cos(s.heading), n = Math.sin(s.heading)
    // the bus comes soon, and everybody but one gets in
    for (const metres of [150, 120, 175, 95, 200]) if (this.traffic.sendBus(s.x, s.z, metres)) break
    const others = Array.from({ length: 2 + this.rng.int(2) }, () => this.create(s.x, s.z, p.home))
    // side by side, a step apart, one behind the other now and then
    ;[p, ...others].forEach((q, i, all) => {
      const along = (i - (all.length - 1) / 2) * 0.95, ahead = 0.9 + this.rng.range(0, 0.7)
      q.x = s.x + k * along + n * ahead; q.z = s.z - n * along + k * ahead; q.y = this.world.ground.height(q.x, q.z); q.heading = q.face = s.heading + this.rng.range(-0.5, 0.5)
      q.goal = BUS; q.goalIndex = index; q.want = 0; q.doing = !BULKY.has(q.prop) && this.rng.chance(0.4) ? 'phone' : 'stand'; q.until = this.time + this.rng.range(25, 70); q.path = []; q.leg = 0
    })
    return true
  }

  /** People in the streets around the square. They only come and go, so that the city does not end at the edge of the mission. */
  around(people: number): void {
    const { rng, walks } = this
    for (let i = 0; i < people && walks.outer.length; i++) {
      const node = rng.pick(walks.outer), p = this.create(walks.x[node], walks.z[node], -1)
      p.outer = true
      if (rng.chance(0.12) && this.calm(p.x, p.z)) { this.pause(p, rng.range(3, 25)); continue }
      this.choose(p)
      this.along(p)
    }
  }

  /** A place in the outer streets, a few minutes from here, that can be reached. */
  private stroll(p: Person, from: number): number {
    const { rng, walks } = this
    for (let i = 0; i < 200; i++) { const n = rng.pick(walks.outer), d = flat(walks.x[n] - p.x, walks.z[n] - p.z); if (d > 40 && d < 300 && walks.piece[n] === walks.piece[from]) return n }
    return -1
  }

  /** A place where one can stand and talk: no street within two steps. */
  private calm(x: number, z: number): boolean {
    for (const [a, b] of [[0, 0], [1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]]) if (this.world.ground.layer(x + a, z + b) === 'asphalt') return false
    return true
  }

  private copyLeg(p: Person, m: Person): void { m.ax = p.ax; m.az = p.az; m.bx = p.bx; m.bz = p.bz; m.kind = p.kind }

  /** Puts somebody who has just got a route somewhere into the middle of it. */
  private along(p: Person): void {
    if (p.path.length < 3) return
    const { walks, rng } = this, k = 1 + rng.int(p.path.length - 2), a = p.path[k - 1], b = p.path[k], kind = walks.edges[walks.edge(a, b)]?.kind ?? 0
    if (kind === 1) return
    const u = rng.next()
    p.ax = walks.x[a]; p.az = walks.z[a]; p.bx = walks.x[b]; p.bz = walks.z[b]; p.kind = kind; p.leg = k
    p.x = p.ax + (p.bx - p.ax) * u; p.z = p.az + (p.bz - p.az) * u
    p.heading = Math.atan2(p.bx - p.ax, p.bz - p.az); p.speed = p.comfort
  }

  /** A place in the network: around a busy place, or anywhere (-1). */
  somewhere(home = this.hearts.length ? this.rng.int(this.hearts.length) : -1): number {
    const nodes = this.hearts[home]?.nodes
    return this.rng.pick(nodes?.length ? nodes : this.walks.main)
  }

  create(x: number, z: number, home: number): Person {
    const { rng } = this, p = this.crowd.add(x, z, false)
    p.home = home
    const beach = x < this.beachSide + 90
    if (rng.chance(this.mood.alike)) {
      const [prop] = ALIKE[rng.weighted(ALIKE.map(([kind, often]) => (kind === PROP.surfboard || kind === PROP.beachChair ? (beach ? often : 0) : often)))]
      p.prop = this.mood.night && prop === PROP.umbrella ? PROP.umbrellaClosed : prop
    } else if (rng.chance(this.mood.bags ?? 0)) p.prop = PROP.longBag
    else if (rng.chance(0.24)) p.prop = rng.chance(0.5) ? PROP.shoppingBags : PROP.backpack
    return p
  }

  /** Two who walk side by side. */
  pair(a: Person, b: Person): void {
    a.mate = b.id; b.mate = a.id
    a.side = 0.95; b.side = 0.15
    a.comfort = b.comfort = Math.min(a.comfort, b.comfort)
    if (BULKY.has(b.prop)) b.prop = 0
  }

  part(p: Person): void {
    const m = this.crowd.list[p.mate]
    if (m) m.mate = -1
    p.mate = -1
  }

  // ------------------------------------------------------------------------------------------ plans

  /** The next thing to do, and the way there. */
  choose(p: Person): void {
    const { rng, mood, walks } = this, night = mood.night, free = !BULKY.has(p.prop)
    const start = this.nodeOf(p)
    if (start < 0) { this.pause(p, 5); return }
    for (let tries = 0; tries < 4; tries++) {
      const goal = p.outer ? STROLL : rng.weighted([22, 34, free && !night ? 12 : 0, night ? 3 : 7, 17 + 25 * mood.gathered, 0])
      let node = -1, x: number | undefined, z: number | undefined, index = -1
      if (goal === STROLL) node = p.outer ? this.stroll(p, start) : this.somewhere(p.home >= 0 && rng.chance(0.85) ? p.home : -1)
      else if (goal === DOOR) { index = this.search(this.doors, p); if (index >= 0) { const d = this.doors[index]; node = d.node; x = d.x; z = d.z } }
      else if (goal === BENCH) {
        index = this.search(this.benches, p)
        const b = this.benches[index]
        if (b && b.taken.includes(-1)) { node = b.node; const seat = this.seat(b, b.taken[0] < 0 ? 0 : 1); [x, z] = [seat.x + Math.sin(b.heading) * 0.45, seat.z + Math.cos(b.heading) * 0.45] } else index = -1
      } else if (goal === BUS) {
        index = this.search(this.stops, p)
        const s = this.stops[index]
        if (s) { node = s.node; x = s.x + Math.sin(s.heading) * rng.range(0.6, 1.6) + Math.cos(s.heading) * rng.range(-1.8, 1.8); z = s.z + Math.cos(s.heading) * rng.range(0.6, 1.6) - Math.sin(s.heading) * rng.range(-1.8, 1.8) }
        if (s && (!this.open(walks.x[node], walks.z[node], x!, z!) || this.world.ground.layer(x!, z!) === 'asphalt')) { x = undefined; z = undefined }
      } else if (goal === SPOT) { index = this.search(this.spots, p); const s = this.spots[index]; if (s) { node = s.node; x = s.x; z = s.z } }
      if (node < 0 || flat(walks.x[node] - p.x, walks.z[node] - p.z) > 420) continue
      const path = walks.path(start, node, p.id * 7 + tries)
      if (!path || (path.length < 2 && x === undefined)) continue
      p.goal = goal; p.goalIndex = index; p.doing = 'walk'
      this.crowd.route(p, path, x, z)
      const m = this.crowd.list[p.mate]
      if (m) { m.goal = goal; m.goalIndex = index; m.doing = 'walk'; this.crowd.route(m, path, x, z) }
      return
    }
    this.pause(p, rng.range(4, 10))
  }

  /** The node from which a person can start: near, and nothing between. */
  nodeOf(p: Person): number {
    for (const reach of [6, 20, 60]) {
      const n = this.walks.nearest(p.x, p.z, reach, (m) => !this.world.between(p.x, 0.9, p.z, this.walks.x[m], 0.9, this.walks.z[m], false), p.outer)
      if (n >= 0) return n
    }
    return this.walks.nearest(p.x, p.z, 80, undefined, p.outer)
  }

  /** One of several places tried at random: not too far, not the one next to him. */
  private search(list: readonly { x: number; z: number }[], p: Person): number {
    let best = -1, liking = Infinity
    if (!list.length) return -1
    const own = this.hearts[p.home]?.near.get(list)
    if (own?.length && this.rng.chance(0.85)) return this.rng.pick(own)
    for (let i = 0; i < 14; i++) {
      const k = this.rng.int(list.length), d = flat(list[k].x - p.x, list[k].z - p.z), l = Math.abs(d - 110) + this.rng.range(0, 60)
      if (d > 15 && l < liking) { liking = l; best = k }
    }
    return best
  }

  private seat(b: Bench, i: number): { x: number; z: number } {
    const k = i ? 0.42 : -0.42
    return { x: b.x + Math.cos(b.heading) * k, z: b.z - Math.sin(b.heading) * k }
  }

  private sitDown(p: Person): boolean {
    const k = this.search(this.benches, p)
    if (k < 0 || !this.sit(p, k)) return false
    p.x = p.endX; p.z = p.endZ; p.heading = p.face
    return true
  }

  private sit(p: Person, bench: number): boolean {
    const b = this.benches[bench], i = b.taken.indexOf(-1)
    if (i < 0) return false
    b.taken[i] = p.id
    const s = this.seat(b, i)
    this.crowd.release(p)
    p.end = true; p.endX = s.x; p.endZ = s.z; p.face = b.heading; p.goal = BENCH; p.goalIndex = bench
    p.doing = 'sit'; p.until = this.time + this.rng.range(15, 90)
    return true
  }

  private standUp(p: Person): void {
    const b = this.benches[p.goalIndex]
    if (p.doing !== 'sit' || !b) return
    const i = b.taken.indexOf(p.id)
    if (i >= 0) b.taken[i] = -1
  }

  /** Stands for a while: looks around, or at the phone. */
  pause(p: Person, seconds: number): void {
    p.doing = !BULKY.has(p.prop) && this.rng.chance(0.6) ? 'phone' : 'stand'
    p.want = 0; p.face = p.heading + this.rng.range(-1, 1); p.until = this.time + seconds; p.rested = this.time
  }

  private goInside(p: Person): void {
    this.crowd.release(p)
    if (p.goal !== DOOR) p.goalIndex = this.search(this.doors, p)
    const d = this.doors[p.goalIndex]
    if (!d) { this.pause(p, 10); return }
    p.x = d.x; p.z = d.z; p.heading = d.heading; p.goal = DOOR
    p.visible = false; p.doing = 'inside'; p.until = this.time + this.rng.range(12, 80)
  }

  private comeOut(p: Person): void {
    const d = this.doors[p.goalIndex]
    p.visible = true; p.heading = d.heading; p.x = d.x; p.z = d.z; p.y = this.world.ground.height(d.x, d.z)
    this.choose(p)
  }

  /** Everybody of the group gets a place in a small circle, facing the others. */
  private gather(group: Person[], x: number, z: number, seconds: number): void {
    const turnBy = this.rng.range(0, 6.28), r = group.length > 2 ? 0.72 : 0.55, until = this.time + seconds
    group.forEach((p, i) => {
      const a = turnBy + (i / group.length) * Math.PI * 2
      this.crowd.release(p)
      p.mate = -1; p.doing = 'talk'; p.until = until + this.rng.range(0, 1.5); p.goal = TALK; p.goalIndex = i; p.circle = group.length; p.speaks = Math.floor(seconds / 8) % group.length === i
      p.end = true; p.endX = x + Math.sin(a) * r; p.endZ = z + Math.cos(a) * r
      p.face = a + Math.PI; p.rested = until
    })
  }

  // ------------------------------------------------------------------------------------------ ten times a second

  think(p: Person): void {
    const { crowd, rng } = this, now = this.time
    switch (p.doing) {
      case 'walk': {
        const m = crowd.list[p.mate]
        let pace = p.comfort
        if (m) {
          if (m.doing !== 'walk' || !m.alive) this.part(p)
          else {
            const ahead = (m.x - p.x) * Math.sin(p.heading) + (m.z - p.z) * Math.cos(p.heading)
            pace *= 1 + Math.max(-0.4, Math.min(0.4, ahead * 0.5))
          }
        }
        if (crowd.follow(p, pace, !!m?.crossing && p.zebra === m.zebra)) this.arrive(p)
        else if (p.stuck > 12) this.choose(p)
        else if (p.kind !== 1 && p.zebra < 0 && !p.road && now - p.rested > 40 && !m && rng.chance(0.004)) {
          if (rng.chance(0.3)) this.pause(p, rng.range(6, 22))
          else this.greet(p)
        }
        break
      }
      case 'talk': {
        const d = flat(p.endX - p.x, p.endZ - p.z)
        p.tx = p.endX; p.tz = p.endZ
        p.want = d > 0.25 && p.stuck < 2 ? Math.min(0.9, 0.3 + d) : 0
        // the word goes round every eight seconds; the end of the talk is the same for all of them, so they agree whose turn it is
        p.speaks = Math.floor(Math.max(0, p.rested - now) / 8) % p.circle === p.goalIndex
        if (now > p.until || p.stuck > 12) this.choose(p)
        break
      }
      case 'stand': case 'phone': case 'sit':
        if (p.road && p.stuck > 12) this.choose(p) // in the way of a car
        else if (now < p.until) { if (p.doing === 'stand' && rng.chance(0.02)) p.face = p.heading + rng.range(-1.2, 1.2) } else if (p.goal === BUS && p.goalIndex >= 0 && now < p.until + 45) p.until = now + 5
        else { this.standUp(p); p.goalIndex = -1; this.choose(p) }
        break
      case 'inside': if (now > p.until) this.comeOut(p); break
      case 'flee': this.flee(p); break
    }
  }

  /** Two who meet stop and talk, and sometimes somebody joins two who stand there already. */
  private greet(p: Person): void {
    let other: Person | null = null, near = 3
    const talking: Person[] = []
    this.crowd.around(p.x, p.z, 3.5, (o, d) => {
      if (o === p || o.armed) return
      if (o.doing === 'talk' && o.until - this.time > 5) talking.push(o)
      else if (o.doing === 'walk' && o.kind !== 1 && o.zebra < 0 && o.mate < 0 && d < near && this.time - o.rested > 20) { other = o; near = d }
    })
    if (talking.length === 2) this.gather([...talking, p], (talking[0].endX + talking[1].endX) / 2, (talking[0].endZ + talking[1].endZ) / 2, this.rng.range(12, 40))
    else if (other) {
      const o = other as Person, x = (p.x + o.x) / 2, z = (p.z + o.z) / 2
      if (this.calm(x, z)) this.gather([p, o], x, z, this.rng.range(10, 45))
    }
  }

  private arrive(p: Person): void {
    const { rng } = this
    if (p.goal === DOOR) this.goInside(p)
    else if (p.goal === BENCH) { if (!this.sit(p, p.goalIndex)) this.choose(p) }
    else if (p.goal === BUS) { p.doing = rng.chance(0.4) ? 'phone' : 'stand'; p.want = 0; p.until = this.time + rng.range(20, 70); p.face = (this.stops[p.goalIndex]?.heading ?? p.heading) + rng.range(-0.6, 0.6) }
    else if (p.goal === CAR) this.board(p)
    else if (p.goal === SPOT) this.pause(p, rng.range(5, 35))
    else if (rng.chance(0.3) && this.calm(p.x, p.z)) this.pause(p, rng.range(4, 15))
    else this.choose(p)
  }

  // ------------------------------------------------------------------------------------------ cars and buses

  /** Everything that is not one person's thought: buses at their stops, cars that come and go. */
  step(dt: number): void {
    this.time += dt
    const { traffic, rng, crowd } = this
    for (const c of traffic.arrived.splice(0)) if (!c.armed) this.moving.push({ car: c, at: this.time + rng.range(1.5, 4), until: 0, out: true })
    for (let i = this.moving.length - 1; i >= 0; i--) {
      const m = this.moving[i]
      if (this.time < m.at) continue
      if (m.car.mode === 'wreck') this.moving.splice(i, 1)
      else if (m.out) { this.getOut(m.car); this.moving.splice(i, 1) }
      else if (traffic.leave(m.car)) this.moving.splice(i, 1)
      else if (this.time > m.until) m.out = true // somebody has parked in front of him meanwhile: he gives up and walks
      else m.at = this.time + 0.5
    }
    for (const c of traffic.cars) if (c.kind === KIND.bus && c.waits && c.halt - this.time < 6 && c.halt - this.time > 6 - dt * 1.01) this.serveBus(c)
    if ((this.change -= dt) > 0) return
    this.change = rng.range(2, 6)
    if (!traffic.cars.length || !crowd.list.length) return
    const driving = traffic.cars.filter((c) => c.mode === 'drive' && !c.outer)
    if (driving.length >= traffic.wanted) {
      const free = driving.filter((c) => !c.armed && c.people.length)
      for (let k = 0; k < 6 && free.length; k++) if (traffic.park(rng.pick(free))) break
    } else {
      // somebody in the street decides to take the car
      for (let k = 0; k < 24; k++) {
        const p = rng.pick(crowd.list)
        if (p.armed || p.outer || !p.alive || p.doing !== 'walk' || p.mate >= 0 || p.crossing || p.goal === CAR) continue
        const car = this.nearCar(p)
        if (!car) continue
        const door = this.doorOf(car), node = this.walks.nearest(door.x, door.z, 14), start = this.nodeOf(p), path = node >= 0 && start >= 0 ? this.walks.path(start, node, p.id) : null
        if (!path) continue
        p.goal = CAR; p.goalIndex = car.id
        crowd.route(p, path, door.x, door.z)
        break
      }
    }
  }

  private nearCar(p: Person): Car | null {
    let best: Car | null = null, near = 90
    for (const c of this.traffic.cars) {
      const d = flat(c.x - p.x, c.z - p.z)
      if (c.mode !== 'parked' || c.armed || d > near || d < 8) continue
      const b = this.traffic.lanes.bays[c.bay]
      if (!b || b.lane < 0 || this.moving.some((m) => m.car === c) || !this.traffic.roomy(c.bay, c.length)) continue
      near = d; best = c
    }
    return best
  }

  /** The place beside a parked car where one gets in and out: on the side away from the street. */
  private doorOf(c: Car): { x: number; z: number } {
    const b = this.traffic.lanes.bays[c.bay], k = (c.width / 2 + 0.42) * (b && b.along && b.side < 0 ? -1 : 1)
    return { x: c.x - Math.cos(c.heading) * k + Math.sin(c.heading) * 0.3, z: c.z + Math.sin(c.heading) * k + Math.cos(c.heading) * 0.3 }
  }

  private board(p: Person): void {
    const c = this.traffic.cars[p.goalIndex]
    if (!c || c.mode !== 'parked' || flat(c.x - p.x, c.z - p.z) > c.length) { this.choose(p); return }
    this.crowd.release(p)
    p.visible = false; p.doing = 'ride'; p.car = c.id; p.place = -1
    c.people.push(p.id)
    this.moving.push({ car: c, at: this.time + this.rng.range(2, 5), until: this.time + 45, out: false })
  }

  private getOut(c: Car): void {
    const door = this.doorOf(c)
    // far outside there are no ways on foot, or a house stands before the nearest: then they stay in the car
    if (this.walks.nearest(door.x, door.z, 15, (m) => !this.world.between(door.x, 0.9, door.z, this.walks.x[m], 0.9, this.walks.z[m], false), true) < 0) return
    c.people.splice(0).forEach((id, i) => {
      const p = this.crowd.list[id]
      this.leaveCar(p, door.x - Math.sin(c.heading) * i * 0.8, door.z - Math.cos(c.heading) * i * 0.8)
      this.choose(p)
    })
  }

  leaveCar(p: Person, x: number, z: number): void {
    p.car = p.place = -1; p.visible = true; p.x = x; p.z = z; p.y = this.world.ground.height(x, z); p.speed = 0; p.doing = 'stand'
    // whoever has come out to the streets around the square stays there: from here his old ways lead through houses
    if (!p.armed) p.outer = Math.max(Math.abs(x), Math.abs(z)) > this.world.half
  }

  /** The doors of the bus are open: some get out, those who wait get in. */
  private serveBus(c: Car): void {
    const { rng, crowd } = this, s = Math.sin(c.heading), k = Math.cos(c.heading), right = c.width / 2 + 0.6
    const x = c.x + s * 3.4 - k * right, z = c.z + k * 3.4 + s * right
    const inside = c.people.filter((id) => crowd.list[id].alive), leaving = inside.length > 4 ? 1 + rng.int(3) : rng.int(2)
    crowd.around(x, z, 11, (p) => {
      if (p.armed || p.goal !== BUS || p.doing === 'walk' || c.people.length > 14) return
      crowd.release(p)
      p.visible = false; p.doing = 'ride'; p.car = c.id; p.place = -1; p.goalIndex = -1
      c.people.push(p.id)
    })
    for (let i = 0; i < leaving && i < inside.length; i++) {
      const p = crowd.list[inside[i]]
      c.people.splice(c.people.indexOf(p.id), 1)
      this.leaveCar(p, x - s * i * 0.9, z - k * i * 0.9)
      this.choose(p)
    }
  }

  // ------------------------------------------------------------------------------------------ fear

  /** An explosion: who is near runs, who is further away stops and looks. */
  fright(x: number, z: number): void {
    const { rng } = this
    for (const p of this.crowd.list) {
      if (!p.alive || !p.visible || p.car >= 0 || (p.armed && !p.blends)) continue
      const d = flat(p.x - x, p.z - z)
      if (d > 150) continue
      this.standUp(p)
      this.part(p)
      if (d > 85 && rng.chance(0.6)) { this.crowd.release(p); p.doing = 'stand'; p.goalIndex = -1; p.want = 0; p.face = Math.atan2(x - p.x, z - p.z); p.until = this.time + rng.range(3, 8); continue }
      this.runFrom(p, x, z)
      p.doing = 'flee'; p.goalIndex = -1
      // a moment passes before the legs understand
      p.goal = this.time + d / 340 + rng.range(0.15, 0.9); p.until = this.time + rng.range(8, 20)
    }
  }

  private runFrom(p: Person, x: number, z: number): void {
    const { rng, walks } = this, d = flat(p.x - x, p.z - z) || 1, ux = (p.x - x) / d, uz = (p.z - z) / d
    let path: number[] | null = null
    const start = walks.nearest(p.x + ux * 4, p.z + uz * 4, 40, (n) => !this.world.between(p.x, 0.9, p.z, walks.x[n], 0.9, walks.z[n], false))
    for (let tries = 0; tries < 6 && start >= 0; tries++) {
      const a = rng.range(-0.9, 0.9), far = rng.range(50, 110), gx = p.x + (ux * Math.cos(a) - uz * Math.sin(a)) * far, gz = p.z + (uz * Math.cos(a) + ux * Math.sin(a)) * far
      const goal = walks.nearest(gx, gz, 40)
      if (goal < 0 || goal === start || flat(walks.x[goal] - x, walks.z[goal] - z) < d) continue
      path = walks.path(start, goal, p.id + tries)
      if (path && walks.x.length) break
    }
    this.crowd.route(p, path ?? (start >= 0 ? [start] : []))
  }

  private flee(p: Person): void {
    const now = this.time
    if (now < p.goal) { p.want = 0; return }
    const calm = now > p.until, done = this.crowd.follow(p, calm ? p.comfort * 1.15 : 2.6 + p.seed * 1.1, !calm)
    if (!done) return
    p.goal = STROLL
    if (this.rng.chance(0.6)) { p.doing = 'stand'; p.want = 0; p.face = p.heading + Math.PI; p.until = now + this.rng.range(2, 9) } else this.choose(p)
  }
}
