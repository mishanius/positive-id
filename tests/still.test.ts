import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { MISSIONS } from '../src/game/missions.ts'
import { Progress } from '../src/game/progress.ts'

const root = fileURLToPath(new URL('..', import.meta.url)), folder = `${root}public/still`

test('every level has its still pictures, and none is heavy', () => {
  const want = MISSIONS.flatMap(({ id }) => [`side-${id}.webp`, `up-${id}.webp`]).sort(), have = readdirSync(folder).filter((f) => !f.startsWith('.')).sort()
  assert.deepEqual(want.filter((f) => !have.includes(f)), [], 'these are missing: src/view/dev/still.mjs makes them')
  assert.deepEqual(have.filter((f) => !want.includes(f)), [], 'these belong to no level')
  for (const f of have) assert.ok(statSync(`${folder}/${f}`).size <= 128 * 1024, `${f}: ${(statSync(`${folder}/${f}`).size / 1024).toFixed(0)} KB`)
})

test('the page shows the picture of the level that begins', () => {
  // the small script of the page, as the build leaves it
  const ids = MISSIONS.map((m) => m.id), code = /<script>\n((?:(?!<\/script>)[\s\S])*?'pid\.stars'[\s\S]*?)<\/script>/.exec(readFileSync(`${root}index.html`, 'utf8'))![1].replace(/LEVELS = \[[^\]]*\], STILLS = '[^']*'/, `LEVELS = ${JSON.stringify(ids)}, STILLS = '0a1b2c3d'`)
  const run = new Function('localStorage', 'matchMedia', 'Image', `${code}\nreturn level`) as (...a: unknown[]) => string
  let kept: Record<string, string> = {}, asked = ''
  const store = { getItem: (key: string) => kept[key] ?? null, setItem: () => {} }
  Object.defineProperty(globalThis, 'localStorage', { value: store, configurable: true })
  const all = Object.fromEntries(ids.map((id) => [id, 15])), now = [null, '{}', '[1,1]', 'broken', '7', '{"light":1}', '{"light":6}', '{"light":7,"rush":1}', '{"rush":1}', '{"light":"3","rush":null}', JSON.stringify(all), JSON.stringify({ ...all, watch: 0 }), JSON.stringify({ ...all, [ids[3]]: 2 })]
  for (const stars of now) for (const old of [null, 'broken', '{"1":1}', '[0,1]', '[0,3,7,1]', '[0,0,1]', '[null,"1",1]', '[0,1,1,1,1,1,1]']) for (const side of [false, true]) {
    kept = { ...(stars === null ? {} : { 'pid.stars': stars }), ...(old === null ? {} : { 'pid.levels': old }) }
    const level = run(store, () => ({ matches: side }), class { set src(name: string) { asked = name } })
    assert.equal(level, ids[new Progress().next(ids.length) - 1], `kept: ${stars} and ${old}`)
    assert.equal(asked, `still/${side ? 'side' : 'up'}-${level}.webp?0a1b2c3d`)
  }
})
