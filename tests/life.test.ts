import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Vec3 } from '../src/contracts.ts'
import { MISSIONS } from '../src/game/missions.ts'
import { CLIP } from '../src/sim/crowd.ts'
import { settle, still } from '../src/sim/drone.ts'
import { type Setup, Simulation, type Town } from '../src/sim/simulation.ts'
import { models, real, small, town } from './town.ts'

const BUSY: Setup = { seed: 5, people: 260, driving: 110, parked: 850, alike: 0.2, gathered: 0.5, night: false, foot: 5, pickups: 1, cars: 1, skill: 1, area: 1e9 }
const run = (sim: Simulation, seconds: number) => { const c = still(); for (let i = Math.round(seconds * 60); i > 0; i--) sim.step(c) }

test('the same seed and the same hands give the same run, another seed another one', () => {
  const play = (seed: number): string => {
    const sim = new Simulation(small, models, { ...BUSY, seed, people: 80, driving: 30, parked: 200 }), c = still()
    for (let i = 0; i < 60 * 40; i++) {
      if (i === 100) c.zoom = 6
      if (i === 200) c.lock = true
      if (i === 260) c.fire = true
      if (i === 1200) { c.drag = true; c.fromX = 0.2 }
      sim.step(c); settle(c)
    }
    return JSON.stringify([sim.crowd.list.map((p) => [p.x, p.z, p.clip, p.alive]), sim.traffic.cars.map((q) => [q.x, q.z, q.mode]), sim.drone.target])
  }
  const a = play(11)
  assert.equal(a, play(11)); assert.notEqual(a, play(12))
})

function nobodyInside(place: Town, setup: Setup, minutes: number, limit: number): void {
  const sim = new Simulation(place, models, setup)
  let looks = 0, inWalls = 0, onCars = 0, fast = 0
  const where: string[] = []
  for (let s = 0; s < minutes * 60; s++) {
    run(sim, 1)
    for (const p of sim.crowd.list) {
      if (!p.visible || p.car >= 0) continue
      looks++
      if (place.world.insideBuilding(p.x, p.z) >= 0) inWalls++
      if (p.speed > 5.5) fast++
      sim.traffic.near(p.x, p.z, (c) => {
        const dx = p.x - c.x, dz = p.z - c.z, k = Math.cos(c.heading), n = Math.sin(c.heading)
        if (Math.abs(dx * n + dz * k) < c.length / 2 - 0.12 && Math.abs(-dx * k + dz * n) < c.width / 2 - 0.12) { onCars++; where.push(`${p.doing} ${p.goal} ${c.mode} ${c.speed.toFixed(1)} zebra ${p.crossing}`) }
      })
    }
  }
  console.log(`${minutes} minutes: ${looks} looks at people, ${inWalls} in walls, ${onCars} in cars`)
  assert.equal(inWalls, 0); assert.equal(fast, 0)
  assert.ok(onCars <= looks / limit, `${onCars} times in a car: ${where}`)
}
test('ten minutes without anybody in a building or on top of a car', () => nobodyInside(town, BUSY, 10, 20000))
test('the same in the made-up city', () => nobodyInside(small, { ...BUSY, people: 200, driving: 35, parked: 400 }, 4, 8000)) // it has no map of the ground, so drivers do not see who strays onto the road

test('every armed man can be seen at least once every 40 seconds from the circle of the drone', () => {
  const views: Vec3[] = Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * Math.PI * 2, d = Math.hypot(1500, 1300); return [(Math.cos(a) * 1500) / d, 1300 / d, (Math.sin(a) * 1500) / d] })
  let longest = 0
  for (const [n, m] of MISSIONS.entries()) for (let seed = 1; seed <= (n < 4 ? 2 : 1); seed++) {
    const sim = new Simulation(town, models, { ...m.setup, seed }), since = new Map<number, number>()
    for (let s = 0; s < 240; s++) {
      run(sim, 1)
      for (const p of sim.armed.men) {
        const y = p.y + 1.2, seen = p.visible && views.some(([x, h, z]) => !town.world.between(p.x, y, p.z, p.x + x * 300, y + h * 300, p.z + z * 300, true))
        const hidden = seen ? 0 : (since.get(p.id) ?? 0) + 1
        since.set(p.id, hidden)
        if (hidden > longest) longest = hidden
        assert.ok(hidden <= 40, `mission ${n + 1}, seed ${seed}: man ${p.id} hidden for ${hidden} s (${p.doing}, goal ${p.goal}, car ${p.car})`)
      }
    }
  }
  console.log(`longest time out of sight: ${longest} s`)
})

test('thirty minutes of traffic without a jam that stays', () => {
  const sim = new Simulation(town, models, { ...BUSY, people: 120, parked: 500 })
  let longest = 0, standing = 0, all = 0
  for (let s = 0; s < 1800; s++) {
    run(sim, 1)
    for (const c of sim.traffic.cars) if (c.mode === 'drive') { all++; if (c.speed < 0.2) standing++; longest = Math.max(longest, c.still) }
  }
  console.log(`longest wait ${longest.toFixed(0)} s, standing ${((standing / all) * 100).toFixed(0)}% of the time, pushed through ${sim.traffic.forced} times`)
  assert.ok(longest < 120, `${longest}`)
})

test('after an explosion people run away from it and calm down again', () => {
  const sim = new Simulation(town, models, { ...MISSIONS[2].setup, seed: 4 })
  run(sim, 20)
  const { x, z } = sim.life.hearts[0], near = sim.crowd.list.filter((p) => p.visible && p.car < 0 && !p.armed && Math.hypot(p.x - x, p.z - z) < 85)
  sim.blast(x, 0.1, z)
  const before = new Map(near.map((p) => [p.id, Math.hypot(p.x - x, p.z - z)])), alive = near.filter((p) => p.alive)
  run(sim, 5)
  const running = alive.filter((p) => p.speed > 2).length
  run(sim, 10)
  const away = alive.filter((p) => Math.hypot(p.x - x, p.z - z) > before.get(p.id)! + 5).length
  run(sim, 15)
  console.log(`${alive.length} people near an explosion: ${running} run after 5 s, ${away} are further away after 15 s, ${alive.filter((p) => p.speed > 2).length} still run after 30 s`)
  assert.ok(running > alive.length * 0.6); assert.ok(away > alive.length * 0.5); assert.ok(!alive.some((p) => p.speed > 2))
})

test('cars drive round burning wrecks', () => {
  const sim = new Simulation(town, models, { ...MISSIONS[1].setup, seed: 5 }), { traffic } = sim
  run(sim, 30)
  let wrecks = 0, longest = 0
  for (const c of traffic.cars) {
    const w = traffic.lanes.ways[c.lane]
    if (wrecks < 5 && c.mode === 'drive' && w.kind === 'lane' && w.length > 70 && c.s > 25 && c.s < w.length - 25) { sim.blast(c.x, 1, c.z); wrecks++ }
  }
  for (let s = 0; s < 300; s++) { run(sim, 1); for (const c of traffic.cars) if (c.mode === 'drive') longest = Math.max(longest, c.still) }
  console.log(`${wrecks} wrecks in the streets for five minutes: longest wait ${longest.toFixed(0)} s`)
  assert.ok(wrecks >= 3); assert.ok(longest < 100)
})

test('cars park and leave without touching those beside them', () => {
  let events = 0, touched = 0
  for (let seed = 1; seed <= 2; seed++) {
    const sim = new Simulation(town, models, { ...MISSIONS[1].setup, seed }), { traffic } = sim, was = new Map<number, string>(), c = still()
    for (let i = 0; i < 600 * 60; i++) {
      sim.step(c)
      for (const q of traffic.cars) {
        if (was.get(q.id) === 'move' && q.mode !== 'move') events++
        was.set(q.id, q.mode)
        if (q.mode !== 'move' || i % 6) continue
        // the four corners of one in the box of the other, ten centimetres are forgiven
        const inside = (o: typeof q, p: typeof q): boolean => [[1, 1], [1, -1], [-1, 1], [-1, -1]].some(([u, v]) => {
          const s = Math.sin(p.heading), k = Math.cos(p.heading), x = p.x + (s * u * p.length) / 2 - (k * v * p.width) / 2 - o.x, z = p.z + (k * u * p.length) / 2 + (s * v * p.width) / 2 - o.z
          return Math.abs(x * Math.sin(o.heading) + z * Math.cos(o.heading)) < o.length / 2 - 0.1 && Math.abs(-x * Math.cos(o.heading) + z * Math.sin(o.heading)) < o.width / 2 - 0.1
        })
        traffic.near(q.x, q.z, (o) => { if (o.mode === 'parked' && (inside(o, q) || inside(q, o))) touched++ })
      }
    }
  }
  console.log(`${events} cars have parked or left in twenty minutes, touching others in ${touched} looks`)
  assert.ok(events >= 8); assert.equal(touched, 0)
})

test('one second of model time costs less than 25 ms with 260 people and 110 cars', () => {
  const sim = new Simulation(town, models, BUSY)
  run(sim, 20)
  // the best of five: the machine has other things to do as well
  let ms = Infinity
  for (let k = 0; k < 5; k++) { const t = performance.now(); run(sim, 6); ms = Math.min(ms, (performance.now() - t) / 6) }
  console.log(`one second costs ${ms.toFixed(1)} ms (${sim.crowd.list.length} persons, ${sim.traffic.cars.length} vehicles${real ? ', real city' : ''})`)
  assert.ok(ms < 25, `${ms}`)
})

test('in a talk one speaks at a time and everybody gets his turn; people with grey hair walk slowly; nobody trembles between standing and walking', () => {
  const sim = new Simulation(town, models, { ...BUSY, foot: 0, pickups: 0, cars: 0 }), { list } = sim.crowd, turns = new Map<number, Set<number>>(), was = new Map<number, [clip: number, at: number]>(), slow = new Set<number>(), stands = new Set<number>(), flips = new Map<number, number>()
  let talks = 0
  for (let s = 0; s < 90 * 10; s++) {
    run(sim, 0.1)
    const groups = new Map<number, typeof list>()
    for (const p of list) {
      if (!p.alive || !p.visible || p.car >= 0 || p.slow) continue
      // from standing to walking and back within a third of a second
      const still = models.clips[p.clip].speed === 0, w = was.get(p.id)
      if (!w || (w[0] === 0) !== still) { if (w && s - w[1] < 3) flips.set(p.id, (flips.get(p.id) ?? 0) + 1); was.set(p.id, [still ? 0 : 1, s]) }
      if (p.doing === 'stand') stands.add(p.clip)
      if (p.clip === CLIP.walkOld) { slow.add(p.id); assert.ok([4, 7].includes(p.avatar)) }
      if (p.comfort < 0.85) assert.ok(p.speed < 1, `${p.doing} ${p.speed}, his own pace is ${p.comfort}`)
      if (p.doing === 'talk' && p.until > sim.time + 2) { const g = groups.get(p.rested) ?? []; g.push(p); groups.set(p.rested, g) }
    }
    for (const g of groups.values()) {
      // they think one after the other, so the change takes a tenth of a second
      if (g.length !== g[0].circle || Math.abs((((g[0].rested - sim.time) / 8) % 1) - 0.5) > 0.46) continue
      talks++; assert.equal(g.filter((p) => p.speaks).length, 1)
      for (const p of g) if (p.speaks) (turns.get(p.rested) ?? turns.set(p.rested, new Set()).get(p.rested)!).add(p.id)
    }
  }
  assert.ok(talks > 200 && [...turns.values()].some((who) => who.size > 1), `${talks}`); assert.ok(slow.size > 3, `${slow.size} walk slowly`); assert.ok(stands.size >= 4, `${stands.size} ways to stand`)
  // a step to the side and back is nothing; somebody who does it all the time trembles
  const worst = Math.max(0, ...flips.values())
  assert.ok(worst <= 8, `${worst} times in 90 s`)
})
