import { CARRIED, CLIPS, type Clip, type WalkKind } from '../contracts.ts'
import { clamp, ease, flat, type Rng, turn } from './math.ts'
import type { Sizes } from './sizes.ts'
import { checks, shows } from './shows.ts'
import { FAR, type Traffic } from './traffic.ts'
import type { Walks } from './walks.ts'
import type { World } from './world.ts'

export const CLIP = Object.fromEntries(CLIPS.map((name, i) => [name, i])) as Record<Clip, number>
const STANDS = [CLIP.idle, CLIP.idle2, CLIP.idleShift, CLIP.idlePockets, CLIP.idleFolded]
/** the two with grey hair (public/people/people.json), and the speed under which somebody walks like an old man, m/s */
const OLD = new Set([4, 7]), SLOW = 0.85
export const PROP = Object.fromEntries(CARRIED.map((name, i) => [name, i])) as Record<(typeof CARRIED)[number], number>

/** What a person is busy with. The last line belongs to armed men. */
export type Doing =
  | 'walk' | 'stand' | 'phone' | 'talk' | 'sit' | 'inside' | 'ride' | 'flee' | 'dead'
  | 'look' | 'aim' | 'hide' | 'cover' | 'meet' | 'wall' | 'check'

export interface Person {
  id: number
  x: number; y: number; z: number
  heading: number; speed: number
  seed: number; avatar: number; prop: number
  armed: boolean; alive: boolean
  /** an armed man who lives like everybody else, with his weapon hidden */
  blends: boolean
  /** false inside a building or behind the glass of a car */
  visible: boolean
  /** he gets into a car or out of it: then the car moves him */
  held: boolean
  clip: number; phase: number

  // moving: the point he steers to, how fast he wants to go (0: he stands), and what he turns to while standing
  tx: number; tz: number; want: number; face: number
  /** the way chosen for the next tenth of a second */
  way: number; pace: number
  /** a push out of someone or something he touches, m/s */
  sx: number; sz: number
  /** the height of the ground under him, and whether a wall is near: looked up ten times a second */
  floor: number; wall: boolean
  /** the speed he likes */
  comfort: number
  /** how far right of the middle of the way he keeps */
  side: number

  // the route: nodes, then perhaps one point beside the network. `leg` is what he walks to now, a → b the present piece
  path: number[]; leg: number
  end: boolean; endX: number; endZ: number
  ax: number; az: number; bx: number; bz: number; kind: WalkKind
  /** the crossing he waits at or walks over, and whether he is on it */
  zebra: number; crossing: boolean; waited: number
  /** stands or walks where cars drive */
  road: boolean

  doing: Doing
  until: number
  /** chosen goal; its meaning belongs to life.ts and armed.ts */
  goal: number; goalIndex: number
  /** the busy place he belongs to, -1: none */
  home: number
  /** how many stand in the circle of a talk; his place in it is goalIndex; and whether it is his turn */
  circle: number; speaks: boolean
  /** he lives in the streets around the square; and he is so far from where the player looks that every fourth step is enough */
  outer: boolean; slow: boolean
  /** walks beside this person */
  mate: number
  /** the car he is in or on, and his place there (-1: just inside) */
  car: number; place: number
  /** runs until this time: a car comes that does not stop */
  hurries: number
  /** counts seconds without getting anywhere */
  stuck: number
  /** time of the last talk or stop, so nobody does it all the time */
  rested: number
}

const CELL = 5
/** how far people look ahead for things to step around */
const LOOK = 5
/** directions they consider, as turns to the right, the straight one first */
const TURNS = [0, 0.18, -0.18, 0.38, -0.38, 0.65, -0.65, 1.0, -1.0, 1.4, -1.4]
const BODY = 0.27
/** people think ten times a second, in turns */
export const TURNS_A_ROUND = 6

/** Can one see his weapon at this moment, if one looks closely? In his hands always, hidden ones now and then. */
export function shown(p: Person): boolean {
  if (p.prop < PROP.rifleBag) return true
  if (p.clip === CLIP.check) return checks(p.phase) > 0.5
  if (p.clip === CLIP.run || p.clip === CLIP.sprint) return p.prop === PROP.rifleLeg
  return p.prop !== PROP.rifleBag && p.clip !== CLIP.sit && p.clip !== CLIP.hurry && shows(p.seed, p.phase) > 0.5
}

/** Everybody's body: where they are, how they walk, and how they step around each other, trees, lamps and cars. */
export class Crowd {
  readonly list: Person[] = []
  /** per crossing: who is on it, and how many wait at its ends */
  readonly walkers = new Map<number, Person[]>()
  readonly waiting = new Map<number, number>()
  /** people on the carriageway outside a crossing */
  readonly onRoad: Person[] = []

  readonly world: World
  readonly walks: Walks
  private sizes: Sizes
  private traffic!: Traffic
  private rng: Rng
  private half: number
  private cols: number
  private head: Int32Array
  private link: Int32Array
  // round things that stand still, per cell
  private things: Float64Array[] = []
  // what is in the way of the person who thinks now: position, velocity, how close is too close
  private ox = new Float64Array(64); private oz = new Float64Array(64); private ovx = new Float64Array(64); private ovz = new Float64Array(64); private or = new Float64Array(64)
  private found = 0

  /** Where somebody will be in so many seconds when he goes on along his way. Who stands stays. */
  later(p: Person, seconds: number, out: [x: number, z: number]): void {
    const { walks } = this
    let { x, z } = p, left = p.doing === 'walk' ? seconds * (p.want > 2 ? p.want : p.comfort) : 0
    for (let i = p.leg, n = p.path.length + (p.end ? 1 : 0); i < n && left > 0; i++) {
      const last = i === p.path.length, dx = (last ? p.endX : walks.x[p.path[i]]) - x, dz = (last ? p.endZ : walks.z[p.path[i]]) - z, d = flat(dx, dz), k = Math.min(1, left / (d || 1))
      x += dx * k; z += dz * k; left -= d
    }
    out[0] = x; out[1] = z
  }

  constructor(world: World, walks: Walks, sizes: Sizes, rng: Rng, capacity: number) {
    this.world = world; this.walks = walks; this.sizes = sizes; this.rng = rng
    this.half = world.wide + 40
    this.cols = Math.ceil((this.half * 2) / CELL)
    this.head = new Int32Array(this.cols * this.cols).fill(-1)
    this.link = new Int32Array(capacity)
    const cells: number[][] = []
    const put = (x: number, z: number, r: number) => { if (Math.max(Math.abs(x), Math.abs(z)) < this.half) (cells[this.cell(x, z)] ??= []).push(x, z, r) }
    for (let i = 0; i < world.trunks.length; i += 3) put(world.trunks[i], world.trunks[i + 1], world.trunks[i + 2])
    for (const [name, x, z, heading] of world.city.props) for (const [side, ahead, r] of BULKY[name] ?? []) {
      const s = Math.sin(heading), c = Math.cos(heading)
      put(x + c * side + s * ahead, z - s * side + c * ahead, r)
    }
    cells.forEach((c, i) => { this.things[i] = Float64Array.from(c) })
  }

  meetTraffic(traffic: Traffic): void { this.traffic = traffic }

  private cell(x: number, z: number): number {
    return clamp(Math.floor((z + this.half) / CELL), 0, this.cols - 1) * this.cols + clamp(Math.floor((x + this.half) / CELL), 0, this.cols - 1)
  }

  /** `geared`: rather a man with a chest rig than one who looks like everybody else. */
  add(x: number, z: number, armed: boolean, geared = false): Person {
    const { rng } = this, id = this.list.length, able = (want: (a: Sizes['avatars'][number]) => boolean) => this.sizes.avatars.map((a, i) => (want(a) ? i : -1)).filter((i) => i >= 0)
    let kinds = able((a) => (armed ? a.armed && a.geared === geared : !a.geared))
    if (!kinds.length) kinds = able((a) => a.armed || !armed)
    const p: Person = {
      id, x, y: this.world.ground.height(x, z), z, heading: rng.range(-3.1, 3.1), speed: 0, seed: rng.next(), avatar: rng.pick(kinds.length ? kinds : [0]), prop: 0,
      armed, alive: true, blends: false, visible: true, held: false, clip: CLIP.idle, phase: rng.range(0, 5),
      tx: x, tz: z, want: 0, face: NaN, way: 0, pace: 0, sx: 0, sz: 0, floor: 0, wall: true, comfort: armed ? rng.range(1.18, 1.4) : clamp(1.32 + (rng.next() + rng.next() + rng.next() - 1.5) * 0.36, 1, 1.6), side: rng.range(0.25, 0.75),
      path: [], leg: 0, end: false, endX: 0, endZ: 0, ax: x, az: z, bx: x, bz: z, kind: 0, zebra: -1, crossing: false, waited: 0, road: false,
      doing: 'stand', until: 0, goal: 0, goalIndex: -1, home: -1, circle: 1, speaks: false, outer: false, slow: false, mate: -1, car: -1, place: -1, hurries: 0, stuck: 0, rested: 0,
    }
    // half of those with grey hair take their time
    if (!armed && OLD.has(p.avatar) && p.seed < 0.5) p.comfort = 0.62 + p.seed * 0.36
    this.list.push(p)
    return p
  }

  // ------------------------------------------------------------------------------------------ who is near

  /** Puts everybody into the grid; x, z is where the player looks. */
  sort(x: number, z: number): void {
    this.head.fill(-1)
    this.onRoad.length = 0
    for (const p of this.list) {
      if (!p.visible || !p.alive || p.car >= 0) continue
      p.slow = !p.armed && Math.abs(p.x - x) + Math.abs(p.z - z) > FAR
      const c = this.cell(p.x, p.z)
      this.link[p.id] = this.head[c]; this.head[c] = p.id
      if (p.road && p.zebra < 0) this.onRoad.push(p)
    }
  }

  /** Calls `see` for everybody in the open within reach, except the dead. */
  around(x: number, z: number, reach: number, see: (p: Person, distance: number) => void): void {
    const c0 = clamp(Math.floor((x - reach + this.half) / CELL), 0, this.cols - 1), c1 = clamp(Math.floor((x + reach + this.half) / CELL), 0, this.cols - 1)
    const r0 = clamp(Math.floor((z - reach + this.half) / CELL), 0, this.cols - 1), r1 = clamp(Math.floor((z + reach + this.half) / CELL), 0, this.cols - 1)
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      for (let i = this.head[r * this.cols + c]; i >= 0; i = this.link[i]) {
        const p = this.list[i], d = flat(p.x - x, p.z - z)
        if (d <= reach) see(p, d)
      }
    }
  }

  // ------------------------------------------------------------------------------------------ the route

  /** Sends somebody along nodes and then, if given, straight to one more point. */
  route(p: Person, path: number[], x?: number, z?: number): void {
    this.leaveZebra(p)
    p.path = path; p.leg = 0; p.end = x !== undefined
    p.endX = x ?? 0; p.endZ = z ?? 0; p.stuck = 0
    const { walks } = this
    // already between the first two nodes: do not go back to the first
    if (path.length > 1) {
      const ax = walks.x[path[0]], az = walks.z[path[0]], ex = walks.x[path[1]] - ax, ez = walks.z[path[1]] - az, len = flat(ex, ez) || 1
      const along = ((p.x - ax) * ex + (p.z - az) * ez) / len, off = Math.abs((p.x - ax) * ez - (p.z - az) * ex) / len
      const edge = walks.edges[walks.edge(path[0], path[1])]
      if (edge && edge.kind !== 1 && along > 0 && along < len && off < 1.6) { p.leg = 1; p.ax = ax; p.az = az; this.aim(p); p.kind = edge.kind; return }
    }
    p.ax = p.x; p.az = p.z; p.kind = 2
    this.aim(p)
  }

  private aim(p: Person): void {
    if (p.leg < p.path.length) { p.bx = this.walks.x[p.path[p.leg]]; p.bz = this.walks.z[p.path[p.leg]] } else { p.bx = p.endX; p.bz = p.endZ }
  }

  private leaveZebra(p: Person): void {
    if (p.zebra < 0) return
    if (p.crossing) { const w = this.walkers.get(p.zebra)!; w.splice(w.indexOf(p), 1) } else this.waiting.set(p.zebra, (this.waiting.get(p.zebra) ?? 1) - 1)
    p.zebra = -1; p.crossing = false; p.waited = 0
  }

  /** The person stops being part of the traffic of the street: he goes in, gets in, or dies. */
  release(p: Person): void { this.leaveZebra(p); p.road = false; p.want = 0; p.speed = 0 }

  /**
   * One thought about the way. Sets the point to steer to and the wanted speed; true when the end is reached.
   * `hurry`: runs and does not wait for cars.
   */
  follow(p: Person, pace: number, hurry = false): boolean {
    const { walks } = this, legs = p.path.length + (p.end ? 1 : 0)
    if (p.leg >= legs) return true
    let ex = p.bx - p.ax, ez = p.bz - p.az, len = flat(ex, ez), along = len > 0 ? ((p.x - p.ax) * ex + (p.z - p.az) * ez) / len : 0
    const last = p.leg === legs - 1
    const close = flat(p.bx - p.x, p.bz - p.z)
    if (last && (close < 0.4 || (len - along < 0.3 && close < 1.6) || (close < 1.8 && p.stuck > 2))) { this.leaveZebra(p); p.leg = legs; p.want = 0; return true }
    let next: WalkKind = 2, edge = -1
    if (!last && p.leg + 1 < p.path.length) { edge = walks.edge(p.path[p.leg], p.path[p.leg + 1]); if (edge >= 0) next = walks.edges[edge].kind }
    let stop = false
    if (!last && next === 1 && len - along < 1.3) {
      // the kerb: wait for a gap, or for a car that stops
      if (p.zebra !== edge) { this.leaveZebra(p); p.zebra = edge; this.waiting.set(edge, (this.waiting.get(edge) ?? 0) + 1) }
      const time = walks.edges[edge].length / (pace * 1.1) + 0.6
      if (!hurry && this.traffic.gap(edge) < time) { stop = true; p.waited += 0.1 }
    }
    if (!stop && !last && len - along < (next === 1 ? 0.9 : Math.min(0.9, len * 0.5 + 0.1))) {
      // the next piece of the way
      const over = next === 1
      if (over) { this.waiting.set(edge, (this.waiting.get(edge) ?? 1) - 1); p.crossing = true; let w = this.walkers.get(edge); if (!w) this.walkers.set(edge, (w = [])); w.push(p) } else if (p.zebra >= 0) this.leaveZebra(p)
      p.ax = p.bx; p.az = p.bz; p.leg++; p.kind = next
      this.aim(p)
      ex = p.bx - p.ax; ez = p.bz - p.az; len = flat(ex, ez); along = len > 0 ? ((p.x - p.ax) * ex + (p.z - p.az) * ez) / len : 0
    }
    if (stop) {
      p.want = len - along < 0.55 ? 0 : 0.6
      const e = walks.edges[edge], far = walks.other(edge, p.path[p.leg])
      if (e) p.face = Math.atan2(walks.x[far] - p.x, walks.z[far] - p.z)
    } else if (p.hurries > this.traffic.time) p.want = 3.4
    else if (p.comfort < SLOW && pace < 2) p.want = Math.min(p.crossing ? pace * 1.2 : pace, p.comfort * 1.2) // who is slow does not hurry, over a street or to his companion; only fear makes him run
    else p.want = p.crossing ? Math.max(pace, 1.3) * 1.08 : pace
    // a point a little ahead on the way, to the right of its middle: corners become round by themselves
    const final = p.leg === legs - 1, ahead = stop ? len : Math.min(len, Math.max(along, -1) + 2.1), k = len > 0 ? 1 / len : 0
    const right = p.side * (final && p.end ? clamp((len - ahead) / 3, 0, 1) : 1) * (p.kind === 3 ? 2.2 : 1)
    p.tx = p.ax + ex * k * ahead - ez * k * right; p.tz = p.az + ez * k * ahead + ex * k * right
    if (final) p.want = Math.min(p.want, 0.35 + flat(p.bx - p.x, p.bz - p.z) * 1.1)
    return false
  }

  // ------------------------------------------------------------------------------------------ steps

  private note(x: number, z: number, vx: number, vz: number, r: number): void {
    const n = this.found
    if (n >= 64) return
    this.ox[n] = x; this.oz[n] = z; this.ovx[n] = vx; this.ovz[n] = vz; this.or[n] = r
    this.found++
  }

  /** Chooses the direction that leads closest to the goal without running into anybody, ten times a second. */
  steer(p: Person): void {
    p.sx = p.sz = 0
    const { ground } = this.world
    p.floor = p.doing === 'walk' ? ground.floor(p.x, p.z, p.kind === 1) : ground.height(p.x, p.z)
    p.wall = this.world.nearWall(p.x, p.z)
    this.found = 0
    const x = p.x, z = p.z, reach = p.want > 0 ? LOOK : 1
    const c0 = clamp(Math.floor((x - reach + this.half) / CELL), 0, this.cols - 1), c1 = clamp(Math.floor((x + reach + this.half) / CELL), 0, this.cols - 1)
    const r0 = clamp(Math.floor((z - reach + this.half) / CELL), 0, this.cols - 1), r1 = clamp(Math.floor((z + reach + this.half) / CELL), 0, this.cols - 1)
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const cell = r * this.cols + c
      for (let i = this.head[cell]; i >= 0; i = this.link[i]) {
        if (i === p.id) continue
        const o = this.list[i], dx = o.x - x, dz = o.z - z, d2 = dx * dx + dz * dz
        if (d2 > reach * reach) continue
        const near = i === p.mate || o.mate === p.id ? 0.5 : BODY * 2
        if (d2 < near * near) { const d = Math.sqrt(d2) || 0.01, push = ((near - d) / d) * 2.2; p.sx -= dx * push; p.sz -= dz * push }
        if (i !== p.mate && o.mate !== p.id) this.note(o.x, o.z, Math.sin(o.heading) * o.speed, Math.cos(o.heading) * o.speed, BODY * 2 + 0.06)
      }
      const t = this.things[cell]
      if (t) for (let i = 0; i < t.length; i += 3) {
        const dx = t[i] - x, dz = t[i + 1] - z, d = flat(dx, dz) || 0.01, near = t[i + 2] + BODY
        if (d > reach + near) continue
        if (d < near) { const push = ((near - d) / d) * 3; p.sx -= dx * push; p.sz -= dz * push }
        this.note(t[i], t[i + 1], 0, 0, near + 0.08)
      }
    }
    this.traffic.near(x, z, (car) => {
      const s = Math.sin(car.heading), c = Math.cos(car.heading), dx = x - car.x, dz = z - car.z
      const ahead = dx * s + dz * c, right = -dx * c + dz * s, l = car.length / 2 + BODY, w = car.width / 2 + BODY
      if (Math.abs(ahead) < l && Math.abs(right) < w) {
        // against the metal: out by the shorter way
        const a = l - Math.abs(ahead), b = w - Math.abs(right)
        if (a < b) { const k = Math.sign(ahead || 1) * a * 6; p.sx += s * k; p.sz += c * k } else { const k = Math.sign(right || 1) * b * 6; p.sx -= c * k; p.sz += s * k }
      }
      if (p.want <= 0 || Math.abs(ahead) > l + LOOK || Math.abs(right) > w + LOOK) return
      const vx = s * car.speed, vz = c * car.speed, step = (car.length - car.width) / 2
      for (let k = -1; k <= 1; k++) this.note(car.x + s * step * k, car.z + c * step * k, vx, vz, w + 0.1)
    })
    const push = flat(p.sx, p.sz)
    if (push > 1.6) { p.sx *= 1.6 / push; p.sz *= 1.6 / push }

    const gx = p.tx - x, gz = p.tz - z, far = flat(gx, gz)
    if (p.want <= 0 || far < 0.02) { p.pace = 0; return }
    const goal = Math.atan2(gx, gz)
    let best = Infinity, way = goal, clear = LOOK
    for (let k = 0; k < TURNS.length; k++) {
      const t = TURNS[k]
      const h = goal - t, vx = Math.sin(h) * p.want, vz = Math.cos(h) * p.want
      let free = LOOK
      for (let i = 0; i < this.found; i++) {
        const rx = this.ox[i] - x, rz = this.oz[i] - z, wx = vx - this.ovx[i], wz = vz - this.ovz[i], r = this.or[i]
        const a = wx * wx + wz * wz, b = rx * wx + rz * wz, c = rx * rx + rz * rz - r * r
        if (b <= 0 || a < 1e-6) continue
        if (c <= 0) { free = Math.min(free, 0.15); continue }
        const disc = b * b - a * c
        if (disc < 0) continue
        const time = (b - Math.sqrt(disc)) / a
        if (time * p.want < free) free = time * p.want
      }
      // what is beyond the goal does not matter
      if (free > far) free = LOOK
      const cost = LOOK * LOOK + free * free - 2 * LOOK * free * Math.cos(t) + (t < 0 ? 0.25 : 0)
      if (cost < best) { best = cost; way = h; clear = free }
      if (t === 0 && free >= LOOK) break
    }
    p.way = way
    p.pace = Math.min(p.want, Math.max(clear / 0.7, 0.12))
    if (p.stuck > 3) { p.way = goal; p.pace = p.want * 0.6 } // squeezes through
    p.stuck = p.speed < 0.25 && p.pace > 0 ? p.stuck + 0.1 : Math.max(0, p.stuck - 0.05)
  }

  /** Moves one person by dt, turns him smoothly, and picks the clip that fits what he does. */
  move(p: Person, dt: number): void {
    if (p.doing === 'sit') {
      // down onto the bench, without any steps
      const k = ease(dt, 0.16)
      p.x += (p.endX - p.x) * k; p.z += (p.endZ - p.z) * k; p.heading += turn(p.heading, p.face) * k; p.speed = 0
      this.animate(p, dt)
      return
    }
    const off = p.pace > 0.05 ? turn(p.heading, p.way) : Number.isNaN(p.face) ? 0 : turn(p.heading, p.face)
    // on the spot people turn faster than while they walk, and nobody walks sideways
    p.heading += clamp(off * ease(dt, 0.16), -5 * dt, 5 * dt)
    const goal = p.pace * Math.max(0, Math.cos(off)) ** 1.5
    p.speed += clamp(goal - p.speed, -4 * dt, (p.want > 2 ? 5 : 2.6) * dt)
    if (p.speed < 0.02) p.speed = 0
    let x = p.x + (Math.sin(p.heading) * p.speed + p.sx) * dt, z = p.z + (Math.cos(p.heading) * p.speed + p.sz) * dt
    if (p.wall && this.world.keepOut(x, z, BODY + 0.03)) { x = this.world.px; z = this.world.pz }
    p.x = x; p.z = z
    p.y += (p.floor - p.y) * ease(dt, 0.07)
    this.animate(p, dt)
  }

  /** What he carries does not matter here: the renderer knows how one walks with an umbrella or a broom. */
  animate(p: Person, dt: number): void {
    // out of any standing movement it takes a little more to start walking, or people tremble between the two
    const walking = p.speed > (this.sizes.clips[p.clip].speed === 0 ? 0.35 : 0.22), armed = p.armed && p.prop > 0 && p.prop <= PROP.machinegun, running = p.speed > (armed ? 2.1 : 1.8)
    let clip: number
    if (p.speed > 4.4) clip = CLIP.sprint
    else if (p.doing === 'check' && !walking) clip = CLIP.check
    else if (p.doing === 'wall') clip = walking ? CLIP.walk : CLIP.waitWall
    else if (armed) clip = running ? CLIP.runRifle : walking ? CLIP.walkRifle : p.doing === 'aim' ? CLIP.aimRifle : CLIP.idleRifle
    else if (running) clip = p.speed < 2.6 ? CLIP.hurry : CLIP.run
    else if (walking) clip = p.comfort < SLOW && OLD.has(p.avatar) && p.speed < 1.05 ? CLIP.walkOld : p.comfort < 1.14 ? CLIP.walk2 : CLIP.walk // the slow walk for slow people, so that feet do not hurry
    else if (p.doing === 'sit') clip = CLIP.sit
    else if (p.doing === 'phone') clip = CLIP.phone
    // one speaks, with one hand or with both, and the others listen
    else if (p.doing === 'talk') clip = p.speaks ? (Math.floor(p.phase / 16 + p.seed * 9) % 2 ? CLIP.talk : CLIP.talkHands) : Math.floor(p.phase / 14 + p.seed * 9) % 4 ? CLIP.listen : CLIP.idleFolded
    // everybody stands in his own way, and half a minute later in another one
    else clip = STANDS[Math.floor(p.phase / 30 + p.seed * 991) % STANDS.length]
    this.play(p, clip, dt)
  }

  play(p: Person, clip: number, dt: number): void {
    p.clip = clip
    const { speed } = this.sizes.clips[clip]
    p.phase += speed > 0 ? (dt * p.speed) / speed : dt
  }
}

/** Things of the street that people walk around: circles as [metres to the side of the middle, metres in front of it, radius]. */
const BULKY: Record<string, [number, number, number][]> = {
  street_lamp: [[0, 0, 0.12]], traffic_light: [[0, 0, 0.12]], sign_post: [[0, 0, 0.06]], bollard: [[0, 0, 0.1]], litter_bin: [[0, 0, 0.25]], beach_umbrella: [[0, 0, 0.08]],
  planter: [[-0.45, 0, 0.4], [0.45, 0, 0.4]], bench: [[-0.6, 0, 0.32], [0, 0, 0.32], [0.6, 0, 0.32]], recycling_bin: [[-0.4, 0, 0.55], [0.4, 0, 0.55]],
  bus_stop: [[-2.2, -0.7, 0.3], [-1.1, -0.7, 0.3], [0, -0.7, 0.3], [1.1, -0.7, 0.3], [2.2, -0.7, 0.3]],
  shade_sail: [[-4.8, -4.8, 0.12], [4.8, -4.8, 0.12], [-4.8, 4.8, 0.12], [4.8, 4.8, 0.12]], playground_set: [[-2.2, 0, 2.1], [2.2, 0, 2.1]],
  scaffold: [-4.5, -3, -1.5, 0, 1.5, 3, 4.5].map((side): [number, number, number] => [side, 0, 0.5]),
}
