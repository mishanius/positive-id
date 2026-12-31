import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Frames } from '../src/game/frame.ts'
import { Game } from '../src/game/game.ts'
import { MISSIONS } from '../src/game/missions.ts'
import { Rng } from '../src/sim/math.ts'
import { models, town } from './town.ts'

test('clumsy hands: tapping, dragging, zooming, locking and firing at random never break anything', () => {
  for (let mission = 1; mission <= MISSIONS.length; mission++) {
    const game = new Game(town, models), frames = new Frames(), rng = new Rng(mission * 77)
    game.screen(390, 844); game.start(mission, mission + 100); game.resume()
    for (let i = 0; i < 60 * 100; i++) {
      const c = game.control
      if (rng.chance(0.05)) { c.tap = true; c.tapX = rng.range(-0.3, 0.3); c.tapY = rng.range(-0.6, 0.6) }
      if (rng.chance(0.1)) { c.drag = true; c.fromX = rng.range(-1, 1); c.fromY = rng.range(-1, 1); c.toX = rng.range(-1, 1); c.toY = rng.range(-1, 1) }
      if (rng.chance(0.08)) { c.pinch = Math.exp(rng.range(-3, 3)); c.pinchX = rng.range(-0.3, 0.3); c.pinchY = rng.range(-0.6, 0.6) }
      if (rng.chance(0.05)) c.zoom = Math.exp(rng.range(-3, 3))
      if (rng.chance(0.1)) { c.panX = rng.range(-2, 2); c.panY = rng.range(-2, 2) }
      if (rng.chance(0.03)) c.lock = true
      if (rng.chance(0.01)) game.goto(rng.range(-900, 900), rng.range(-900, 900))
      if (rng.chance(0.01)) c.circle = (rng.int(3) - 1) as -1 | 0 | 1
      if (rng.chance(0.02)) game.fire()
      if (rng.chance(0.002)) { const w = rng.range(320, 2600); game.screen(w, w * rng.range(0.4, 2.2)) }
      if (rng.chance(0.001)) { game.pause(); game.resume() }
      frames.keep(game.sim)
      game.step()
      if (i % 2) {
        const f = frames.fill(game.sim, rng.next(), 'day', 'noon', 1 / 30), h = game.show(), { drone } = game.sim
        for (const v of [...f.camera.position, ...f.camera.target, f.camera.fov, f.laser.x, f.missile.x, f.missile.y, h.lock.x, h.lock.w, h.sight.range, h.zoom, ...h.footprint]) assert.ok(Number.isFinite(v), `mission ${mission}, step ${i}: ${JSON.stringify(h)}`)
        assert.ok(Math.abs(drone.target[0]) < town.world.reach + 120 && Math.abs(drone.target[2]) < town.world.reach + 120 && drone.target[1] < 160 && f.camera.fov > 0.1 && f.camera.fov < 100, `mission ${mission}, step ${i}: ${drone.target} fov ${f.camera.fov}`)
        assert.ok(f.camera.position[1] > 1000 && drone.view[1] < -0.25, `it looks at the city: ${drone.view}`)
        game.sim.events.length = 0
      }
      if (i % 600 === 0) {
        for (const p of game.sim.crowd.list) assert.ok(Number.isFinite(p.x + p.y + p.z + p.heading + p.phase), `person ${p.id} ${p.doing}`)
        for (const q of game.sim.traffic.cars) assert.ok(Number.isFinite(q.x + q.z + q.heading + q.speed + q.steer + q.roll), `car ${q.id} ${q.mode}`)
      }
      if (game.hud.phase !== 'playing') { game.start(mission, i); game.resume() }
    }
  }
})
