import type { Vec3 } from '../contracts.ts'
import { clamp, ease, flat, RAD, smooth, space, TAU } from './math.ts'
import type { World } from './world.ts'

/**
 * What the hands of the player do in one step. Places on the screen are measured in picture heights from the cross, to the
 * right and down, so they mean the same on every screen.
 */
export interface Control {
  /** the mouse: the cross moves by this much, smoothed over a few hundredths of a second */
  panX: number; panY: number
  /** a finger drags the ground: what is at the first place now goes to the second one, at once */
  drag: boolean; fromX: number; fromY: number; toX: number; toY: number
  /** more than 1 zooms in: the wheel, quick and smooth, towards the cross */
  zoom: number
  /** two fingers (or the slider): at once, and the ground at this place stays where it is */
  pinch: number; pinchX: number; pinchY: number
  /** a tap at this place: lock what is there, or go there */
  tap: boolean; tapX: number; tapY: number
  /** a click: lock what is under the cross, or let go */
  lock: boolean
  /** a tap on the small map: fly there, and widen the view so that the area can be seen */
  go: boolean; goX: number; goZ: number
  /** the view there, in degrees across the short side */
  goWide: number
  fire: boolean
  circle: -1 | 0 | 1
}
export const still = (): Control => ({
  panX: 0, panY: 0, drag: false, fromX: 0, fromY: 0, toX: 0, toY: 0, zoom: 1, pinch: 1, pinchX: 0, pinchY: 0, tap: false, tapX: 0, tapY: 0, lock: false, go: false, goX: 0, goZ: 0, goWide: 0, fire: false, circle: 0,
})
/** Forgets what happens only once; what is held down stays. */
export function settle(c: Control): void { c.panX = c.panY = c.fromX = c.fromY = c.toX = c.toY = c.pinchX = c.pinchY = 0; c.zoom = c.pinch = 1; c.drag = c.tap = c.lock = c.go = c.fire = false }

/**
 * Something the camera can follow: its middle, its speed, whether anything of it can be seen past the buildings, and how far
 * from the middle that part is: when only a head looks over a roof edge, the cross has to lie on the head.
 */
export interface Prey { x: number; y: number; z: number; vx: number; vz: number; alive: boolean; seen: boolean; dx: number; dy: number; dz: number }
export interface Mark { kind: 'person' | 'car'; id: number }

/** field of view across the short side of the screen, in degrees; the narrow end is for a screen of 1080 lines */
export const WIDE = 30, NARROW = 0.45
/** seconds without view before the lock says so, and seconds after that in which it comes back by itself */
const PATIENCE = 0.6, MEMORY = 2
/** seconds the camera glides to a place that was tapped, in the picture and on the small map */
const GLIDE = 0.25, JOURNEY = 0.6
const SPEED = 45, FAST = 110
/** over the last metres before the edge of the map every movement outwards gets shorter */
const HEAVY = 80
/** the flattest view, as the sine of its angle below the horizon: 14 degrees, further out than the map goes */
const LEVEL = 0.25

/** The aircraft on its circle, the camera that holds a spot of ground, and the lock that follows a target. */
export class Drone {
  readonly position: Vec3 = [0, 1300, 1500]
  /** the point under the cross, and the direction of view (length 1) */
  readonly target: Vec3 = [0, 0, 0]
  readonly view: Vec3 = [0, -1, 0]
  /** field of view across the short side, and from the top to the bottom of the screen, in degrees */
  short = 14; fov = 14
  speed = SPEED
  /** what the lock does; `mark` is what it follows */
  state: 'off' | 'locked' | 'blocked' | 'lost' = 'off'
  mark: Mark | null = null
  blockedFor = 0
  /** seconds since the lock was taken */
  age = 0
  /** direction of flight round the circle: 1 or -1 */
  way = 1
  /** it almost stands while a missile needs the view: in the easy missions no house slides in front of the target */
  steady = false

  private world: World
  /** height of the screen for a width of 1 */
  private shape = 9 / 16
  /** the narrowest view on this screen: a man is 110 to 150 CSS pixels tall there, on a phone as on a large screen */
  narrow = NARROW
  /** the circle: middle, where on it, its size */
  readonly centre: [x: number, z: number] = [0, 0]
  private angle = 0; private radius = 1500
  private time = 0
  /** the point the camera is set to; the cross is there within a few hundredths of a second */
  private goal: Vec3 = [0, 0, 0]
  /** angles the cross still has to go: right, up; and the start and the seconds of a glide */
  private right = 0; private up = 0
  private right0 = 0; private up0 = 0; private gliding = -1; private glide = GLIDE
  private zoom = 14
  private vx = 0; private vz = 0
  /** from the middle of the target to the part of it that is in view */
  private off: Vec3 = [0, 0, 0]
  private sinceLost = 0; private sinceDead = 0
  /** how much the player has pushed the mouse lately: a strong push takes the camera out of the lock */
  private push = 0
  /** the place of the city that stays under the fingers */
  private held: Vec3 = [0, 0, 0]
  // axes of the picture: direction of view, right, up
  private d: Vec3 = [0, -1, 0]; private r: Vec3 = [1, 0, 0]; private u: Vec3 = [0, 0, -1]
  private v: Vec3 = [0, -1, 0]
  private was: Vec3 = [0, 0, 0]

  constructor(world: World) { this.world = world }

  /** The screen has this shape: turning the phone keeps the target and the zoom. */
  screen(width: number, height: number): void {
    this.shape = clamp(height / Math.max(width, 1), 0.2, 2.6)
    this.narrow = NARROW * clamp(Math.min(width, height) / 1080, 0.33, 1)
    this.short = Math.max(this.short, this.narrow); this.zoom = Math.max(this.zoom, this.narrow)
    this.lens()
  }

  private lens(): void { this.fov = (2 * Math.atan(Math.tan((this.short * RAD) / 2) * Math.max(1, this.shape))) / RAD }

  place(x: number, z: number, angle: number, short: number): void {
    this.centre[0] = x; this.centre[1] = z; this.angle = angle; this.short = this.zoom = short
    this.goal[0] = x; this.goal[1] = this.world.ground.height(x, z); this.goal[2] = z
    this.right = this.up = 0; this.gliding = -1; this.state = 'off'; this.mark = null; this.time = 0
    this.lens()
    this.fly(0, 0)
    this.look()
  }

  /** For tests and pictures: looks at a point from a given side. The heading of the view is `azimuth`, `down` its angle below the horizon. Without a range the drone stays on its circle and at its height, however often this is called. */
  pose(o: { x?: number; z?: number; short?: number; azimuth?: number; down?: number; range?: number }): void {
    const [px, py, pz] = this.position, [gx, gy, gz] = this.goal
    const x = o.x ?? gx, z = o.z ?? gz, y = o.x === undefined && o.z === undefined ? gy : this.world.ground.height(x, z), up = py - y
    const azimuth = o.azimuth ?? Math.atan2(gx - px, gz - pz), down = o.down ?? Math.atan2(up, this.radius), range = o.range ?? flat(this.radius, up)
    this.goal = [x, y, z]; this.right = this.up = 0; this.gliding = -1; this.state = 'off'; this.mark = null
    if (o.short !== undefined) { this.short = this.zoom = clamp(o.short, this.narrow, WIDE); this.lens() }
    this.position[0] = x - Math.sin(azimuth) * Math.cos(down) * range; this.position[1] = y + Math.sin(down) * range; this.position[2] = z - Math.cos(azimuth) * Math.cos(down) * range
    this.look()
    // the circle goes on from here
    this.radius = Math.max(900, Math.cos(down) * range); this.angle = Math.atan2(this.position[2] - z, this.position[0] - x)
    this.centre[0] = this.position[0] - Math.cos(this.angle) * this.radius; this.centre[1] = this.position[2] - Math.sin(this.angle) * this.radius
  }

  get range(): number { return space(this.target[0] - this.position[0], this.target[1] - this.position[1], this.target[2] - this.position[2]) }
  /** Height of the picture in metres at the point under the cross. */
  get height(): number { return 2 * this.range * Math.tan((this.fov * RAD) / 2) }

  /** Where the drone will be in so many seconds, when nobody touches it; into `out`. */
  later(seconds: number, out: Vec3): void {
    const a = this.angle + (this.speed * seconds) / this.radius
    out[0] = this.centre[0] + Math.cos(a) * this.radius; out[1] = this.position[1]; out[2] = this.centre[1] + Math.sin(a) * this.radius
  }

  private fly(dt: number, circle: -1 | 0 | 1): void {
    this.time += dt
    if (circle) this.way = circle
    const goal = circle ? FAST * circle : SPEED * this.way * (this.steady ? 0.2 : 1)
    this.speed += clamp(goal - this.speed, -70 * dt, 70 * dt)
    // the circle follows slowly where the camera looks, and is never quite the same
    const dx = this.goal[0] - this.centre[0], dz = this.goal[2] - this.centre[1], far = flat(dx, dz), step = Math.min(far / 9, 32) * dt
    if (far > 1) { this.centre[0] += (dx / far) * step; this.centre[1] += (dz / far) * step }
    this.radius += clamp(1500 + 170 * Math.sin(this.time / 97) - this.radius, -20 * dt, 20 * dt)
    this.angle = (this.angle + (this.speed * dt) / this.radius) % TAU
    this.position[0] = this.centre[0] + Math.cos(this.angle) * this.radius
    this.position[2] = this.centre[1] + Math.sin(this.angle) * this.radius
    const height = 1300 + 170 * Math.sin(this.time / 131 + 1)
    this.position[1] += dt ? clamp(height - this.position[1], -12 * dt, 12 * dt) : height - this.position[1]
  }

  // ------------------------------------------------------------------------------------------ geometry of the picture

  /** Axes of a picture that looks at a point. */
  private axes(to: Vec3): void {
    const { d, r, u, position: p } = this
    d[0] = to[0] - p[0]; d[1] = to[1] - p[1]; d[2] = to[2] - p[2]
    const l = space(d[0], d[1], d[2]); d[0] /= l; d[1] /= l; d[2] /= l
    const h = flat(d[0], d[2]) || 1
    r[0] = -d[2] / h; r[1] = 0; r[2] = d[0] / h
    u[0] = r[1] * d[2] - r[2] * d[1]; u[1] = r[2] * d[0] - r[0] * d[2]; u[2] = r[0] * d[1] - r[1] * d[0]
  }

  /** The direction through a place that lies `a` to the right and `b` up from the axis (as tangents), into v. Needs the axes. */
  private through(a: number, b: number): void {
    const { d, r, u, v } = this
    v[0] = d[0] + r[0] * a + u[0] * b; v[1] = d[1] + r[1] * a + u[1] * b; v[2] = d[2] + r[2] * a + u[2] * b
    const l = space(v[0], v[1], v[2]); v[0] /= l; v[1] /= l; v[2] /= l
  }

  /** Where the direction v meets the city. Leaves do not count: the cross rests on the ground. It never looks at the sky. */
  private meet(out: Vec3): void {
    const { position: p, v } = this
    if (v[1] > -LEVEL) { const k = Math.sqrt((1 - LEVEL * LEVEL) / (v[0] * v[0] + v[2] * v[2])); v[0] *= k; v[1] = -LEVEL; v[2] *= k }
    const t = this.world.far(p, v, 9000, false)
    out[0] = p[0] + v[0] * t; out[1] = p[1] + v[1] * t; out[2] = p[2] + v[2] * t
  }

  /** The direction from the drone through a place of the present picture, into `out`. */
  ray(x: number, y: number, out: Vec3): void {
    const k = 2 * Math.tan((this.fov * RAD) / 2)
    this.axes(this.target)
    this.through(x * k, -y * k)
    out[0] = this.v[0]; out[1] = this.v[1]; out[2] = this.v[2]
  }

  /** Where a point of the city appears in the present picture, in picture heights right of and below the cross; into `out`. */
  project(x: number, y: number, z: number, out: Vec3): void {
    const { position: p, d, r, u } = this
    this.axes(this.target)
    const dx = x - p[0], dy = y - p[1], dz = z - p[2], ahead = (dx * d[0] + dy * d[1] + dz * d[2]) * 2 * Math.tan((this.fov * RAD) / 2)
    out[0] = (dx * r[0] + dz * r[2]) / ahead; out[1] = -(dx * u[0] + dy * u[1] + dz * u[2]) / ahead; out[2] = ahead
  }

  /** The point the camera is set to: where the lock believes the target to be. */
  get aim(): Vec3 { return this.goal }

  private look(): void {
    if (this.right === 0 && this.up === 0) { this.target[0] = this.goal[0]; this.target[1] = this.goal[1]; this.target[2] = this.goal[2] } else {
      this.axes(this.goal)
      this.through(-Math.tan(this.right), -Math.tan(this.up))
      this.meet(this.target)
      // on the way between two places near the edge the view does not swing out over it
      const { target: at, world: { reach } } = this
      if (Math.max(Math.abs(at[0]), Math.abs(at[2])) > reach) { at[0] = clamp(at[0], -reach, reach); at[1] = 0; at[2] = clamp(at[2], -reach, reach) }
    }
    this.axes(this.target)
    this.view[0] = this.d[0]; this.view[1] = this.d[1]; this.view[2] = this.d[2]
  }

  /** The camera stays over the map, and the edge is soft: what goes further out than `from` comes less and less far, and never beyond it. */
  private fence(p: Vec3, from: Vec3): void {
    const soft = this.world.reach - HEAVY
    for (let i = 0; i < 3; i += 2) {
      const far = Math.abs(p[i]), was = Math.max(soft, p[i] * from[i] > 0 ? Math.abs(from[i]) : 0)
      if (far <= was) continue
      p[i] = Math.sign(p[i]) * (soft + HEAVY - Math.max(0, soft + HEAVY - was) * Math.exp((was - far) / HEAVY))
      p[1] = 0
    }
  }

  /** The new goal is where the direction v meets the city, as far as the edge lets it. */
  private land(): void {
    const { goal: g, was } = this
    was[0] = g[0]; was[2] = g[2]
    this.meet(g)
    this.fence(g, was)
  }

  /** Turns the camera by angles, right and up. The new goal is the first thing the view meets, so the cross holds a roof as well as a street. */
  private turn(right: number, up: number): void {
    this.axes(this.goal)
    this.through(Math.tan(right), Math.tan(up))
    this.land()
    this.lag()
    this.gliding = -1
  }

  /** How far the cross still is from the goal: right and up, as angles. */
  private lag(): void {
    const { target: t, position: p, d, r, u } = this
    this.axes(this.goal)
    const dx = t[0] - p[0], dy = t[1] - p[1], dz = t[2] - p[2], ahead = dx * d[0] + dy * d[1] + dz * d[2]
    this.right = -Math.atan2(dx * r[0] + dz * r[2], ahead); this.up = -Math.atan2(dx * u[0] + dy * u[1] + dz * u[2], ahead)
  }

  /** Turns the camera so that this point of the city appears at that place of the picture, exactly. */
  private bring(point: Vec3, x: number, y: number): void {
    const { position: p, v } = this, k = 2 * Math.tan((this.fov * RAD) / 2), a = x * k, b = -y * k
    const gx = point[0] - p[0], gy = point[1] - p[1], gz = point[2] - p[2], l = space(gx, gy, gz)
    // the angle of the axis below the horizon, and its heading, from the direction to the point
    const beta = Math.atan(b), s = clamp((gy / l) * Math.sqrt(1 + a * a + b * b) * Math.cos(beta), -1, 1)
    const down = clamp(beta - Math.asin(s), 0.12, 1.5), heading = Math.atan2(gx, gz) + Math.atan2(a, Math.cos(down) + b * Math.sin(down))
    v[0] = Math.sin(heading) * Math.cos(down); v[1] = -Math.sin(down); v[2] = Math.cos(heading) * Math.cos(down)
    this.land()
    this.right = this.up = 0; this.gliding = -1
  }

  /** From here the cross glides to a new goal. */
  private glideTo(x: number, y: number, z: number, seconds = GLIDE): void {
    this.glide = seconds
    this.goal[0] = x; this.goal[1] = y; this.goal[2] = z
    this.lag()
    this.right0 = this.right; this.up0 = this.up; this.gliding = 0
  }

  // ------------------------------------------------------------------------------------------ one step

  /** `prey` tells about the thing the lock follows; `find` looks for something to follow near a place of the picture, or near the cross. */
  step(dt: number, c: Control, prey: (m: Mark) => Prey, find: (x: number, y: number, tap: boolean) => Mark | null): void {
    this.fly(dt, c.circle)
    this.age += dt

    if (c.drag) {
      if (this.mark) this.drop()
      this.ray(c.fromX, c.fromY, this.v)
      this.meet(this.held)
      this.bring(this.held, c.toX, c.toY)
    }
    // the zoom: at once under two fingers, otherwise quick and smooth
    if (c.pinch !== 1) {
      const around = !this.mark && (c.pinchX || c.pinchY)
      if (around) { this.ray(c.pinchX, c.pinchY, this.v); this.meet(this.held) }
      this.short = this.zoom = clamp(this.short / c.pinch, this.narrow, WIDE)
      this.lens()
      if (around) this.bring(this.held, c.pinchX, c.pinchY)
    }
    if (c.zoom !== 1) this.zoom = clamp(this.zoom / c.zoom, this.narrow, WIDE)
    if (this.short !== this.zoom) {
      this.short *= (this.zoom / this.short) ** ease(dt, 0.07)
      if (Math.abs(this.short / this.zoom - 1) < 1e-4) this.short = this.zoom
      this.lens()
    }

    // the mouse in the lock: small movements are ignored, a strong push takes the camera away
    this.push = this.push * Math.exp(-dt / 0.3) + flat(c.panX, c.panY)
    if (this.mark && this.push > (this.state === 'locked' ? 0.4 : 0.06)) this.drop()
    if (c.go) {
      if (this.mark) this.drop()
      const at: Vec3 = [c.goX, 0, c.goZ]
      this.fence(at, this.goal)
      this.glideTo(at[0], this.world.ground.height(at[0], at[2]), at[2], JOURNEY)
      this.zoom = clamp(c.goWide, this.narrow, WIDE)
    }
    if (c.lock || c.tap) {
      const x = c.tap ? c.tapX : 0, y = c.tap ? c.tapY : 0, m = c.lock && this.mark ? null : find(x, y, c.tap)
      if (m && !(this.mark && m.kind === this.mark.kind && m.id === this.mark.id)) this.take(m, prey(m))
      else if (!m) {
        if (this.mark) this.drop()
        if (c.tap) { this.ray(x, y, this.v); const at: Vec3 = [0, 0, 0]; this.meet(at); this.fence(at, this.goal); this.glideTo(at[0], at[1], at[2]) }
      }
    }
    if (this.mark) this.follow(dt, prey(this.mark))
    else if (c.panX || c.panY) { const angle = this.fov * RAD; this.turn(c.panX * angle, -c.panY * angle) }
    if (this.state === 'lost' && (this.sinceLost += dt) > 2.5) this.state = 'off'

    if (this.gliding >= 0) {
      const left = 1 - smooth((this.gliding += dt) / this.glide)
      this.right = this.right0 * left; this.up = this.up0 * left
      if (left <= 0) this.gliding = -1
    } else {
      // the last bit of every movement is smoothed over a few hundredths of a second
      const k = Math.exp(-dt / 0.02)
      this.right = Math.abs(this.right) < 1e-7 ? 0 : this.right * k; this.up = Math.abs(this.up) < 1e-7 ? 0 : this.up * k
    }
    this.look()
  }

  private take(m: Mark, p: Prey): void {
    this.mark = m; this.state = 'locked'; this.blockedFor = this.sinceDead = this.push = this.age = 0; this.vx = p.vx; this.vz = p.vz
    this.off[0] = p.dx; this.off[1] = p.dy; this.off[2] = p.dz
    this.glideTo(p.x + p.dx, p.y + p.dy, p.z + p.dz)
  }

  /** Lets go of the target and goes to this place instead. */
  send(x: number, y: number, z: number): void { this.mark = null; this.state = 'off'; this.blockedFor = 0; this.glideTo(x, y, z, 0.4) }

  /** The camera goes along with something that is followed by hand: the ground under the cross moves by so many metres. */
  drift(x: number, z: number): void {
    if (Math.abs(x) + Math.abs(z) < 1e-4) return
    this.goal[0] += x; this.goal[2] += z
    this.axes(this.goal); this.through(0, 0); this.land()
  }

  /** Lets go of the target: the cross stays where it is. */
  drop(): void { this.mark = null; this.state = 'off'; this.blockedFor = 0; this.hold() }

  private hold(): void {
    // the cross may hang in front of a wall while the lock coasts: from now on it rests on what is really there
    this.goal[0] = this.target[0]; this.goal[1] = this.target[1]; this.goal[2] = this.target[2]
    this.right = this.up = 0; this.gliding = -1
    this.axes(this.goal); this.through(0, 0); this.meet(this.goal)
    // a car can have led it over the edge
    const { reach } = this.world, x = clamp(this.goal[0], -reach, reach), z = clamp(this.goal[2], -reach, reach)
    if (x !== this.goal[0] || z !== this.goal[2]) this.glideTo(x, 0, z)
  }

  private follow(dt: number, p: Prey): void {
    if (!p.alive && (this.sinceDead += dt) > 1.2) { this.mark = null; this.state = 'off'; this.hold(); return }
    // the hand of the tracker is never perfectly still
    const j = 0.02, t = this.time, { off } = this
    if (p.seen || !p.alive) {
      const e = ease(dt, 0.08)
      off[0] += (p.dx - off[0]) * e; off[1] += (p.dy - off[1]) * e; off[2] += (p.dz - off[2]) * e
      const jx = off[0] + j * (Math.sin(t * 5.1) + Math.sin(t * 8.7 + 1)), jy = off[1] + j * Math.sin(t * 6.3 + 2), jz = off[2] + j * (Math.sin(t * 4.7 + 3) + Math.sin(t * 9.1))
      // back in view after a while: glide to where it really is
      if (this.blockedFor > 0.1) this.glideTo(p.x + jx, p.y + jy, p.z + jz)
      this.goal[0] = p.x + jx; this.goal[1] = p.y + jy; this.goal[2] = p.z + jz
      const k = ease(dt, 0.2)
      this.vx += (p.vx - this.vx) * k; this.vz += (p.vz - this.vz) * k
      this.blockedFor = 0; this.state = 'locked'
    } else {
      // nothing to see: on with the last speed
      this.goal[0] += this.vx * dt; this.goal[2] += this.vz * dt
      this.blockedFor += dt
      if (this.blockedFor > PATIENCE + MEMORY) { this.mark = null; this.state = 'lost'; this.sinceLost = 0; this.hold() } else this.state = this.blockedFor > PATIENCE ? 'blocked' : 'locked'
    }
  }
}
