// node --test --experimental-strip-types src/ui/areas.test.ts
import assert from 'node:assert/strict'
import test from 'node:test'
import { outlook, under } from './areas.ts'

/** Looks north (azimuth pi) at the ground around x, z: the far side of the picture is wider. Order as in the game: top left, top right, bottom right, bottom left. */
const north = (x: number, z: number, size = 50): number[] => [x - size * 1.2, z - size, x + size * 1.2, z - size, x + size, z + size, x - size, z + size]
const sight = { azimuth: Math.PI, depression: 0.8, range: 1800, lat: 0, lon: 0 }
const at = (footprint: number[], ...hints: [number, number, number][]) => outlook({ footprint, sight, hints: hints.map(([x, z, r]) => ({ x, z, r, fresh: 0 })) })

test('the cross lies where the diagonals meet', () => {
  const [x, z] = under([-60, -50, 60, -50, 50, 50, -50, 50])
  // the far half of a picture covers more ground than the near one
  assert.ok(Math.abs(x) < 1e-9 && Math.abs(z - 4.545) < 0.01, `${x}, ${z}`)
})

test('the camera looks into an area, and then no arrow is needed', () => {
  const o = at(north(0, 0), [300, 0, 80], [20, 30, 80])
  assert.equal(o.inside, 1); assert.equal(o.way, null)
})

test('an area that is partly in the picture needs no arrow either', () => {
  const o = at(north(0, 0), [110, 0, 80])
  assert.equal(o.inside, -1); assert.equal(o.way, null)
})

test('the arrow points to the nearest area, as it is seen on the screen', () => {
  const deg = (o: ReturnType<typeof at>): number => Math.round((o.way!.angle * 180) / Math.PI) || 0
  // looking north: east is right, west is left, further north is up
  assert.equal(deg(at(north(0, 0), [400, 4.5, 80])), 0)
  assert.equal(Math.abs(deg(at(north(0, 0), [-400, 4.5, 80]))), 180)
  assert.equal(deg(at(north(0, 0), [0, -500, 80])), -90)
  assert.equal(deg(at(north(0, 0), [0, 500, 80])), 90)
  const o = at(north(0, 0), [0, 500, 80], [300, 4.5, 100])
  assert.equal(deg(o), 0); assert.ok(Math.abs(o.way!.metres - 200) < 2, String(o.way!.metres))
})

test('looking south everything is the other way round', () => {
  const o = outlook({ footprint: [60, 50, -60, 50, -50, -50, 50, -50], sight: { ...sight, azimuth: 0 }, hints: [{ x: 400, z: -4.5, r: 80, fresh: 0 }] })
  assert.equal(Math.abs(Math.round((o.way!.angle * 180) / Math.PI)), 180)
})

test('no hints: nothing to show', () => { assert.deepEqual(outlook({ footprint: north(0, 0), sight }).way, null) })
