import type { HudState, SensorMode, TimeOfDay, Vec3 } from '../contracts.ts'
import { Chase } from '../sim/chase.ts'
import type { Person } from '../sim/crowd.ts'
import { type Control, settle, still, WIDE } from '../sim/drone.ts'
import { RAD, Rng, smooth, TAU } from '../sim/math.ts'
import { KIND } from '../sim/traffic.ts'
import { DEADLY, Simulation, STEP, type Town } from '../sim/simulation.ts'
import type { Sizes } from '../sim/sizes.ts'
import { MISSIONS, wave } from './missions.ts'
import { Danger } from './danger.ts'
import { Forecast } from './forecast.ts'
import { Progress } from './progress.ts'
import { Pursuit } from './pursuit.ts'
import { type Area, Reports } from './reports.ts'

type Tone = HudState['messages'][number]['tone']
/** the mission is lost when more than this many unarmed people are dead */
const LIMIT = 3
const MODES: SensorMode[] = ['day', 'whot', 'bhot']
/** seconds between the last hit and the end of the mission: the player wants to see it */
const ENDING = 3
/** after a hit: so many seconds to look at it, then the camera glides out in so many to this view, if nobody touches anything */
const REST = 4, OUT = 1.5, ROUND = WIDE / 12
/** the view from which the laser is seen to come down somewhere else, in degrees */
const CLEAR = 0.7
/** seconds after a lock in which another tap belongs to the one that took it */
const PAIR = 0.7
/** the clock of a level starts with the first touch, or after so many seconds */
const PATIENCE = 8
/** the chase begins when half of the armed men are down, or after so many seconds, and when it has been calm for so long after a missile */
const MIDDLE = 120, CALM = 5.5
/** after the hit on the wanted man the picture goes slowly for so many seconds of the game */
const SLOW = 0.3
/** waves of the endless watch for one, two and three stars */
const WAVES = [3, 5, 7]

/** What the overlay shows before anything has happened. */
export const nothing = (): HudState => ({
  mission: { number: 0, name: '', brief: '', timeLeft: 0 }, phase: 'playing', mode: 'day', zoom: 1, fov: 14, confirmed: false,
  lock: { state: 'off', x: 0.5, y: 0.5, w: 0, h: 0, blockedFor: 0 }, laser: { on: false, blocked: false }, missiles: { left: 0, total: 0, inFlight: false, tgo: 0 },
  armed: { left: 0, total: 0 }, unarmedKilled: 0, unarmedLimit: LIMIT, drone: { altitude: 0, heading: 0, speed: 0 },
  sight: { azimuth: 0, depression: 0, range: 0, lat: 0, lon: 0 }, footprint: [0, 0, 0, 0, 0, 0, 0, 0], messages: [],
})

/** One evening at the camera: missions, rules, score, and everything the overlay shows. */
export class Game {
  sim!: Simulation
  /** what the hands do; main.ts and the interface write into it */
  readonly control = still()
  mode: SensorMode = 'day'
  light: TimeOfDay = 'morning'
  readonly hud = nothing()

  private town: Town
  private sizes: Sizes
  private width = 1920; private height = 1080
  private seconds = 0
  private shots = 0; private hits = 0; private armedKilled = 0
  private wave = 1
  /** counts down after the decisive hit */
  private ending = -1
  /** seconds since the last hit, as long as nobody has touched anything; -1: nothing to do. And the view it began with */
  private rest = -1; private from = 0
  /** the second tap of this lock has been there */
  private paired = false
  private pending: { at: number; text: string; tone: Tone }[] = []
  private reports: Reports | null = null
  private danger!: Danger
  private forecast!: Forecast
  /** until when the button stays, so that it does not flicker; when somebody was last in danger; and whether something was locked a moment ago */
  private offered = -1; private alarm = -9; private held = false
  /** the laser is on its way to somewhere else until then, and the circle with it */
  private away = -1
  /** how often in a row somebody was found in the circle, ten times a second */
  private sure = 0
  private confirmed = new Set<number>()
  private lockWas = 'off'
  /** seconds since the level began */
  private age = 0
  /** the chase, while there is one; whether it is over, and how it ended */
  private pursuit: Pursuit | null = null
  private chased = false; private caught = false
  /** seconds since a missile was in the air, and since the wanted man was hit */
  private calm = 0; private struck = 9
  private rng = new Rng(1)
  /** the bus at the stop where somebody waits who will not get in, and when he was in the picture last; until when a moment is told, and which have been */
  private bus = -1; private glimpse = -9; private telling = 0; private told = new Set<string>()
  private progress: Progress
  private corner: Vec3 = [0, 0, 0]

  /** It begins at once, with the first level that is not won yet: always in the same way, because a still picture of it stands there while the page loads. */
  constructor(town: Town, sizes: Sizes, progress = new Progress()) {
    this.town = town; this.sizes = sizes; this.progress = progress
    const first = progress.next(MISSIONS.length)
    this.start(first, first)
  }

  /** The city around the centre has come. A level that somebody plays already goes on as it is, otherwise it begins again in all of it. */
  grow(town: Town): void {
    this.town = town
    const { waits, number } = this.hud.mission
    if (waits) this.start(number, number)
  }

  screen(width: number, height: number): void { this.width = width; this.height = height; this.sim.screen(width, height) }

  // ------------------------------------------------------------------------------------------ from screen to screen

  /** A level, running at once. Every start has another seed, so no two games are the same. */
  start(number: number, seed = fresh()): void {
    const n = Math.min(Math.max(1, Math.round(number)), MISSIONS.length), m = MISSIONS[n - 1], h = this.hud
    this.sim = new Simulation(this.town, this.sizes, { ...m.setup, seed })
    this.sim.screen(this.width, this.height)
    this.rng = new Rng(seed ^ 0xca5e)
    this.light = m.light
    h.phase = 'playing'; h.mission = { number: n, name: m.name, brief: m.brief, timeLeft: m.minutes * 60, waits: true, tip: m.tip, voice: m.voice }
    h.missiles.left = h.missiles.total = m.missiles
    delete h.result; delete h.lostBecause
    this.wave = 1
    this.reports = new Reports(this.sim, m.hint, seed, m.light !== 'night')
    this.look()
    this.mode = m.light === 'night' ? 'whot' : 'day'
    this.reset(this.sim.armed.men.length)
  }

  private reset(armed: number): void {
    const h = this.hud
    this.forecast = new Forecast(this.sim); delete h.hides
    this.danger = new Danger(this.sim); this.offered = this.away = -1; this.alarm = -9; this.held = false; h.steer = h.steered = h.nobody = false
    this.age = this.seconds = this.shots = this.hits = this.armedKilled = 0
    this.ending = this.rest = -1; this.pending = []; this.confirmed.clear(); this.lockWas = 'off'
    this.pursuit = null; this.chased = this.caught = false; this.calm = 0; this.struck = 9; delete h.chase; delete h.moment; this.bus = -1; this.glimpse = -9; this.told.clear()
    h.armed.left = h.armed.total = armed; h.unarmedKilled = 0; h.messages.length = 0
    h.hints = this.reports?.areas ?? []
    h.missiles.inFlight = false; h.laser.on = h.laser.blocked = false
    settle(this.control); this.control.circle = 0
    this.show()
  }

  /**
   * The mission begins over the area of an armed man, and from a side from which he can be seen: the houses and trees between him and the drone
   * are looked at for the next minute, while he walks on and the drone flies on. The nearest one who is seen for long enough is taken.
   */
  private look(): void {
    const { sim } = this, { armed, drone } = sim, { world } = this.town, from = Math.atan2(drone.position[2] - drone.centre[1], drone.position[0] - drone.centre[0])
    const far = (p: { x: number; z: number }): number => Math.hypot(p.x - armed.x, p.z - armed.z), SIDES = 24, LOOKS = 15, EVERY = 4
    const { view } = MISSIONS[this.hud.mission.number - 1]
    let best = -Infinity, at: Area | null = null, who: Person | null = null, angle = 0
    for (const p of armed.men) {
      const area = this.reports!.about(p)
      if (!area) continue
      const way = Array.from({ length: LOOKS }, (_, k) => { const at: [number, number] = [0, 0]; sim.crowd.later(p, k * EVERY, at); return at })
      for (let i = 0; i < SIDES; i++) {
        // the first view shows the man who does what is new in this level: somebody who sprints over the street, who waits for the bus, who opens his bag
        let free = -far(p) / 100 + ((armed.star ? p === armed.star : armed.runs(p)) ? 8 : 0)
        way.forEach(([x, z], k) => {
          const a = from + (i / SIDES) * TAU + (k * EVERY * drone.speed) / 1500
          // the first seconds count most
          if (!world.between(x, p.y + 1.2, z, area.x + Math.cos(a) * 1500, 1300, area.z + Math.sin(a) * 1500, true)) free += k < LOOKS / 3 ? 2 : 1
        })
        if (free > best) { best = free; at = area; who = p; angle = from + (i / SIDES) * TAU }
      }
    }
    // near him, but not on him: the player shall find him
    const near = view < 5 ? 0.6 : 1
    if (at && who) drone.place(who.x + (at.x - who.x) * near, who.z + (at.z - who.z) * near, angle, view * 1.6)
    drone.screen(this.width, this.height)
  }

  /** The player has tapped on the small map. Not while a missile needs the locked target. */
  goto(x: number, z: number): void {
    const { drone, missile } = this.sim, c = this.control
    if (this.hud.phase !== 'playing' || (missile.active && drone.mark)) return
    // three quarters of the area fill the width: so one can see who walks or drives there
    const area = this.hud.hints?.find((a) => Math.hypot(a.x - x, a.z - z) < a.r)
    c.go = true; c.goX = x; c.goZ = z; c.goWide = ((area?.r ?? 80) / 80) * 3.5
  }

  /** Two taps in a row: four times closer at the place of the first, which the camera is already on its way to. At the narrow end back out. */
  twice(): void {
    const { drone } = this.sim
    if (this.hud.phase !== 'playing') return
    this.paired = true
    this.control.zoom *= drone.short < drone.narrow * 1.6 ? drone.short / ROUND : 4
  }

  /**
   * The second of two slow taps. The camera has turned to the man since the first, so the finger lands beside him, on nobody or on somebody else:
   * it still belongs to the first, comes closer, and never lets go of him.
   */
  private pair(): void {
    const { control, sim: { drone } } = this
    if (drone.age < STEP * 1.5) this.paired = false
    if (!control.tap || !drone.mark || drone.age > PAIR) return
    control.tap = false
    if (!this.paired) this.twice()
  }

  resume(): void { if (this.hud.phase === 'paused') this.hud.phase = 'playing' }
  pause(): void { if (this.hud.phase === 'playing') { this.list(); this.hud.phase = 'paused' } }
  restart(): void { this.start(this.hud.mission.number) }
  next(): void { if (this.hud.phase === 'won') this.start(this.hud.mission.number + 1) }

  /** All levels for the list; none of them is locked. */
  private list(): void {
    const { progress } = this
    this.hud.levels = MISSIONS.map(({ name, place, light, clock, chase }, i) => ({ number: i + 1, name, place, light, clock, won: progress.has(i + 1, 'won'), open: true, stars: progress.stars(i + 1), of: chase ? 4 : 3 }))
  }

  setMode(m: SensorMode): void { this.mode = m }
  nextMode(): void { this.mode = MODES[(MODES.indexOf(this.mode) + 1) % 3] }

  fire(): void {
    const h = this.hud
    if (h.phase !== 'playing' || this.ending >= 0 || this.sim.missile.active || this.pursuit?.waits) return
    if (h.missiles.left > 0 || this.ordered) this.control.fire = true
  }

  /** The order to stop the wanted man is there: what is fired now is not taken from the missiles of the level. */
  private get ordered(): boolean { return !!this.pursuit?.free }

  /** How fast time goes in the picture: slowly for a second after the hit on the wanted man. */
  get pace(): number { return this.struck < SLOW ? 0.3 : 1 }

  // ------------------------------------------------------------------------------------------ time

  /** One step of 1/60 s. */
  step(): void {
    const h = this.hud, { sim, control } = this
    if (h.phase === 'paused') return
    if (h.phase !== 'playing') { settle(control); control.circle = 0 }
    if (h.phase === 'playing') { this.pair(); this.easeOut() }
    const own = touched(control)
    if (h.phase === 'playing') {
      this.age += STEP
      // while he reads the card the camera comes closer by itself, until he touches it
      if (h.mission.waits && !own && sim.drone.short > MISSIONS[h.mission.number - 1].view) control.pinch = 1 + 0.2 * STEP
      if (own || this.age > PATIENCE) h.mission.waits = false
    }
    const before = sim.events.length
    if (control.fire) { h.steered = false; if (!this.ordered) { h.missiles.left--; this.shots++ } }
    sim.step(control)
    settle(control)
    if (this.reports) {
      this.reports.step(STEP)
      h.nobody = this.reports.nobody
      if (this.reports.news) { this.say(this.reports.news, 'info'); this.reports.news = '' }
    }
    if (h.phase === 'playing') { this.care(own); this.hunt(); this.rules(before); if (sim.steps % 12 === 0) this.notice() }
    for (const m of h.messages) m.age += STEP
    while (h.messages.length && h.messages[0].age > 6) h.messages.shift()
    for (let i = 0; i < this.pending.length; i++) if (this.pending[i].at <= sim.time) { const [m] = this.pending.splice(i--, 1); this.say(m.text, m.tone) }
  }

  /** Somebody would die who should not: as long as there is time, the laser can be moved away. Who drags it away himself has done the same. */
  private care(own: boolean): void {
    const h = this.hud, { danger, sim: { missile, drone, steps, time } } = this
    if (steps % 6 === 0) { this.forecast.step(0.1); if (this.forecast.hides) h.hides = true; else delete h.hides }
    if (steps % 6 === 0) { danger.look(); this.sure = danger.unarmed > 0 ? this.sure + 1 : 0 }
    // nobody knows early what people will do: the button comes when there are six seconds left, and not for a guess of a moment
    if (danger.unarmed > 0) { this.alarm = time; if (missile.active && missile.tgo < 6 && this.sure > 4 && time > this.away) this.offered = time + 1 }
    h.steer = missile.active && missile.tgo > 1.5 && time < this.offered
    if (missile.active && !h.steered && own && this.held && !drone.mark && time - this.alarm < 3) this.moved()
    this.held = !!drone.mark
  }

  /** In the middle of the level the radio breaks in: somebody who is wanted leaves a house. */
  private hunt(): void {
    const h = this.hud, { sim, pursuit } = this, { chase: plan, light } = MISSIONS[h.mission.number - 1]
    this.calm = sim.missile.active ? 0 : this.calm + STEP; this.struck += STEP
    if (!plan || this.chased) return
    if (pursuit) {
      pursuit.step(); h.nobody = false
      if (pursuit.won && !this.caught) { this.caught = true; this.struck = this.rest = 0 }
      if (pursuit.over) { this.chased = true; this.pursuit = null; delete h.chase }
      return
    }
    if (this.calm < CALM || sim.steps % 30 || (h.armed.left > h.armed.total / 2 && this.seconds < MIDDLE)) return
    const house = (least: number, most: number, near: number): Chase | null => Chase.find(sim, this.rng, least, most, plan.alert, plan, near), chase = house(130, 330, 0.7) ?? house(130, 330, 0.25) ?? house(80, 500, 0.15)
    // no house far and wide: then there is no chase this time, and nobody loses anything by it
    if (!chase) { this.chased = this.caught = this.calm > CALM + 20; return }
    sim.chase = chase; this.pursuit = new Pursuit(sim, chase, plan, light !== 'night')
  }

  /** What one tells a friend about afterwards: the radio says a word when it happens. */
  private notice(): void {
    const h = this.hud, { sim } = this, { traffic, chase } = sim, p = sim.armed.star
    if (h.moment && sim.time > this.telling) delete h.moment
    // the bus comes, everybody gets in, and one stays
    if (p?.alive && p.blends && p.doing !== 'walk' && !this.told.has('bus')) {
      if (this.inPicture(p.x, p.y + 1, p.z)) this.glimpse = sim.time
      const bus = traffic.cars[this.bus]
      if (!bus) this.bus = traffic.cars.findIndex((c) => c.kind === KIND.bus && c.waits && Math.hypot(c.x - p.x, c.z - p.z) < 12)
      else if (Math.hypot(bus.x - p.x, bus.z - p.z) > 18) { if (sim.time - this.glimpse < 6) this.tell('bus'); this.bus = -1 }
    }
    if (chase?.stage !== 'drives' || this.pursuit?.state.phase !== 'car' || this.told.has('twins')) return
    const { car: c } = chase
    if (traffic.cars.some((o) => o !== c && o.kind === c.kind && o.colour === c.colour && o.mode === 'drive' && Math.hypot(o.x - c.x, o.z - c.z) < 45 && this.inPicture(o.x, o.y + 1, o.z)) && this.inPicture(c.x, c.y + 1, c.z)) this.tell('twins')
  }

  private tell(what: NonNullable<HudState['moment']>): void { this.hud.moment = what; this.told.add(what); this.telling = this.sim.time + 1.2 }

  private inPicture(x: number, y: number, z: number): boolean {
    this.sim.drone.project(x, y, z, this.corner)
    return Math.abs(this.corner[0]) < (0.5 * this.width) / this.height && Math.abs(this.corner[1]) < 0.45
  }

  private moved(): void { this.hud.steered = true; this.hud.steer = false; this.offered = -1; this.away = this.sim.time + 0.8; this.say('LASER MOVED. NOBODY GETS HURT.', 'good', 0.5) }

  /** One tap: the laser goes to the nearest ground without people, and the missile follows it. */
  steer(): void {
    const { danger, sim: { drone } } = this, to: Vec3 = [0, 0, 0]
    if (!this.hud.steer || !danger.refuge(to)) return
    drone.send(to[0], to[1], to[2])
    // at the narrowest view one would not see where it comes down
    if (drone.short < CLEAR) this.control.zoom *= drone.short / CLEAR
    this.held = false; this.moved()
  }

  /** After a hit the next man is far away, and so close to the smoke nobody finds him: the camera glides out by itself. Any touch stops it for good. */
  private easeOut(): void {
    if (this.rest < 0) return
    const { control: c, sim: { drone } } = this, was = smooth((this.rest - REST) / OUT)
    if (touched(c)) { this.rest = -1; return }
    this.rest += STEP
    if (this.rest < REST) { this.from = drone.short; return }
    if (this.from < ROUND) c.pinch = (this.from / ROUND) ** (smooth((this.rest - REST) / OUT) - was)
    if (this.rest > REST + OUT) this.rest = -1
  }

  private say(text: string, tone: Tone, later = 0): void {
    if (later > 0) { this.pending.push({ at: this.sim.time + later, text, tone }); return }
    this.hud.messages.push({ text, tone, age: 0 })
    if (this.hud.messages.length > 5) this.hud.messages.shift()
  }

  private rules(before: number): void {
    const h = this.hud, { sim } = this
    let armed = 0, unarmed = 0, impact = false
    for (let i = before; i < sim.events.length; i++) {
      const e = sim.events[i]
      if (e.type === 'impact') impact = true
      if (e.type === 'death' && e.person !== sim.chase?.man.id) { if (e.armed) armed++; else unarmed++ }
    }
    // the clock stands while he is chased
    if (!h.mission.waits && !this.pursuit) { this.seconds += STEP; h.mission.timeLeft = Math.max(0, h.mission.timeLeft - STEP) }
    this.armedKilled += armed; h.unarmedKilled += unarmed; h.armed.left -= armed
    if (impact) {
      if (armed) { this.hits++; this.rest = 0 }
      if (unarmed) this.say(unarmed === 1 ? 'UNARMED PERSON KILLED' : `${unarmed} UNARMED PEOPLE KILLED`, 'bad')
      if (armed) this.say(armed === 1 ? 'TARGET HIT' : `${armed} TARGETS HIT`, 'good', unarmed ? 1.6 : 0)
      else if (!unarmed && !h.steered && !(this.pursuit && sim.chase!.car.mode === 'wreck')) this.say('MISSED', 'warn')
      if (armed && h.armed.left > 0) this.say(h.armed.left === 1 ? '1 ARMED MAN LEFT' : `${h.armed.left} ARMED MEN LEFT`, 'info', unarmed ? 3.4 : 1.8)
    }
    this.watchLock()

    if (this.ending >= 0) { if ((this.ending -= STEP) < 0) this.finish(); return }
    const lost = h.unarmedKilled > LIMIT ? 'unarmed' : sim.missile.active || h.armed.left <= 0 || this.pursuit ? undefined : h.missiles.left <= 0 ? 'missiles' : h.mission.timeLeft <= 0 ? 'fuel' : undefined
    if (lost) { h.lostBecause = lost; this.ending = lost === 'fuel' ? 0.5 : ENDING }
    else if (h.armed.left <= 0) { if (h.mission.number === MISSIONS.length) this.nextWave(); else if (this.chased || !MISSIONS[h.mission.number - 1].chase) this.ending = ENDING }
  }

  private watchLock(): void {
    const { drone } = this.sim
    if (drone.state !== this.lockWas) {
      if (drone.state === 'locked') this.say('LOCKED', 'info')
      else if (drone.state === 'blocked') this.say('VIEW BLOCKED', 'warn')
      else if (drone.state === 'lost') this.say('LOCK LOST', 'warn')
      this.lockWas = drone.state
    }
    const sure = this.sim.resting >= 1
    this.hud.confirmed = sure
    if (sure && !this.confirmed.has(this.sim.suspect)) { this.confirmed.add(this.sim.suspect); this.say('WEAPON CONFIRMED', 'good') }
  }

  private nextWave(): void {
    const w = wave(++this.wave), h = this.hud
    const n = this.sim.armed.reinforce(w)
    h.armed.left += n; h.armed.total += n
    h.missiles.left += w.missiles; h.missiles.total = h.missiles.left; h.mission.timeLeft += w.seconds
    this.say(`WAVE ${this.wave}: ${n} ARMED MEN, ${w.missiles} NEW MISSILES`, 'info', 3)
  }

  private finish(): void {
    const h = this.hud, won = !h.lostBecause, targets = Math.max(1, h.armed.total), minutes = MISSIONS[h.mission.number - 1].minutes * 60
    const score = Math.max(0, Math.round(this.armedKilled * 1000 + (won ? h.missiles.left * 250 + h.mission.timeLeft * 5 : 0) - h.unarmedKilled * 1500))
    // no innocent dead is what counts; the best grade also needs a steady hand and little time
    const endless = h.mission.number === MISSIONS.length
    const grade = endless ? (this.wave > 6 ? 'S' : this.wave > 4 ? 'A' : this.wave > 2 ? 'B' : this.wave > 1 ? 'C' : 'D')
      : !won ? 'D' : h.unarmedKilled > 1 ? 'C' : h.unarmedKilled ? 'B' : this.shots <= targets && h.mission.timeLeft > minutes * 0.4 ? 'S' : 'A'
    const n = h.mission.number, stars = endless ? { won: this.wave >= WAVES[0], clean: this.wave >= WAVES[1], fast: this.wave >= WAVES[2] } : { won, clean: won && !h.unarmedKilled, fast: won && this.seconds <= MISSIONS[n - 1].fast, ...(MISSIONS[n - 1].chase ? { chase: won && this.caught } : {}) }
    this.progress.add(n, stars)
    h.result = { shots: this.shots, hits: this.hits, armedKilled: this.armedKilled, unarmedKilled: h.unarmedKilled, seconds: Math.round(this.seconds), score, grade, stars, ...(endless ? { waves: this.wave - 1 } : {}), ...(won ? { next: { number: n + 1, name: MISSIONS[n].name } } : {}) }
    h.phase = won ? 'won' : 'lost'
    this.list()
    this.ending = -1
  }

  // ------------------------------------------------------------------------------------------ what the overlay shows

  /** Fills the state for the interface, once a picture. */
  show(): HudState {
    const h = this.hud, { sim } = this, { drone, missile } = sim, [px, py, pz] = drone.position, [tx, , tz] = drone.target, [vx, vy, vz] = drone.view
    h.mode = this.mode; h.fov = drone.fov; h.zoom = WIDE / drone.short
    h.lock.state = drone.state; h.lock.blockedFor = drone.blockedFor
    this.gate(); this.ring()
    if (this.pursuit) h.chase = this.pursuit.show(this.width, this.height)
    h.laser.on = missile.active; h.laser.blocked = missile.active && drone.blockedFor > 0.2
    h.missiles.inFlight = missile.active; h.missiles.tgo = missile.active ? missile.tgo : 0
    const heading = Math.atan2(px - drone.centre[0], pz - drone.centre[1])
    h.drone.altitude = py; h.drone.speed = Math.abs(drone.speed); h.drone.heading = heading - Math.sign(drone.speed) * Math.PI / 2
    h.sight.azimuth = Math.atan2(vx, vz); h.sight.depression = Math.asin(-vy); h.sight.range = drone.range
    const { origin } = this.town.world.city
    h.sight.lat = origin.lat - tz / 111320; h.sight.lon = origin.lon + tx / (111320 * Math.cos(origin.lat * RAD))
    const w = this.width / this.height / 2, c = this.corner
    for (let i = 0; i < 4; i++) {
      drone.ray(i === 0 || i === 3 ? -w : w, i < 2 ? -0.5 : 0.5, c)
      const t = c[1] < -0.02 ? Math.min(-py / c[1], 6000) : 6000
      h.footprint[i * 2] = px + c[0] * t; h.footprint[i * 2 + 1] = pz + c[2] * t
    }
    return h
  }

  /** The circle of the blast as the screen shows it. */
  private ring(): void {
    const h = this.hud, { drone } = this.sim, { unarmed, at } = this.danger
    if (unarmed < 0) { delete h.danger; return }
    const tall = (2 * DEADLY) / drone.height
    drone.project(at[0], at[1], at[2], this.corner)
    h.danger = { x: 0.5 + (this.corner[0] * this.height) / this.width, y: 0.5 + this.corner[1], w: (tall * this.height) / this.width, h: tall * -drone.view[1], unarmed }
  }

  /** The frame around the locked target: its middle and its size as shares of the picture. */
  private gate(): void {
    const { drone, traffic } = this.sim, { lock } = this.hud, m = drone.mark
    const size = m?.kind === 'car' ? traffic.cars[m.id].length * 1.1 : 2.3
    lock.h = size / drone.height; lock.w = (lock.h * this.height) / this.width
    drone.project(drone.aim[0], drone.aim[1], drone.aim[2], this.corner)
    lock.x = 0.5 + (this.corner[0] * this.height) / this.width; lock.y = 0.5 + this.corner[1]
  }
}

/** Does the player do anything at this moment? */
const touched = (c: Control): boolean => c.drag || c.tap || c.lock || c.fire || c.go || c.circle !== 0 || c.pinch !== 1 || c.zoom !== 1 || c.panX !== 0 || c.panY !== 0

/** Another seed for every start. */
const fresh = (): number => Math.floor(Math.random() * 1e9)
