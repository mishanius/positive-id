import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
// @ts-expect-error a tool of the build, without types
import { FIRST, MORE, pack } from '../tools/pack/pack.mjs'

/** what a phone may wait for: megabytes on the line, and answers. tests/kept.mjs counts them once more in the browser */
const LIMIT = 5e6, ANSWERS = 8
const root = fileURLToPath(new URL('..', import.meta.url)), made = pack as (folder: string, list: unknown[]) => { names: string[]; missing: string[]; line: number }

test('the first pack is small, and every file that the packs name is there', () => {
  const first = made(`${root}public`, FIRST), more = made(`${root}public`, MORE)
  console.log(`first pack ${(first.line / 1e6).toFixed(2)} MB on the line, second ${(more.line / 1e6).toFixed(2)} MB`)
  assert.deepEqual([...first.missing, ...more.missing], [])
  assert.deepEqual(first.names.filter((n) => more.names.includes(n)), [], 'in both packs')
  assert.ok(first.line <= LIMIT, `${(first.line / 1e6).toFixed(2)} MB: a phone waits too long`)
})

test('a phone asks for few things before the start', () => {
  const page = readFileSync(`${root}index.html`, 'utf8'), count = (what: RegExp): number => page.match(what)?.length ?? 0
  // the page itself, the pack and the style sheet; and what the page names: the program, fonts, pictures (the two still ones stand in for each other)
  const answers = 3 + count(/<script[^>]* src=/g) + count(/rel="(preload|stylesheet|modulepreload)"/g) + count(/<img /g)
  assert.ok(answers <= ANSWERS, `${answers} answers to wait for`)
})
