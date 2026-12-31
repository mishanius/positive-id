import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Vec3 } from '../src/contracts.ts'
import { Ground } from '../src/sim/ground.ts'
import { Rng } from '../src/sim/math.ts'
import { CROWNS, World } from '../src/sim/world.ts'
import { makeCity } from './city.ts'

const city = makeCity(), world = new World(city, new Ground(city))
const unit = (v: Vec3): Vec3 => { const d = Math.hypot(...v); return [v[0] / d, v[1] / d, v[2] / d] }

test('a ray from above finds the roof, the wall with its outward normal, and the ground', () => {
  const b = city.buildings[0], [x0, z1, x1, , , z0] = b.p, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2
  const roof = world.raycast([cx, 500, cz], [0, -1, 0], 1000)
  assert.equal(roof.kind, 'building'); assert.equal(roof.index, 0)
  assert.ok(Math.abs(roof.distance - (500 - b.h)) < 1e-9); assert.deepEqual(roof.normal, [0, 1, 0])
  const wall = world.raycast([x0 - 10, 3, cz], [1, 0, 0], 100)
  assert.equal(wall.kind, 'building'); assert.ok(Math.abs(wall.distance - 10) < 1e-9); assert.ok(wall.normal[0] < -0.999)
  const south = world.raycast([cx, 3, z1 + 5], [0, 0, -1], 100)
  assert.ok(south.normal[2] > 0.999)
  const ground = world.raycast([0, 1000, 0], unit([0.3, -1, 0.2]), 5000)
  assert.equal(ground.kind, 'ground'); assert.ok(Math.abs(ground.distance - 1000 * Math.hypot(0.3, 1, 0.2)) < 1e-6)
})

test('the same answer as trying every wall by brute force', () => {
  const rng = new Rng(3)
  let hits = 0
  for (let i = 0; i < 3000; i++) {
    const from: Vec3 = [rng.range(-900, 900), rng.range(300, 1500), rng.range(-900, 900)], to: Vec3 = [rng.range(-190, 190), 0, rng.range(-190, 190)]
    const d = unit([to[0] - from[0], to[1] - from[1], to[2] - from[2]])
    let best = -from[1] / d[1], who = -1
    city.buildings.forEach((b, n) => {
      const inside = (x: number, z: number) => x >= b.p[0] && x <= b.p[2] && z <= b.p[1] && z >= b.p[5] // all of them are rectangles
      const t = (b.h - from[1]) / d[1]
      if (t < best && inside(from[0] + d[0] * t, from[2] + d[2] * t)) { best = t; who = n }
      for (const [axis, value] of [[0, b.p[0]], [0, b.p[2]], [2, b.p[1]], [2, b.p[5]]] as const) {
        const s = (value - from[axis]) / d[axis], y = from[1] + d[1] * s, x = from[0] + d[0] * s, z = from[2] + d[2] * s
        if (s > 0 && s < best && y <= b.h && y >= 0 && inside(axis === 0 ? value : x, axis === 2 ? value : z)) { best = s; who = n }
      }
    })
    const hit = world.raycast(from, d, 1e5, { trees: false })
    assert.equal(hit.index, who); assert.ok(Math.abs(hit.distance - best) < 1e-6)
    if (who >= 0) hits++
  }
  assert.ok(hits > 500)
})

test('walls stop the view, open streets do not; crowns stop the view but not a missile', () => {
  const [x0, z1, x1, , , z0] = city.buildings[0].p, z = (z0 + z1) / 2
  assert.equal(world.blocked([x0 - 5, 1, z], [x1 + 5, 1, z]), true)
  assert.equal(world.blocked([0, 1.5, -100], [0, 1.5, 100]), false)
  const [tx, tz, species, scale] = city.trees[0], [middle] = CROWNS[city.species[species]]
  const above: Vec3 = [tx, 60, tz], below: Vec3 = [tx, 1, tz]
  assert.equal(world.blocked(above, below), true)
  assert.equal(world.blocked(above, below, { trees: false }), false)
  const hit = world.raycast(above, [0, -1, 0], 100)
  assert.equal(hit.kind, 'tree'); assert.ok(hit.distance < 60 - middle * scale)
})

test('walkers are kept out of walls', () => {
  const rng = new Rng(5)
  for (let i = 0; i < 4000; i++) {
    const b = rng.pick(city.buildings), x = rng.range(b.p[0] - 1, b.p[2] + 1), z = rng.range(b.p[5] - 1, b.p[1] + 1)
    const deep = Math.min(x - b.p[0], b.p[2] - x, z - b.p[5], b.p[1] - z)
    if (deep > 0.7) continue // nobody gets further in than one step
    world.keepOut(x, z, 0.3)
    assert.equal(world.insideBuilding(world.px, world.pz), -1)
  }
})

test('more than 200,000 rays a second', () => {
  const rng = new Rng(9), rays: [Vec3, Vec3][] = []
  for (let i = 0; i < 20000; i++) {
    const a = rng.range(0, 7), from: Vec3 = [Math.cos(a) * 1500, 1300, Math.sin(a) * 1500]
    rays.push([from, unit([rng.range(-190, 190) - from[0], -from[1], rng.range(-190, 190) - from[2]])])
  }
  for (const [o, d] of rays) world.raycast(o, d, 5000)
  // the best of ten: the machine has other things to do as well
  let rate = 0
  for (let k = 0; k < 10; k++) {
    const t = performance.now()
    for (const [o, d] of rays) world.raycast(o, d, 5000)
    rate = Math.max(rate, rays.length / ((performance.now() - t) / 1000))
  }
  console.log(`rays a second: ${Math.round(rate / 1000)}k`)
  assert.ok(rate > 200_000)
})
