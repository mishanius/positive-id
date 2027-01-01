import type { Vec3 } from '../contracts.ts'
import type { Way } from './lanes.ts'
import { clamp, flat, turn } from './math.ts'
import { type Car, SWERVE, type Traffic } from './traffic.ts'

/** how far apart the places are at which he looks along his way, in metres, and how many */
const EVERY = 3, LOOKS = 18
/** places across the street that he tries, in metres right of the middle of his lane */
const SIDES = [0, -0.8, -1.5, -2.2, -2.9, -3.5, 0.6, 1.4, 2.4, 3.3]
/** m/s²: how he accelerates, brakes, and what he bears in a curve */
const PULL = 4.2, BRAKE = 6.5, CURVE = 5
/** others see him from this far away and make room */
const HEARD = 55
/** metres between two cars that pass each other */
const GAP = 0.3

/** What is in his way at one of the places he looks at: from where to where across the street, and how fast it moves along his way. */
interface Block { from: number; to: number; speed: number }

/** Somebody who flees in a car: as fast as the street allows, past everybody who is in his way, round corners nobody expects. */
export class Racer {
  readonly car: Car
  /** m/s on a free straight street */
  top: number
  /** the one he goes along with at first, and from whom he turns away later */
  twin: Racer | null = null; apart = false
  /** how many times he still stops under trees, and how many times he turns round in the street and comes back */
  naps = 0; backs = 0
  /** he stays in the open: for the first chase, in which the missile has to find him */
  open = false
  private traffic: Traffic
  /** where the drone will be in so many seconds */
  private later: (seconds: number, out: Vec3) => void
  private eye: Vec3 = [0, 0, 0]
  /** 0: he stays where he can be seen from above; 1: he looks for trees and high houses */
  private shy: number
  private x = new Float64Array(LOOKS); private z = new Float64Array(LOOKS); private dx = new Float64Array(LOOKS); private dz = new Float64Array(LOOKS)
  /** metres of asphalt left and right of the middle of his lane */
  private left = new Float64Array(LOOKS); private right = new Float64Array(LOOKS)
  private blocks: Block[][] = Array.from({ length: LOOKS }, () => [])
  /** metres to the bumper of the car right in front of him, and its speed */
  private front = Infinity; private theirs = 0
  /** streets he has been in, the last one at the end */
  private been: number[] = []
  /** seconds without getting on; and as long as this runs he squeezes past with a hand's breadth, two wheels on the kerb */
  private stands = 0; private tight = 0
  /** where he stops under trees: metres ahead, and seconds since he stands there; and when he may do so again */
  private nap = -1; private slept = 0; private awake = 6
  /** seconds on the road */
  private age = 0

  constructor(traffic: Traffic, car: Car, top: number, later: (seconds: number, out: Vec3) => void, shy = 0) { this.traffic = traffic; this.car = car; this.top = top; this.later = later; this.shy = shy }

  private get gap(): number { return this.tight > 0 ? 0.05 : GAP }

  /** Twenty times a second: how to accelerate, and on which side to drive. */
  decide(): number {
    const { traffic, car: c } = this, { lanes } = traffic, v = c.speed
    this.stands = v < 1.2 ? this.stands + 0.05 : 0
    this.tight = this.stands > 0.5 ? 4 : this.tight - 0.05
    if (this.open) traffic.extend(c, 260)
    this.age += 0.05
    let most = this.top
    if (this.backs && this.age > 12 && traffic.swing(c, false)) { most = 7; if (v < 8 && traffic.swing(c, true)) { this.backs--; return 0 } }
    traffic.claim(c, 75)
    if (this.been[this.been.length - 1] !== c.lane && lanes.ways[c.lane].kind === 'lane') { this.been.push(c.lane); if (this.been.length > 9) this.been.shift() }
    this.look(); this.front = Infinity
    this.people(v)
    this.cars(v)
    // the speed for the curves ahead, braked for at the last moment
    let top = Math.min(most, this.hide(v)), base = -c.s
    for (const id of [c.lane, ...c.route]) {
      const w = lanes.ways[id]
      for (let s = Math.max(0, -base - c.length / 2); s <= w.length && base + s < 50; s += 2) { const bend = lanes.turns(id, s); if (bend > 0.004) top = Math.min(top, Math.sqrt(CURVE / bend + 2 * BRAKE * Math.max(0, base + s - c.front - 1))) }
      if ((base += w.length) > 50) break
    }
    // the side on which he gets furthest
    let best = 0, liking = -Infinity, free = 0, speed = 0
    for (const to of SIDES) {
      const [far, slow] = this.reach(to), l = Math.min(far, 50) - Math.abs(to) * 1.4 - Math.abs(to - c.sideTo) * 2 - (to < -1.6 || to > 1 ? 3 : 0)
      if (l > liking) { liking = l; best = to; free = far; speed = slow }
    }
    c.sideTo = best
    let a = v < top ? PULL * (1 - (v / top) ** 6) : -Math.min(BRAKE, (v - top) * 4)
    const gap = free - c.length / 2 - 0.5
    if (gap < 46 && v > speed) { const need = (v * v - speed * speed) / (2 * Math.max(gap, 0.4)); if (need > BRAKE * 0.6) a = Math.min(a, -Math.min(9, need * 1.1)) }
    // close behind somebody who does not let him past
    if (gap < 6) a = Math.min(a, (speed - v) * 1.5 + (gap - 1.5) * 0.8)
    if (this.front < 7) a = Math.min(a, (this.theirs - v) * 1.5 + (this.front - 1.2) * 1.5)
    if (gap < 0.5 && speed < 0.5) {
      // everything is full: after a moment he squeezes through somehow
      if (this.stands > 2.5) return v < 2.5 ? 2 : 0
      return -6
    }
    return a
  }

  /** Once in a while he stops where leaves hide him and no house does: the speed that is right for that. */
  private hide(v: number): number {
    const { traffic, car: c } = this, { ways } = traffic.lanes
    this.awake -= 0.05
    if (this.nap < 0) {
      if (!this.naps || this.awake > 0 || ways[c.lane].kind !== 'lane') return Infinity
      for (let d = v * v / 9 + 10; d < v * v / 9 + 30; d += 4) {
        if (c.s + d > ways[c.lane].length - 12) break
        traffic.along(c, c.s + d); this.later(d / Math.max(v, 4), this.eye)
        const { x, z } = traffic, to = this.eye
        if (traffic.world.between(x, 1.3, z, to[0], to[1], to[2], false) || !traffic.world.between(x, 1.3, z, to[0], to[1], to[2], true)) continue
        this.nap = d; this.slept = 0; break
      }
      this.awake = Math.max(this.awake, 0.5)
      return Infinity
    }
    this.nap -= v * 0.05
    if (v < 0.5 && this.nap < 3 && (this.slept += 0.05) > 3) { this.nap = -1; this.naps--; this.awake = 12; this.stands = 0; return Infinity }
    this.stands = 0
    return Math.sqrt(2 * BRAKE * 0.8 * Math.max(0, this.nap - 1))
  }

  /** Which street next: `turns` is how much others like this way out of a roundabout. */
  likes(way: Way, after: Way, turns: number): number {
    // the double follows him round the first corners, and then goes another way
    const { twin } = this
    if (twin) { const his = twin.car.lane === way.id || twin.car.route.includes(way.id) || twin.been.includes(after.id); if (his !== this.apart) return 3; if (this.apart) return 0.002 }
    const again = this.been.lastIndexOf(after.id), bend = way.kind === 'roundabout' ? turns : way.bend < 0.5 ? 1 : way.bend < 2.2 ? 1.6 : 0.005
    return bend * (again < 0 ? 1 : 0.02 + 0.1 * (this.been.length - 1 - again) / 9) * clamp(after.length / 70, 0.25, 1.5) * (way.kind === 'roundabout' ? 1 : this.open ? 0.001 + this.seen(after) ** 8 : 0.06 + this.seen(after) ** 2)
  }

  /** How good this street is to see from above for somebody who is not shy, or to hide in for one who is. */
  private seen(w: Way): number {
    const { car: c, traffic: { lanes, world } } = this, pace = this.top * 0.75
    let seen = 0, n = 0, ahead = lanes.ways[c.lane].length - c.s
    for (const id of c.route) ahead += lanes.ways[id].length
    for (let s = 6; s < w.length; s += 14, n++) { lanes.at(w.id, s); this.later((ahead + s) / pace, this.eye); if (!world.between(lanes.x, 1.3, lanes.z, this.eye[0], this.eye[1], this.eye[2], !this.open)) seen++ }
    const share = n ? seen / n : 0.5
    return share * (1 - this.shy) + (1 - Math.abs(share - 0.45) / 0.55) * this.shy
  }

  /** The longest time in the next so many seconds in which a house stands between him and the drone. */
  hidden(seconds: number): number {
    const { car: c, traffic } = this, pace = Math.max(c.speed, this.top * 0.75)
    let longest = 0, now = 0
    for (let t = 0; t < seconds; t += 0.4) {
      traffic.along(c, c.s + t * pace); this.later(t, this.eye)
      now = traffic.world.between(traffic.x, 1.3, traffic.z, this.eye[0], this.eye[1], this.eye[2], false) ? now + 0.4 : 0
      longest = Math.max(longest, now)
    }
    return longest
  }

  /** The street ahead: where it goes and how wide it is. */
  private look(): void {
    const { traffic, car: c } = this, { ground } = traffic.world, road = (i: number, k: number): boolean => ground.layer(this.x[i] - this.dz[i] * k, this.z[i] + this.dx[i] * k) === 'asphalt'
    for (let i = 0; i < LOOKS; i++) {
      traffic.along(c, c.s + i * EVERY)
      this.x[i] = traffic.x; this.z[i] = traffic.z; this.dx[i] = traffic.dx; this.dz[i] = traffic.dz
      this.blocks[i].length = 0
      if (i % 2) { this.left[i] = this.left[i - 1]; this.right[i] = this.right[i - 1]; continue }
      let l = 0, r = 0
      while (l < 6 && road(i, -l - 0.5)) l += 0.5
      while (r < 6 && road(i, r + 0.5)) r += 0.5
      this.left[i] = l; this.right[i] = r
    }
  }

  /** Something that is at x, z and moves: where will it be in his way when he comes there? */
  private put(x: number, z: number, vx: number, vz: number, along: number, across: number, heading: number): void {
    const { car: c } = this, v = Math.max(c.speed, 4)
    for (let i = 0; i < LOOKS; i++) {
      const t = Math.min((i * EVERY) / v, 2.5), ox = x + vx * t - this.x[i], oz = z + vz * t - this.z[i], far = ox * this.dx[i] + oz * this.dz[i]
      if (Math.abs(far) > 12) continue
      const off = Math.abs(Math.sin(turn(heading, Math.atan2(this.dx[i], this.dz[i])))), deep = along * (1 - off) + across * off
      if (Math.abs(far) > deep + EVERY / 2 + 0.4) continue
      const wide = across * (1 - off) + along * off + c.width / 2 + this.gap, side = -ox * this.dz[i] + oz * this.dx[i]
      if (Math.abs(side) < wide + 6) this.blocks[i].push({ from: side - wide, to: side + wide, speed: Math.max(0, vx * this.dx[i] + vz * this.dz[i]) })
    }
  }

  private cars(v: number): void {
    const { traffic, car: c } = this, s = Math.sin(c.heading), k = Math.cos(c.heading)
    for (const o of traffic.cars) {
      if (o === c || o.mode === 'parked') continue
      const ox = o.x - c.x, oz = o.z - c.z
      if (Math.abs(ox) > 70 || Math.abs(oz) > 70) continue
      const ahead = ox * s + oz * k
      if (ahead < -2 && Math.cos(o.heading - c.heading) > 0) continue // behind him
      // who hears him pulls over
      for (let i = 0; i < LOOKS; i += 2) if (flat(o.x - this.x[i], o.z - this.z[i]) < 6.5 && i * EVERY < HEARD) { traffic.makeRoom(o, c); break }
      // whoever is right in front of the bonnet, on whatever lane
      const right = -ox * k + oz * s, near = ahead - (o.length + c.length) / 2 - (o.racer ? 1.5 : 0)
      if (ahead > 0 && Math.abs(right) < (o.width + c.width) / 2 && Math.cos(o.heading - c.heading) > 0.5 && near < this.front) { this.front = near; this.theirs = o.speed }
      const same = o.lane === c.lane || c.route.includes(o.lane)
      // on his own lanes a car goes on along them, so only its speed along the way counts
      if (same && o.mode === 'drive') this.follows(o, v)
      else this.put(o.x, o.z, Math.sin(o.heading) * o.speed, Math.cos(o.heading) * o.speed, o.length / 2, o.width / 2, o.heading)
    }
  }

  /** A car ahead on his own way: metres ahead now, and where it will be when he has come there. */
  private follows(o: Car, v: number): void {
    const { traffic, car: c } = this, { ways } = traffic.lanes
    let far = o.s - c.s
    if (o.lane !== c.lane) { far += ways[c.lane].length; for (const id of c.route) { if (id === o.lane) break; far += ways[id].length } }
    if (far < 0) return
    const wide = (o.width + c.width) / 2 + this.gap, near = far - (o.length + c.length) / 2 - (o.racer ? 3 : 0) // two in a hurry keep a little more room
    if (Math.abs(o.side - c.side) < wide - this.gap && near < this.front) { this.front = near; this.theirs = o.speed }
    for (let i = 0; i < LOOKS; i++) {
      const at = i * EVERY, there = far + o.speed * Math.min(at / Math.max(v, 4), 4)
      if (Math.abs(there - at) < o.length / 2 + EVERY / 2 + 0.4) this.blocks[i].push({ from: o.side - wide, to: o.side + wide, speed: o.speed })
    }
  }

  private people(v: number): void {
    const { traffic, car: c } = this
    for (const p of traffic.walkers(c.x, c.z, 50)) {
      const vx = Math.sin(p.heading) * p.speed, vz = Math.cos(p.heading) * p.speed
      this.put(p.x, p.z, vx, vz, 0.5, 0.5, p.heading)
      // whoever is on the street runs
      if (flat(p.x - c.x, p.z - c.z) < v * 3 + 8) p.hurries = traffic.time + 1
    }
  }

  /** How far he gets when he goes over to this side, and how fast what stops him is. */
  private reach(to: number): [far: number, speed: number] {
    const { car: c } = this, half = c.width / 2 - (this.tight > 0 ? 0.6 : 0.1)
    for (let i = 0; i < LOOKS; i++) {
      const d = i * EVERY, at = c.side + clamp(to - c.side, -SWERVE * d, SWERVE * d)
      if (i && Math.abs(at) > 0.9 && (at - half < -this.left[i] || at + half > this.right[i])) return [d, 0]
      for (const b of this.blocks[i]) if (at > b.from && at < b.to) return [d, b.speed]
    }
    return [LOOKS * EVERY, this.top]
  }
}
