import assert from 'node:assert/strict'
import { test } from 'node:test'
import { guard, watch } from '../src/game/guard.ts'
import { Pack } from '../src/load/pack.ts'

test('on a phone files are opened one after the other, in order, and never two pictures at the same time', async () => {
  const page = globalThis as unknown as Record<string, unknown>, steps: string[] = [], was = page.fetch
  let unpacking = 0, most = 0
  page.requestAnimationFrame = (f: () => void) => setTimeout(f, 1)
  // the network answers in the wrong order, and one file is missing
  page.fetch = async (name: string) => { await new Promise((r) => setTimeout(r, /b_|shapes/.test(name) ? 1 : 25)); return new Response('{"a":1}', { status: /missing/.test(name) ? 404 : 200 }) }
  page.createImageBitmap = async () => { most = Math.max(most, ++unpacking); await new Promise((r) => setTimeout(r, 5)); unpacking--; return {} }
  guard.step = (name) => { steps.push(name) }
  page.location = { href: 'https://city.test/game/' }
  const care = watch({ base: './', packs: [], phone: true, gently: true })
  const picture = async (name: string) => { const r = await fetch(`x/${name}`); if (!r.ok) return null; return createImageBitmap(await r.blob()) }
  const done = await Promise.race([
    Promise.all([
      fetch('x/info.json').then((r) => r.json()), picture('a_c.webp'), picture('b_c.webp'), picture('missing.webp'), picture('a_n.webp'),
      // some libraries read a file through its stream
      fetch('x/shapes.glb').then(async (r) => { const s = r.body!.getReader(); while (!(await s.read()).done); return 1 }), picture('b_n.webp'),
      fetch('x/ground.bin').then((r) => r.arrayBuffer()),
    ]),
    new Promise((r) => setTimeout(() => r('stuck'), 2500)),
  ])
  care.end()
  page.fetch = was
  assert.notEqual(done, 'stuck'); assert.equal(most, 1)
  assert.deepEqual(steps.filter((s) => /^(open|decode)/.test(s)), [
    'open x/info.json', 'open x/a_c.webp', 'decode x/a_c.webp', 'open x/b_c.webp', 'decode x/b_c.webp', 'open x/a_n.webp', 'decode x/a_n.webp', 'open x/shapes.glb', 'open x/b_n.webp', 'decode x/b_n.webp', 'open x/ground.bin',
  ])
})

test('the second pack is asked for while the packs are open, also in the gentle start after a fall; what is in none of them does not wait for it', async () => {
  const page = globalThis as unknown as Record<string, unknown>, was = page.fetch, bytes = (text: string) => new TextEncoder().encode(text)
  const made = (name: string, next: string[]): Uint8Array => { const list = bytes(JSON.stringify([[[name, 4, 1]], next])), all = new Uint8Array(8 + list.length); new DataView(all.buffer).setUint32(0, list.length, true); all.set(list, 4); all.set(bytes(name.slice(0, 4)), 4 + list.length); return all }
  page.requestAnimationFrame = (f: () => void) => setTimeout(f, 1)
  page.location = { href: 'https://city.test/game/' }
  for (const gently of [false, true]) {
    const asked: string[] = []
    let send = (): void => {}
    // the first pack hangs in the middle until `send`
    const slow = new Response(new ReadableStream({ start(c) { const all = made('one.bin', ['two.bin']); c.enqueue(all.slice(0, all.length - 2)); send = () => { c.enqueue(all.slice(all.length - 2)); c.close() } } }))
    page.fetch = async (name: string) => { asked.push(name); return new Response(name.includes('second') ? made('two.bin', []) as BodyInit : 'net') }
    const first = new Pack(Promise.resolve(slow)), second = new Pack(first.done.then(() => fetch('packs/second.bin')), { names: first.next })
    const care = watch({ base: './', packs: [first, second], phone: true, gently }), text = async (name: string) => (await fetch(name)).text()
    const all = Promise.race([Promise.all(['no.bin', 'one.bin', 'two.bin'].map(text)), new Promise((r) => setTimeout(() => r('stuck'), 2000))])
    await new Promise((r) => setTimeout(r, 60))
    assert.deepEqual(asked, ['no.bin'], `gently ${gently}: a file of no pack is on its way before the packs are here`)
    send()
    assert.deepEqual(await all, ['net', 'one.', 'two.'], `gently ${gently}`)
    assert.deepEqual(asked, ['no.bin', 'packs/second.bin'])
    care.end()
  }
  page.fetch = was
})
