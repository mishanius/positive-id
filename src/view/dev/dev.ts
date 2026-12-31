/** The test page of the picture: index.html?real=1, or without `real` my own small town. */
import type { CityData, FrameState, PeopleData, SensorMode, TimeOfDay, Vec3 } from '../../contracts.ts'
import { loadParts } from '../parts.ts'
import { GameView } from '../view.ts'
import { crowdOf, trafficOf } from './life.ts'
import { standins } from './standins.ts'

const q = new URLSearchParams(location.search), num = (q: URLSearchParams, k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d)
/** x, y, z under the cross, field of view, look-down angle, direction to look from, distance */
const VIEWS: Record<string, [number, number, number, number, number, number, number]> = {
  district: [0, 0, 0, 30, 42, 150, 1900], block: [20, 0, 25, 6, 45, 160, 1800], corner: [4, 0, 14, 1.5, 48, 200, 1700], hit: [0, 0, 16, 2.6, 44, 205, 1700], people: [6, 0.6, 22.6, 0.6, 45, 190, 1650], roof: [42, 20, 42, 2, 50, 170, 1700],
}
/** loads the city once; then every picture is one call of window.shoot('view=corner&mode=whot&time=dusk') */
async function main(): Promise<void> {
  const errors: string[] = [], canvas = document.querySelector('canvas')!, real = q.has('real'), view = new GameView(real ? loadParts : async () => standins())
  view.still = true
  view.resize(innerWidth, innerHeight, num(q, 'dpr', devicePixelRatio))
  view.setQuality((q.get('quality') as 'high') ?? (q.has('phone') ? 'low' : 'high'))
  const t0 = performance.now(), city = real ? ((await (await fetch('world/city.json')).json()) as CityData) : null
  console.error = (...a: unknown[]) => { errors.push(a.map((x) => (x instanceof Error ? x.message : String(x))).join(' ').slice(0, 900)) }
  const bodies = real ? await fetch('people/people.json').then((r) => r.json()).then((p: PeopleData) => p.avatars.map((a) => a.armed)).catch(() => []) : []
  await view.init(canvas, city ?? ({} as CityData), () => {})
  const loaded = Math.round(performance.now() - t0), traffic = trafficOf(city), gl = view.renderer.getContext(), px = new Uint8Array(4)
  let time = 3
  const shoot = (query: string) => {
    const q = new URLSearchParams(query), [x, y, z, fov, down, from, range] = VIEWS[q.get('view') ?? 'corner']!, d = (num(q, 'down', down) * Math.PI) / 180, a = (num(q, 'from', from) * Math.PI) / 180, l = num(q, 'range', range)
    const at: Vec3 = [num(q, 'x', x), num(q, 'y', y), num(q, 'z', z)], crowd = crowdOf(city, at[0], at[2], num(q, 'people', 240), bodies)
    // person=1 looks at the first armed man, person=0, 2, 3 … at others
    if (q.has('person')) { const i = num(q, 'person', 1); at[0] = crowd.x[i]!; at[1] = 0.9; at[2] = crowd.z[i]! }
    view.without = q.get('without') ?? ''
    const frame: FrameState = {
      time: q.has('t') ? num(q, 't', 3) : time, timeOfDay: (q.get('time') as TimeOfDay) ?? 'noon', crowd, traffic, events: [],
      camera: { position: [at[0] + Math.sin(a) * Math.cos(d) * l, at[1] + Math.sin(d) * l, at[2] - Math.cos(a) * Math.cos(d) * l], target: at, fov: num(q, 'fov', fov), mode: (q.get('mode') as SensorMode) ?? 'day' },
      missile: { active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, tgo: 0 }, laser: { on: q.has('laser'), x: num(q, 'hx', at[0]), y: num(q, 'hy', at[1]), z: num(q, 'hz', at[2]) },
    }
    view.draw(frame, 0.016)
    // a hit: hit=2 shows the street two seconds after the missile, fire=8 a car that has burned for eight, both together both
    const after = Math.max(num(q, 'hit', -1), num(q, 'fire', -1))
    let step = 0
    if (after >= 0) {
      if (q.has('hit')) frame.events.push({ type: 'impact', x: num(q, 'hx', at[0]), y: num(q, 'hy', at[1]), z: num(q, 'hz', at[2]), nx: num(q, 'nx', 0), ny: num(q, 'ny', 1), nz: 0, surface: 'ground' })
      if (q.has('fire')) { traffic.x[0] = num(q, 'hx', at[0]); traffic.y[0] = num(q, 'hy', at[1]); traffic.z[0] = num(q, 'hz', at[2]); traffic.wrecked[0] = 1; frame.events.push({ type: 'wreck', vehicle: 0 }) }
      const t = performance.now(), steps = Math.max(1, Math.round(after * 60))
      for (let i = 0; i < steps; i++) { view.effects.update(frame, after / steps); frame.events.length = 0 }
      frame.time += after; time = frame.time; step = +((performance.now() - t) / steps).toFixed(2)
    }
    view.draw(frame, 0); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
    const t1 = performance.now(), n = num(q, 'n', 4)
    for (let i = 0; i < n; i++) view.draw(frame, 0)
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
    const { drawCalls, triangles } = view.stats(), { stops, black, heat } = view.light0()
    return { ms: Math.round((performance.now() - t1) / n), drawCalls, triangles, stops: stops && +stops.toFixed(2), black, heat: heat.map((h) => h && +h.toFixed(1)), step, gl: gl.getError(), errors: errors.splice(0) }
  }
  Object.assign(window, { shoot, result: { loaded, errors: errors.splice(0) } })
}
main().catch((e: Error) => Object.assign(window, { result: { failed: e.stack } }))
