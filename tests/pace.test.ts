// How many dots a phone draws: node --test --experimental-strip-types tests/pace.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Pace } from '../src/view/pace.ts'

/** the dots for one point of the page on a tall phone, and the fewest that are bearable */
const MOST = 2.045, LEAST = 1.3

/**
 * Plays so many seconds on a phone. `chip(size)`: milliseconds it needs for a picture of that size; `page`: milliseconds the page itself is busy; `hitch`: every so many pictures a long one.
 * A picture comes with a beat of the screen, 60 a second.
 */
function play(pace: Pace, seconds: number, chip: (size: number) => number, { page = 4, hitch = 0, from = 1000 } = {}): { sizes: number[]; now: number; tired: number } {
  const sizes: number[] = [], beat = 1000 / 60
  let now = from, tired = 0
  for (let n = 1; now < from + seconds * 1000; n++) {
    const needed = Math.max(1000 / pace.rate, chip(pace.size), page, hitch && n % hitch === 0 ? 120 : 0)
    now += Math.ceil(needed / beat - 0.15) * beat
    pace.step(now)
    if (pace.tired) { pace.tired = false; tired++ }
    sizes.push(pace.size)
  }
  return { sizes, now, tired }
}
const ready = (): Pace => { const p = new Pace(); p.limit(MOST, LEAST); return p }

test('a fast phone has all its dots as soon as the city is there, and keeps them', () => {
  const p = ready()
  assert.equal(p.size, LEAST)
  p.wake()
  const { sizes, tired } = play(p, 120, (s) => 3 * s * s, { hitch: 40 })
  assert.ok(sizes.every((s) => s === MOST), 'it has lost dots for nothing')
  assert.equal(tired, 0)
})

test('a slow phone finds a size that comes in time within a few seconds, and does not wander', () => {
  const p = ready()
  p.wake()
  // 42 ms for all the dots, 24 for half of them
  const { sizes } = play(p, 60, (s) => 6 + 8.6 * s * s)
  const at = (seconds: number) => sizes[Math.round(seconds * 28)]!
  assert.ok(6 + 8.6 * at(8) ** 2 < 33, `still too slow after eight seconds: ${at(8)}`)
  const changes = sizes.slice(8 * 28).filter((s, i, all) => i > 0 && s !== all[i - 1]).length
  assert.ok(changes <= 6, `it changed its size ${changes} times in less than a minute`)
})

test('never under the floor: what is still too slow there asks for simpler shadows', () => {
  const p = ready()
  p.wake()
  const { sizes, tired } = play(p, 20, () => 80)
  assert.ok(Math.min(...sizes) >= LEAST)
  assert.ok(tired === 0, 'the dots made no difference, so they are not the reason')
  const q = ready()
  q.wake()
  const slow = play(q, 20, (s) => 25 + 22 * s * s)
  assert.ok(Math.min(...slow.sizes) === LEAST && slow.tired > 0)
})

test('a busy page is no reason for fewer dots', () => {
  const p = ready()
  p.wake()
  const { sizes } = play(p, 60, (s) => 3 * s * s, { page: 48 })
  const fewer = sizes.filter((s) => s < MOST).length / sizes.length
  assert.ok(sizes.at(-1) === MOST && fewer < 0.15, `${Math.round(fewer * 100)} % of the time with fewer dots`)
})

test('a chip that falls behind is noticed even where the page does not wait for it', () => {
  const p = ready()
  p.wake()
  // 54 ms for all the dots, and the page goes on asking for 30 pictures a second
  const beat = 1000 / 30, chip = (s: number) => 4 + 12 * s * s, done: number[] = []
  let now = 1000, free = now, marks = 0
  const gl = { TIMEOUT_EXPIRED: 1, SYNC_GPU_COMMANDS_COMPLETE: 2, flush() {}, deleteSync() {}, fenceSync: () => { marks++; return { until: free } }, clientWaitSync: (m: { until: number }) => (now > m.until ? 0 : 1) } as unknown as WebGL2RenderingContext
  for (let i = 0; i < 30 * 20; i++) {
    now += beat
    if (p.full(gl, now)) continue
    p.step(now)
    free = Math.max(free, now) + chip(p.size)
    p.handed(gl, now)
    done.push(free - now)
  }
  assert.ok(chip(p.size) < beat, `still ${chip(p.size).toFixed(0)} ms for a picture`)
  assert.ok(Math.max(...done.slice(-60)) < 200, 'the chip is still far behind')
  assert.ok(marks > 50)
})

test('the calm menu with 20 pictures a second is not late', () => {
  const p = ready()
  p.rate = 20
  p.wake()
  assert.ok(play(p, 30, (s) => 3 * s * s).sizes.every((s) => s === MOST))
})
