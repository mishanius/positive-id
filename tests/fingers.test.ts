import assert from 'node:assert/strict'
import { test } from 'node:test'

interface Finger { identifier: number; clientX: number; clientY: number }
const heard: Record<string, (e: unknown) => void> = {}
Object.assign(globalThis, { addEventListener: (kind: string, f: (e: unknown) => void) => { heard[kind] = f }, innerWidth: 402, innerHeight: 714 })
const { fingers } = await import('../src/ui/touch.ts'), { press, release } = await import('../src/ui/dom.ts')

const did = { x: 0, y: 0, zoom: 1, locks: 0 }
let playing = true
const forget = fingers({ contains: () => false } as unknown as HTMLElement, () => playing, {
  pan: (x: number, y: number) => { did.x += x; did.y += y }, zoom: (k: number) => { did.zoom *= k }, lock: () => { did.locks++ },
} as never, () => {})

let now = 0
const at = (identifier: number, clientX: number, clientY: number): Finger => ({ identifier, clientX, clientY })
/** `all`: who is on the glass after this event, as the browser says it */
const send = (type: string, changedTouches: Finger[], all: Finger[] = changedTouches, target: unknown = {}): boolean => { let prevented = false; heard[type]({ type, changedTouches, touches: all, timeStamp: (now += 16), cancelable: true, preventDefault() { prevented = true }, target }); return prevented }
const fresh = (): void => { Object.assign(did, { x: 0, y: 0, zoom: 1, locks: 0 }) }

test('a finger whose end was never told is forgotten: the next one moves the camera and does not zoom', () => {
  fresh()
  send('touchstart', [at(1, 200, 300)]) // on the still picture, which disappears under it: no touchend comes
  send('touchstart', [at(2, 100, 500)])
  for (let i = 1; i <= 10; i++) send('touchmove', [at(2, 100 + i * 12, 500 - i * 6)])
  send('touchend', [at(2, 220, 440)], [])
  assert.equal(did.zoom, 1)
  assert.ok(Math.abs(did.x + 120) < 13 && Math.abs(did.y - 60) < 7, `moved ${did.x}, ${did.y}`)
  send('touchstart', [at(3, 200, 300)]); send('touchend', [at(3, 200, 300)], [])
  assert.equal(did.locks, 1, 'a short tap still locks')
})

test('two fingers zoom, and one of them that stays goes on dragging', () => {
  fresh()
  send('touchstart', [at(4, 150, 350)])
  send('touchstart', [at(5, 250, 350)], [at(4, 150, 350), at(5, 250, 350)])
  for (let i = 1; i <= 5; i++) send('touchmove', [at(4, 150 - i * 10, 350), at(5, 250 + i * 10, 350)])
  assert.ok(Math.abs(did.zoom - 2) < 1e-6, `zoomed ${did.zoom}`)
  send('touchend', [at(5, 300, 350)], [at(4, 100, 350)])
  const { x } = did, k = did.zoom
  for (let i = 1; i <= 5; i++) send('touchmove', [at(4, 100 + i * 10, 350)])
  assert.ok(did.x - x < -40 && did.zoom === k)
  send('touchend', [at(4, 150, 350)], [])
})

test('a finger that stays on the glass over the end of a level goes on in the next one, without a jump', () => {
  fresh()
  send('touchstart', [at(6, 100, 300)]); send('touchmove', [at(6, 130, 300)])
  assert.ok(did.x < -29 && did.x > -31)
  playing = false; forget() // the result card
  for (let i = 1; i <= 5; i++) send('touchmove', [at(6, 130 + i * 30, 300)])
  playing = true; forget() // the next level
  send('touchmove', [at(6, 285, 300)]); send('touchmove', [at(6, 295, 300)])
  assert.ok(did.x === -40 && did.zoom === 1, `moved ${did.x}`)
  send('touchend', [at(6, 295, 300)], [])
  assert.equal(did.locks, 0, 'and its end is no tap')
})

test('a finger that lay there before the level began takes hold as soon as it moves', () => {
  fresh(); playing = false
  send('touchstart', [at(7, 200, 600)])
  playing = true
  send('touchmove', [at(7, 200, 590)]); send('touchmove', [at(7, 200, 560)])
  assert.ok(did.y === 30 && did.zoom === 1, `moved ${did.y}`)
  send('touchend', [at(7, 200, 560)], [])
})

test('a button of the page itself keeps its click while a level runs', () => {
  const lost = { closest: () => lost }
  assert.equal(send('touchstart', [at(8, 200, 350)], undefined, lost), false)
  assert.equal(send('touchend', [at(8, 200, 350)], [], lost), false)
  assert.equal(send('touchstart', [at(9, 200, 350)]), true, 'on the picture there is none')
  send('touchend', [at(9, 200, 350)], [])
})

test('a button whose end is never told is let go, once', () => {
  const on: Record<string, (e: unknown) => void> = {}, names = new Set<string>(), did: string[] = []
  const button = { tabIndex: 0, setPointerCapture() {}, classList: { add: (n: string) => names.add(n), remove: (n: string) => names.delete(n), contains: (n: string) => names.has(n) }, addEventListener: (kind: string, f: (e: unknown) => void) => { on[kind] = f } }
  press(button as unknown as HTMLElement, () => did.push('down'), () => did.push('up'))
  on.pointerdown({ preventDefault() {}, pointerId: 1 })
  release(); release(); on.pointerup({})
  assert.deepEqual(did, ['down', 'up']); assert.equal(names.size, 0)
  on.pointerdown({ preventDefault() {}, pointerId: 2 }); on.pointerup({})
  assert.deepEqual(did, ['down', 'up', 'down', 'up'])
})
