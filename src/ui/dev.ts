/**
 * A bench for the interface without the game: dev.html?state=flight&still=bright&notch=1
 * Keys on the bench: N and P go through all states, B changes the picture behind. window.__show(state, still) does the same.
 */
import type { CityData, HudState } from '../contracts.ts'
import { MISSIONS } from '../game/missions.ts'
import bright from './dev/bright.jpg'
import dark from './dev/dark.jpg'
import thermal from './dev/thermal.jpg'
import { Hud } from './hud.ts'

const STILLS: Record<string, string> = { bright, dark, thermal }
const q = new URLSearchParams(location.search)
const root = document.getElementById('hud')!
if (q.has('notch')) {
  const portrait = innerHeight > innerWidth
  const inset = portrait ? [59, 0, 34, 0] : [0, 59, 21, 59]
  ;['t', 'r', 'b', 'l'].forEach((side, i) => root.style.setProperty(`--n${side}`, `${inset[i]}px`))
}
if (!q.has('keep')) localStorage.removeItem('positive-id')
if (q.has('played')) localStorage.setItem('positive-id', JSON.stringify({ steps: ['look', 'zoom', 'film', 'lock', 'fire', 'area', 'fly', 'blocked'] }))

const base = (): HudState => ({
  mission: { number: 1, name: 'First light', brief: 'Three armed men walk the streets. Find them, be sure, fire.', timeLeft: 272 },
  phase: 'playing', mode: 'day', zoom: 4.2, fov: 8.6,
  lock: { state: 'off', x: 0.5, y: 0.5, w: 0, h: 0, blockedFor: 0 },
  laser: { on: false, blocked: false },
  missiles: { left: 8, total: 8, inFlight: false, tgo: 0 },
  armed: { left: 3, total: 3 }, unarmedKilled: 0, unarmedLimit: 3,
  drone: { altitude: 1284, heading: 2.2, speed: 45 },
  sight: { azimuth: 0.72, depression: 0.78, range: 1836, lat: 31.79812, lon: 34.64021 },
  footprint: [-60, 90, 95, 60, 130, 180, -40, 215], messages: [],
  hints: [{ x: 60, z: 150, r: 90, fresh: 0 }, { x: -330, z: -260, r: 90, fresh: 0.55 }, { x: 390, z: -120, r: 130, fresh: 0 }],
})
const say = (text: string, tone: HudState['messages'][number]['tone']): HudState['messages'] => [{ text, tone, age: 0.3 }]
const person = { x: 0.502, y: 0.497, w: 0, h: 0, blockedFor: 0 }
/** the game puts a square of 2.3 m round a person, about 145 pixels on a phone when the lens is at its end */
const target = (): typeof person => { const s = innerWidth > 1000 ? 190 : 130; return { ...person, w: s / innerWidth, h: s / innerHeight } }
const near = { zoom: 72, get fov() { return innerHeight > innerWidth ? 1.1 : 0.52 }, footprint: [28, 118, 44, 114, 48, 128, 31, 132] }
/** so many metres as a share of the height of the picture */
const share = (metres: number): number => metres / (2 * base().sight.range * Math.tan((near.fov * Math.PI) / 360))
/** the ground that the blast reaches, seen at 45 degrees */
const ring = (unarmed: number): NonNullable<HudState['danger']> => { const t = target(); return { x: t.x, y: t.y + t.h * 0.3, w: t.w * 4.4, h: t.h * 3.2, unarmed } }
const flight = (tgo: number): Partial<HudState> => ({ ...near, danger: ring(0), lock: { state: 'locked', ...target() }, laser: { on: true, blocked: false }, missiles: { left: 3, total: 8, inFlight: true, tgo } })
const result = (o: Partial<NonNullable<HudState['result']>>): HudState['result'] => ({ shots: 4, hits: 3, armedKilled: 3, unarmedKilled: 0, seconds: 221, score: 2480, grade: 'A', stars: { won: true, clean: true, fast: false }, ...o })
/** the real levels, the first `won` of them won */
const levels = (won: number): HudState['levels'] => MISSIONS.map(({ name, place, light, clock, chase }, i) => ({ number: i + 1, name, place, light, clock, won: i < won, open: true, stars: i < won ? 1 + (i * 2) % 3 : 0, of: chase ? 4 : 3 }))
const level = (number: number, name: string, brief: string): HudState['mission'] => ({ number, name, brief, timeLeft: 300 })

/** so many metres as a share of the picture at the zoom of the chase */
const box = (x: number, y: number, metres: number): NonNullable<NonNullable<HudState['chase']>['mark']> => { const h = metres / 58; return { x, y, w: (h * innerHeight) / innerWidth, h } }
const chase = (o: Partial<NonNullable<HudState['chase']>>): Partial<HudState> => ({
  mission: level(3, 'Market day', ''), zoom: 26, fov: 1.8, footprint: [10, 130, 70, 110, 84, 160, 16, 178], armed: { left: 2, total: 5 }, missiles: { left: 8, total: 10, inFlight: false, tgo: 0 },
  chase: { phase: 'alert', x: 0, z: 0, left: 0, of: 0, metres: 0, follow: 0, near: false, ...o },
})

const STATES: Record<string, () => Partial<HudState>> = {
  guide: () => ({ zoom: 12, fov: 3.4, footprint: [-190, 300, -150, 285, -138, 325, -180, 342] }),
  search: () => ({}),
  /** as the first level begins: near the first man, but he is still small; `card` is the same with the card, all others stand without it */
  start: () => ({ zoom: 10, fov: 6.4 }),
  card: () => ({ zoom: 10, fov: 6.4 }),
  cardlong: () => ({ zoom: 10, fov: 6.4, mission: (({ name, brief }) => level(MISSIONS.findIndex((m) => m.name === name) + 1, name, brief))([...MISSIONS].sort((a, b) => b.name.length + b.brief.length - a.name.length - a.brief.length)[0]) }),
  sure: () => ({ ...near, confirmed: true }),
  locked: () => ({ ...near, danger: ring(0), lock: { state: 'locked', ...target() }, confirmed: true, messages: say('LOCKED', 'good') }),
  /** a house will hide him, or the car, before a missile comes down */
  hides: () => ({ ...near, danger: ring(0), lock: { state: 'locked', ...target(), h: share(2.3) }, hides: true }),
  hidescar: () => ({ ...near, danger: ring(0), lock: { state: 'locked', ...target(), h: share(4.9) }, hides: true }),
  close: () => ({ ...near, danger: ring(2), lock: { state: 'locked', ...target() }, confirmed: true }),
  /** somebody walks in during the flight; and after the laser was moved */
  steer: () => ({ ...flight(5.4), danger: ring(1), steer: true }),
  steered: () => ({ ...flight(3.8), lock: { state: 'off', x: 0.5, y: 0.5, w: 0, h: 0, blockedFor: 0 }, danger: ring(0), steered: true, messages: say('LASER MOVED. NOBODY GETS HURT.', 'good') }),
  nobody: () => ({ zoom: 26, fov: 2.2, footprint: [30, 120, 90, 110, 100, 170, 36, 182], nobody: true }),
  market: () => ({ mission: { ...level(3, 'Market day', ''), tip: 'radio' }, zoom: 24, fov: 2.4 }),
  dust: () => ({ mission: { ...level(5, 'Dust', ''), tip: 'warm' }, zoom: 10, fov: 6.4 }),
  byhand: () => ({ ...near, laser: { on: true, blocked: false }, missiles: { left: 3, total: 8, inFlight: true, tgo: 6.4 } }),
  blocked: () => ({ ...near, lock: { state: 'blocked', ...target(), blockedFor: 0.9 }, messages: say('VIEW BLOCKED', 'warn') }),
  lost: () => ({ ...near, lock: { state: 'lost', ...target() }, messages: say('LOCK LOST', 'warn') }),
  flight: () => flight(6.4),
  flightblocked: () => ({ ...flight(3.2), lock: { state: 'blocked', ...target(), blockedFor: 1.1 }, laser: { on: true, blocked: true }, messages: say('VIEW BLOCKED', 'warn') }),
  hit: () => ({ ...near, zoom: 31, fov: 1.1, missiles: { left: 3, total: 8, inFlight: false, tgo: 0 }, armed: { left: 2, total: 3 }, messages: say('TARGET HIT', 'good') }),
  killed: () => ({ zoom: 14, fov: 2.6, missiles: { left: 2, total: 8, inFlight: false, tgo: 0 }, armed: { left: 2, total: 3 }, unarmedKilled: 1, messages: say('UNARMED PERSON KILLED', 'bad') }),
  late: () => ({ mode: 'whot', mission: { ...base().mission, timeLeft: 41 }, missiles: { left: 1, total: 8, inFlight: false, tgo: 0 }, armed: { left: 1, total: 3 }, unarmedKilled: 3, messages: say('1 ARMED MAN LEFT', 'info') }),
  report: () => ({ missiles: { left: 11, total: 16, inFlight: false, tgo: 0 }, messages: say('REPORT: ARMED MAN CLOSE TO YOUR CROSS', 'info') }),
  empty: () => ({ mode: 'bhot', missiles: { left: 0, total: 8, inFlight: false, tgo: 0 }, armed: { left: 1, total: 3 }, messages: say('MISSED', 'warn') }),
  /** the chase: the door far away, in the picture, the man, his car near and not near the cross, lost, the order, the shot, the end */
  chasealert: () => chase({ phase: 'alert', x: 190, z: -140, left: 11.2, of: 15, metres: 286 }),
  chasehere: () => chase({ phase: 'alert', x: 44, z: 128, left: 4.4, of: 15, metres: 12, mark: box(0.42, 0.42, 3) }),
  chasedoor: () => chase({ phase: 'door', x: 44, z: 128, mark: box(0.56, 0.55, 2.3) }),
  chasecar: () => chase({ phase: 'car', car: 'WHITE CAR', follow: 0.4, near: true, ring: 0.08, left: 61, of: 90 }),
  chaseoff: () => chase({ phase: 'car', car: 'SILVER PICKUP', follow: 0.55, ring: 0.055, left: 7.2, of: 50 }),
  chaselost: () => chase({ phase: 'lost', x: -210, z: 260, left: 9, of: 15, metres: 310, car: 'SILVER PICKUP', report: 'GOING SOUTHWEST, TOWARDS THE BUS STATION' }),
  chasecleared: () => chase({ phase: 'approved', left: 68, of: 75, car: 'WHITE CAR', follow: 1 }),
  chaseflight: () => ({ ...chase({ phase: 'approved', left: 60, of: 75, car: 'WHITE CAR', follow: 1 }), lock: { state: 'locked', ...target() }, laser: { on: true, blocked: false }, missiles: { left: 8, total: 10, inFlight: true, tgo: 4.3 }, danger: ring(0) }),
  chaseblind: () => ({ ...STATES.chaseflight(), lock: { state: 'blocked', ...target(), blockedFor: 1.1 }, laser: { on: true, blocked: true }, messages: say('VIEW BLOCKED', 'warn') }),
  chasestopped: () => chase({ phase: 'stopped', left: 2, of: 3, car: 'WHITE CAR', follow: 1 }),
  chaseaway: () => chase({ phase: 'away', left: 2, of: 3 }),
  paused: () => ({ phase: 'paused', levels: levels(0) }),
  /** the same after eleven levels, for the list */
  far: () => ({ phase: 'paused', levels: levels(11), mission: level(12, MISSIONS[11].name, '') }),
  won: () => ({ phase: 'won', armed: { left: 0, total: 3 }, levels: levels(1), result: result({ next: { number: 2, name: MISSIONS[1].name } }) }),
  wonchase: () => ({ phase: 'won', mission: level(15, MISSIONS[14].name, ''), armed: { left: 0, total: 8 }, levels: levels(15), result: result({ stars: { won: true, clean: false, fast: true, chase: true }, next: { number: 16, name: MISSIONS[15].name } }) }),
  lostunarmed: () => ({ phase: 'lost', lostBecause: 'unarmed', unarmedKilled: 4, armed: { left: 1, total: 3 }, levels: levels(0), result: result({ armedKilled: 2, unarmedKilled: 4, stars: { won: false, clean: false, fast: false } }) }),
  lostfuel: () => ({ phase: 'lost', lostBecause: 'fuel', armed: { left: 2, total: 3 }, levels: levels(0), result: result({ armedKilled: 1, hits: 1, stars: { won: false, clean: false, fast: false } }) }),
  /** the watch without an end is over */
  over: () => ({ phase: 'lost', lostBecause: 'missiles', mission: level(MISSIONS.length, MISSIONS.at(-1)!.name, ''), levels: levels(20), result: result({ score: 14250, waves: 5, stars: { won: true, clean: true, fast: false } }) }),
}

let state = base()
const live = q.has('live')
const calls: string[] = []
const log = (name: string) => (...a: unknown[]): void => { calls.push(`${name}(${a.map((v) => (typeof v === 'number' ? +v.toFixed(3) : v)).join(', ')})`) }
const hud = new Hud(root, {
  start: (n) => { log('start')(n); show('search') }, resume: () => { log('resume')(); show('search') }, restart: () => { log('restart')(); show('search') }, next: () => { log('next')(); show('card') },
  quality: log('quality'), sound: log('sound'), lock: log('lock'), twice: log('twice'), goto: log('goto'), steer: log('steer'), fire: log('fire'), mode: (m) => { log('mode')(m); state.mode = m }, circle: log('circle'), pan: log('pan'),
  zoom: (f, x, y) => { log('zoom')(f, x, y); state.zoom *= f; state.fov /= f }, pause: () => { log('pause')(); show('paused') },
})
const image = document.getElementById('still') as HTMLImageElement
function show(name: string, still?: string): void {
  if (still) image.src = STILLS[still]
  if (name === 'loading') { hud.loading(0.42, 'Building the city'); return }
  const [first, page] = name.split('-')
  state = { ...base(), ...STATES[first]() }
  hud.update(state, 0.05)
  if (!name.startsWith('card')) hud['card']['left'] = 0
  if (page) [...root.querySelectorAll<HTMLButtonElement>('.menu button')].find((b) => b.textContent?.toLowerCase().includes(page))?.click()
}
Object.assign(window, { __hud: hud, __show: show, __calls: calls, __state: () => state, __set: (o: Partial<HudState>) => { Object.assign(state, o) } })

if (q.get('map') !== '0') void fetch('world/city.json').then((r) => (r.ok ? r.json() : null)).then((c: CityData | null) => { if (c) hud.city({ ...c, names: [['City park', 30, 140, 90], ['Bus station', 118, 62, 60], ['Lake', -78, 236, 80], ['Old market', 60, 262, 60], ['Promenade', -430, 40, 200], ['Marina', -470, 420, 150]] }) }).catch(() => { /* no city yet */ })
show(q.get('state') ?? 'card', q.get('still') ?? 'bright')

const names = Object.keys(STATES)
let at = Math.max(0, names.indexOf(q.get('state') ?? 'card')), behind = 0
addEventListener('keydown', (e) => {
  if (e.key === 'n' || e.key === 'p') { at = (at + (e.key === 'n' ? 1 : -1) + names.length) % names.length; show(names[at]) }
  if (e.key === 'b') { behind = (behind + 1) % 3; image.src = STILLS[Object.keys(STILLS)[behind]] }
})

let last = performance.now()
const frame = (now: number): void => {
  const dt = Math.min(0.1, (now - last) / 1000)
  last = now
  requestAnimationFrame(frame)
  // as in the game: nobody looks, nothing happens
  if (document.hidden) return
  if (live && state.missiles.inFlight) state.missiles.tgo = state.missiles.tgo > dt ? state.missiles.tgo - dt : 10
  if (q.get('state') !== 'loading' || state.phase !== 'playing') hud.update(state, dt)
}
requestAnimationFrame(frame)
