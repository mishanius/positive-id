// node --test --experimental-strip-types src/ui/begun.test.ts
import assert from 'node:assert/strict'
import test from 'node:test'
import type { HudState } from '../contracts.ts'
import { begun } from './begun.ts'

const at = (phase: string, number: number, timeLeft: number, armed = [3, 3], unarmedKilled = 0): HudState =>
  ({ phase, mission: { number, name: '', brief: '', timeLeft }, armed: { left: armed[0], total: armed[1] }, unarmedKilled }) as unknown as HudState

test('a level begins with the page, after a result, with another number, and when the clock is full again', () => {
  assert.ok(begun(at('playing', 1, 300), { phase: '', mission: 0, time: 0 }))
  assert.ok(begun(at('playing', 2, 300), { phase: 'won', mission: 1, time: 100 }))
  assert.ok(begun(at('playing', 1, 300), { phase: 'lost', mission: 1, time: 0 }))
  assert.ok(begun(at('playing', 1, 300), { phase: 'paused', mission: 1, time: 120 }), 'start again from the pause')
  assert.ok(begun(at('playing', 1, 300), { phase: 'playing', mission: 1, time: 120 }), 'start again with a key')
  assert.ok(begun(at('playing', 7, 300), { phase: 'paused', mission: 1, time: 120 }), 'another level from the list')
})

test('going on after a pause, a new wave and every other picture are no beginning', () => {
  assert.ok(!begun(at('playing', 1, 120), { phase: 'paused', mission: 1, time: 120 }))
  assert.ok(!begun(at('playing', 1, 119.9), { phase: 'playing', mission: 1, time: 120 }))
  assert.ok(!begun(at('playing', 21, 200, [4, 7]), { phase: 'playing', mission: 21, time: 80 }))
  assert.ok(!begun(at('paused', 1, 300), { phase: 'playing', mission: 1, time: 120 }))
  assert.ok(!begun(at('won', 1, 300), { phase: 'playing', mission: 1, time: 120 }))
})
