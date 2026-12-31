import { draw } from './dom.ts'
import type { MissionText } from './missions.ts'

/** The way of the sun over the horizon, and where it stands when the mission begins: left is morning, right is evening. */
export function sky(m: MissionText): SVGSVGElement {
  const a = ((m.clock / 60 - 6) / 12) * Math.PI
  const at = (angle: number): [string, string] => [(22 - 17 * Math.cos(angle)).toFixed(1), (22 - 17 * Math.sin(angle)).toFixed(1)]
  const night = m.light === 'night', [x, y] = at(night ? 2.1 : a)
  const body = night
    ? `<path d="M${x} ${y}m-1.2 -4.6a4.7 4.7 0 1 0 5.4 6.6a4.4 4.4 0 0 1 -5.4 -6.6z" fill="currentColor"/>`
    : `<g clip-path="inset(-30px -30px 0 -30px)"><path d="M0 -8H44V22H0z" fill="none"/><circle cx="${x}" cy="${y}" r="4.2" fill="currentColor"/></g>`
  const haze = m.light === 'dust' ? '<path d="M5 9.5H31M9 13.5H39M3 17.5H27" stroke="currentColor" stroke-width="1.2"/>' : ''
  return draw('0 0 44 26', `<path d="M5 22A17 17 0 0 1 39 22" fill="none" stroke="currentColor" stroke-width="1" opacity=".38"${night ? ' stroke-dasharray="1.6 3"' : ''}/>${body}${haze}<path d="M1 22.7H43" stroke="currentColor" stroke-width="1.4"/>`, 'sky')
}

const PLANE = '<path d="M12 2.6l1.1 3.6v4.2l9.4 1v1.5l-9.4 1.1v4.2l3.1.9v1.3H7.8v-1.3l3.1-.9V14l-9.4-1.1v-1.5l9.4-1V6.2z" fill="currentColor"/>'

/** The drone from above with an arrow: it flies to the left or to the right. */
export const plane = (way: -1 | 1): SVGSVGElement => draw('0 0 44 24', way < 0
  ? `<path d="M9 6.5L3.5 12L9 17.5" fill="none" stroke="currentColor" stroke-width="2"/><g transform="translate(16 0)">${PLANE}</g>`
  : `<path d="M35 6.5L40.5 12L35 17.5" fill="none" stroke="currentColor" stroke-width="2"/><g transform="translate(4 0)">${PLANE}</g>`)

export const bars = (): SVGSVGElement => draw('0 0 24 24', '<path d="M8.5 5v14M15.5 5v14" stroke="currentColor" stroke-width="2.4"/>')
export const tick = (): SVGSVGElement => draw('0 0 16 16', '<path d="M2.5 8.5l3.6 3.7L13.5 4" fill="none" stroke="currentColor" stroke-width="2"/>', 'tick')

// ---------------------------------------------------------------------------------------------- how to play

/** A person as the drone sees him: from in front and well above. */
const person = (x: number, y: number, size: number, more = ''): string =>
  `<g transform="translate(${x} ${y}) scale(${size})"><path d="M-2.6 5L-4 17M2.8 5L4.8 16" stroke="#fff" stroke-width="4.2" stroke-linecap="round"/><path d="M-6.4-9Q0-12.4 6.4-9L5.2 7H-5.2z" fill="#fff"/><circle cy="-15.4" r="4.3" fill="#fff"/>${more}</g>`
const RIFLE = '<path d="M-14 3.4L13.4-5.4M-3-.2l1.8 6.2" stroke="#07110f" stroke-width="6" stroke-linecap="square"/><path d="M-14 3.4L13.4-5.4M-3-.2l1.8 6.2" stroke="var(--own)" stroke-width="2.7"/>'
const UMBRELLA = '<path d="M0-29L11-24.500L15-13.500L11-3L0 1.500L-11-3L-15-13.500L-11-24.500z" fill="#8b9a97"/><path d="M0-29V1.500M-15-13.500H15M-11-24.500L11-3M11-24.500L-11-3" stroke="#07110f" stroke-width="1.1"/>'
const corners = (x: number, y: number, w: number, h: number, l = 9): string => {
  const a = x - w / 2, b = x + w / 2, c = y - h / 2, d = y + h / 2
  return `<path d="M${a} ${c + l}V${c}H${a + l}M${b - l} ${c}H${b}V${c + l}M${b} ${d - l}V${d}H${b - l}M${a + l} ${d}H${a}V${d - l}" fill="none" stroke="var(--own)" stroke-width="2.4"/>`
}

export const lessons = (touch: boolean): { picture: SVGSVGElement; title: string; text: string }[] => [
  {
    picture: draw('0 0 160 100', `${person(52, 54, 1.35, RIFLE)}${corners(52, 51, 54, 70)}<g opacity=".8">${person(116, 58, 1.35, UMBRELLA)}</g>`),
    title: 'Look for the weapon',
    text: 'Nothing marks the armed men. An umbrella, a broom or a guitar case can look like a rifle from up here. Zoom in and look at the hands.',
  },
  {
    picture: draw('0 0 160 100', `${person(80, 53, 1.35, RIFLE)}${corners(80, 50, 54, 70)}<path d="M80 2V22M80 78V98M20 50H44M116 50H140" stroke="#fff" stroke-width="1.6"/>`),
    title: 'Lock',
    text: touch ? 'Tap a person or a car, and the camera holds on to it. A building in the way breaks the lock.' : 'Click near a person or a car, and the camera holds on to it. A building in the way breaks the lock.',
  },
  {
    picture: draw('0 0 160 100', `${person(80, 54, .92, RIFLE)}<circle cx="80" cy="50" r="38" fill="none" stroke="#fff" stroke-width="1.2" opacity=".4"/><path d="M80 12A38 38 0 1 1 43.900 38.300" fill="none" stroke="var(--own)" stroke-width="3.4"/><path d="M8 5L31 20" stroke="#fff" stroke-width="1.4" stroke-dasharray="3 4"/><path d="M29 14.500L41 26.500L25.500 21z" fill="#fff"/><text x="132" y="60" fill="#fff" font-size="27" text-anchor="middle">3</text>`),
    title: 'Fire, then hold for ten seconds',
    text: 'The missile flies to your laser, and that is where your cross is. Keep it on the target until the ring closes.',
  },
  {
    picture: draw('0 0 160 100', '<path d="M22 36h22v22H22zM52 36h22v22H52zM82 36h22v22H82z" fill="var(--red)" stroke="var(--red)" stroke-width="2"/><path d="M116 36h22v22H116z" fill="none" stroke="#fff" stroke-width="2"/><path d="M110 64L144 30" stroke="#fff" stroke-width="2.6"/><text x="80" y="84" fill="#fff" font-size="13" text-anchor="middle">UNARMED KILLED 3 / 3</text>'),
    title: 'Spare everybody else',
    text: 'Three unarmed people killed is the limit. The fourth ends the mission. If somebody walks into danger, steer the laser away.',
  },
]
