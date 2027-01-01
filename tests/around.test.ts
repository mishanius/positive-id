import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Game } from '../src/game/game.ts'
import { MISSIONS } from '../src/game/missions.ts'
import { still } from '../src/sim/drone.ts'
import { type Setup, Simulation, type Town } from '../src/sim/simulation.ts'
import { level, large, models, town } from './town.ts'

/** the real city as soon as it goes on outside the square, and the made-up one always */
const places: [string, Town][] = [['made-up city', large], ...(town.world.city.reach ? [['real city', town] as [string, Town]] : [])]
const run = (sim: Simulation, seconds: number): void => { const c = still(); for (let i = Math.round(seconds * 60); i > 0; i--) sim.step(c) }
const far = (p: { x: number; z: number }): number => Math.max(Math.abs(p.x), Math.abs(p.z))

for (const [name, place] of places) {
  const { half, reach } = place.world

  test(`${name}: life goes on around the square, both parts keep their people and cars, and armed men stay inside`, () => {
    const setup: Setup = { ...MISSIONS[level('dust') - 1].setup, seed: 3 }, sim = new Simulation(place, models, setup), { around } = setup
    const driving = (outer: boolean): number => sim.traffic.cars.filter((c) => c.mode !== 'parked' && c.outer === outer).length
    assert.ok(driving(true) > around!.driving * 0.8, `${driving(true)} cars outside`)
    const outer = sim.crowd.list.filter((p) => p.outer), inside = driving(false)
    assert.equal(outer.length, around!.people)
    let walked = 0, away = 0, astray = 0, looks = 0, walls = 0
    const from = new Map(outer.map((p) => [p.id, [p.x, p.z]]))
    for (let s = 0; s < 240; s++) {
      run(sim, 1)
      for (const p of sim.armed.men) assert.ok(far(p) <= half + 1, `armed man ${p.id} at ${p.x.toFixed(0)}, ${p.z.toFixed(0)} (${p.doing}, car ${p.car})`)
      for (const c of sim.traffic.cars) if (c.mode === 'drive') { looks++; if (place.lanes.ways[c.lane].inner === c.outer) astray++; assert.ok(far(c) < reach + 90) }
      for (const p of outer) { if (p.visible && place.world.insideBuilding(p.x, p.z) >= 0) walls++; if (p.speed > 0.5) walked++; if (far(p) > 910) away++ }
    }
    const moved = outer.filter((p) => { const [x, z] = from.get(p.id)!; return Math.hypot(p.x - x, p.z - z) > 15 }).length
    console.log(`${name}: ${driving(true)} cars and ${outer.length} people outside; ${moved} people have got somewhere, ${((astray / looks) * 100).toFixed(0)}% of the cars are in a street of the other part`)
    assert.equal(walls, 0); assert.equal(away, 0)
    assert.ok(moved > outer.length * 0.6); assert.ok(walked > outer.length * 240 * 0.5)
    assert.ok(Math.abs(driving(false) - inside) < 12); assert.ok(astray / looks < 0.3)
  })

  test(`${name}: what is far from the cross moves in every fourth step, and just as far`, () => {
    const sims = [0, 1].map(() => new Simulation(place, models, { ...MISSIONS[0].setup, seed: 5 }))
    // one camera in the middle, the other in a far corner: the same people walk as fast under both
    sims[1].drone.pose({ x: reach, z: reach })
    const way = (sim: Simulation): { slow: number; speed: number; cars: number } => {
      const people = sim.crowd.list.filter((p) => p.outer), before = people.map((p) => [p.x, p.z]), cars = sim.traffic.cars.filter((c) => c.mode === 'drive')
      let sum = 0, driven = 0
      for (let s = 0; s < 40; s++) { run(sim, 1); people.forEach((p, i) => { sum += Math.hypot(p.x - before[i][0], p.z - before[i][1]); before[i] = [p.x, p.z] }); for (const c of cars) driven += c.speed }
      return { slow: sim.traffic.cars.filter((c) => c.slow && c.mode === 'drive').length, speed: sum / 40 / people.length, cars: driven / 40 / cars.length }
    }
    const [middle, corner] = sims.map(way)
    console.log(`${name}: people ${middle.speed.toFixed(2)} and ${corner.speed.toFixed(2)} m/s, cars ${middle.cars.toFixed(1)} and ${corner.cars.toFixed(1)} m/s; ${middle.slow} and ${corner.slow} cars are far away`)
    assert.ok(corner.slow > middle.slow + 10)
    assert.ok(Math.abs(corner.speed - middle.speed) < 0.2 && Math.abs(corner.cars - middle.cars) < 2)
  })
}

test('never more people than the renderer draws, in every mission and after ten waves', () => {
  for (const place of [large, town]) for (let mission = 1; mission <= MISSIONS.length; mission++) for (let seed = 1; seed <= 3; seed++) {
    const game = new Game(place, models)
    game.start(mission, seed)
    if (mission === 6) for (let k = 2; k <= 11; k++) (game as unknown as { nextWave(): void }).nextWave()
    assert.ok(game.sim.crowd.list.length <= 512, `mission ${mission}: ${game.sim.crowd.list.length}`)
    assert.ok(game.sim.traffic.cars.length < 4000)
  }
})
