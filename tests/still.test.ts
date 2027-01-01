import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { MISSIONS } from '../src/game/missions.ts'
import { Progress } from '../src/game/progress.ts'

const root = fileURLToPath(new URL('..', import.meta.url)), folder = `${root}public/still`

test('every level has its still pictures, and none is heavy', () => {
  const want = MISSIONS.flatMap((_, i) => [`side-${i + 1}.webp`, `up-${i + 1}.webp`]).sort(), have = readdirSync(folder).filter((f) => !f.startsWith('.')).sort()
  assert.deepEqual(want.filter((f) => !have.includes(f)), [], 'these are missing: src/view/dev/still.mjs makes them')
  assert.deepEqual(have.filter((f) => !want.includes(f)), [], 'these belong to no level')
  for (const f of have) assert.ok(statSync(`${folder}/${f}`).size <= 88 * 1024, `${f}: ${(statSync(`${folder}/${f}`).size / 1024).toFixed(0)} KB`)
})

test('the page shows the picture of the level that begins', () => {
  // the small script of the page, as the build leaves it
  const code = /<script>\n((?:(?!<\/script>)[\s\S])*?'pid\.levels'[\s\S]*?)<\/script>/.exec(readFileSync(`${root}index.html`, 'utf8'))![1].replace(/LAST = \d+, STILLS = '[^']*'/, `LAST = ${MISSIONS.length}, STILLS = '0a1b2c3d'`)
  const run = new Function('localStorage', 'matchMedia', 'Image', `${code}\nreturn level`) as (...a: unknown[]) => number
  let kept: string | null = null, asked = ''
  const store = { getItem: () => kept, setItem: () => {} }
  Object.defineProperty(globalThis, 'localStorage', { value: store, configurable: true })
  const all = Array.from({ length: MISSIONS.length + 1 }, () => 1)
  for (const state of [null, '[]', '{"1":1}', 'broken', '7', '[0,1]', '[0,3,7,1]', '[0,0,1]', '[0,6,1]', '[null,"1",1]', JSON.stringify(all), JSON.stringify(all.slice(0, -1)), JSON.stringify(all.map((_, i) => (i === 4 ? 0 : 15)))]) for (const side of [false, true]) {
    kept = state
    const level = run(store, () => ({ matches: side }), class { set src(name: string) { asked = name } })
    assert.equal(level, new Progress().next(MISSIONS.length), `kept: ${state}`)
    assert.equal(asked, `still/${side ? 'side' : 'up'}-${level}.webp?0a1b2c3d`)
  }
})
