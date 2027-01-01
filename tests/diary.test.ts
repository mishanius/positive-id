import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Diary, type Played } from '../src/game/diary.ts'

test('the diary of a mission: pictures a second, the slowest tenth, and whether the picture had to become smaller', () => {
  const list: Played[] = [], diary = new Diary(list), size = (width: number) => ({ width, height: width * 2, quality: 'low' })
  diary.picture(1); diary.note(size(800), 0); assert.equal(list.length, 0, 'the menu is no mission')
  diary.begin(2)
  for (let i = 0; i < 270; i++) diary.picture(1 / 30)
  diary.note(size(807), 0)
  for (let i = 0; i < 30; i++) diary.picture(1 / 15)
  diary.note(size(666), 1)
  const [m] = list
  assert.equal(m.end, 'playing')
  diary.end('won'); diary.picture(1); diary.note(size(100), 2)
  assert.ok(Math.abs(m.seconds - 11) < 0.01); assert.ok(Math.abs(m.rate - 27.3) < 0.1, `${m.rate}`); assert.ok(Math.abs(m.slow - 15) < 0.5, `${m.slow}`)
  assert.deepEqual([m.mission, m.end, m.width, m.widest, m.eased], [2, 'won', 666, 807, 1])
  for (let i = 0; i < 20; i++) diary.begin(1)
  assert.equal(list.length, 12)
})
