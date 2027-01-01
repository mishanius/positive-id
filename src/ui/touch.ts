import type { HudActions } from './hud.ts'

/**
 * Fingers on the picture. One drags the city like a map: the ground sticks to it. Two zoom round their middle. A short tap
 * locks what it touches, at once; a second one right after it comes closer. Fingers on a button are none of our business, they have their own listeners.
 * What comes back forgets all fingers: who still has one on the glass goes on with its next movement, from where it is then.
 */
export function fingers(own: HTMLElement, playing: () => boolean, on: HudActions, did: (what: 'look' | 'zoom' | 'tap', x: number, y: number) => void): () => void {
  const down = new Map<number, { x: number; y: number }>()
  let since = 0, way = 0, tap = false
  /** the last short tap: a second one near it and soon after it belongs to it */
  let first: { x: number; y: number; at: number } | null = null

  const middle = (): { x: number; y: number; far: number } => {
    const [a, b = a] = [...down.values()]
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, far: Math.hypot(a.x - b.x, a.y - b.y) }
  }

  /** An element that disappears under a finger (the still picture, a sign that fades) takes the end of that touch with it. Such a finger would stay for ever, and every next one would be the second of a pinch: only who is really on the glass counts. */
  const gone = (e: TouchEvent): void => { const there = new Set(Array.from(e.touches, (t) => t.identifier)); for (const id of down.keys()) if (!there.has(id)) down.delete(id) }

  const take = (t: Touch): void => { down.set(t.identifier, { x: t.clientX, y: t.clientY }) }
  /** something with its own listeners lies under the finger */
  const button = (on: EventTarget | null): Element | null => (on as Element | null)?.closest?.('button, .lens, .map') ?? null
  /** a button of the page itself, over the game (the picture was lost): it needs its click */
  const foreign = (on: EventTarget | null): boolean => { const b = button(on); return !!b && !own.contains(b) }

  addEventListener('touchstart', (e) => {
    gone(e)
    if (!playing() || foreign(e.target)) return
    // no mouse events, no page zoom, no selection after this
    if (e.cancelable) e.preventDefault()
    if (button(e.target)) return
    for (const t of e.changedTouches) take(t)
    tap = down.size === 1
    since = e.timeStamp; way = 0
  }, { passive: false })

  addEventListener('touchmove', (e) => {
    gone(e)
    if (!playing()) return
    if (e.cancelable) e.preventDefault()
    // a finger that lay there already (the level has just begun, the phone was turned) takes hold where it is now
    for (const t of e.changedTouches) if (!down.has(t.identifier) && !button(t.target)) { take(t); tap = false }
    if (!down.size) return
    const before = middle()
    let moved = false
    for (const t of e.changedTouches) if (down.has(t.identifier)) { take(t); moved = true }
    if (!moved) return
    const now = middle(), dx = now.x - before.x, dy = now.y - before.y
    way += Math.hypot(dx, dy)
    // a finger trembles while it taps, and a drag lets go of a locked man: so it is only a drag when it has really moved
    if (way > 9) tap = false
    if (!tap && (dx || dy)) { on.pan(-dx, -dy, now.x, now.y); did('look', now.x, now.y) }
    if (down.size > 1 && before.far > 0 && now.far > 0) {
      on.zoom(now.far / before.far, now.x / innerWidth, now.y / innerHeight)
      did('zoom', now.x, now.y)
    }
  }, { passive: false })

  const up = (e: TouchEvent): void => {
    if (foreign(e.target)) return
    // in full screen Chrome sends the start of a touch as "cannot be cancelled": then the click after it is stopped here
    if ((playing() || Array.from(e.changedTouches).some((t) => down.has(t.identifier))) && e.cancelable) e.preventDefault()
    let last: { x: number; y: number } | undefined
    for (const t of e.changedTouches) if (down.has(t.identifier)) { last = { x: t.clientX, y: t.clientY }; down.delete(t.identifier) }
    if (last && !down.size && tap && e.type === 'touchend' && playing() && e.timeStamp - since < 350) {
      const twice = on.twice && first && since - first.at < 300 && Math.hypot(last.x - first.x, last.y - first.y) < 40
      if (twice) on.twice!()
      else on.lock(last.x / innerWidth, last.y / innerHeight)
      // a third tap starts anew
      first = twice ? null : { ...last, at: e.timeStamp }
      did('tap', last.x, last.y)
    }
    if (!down.size) tap = false
  }
  addEventListener('touchend', up, { passive: false })
  addEventListener('touchcancel', up)
  return () => { down.clear(); tap = false }
}
