import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { CityData, GameEvent } from '../src/contracts.ts'
import type { Person } from '../src/sim/crowd.ts'
import { type Control, settle, still } from '../src/sim/drone.ts'
import { type Setup, Simulation, Town } from '../src/sim/simulation.ts'
import { sizes } from '../src/sim/sizes.ts'
import { KIND } from '../src/sim/traffic.ts'
import { whole } from '../src/world/read.ts'
import { makePlain } from './city.ts'

const NOBODY: Setup = { seed: 1, people: 0, driving: 0, parked: 0, alike: 0, gathered: 0, night: false, foot: 0, pickups: 0, cars: 0, skill: 1, area: 1e9 }
const NORTH = Math.PI, DOWN = (42 * Math.PI) / 180
type Impact = Extract<GameEvent, { type: 'impact' }>

/** A world where nothing happens by itself. The drone looks north at the point x, 0. */
function quiet(city: CityData, x = 0, setup = NOBODY): Simulation {
  const sim = new Simulation(whole(Town.make(city)), sizes(), setup)
  sim.drone.pose({ x, z: 0, azimuth: NORTH, down: DOWN, range: 2000, short: 1.5 })
  return sim
}
const run = (sim: Simulation, seconds: number, c: Control = still()) => { for (let i = Math.round(seconds * 60); i > 0; i--) { sim.step(c); settle(c) } }
/** Somebody who walks along the path, or stands. */
function man(sim: Simulation, x: number, z: number, to?: number, armed = true): Person {
  const p = sim.crowd.add(x, z, armed)
  p.comfort = 1.4; p.side = 0; p.rested = 1e9; p.until = 1e9
  p.doing = to === undefined ? 'hide' : 'walk'
  if (to !== undefined) sim.crowd.route(p, path(x, to))
  if (!armed && to === undefined) p.doing = 'stand'
  if (armed) sim.armed.men.push(p)
  return p
}
const path = (from: number, to: number): number[] => {
  const a = Math.floor((from + 400) / 20), b = Math.round((to + 400) / 20)
  return Array.from({ length: b - a + 1 }, (_, i) => a + i)
}
/** Fires, holds still, and tells what was hit and how many steps it took. */
function shoot(sim: Simulation, during?: (step: number) => void): { impact: Impact; steps: number } {
  const c = still()
  c.fire = true
  sim.step(c); settle(c)
  for (let i = 1; i <= 1200; i++) {
    during?.(i)
    sim.events.length = 0
    sim.step(c)
    const impact = sim.events.find((e): e is Impact => e.type === 'impact')
    if (impact) return { impact, steps: i }
  }
  throw new Error('no impact')
}
const lock = (sim: Simulation) => { const c = still(); c.lock = true; run(sim, 0.4, c) }

test('exactly ten seconds, and on a still laser within 0.3 m', () => {
  const sim = quiet(makePlain()), { impact, steps } = shoot(sim)
  assert.equal(steps, 600)
  assert.ok(Math.hypot(impact.x, impact.z) < 0.3, `${impact.x}, ${impact.z}`)
  assert.equal(impact.surface, 'ground'); assert.equal(impact.y, 0)
})

test('on a walking man within 1 m', () => {
  const sim = quiet(makePlain(), -30), p = man(sim, -30, 0, 380)
  run(sim, 2); lock(sim)
  assert.deepEqual(sim.drone.mark, { kind: 'person', id: p.id })
  let x = 0, z = 0
  const { impact } = shoot(sim, () => { x = p.x; z = p.z })
  const off = Math.hypot(impact.x - x, impact.z - z)
  assert.ok(off < 1, `${off} m off`)
  assert.ok(x > -18, 'he has walked all the time'); assert.equal(p.alive, false)
})

test('on a car at 50 km/h within 2.5 m, and everybody in it is dead', () => {
  const sim = quiet(makePlain(), -350), c = sim.traffic.create(KIND.sedan)
  c.keen = 1
  sim.traffic.start(c, 0, 20); c.speed = 13.9
  const driver = sim.crowd.add(0, 0, true)
  driver.car = c.id; driver.visible = false; driver.doing = 'ride'; c.people.push(driver.id)
  sim.drone.pose({ x: c.x, z: c.z }); lock(sim)
  assert.deepEqual(sim.drone.mark, { kind: 'car', id: c.id })
  let x = 0, z = 0, speed = 0
  const { impact } = shoot(sim, () => { x = c.x; z = c.z; speed = c.speed })
  assert.ok(speed > 13.5, `${speed}`)
  const off = Math.hypot(impact.x - x, impact.z - z)
  assert.ok(off < 2.5, `${off} m off`)
  assert.equal(impact.surface, 'vehicle'); assert.equal(c.mode, 'wreck'); assert.equal(driver.alive, false)
})

test('on the wall when the target has gone behind it, and the man lives', () => {
  // the drone is in the south; the house stands south of the path
  const sim = quiet(makePlain([{ x0: 3, x1: 90, z0: 4, z1: 18, h: 24 }]), -1), p = man(sim, -1, 0, 380)
  run(sim, 0.5); lock(sim)
  assert.equal(sim.drone.state, 'locked')
  const states: string[] = []
  const { impact } = shoot(sim, () => { if (states.at(-1) !== sim.drone.state) states.push(sim.drone.state) })
  assert.equal(impact.surface, 'building'); assert.equal(p.alive, true)
  assert.deepEqual(states, ['locked', 'blocked', 'lost', 'off'])
})

test('in the easy missions he stops at the corner, where he can still be seen when the missile arrives', () => {
  let hit = 0
  for (let seed = 1; seed <= 20; seed++) {
    const sim = quiet(makePlain([{ x0: 3, x1: 90, z0: 4, z1: 18, h: 24 }]), -8, { ...NOBODY, seed, skill: 0 }), p = man(sim, -8, 0, 380)
    run(sim, 0.5); lock(sim); shoot(sim)
    if (!p.alive) hit++
    else assert.ok(p.x > 3 || p.doing === 'look')
  }
  assert.ok(hit >= 16, `${hit} of 20`)
})

test('the player can steer the missile away', () => {
  const sim = quiet(makePlain(), 0), p = man(sim, 0, 0)
  run(sim, 0.2); lock(sim)
  const c = still()
  const { impact } = shoot(sim, (i) => { if (i === 420) { c.drag = true; c.fromX = 0.6; sim.drone.step(1 / 60, c, () => { throw new Error() }, () => null) } })
  assert.ok(impact.x > 20, `${impact.x}`); assert.equal(p.alive, true)
})

test('late in the flight it can turn less: 9 + 13 m/s for every second left', () => {
  const sim = quiet(makePlain(), 0), c = still()
  // one second before the impact the cross jumps 100 m away
  const { impact } = shoot(sim, (i) => { if (i === 541) { c.drag = true; c.fromX = 100 / sim.drone.height; sim.drone.step(1 / 60, c, () => { throw new Error() }, () => null) } })
  assert.ok(impact.x > 13 && impact.x < 17, `${impact.x}`) // 9 * 1 + 13 / 2
})

test('the blast kills in the open within 5.5 m, walls protect, cars within 3 m are destroyed', () => {
  const sim = quiet(makePlain([{ x0: -20, x1: 20, z0: 1, z1: 1.5, h: 4 }]))
  const near = man(sim, 5.2, 0), far = man(sim, 5.9, 0), behind = man(sim, 0, 3), free = man(sim, 0, -4, undefined, false)
  const close = sim.traffic.create(KIND.sedan), away = sim.traffic.create(KIND.sedan)
  Object.assign(close, { x: -4.7, z: 0, heading: Math.PI / 2, bay: -1 }); Object.assign(away, { x: 0, z: -7.2, heading: Math.PI / 2, bay: -1 })
  const inside = sim.crowd.add(0, 0, false)
  inside.car = close.id; inside.visible = false; close.people.push(inside.id)
  sim.step(still()); sim.events.length = 0
  sim.blast(0, 0, 0)
  assert.equal(near.alive, false, '5.2 m'); assert.equal(far.alive, true, '5.9 m'); assert.equal(behind.alive, true, 'behind a wall'); assert.equal(free.alive, false)
  assert.equal(close.mode, 'wreck', 'body 2.4 m away'); assert.equal(away.mode, 'parked', 'body 6 m away'); assert.equal(inside.alive, false)
  assert.equal(sim.events.filter((e) => e.type === 'death').length, 3); assert.equal(sim.events.filter((e) => e.type === 'wreck').length, 1)
})

test('the lock: 7% of the picture or 4 m, through trees, back within two seconds', () => {
  const sim = quiet(makePlain([{ x0: 10, x1: 11.2, z0: 3, z1: 4, h: 30 }], [[-3, 1.5]]), -12)
  const p = man(sim, -12, 0, 380)
  sim.drone.pose({ x: -12, z: -3.6 }); lock(sim)
  assert.deepEqual(sim.drone.mark, { kind: 'person', id: p.id })
  // under the tree and behind a narrow tower: it never lets go
  let blocked = 0, worst = 'locked'
  for (let i = 0; i < 60 * 22; i++) { run(sim, 1 / 60); if (sim.drone.blockedFor) blocked++; if (sim.drone.state !== 'locked') worst = sim.drone.state }
  assert.ok(p.x > 14, `${p.x}`)
  assert.ok(blocked > 10 && blocked < 150, `${blocked} steps hidden by the tower`)
  assert.notEqual(worst, 'lost'); assert.equal(sim.drone.state, 'locked')
  const off = Math.hypot(sim.drone.target[0] - p.x, sim.drone.target[2] - p.z)
  assert.ok(off < 0.2, `${off} m off his middle`)
})

test('a tap takes the person it touches, from far away too, but a parked car only when it can be seen as one', () => {
  const sim = quiet(makePlain()), p = man(sim, 6, 0), car = sim.traffic.create(KIND.sedan), at: [number, number, number] = [0, 0, 0], c = still()
  Object.assign(car, { x: -12, z: 0, heading: 0 })
  sim.screen(390, 844)
  const tap = (x: number, y: number, z: number) => { sim.drone.drop(); sim.drone.project(x, y, z, at); c.tap = true; c.tapX = at[0]; c.tapY = at[1]; run(sim, 0.3, c); return sim.drone.mark }
  for (const short of [0.6, 3, 9]) { sim.drone.pose({ x: 0, z: 0, short }); assert.deepEqual(tap(6, 1, 0), { kind: 'person', id: p.id }, `at ${short} degrees`) }
  sim.drone.pose({ x: 0, z: 0, short: 2 }); assert.deepEqual(tap(-12, 1, 0), { kind: 'car', id: car.id })
  p.visible = false
  sim.drone.pose({ x: 0, z: 0, short: 14 }); assert.equal(tap(-12, 1, 0), null, 'from far away the tap goes there')
  assert.ok(Math.hypot(sim.drone.target[0] + 12, sim.drone.target[2]) < 2)
})

test('fingers: the ground stays under them, a tap goes there, turning the phone keeps target and zoom', () => {
  const sim = quiet(makePlain()), { drone } = sim, c = still(), at: [number, number, number] = [0, 0, 0]
  sim.screen(390, 844); drone.pose({ x: 0, z: 0, short: 26 })
  const place: [number, number, number] = [0, 0, 0], o: [number, number, number] = [0, 0, 0]
  const ground = (x: number, y: number) => { drone.ray(x, y, o); const t = -drone.position[1] / o[1]; for (let i = 0; i < 3; i++) place[i] = drone.position[i] + o[i] * t }
  // the finger at the edge of the widest picture: what it holds goes with it exactly
  ground(0.17, 0.2)
  c.drag = true; c.fromX = 0.17; c.fromY = 0.2; c.toX = 0.02; c.toY = 0.09; run(sim, 1 / 60, c)
  drone.project(place[0], place[1], place[2], at)
  assert.ok(Math.abs(at[0] - 0.02) < 1e-3 && Math.abs(at[1] - 0.09) < 1e-3, `${at}`)
  const [x, y, z] = [...drone.target]
  // two fingers zoom around a place: the ground there does not move
  drone.pose({ x: 0, z: 0, short: 12 })
  ground(0.2, 0.3)
  c.pinch = 3; c.pinchX = 0.2; c.pinchY = 0.3; run(sim, 1 / 60, c)
  assert.ok(Math.abs(drone.short - 4) < 1e-9)
  drone.project(place[0], place[1], place[2], at)
  assert.ok(Math.abs(at[0] - 0.2) < 0.003 && Math.abs(at[1] - 0.3) < 0.003, `${at}`)
  // a tap on empty ground glides there in a quarter of a second
  drone.ray(-0.1, -0.2, o)
  const s = -drone.position[1] / o[1], goal = [drone.position[0] + o[0] * s, drone.position[2] + o[2] * s]
  c.tap = true; c.tapX = -0.1; c.tapY = -0.2; run(sim, 1 / 60, c)
  assert.ok(Math.hypot(drone.target[0] - goal[0], drone.target[2] - goal[1]) > 5)
  run(sim, 0.26, c)
  assert.ok(Math.hypot(drone.target[0] - goal[0], drone.target[2] - goal[1]) < 0.1)
  // held sideways the same: the zoom belongs to the short side
  const before = [...drone.target], fov = drone.fov
  sim.screen(844, 390); run(sim, 1 / 60)
  assert.ok(Math.hypot(drone.target[0] - before[0], drone.target[2] - before[2]) < 0.01)
  assert.ok(drone.fov < fov && Math.abs(drone.fov - drone.short) < 1e-9)
  assert.ok(x !== 0 && y === 0 && z !== 0)
})

test('the edge of the map is soft: every pull outwards moves less, and none ends outside', () => {
  const sim = quiet(makePlain()), { drone } = sim, c = still(), { reach } = sim.town.world, steps: number[] = []
  drone.pose({ x: 0, z: 0, short: 4 })
  for (let i = 0; i < 40; i++) { const x = drone.target[0]; c.drag = true; c.fromX = 0.12; run(sim, 1 / 60, c); steps.push(drone.target[0] - x) }
  const free = steps[0], outside = steps.findIndex((s) => s < free * 0.9)
  assert.ok(outside > 5 && drone.target[0] > reach - 12 && drone.target[0] <= reach, `${drone.target[0]} of ${reach}`)
  for (let i = outside + 1; i < 40; i++) assert.ok(steps[i] <= steps[i - 1] + 0.05 && steps[i] >= -0.05, `${steps[i]}`)
  // and back it is as light as anywhere
  const x = drone.target[0]
  c.drag = true; c.fromX = -0.12; run(sim, 1 / 60, c)
  assert.ok(x - drone.target[0] > free * 0.8)
})

test('the mouse moves the cross exactly, within 60 ms, and then it holds its spot while the drone flies on', () => {
  const sim = quiet(makePlain()), { drone } = sim, c = still(), goal = 0.25 * drone.height
  c.panX = 0.25; run(sim, 1 / 60, c)
  run(sim, 0.06)
  assert.ok(Math.abs(Math.hypot(drone.target[0], drone.target[2]) - goal) < goal * 0.05)
  run(sim, 0.5)
  const at = [...drone.target], from = [...drone.position]
  assert.ok(Math.abs(Math.hypot(at[0], at[2]) - goal) < goal * 0.01)
  run(sim, 20)
  assert.ok(Math.hypot(drone.position[0] - from[0], drone.position[2] - from[2]) > 500)
  assert.ok(Math.hypot(drone.target[0] - at[0], drone.target[2] - at[2]) < 1e-6)
  assert.ok(drone.view[1] < -0.45 && drone.view[1] > -0.92, 'it looks down 27 to 67 degrees')
})

test('a weapon is confirmed after a second near an armed man at a zoom where he is 35 pixels tall', () => {
  const sim = quiet(makePlain()), p = man(sim, 0, 0)
  sim.drone.pose({ x: 0, z: 0, short: 1.2 })
  run(sim, 0.9); assert.ok(sim.resting < 1)
  run(sim, 0.3); assert.ok(sim.resting >= 1); assert.equal(sim.suspect, p.id)
  sim.drone.pose({ x: 0, z: 0, short: 6 }); run(sim, 1.5); assert.equal(sim.resting, 0, 'too far away to see it')
  sim.drone.pose({ x: 4, z: 0, short: 1.2 }); run(sim, 1.5); assert.equal(sim.resting, 0, 'the cross is not on him')
  p.armed = false; sim.armed.men.length = 0
  sim.drone.pose({ x: 0, z: 0, short: 1.2 }); run(sim, 1.5); assert.equal(sim.resting, 0, 'a harmless man')
  // at the narrow end he is 110 to 150 pixels tall, on a phone too
  for (const [w, h] of [[390, 844], [844, 390], [1920, 1080]]) {
    sim.screen(w, h); sim.drone.pose({ x: 0, z: 0, short: 0.01 }); run(sim, 1 / 60)
    const tall = ((1.75 * Math.cos(DOWN) + 0.3) / sim.drone.height) * h
    assert.ok(tall > 100 && tall < 150, `${w} x ${h}: ${tall}`)
  }
})
