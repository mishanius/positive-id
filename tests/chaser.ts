import { Game } from '../src/game/game.ts'
import { Rng } from '../src/sim/math.ts'
import { models, town } from './town.ts'

const W = 390, H = 844, STEP = 1 / 60

/** What makes a player human: seconds until the hand follows the eye, how far beside it lands (CSS pixels), how fast it moves, and seconds to read a message. */
export interface Hands { delay: number; error: number; gain: number; fastest: number; reads: number }
/** somebody new: a third of a second late, and about two degrees beside, as the eye sees a phone: a good centimetre */
export const BEGINNER: Hands = { delay: 0.3, error: 47, gain: 3, fastest: 700, reads: 1 }

/** Somebody who sees where the man and his car were a moment ago, and drags the picture after them with a shaking finger. */
export class Chaser {
  readonly phases: string[] = []
  seconds = 0
  private who: Hands; private rng: Rng
  private past: [number, number][] = []; private out: [number, number, number] = [0, 0, 0]
  private ex = 0; private ey = 0; private stroke = 0; private lift = 0; private since = 0; private read = false; private near = 0; private driven = 0

  constructor(who: Hands, seed: number) { this.who = who; this.rng = new Rng(seed * 991) }

  /** How much of the time the cross was near the car. */
  get share(): number { return this.near / Math.max(this.driven, 1) }
  private gauss(): number { const { rng } = this; return (rng.next() + rng.next() + rng.next() + rng.next() - 2) * 1.73 }

  /** What the hands do before one step of the game; only while there is a chase. */
  act(game: Game): void {
    const s = game.hud.chase!, { control: c, sim } = game, { drone } = sim, { who, phases, past, out } = this, chase = sim.chase!
    if (s.phase !== phases[phases.length - 1]) { phases.push(s.phase); this.since = 0; this.read = false }
    this.since += STEP; this.seconds += STEP
    if (s.phase === 'car') { this.driven++; if (s.near) this.near++ }
    const k = Math.exp(-STEP / 0.8), kick = who.error * Math.sqrt(1 - k * k), what = s.phase === 'door' ? chase.man : chase.car
    this.ex = this.ex * k + this.gauss() * kick; this.ey = this.ey * k + this.gauss() * kick
    drone.project(what.x, what.y + 0.8, what.z, out)
    past.push([out[0] * H, out[1] * H]); if (past.length > who.delay * 60 + 1) past.shift()
    const [px, py] = past[0], inside = Math.abs(px) < W / 2 && Math.abs(py) < H * 0.4, far = Math.hypot(px + this.ex, py + this.ey)
    if ((s.phase === 'alert' || s.phase === 'lost') && this.since > who.reads && !this.read) { game.goto(s.x, s.z); this.read = true }
    else if (inside && (s.phase === 'door' || s.phase === 'car' || (s.phase === 'lost' && this.since > who.reads + 0.8) || (s.phase === 'approved' && !drone.mark))) {
      if (drone.short > 4.2 && this.since > 0.5) c.pinch = 1 + 1.2 * STEP
      if (this.lift > 0) this.lift -= STEP
      else if (far > 30) {
        const v = Math.min(who.fastest, far * who.gain) * STEP
        Object.assign(c, { drag: true, fromX: ((px + this.ex) / far) * (v / H), fromY: ((py + this.ey) / far) * (v / H) })
        // the finger comes to the edge, leaves the glass and begins again
        if ((this.stroke += v) > 220) { this.stroke = 0; this.lift = 0.14 }
      }
      if (s.phase === 'approved' && this.since > 0.7 && sim.steps % 40 === 0) Object.assign(c, { tap: true, tapX: out[0] + (this.gauss() * 14) / H, tapY: out[1] + (this.gauss() * 14) / H, drag: false })
    }
    if (s.phase === 'approved' && drone.mark?.id === chase.car.id && drone.state === 'locked' && drone.age > 0.7 && !sim.missile.active) game.fire()
  }
}

/** Only the chase of a level, from the alert to its end: `each` sees every step; without hands nobody does anything. */
export function hunt(level: number, seed: number, who: Hands | null, each?: (game: Game) => void): { game: Game; caught: boolean; phases: string[]; near: number; seconds: number } {
  const game = new Game(town, models), chaser = new Chaser(who ?? BEGINNER, seed), phases: string[] = []
  game.screen(W, H); game.start(level, seed); game.control.panX = 1e-5; game.step()
  // the radio breaks in at once instead of in the middle of the level
  Object.assign(game, { seconds: 121, calm: 9 })
  for (let i = 0; i < 60 * 240; i++) {
    const { chase: s } = game.show()
    if (!s) { if (phases.length) break; game.step(); continue }
    if (s.phase !== phases[phases.length - 1]) phases.push(s.phase)
    if (who) chaser.act(game)
    each?.(game)
    game.step(); game.sim.events.length = 0
  }
  return { game, caught: phases.includes('stopped'), phases, near: chaser.share, seconds: chaser.seconds }
}
