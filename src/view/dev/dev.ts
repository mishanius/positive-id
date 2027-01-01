/** The test page of the picture: index.html?real=1, or without `real` my own small town. */
import type { CityData, FrameState, PeopleData, SensorMode, TimeOfDay, Vec3 } from '../../contracts.ts'
import * as THREE from 'three'
import { early, loadParts } from '../parts.ts'
import { shared } from '../surface.ts'
import { GameView } from '../view.ts'
import { Bake } from './bake.ts'
import { bakeSky } from './bake-sky.ts'
import { crowdOf, trafficOf } from './life.ts'
import { standins } from './standins.ts'

const q = new URLSearchParams(location.search), num = (q: URLSearchParams, k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d)
/** x, y, z under the cross, field of view, look-down angle, direction to look from, distance */
const VIEWS: Record<string, [number, number, number, number, number, number, number]> = {
  district: [0, 0, 0, 30, 42, 150, 1900], block: [20, 0, 25, 6, 45, 160, 1800], corner: [4, 0, 14, 1.5, 48, 200, 1700], hit: [0, 0, 16, 2.6, 44, 205, 1700], people: [6, 0.6, 22.6, 0.6, 45, 190, 1650], roof: [42, 20, 42, 2, 50, 170, 1700],
}
/** what the chip has to keep, in megabytes, the largest first; and shapes that are broken */
function memory(view: GameView): { all: number; most: string[]; broken: string[] } {
  const sizes = new Map<string, number>(), seen = new Set<unknown>(), broken: string[] = []
  const add = (name: string, what: unknown, bytes: number) => { if (seen.has(what)) return; seen.add(what); sizes.set(name, (sizes.get(name) ?? 0) + bytes / 1048576) }
  const texel = (t: THREE.Texture) => { const n = { [THREE.RedFormat]: 1, [THREE.RGFormat]: 2 }[t.format as number] ?? 4; return t.type === THREE.HalfFloatType ? n * 2 : t.type === THREE.FloatType || t.type === THREE.UnsignedIntType ? (t.format === THREE.DepthFormat ? 4 : n * 4) : n }
  const picture = (name: string, t: THREE.Texture) => { const i = t.image as { width?: number; height?: number; depth?: number } | null; if (i?.width) add(`${name} ${i.width}x${i.height}${i.depth && i.depth > 1 ? `x${i.depth}` : ''}`, t, i.width * i.height! * (i.depth ?? 1) * texel(t) * (t.generateMipmaps ? 1.33 : 1)) }
  view.scene.traverse((o) => {
    const m = o as THREE.InstancedMesh
    if (!m.isMesh) return
    const name = [m.material].flat()[0]!.name
    for (const a of [...Object.values(m.geometry.attributes), m.geometry.index, m.instanceMatrix, m.instanceColor]) if (a) add(`shapes of ${name}`, a.array, a.array.byteLength)
    const p = m.geometry.attributes.position?.array
    if (p) for (let i = 0; i < p.length; i++) if (Number.isNaN(p[i])) { broken.push(`${name} ${i} of ${p.length}`); break }
    for (const w of [m.material, m.customDepthMaterial].flat()) for (const [k, u] of Object.entries((w as THREE.ShaderMaterial | undefined)?.uniforms ?? {})) for (const v of [u.value].flat()) if (v instanceof THREE.Texture) picture(k, v)
  })
  const list = [...sizes].sort((a, b) => b[1] - a[1])
  return { all: Math.round(list.reduce((s, [, v]) => s + v, 0)), most: list.slice(0, 26).map(([k, v]) => `${k} ${v.toFixed(1)}`), broken: [...new Set(broken)] }
}

/** loads the city once; then every picture is one call of window.shoot('view=corner&mode=whot&time=dusk') */
async function main(): Promise<void> {
  const errors: string[] = [], canvas = document.querySelector('canvas')!, real = q.has('real'), view = new GameView(real ? { early, load: loadParts } : async () => standins())
  view.still = true
  view.resize(innerWidth, innerHeight, num(q, 'dpr', devicePixelRatio))
  view.setQuality((q.get('quality') as 'high') ?? (q.has('phone') ? 'medium' : 'high'))
  // dots=2.07: the city with so many dots for a point of the page, on a screen that may have more
  if (q.has('dots')) view.fix(num(q, 'dots', 2))
  const t0 = performance.now()
  // as in the game: the shaders begin before anything has arrived
  view.begin(canvas)
  const city = real ? ((await (await fetch('world/city.json')).json()) as CityData) : null
  console.error = (...a: unknown[]) => { errors.push(a.map((x) => (x instanceof Error ? x.message : String(x))).join(' ').slice(0, 900)) }
  const bodies = real ? await fetch('people/people.json').then((r) => r.json()).then((p: PeopleData) => p.avatars.map((a) => a.armed)).catch(() => []) : []
  const steps: number[] = []
  await view.init(canvas, city ?? ({} as CityData), () => { steps.push(Math.round(performance.now() - t0)) })
  const loaded = steps, first = view.building, names = (view.renderer.info.programs ?? []).map((p) => p.name).sort().join(', ')
  await view.settled()
  const programs = view.renderer.info.programs?.length, traffic = trafficOf(city), gl = view.renderer.getContext(), px = new Uint8Array(4)
  let time = 3
  // who draws how much: triangles for each material, shadows apart
  const by = new Map<string, number>(), direct = view.renderer.renderBufferDirect.bind(view.renderer), counted = view.renderer.info.render
  view.renderer.renderBufferDirect = (...a) => { const before = counted.triangles; direct(...a); const name = a[3].name; if (counted.triangles - before > 1) by.set(name, (by.get(name) ?? 0) + counted.triangles - before) }
  const shoot = (query: string) => {
    const q = new URLSearchParams(query), [x, y, z, fov, down, from, range] = VIEWS[q.get('view') ?? 'corner']!, d = (num(q, 'down', down) * Math.PI) / 180, a = (num(q, 'from', from) * Math.PI) / 180, l = num(q, 'range', range)
    const at: Vec3 = [num(q, 'x', x), num(q, 'y', y), num(q, 'z', z)], crowd = crowdOf(city, at[0], at[2], num(q, 'people', 240), bodies)
    // person=1 looks at the first armed man, person=0, 2, 3 … at others
    if (q.has('person')) { const i = num(q, 'person', 1); at[0] = crowd.x[i]!; at[1] = 0.9; at[2] = crowd.z[i]! }
    view['day'].sharp = q.has('sharp') ? [num(q, 'fine', 0.25), num(q, 'sharp', 0.5)] : null
    view.without = q.get('without') ?? ''; shared.sfSunWide.value = num(q, 'sun', 0.006)
    // shift=7 looks past the same place seven dots to the right: laid over each other, whatever differs would flicker while the camera moves
    const lens = num(q, 'fov', fov), step1 = (num(q, 'shift', 0) * 2 * Math.tan((lens * Math.PI) / 360) * l) / view.stats().height
    at[0] -= Math.cos(a) * step1; at[2] -= Math.sin(a) * step1
    const frame: FrameState = {
      time: q.has('t') ? num(q, 't', 3) : time, timeOfDay: (q.get('time') as TimeOfDay) ?? 'noon', crowd, traffic, events: [],
      camera: { position: [at[0] + Math.sin(a) * Math.cos(d) * l, at[1] + Math.sin(d) * l, at[2] - Math.cos(a) * Math.cos(d) * l], target: at, fov: num(q, 'fov', fov), mode: (q.get('mode') as SensorMode) ?? 'day' },
      missile: { active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, tgo: 0 }, laser: { on: q.has('laser'), x: num(q, 'hx', at[0]), y: num(q, 'hy', at[1]), z: num(q, 'hz', at[2]) },
    }
    // tgo=0.1: the missile, a tenth of a second before it arrives
    if (q.has('tgo')) { const s = num(q, 'tgo', 0.1), v: Vec3 = [70, -190, -120]; Object.assign(frame.missile, { active: true, tgo: s, vx: v[0], vy: v[1], vz: v[2], x: at[0] - v[0] * s, y: at[1] - v[1] * s, z: at[2] - v[2] * s }) }
    view.draw(frame, q.has('once') ? 0.033 : 0.016)
    if (q.has('once')) return null
    // a hit: hit=2 shows the street two seconds after the missile, fire=8 a car that has burned for eight, both together both
    const after = Math.max(num(q, 'hit', -1), num(q, 'fire', -1))
    let step = 0
    if (after >= 0) {
      if (q.has('hit')) frame.events.push({ type: 'impact', x: num(q, 'hx', at[0]), y: num(q, 'hy', at[1]), z: num(q, 'hz', at[2]), nx: num(q, 'nx', 0), ny: num(q, 'ny', q.has('nx') ? 0 : 1), nz: num(q, 'nz', 0), surface: q.has('nx') ? 'building' : 'ground' })
      if (q.has('fire')) { traffic.x[0] = num(q, 'hx', at[0]); traffic.y[0] = num(q, 'hy', at[1]); traffic.z[0] = num(q, 'hz', at[2]); traffic.wrecked[0] = 1; frame.events.push({ type: 'wreck', vehicle: 0 }) }
      const t = performance.now(), steps = Math.max(1, Math.round(after * 60))
      // hits=4: three more, each eight metres and a second after the one before
      for (let i = 0; i < steps; i++) {
        view.effects.update(frame, after / steps); frame.events.length = 0
        const k = Math.floor(((i + 1) * after) / steps)
        if (k > Math.floor((i * after) / steps) && k < num(q, 'hits', 1)) frame.events.push({ type: 'impact', x: at[0] + 8 * k, y: at[1], z: at[2] - 5 * k, nx: 0, ny: 1, nz: 0, surface: 'ground' })
      }
      frame.time += after; time = frame.time; step = +((performance.now() - t) / steps).toFixed(2)
    }
    view.draw(frame, 0); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
    const t1 = performance.now(), n = num(q, 'n', 12)
    for (let i = 0; i < n; i++) { by.clear(); view.draw(frame, 0) }
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
    const { drawCalls, triangles } = view.stats(), { stops, black, heat } = view.light0()
    const most = [...by].sort((a, b) => b[1] - a[1]).slice(0, 9).map(([k, v]) => `${k} ${Math.round(v / 1000)}k`).join(', ')
    return { ...(q.has('light') ? { light: view.light0() } : {}), most, ms: Math.round((performance.now() - t1) / n), drawCalls, triangles, stops: stops && +stops.toFixed(2), black, heat: heat.map((h) => h && +h.toFixed(1)), step, gl: gl.getError(), errors: errors.splice(0) }
  }
  /**
   * A slow pan as in the game, one picture for each place: the camera moves by `step` dots of the picture from one to the next. The last `keep` pictures come back as files.
   * `shift` in `shoot` counts in dots of the picture too
   */
  const pan = (query: string, step: number, keep: number, before = 40): string[] => {
    const out: string[] = [], w = canvas.width, h = canvas.height
    const show = document.createElement('canvas'); show.width = Math.min(w, 900); show.height = Math.min(h, 1200)
    for (let i = 0; i < before + keep; i++) { shoot(`${query}&shift=${(i * step).toFixed(4)}&once=1`); if (i >= before) { show.getContext('2d')!.drawImage(canvas, (show.width - w) / 2, (show.height - h) / 2); out.push(show.toDataURL('image/png')) } }
    return out
  }
  /** the map of the warm ground for one hour, as a picture: only what never moves throws a shade on it */
  const warm = (time: TimeOfDay) => {
    const none = new Float32Array(0), byte = new Uint8Array(0), still: FrameState = {
      time: 0, timeOfDay: time, events: [], camera: { position: [0, 1500, 1500], target: [0, 0, 0], fov: 20, mode: 'day' }, missile: { active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, tgo: 0 }, laser: { on: false, x: 0, y: 0, z: 0 },
      crowd: { count: 0, x: none, y: none, z: none, heading: none, clip: byte, phase: none, avatar: byte, seed: none, prop: byte, visible: byte, alive: byte },
      traffic: { count: 0, x: none, y: none, z: none, heading: none, kind: byte, colour: new Uint32Array(0), speed: none, steer: none, roll: none, heat: none, braking: byte, wrecked: byte },
    }
    view.draw(still, 0)
    return new Bake((city?.half ?? 600) + 60, view['shadow'].roof, 2048).make(view.renderer, view.scene, time, (camera) => { view.parts.update(still, camera, () => 0.25); return [...view.collect()] })
  }
  // the city hands itself over in portions, one a picture: the first picture that counts comes after them
  for (let i = 0; i < 16; i++) shoot('view=district&n=0')
  Object.assign(window, { view, shoot, pan, warm, memory: () => memory(view), sky: (hour: TimeOfDay) => bakeSky(view.renderer, hour), result: { loaded, first, whole: Math.round(performance.now() - t0), programs, names, errors: errors.splice(0) } })
}
main().catch((e: Error) => Object.assign(window, { result: { failed: e.stack } }))
