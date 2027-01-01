import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MISSIONS } from '../src/game/missions.ts'
import { still } from '../src/sim/drone.ts'
import { Racer } from '../src/sim/racer.ts'
import { Simulation } from '../src/sim/simulation.ts'
import { models, town } from './town.ts'

test('a car that is hit while it drives is a wreck at once, rolls out a few metres on the street, and hurts nobody', () => {
  const ways: number[] = []
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const sim = new Simulation(town, models, { ...MISSIONS[2]!.setup, seed }), { traffic, crowd } = sim, car = traffic.create(1), hands = still()
    car.armed = true; assert.ok(traffic.drop(car)); car.racer = new Racer(traffic, car, 15, (s, out) => sim.drone.later(s, out))
    for (let i = 0; i < 60 * 40 && !(i > 600 && car.speed > 12); i++) { sim.drone.pose({ x: car.x, z: car.z, short: 3 }); sim.step(hands) }
    const { x, z, speed, heading } = car
    assert.ok(speed > 12); sim.blast(x, car.y + 1, z)
    assert.equal(car.mode, 'wreck', 'it counts at once')
    const alive = crowd.list.filter((p) => p.alive).length
    for (let i = 0; i < 180; i++) sim.step(hands)
    const far = Math.hypot(car.x - x, car.z - z), along = (car.x - x) * Math.sin(heading) + (car.z - z) * Math.cos(heading), corner = (side: number): string | undefined => town.world.ground.layer(car.x + Math.sin(heading) * (car.length / 2 - 0.3) - Math.cos(heading) * side, car.z + Math.cos(heading) * (car.length / 2 - 0.3) + Math.sin(heading) * side)
    assert.equal(car.speed, 0, 'it stands'); assert.ok(Math.abs(far - along) < 0.01, 'straight on'); assert.ok(far <= (speed * speed) / 22 + 0.1, `${far} m`)
    assert.ok([-0.7, 0.7].every((s) => ['asphalt', 'parking'].includes(corner(s) ?? '')), `seed ${seed}: it stands on the street`)
    assert.ok(crowd.list.filter((p) => p.alive).length === alive, 'the rolling wreck hurts nobody')
    ways.push(far)
  }
  console.log(`a wreck rolls ${ways.map((w) => w.toFixed(1)).join(', ')} m`)
  assert.ok(ways.filter((w) => w > 3).length >= 4)
})
