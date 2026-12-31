import type { CityData, DebugApi, GameEvent, PeopleData, Quality, SensorMode, TimeOfDay, VehiclesData } from './contracts.ts'
import { Sound } from './audio/sound.ts'
import { Frames } from './game/frame.ts'
import { Game } from './game/game.ts'
import { Hands } from './game/hands.ts'
import { RAD } from './sim/math.ts'
import { STEP, Town } from './sim/simulation.ts'
import { sizes } from './sim/sizes.ts'
import { Hud } from './ui/hud.ts'
import { createView } from './view/index.ts'

const canvas = document.querySelector<HTMLCanvasElement>('#picture')!, base = import.meta.env.BASE_URL
const phone = matchMedia('(pointer: coarse)').matches, query = new URLSearchParams(location.search)

const view = createView(), sound = new Sound()
let game: Game | null = null, hands: Hands | null = null
let button: -1 | 0 | 1 = 0

const hud = new Hud(document.querySelector<HTMLElement>('#hud')!, {
  start: (mission) => { sound.unlock(); game?.start(mission) },
  resume: () => { sound.unlock(); game?.resume(); hands?.capture(); awake() },
  restart: () => game?.restart(),
  menu: () => { hands?.free(); game?.menu() },
  quality: (q) => choose(q),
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

function choose(q: Quality | 'auto'): void { view.setQuality(q === 'auto' ? (phone ? 'medium' : 'high') : q) }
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

async function load(): Promise<void> {
  hud.loading(0, 'The map')
  const [map, ground, people, vehicles] = await Promise.all([
    file('world/city.json', (p) => hud.loading(p * 0.1, 'The map')), file('world/ground.bin'), json<PeopleData>('people/people.json'), json<VehiclesData>('vehicles/vehicles.json'),
  ])
  const city = JSON.parse(new TextDecoder().decode(map)) as CityData
  hud.city(city)
  choose(hud.settings.quality)
  await view.init(canvas, city, (p) => hud.loading(0.1 + p * 0.85, 'The city'))
  hud.loading(0.96, 'The people')
  // one breath, so that the bar is seen before the work goes on
  await new Promise((done) => setTimeout(done))
  game = new Game(new Town(city, ground), sizes(people, vehicles))
  hands = new Hands(game, canvas, hud.settings)
  fit()
  addEventListener('resize', fit)
  requestAnimationFrame(tick)
}

// ------------------------------------------------------------------------------------------ the loop

const frames = new Frames(), silent: GameEvent[] = []
let last = 0, rest = 0, frozen = false, rate = 0

/** Pictures a second: even and cool on a phone, calm behind the menu. */
const pace = (): number => (game!.hud.phase === 'menu' ? 20 : phone ? hud.settings.fps : 60)

function tick(now: number): void {
  requestAnimationFrame(tick)
  if (document.hidden || !game) return
  const dt = last ? (now - last) / 1000 : 1 / 60
  // the screen has its own rhythm: every second or third time is enough
  if (last && dt < 1 / pace() - 0.003) return
  last = now
  rate += (1 / Math.max(dt, 0.001) - rate) * 0.05
  if (!frozen) advance(Math.min(dt, 0.25))
  picture(dt)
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
  console.error(why)
  hud.loading(0, document.createElement('canvas').getContext('webgl2') ? 'Something is missing. Please load the page again.' : 'This browser cannot show the city: it needs WebGL 2.')
}
