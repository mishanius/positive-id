import { el } from './dom.ts'
import { lessons } from './glyphs.ts'
import type { HudActions } from './hud.ts'
import { parse, pieces } from './markdown.ts'
import type { Store } from './store.ts'

// the credits file is written by hand at the top of the project; the page also works while it is not there yet
const FILES = import.meta.glob<string>('/CREDITS.md', { query: '?raw', import: 'default' })

const KEYS = [['Mouse', 'Look around'], ['Wheel', 'Zoom'], ['Click', 'Lock, and let go'], ['Space', 'Fire'], ['1 2 3', 'Day, white hot, black hot'], ['Q E', 'Fly left, fly right'], ['Shift', 'Slow and exact'], ['S', 'Sound'], ['Esc', 'Pause'], ['R', 'Start again']]
const FINGERS = [['Drag', 'Look around'], ['Pinch', 'Zoom, or use the slider at the left edge'], ['Tap', 'Lock a person or a car'], ['Tap twice', 'Come closer'], ['Let go', 'The camera is free again'], ['Fire', 'The round button'], ['Day, white hot, black hot', 'The camera: colours, warm is white, warm is black'], ['Map', 'Go to that place'], ['Fly', 'Look from the other side, when a house is in the way']]

export function manual(touch: boolean): HTMLElement {
  return el('section.page.leaf.manual', el('h2', 'How to play'), el('div.scroll',
    el('ol', ...lessons(touch).map((l) => el('li', l.picture, el('div', el('h3', l.title), el('p', l.text))))),
    el('h3', touch ? 'Fingers' : 'Keys'), el('dl', ...(touch ? FINGERS : KEYS).map(([k, what]) => el('div', el('dt', k), el('dd', what))))))
}

export function settings(store: Store, on: HudActions, touch: boolean): HTMLElement {
  const s = store.settings
  const choice = <T extends string | number | boolean>(label: string, options: [T, string][], now: T, set: (v: T) => void, note = ''): HTMLElement => {
    const name = label.replace(/\W/g, '')
    return el('fieldset', el('legend', label), el('div.choice', ...options.map(([value, text]) => {
      const i = el('input')
      i.type = 'radio'; i.name = name; i.checked = value === now
      i.addEventListener('change', () => { set(value); store.save() })
      return el('label', i, el('span', text))
    })), ...(note ? [el('p', note)] : []))
  }
  const speed = el('input')
  speed.type = 'range'; speed.min = '-1'; speed.max = '1'; speed.step = '0.1'; speed.value = String(Math.log(s.mouseSpeed) / Math.log(3))
  const shown = el('output', `${s.mouseSpeed.toFixed(1)}×`)
  speed.addEventListener('input', () => { s.mouseSpeed = 3 ** Number(speed.value); shown.textContent = `${s.mouseSpeed.toFixed(1)}×`; store.save() })
  return el('section.page.leaf.settings', el('h2', 'Settings'), el('div.scroll',
    choice('Sound', [[true, 'On'], [false, 'Off']], s.sound, (v) => { s.sound = v; on.sound(v) }),
    choice('Picture quality', [['auto', 'Auto'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low']], s.quality, (v) => { s.quality = v; on.quality(v) }),
    ...(touch
      ? [choice('Frames per second', [[30, '30'], [60, '60']], s.fps, (v) => { s.fps = v }, '30 keeps the phone cool.'),
        ...(document.fullscreenEnabled ? [choice('Full screen', [[true, 'On'], [false, 'Off']], s.fullScreen, (v) => { s.fullScreen = v; if (!v && document.fullscreenElement) void document.exitFullscreen() })] : [])]
      : [el('fieldset', el('legend', 'Mouse speed'), el('div.range', speed, shown)), choice('Zoom with the wheel', [[false, 'Up is closer'], [true, 'Down is closer']], s.invertZoom, (v) => { s.invertZoom = v })])))
}

const inline = (text: string): (Node | string)[] => pieces(text).map((p) => {
  if (!p.link) return p.bold ? el('b', p.text) : p.text
  const a = el('a', p.text)
  a.href = p.link; a.target = '_blank'; a.rel = 'noopener'
  return a
})
const markdown = (text: string): HTMLElement[] => parse(text).map((b) => (b.kind === 'title' ? el('h3', ...inline(b.text)) : b.kind === 'row'
  ? el('p.entry', ...b.cells.flatMap((c, i) => [...(i ? [el('br')] : []), ...inline(c)]))
  : el(b.kind === 'item' ? 'p.entry' : 'p', ...inline(b.text))))

export function credits(): HTMLElement {
  const body = el('div.scroll', ...markdown('Map data © OpenStreetMap contributors, [Open Database License](https://www.openstreetmap.org/copyright).\n\nTypefaces: B612 and B612 Mono by The B612 Project Authors, SIL Open Font License.'))
  void Object.values(FILES)[0]?.().then((t) => body.replaceChildren(...markdown(t)))
  return el('section.page.leaf.credits', el('h2', 'Credits'), body)
}
