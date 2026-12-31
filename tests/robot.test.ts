import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Game } from '../src/game/game.ts'
import { MISSIONS } from '../src/game/missions.ts'
import { play } from './robot.ts'
import { models, town } from './town.ts'

test('a simple careful player wins mission 1 in 19 of 20 games', () => {
  const games = Array.from({ length: 20 }, (_, i) => play(1, i + 1, true)), won = games.filter((g) => g.phase === 'won')
  const mean = (f: (g: (typeof games)[number]) => number) => (won.reduce((s, g) => s + f(g), 0) / won.length).toFixed(1)
  console.log(`mission 1: ${won.length} of 20 won, ${mean((g) => g.result.seconds)} s and ${mean((g) => g.result.shots)} shots each, grades ${games.map((g) => g.result.grade).join('')}`)
  for (const g of games) if (g.phase !== 'won') console.log(`  lost because of ${g.because}: ${JSON.stringify(g.result)}`)
  assert.ok(won.length >= 19)
})

test('who fires at once loses often in mission 3, who takes care does not kill the innocent', () => {
  const wild = Array.from({ length: 20 }, (_, i) => play(3, i + 1, false)), calm = Array.from({ length: 12 }, (_, i) => play(3, i + 1, true))
  const dead = (games: typeof wild) => games.reduce((s, g) => s + g.result.unarmedKilled, 0) / games.length, lost = wild.filter((g) => g.phase === 'lost').length, won = calm.filter((g) => g.phase === 'won').length
  console.log(`mission 3: fires at once: ${lost} of 20 lost, ${dead(wild).toFixed(1)} unarmed dead each; careful: ${won} of 12 won, ${dead(calm).toFixed(1)} unarmed dead each`)
  assert.ok(lost >= 3 && dead(wild) > 1.5); assert.ok(won >= 8); assert.ok(dead(calm) < dead(wild) / 3)
})

test('the fourth unarmed death loses, the third does not', () => {
  const game = new Game(town, models)
  game.start(3, 4); game.resume()
  const { sim } = game, kill = () => {
    // a blast right at somebody who stands alone
    const p = sim.crowd.list.find((q) => q.alive && !q.armed && q.visible && q.car < 0 && !sim.crowd.list.some((o) => o !== q && o.alive && o.visible && Math.hypot(o.x - q.x, o.z - q.z) < 9) && !sim.traffic.cars.some((c) => c.people.length && Math.hypot(c.x - q.x, c.z - q.z) < 12))!
    const before = game.hud.unarmedKilled
    game.step(); const at = sim.events.length
    sim.blast(p.x, p.y, p.z)
    // the rules read the events of the step in which they happen
    const rules = game as unknown as { rules(before: number): void }
    rules.rules(at)
    assert.equal(game.hud.unarmedKilled, before + 1)
  }
  kill(); kill(); kill()
  for (let i = 0; i < 60 * 5; i++) game.step()
  assert.equal(game.hud.phase, 'playing')
  kill()
  for (let i = 0; i < 60 * 4; i++) game.step()
  assert.equal(game.hud.phase, 'lost'); assert.equal(game.hud.lostBecause, 'unarmed'); assert.equal(game.hud.result?.grade, 'D')
})

test('no fuel and no missiles lose, and every mission starts with what it promises', () => {
  for (const [i, m] of MISSIONS.entries()) {
    const game = new Game(town, models)
    game.start(i + 1, 3)
    assert.equal(game.hud.phase, 'brief'); assert.equal(game.hud.armed.total, m.setup.foot + 2 * (m.setup.pickups + m.setup.cars), m.name)
    assert.equal(game.hud.missiles.left, m.missiles); assert.equal(game.hud.mission.timeLeft, m.minutes * 60)
    game.resume()
    for (let k = 0; k < 120; k++) game.step()
    assert.equal(game.hud.phase, 'playing', m.name)
  }
  const game = new Game(town, models)
  game.start(1, 5); game.resume()
  // into the sea, eight times
  while (game.hud.phase === 'playing') { if (!game.sim.missile.active) { game.sim.drone.pose({ x: -590, z: 0 }); game.fire() } game.step(); if (game.sim.time > 200) break }
  assert.equal(game.hud.lostBecause, 'missiles')
  game.start(1, 5); game.resume()
  for (let k = 0; k < 60 * (MISSIONS[0].minutes * 60 + 2); k++) game.step()
  assert.equal(game.hud.lostBecause, 'fuel')
})

test('the endless watch goes on with more men, missiles and fuel', () => {
  const game = new Game(town, models)
  game.start(6, 2); game.resume()
  const { sim } = game, rules = game as unknown as { rules(before: number): void }
  for (let wave = 2; wave <= 4; wave++) {
    const { total } = game.hud.armed, missiles = game.hud.missiles.left, time = game.hud.mission.timeLeft
    const at = sim.events.length
    for (const p of sim.armed.men) if (p.alive) { p.car = -1; sim.blast(p.x, p.y, p.z); if (p.alive) { p.alive = false; sim.events.push({ type: 'death', person: p.id, armed: true }) } }
    game.hud.unarmedKilled = -1000 // the innocent are not what this is about
    rules.rules(at); game.hud.unarmedKilled = 0
    assert.equal(game.hud.phase, 'playing')
    assert.ok(game.hud.armed.total > total && game.hud.missiles.left > missiles && game.hud.mission.timeLeft > time, `wave ${wave}`)
    assert.equal(game.hud.armed.left, sim.armed.men.filter((p) => p.alive).length)
    for (let k = 0; k < 60 * 25; k++) game.step()
    assert.ok(sim.armed.men.filter((p) => p.alive && p.visible).length > 0, 'they have come out')
  }
})
