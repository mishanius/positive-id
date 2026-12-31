// node --test --experimental-strip-types src/view/objects/budget.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Budget } from './files.ts'

/** triangles that are really drawn when all limits are stretched, the way Field and Vehicles choose their levels */
const drawn = (scales: number[], from: number[], triangles: number[], stretch: number) =>
  scales.reduce((sum, s) => { let level = 0; while (level < from.length && s / stretch < from[level]!) level++; return sum + (triangles[level] ?? 0) }, 0)

test('the smallest stretch that keeps the limit is taken', () => {
  const from = [60, 15, 4.6, 1.8], triangles = [5700, 1800, 380, 90, 20]
  for (const [count, scale] of [[8, 90], [60, 30], [400, 12], [2500, 3], [9000, 1]] as const) {
    const scales = Array.from({ length: count }, (_, i) => scale * (0.8 + (0.4 * i) / count)), b = new Budget(120_000)
    for (const s of scales) b.count(s, from, triangles, 0)
    const k = b.stretch(), now = drawn(scales, from, triangles, k), least = drawn(scales, from, triangles, 1e9)
    assert.ok(now <= 120_000 || now === least, `${count} at ${scale}: ${now} triangles`)
    // one step less would not have been enough
    if (k > 1) assert.ok(drawn(scales, from, triangles, k / 2 ** (1 / 8)) > 120_000, `${count} at ${scale}: stretched too far (${k})`)
  }
})

test('nothing in the picture, nothing to stretch', () => { assert.equal(new Budget(1000).stretch(), 1) })
