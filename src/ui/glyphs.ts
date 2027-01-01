import type { TimeOfDay } from '../contracts.ts'
import { draw } from './dom.ts'

/** The way of the sun over the horizon, and where it stands when the level begins (`clock`: minutes of the day): left is morning, right is evening. */
export function sky(light: TimeOfDay, clock: number): SVGSVGElement {
  const a = ((clock / 60 - 6) / 12) * Math.PI
  const at = (angle: number): [string, string] => [(22 - 17 * Math.cos(angle)).toFixed(1), (22 - 17 * Math.sin(angle)).toFixed(1)]
  const night = light === 'night', [x, y] = at(night ? 2.1 : a)
  const body = night
    ? `<path d="M${x} ${y}m-1.2 -4.6a4.7 4.7 0 1 0 5.4 6.6a4.4 4.4 0 0 1 -5.4 -6.6z" fill="currentColor"/>`
    : `<g clip-path="inset(-30px -30px 0 -30px)"><path d="M0 -8H44V22H0z" fill="none"/><circle cx="${x}" cy="${y}" r="4.2" fill="currentColor"/></g>`
  const haze = light === 'dust' ? '<path d="M5 9.5H31M9 13.5H39M3 17.5H27" stroke="currentColor" stroke-width="1.2"/>' : ''
  return draw('0 0 44 26', `<path d="M5 22A17 17 0 0 1 39 22" fill="none" stroke="currentColor" stroke-width="1" opacity=".38"${night ? ' stroke-dasharray="1.6 3"' : ''}/>${body}${haze}<path d="M1 22.7H43" stroke="currentColor" stroke-width="1.4"/>`, 'sky')
}

/** An arrow to the left or to the right. */
export const arrow = (way: -1 | 1): SVGSVGElement => {
  const d = way < 0 ? 'M9 3L3 10L9 17' : 'M3 3L9 10L3 17'
  return draw('0 0 12 20', `<path d="${d}" fill="none" stroke="#000" stroke-opacity=".7" stroke-width="5"/><path d="${d}" fill="none" stroke="currentColor" stroke-width="2.2"/>`)
}

/** A star that is won or not: its class decides. */
export const star = (): SVGSVGElement => draw('0 0 24 24', '<path d="M12 2.2l2.9 6.5 7.1.7-5.3 4.8 1.5 7L12 17.6 5.8 21.2l1.5-7L2 9.4l7.1-.7z"/>', 'one')

/** The four corners of the lock, as the frame of something chosen. */
export const marks = (): SVGSVGElement[] => [0, 1, 2, 3].map((i) => draw('0 0 14 14', '<path d="M1 13V1H13"/>', `mark m${i}`))

export const bars = (): SVGSVGElement => draw('0 0 24 24', '<path d="M8.5 4v16M15.5 4v16" stroke="#000" stroke-opacity=".75" stroke-width="5"/><path d="M8.5 5v14M15.5 5v14" stroke="currentColor" stroke-width="2.4"/>')
export const tick = (): SVGSVGElement => draw('0 0 16 16', '<path d="M2.5 8.5l3.6 3.7L13.5 4" fill="none" stroke="#000" stroke-opacity=".75" stroke-width="4.4" stroke-linecap="square"/><path d="M2.5 8.5l3.6 3.7L13.5 4" fill="none" stroke="currentColor" stroke-width="2.2"/>', 'tick')

// ---------------------------------------------------------------------------------------------- how to play

/** A person as the drone sees him: from in front and well above. */
const person = (x: number, y: number, size: number, more = ''): string =>
  `<g transform="translate(${x} ${y}) scale(${size})"><path d="M-2.6 5L-4 17M2.8 5L4.8 16" stroke="#fff" stroke-width="4.2" stroke-linecap="round"/><path d="M-6.4-9Q0-12.4 6.4-9L5.2 7H-5.2z" fill="#fff"/><circle cy="-15.4" r="4.3" fill="#fff"/>${more}</g>`
const RIFLE = '<path d="M-14 3.4L13.4-5.4M-3-.2l1.8 6.2" stroke="#07110f" stroke-width="6" stroke-linecap="square"/><path d="M-14 3.4L13.4-5.4M-3-.2l1.8 6.2" stroke="var(--own)" stroke-width="2.7"/>'
const UMBRELLA = '<path d="M0-29L11-24.5L15-13.5L11-3L0 1.5L-11-3L-15-13.5L-11-24.5z" fill="#8b9a97"/><path d="M0-29V1.5M-15-13.5H15M-11-24.5L11-3M11-24.5L-11-3" stroke="#07110f" stroke-width="1.1"/>'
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
    text: touch ? 'Tap a person or a car, and the camera holds on to it. Tap twice to come closer. A building in the way breaks the lock.' : 'Click near a person or a car, and the camera holds on to it. A building in the way breaks the lock.',
  },
  {
    picture: draw('0 0 160 100', `${person(80, 54, .92, RIFLE)}<circle cx="80" cy="50" r="38" fill="none" stroke="#fff" stroke-width="1.2" opacity=".4"/><path d="M80 12A38 38 0 1 1 43.9 38.3" fill="none" stroke="var(--own)" stroke-width="3.4"/><path d="M8 5L31 20" stroke="#fff" stroke-width="1.4" stroke-dasharray="3 4"/><path d="M29 14.500L41 26.500L25.5 21z" fill="#fff"/><text x="132" y="60" fill="#fff" font-size="27" text-anchor="middle">3</text>`),
    title: 'Fire, then wait ten seconds',
    text: 'The missile flies to your laser. When he is locked, the laser follows him by itself. Without a lock, keep the cross on him until the ring closes.',
  },
  {
    picture: draw('0 0 160 100', `${person(44, 60, 1.35, UMBRELLA)}<path d="M88 24h22v22H88zM118 24h22v22h-22zM88 54h22v22H88z" fill="var(--red)"/><path d="M119 55h20v20h-20z" fill="none" stroke="#fff" stroke-width="2"/><path d="M112 82L146 48" stroke="#fff" stroke-width="2.6"/>`),
    title: 'Spare everybody else',
    text: `The ring on the ground shows how far the blast reaches. Three unarmed people killed is the limit, the fourth ends the level. If somebody walks in, ${touch ? 'tap STEER AWAY' : 'fire again: the laser steers away'}.`,
  },
]
