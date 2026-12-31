// node --test --experimental-strip-types src/ui/markdown.test.ts
import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { parse, pieces } from './markdown.ts'

test('wrapped paragraphs and items stay together', () => {
  assert.deepEqual(parse('# Credits\n\n**Map** © a,\nhttps://a.org/x.\n\n- one\n  goes on\n- two\n\n## Rest\ntext'), [
    { kind: 'text', text: '**Map** © a, https://a.org/x.' }, { kind: 'item', text: 'one goes on' }, { kind: 'item', text: 'two' }, { kind: 'title', text: 'Rest' }, { kind: 'text', text: 'text' },
  ])
})

test('a table becomes entries without its head', () => {
  assert.deepEqual(parse('| What | Author |\n|---|:--|\n| Air | kyles |\n| Lock | |\n\nend'), [{ kind: 'row', cells: ['Air', 'kyles'] }, { kind: 'row', cells: ['Lock'] }, { kind: 'text', text: 'end' }])
})

test('links end before the full stop, and nothing but https is a link', () => {
  assert.deepEqual(pieces('see https://a.org/x. and **b**'), [{ text: 'see ' }, { text: 'a.org/x', link: 'https://a.org/x' }, { text: '. and ' }, { text: 'b', bold: true }])
  assert.deepEqual(pieces('[x](https://a.org) [y](javascript:1)'), [{ text: 'x', link: 'https://a.org' }, { text: ' [y](javascript:1)' }])
})

test('the credits of this game are read completely', { skip: !fs.existsSync('CREDITS.md') }, () => {
  const file = fs.readFileSync('CREDITS.md', 'utf8'), all = parse(file).map((b) => ('cells' in b ? b.cells.join(' ') : b.text)).join(' ')
  for (const word of ['OpenStreetMap', 'B612', 'three.js']) assert.ok(all.includes(word), word)
  // every link of the file arrives as a link
  const links = parse(file).flatMap((b) => ('cells' in b ? b.cells : [b.text])).flatMap(pieces).filter((p) => p.link).length
  assert.equal(links, (file.match(/https:\/\//g) ?? []).length)
})
