/** Test page of ground and buildings: loads once, then `window.shot({...})` draws one finished picture for every view asked for. */
import type { CityData, CrowdState, FrameState, SensorMode, TimeOfDay, TrafficState, Vec3 } from '../../../contracts.ts'
import * as THREE from 'three'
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
    city = await City.load(data, './', { phone, ...(q.has('noblocks') ? { blocks: false } : {}) })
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

  const shot = async (s: Partial<Shot>): Promise<object> => {
    // only:12 takes all houses away but this one
    if ('only' in s) {
      type Any = { index: number; piece: number; far: { show(i: number, on: boolean): void }; dark: { show(i: number, on: boolean): void }; near: { mesh: THREE.Object3D; shadow: THREE.Object3D | null } | null; parts: ({ mesh: THREE.Object3D } | null)[] }
      const all = city as unknown as { houses: Any[]; update: typeof city.update }, before = Object.getPrototypeOf(city).update as typeof city.update
      all.update = (...a) => { before.apply(city, a); for (const h of all.houses) if (h.index !== s.only) { h.far.show(h.piece, false); h.dark.show(h.piece, false); for (const q of [h.near, ...h.parts]) if (q) q.mesh.visible = false; if (h.near?.shadow) h.near.shadow.visible = false } }
    }
    // form:0 shows every house in its far form, form:1 in the middle one, from however near
    if ('form' in s) Object.assign(city, { closest: () => ({ detailed: -1, near: s.form ? Infinity : -1, shadows: 0 }) })
    const v: Shot = { x: 0, y: 0, z: 0, fov: 6, down: 45, from: 160, range: 1700, mode: 'day', time: 'noon', repeat: 0, ...s }
    const d = (v.down * Math.PI) / 180, a = (v.from * Math.PI) / 180, l = v.range, at: Vec3 = [v.x, v.y, v.z]
    // shift:0.5 looks past the same place half a dot to the right: laid over each other, whatever differs would shimmer while the camera moves
    view.without = 'without' in s ? String(s.without) : 'shift' in s ? 'grain' : ''
    if ('shift' in s) { const step = ((s.shift as number) * 2 * Math.tan((v.fov * Math.PI) / 360) * l) / (innerHeight * devicePixelRatio); at[0] -= Math.cos(a) * step; at[2] -= Math.sin(a) * step }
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
    // while files are on their way the page has to come to its senses between two pictures
    for (let i = 0, rest = 2 + v.repeat; rest > 0 && i < 2000; i++, pictures++) { draw(); if (city.whole && city.settled) rest--; else await new Promise((next) => setTimeout(next)) }
    finish()
    return { first, ms: Math.round((performance.now() - again) / (pictures - 1)), pictures, heaviest, ...view.stats(), settled: city.settled, gl: gl.getError(), errors: errors.splice(0) }
  }
  /** what the triangles of a picture are spent on: for every material, in the picture and in the passes before it (shadow) */
  const heavy = async (s: Partial<Shot>): Promise<object> => {
    await shot(s)
    const info = view.renderer.info.render, sum: Record<string, [triangles: number, draws: number]> = {}, back: (() => void)[] = []
    view.scene.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      const before = m.onBeforeRender, after = m.onAfterRender
      let at = 0
      m.onBeforeRender = function (...a) { before.apply(this, a); at = info.triangles }
      m.onAfterRender = function (...a) { after.apply(this, a); const name = `${(m.material as THREE.Material).name || '?'}${(a[2] as THREE.PerspectiveCamera).isPerspectiveCamera ? '' : ' (flat)'}`, q = (sum[name] ??= [0, 0]); q[0] += info.triangles - at; q[1]++ }
      back.push(() => { m.onBeforeRender = before; m.onAfterRender = after })
    })
    const all = await shot(s); for (const b of back) b()
    return { all, sum: Object.fromEntries(Object.entries(sum).sort((a, b) => b[1][0] - a[1][0]).slice(0, 14)) }
  }
  /** milliseconds of a picture with and without the city, the same view again and again */
  const bench = async (s: Partial<Shot>): Promise<object> => {
    const out: Record<string, number> = {}
    await shot(s)
    for (const [name, shown] of [['all', true], ['without city', false], ['all again', true]] as const) {
      city.object.visible = shown; await shot(s)
      const t = performance.now(); await shot({ ...s, repeat: 14 }); out[name] = Math.round(((performance.now() - t) / 16) * 10) / 10
    }
    return out
  }
  /** the small picture of all the ground, for tools/city/over.py: rgba, first row in the south */
  const paint = (px: number): Uint8Array<ArrayBuffer> => {
    const bytes = new Uint8Array(px * px * 4)
    for (const step of city.painter(px)) view.renderer.readRenderTargetPixels(step(view.renderer), 0, 0, px, px, bytes)
    for (let i = 3; i < bytes.length; i += 4) bytes[i] = 255
    return bytes
  }
  /** as text, or sent somewhere as a png (first row in the north) */
  const over = (px: number): string => {
    const bytes = paint(px)
    let text = ''
    for (let i = 0; i < bytes.length; i += 24576) text += String.fromCharCode(...bytes.subarray(i, i + 24576))
    return btoa(text)
  }
  const send = (px: number, to: string): Promise<number> => post(px, paint(px), to)
  /** a square of ground from straight above */
  const plan = (x: number, z: number, half: number, px: number, to: string): Promise<number> => {
    const t = city.pages.plan(view.renderer, x, z, half, px), bytes = new Uint8Array(px * px * 4)
    view.renderer.readRenderTargetPixels(t, 0, 0, px, px, bytes); t.dispose()
    for (let i = 3; i < bytes.length; i += 4) bytes[i] = 255
    return post(px, bytes, to)
  }
  const post = async (px: number, bytes: Uint8Array<ArrayBuffer>, to: string): Promise<number> => {
    const c = Object.assign(document.createElement('canvas'), { width: px, height: px }), g = c.getContext('2d')!, d = g.createImageData(px, px), row = px * 4
    for (let y = 0; y < px; y++) d.data.set(bytes.subarray(y * row, (y + 1) * row), (px - 1 - y) * row)
    g.putImageData(d, 0, 0)
    return (await fetch(to, { method: 'POST', body: await new Promise<Blob | null>((done) => c.toBlob(done, 'image/png')) })).status
  }
  /** milliseconds to build each shader of the city as on a first visit: a number in the text that nobody has seen before keeps every cache out of it */
  const builds = async (): Promise<object> => {
    const { first, later } = City.early({ phone }), r = view.renderer, out: Record<string, string> = {}, eye = new THREE.PerspectiveCamera(), into = new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType, depthBuffer: true, samples: 2 })
    for (const mesh of [...first, ...later, city.painterMesh()]) {
      const real = (mesh.castShadow && mesh.layers.isEnabled(1) ? mesh.customDepthMaterial : mesh.material) as THREE.ShaderMaterial, twin = real.clone(), n = Math.random().toFixed(7)
      twin.uniforms = real.uniforms; twin.fragmentShader = real.fragmentShader.replace(/void main\(\) \{/, `void main() { if (gl_FragCoord.x == -${n}) discard;`)
      mesh.material = twin; mesh.layers.enable(0)
      const t = performance.now()
      r.setRenderTarget(into); r.render(new THREE.Scene().add(mesh), eye); r.readRenderTargetPixels(into, 0, 0, 1, 1, new Uint16Array(4)); r.setRenderTarget(null)
      out[`${real.name}${mesh.geometry.attributes.aFace ? ' (kerbs)' : ''}`] = `${Math.round(performance.now() - t)} ms, ${(real.fragmentShader.length / 1000).toFixed(1)} KB`
      await new Promise((next) => setTimeout(next, 30))
    }
    return out
  }
  // what tools that play the game expect of a page
  Object.assign(window, { __pid: { ready: Promise.resolve(), stats: () => view.stats(), state: () => ({ phase: 'test page' }), picture: () => Promise.resolve() } })
  Object.assign(window, { builds, shot, heavy, bench, over, send, plan, view, city, result: { marks, settled: city.settled } })
}
main().catch((e: Error) => Object.assign(window, { result: { failed: e.stack } }))
