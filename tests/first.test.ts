import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Game } from '../src/game/game.ts'
import { WIDE } from '../src/sim/drone.ts'
import { Simulation, Town } from '../src/sim/simulation.ts'
import { KIND } from '../src/sim/traffic.ts'
import { whole } from '../src/world/read.ts'
import { MENU } from '../src/game/missions.ts'
import { makeCity } from './city.ts'
import { models, small, town } from './town.ts'

const zoom = (game: Game): number => WIDE / game.sim.drone.short
const run = (game: Game, seconds: number): void => { for (let i = Math.round(seconds * 60); i > 0; i--) game.step() }
const begin = (where = town, mission = 1, seed = 3): Game => { const game = new Game(where, models); game.screen(390, 844); game.start(mission, seed); return game }

test('the first missions begin so close that people are there from the first moment, the others wide', () => {
  for (let seed = 1; seed <= 8; seed++) for (const mission of [1, 2, 3]) {
    const game = begin(town, mission, seed), { sim } = game
    run(game, 6); game.resume(); run(game, 0.1)
    if (mission === 3) { assert.ok(zoom(game) < 4); continue }
    const out: [number, number, number] = [0, 0, 0]
    // somewhere on the screen, and not in the cross
    const there = sim.armed.men.filter((p) => { sim.drone.project(p.x, p.y + 1, p.z, out); return Math.abs(out[0]) < (0.5 * 390) / 844 && Math.abs(out[1]) < 0.42 })
    assert.ok(zoom(game) > 9 && zoom(game) < 11, `${zoom(game)}`); assert.ok(there.length, `mission ${mission}, seed ${seed}: nobody in the picture`)
  }
})

test('two taps go four times closer in 0.3 s, on a locked man too, and at the narrow end back out', () => {
  const game = begin()
  run(game, 6); game.resume(); run(game, 0.1)
  const was = zoom(game)
  // the first tap finds the street, the second comes a moment later
  Object.assign(game.control, { tap: true, tapX: 0.1, tapY: 0.2 }); run(game, 0.15); game.twice(); run(game, 0.3)
  assert.ok(zoom(game) > was * 3.8 && zoom(game) < was * 4.1, `${was} to ${zoom(game)}`)
  game.twice(); run(game, 0.4)
  const near = zoom(game)
  assert.ok(near > 140, `${near}`)
  game.twice(); run(game, 0.5); assert.ok(Math.abs(zoom(game) - 12) < 0.5, `${zoom(game)}`)
  const p = game.sim.armed.men[0]
  game.sim.drone.pose({ x: p.x, z: p.z }); game.control.tap = true; run(game, 0.1)
  if (game.sim.drone.mark) { game.twice(); run(game, 0.4); assert.ok(game.sim.drone.mark && zoom(game) > 45) }
})

test('a second tap never lets go of the man whom the first one has locked, however slow it is and wherever it lands', () => {
  const game = begin(), { sim } = game, { drone } = sim, p = sim.armed.men[0], out: [number, number, number] = [0, 0, 0]
  run(game, 1); game.resume()
  for (const [wait, beside] of [[0.05, 0], [0.3, 0.05], [0.45, 0.2], [0.6, -0.3]]) {
    drone.drop(); drone.pose({ x: p.x + 9, z: p.z + 6, short: 3 }); game.step(); drone.project(p.x, p.y + 0.9, p.z, out)
    const tap = (by: number): void => { Object.assign(game.control, { tap: true, tapX: out[0] + by, tapY: out[1] }) }
    tap(0); game.step(); assert.equal(drone.mark?.id, p.id)
    run(game, wait); tap(beside); game.step(); tap(beside); run(game, 0.5)
    assert.equal(drone.mark?.id, p.id, `after ${wait} s`); assert.ok(zoom(game) > 36 && zoom(game) < 44, `once closer, not twice: ${zoom(game)}`)
  }
  // later a tap beside him means: let go
  run(game, 1); Object.assign(game.control, { tap: true, tapX: 0.2, tapY: 0.4 }); game.step(); assert.notEqual(drone.mark?.id, p.id)
})

test('after a hit the camera rests for four seconds and glides out; whoever touches it keeps it', () => {
  for (const touch of [0, 2, 4.6]) {
    const game = begin(small), { sim } = game
    run(game, 1); game.resume(); run(game, 0.1)
    const p = sim.armed.men[0]
    sim.drone.pose({ x: p.x, z: p.z, short: 0.3 }); game.step()
    const near = zoom(game)
    sim.blast(p.x, p.y, p.z); game.step(); assert.ok(!p.alive)
    sim.events.push({ type: 'impact', x: p.x, y: p.y, z: p.z, nx: 0, ny: 1, nz: 0, surface: 'ground' }, { type: 'death', person: p.id, armed: true } as never)
    ;(game as unknown as { rest: number }).rest = 0
    run(game, 3.8); assert.ok(Math.abs(zoom(game) - near) < 1, 'it looks at the hit')
    if (touch === 2) { game.control.panX = 0.001; run(game, 3); assert.ok(Math.abs(zoom(game) - near) < 1); continue }
    if (touch) { run(game, touch - 3.8); game.control.panX = 0.001; game.step(); const here = zoom(game); run(game, 3); assert.ok(here < near && Math.abs(zoom(game) - here) < 1, 'it stops where it is'); continue }
    run(game, 2); assert.ok(Math.abs(zoom(game) - 12) < 0.3, `${zoom(game)}`)
  }
})

test('the ring round a locked man knows who stands too close, and says nothing about himself', () => {
  const game = begin(small), { sim } = game, { crowd, drone } = sim
  game.resume()
  const p = sim.armed.men[0], q = crowd.list.find((o) => !o.armed && o.visible && o.car < 0)!
  for (const o of crowd.list) if (o !== p && Math.hypot(o.x - p.x, o.z - p.z) < 30) o.visible = false
  assert.equal(game.show().danger, undefined)
  drone.mark = { kind: 'person', id: p.id }; drone.state = 'locked'
  Object.assign(q, { x: p.x + 15, z: p.z, visible: true })
  const free = game.show().danger!
  assert.equal(free.unarmed, 0); assert.ok(free.h < free.w * (390 / 844), 'seen from the side')
  Object.assign(q, { x: p.x + 5, z: p.z }); assert.equal(game.show().danger!.unarmed, 1)
  q.armed = true; assert.equal(game.show().danger!.unarmed, 0)
})

test('a bay for a bus holds a bus from the start, and it stays there', () => {
  const city = makeCity()
  city.parking.push([60, 60, 1, 1])
  const where = whole(Town.make(city)), bay = where.lanes.bays.length - 1, sim = new Simulation(where, models, { ...MENU, seed: 5, people: 20, driving: 5, parked: 10 }), bus = sim.traffic.cars.find((c) => c.bay === bay)!
  assert.equal(bus.kind, KIND.bus); assert.equal(sim.traffic.park(bus), false); assert.equal(sim.traffic.cars.filter((c) => c.mode === 'parked').length, 11)
})
