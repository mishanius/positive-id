import type { DebugApi, GameEvent, PeopleData, Quality, SensorMode, TimeOfDay, VehiclesData } from './contracts.ts'
import { Sound } from './audio/sound.ts'
import { Diary } from './game/diary.ts'
import { Frames } from './game/frame.ts'
import { Game, nothing } from './game/game.ts'
import { breathe, calmly, guard, watch } from './game/guard.ts'
import { Hands } from './game/hands.ts'
import { Waiting } from './game/waiting.ts'
import { Ground } from './sim/ground.ts'
import { RAD } from './sim/math.ts'
import { STEP, Town } from './sim/simulation.ts'
import { sizes } from './sim/sizes.ts'
import { Pack, soon } from './load/pack.ts'
import { Hud, type HudActions } from './ui/hud.ts'
import { createView } from './view/index.ts'
import { type Centre, readCentre, readRing } from './world/read.ts'

const canvas = document.querySelector<HTMLCanvasElement>('#picture')!, base = import.meta.env.BASE_URL
const phone = matchMedia('(pointer: coarse)').matches, query = new URLSearchParams(location.search)
/** the name of this build is in the name of its file */
const BUILD = /-([\w-]{8})\.js/.exec(import.meta.url)?.[1] ?? 'dev'

const view = createView(), sound = new Sound()
let game: Game | null = null, hands: Hands | null = null
let button: -1 | 0 | 1 = 0

const page = document.querySelector<HTMLElement>('#hud')!
const actions: HudActions & { goto(x: number, z: number): void; twice(): void; steer(): void } = {
  start: (mission) => { sound.unlock(); if (game) game.start(mission); else waiting.wish = mission },
  resume: () => { sound.unlock(); game?.resume(); hands?.capture(); awake() },
  restart: () => game?.restart(),
  menu: () => { hands?.free(); game?.menu() },
  quality: (q) => {
    // the first word comes from the saved settings, every later one from the player himself: he decides also after a fall
    if (greeted) { guard.safe = false; guard.well(); choose(q) }
    greeted = true
  },
  sound: (on) => { sound.enabled = on },
  lock: (x, y) => { if (!game || game.hud.phase !== 'playing') return; if (x === undefined || y === undefined) game.control.lock = true; else hands?.tap(x, y) },
  fire: () => game?.fire(),
  mode: (m) => game?.setMode(m),
  circle: (direction) => { button = direction },
  pan: (dx: number, dy: number, x?: number, y?: number) => { if (game?.hud.phase === 'playing') hands?.drag(-dx, -dy, x, y) },
  zoom: (factor: number, x?: number, y?: number) => {
    if (game?.hud.phase !== 'playing') return
    const { control } = game
    control.pinch *= factor
    if (x !== undefined && y !== undefined) { control.pinchX = ((x - 0.5) * innerWidth) / innerHeight; control.pinchY = y - 0.5 }
  },
  pause: () => game?.pause(),
  goto: (x, z) => game?.goto(x, z),
  twice: () => game?.twice(),
  steer: () => game?.steer(),
}
// the title that stood here while the program came
page.replaceChildren()
const hud = new Hud(page, actions)

// ------------------------------------------------------------------------------------------ quality and the size of the picture

/** the picture for a phone that closed the page: no shadows, no extra passes, fewer dots. It is not in the settings, so the contract does not know it */
const LIGHT = 'safe' as Quality
let greeted = false
function choose(q: Quality | 'auto'): void {
  const quality = query.get('quality') as Quality | null ?? (guard.safe ? LIGHT : q === 'auto' ? (phone ? 'low' : 'high') : q)
  guard.about(BUILD, quality)
  view.setQuality(quality)
}
function fit(): void {
  if (!game) return
  view.resize(innerWidth, innerHeight, devicePixelRatio)
  game.screen(innerWidth, innerHeight)
}

// ------------------------------------------------------------------------------------------ the screen stays on, and nothing runs unseen

let lamp: WakeLockSentinel | null = null
function awake(): void {
  if (lamp && !lamp.released) return
  // refused on low battery or without https: then the screen goes dark as usual
  navigator.wakeLock?.request('screen').then((l) => { lamp = l }, () => {})
}
document.addEventListener('visibilitychange', () => { if (document.hidden) game?.pause(); last = 0 })

// the graphics chip can be taken away from the page, on phones above all: then only a new start helps, and the player decides when
let lost = false
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault()
  if (lost) return
  lost = true
  guard.fell(`picture lost at ${guard.run.step}`)
  const again = document.querySelector<HTMLButtonElement>('#lost')!
  again.hidden = false
  again.onclick = () => location.reload()
})

// ------------------------------------------------------------------------------------------ loading

async function file(name: string): Promise<ArrayBuffer> {
  const r = await fetch(base + name)
  if (!r.ok) throw new Error(`${name}: ${r.status}`)
  return r.arrayBuffer()
}
const read = async <T>(name: string): Promise<T> => JSON.parse(new TextDecoder().decode(await file(name))) as T
/** the sizes of the models: the game knows sensible ones itself, so a broken file must not stop it */
const maybe = <T>(name: string): Promise<T | null> => read<T>(name).catch((e) => { console.error(name, e); return null })

// the menu comes first and waits for the city: a phone never stands on an empty page
hud.update(nothing(), 0)
const waiting = new Waiting(page), quiet = document.querySelector<HTMLElement>('#quiet')!
if (guard.safe) { quiet.hidden = false; quiet.textContent = guard.killed ? `Light picture. Last stop: ${guard.last!.step}` : 'Light picture. The settings can change it.' }

/** All that a phone needs before the start, in one piece: the first script of the page has asked for it before the program itself was here. */
const { pack: request, MORE } = globalThis as { pack?: Promise<Response>; MORE?: string }, pack = request ? new Pack(soon(request)) : null
/** What it needs later comes as soon as the line is free. After a fall the city ends at the centre. */
const more = pack && MORE ? new Pack(pack.done.then(() => soon(fetch(MORE))), { names: pack.next, spare: guard.safe ? (name) => name.endsWith('/ring.bin') : undefined }) : null

/** One part after the other, and nothing raw is kept: each name is written into the record before it begins. */
async function load(): Promise<void> {
  const page = performance.now() / 1000, { net, unpack, end } = watch({ base, packs: [pack, more].filter((p) => p !== null), phone, gently: guard.safe })
  choose(hud.settings.quality)
  // the menu and the still picture are painted before the page gets busy
  await breathe()
  // the chip first of all: it works on the shaders while the files are on their way
  view.begin(canvas)
  // the net gives the first part of the bar, the work the rest
  waiting.also(() => (pack ? (pack.got / pack.all) * 0.3 : 0))
  const map = file('world/centre.bin').then((b) => calmly(readCentre(b))).then((c) => { Object.assign(c.city, { stamp: c.stamp, water: { sea: c.sea, lakes: c.lakes } }); return c })
  let shaders = 0
  const drawn = view.init(canvas, map.then((c) => c.city), (p) => { waiting.progress(0.1 + p * 0.88); if (p >= 6 / 7 && !shaders) shaders = performance.now() / 1000 })
  const centre = await map
  hud.city(centre.city)
  const town = await calmly(Town.make(centre.city, new Ground(centre.sheet)))
  const size = sizes(await maybe<PeopleData>('people/people.json'), await maybe<VehiclesData>('vehicles/vehicles.json'))
  await drawn
  if (shaders) shaders = performance.now() / 1000 - shaders
  guard.step('streets')
  game = new Game(town, size)
  hands = new Hands(game, canvas, hud.settings)
  fit()
  addEventListener('resize', fit)
  waiting.end()
  if (waiting.wish) game.start(waiting.wish)
  guard.step('menu')
  requestAnimationFrame(tick)
  const total = performance.now() / 1000, kept = !!request && !!(await request.catch(() => null))?.headers.has('x-kept')
  guard.loaded({ total, page, net: net.seconds, unpack: unpack.seconds, shaders, rest: Math.max(0, total - page - net.seconds - unpack.seconds - shaders), kept })
  if (!guard.safe) quiet.textContent = `Loaded in ${total.toFixed(1)} s${kept ? ', kept on this phone' : ''}`
  // some seconds later nobody asks for more, and what is left of the packs goes
  void later(centre).finally(() => setTimeout(end, 30000))
}

/** What the menu does not need comes while it stands: the sounds, a copy of the game for the next visit, and the city around the centre. */
async function later({ city, sheet }: Centre): Promise<void> {
  sound.load()
  if (phone && import.meta.env.PROD) setTimeout(() => void navigator.serviceWorker?.register(`${base}sw.js`).catch((e) => console.warn('not kept on this phone', e)), 1500)
  if (guard.safe) return
  try {
    const ring = await calmly(readRing(await file('world/ring.bin'), city), 6, breathe)
    view.grow(city)
    game!.grow(await calmly(Town.make(city, new Ground(sheet, ring.sheet)), 6, breathe))
  } catch (e) { console.warn('the city around the centre did not come', e) }
}

// ------------------------------------------------------------------------------------------ the loop

const frames = new Frames(), silent: GameEvent[] = []
let last = 0, rest = 0, frozen = false, rate = 0
/** seconds since the first picture, and in the present phase; and what the record says about it */
let running = 0, since = 0, told = 0, phase = ''

/** What each mission was like on this phone. */
const diary = new Diary(guard.run.played)
let played: unknown = null, second = 0
function count(dt: number): void {
  const { hud: h, sim } = game!
  if (h.phase === 'playing') {
    if (sim !== played) { played = sim; diary.begin(h.mission.number) }
    diary.picture(dt)
    if ((second += dt) < 1) return
  } else if (!played || h.phase === 'paused') return
  second = 0
  diary.note(view.stats(), view.eased)
  if (h.phase !== 'playing') { diary.end(h.phase === 'won' || h.phase === 'lost' ? h.phase : 'left'); played = null }
}

/** The record is written every five seconds: so it says what was going on when the page was closed. */
function log(dt: number): void {
  const h = game!.hud, now = `${h.phase === 'menu' ? 'menu' : `mission ${h.mission.number}`} ${h.phase === 'playing' || h.phase === 'menu' ? '' : h.phase}`.trim()
  running += dt; since += dt
  if (now !== phase) { phase = now; since = told = 0; guard.step(now) } else if (since - told > 5) { told = since; guard.step(`${now} + ${Math.round(since)} s`) }
  if (running > 60 && running - dt <= 60 && !guard.safe) guard.well()
  quiet.hidden = !quiet.textContent || h.phase !== 'menu'
}

/** The still picture of the opening view stands in front of the living one until that is as good, or a mission begins. */
let still = document.querySelector<HTMLElement>('#still')
const covered = (): boolean => !!still && game!.hud.phase === 'menu'
function uncover(): void {
  if (!still || (covered() && !view.complete)) return
  const s = still
  still = null
  s.addEventListener('transitionend', () => s.remove())
  s.classList.add('gone')
}

/** Pictures a second: even and cool on a phone, calm behind the menu. Every picture brings the city a step further, so behind the still one they are quick. */
const pace = (): number => (covered() ? 60 : game!.hud.phase === 'menu' ? 20 : phone ? hud.settings.fps : 60)

function tick(now: number): void {
  if (lost) return
  requestAnimationFrame(tick)
  if (document.hidden || !game) return
  const dt = last ? (now - last) / 1000 : 1 / 60
  // the screen has its own rhythm: every second or third time is enough
  if (last && dt < 1 / pace() - 0.003) return
  last = now
  rate += (1 / Math.max(dt, 0.001) - rate) * 0.05
  // nothing moves behind the still picture: the living one begins exactly where that ends
  if (!frozen && !covered()) advance(Math.min(dt, 0.25))
  view.rate = pace()
  picture(dt)
  uncover()
  count(Math.min(dt, 1))
  log(Math.min(dt, 1))
}

/** The simulation goes in even steps; after a hiccup it goes on slower instead of jumping. */
function advance(dt: number): void {
  const n = Math.round(dt / STEP)
  // a screen that shows every n-th refresh gives exactly n steps, without a rest that trembles
  rest += Math.abs(dt / STEP - n) < 0.2 && n > 0 ? n * STEP : dt
  let steps = 0
  while (rest >= STEP - 1e-9 && steps < 5) { step(); rest -= STEP; steps++ }
  if (steps === 5) rest = 0
  rest = Math.max(0, rest)
}

function step(): void {
  hands!.hold(button)
  frames.keep(game!.sim)
  game!.step()
}

function picture(dt: number): void {
  const g = game!, sim = g.sim, halt = frozen || g.hud.phase === 'paused'
  const state = frames.fill(sim, halt ? 1 : 1 - rest / STEP > 0.999 ? 1 : rest / STEP, g.mode, light ?? g.light, dt)
  view.draw(state, halt ? 0 : dt)
  const h = g.show()
  hud.update(h, dt)
  sound.update(h, h.phase === 'menu' ? silent : sim.events, dt)
  sim.events.length = 0
}

// ------------------------------------------------------------------------------------------ for tests

let light: TimeOfDay | null = null
if (query.has('debug')) {
  let ready = () => {}
  const api: DebugApi = {
    ready: new Promise<void>((done) => { ready = done }),
    start: (mission, seed) => { light = null; game!.start(mission, seed); game!.resume() },
    freeze: () => { frozen = true },
    step: (seconds) => { for (let i = Math.round(seconds / STEP); i > 0; i--) step() },
    look: (o) => {
      const { drone } = game!.sim, shape = Math.max(1, innerHeight / innerWidth)
      drone.pose({ x: o.x, z: o.z, azimuth: o.azimuth, down: o.depression, range: o.range, short: o.fov === undefined ? undefined : (2 * Math.atan(Math.tan((o.fov * RAD) / 2) / shape)) / RAD })
      if (o.mode) game!.setMode(o.mode as SensorMode)
      if (o.timeOfDay) light = o.timeOfDay
    },
    find: (what) => {
      const { crowd, traffic } = game!.sim
      if (what === 'armed' || what === 'unarmed') return crowd.list.filter((p) => p.alive && p.visible && p.armed === (what === 'armed')).map(({ id, x, y, z }) => ({ id, x, y, z }))
      return traffic.cars.filter((c) => (what === 'armedVehicle' ? c.armed : what === 'parked' ? c.mode === 'parked' : c.mode === 'drive')).map(({ id, x, y, z }) => ({ id, x, y, z }))
    },
    lock: () => { game!.control.lock = true },
    fire: () => game!.fire(),
    state: () => game!.show(),
    stats: () => ({ ...view.stats(), fps: rate }),
    picture: () => new Promise((done) => requestAnimationFrame(() => { picture(0); done() })),
  }
  Object.assign(window, { __pid: api })
  void api.ready.then(() => Object.assign(api, { game, view, origin: game!.sim.town.world.city.origin }))
  void load().then(ready, failed)
} else load().catch(failed)

function failed(why: unknown): void {
  console.error(why) // goes into the record
  waiting.end()
  quiet.hidden = false
  quiet.textContent = document.createElement('canvas').getContext('webgl2') ? 'Something is missing. Please load the page again.' : 'This browser cannot show the city: it needs WebGL 2.'
}
