import type { HudState, Vec3 } from '../src/contracts.ts'
import { Game } from '../src/game/game.ts'
import type { Person } from '../src/sim/crowd.ts'
import { models, town } from './town.ts'

/**
 * A simple player. It looks at the nearest armed man it can see (that is all it knows more than a human), locks, and fires;
 * a careful one only when nobody else is within seven metres, and it turns the laser away when somebody comes too close
 * before the end. It holds the lock, and takes it again when it is lost.
 */
export function play(mission: number, seed: number, careful: boolean): { result: NonNullable<HudState['result']>; phase: string; because?: string } {
  const game = new Game(town, models)
  game.screen(390, 844)
  game.start(mission, seed); game.resume()
  const at: Vec3 = [0, 0, 0]
  let target: Person | null = null, waited = 0, away = false
  for (let i = 0; i < 60 * 900 && game.hud.phase === 'playing'; i++) {
    const { sim, control: c } = game, { drone, crowd } = sim
    if (careful && target && !away && sim.missile.active && sim.missile.tgo < 2.2 && sim.missile.tgo > 1.2) {
      let others = 0
      const { aim } = sim.missile
      crowd.around(aim[0], aim[2], 7, (p) => { if (!p.armed) others++ })
      if (others) {
        // where is nobody? eight directions, 28 metres from here
        let free = 1e9, x = 0, y = 0
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2
          let n = 0
          crowd.around(aim[0] + Math.cos(a) * 24, aim[2] + Math.sin(a) * 24, 9, () => n++)
          if (n < free) { free = n; drone.project(aim[0] + Math.cos(a) * 28, 0, aim[2] + Math.sin(a) * 28, at); x = at[0]; y = at[1] }
        }
        c.drag = true; c.fromX = x; c.fromY = y; away = true; target = null
      }
    }
    if (!sim.missile.active) away = false
    if (i % 6 === 0 && !away) {
      const seen = (p: Person) => p.alive && p.visible && !town.world.between(...drone.position, p.x, p.y + 1, p.z, false)
      if (target && (!target.alive || (!drone.mark && !seen(target)))) target = null
      if (!target && !sim.missile.active) {
        const [x, , z] = drone.target
        for (const p of sim.armed.men) if (seen(p) && (!target || Math.hypot(p.x - x, p.z - z) < Math.hypot(target.x - x, target.z - z))) target = p
        waited = 0
      }
      const mine = target && (target.car >= 0 ? drone.mark?.kind === 'car' && drone.mark.id === target.car : drone.mark?.kind === 'person' && drone.mark.id === target.id)
      if (target && !mine) {
        // bring him under the cross as a finger does, close enough to see the weapon, and tap on him
        drone.project(target.x, target.y + 0.9, target.z, at)
        if (Math.hypot(at[0], at[1]) > 0.02) { c.drag = true; c.fromX = Math.max(-2, Math.min(2, at[0])); c.fromY = Math.max(-0.45, Math.min(0.45, at[1])) }
        else if (drone.short > 0.6) c.pinch = drone.short / 0.6
        else { c.tap = true; c.tapX = at[0]; c.tapY = at[1] }
      }
      waited += 0.1
      if (target && mine && !sim.missile.active && drone.blockedFor === 0) {
        let others = 0
        const { x, z } = target
        crowd.around(x, z, 7, (p) => { if (!p.armed) others++ })
        if (!careful || others === 0 || waited > 90) game.fire()
      }
    }
    game.step()
    sim.events.length = 0
  }
  game.show()
  return { result: game.hud.result!, phase: game.hud.phase, because: game.hud.lostBecause }
}
