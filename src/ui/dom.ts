/** Makes an element: el('p.small.dim', 'text', child, …) */
export function el<K extends keyof HTMLElementTagNameMap>(spec: K | `${K}.${string}`, ...inside: (Node | string)[]): HTMLElementTagNameMap[K] {
  const [tag, ...classes] = spec.split('.')
  const e = document.createElement(tag as K)
  if (classes.length) e.className = classes.join(' ')
  e.append(...inside)
  return e
}

/** Makes a drawing from our own constant markup. */
export function draw(box: string, markup: string, classes = ''): SVGSVGElement {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  s.setAttribute('viewBox', box)
  s.setAttribute('aria-hidden', 'true')
  if (classes) s.setAttribute('class', classes)
  s.innerHTML = markup
  return s
}

/** Writes a text only when it changed: the browser then has nothing to lay out in most pictures. */
export function put(e: HTMLElement, text: string): void {
  if (e.textContent !== text) e.textContent = text
}

/** Switches a class only when it changed. */
export function flag(e: Element, name: string, on: boolean): void {
  if (e.classList.contains(name) !== on) e.classList.toggle(name, on)
}

export const clamp = (v: number, low: number, high: number): number => Math.min(high, Math.max(low, v))

export const clock = (seconds: number): string => {
  const s = Math.max(0, Math.ceil(seconds))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/** The buttons and the slider that are held down at the moment, each with how it is let go. */
const held = new Set<() => void>()
export const hold = (end: () => void): void => { held.add(end) }
/**
 * Lets go of all of them. The end of a touch is not always told: what disappears under a finger takes it along, and so do a call,
 * the notification centre and another app.
 */
export function release(): void { const all = [...held]; held.clear(); for (const end of all) end() }

/**
 * A button for playing: it acts the moment the finger touches it, shows it at once, and never takes the keyboard,
 * because Space belongs to the game. `up` is called when the finger leaves, however that happens.
 */
export function press(b: HTMLElement, down: () => void, up?: () => void): void {
  b.tabIndex = -1
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    b.setPointerCapture(e.pointerId)
    b.classList.add('down')
    hold(end)
    down()
  })
  const end = (): void => {
    if (!b.classList.contains('down')) return
    b.classList.remove('down')
    up?.()
  }
  b.addEventListener('pointerup', end)
  b.addEventListener('pointercancel', end)
  b.addEventListener('lostpointercapture', end)
}
