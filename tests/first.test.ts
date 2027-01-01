import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Game } from '../src/game/game.ts'
import { WIDE } from '../src/sim/drone.ts'
import { Simulation, Town } from '../src/sim/simulation.ts'
import { KIND } from '../src/sim/traffic.ts'
import { whole } from '../src/world/read.ts'
import { MISSIONS } from '../src/game/missions.ts'
import { makeCity } from './city.ts'
import { level, models, small, town } from './town.ts'

const zoom = (game: Game): number => WIDE / game.sim.drone.short
const run = (game: Game, seconds: number): void => { for (let i = Math.round(seconds * 60); i > 0; i--) game.step() }
/** an armed man who does not run about, with nothing between him and the drone when the camera looks at him, and for the time a missile flies */
const seen = ({ armed, drone }: Simulation, where: Town) => armed.men.find((p) => {
  if (armed.runs(p)) return false
  drone.pose({ x: p.x, z: p.z })
  return [0, 4, 8, 12].every((s) => { const eye: [number, number, number] = [0, 0, 0]; drone.later(s, eye); return !where.world.between(p.x, p.y + 1.2, p.z, ...eye, true) })
})!
const begin = (where = town, mission = 1, seed = 3): Game => { const game = new Game(where, models); game.screen(390, 844); game.start(mission, seed); return game }

test('the first missions begin so close that people are there from the first moment', () => {
  for (let seed = 1; seed <= 8; seed++) for (const mission of [1, 2, 3]) {
    const game = begin(town, mission, seed), { sim } = game
    run(game, 6); run(game, 0.1)
    const out: [number, number, number] = [0, 0, 0]
    // somewhere on the screen, and not in the cross
    const there = sim.armed.men.filter((p) => { sim.drone.project(p.x, p.y + 1, p.z, out); return Math.abs(out[0]) < (0.5 * 390) / 844 && Math.abs(out[1]) < 0.42 })
    assert.ok(zoom(game) > (mission === 3 ? 7.5 : 9) && zoom(game) < 11, `${zoom(game)}`); assert.ok(there.length, `mission ${mission}, seed ${seed}: nobody in the picture`)
  }
})

test('two taps go four times closer in 0.3 s, on a locked man too, and at the narrow end back out', () => {
  const game = begin()
  run(game, 6); run(game, 0.1)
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
  const game = begin(), { sim } = game, { drone } = sim, p = seen(sim, town), out: [number, number, number] = [0, 0, 0]
  for (const o of sim.crowd.list) if (o !== p && Math.hypot(o.x - p.x, o.z - p.z) < 25) o.visible = false
  // he would walk on behind a house
  Object.assign(p, { doing: 'look', until: 1e9, want: 0, path: [] })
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
    run(game, 1); run(game, 0.1)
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
  const game = begin(small), { sim } = game, { crowd, drone } = sim, show = () => { (game as unknown as { danger: { look(): void } }).danger.look(); return game.show() }
  const p = sim.armed.men[0], q = crowd.list.find((o) => !o.armed && o.visible && o.car < 0)!
  for (const o of crowd.list) if (o !== p && Math.hypot(o.x - p.x, o.z - p.z) < 30) o.visible = false
  assert.equal(show().danger, undefined)
  for (const o of [p, q]) Object.assign(o, { doing: 'stand', want: 0, path: [] })
  drone.mark = { kind: 'person', id: p.id }; drone.state = 'locked'
  Object.assign(q, { x: p.x + 15, z: p.z, visible: true })
  const free = show().danger!
  assert.equal(free.unarmed, 0); assert.ok(free.h < free.w * (390 / 844), 'seen from the side')
  Object.assign(q, { x: p.x + 5, z: p.z }); assert.equal(show().danger!.unarmed, 1)
  q.armed = true; assert.equal(show().danger!.unarmed, 0)
  // who will be there in ten seconds counts before he comes: 9 m before the end of a short way, and the man stands at its other end
  const { walks } = small, { a, b, length } = walks.edges.find((e) => e.length > 3 && e.length < 11)!, dx = (walks.x[a] - walks.x[b]) / length, dz = (walks.z[a] - walks.z[b]) / length
  for (const o of crowd.list) if (o !== p && o !== q) o.visible = false
  Object.assign(p, { x: walks.x[b], z: walks.z[b] }); Object.assign(q, { armed: false, x: walks.x[a] + dx * 9, z: walks.z[a] + dz * 9, comfort: 1.4, path: [a, b], leg: 0 })
  assert.equal(show().danger!.unarmed, 0, 'he only stands there'); q.doing = 'walk'; assert.equal(show().danger!.unarmed, 1)
})

test('a bay for a bus holds a bus from the start, and it stays there', () => {
  const city = makeCity()
  city.parking.push([60, 60, 1, 1])
  const where = whole(Town.make(city)), bay = where.lanes.bays.length - 1, sim = new Simulation(where, models, { ...MISSIONS[0].setup, seed: 5, people: 20, driving: 5, parked: 10 }), bus = sim.traffic.cars.find((c) => c.bay === bay)!
  assert.equal(bus.kind, KIND.bus); assert.equal(sim.traffic.park(bus), false); assert.equal(sim.traffic.cars.filter((c) => c.mode === 'parked').length, 11)
})

test('a missile whose circle gets somebody can be steered away with one tap, and nobody dies', () => {
  const game = begin(small, 1, 3), { sim } = game, { drone, crowd } = sim
  run(game, 0.5)
  const p = seen(sim, small), q = crowd.list.find((o) => !o.armed && o.visible && o.car < 0 && o.doing === 'walk')!
  for (const o of crowd.list) if (o !== p && o !== q && !o.armed && Math.hypot(o.x - p.x, o.z - p.z) < 60) o.visible = false
  Object.assign(p, { doing: 'look', until: 1e9, want: 0, path: [] }); drone.pose({ x: p.x, z: p.z, short: 0.3 }); game.control.tap = true; run(game, 0.5)
  assert.equal(drone.mark?.id, p.id); game.fire(); run(game, 4); assert.equal(game.hud.steer, false)
  // somebody comes and stays
  Object.assign(q, { x: p.x + 3, z: p.z + 1, doing: 'phone', until: 1e9, want: 0, path: [] }); run(game, 0.9)
  assert.equal(game.hud.steer, true); game.steer(); run(game, 0.1)
  assert.equal(game.hud.steered, true); assert.equal(drone.mark, null); assert.equal(game.hud.steer, false)
  run(game, 1); assert.ok(game.hud.messages.some((m) => /LASER MOVED/.test(m.text))); assert.equal(game.show().danger?.unarmed, 0, 'the circle is calm where the laser lies now')
  run(game, 6); assert.ok(p.alive && q.alive); assert.equal(game.hud.unarmedKilled, 0); assert.equal(game.hud.missiles.left, 7); assert.ok(!game.hud.messages.some((m) => m.text === 'MISSED'))
})

test('who drags the laser away himself has done the same', () => {
  const game = begin(small, 1, 3), { sim } = game, { drone, crowd } = sim
  run(game, 0.5)
  const p = seen(sim, small), q = crowd.list.find((o) => !o.armed && o.visible && o.car < 0 && o.doing === 'walk')!
  for (const o of crowd.list) if (o !== p && o !== q && !o.armed && Math.hypot(o.x - p.x, o.z - p.z) < 60) o.visible = false
  Object.assign(p, { doing: 'look', until: 1e9, want: 0, path: [] }); drone.pose({ x: p.x, z: p.z, short: 1 }); game.control.tap = true; run(game, 0.5); game.fire(); run(game, 5)
  Object.assign(q, { x: p.x + 2, z: p.z, doing: 'phone', until: 1e9, want: 0, path: [] }); run(game, 0.9); assert.equal(game.hud.steer, true)
  for (let i = 0; i < 20; i++) { Object.assign(game.control, { drag: true, fromX: 0, fromY: 0, toX: 0.03, toY: 0.02 }); game.step() }
  assert.equal(game.hud.steered, true); run(game, 5.5); assert.ok(q.alive); assert.equal(game.hud.unarmedKilled, 0)
})

test('the game says ten seconds ahead that a house will hide the locked man, about everybody, and whoever waits then seldom misses', () => {
  let shots = 0, missed = 0, told = 0, unarmed = 0
  for (const mission of [level('market'), level('doors')]) for (let seed = 1; seed <= 5; seed++) {
    const game = begin(town, mission, seed), { sim } = game, { drone, crowd } = sim
    game.control.panX = 1e-5; run(game, 10 + seed * 2)
    for (let round = 0; round < 4 && game.hud.phase === 'playing'; round++, run(game, 7)) {
      // somebody unarmed gets the same warning: otherwise it would say who is armed
      for (const list of [crowd.list.filter((q) => !q.armed && !q.outer).slice(round * 7, round * 7 + 7), sim.armed.men]) {
        const p = list.find((q) => { if (!q.alive || !q.visible || q.car >= 0) return false; drone.pose({ x: q.x, z: q.z, short: 0.5 }); return !town.world.between(q.x, q.y + 1.2, q.z, ...drone.position, false) })
        if (!p) continue
        drone.pose({ x: p.x, z: p.z, short: 0.5 }); game.step(); game.control.tap = true; game.control.tapX = game.control.tapY = 0; run(game, 0.6)
        if (!p.armed) { if (game.hud.hides) unarmed++; continue }
        if (game.hud.hides) told++
        for (let i = 0; i < 60 * 25 && drone.mark && (game.hud.hides || drone.blockedFor > 0); i++) game.step()
        if (drone.mark?.id !== p.id || drone.mark.kind !== 'person') continue
        game.hud.missiles.left = 9; game.fire(); run(game, 0.1)
        // the radio has just broken in: no missile starts then
        if (!sim.missile.active) continue
        assert.equal(game.hud.hides, undefined, 'not while a missile flies'); run(game, 10.4)
        shots++; if (p.alive) missed++
      }
    }
  }
  console.log(`a house will hide him: said about ${told} armed and ${unarmed} unarmed people; ${missed} of ${shots} shots of somebody who waits miss`)
  assert.ok(told > 2 && unarmed > 2 && shots > 20 && missed / shots < 0.06)
})
