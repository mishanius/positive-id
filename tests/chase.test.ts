import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MISSIONS } from '../src/game/missions.ts'
import { still } from '../src/sim/drone.ts'
import { Racer } from '../src/sim/racer.ts'
import { Simulation } from '../src/sim/simulation.ts'
import type { Car } from '../src/sim/traffic.ts'
import { BEGINNER, hunt } from './chaser.ts'
import { level, models, town } from './town.ts'

const LEVELS = MISSIONS.map((m, i) => (m.chase ? i + 1 : 0)).filter(Boolean)
const corners = (c: Car, less: number): [number, number][] => [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => { const s = Math.sin(c.heading), k = Math.cos(c.heading), l = (c.length / 2 - less) * a, w = (c.width / 2 - less) * b; return [c.x + s * l - k * w, c.z + k * l + s * w] })
/** Two cars touch when no side of either has all corners of one in front of it and all of the other behind it. */
function touch(a: Car, b: Car): boolean {
  const p = corners(a, 0.1), q = corners(b, 0.1)
  return [a, b].every((c) => [[Math.sin(c.heading), Math.cos(c.heading)], [-Math.cos(c.heading), Math.sin(c.heading)]].every(([x, z]) => {
    const u = p.map(([i, j]) => i * x + j * z), v = q.map(([i, j]) => i * x + j * z)
    return Math.max(...u) >= Math.min(...v) && Math.max(...v) >= Math.min(...u)
  }))
}

test('who flees in a car is fast, never stuck, never beside the street, runs nobody over and hardly touches another car', () => {
  let speed = 0, steps = 0, touched = 0, beside = 0, longest = 0
  for (const [seed, top, mission] of [[1, 14, 3], [2, 14, 2], [3, 17, level('dust')], [4, 19, 2], [8, 16, level('dust')]]) {
    const sim = new Simulation(town, models, { ...MISSIONS[mission - 1].setup, seed }), { traffic, crowd } = sim, car = traffic.create(1), hands = still()
    car.armed = true; assert.ok(traffic.drop(car))
    car.racer = new Racer(traffic, car, top, (s, out) => sim.drone.later(s, out))
    for (let i = 0, stands = 0; i < 60 * 40; i++) {
      sim.drone.pose({ x: car.x, z: car.z, short: 3 }); sim.step(hands)
      speed += car.speed; steps++; stands = car.speed < 1 ? stands + 1 / 60 : 0; longest = Math.max(longest, stands)
      if (i % 3) continue
      traffic.near(car.x, car.z, (o) => { if (o !== car && touch(car, o)) touched += 3 })
      const s = Math.sin(car.heading), k = Math.cos(car.heading)
      crowd.around(car.x, car.z, 3, (p) => assert.ok(Math.abs((p.x - car.x) * s + (p.z - car.z) * k) > car.length / 2 || Math.abs(-(p.x - car.x) * k + (p.z - car.z) * s) > car.width / 2, `seed ${seed}: somebody is run over after ${i / 60} s`))
      if (corners(car, 0.3).some(([x, z]) => !['asphalt', 'parking'].includes(town.world.ground.layer(x, z) ?? ''))) beside += 3
    }
  }
  const share = (n: number): string => `${((n / steps) * 100).toFixed(1)}%`
  console.log(`who flees: ${((speed / steps) * 3.6).toFixed(0)} km/h on average, stands for ${longest.toFixed(1)} s at most, touches another car in ${share(touched)} and a kerb in ${share(beside)} of the time`)
  assert.ok(speed / steps > 9); assert.ok(longest < 5); assert.ok(touched < steps * 0.015); assert.ok(beside < steps * 0.02)
})

test('somebody new with a slow and shaking finger stops the wanted man in most games, and the shots for it are free', () => {
  for (const n of LEVELS) {
    const many = n === LEVELS[0] ? 10 : 4, games = Array.from({ length: many }, (_, i) => hunt(n, i + 1, BEGINNER)), won = games.filter((g) => g.caught)
    console.log(`chase of level ${n}: ${won.length} of ${many} stopped, the cross is near him ${((games.reduce((s, g) => s + g.near, 0) / many) * 100).toFixed(0)}% of the time, ${(games.reduce((s, g) => s + g.seconds, 0) / many).toFixed(0)} s each`)
    // the first one is won at the first try, the last ones are hard
    assert.ok(won.length >= (many === 10 ? 9 : 1), `level ${n}`)
    for (const { game } of won) { assert.equal(game.hud.missiles.left, game.hud.missiles.total); assert.equal(game.hud.armed.left, game.hud.armed.total, 'the wanted man is not one of the others'); assert.equal(game.hud.chase, undefined); assert.equal(game.hud.phase, 'playing') }
  }
})

test('before the order nothing can be locked or fired, and who does nothing loses only the star', () => {
  let tried = 0
  const { game, caught, phases } = hunt(LEVELS[0], 3, null, (g) => {
    const { phase } = g.hud.chase!, { sim } = g, { drone } = sim, { car, man, cleared } = sim.chase!
    if (cleared || (phase !== 'car' && phase !== 'door' && phase !== 'lost')) return
    const at = phase === 'door' ? man : car
    drone.pose({ x: at.x, z: at.z, short: phase === 'car' && sim.steps % 600 < 300 ? 1 : 20 }); g.control.tap = true; g.fire(); tried++
    assert.equal(drone.mark, null); assert.equal(sim.missile.active, false)
  })
  assert.ok(tried > 300); assert.equal(caught, false); assert.ok(phases.includes('car')); assert.equal(phases[phases.length - 1], 'away'); assert.equal(game.hud.phase, 'playing')
  assert.equal(game.hud.missiles.left, game.hud.missiles.total)
})
