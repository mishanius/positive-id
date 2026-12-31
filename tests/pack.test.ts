import assert from 'node:assert/strict'
import { test } from 'node:test'
import { answer, Pack, soon } from '../src/load/pack.ts'

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text)
/** a pack as tools/pack/pack.mjs writes it */
export function made(files: [name: string, text: string, uses: number][], next: string[] = []): Uint8Array {
  const list = bytes(JSON.stringify([files.map(([name, text, uses]) => [name, bytes(text).length, uses]), next])), head = new Uint8Array(4)
  new DataView(head.buffer).setUint32(0, list.length, true)
  return Uint8Array.from([head, list, ...files.map(([, text]) => bytes(text))].flatMap((b) => [...b]))
}
/** what the line brings: pieces of any size; it breaks off, or hangs */
const line = (all: Uint8Array, piece: number, end = all.length, hangs = false): Promise<Response> => Promise.resolve(new Response(new ReadableStream({
  async start(c) {
    for (let at = 0; at < end; at += piece) { c.enqueue(all.slice(at, Math.min(end, at + piece))); await null }
    if (hangs) return
    // an error throws away what nobody has read yet
    if (end < all.length) setTimeout(() => c.error(new Error('gone')), 20); else c.close()
  },
})))
const text = async (p: Pack, name: string): Promise<string | null> => { const b = await p.take(name); return b && new TextDecoder().decode(b) }
const FILES: [string, string, number][] = [['a.json', '{"a":1}', 1], ['empty.txt', '', 1], ['b.bin', 'twice wanted', 2], ['c.bin', 'the last one', 1]]

test('a pack gives every file, wherever the line cuts it', async () => {
  const all = made(FILES)
  for (const piece of [1, 3, 4, 5, 17, 64, all.length]) {
    const p = new Pack(line(all, piece))
    // asked in another order than they come, one of them twice, and one that is not there
    assert.deepEqual(await Promise.all(['c.bin', 'b.bin', 'a.json', 'empty.txt', 'b.bin', 'no.bin'].map((n) => text(p, n))), ['the last one', 'twice wanted', '{"a":1}', '', 'twice wanted', null], `pieces of ${piece}`)
    assert.equal(await text(p, 'a.json'), null, 'the bytes of a file go when everybody has them')
    assert.equal(p.got, all.length)
  }
})

test('a pack that breaks off gives what it has, and nobody waits for the rest', async () => {
  const all = made(FILES), p = new Pack(line(all, 5, all.length - 4))
  assert.deepEqual(await Promise.all(FILES.map(([n]) => text(p, n))), ['{"a":1}', '', 'twice wanted', null])
  assert.equal(await text(new Pack(Promise.reject(new Error('no line'))), 'a.json'), null)
  assert.equal(await text(new Pack(Promise.resolve(new Response('', { status: 404 }))), 'a.json'), null)
})

test('a pack that hangs is given up, and what a start does not need is not kept', async () => {
  const all = made(FILES), began = performance.now(), p = new Pack(line(all, 5, all.length - 4, true), { patience: 60 })
  assert.deepEqual(await Promise.all(FILES.map(([n]) => text(p, n))), ['{"a":1}', '', 'twice wanted', null])
  assert.ok(performance.now() - began < 2000)
  await assert.rejects(soon(new Promise(() => {}), 20))
  const light = new Pack(line(all, 7), { spare: (n) => n === 'b.bin' })
  assert.deepEqual(await Promise.all(FILES.map(([n]) => text(light, n))), ['{"a":1}', '', null, 'the last one'])
})

test('an answer out of the pack is read like one of the net', async () => {
  const of = (): Response => answer(bytes('{"a":1}').buffer as ArrayBuffer, 'x/info.json')
  assert.ok(of().ok); assert.deepEqual(await of().json(), { a: 1 }); assert.equal((await of().blob()).type, 'application/json'); assert.equal((await of().arrayBuffer()).byteLength, 7)
  const reader = of().body!.getReader(); let n = 0
  for (let r = await reader.read(); !r.done; r = await reader.read()) n += r.value.length
  assert.equal(n, 7)
})
