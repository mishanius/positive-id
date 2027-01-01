import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Game } from '../src/game/game.ts'
import { MISSIONS } from '../src/game/missions.ts'
import type { Area } from '../src/game/reports.ts'
import { models, town } from './town.ts'

const begin = (mission: number, seed: number): Game => { const game = new Game(town, models); game.screen(390, 844); game.start(mission, seed); game.resume(); return game }
const far = (p: { x: number; z: number }, a: Area): number => Math.hypot(p.x - a.x, p.z - a.z)

test('every armed man is inside his area or a new report follows within six seconds, and never at its middle', () => {
  let reports = 0, outside = 0, looks = 0, nearest = 1
  for (let mission = 1; mission <= 6; mission++) for (let seed = 1; seed <= 3; seed++) {
    const game = begin(mission, seed), { sim } = game, areas = game.hud.hints!, since = new Map<number, number>()
    // what the reports know about their groups is theirs: the test asks only for the area of a man
    const { reports: r } = game as unknown as { reports: { about(p: object): Area | null } }
    let old = new Set<Area>()
    for (let i = 0; i < 60 * 150; i++) {
      game.step()
      if (game.hud.phase !== 'playing') break
      if (i % 12) continue
      for (const p of sim.armed.men) {
        if (!p.alive) continue
        // who has just left his group has none until the report about him comes
        const a = r.about(p), d = a ? far(p, a) : Infinity, out = !a || d > a.r ? (since.get(p.id) ?? 0) + 0.2 : 0
        since.set(p.id, out); looks++
        if (out) outside++
        assert.ok(!a || areas.includes(a))
        assert.ok(out < 6.5, `mission ${mission}, seed ${seed}: man ${p.id} (${p.doing}, car ${p.car}) outside for ${out.toFixed(1)} s, ${d.toFixed(0)} m from the middle`)
        if (!a) continue
        if (!old.has(a)) { reports++; nearest = Math.min(nearest, d / a.r); assert.ok(d >= a.r * 0.2 && d <= a.r * 0.95, `${mission}/${seed}: ${d} of ${a.r}`) }
        assert.equal(a.r, p.car >= 0 && a.r === 130 ? 130 : [MISSIONS[mission - 1].hint, 130].includes(a.r) ? a.r : -1)
      }
      old = new Set(areas)
    }
  }
  console.log(`${reports} reports; outside ${((outside / looks) * 100).toFixed(1)}% of the time; nearest to the middle ${(nearest * 100).toFixed(0)}% of the radius`)
  assert.ok(outside / looks < 0.1)
})

test('one area for men who are together or in one car, and a dead man has none', () => {
  const game = begin(5, 2), { sim } = game, areas = game.hud.hints!
  const pickup = sim.traffic.cars.find((c) => c.armed)!, both = sim.armed.men.filter((p) => p.car === pickup.id), { reports: r } = game as unknown as { reports: { about(p: object): Area | null } }
  assert.equal(both.length, 2); assert.equal(r.about(both[0]), r.about(both[1]))
  // two on foot meet: after a moment there is one area less
  const [a, b] = sim.armed.men.filter((p) => p.car < 0)
  const before = areas.length
  Object.assign(b, { x: a.x + 3, z: a.z, doing: 'look', until: 1e9, want: 0 }); Object.assign(a, { doing: 'look', until: 1e9, want: 0 })
  for (let i = 0; i < 60 * 7; i++) game.step()
  assert.equal(r.about(a), r.about(b)); assert.ok(areas.length < before)
  // four are one group while the car stands with them, and two when it drives away
  Object.assign(a, { x: pickup.x + 6, z: pickup.z }); Object.assign(b, { x: pickup.x + 9, z: pickup.z }); pickup.halt = 1e9
  for (let i = 0; i < 60 * 7; i++) { pickup.speed = 0; game.step() }
  assert.equal(r.about(a), r.about(both[0]), 'one group of four')
  pickup.halt = 0
  Object.assign(a, { x: a.x + 90 }); Object.assign(b, { x: b.x + 90 })
  for (let i = 0; i < 60 * 7; i++) game.step()
  assert.notEqual(r.about(a), r.about(both[0])); assert.equal(r.about(a), r.about(b)); assert.equal(r.about(both[0]), r.about(both[1]))
  // both die: their area is gone at once
  const area = r.about(a)!
  sim.blast(a.x + 1.5, a.y, a.z)
  for (let i = 0; i < 13; i++) game.step()
  assert.ok(!a.alive && !b.alive && !areas.includes(area))
})

test('no new report while the player follows the man', () => {
  const game = begin(1, 4), { sim } = game, p = sim.armed.men[0], { reports: r } = game as unknown as { reports: { about(p: object): Area | null } }
  sim.drone.mark = { kind: 'person', id: p.id }; sim.drone.state = 'locked'
  const area = r.about(p)!
  Object.assign(area, { x: area.x + 500 }) // far outside
  for (let i = 0; i < 60 * 9; i++) { sim.drone.mark = { kind: 'person', id: p.id }; sim.drone.blockedFor = 0; game.step() }
  assert.equal(r.about(p), area)
  sim.drone.drop()
  for (let i = 0; i < 30; i++) game.step()
  assert.notEqual(r.about(p), area); assert.ok(r.about(p)!.fresh > 0.8)
  for (let i = 0; i < 60 * 6; i++) game.step()
  assert.ok(r.about(p)!.fresh < 0.2)
})

test('a tap on the small map flies there in 0.6 s, lets go, and shows the area; not while a missile needs the target', () => {
  const game = begin(1, 3), { sim } = game, { drone } = sim
  drone.pose({ x: 10, z: 10, short: 0.5 }); game.step()
  game.goto(200, -150)
  for (let i = 0; i < 38; i++) game.step()
  assert.ok(Math.hypot(drone.target[0] - 200, drone.target[2] + 150) < 1, `${drone.target}`)
  for (let i = 0; i < 20; i++) game.step()
  assert.ok(Math.abs(drone.short - 3.5) < 1, `${drone.short}`)
  drone.pose({ x: 0, z: 0, short: 20 }); game.step(); game.goto(-100, 100)
  for (let i = 0; i < 40; i++) game.step()
  for (let i = 0; i < 20; i++) game.step()
  assert.ok(Math.abs(drone.short - 3.5) < 1, 'from far away too')
  drone.mark = { kind: 'person', id: sim.armed.men[0].id }; drone.state = 'locked'
  sim.missile.launch(drone.position, drone.target); game.goto(300, 300); game.step()
  assert.notEqual(drone.mark, null)
})

test('a mission begins over the area of an armed man, and in mission 1 he can be seen within 40 seconds', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const game = begin(1, seed), { sim } = game, { drone } = sim, near = [...sim.armed.men].sort((a, b) => Math.hypot(a.x - drone.target[0], a.z - drone.target[2]) - Math.hypot(b.x - drone.target[0], b.z - drone.target[2])), man = near[0]
    // close, but the player has to find him himself
    const off = Math.hypot(man.x - drone.target[0], man.z - drone.target[2])
    assert.ok(off > 5 && off < 45 && drone.short < 5, `seed ${seed}: ${off.toFixed(0)} m, ${drone.short} degrees`)
    let seen = 0
    for (let i = 0; i < 60 * 40; i++) { game.step(); if (i % 60 === 0 && !town.world.between(...drone.position, man.x, man.y + 1.2, man.z, true)) seen++ }
    assert.ok(seen >= 10, `seed ${seed}: seen for ${seen} of 40 s`)
  }
})

test('in the first three missions armed men are in the open most of the time', () => {
  for (const mission of [1, 2, 3]) {
    let open = 0, all = 0
    for (let seed = 1; seed <= 4; seed++) {
      const { sim } = begin(mission, seed)
      const c = { ...begin(mission, seed).control }
      for (let s = 0; s < 150; s++) { for (let i = 0; i < 60; i++) sim.step(c); for (const p of sim.armed.men) { all++; if (p.visible && sim.armed.views(p.x, p.z, p.y + 1.2, 2) >= 3) open++ } }
    }
    console.log(`mission ${mission}: in the open ${((open / all) * 100).toFixed(0)}% of the time`)
    assert.ok(open / all > 0.7, `mission ${mission}: ${open / all}`)
  }
})
