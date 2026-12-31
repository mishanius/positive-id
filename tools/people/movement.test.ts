// node --test --experimental-strip-types tools/people/movement.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { CARRIED, CLIPS, isWeapon } from '../../src/contracts.ts'
import { clothes } from '../../src/view/people/clothes.ts'
import { movementOf } from '../../src/view/people/movement.ts'

const data = JSON.parse(readFileSync(new URL('../../public/people/people.json', import.meta.url), 'utf8'))

test('every pair of clip and thing leads to a movement that exists', () => {
  for (const clip of CLIPS) for (const thing of CARRIED) assert.ok(data.clips[movementOf(clip, thing).clip], `${clip} with ${thing}`)
})

test('a weapon is always shown, and always held in both hands while its man walks, stands or runs', () => {
  for (const clip of CLIPS) for (const thing of CARRIED.filter((_, i) => isWeapon(i))) {
    const to = movementOf(clip, thing)
    assert.equal(to.thing, thing)
    if (['walk', 'walk2', 'run', 'idle', 'idle2', 'talk', 'phone'].includes(clip)) assert.match(to.clip, /Rifle$/)
  }
})

test('nobody without a weapon moves as if he had one, and nothing harmless turns into a weapon', () => {
  for (const clip of CLIPS.filter((c) => !/Rifle|standBed|leanWindow/.test(c))) for (const thing of CARRIED.filter((_, i) => !isWeapon(i))) {
    const to = movementOf(clip, thing)
    assert.doesNotMatch(to.clip, /Rifle/)
    assert.ok(!['rifle', 'launcher', 'machinegun'].includes(to.thing))
  }
})

test('people.json has what the contract asks for', () => {
  assert.deepEqual(Object.keys(data.clips).slice(0, CLIPS.length), [...CLIPS])
  for (const thing of CARRIED.slice(1)) assert.ok(data.carried[thing], thing)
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
