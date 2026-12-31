import assert from 'node:assert/strict'
import { test } from 'node:test'
import { guard, watch } from '../src/game/guard.ts'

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
