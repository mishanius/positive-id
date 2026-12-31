import type { HudActions } from './hud.ts'

/**
 * Fingers on the picture. One drags the city like a map: the ground sticks to it. Two zoom round their middle. A short tap
 * locks what it touches. Fingers on a button are none of our business, they have their own listeners.
 */
export function fingers(own: HTMLElement, playing: () => boolean, on: HudActions, did: (what: 'look' | 'zoom' | 'tap', x: number, y: number) => void): void {
  const down = new Map<number, { x: number; y: number }>()
  let since = 0, way = 0, tap = false

  const middle = (): { x: number; y: number; far: number } => {
    const [a, b = a] = [...down.values()]
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, far: Math.hypot(a.x - b.x, a.y - b.y) }
  }

  addEventListener('touchstart', (e) => {
    if (!playing()) return
    // no mouse events, no page zoom, no selection after this
    if (e.cancelable) e.preventDefault()
    if ((e.target as Element).closest?.('button, .lens, .map') && own.contains(e.target as Node)) return
    for (const t of e.changedTouches) down.set(t.identifier, { x: t.clientX, y: t.clientY })
    tap = down.size === 1
    since = e.timeStamp; way = 0
  }, { passive: false })

  addEventListener('touchmove', (e) => {
    if (!playing()) return
    if (e.cancelable) e.preventDefault()
    if (!down.size) return
    const before = middle()
    let ours = false
    for (const t of e.changedTouches) if (down.has(t.identifier)) { down.set(t.identifier, { x: t.clientX, y: t.clientY }); ours = true }
    if (!ours) return
    const now = middle(), dx = now.x - before.x, dy = now.y - before.y
    way += Math.hypot(dx, dy)
    if (way > 9) tap = false
    if (dx || dy) { on.pan(-dx, -dy, now.x, now.y); if (!tap) did('look', now.x, now.y) }
    if (down.size > 1 && before.far > 0 && now.far > 0) {
      on.zoom(now.far / before.far, now.x / innerWidth, now.y / innerHeight)
      did('zoom', now.x, now.y)
    }
  }, { passive: false })

  const up = (e: TouchEvent): void => {
    // in full screen Chrome sends the start of a touch as "cannot be cancelled": then the click after it is stopped here
    if (playing() && e.cancelable) e.preventDefault()
    let last: { x: number; y: number } | undefined
    for (const t of e.changedTouches) if (down.has(t.identifier)) { last = { x: t.clientX, y: t.clientY }; down.delete(t.identifier) }
    if (last && !down.size && tap && e.type === 'touchend' && playing() && e.timeStamp - since < 350) {
      on.lock(last.x / innerWidth, last.y / innerHeight)
      did('tap', last.x, last.y)
    }
    if (!down.size) tap = false
  }
  addEventListener('touchend', up, { passive: false })
  addEventListener('touchcancel', up)
}
