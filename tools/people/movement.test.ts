// node --test --experimental-strip-types tools/people/movement.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { CARRIED, CLIPS, isWeapon } from '../../src/contracts.ts'
import { shows } from '../../src/sim/shows.ts'
import { clothes } from '../../src/view/people/clothes.ts'
import { movementOf } from '../../src/view/people/movement.ts'

const data = JSON.parse(readFileSync(new URL('../../public/people/people.json', import.meta.url), 'utf8'))

test('every pair of clip and thing leads to a movement that exists', () => {
  for (const clip of CLIPS) for (const thing of CARRIED) assert.ok(data.clips[movementOf(clip, thing).clip], `${clip} with ${thing}`)
})

const OPEN = ['rifle', 'launcher', 'machinegun'] as const, LEGS = /^(walk|walk2|walkOld|hurry|idle.*|talk.*|listen|phone|check)$/

test('an open weapon is always shown, and always held in both hands while its man walks or stands', () => {
  for (const clip of CLIPS) for (const thing of OPEN) {
    const to = movementOf(clip, thing)
    assert.ok(to.thing === thing || /Car$/.test(clip), `${clip} with ${thing}`)
    if (LEGS.test(clip) || clip === 'run') assert.match(to.clip, /^(walk|idle|run)Rifle$/)
  }
})

test('a hidden rifle can be seen now and then wherever its man walks or stands, and it has the same legs then', () => {
  for (const clip of CLIPS.filter((c) => LEGS.test(c) && !/Rifle/.test(c))) for (const thing of ['rifleCoat', 'rifleLeg'] as const) {
    if (clip === 'hurry' && thing === 'rifleCoat') continue
    const to = movementOf(clip, thing)
    assert.match(to.out ?? '', /^(walk|idle)Rifle$/); assert.equal(to.thing, 'rifle')
    assert.deepEqual(data.clips[to.clip].keys.m, data.clips[to.out!].keys.m)
  }
  let most = 0, seen = 0
  for (let seed = 0; seed < 1; seed += 0.01) for (let t = 0, dark = 0; t < 60; t += 0.05) { const s = shows(seed, t); seen += +(s > 0.5); dark = s > 0.9 ? 0 : dark + 0.05; most = Math.max(most, dark) }
  assert.ok(most < 7, `hidden for ${most} s`); assert.ok(seen / 120000 > 0.12 && seen / 120000 < 0.25, `seen ${seen / 120000} of the time`)
})

test('both long bags look alike in everything but `check`', () => {
  for (const clip of CLIPS) if (clip !== 'check') assert.deepEqual(movementOf(clip, 'longBag'), movementOf(clip, 'rifleBag'))
  assert.equal(movementOf('check', 'rifleBag').thing, 'longBagOpen'); assert.equal(movementOf('check', 'longBag').clip, 'idle')
})

test('nobody without a weapon moves as if he had one, and nothing harmless turns into a weapon', () => {
  for (const clip of CLIPS.filter((c) => !/Rifle|standBed|leanWindow/.test(c))) for (const thing of CARRIED.filter((_, i) => !isWeapon(i))) {
    const to = movementOf(clip, thing)
    assert.doesNotMatch(to.clip, /Rifle|Coat|Leg|openBag/); assert.equal(to.out, undefined)
    assert.ok(![...OPEN, 'longBagOpen'].includes(to.thing))
  }
})

test('people.json has what the contract asks for', () => {
  assert.deepEqual(Object.keys(data.clips).slice(0, CLIPS.length), [...CLIPS])
  for (const clip of CLIPS) for (const thing of CARRIED.slice(1)) { const { thing: shown } = movementOf(clip, thing); assert.ok(shown === 'none' || data.carried[shown], shown) }
  assert.ok(data.texture.height <= 4096 && data.bones <= 30)
  assert.ok(data.avatars.filter((a: { armed: boolean }) => a.armed).length >= 4)
})

test('colours stay in the range of real cloth for every seed', () => {
  const out = new Float32Array(20)
  for (const a of data.avatars) for (let s = 0; s < 1; s += 0.003) {
    clothes(a.wardrobe, s, out, 0)
    for (let k = 0; k < 20; k++) if (k % 4 < 3) assert.ok(out[k]! >= 0.005 && out[k]! <= 0.79, `${a.id} ${s} ${k}: ${out[k]}`)
    assert.ok(out[15]! > -0.01 && out[15]! < 0.07)
  }
})
