import type { GameEvent, HudState } from '../contracts.ts'
import { outlook } from '../ui/areas.ts'
import { begun } from '../ui/begun.ts'
import type { SoundName } from './table.ts'

/** What the radio wants to say: any of these lines. */
export interface Cue {
  lines: SoundName[]
  /** 3 cuts off whatever is being said, 2 cuts off 1 and 0, 1 waits its turn, 0 is only said into silence */
  rank: 0 | 1 | 2 | 3
  /** seconds until it is said, and how long it may wait for its turn after that */
  after: number
  patience: number
}
/** seconds the first line of a level waits: a page is silent until somebody touches it */
const HELLO = 45
/** who is in need of a friendly word during a chase: after so many seconds, and again after so many more */
const HELP = { alert: ['go', 5], car: ['slip', 3], approved: ['now', 6] } as const, AGAIN = 14
export interface Orders { say: Cue[]; play: SoundName[] }

const cue = (rank: Cue['rank'], lines: SoundName[], after = 0, patience = 1.2): Cue => ({ rank, lines, after, patience })

/**
 * Listens to the game and decides what the two voices say and which effects are heard. No sound in here, so it can be tested.
 * The controller speaks about the mission, the pilot beside you about the camera and the flight. Both stay calm and are never in the way.
 */
export class Radio {
  private seen = { moment: '', hides: false, steer: false, steered: false, phase: '', mission: 0, mode: '', lock: 'off', blocked: false, flying: false, left: 0, armed: 0, killed: 0, time: 0, heading: 0 }
  /** what the last missile did, collected for a moment before anybody speaks about it */
  private blast: { armed: number; unarmed: number; car: boolean; /** the laser was moved away on purpose */ moved: boolean; wait: number } | null = null
  private announced = false
  /** how often it has been said that the laser follows by itself; and when somebody last stood too close */
  private taught = 0; private warnedAt = -99
  /** seconds since the map was spoken about, and since the camera looked into a marked area; and how fresh the newest report was */
  private spoken = 99; private astray = 0; private fresh = 1
  private held = 0
  private hands = false
  private turnedAt = -99
  private turning = 0
  private clock = 0
  private greeted = new Set<number>()
  /** the chase: its part, whether the man has been seen, whether the car has been followed half of the way, and how long help has been needed */
  private hunt = { phase: '', met: false, half: false, need: 0 }

  /** the messages of the game that have been heard already */
  private known = new WeakSet<HudState['messages'][number]>()

  /** Every picture. */
  listen(s: HudState, events: GameEvent[], dt: number): Orders {
    const say: Cue[] = [], play: SoundName[] = [], w = this.seen
    this.clock += dt
    const news = s.messages.filter((m) => !this.known.has(m) && m.age < 0.5)
    const fresh = (start: string): boolean => news.some((m) => m.text.startsWith(start))
    for (const m of news) this.known.add(m)
    const playing = s.phase === 'playing'

    if (begun(s, w)) this.begin(s, say)
    if (s.phase !== w.phase) {
      if (s.phase === 'won') say.push(cue(3, s.result?.stars.clean ? ['perfect', 'clear2'] : ['clear1', 'clear2'], 0.4, 3))
      if (s.phase === 'lost') say.push(cue(3, [s.lostBecause === 'fuel' ? 'overFuel' : 'over'], 0.4, 3))
    }
    if (playing) {
      if (w.phase === 'playing' && s.mode !== w.mode) play.push('film')
      this.lock(s, say, play)
      this.flight(s, events, dt, say, play)
      if (s.steer && !w.steer) { this.warnedAt = this.clock; say.push(cue(3, ['steer'], 0, 0.6)) }
      else if (s.danger?.unarmed && !s.missiles.inFlight && this.clock - this.warnedAt > 20) { this.warnedAt = this.clock; say.push(cue(2, ['civilians'], 0.4, 1.5)) }
      if (fresh('LASER MOVED')) say.push(cue(3, ['moved'], 0.1, 2.6))
      if (fresh('WEAPON CONFIRMED')) say.push(cue(2, ['weapon', 'eyes'], 0.1))
      this.chase(s, dt, say)
      if (!s.chase) this.areas(s, dt, say)
      // a moment of this level, told once by the line that has its name
      if (s.moment && s.moment !== w.moment) say.push(cue(2, [s.moment], 0.2, 3))
      if (s.hides && !w.hides) say.push(cue(2, ['hides'], 0.1, 1))
      if (fresh('WAVE')) say.push(cue(1, ['wave'], 0.2, 4))
      if (w.phase === 'playing') {
        for (const [at, line] of [[120, 'fuel2'], [60, 'fuel1']] as const) if (w.time > at && s.mission.timeLeft <= at) say.push(cue(1, [line], 0, 6))
        this.turn(s, dt, say)
      }
    }
    Object.assign(w, { moment: s.moment ?? '', hides: !!s.hides, steer: !!s.steer, steered: !!s.steered, phase: s.phase, mission: s.mission.number, mode: s.mode, lock: s.lock.state, blocked: s.laser.blocked, flying: s.missiles.inFlight, left: s.missiles.left, armed: s.armed.left, killed: s.unarmedKilled, time: s.mission.timeLeft, heading: s.drone.heading })
    return { say, play }
  }

  private begin(s: HudState, say: Cue[]): void {
    const n = s.mission.number
    this.blast = null; this.announced = this.hands = false; this.held = 0; this.turning = 0
    this.spoken = 12; this.astray = 0; this.fresh = 1
    // who starts again knows the city: the greeting is for the first time only
    if (this.greeted.has(n)) return
    this.greeted.add(n)
    const line = s.mission.voice ?? 'orders'
    say.push(cue(1, [line], 0.9, HELLO))
    if (['start2', 'start3', 'start5', 'crowd'].includes(line)) say.push(cue(0, ['civilians'], 9, 8))
  }

  /** The stage in the middle of a level: every part has its words, and who needs help gets a friendly one. What is said after the hit is decided with the blast. */
  private chase(s: HudState, dt: number, say: Cue[]): void {
    const c = s.chase, h = this.hunt
    if (!c) { this.hunt = { phase: '', met: false, half: false, need: 0 }; return }
    if (c.phase !== h.phase) {
      if (c.phase === 'alert') say.push(cue(3, ['alert1', 'alert2'], 0.1, 3))
      if (c.phase === 'car') say.push(cue(3, [h.phase === 'lost' ? 'him' : 'car'], 0.1, 2))
      if (c.phase === 'lost') say.push(cue(3, [h.phase === 'car' ? 'news' : 'late'], 0.1, 3))
      if (c.phase === 'approved') say.push(cue(3, ['cleared'], 0, 3))
      if (c.phase === 'away') say.push(cue(3, ['escaped'], 0.2, 3))
      h.phase = c.phase; h.need = 0
    }
    // about the man only when he is in the picture
    if (c.phase === 'door' && c.mark && !h.met) { h.met = true; say.push(cue(3, ['him'], 0, 2)) }
    if (c.phase === 'car' && c.follow >= 0.5 && !h.half) { h.half = true; say.push(cue(1, ['keep'], 0, 2)) }
    if (c.phase !== 'alert' && c.phase !== 'car' && c.phase !== 'approved') return
    const need = c.phase === 'alert' ? !c.mark : c.phase === 'car' ? !c.near : s.lock.state === 'off' && !s.missiles.inFlight, [line, after] = HELP[c.phase]
    h.need = need ? h.need + dt : Math.min(0, h.need + dt)
    if (h.need > after) { h.need = after - AGAIN; say.push(cue(1, [line], 0, 2)) }
  }

  /** The marked areas on the map: a word when there is a new one, and a friendly one for who looks elsewhere for long. */
  private areas(s: HudState, dt: number, say: Cue[]): void {
    this.spoken += dt
    if (!s.hints?.length) return
    const fresh = Math.max(...s.hints.map((h) => h.fresh)), news = fresh > this.fresh + 0.3
    this.fresh = fresh
    const { inside } = outlook(s), busy = s.lock.state !== 'off' || s.missiles.inFlight
    this.astray = inside >= 0 || busy ? 0 : this.astray + dt
    if (this.spoken < 20 || busy) return
    if (news) { this.spoken = 0; say.push(cue(1, ['news'], 0.2, 4)) }
    else if (this.astray > 12) { this.spoken = 0; this.astray = -30; say.push(cue(0, ['area'], 0, 6)) }
  }

  private lock(s: HudState, say: Cue[], play: SoundName[]): void {
    const now = s.lock.state, was = this.seen.lock
    if (now === 'locked' && was !== 'locked') {
      if (was !== 'blocked') { play.push('lock'); say.push(cue(1, ['locked1', 'locked2'], 0.12, 0.6)); this.held = 0 }
    }
    if (now === 'blocked' && was !== 'blocked') say.push(cue(2, s.laser.on ? ['beam', 'blocked1'] : ['blocked1', 'blocked2'], 0, 0.6))
    if (now === 'lost' && was !== 'lost') say.push(cue(2, ['lost1', 'lost2'], 0, 0.8))
  }

  private flight(s: HudState, events: GameEvent[], dt: number, say: Cue[], play: SoundName[]): void {
    const m = s.missiles, w = this.seen
    // a friendly word once a mission, when somebody is held for a while and nobody has seen a weapon yet
    if (s.lock.state === 'locked' && !m.inFlight && !s.confirmed) { this.held += dt; if (this.held > 3.5 && !this.hands) { this.hands = true; say.push(cue(0, ['hands'])) } }

    if (m.inFlight && !w.flying) { play.push('laser', 'launch'); say.push(cue(3, ['away1', 'away2'], 0.35)); this.announced = false }
    if (m.inFlight && m.tgo < 6.9 && m.tgo > 6 && !this.announced) { this.announced = true; this.stay(s, say) }
    if (m.inFlight && w.flying && m.tgo <= 5.2 && m.tgo + dt > 5.2) say.push(cue(2, ['five'], 0, 0.3))

    for (const e of events) {
      // a parked car may burn beside a man: the target was a car only when the missile came down on one
      if (e.type === 'impact') { play.push('impact'); this.blast ??= { armed: 0, unarmed: 0, car: e.surface === 'vehicle', moved: w.steered || !!s.steered, wait: 0.9 } }
      if (e.type === 'death' && this.blast) { if (e.armed) this.blast.armed++; else this.blast.unarmed++ }
    }
    const b = this.blast
    if (!b || (b.wait -= dt) > 0) return
    this.blast = null
    if (s.unarmedKilled > s.unarmedLimit) return // the mission ends, and that is said then
    // he was the one everybody was after: nobody counts the others now
    if (s.chase?.phase === 'stopped' && !b.unarmed) { say.push(cue(3, ['stopped1', 'stopped2'], 0, 3)); return }
    if (b.unarmed) say.push(cue(3, [(['unarmed1', 'unarmed2', 'unarmed3'] as const)[Math.min(3, s.unarmedKilled) - 1]], 0.5))
    else if (!b.armed) { if (!b.moved) say.push(cue(3, ['missed1', 'missed2'])) }
    else say.push(cue(3, b.car ? ['vehicle'] : ['good', 'down']))
    const more = b.unarmed ? 2.6 : 0.3
    if (b.armed && (s.armed.left === 1 || s.armed.left === 2)) say.push(cue(1, [s.armed.left === 1 ? 'left1' : 'left2'], more, 4))
    if (m.left === 1 && s.armed.left > 0) say.push(cue(1, ['last'], more + 0.4, 5))
  }

  /** In the middle of the flight: with a lock there is nothing to do but wait, which has to be said only twice; by hand it is always worth a word. */
  private stay(s: HudState, say: Cue[]): void {
    if (s.laser.blocked || s.lock.state === 'blocked' || s.steered || s.danger?.unarmed) return
    if (s.lock.state !== 'locked') say.push(cue(1, ['hold'], 0, 0.8))
    else if (s.chase) say.push(cue(1, ['road'], 0, 0.8))
    else if (this.taught < 2) { this.taught++; say.push(cue(1, ['wait'], 0, 0.8)) }
  }

  /** The pilot answers when the player asks for another side: the circle has changed its direction. */
  private turn(s: HudState, dt: number, say: Cue[]): void {
    if (dt <= 0) return
    const d = s.drone.heading - this.seen.heading, rate = Math.atan2(Math.sin(d), Math.cos(d)) / dt, way = Math.abs(rate) < 0.004 ? 0 : Math.sign(rate)
    if (way && this.turning && way !== this.turning && this.clock - this.turnedAt > 25) { this.turnedAt = this.clock; say.push(cue(0, ['turn'])) }
    if (way) this.turning = way
  }
}
