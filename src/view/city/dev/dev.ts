/** Test page of ground and buildings: loads once, then `window.shot({...})` draws one finished picture for every view asked for. */
import type { CityData, CrowdState, FrameState, SensorMode, TimeOfDay, TrafficState, Vec3 } from '../../../contracts.ts'
import { GameView } from '../../view.ts'
import { Water } from '../../water.ts'
import { City } from '../city.ts'
import { loadParts } from '../../parts.ts'

interface Shot { x: number; y: number; z: number; fov: number; down: number; from: number; range: number; mode: SensorMode; time: TimeOfDay; repeat: number }
const q = new URLSearchParams(location.search), errors: string[] = []
const f = () => new Float32Array(1), u = () => new Uint8Array(1)
const crowd: CrowdState = { count: 0, x: f(), y: f(), z: f(), heading: f(), clip: u(), phase: f(), avatar: u(), seed: f(), prop: u(), visible: u(), alive: u() }
const traffic: TrafficState = { count: 0, x: f(), y: f(), z: f(), heading: f(), kind: u(), colour: new Uint32Array(1), speed: f(), steer: f(), roll: f(), heat: f(), braking: u(), wrecked: u() }
const night: Record<string, number> = { night: 1, dusk: 0.45 }

async function main(): Promise<void> {
  const canvas = document.querySelector('canvas')!, phone = q.has('phone'), data: CityData = await (await fetch('world/city.json')).json()
  const marks: Record<string, number> = {}, t0 = performance.now()
  let city!: City
  // ?full: with trees, street things and roof things, as in the game
  const view = new GameView(async (map, onProgress) => {
    if (q.has('full')) {
      const load = City.load; City.load = async (d, base) => (city = await load.call(City, d, base, { phone }))
      const parts = await loadParts(map, onProgress, phone); marks.city = Math.round(performance.now() - t0)
      return parts
    }
    const water = await Water.load(data, './')
    marks.water = Math.round(performance.now() - t0)
    city = await City.load(data, './', { phone })
    marks.city = Math.round(performance.now() - t0)
    return { objects: [city.object, ...(water && !q.has('dry') ? [water.object] : [])], update: (s, camera, scale) => city.update(camera, scale, s.time, night[s.timeOfDay] ?? 0) }
  })
  view.still = true
  view.resize(innerWidth, innerHeight, devicePixelRatio)
  view.setQuality((q.get('quality') as 'high') ?? 'high')
  await view.init(canvas, data, () => {})
  view.renderer.debug.onShaderError = (gl, program, vs, fs) => { errors.push(`${gl.getProgramInfoLog(program)}\n${gl.getShaderInfoLog(vs)}\n${gl.getShaderInfoLog(fs)}`) }
  view.renderer.setSize(Math.round(innerWidth * devicePixelRatio), Math.round(innerHeight * devicePixelRatio), false)
  const gl = view.renderer.getContext(), px = new Uint8Array(4), finish = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)

  const shot = (s: Partial<Shot>): object => {
    const v: Shot = { x: 0, y: 0, z: 0, fov: 6, down: 45, from: 160, range: 1700, mode: 'day', time: 'noon', repeat: 0, ...s }
    const d = (v.down * Math.PI) / 180, a = (v.from * Math.PI) / 180, l = v.range, at: Vec3 = [v.x, v.y, v.z]
    const frame: FrameState = {
      time: 3, timeOfDay: v.time, crowd, traffic, events: [],
      camera: { position: [at[0] + Math.sin(a) * Math.cos(d) * l, at[1] + Math.sin(d) * l, at[2] - Math.cos(a) * Math.cos(d) * l], target: at, fov: v.fov, mode: v.mode },
      missile: { active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, tgo: 0 }, laser: { on: false, x: 0, y: 0, z: 0 },
    }
    const t = performance.now()
    let heaviest = 0, pictures = 1
    const draw = (): void => { view.draw(frame, 0.016); heaviest = Math.max(heaviest, view.stats().triangles) }
    draw(); finish()
    const first = Math.round(performance.now() - t), again = performance.now()
    // the first picture settles light and levels, the second is the one to look at
    // two more after everything is there, so that the numbers are those of a calm picture
    for (let i = 0, rest = 2 + v.repeat; rest > 0 && i < 90; i++, pictures++) { draw(); if (city.settled) rest-- }
    finish()
    return { first, ms: Math.round((performance.now() - again) / (pictures - 1)), pictures, heaviest, ...view.stats(), settled: city.settled, gl: gl.getError(), errors: errors.splice(0) }
  }
  /** milliseconds of a picture with and without the city, the same view again and again */
  const bench = (s: Partial<Shot>): object => {
    const out: Record<string, number> = {}
    shot(s)
    for (const [name, shown] of [['all', true], ['without city', false], ['all again', true]] as const) {
      city.object.visible = shown; shot(s)
      const t = performance.now(); shot({ ...s, repeat: 14 }); out[name] = Math.round(((performance.now() - t) / 16) * 10) / 10
    }
    return out
  }
  Object.assign(window, { shot, bench, view, city, result: { marks, settled: city.settled } })
}
main().catch((e: Error) => Object.assign(window, { result: { failed: e.stack } }))
