import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TrafficState } from '../src/contracts.ts'
import { MISSIONS } from '../src/game/missions.ts'
import { still } from '../src/sim/drone.ts'
import { Racer } from '../src/sim/racer.ts'
import { Simulation } from '../src/sim/simulation.ts'
import { Tracks } from '../src/view/fx/tracks.ts'
import { models, town } from './town.ts'

test('who flees leaves marks of tyres, a few short ones a minute, and hardly anybody else does; and who drives off after standing leaves a warm patch', () => {
  const sim = new Simulation(town, models, { ...MISSIONS[2]!.setup, seed: 1 }), { traffic } = sim, car = traffic.create(1), hands = still(), tracks = new Tracks()
  car.armed = true; assert.ok(traffic.drop(car)); car.racer = new Racer(traffic, car, 15, (s, out) => sim.drone.later(s, out))
  const n = traffic.cars.length, f = () => new Float32Array(n), b = () => new Uint8Array(n), t: TrafficState = { count: 0, x: f(), y: f(), z: f(), heading: f(), kind: b(), colour: new Uint32Array(n), speed: f(), steer: f(), roll: f(), heat: f(), braking: b(), wrecked: b() }
  let his = 0, others = 0
  for (let i = 0; i < 60 * 60; i++) {
    sim.drone.pose({ x: car.x, z: car.z, short: 3 }); sim.step(hands)
    if (i % 2) continue
    t.count = Math.min(traffic.cars.length, n)
    for (let k = 0; k < t.count; k++) { const c = traffic.cars[k]!; t.x[k] = c.x; t.y[k] = c.y; t.z[k] = c.z; t.heading[k] = c.heading; t.speed[k] = c.speed; t.heat[k] = c.heat }
    tracks.update(t, i / 60, (_x, _y, _z, _strong, k) => { if (traffic.cars[k] === car) his++; else others++ })
  }
  console.log(`marks in a minute: ${his} pieces behind the back wheels of who flees, ${others} behind everybody else; ${tracks.counts()[1]} warm patches`)
  assert.ok(his > 10 && his < 400, `${his} pieces`); assert.ok(others < his, `${others} pieces of others, who brake hard only for him`); assert.ok(tracks.counts()[0] > 0 && tracks.counts()[1] > 0)
  tracks.clear(); assert.deepEqual(tracks.counts(), [0, 0])
})
