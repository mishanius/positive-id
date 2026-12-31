import type { CityData, DebugApi, GameEvent, PeopleData, Quality, SensorMode, TimeOfDay, VehiclesData } from './contracts.ts'
import { Sound } from './audio/sound.ts'
import { Frames } from './game/frame.ts'
import { Game } from './game/game.ts'
import { guard, watch } from './game/guard.ts'
import { Hands } from './game/hands.ts'
import { RAD } from './sim/math.ts'
import { STEP, Town } from './sim/simulation.ts'
import { sizes } from './sim/sizes.ts'
import { Hud } from './ui/hud.ts'
import { createView } from './view/index.ts'

const canvas = document.querySelector<HTMLCanvasElement>('#picture')!, base = import.meta.env.BASE_URL
const phone = matchMedia('(pointer: coarse)').matches, query = new URLSearchParams(location.search)
/** the name of this build is in the name of its file */
const BUILD = /-([\w-]{8})\.js/.exec(import.meta.url)?.[1] ?? 'dev'

const view = createView(), sound = new Sound()
let game: Game | null = null, hands: Hands | null = null
let button: -1 | 0 | 1 = 0

const hud = new Hud(document.querySelector<HTMLElement>('#hud')!, {
  start: (mission) => { sound.unlock(); game?.start(mission) },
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
})

// ------------------------------------------------------------------------------------------ quality and the size of the picture

/** the picture for a phone that closed the page: nothing that costs memory */
const LIGHT: Quality = 'low'
let greeted = false
function choose(q: Quality | 'auto'): void {
  const quality = query.get('quality') as Quality | null ?? (guard.safe ? LIGHT : q === 'auto' ? (phone ? 'medium' : 'high') : q)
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

async function file(name: string, onProgress?: (share: number) => void): Promise<ArrayBuffer> {
  const r = await fetch(base + name)
  if (!r.ok) throw new Error(`${name}: ${r.status}`)
  const size = Number(r.headers.get('content-length'))
  if (!r.body || !size || !onProgress) return r.arrayBuffer()
  const reader = r.body.getReader()
  const parts: Uint8Array<ArrayBuffer>[] = []
  let got = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value); got += value.length
    onProgress(Math.min(1, got / size))
  }
  return new Blob(parts).arrayBuffer()
}
const json = async <T>(name: string): Promise<T | null> => {
  try { return JSON.parse(new TextDecoder().decode(await file(name))) as T } catch { return null }
}

/** One empty frame between two parts: the phone can put away what the last one left. */
const breathe = (): Promise<void> => new Promise((done) => { requestAnimationFrame(() => setTimeout(done)) })
const text = async (name: string, onProgress?: (share: number) => void): Promise<string> => new TextDecoder().decode(await file(name, onProgress))

/** One part after the other, never two at the same time, and nothing raw is kept: each name is written into the record before it begins. */
async function load(): Promise<void> {
  hud.loading(0, 'The map')
  guard.step('map')
  const city = JSON.parse(await text('world/city.json', (p) => hud.loading(p * 0.06, 'The map'))) as CityData
  hud.city(city)
  await breathe()
  guard.step('ground')
  const town = new Town(city, await file('world/ground.bin'))
  await breathe()
  guard.step('people and cars')
  const size = sizes(await json<PeopleData>('people/people.json'), await json<VehiclesData>('vehicles/vehicles.json'))
  await breathe()
  guard.step('picture')
  choose(hud.settings.quality)
  const rest = watch()
  await view.init(canvas, city, (p) => { hud.loading(0.1 + p * 0.87, 'The city'); if (p >= 6 / 7) guard.step('shaders') })
  rest()
  await breathe()
  guard.step('streets')
  hud.loading(0.98, 'The people')
  game = new Game(town, size)
  hands = new Hands(game, canvas, hud.settings)
  fit()
  addEventListener('resize', fit)
  quiet.textContent = guard.killed ? `Light picture, because the last start stopped at: ${guard.last!.step}` : 'Light picture, because the phone closed the page before. You can change it in the settings.'
  guard.step('menu')
  requestAnimationFrame(tick)
}

// ------------------------------------------------------------------------------------------ the loop

const frames = new Frames(), silent: GameEvent[] = [], quiet = document.querySelector<HTMLElement>('#quiet')!
let last = 0, rest = 0, frozen = false, rate = 0
/** seconds since the first picture, and in the present phase; and what the record says about it */
let running = 0, since = 0, told = 0, phase = ''

/** The record is written every five seconds: so it says what was going on when the page was closed. */
function log(dt: number): void {
  const h = game!.hud, now = `${h.phase === 'menu' ? 'menu' : `mission ${h.mission.number}`} ${h.phase === 'playing' || h.phase === 'menu' ? '' : h.phase}`.trim()
  running += dt; since += dt
  if (now !== phase) { phase = now; since = told = 0; guard.step(now) } else if (since - told > 5) { told = since; guard.step(`${now} + ${Math.round(since)} s`) }
  if (running > 60 && running - dt <= 60 && !guard.safe) guard.well()
  quiet.hidden = !guard.safe || h.phase !== 'menu'
}

/** Pictures a second: even and cool on a phone, calm behind the menu. */
const pace = (): number => (game!.hud.phase === 'menu' ? 20 : phone ? hud.settings.fps : 60)

function tick(now: number): void {
  if (lost) return
  requestAnimationFrame(tick)
  if (document.hidden || !game) return
  const dt = last ? (now - last) / 1000 : 1 / 60
  // the screen has its own rhythm: every second or third time is enough
  if (last && dt < 1 / pace() - 0.003) return
  last = now
  rate += (1 / Math.max(dt, 0.001) - rate) * 0.05
  if (!frozen) advance(Math.min(dt, 0.25))
  picture(dt)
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
  const g = game!, sim = g.sim, still = frozen || g.hud.phase === 'paused'
  const state = frames.fill(sim, still ? 1 : 1 - rest / STEP > 0.999 ? 1 : rest / STEP, g.mode, light ?? g.light, dt)
  view.draw(state, still ? 0 : dt)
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
  void api.ready.then(() => Object.assign(api, { game, origin: game!.sim.town.world.city.origin }))
  void load().then(ready, failed)
} else load().catch(failed)

function failed(why: unknown): void {
  console.error(why) // goes into the record
  hud.loading(0, document.createElement('canvas').getContext('webgl2') ? 'Something is missing. Please load the page again.' : 'This browser cannot show the city: it needs WebGL 2.')
}
