import assert from 'node:assert/strict'
import { test } from 'node:test'

interface Finger { identifier: number; clientX: number; clientY: number }
const heard: Record<string, (e: unknown) => void> = {}
Object.assign(globalThis, { addEventListener: (kind: string, f: (e: unknown) => void) => { heard[kind] = f }, innerWidth: 402, innerHeight: 714 })
const { fingers } = await import('../src/ui/touch.ts')

const did = { x: 0, y: 0, zoom: 1, locks: 0 }
fingers({ contains: () => false } as unknown as HTMLElement, () => true, {
  pan: (x: number, y: number) => { did.x += x; did.y += y }, zoom: (k: number) => { did.zoom *= k }, lock: () => { did.locks++ },
} as never, () => {})

let now = 0
const at = (identifier: number, clientX: number, clientY: number): Finger => ({ identifier, clientX, clientY })
/** `all`: who is on the glass after this event, as the browser says it */
const send = (type: string, changedTouches: Finger[], all: Finger[] = changedTouches): void => heard[type]({ type, changedTouches, touches: all, timeStamp: (now += 16), cancelable: true, preventDefault() {}, target: {} })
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
