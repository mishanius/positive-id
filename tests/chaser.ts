import { Game } from '../src/game/game.ts'
import { Rng } from '../src/sim/math.ts'
import { models, town } from './town.ts'

const W = 390, H = 844, STEP = 1 / 60

/** What makes a player human: seconds until the hand follows the eye, how far beside it lands (CSS pixels), how fast it moves, and seconds to read a message. */
export interface Hands { delay: number; error: number; gain: number; fastest: number; reads: number }
/** somebody new: a third of a second late, and about two degrees beside, as the eye sees a phone: a good centimetre */
export const BEGINNER: Hands = { delay: 0.3, error: 47, gain: 3, fastest: 700, reads: 1 }

/** The chase of a level, played by somebody who sees where the man and his car were a moment ago and drags the picture after them with a shaking finger. */
export function hunt(level: number, seed: number, who: Hands | null, each?: (game: Game) => void): { game: Game; caught: boolean; phases: string[]; near: number; seconds: number } {
  const game = new Game(town, models), { control: c } = game
  game.screen(W, H); game.start(level, seed); c.panX = 1e-5; game.step()
  // the radio breaks in at once instead of in the middle of the level
  Object.assign(game, { seconds: 121, calm: 9 })
  const rng = new Rng(seed * 991), gauss = (): number => (rng.next() + rng.next() + rng.next() + rng.next() - 2) * 1.73, past: [number, number][] = [], out: [number, number, number] = [0, 0, 0], phases: string[] = []
  let ex = 0, ey = 0, stroke = 0, lift = 0, since = 0, read = false, near = 0, seconds = 0, driven = 0
  for (let i = 0; i < 60 * 240; i++) {
    const { chase: s } = game.show(), { sim } = game, { drone } = sim
    if (!s) { if (phases.length) break; game.step(); continue }
    if (s.phase !== phases[phases.length - 1]) { phases.push(s.phase); since = 0; read = false }
    since += STEP; seconds += STEP
    if (s.phase === 'car') { driven++; if (s.near) near++ }
    const k = Math.exp(-STEP / 0.8), kick = (who?.error ?? 0) * Math.sqrt(1 - k * k), chase = sim.chase!, what = s.phase === 'door' ? chase.man : chase.car
    ex = ex * k + gauss() * kick; ey = ey * k + gauss() * kick
    drone.project(what.x, what.y + 0.8, what.z, out)
    past.push([out[0] * H, out[1] * H]); if (past.length > (who?.delay ?? 0) * 60 + 1) past.shift()
    const [px, py] = past[0], inside = Math.abs(px) < W / 2 && Math.abs(py) < H * 0.4, far = Math.hypot(px + ex, py + ey)
    if (who && (s.phase === 'alert' || s.phase === 'lost') && since > who.reads && !read) { game.goto(s.x, s.z); read = true }
    else if (who && inside && (s.phase === 'door' || s.phase === 'car' || (s.phase === 'lost' && since > who.reads + 0.8) || (s.phase === 'approved' && !drone.mark))) {
      if (drone.short > 4.2 && since > 0.5) c.pinch = 1 + 1.2 * STEP
      if (lift > 0) lift -= STEP
      else if (far > 30) {
        const v = Math.min(who.fastest, far * who.gain) * STEP
        Object.assign(c, { drag: true, fromX: ((px + ex) / far) * (v / H), fromY: ((py + ey) / far) * (v / H) })
        // the finger comes to the edge, leaves the glass and begins again
        if ((stroke += v) > 220) { stroke = 0; lift = 0.14 }
      }
      if (s.phase === 'approved' && since > 0.7 && i % 40 === 0) Object.assign(c, { tap: true, tapX: out[0] + (gauss() * 14) / H, tapY: out[1] + (gauss() * 14) / H, drag: false })
    }
    if (who && s.phase === 'approved' && drone.mark?.id === chase.car.id && drone.state === 'locked' && drone.age > 0.7 && !sim.missile.active) game.fire()
    each?.(game)
    game.step(); sim.events.length = 0
  }
  return { game, caught: phases.includes('stopped'), phases, near: near / Math.max(driven, 1), seconds }
}
