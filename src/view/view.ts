/** The picture: draws the city, first from the sun, then through the drone's long lens, and hands it to one of the two cameras. */
import * as THREE from 'three'
import type { CityData, FrameState, GameEvent, Quality, TimeOfDay, View } from '../contracts.ts'
import { Effects } from './fx/effects.ts'
import { Join } from './join.ts'
import { Pace } from './pace.ts'
import { target, type Target } from './pass.ts'
import { DayCamera, ThermalCamera } from './sensors.ts'
import { ContactShade } from './shade.ts'
import { CASTS, SunShadow } from './shadow.ts'
import { Sky } from './sky.ts'
import { lean, shared } from './surface.ts'
import { WarmUp, type Chore } from './warmup.ts'
import { Warmth } from './warmth.ts'

/** Everything that stands or moves in the city. */
export interface Parts {
  objects: THREE.Object3D[]
  update(frame: FrameState, camera: THREE.PerspectiveCamera, pixelsPerMetre: (distance: number) => number): void
}
export type LoadParts = (city: CityData, onProgress: (p: number) => void, phone: boolean) => Promise<Parts>

/** `wide`: the largest picture, in dots across. `slices`: directions of the contact shade, 0 for none. A phone stays within the limits below */
const LEVELS: Record<Quality | 'safe', { shadow: number; samples: number; slices: number; steps: number; wide: number }> = {
  high: { shadow: 4096, samples: 4, slices: 3, steps: 5, wide: 2560 },
  medium: { shadow: 3072, samples: 4, slices: 2, steps: 4, wide: 1760 },
  low: { shadow: 2048, samples: 2, slices: 0, steps: 3, wide: 1366 },
  // ?quality=safe: no shadows and nothing that a weak chip could stumble over
  safe: { shadow: 0, samples: 0, slices: 0, steps: 3, wide: 844 },
}

export class GameView implements View {
  /** single pictures for tests: exposure and contrast settle at once; `without`: leave one part of the light out to see what it does */
  still = false
  without = ''
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(10, 16 / 9, 100, 5000)
  renderer!: THREE.WebGLRenderer
  private quality: Quality = 'high'
  private readonly sky = new Sky()
  private shadow!: SunShadow
  private warmth!: Warmth
  /** everything of the city; the tool that makes the maps of the warm ground needs it too */
  parts!: Parts
  private light!: Target; private joined!: Target
  private readonly join = new Join()
  readonly effects = new Effects(this.join)
  private shade: ContactShade | null = null; private day!: DayCamera; private thermal!: ThermalCamera
  private width = 1280; private height = 720
  /** the canvas on the page, and how many dots of the screen one point has */
  private page = { width: 1280, height: 720, dpr: 1 }
  private readonly pace = new Pace()
  /** 0 .. 2: what a slow machine is spared, whatever quality was chosen */
  private ease = 0
  private frame = 0
  /** what was drawn last: after a change of camera or hour the new picture settles at once */
  private last = ''
  private time = 0
  private readonly casters: THREE.Mesh[] = []
  private near = true
  /** what is still to be done while the menu stands */
  private readonly chores: Chore[] = []
  private choring = false
  /** the chip was taken away from the page: nothing can be drawn until it is back */
  private gone = false
  /** test runs tell when a phone would get too much to draw */
  private readonly strict = /[?&]debug=1\b/.test(location.search)
  private readonly spot = new THREE.Vector3()
  private readonly corner = new THREE.Vector3()
  private readonly ahead = new THREE.Vector3()
  private readonly pixelsPerMetre = (distance: number) => this.height / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * distance)

  /** held in the hand and touched: less memory, fewer triangles, and never more dots than such a screen can show */
  private readonly phone = matchMedia('(pointer: coarse)').matches

  constructor(private readonly load: LoadParts) { lean.on = this.phone }

  async init(canvas: HTMLCanvasElement, city: CityData, onProgress: (p: number) => void): Promise<void> {
    // the size of the screen from the start: nothing is made twice
    if (!this.still) this.resize(innerWidth, innerHeight, devicePixelRatio)
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: this.still })
    this.renderer.autoClear = false
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.gone = true })
    canvas.addEventListener('webglcontextrestored', () => { this.gone = false; this.sky.forget(); this.warmth.forget(); this.last = '' })
    this.renderer.info.autoReset = false
    this.camera.matrixAutoUpdate = true
    this.shadow = new SunShadow(this.level.shadow, this.phone)
    this.shadow.know(city.buildings ?? [])
    if (this.strict) this.count()
    this.warmth = new Warmth(import.meta.env.BASE_URL, (city.half ?? 600) + 60, this.phone ? 1024 : 2048)
    // files count up to six sevenths, the rest is for the shaders
    this.parts = await this.load(city, onProgress, this.phone)
    for (const o of [...this.parts.objects, this.effects.object]) this.scene.add(o)
    this.renderer.setSize(this.width, this.height, false)
    this.make()
    await this.prepare((p) => onProgress((6 + p * 0.95) / 7))
    onProgress(1)
  }

  /** every shader is built before it is needed: on a phone first only those of the menu, the others one by one while the menu stands */
  private async prepare(onProgress: (p: number) => void): Promise<void> {
    const r = this.renderer, warm = new WarmUp(r, this.level.samples, this.phone), shade = this.shade
    const first = [...warm.passes([this.sky.pass, ...this.day.passes, ...(shade ? [shade.toZ, shade.shade, shade.blur, this.join.passes[0]!] : [])], [this.day.last]), ...warm.meshes(this.parts.objects)]
    const second = [...warm.passes(this.thermal.passes, [this.thermal.last]), ...warm.passes([this.join.passes[1]!, this.join.passes[2]!, this.effects.volumes.march]), ...warm.meshes([this.effects.object])]
    await warm.run(first, this.phone ? 2 : 12, (p) => onProgress(p * 0.9))
    if (this.phone) { this.chores.push(...second, async () => warm.dispose()); return }
    await warm.run(second, 12, () => {})
    warm.dispose()
    // one hit that nobody sees: afterwards the first real one comes without a stutter
    const none = new Float32Array(1), byte = new Uint8Array(1), events: GameEvent[] = [{ type: 'impact', x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, surface: 'ground' }], still = this.still
    const frame: FrameState = {
      time: 0, timeOfDay: 'noon', events, camera: { position: [0, 900, 1200], target: [0, 0, 0], fov: 4, mode: 'day' }, missile: { active: true, x: 0, y: 60, z: 0, vx: 0, vy: -300, vz: 0, tgo: 1 }, laser: { on: true, x: 0, y: 0, z: 0 },
      crowd: { count: 0, x: none, y: none, z: none, heading: none, clip: byte, phase: none, avatar: byte, seed: none, prop: byte, visible: byte, alive: byte },
      traffic: { count: 0, x: none, y: none, z: none, heading: none, kind: byte, colour: new Uint32Array(1), speed: none, steer: none, roll: none, heat: none, braking: byte, wrecked: byte },
    }
    this.still = true
    for (let i = 0; i < 9; i++) { frame.camera.mode = i % 3 === 2 ? 'whot' : 'day'; this.draw(frame, 0.08); events.length = 0 }
    this.still = still; this.last = ''
    this.effects.clear()
  }

  private get level(): (typeof LEVELS)[Quality] {
    const q = LEVELS[this.quality] ?? LEVELS.low, e = this.ease
    // more than this a phone cannot show, and it has no memory for it
    const l = this.phone ? { ...q, shadow: Math.min(q.shadow, 2048), slices: Math.min(q.slices, 1), wide: Math.min(q.wide, 1366) } : q
    return e === 0 || !l.shadow ? l : { ...l, shadow: Math.max(1024, l.shadow * (e === 1 ? 0.75 : 0.5)), slices: Math.min(l.slices, Math.max(1, l.slices - e)), steps: Math.max(3, l.steps - e) }
  }

  private make(): void {
    const { width: w, height: h, level } = this
    for (const t of [this.light, this.joined]) { t?.depthTexture?.dispose(); t?.dispose() }
    for (const c of [this.shade, this.day, this.thermal]) c?.dispose()
    const depth = new THREE.DepthTexture(w, h, THREE.UnsignedIntType)
    depth.minFilter = depth.magFilter = THREE.NearestFilter
    this.light = target(w, h, { samples: level.samples, depthBuffer: true, depthTexture: depth })
    this.joined = target(w, h)
    this.shade = level.slices ? new ContactShade(w, h, level.slices, level.steps, this.renderer.extensions.has('EXT_color_buffer_float')) : null
    this.day = new DayCamera(w, h, !this.phone)
    this.thermal = new ThermalCamera(w, h)
    this.effects.size(w, h)
  }

  resize(width: number, height: number, dpr: number): void {
    this.page = { width: Math.max(16, width), height: Math.max(16, height), dpr }
    this.fitPicture()
  }

  /** for test pictures: as large as a strong phone or a good screen would draw it, however slow this machine is */
  fullSize(on: boolean): void { this.full = on; this.fitPicture() }
  private full = false

  private fitPicture(): void {
    const { width, height, dpr } = this.page
    this.pace.limit(Math.min(Math.max(dpr, 1), 1.5, this.level.wide / Math.max(width, height)), this.phone ? 0.825 : 0.62)
    const k = this.still ? Math.min(dpr, 2560 / width) : this.full ? Math.min(dpr, 2) : this.pace.size, w = Math.round(width * k), h = Math.round(height * k)
    if (w === this.width && h === this.height && this.light) return
    this.width = w; this.height = h
    if (!this.renderer) return
    this.renderer.setSize(w, h, false)
    this.make()
  }

  setQuality(q: Quality): void {
    if (q === this.quality) return
    this.quality = q
    if (!this.renderer) return
    this.shadow.setSize(this.level.shadow)
    this.fitPicture()
    this.make()
  }

  collect(): THREE.Mesh[] {
    this.casters.length = 0
    this.scene.traverseVisible((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      // the shadow of a kerb is seen only from near by. Who stops throwing one leaves the layer, or it would be drawn into the map with its
      // normal shader, which reads that same map
      if (m.castShadow && m.customDepthMaterial && (this.near || (m.material as THREE.Material).name !== 'ground')) { m.layers.enable(CASTS); this.casters.push(m) } else m.layers.disable(CASTS)
    })
    return this.casters
  }

  /** the planes in front and behind lie close around what can be seen, so that depth stays exact at 2 km */
  private aim(state: FrameState): void {
    const c = this.camera, s = state.camera
    c.fov = s.fov; c.aspect = this.width / this.height
    c.position.fromArray(s.position); c.lookAt(this.spot.fromArray(s.target)); c.near = 1; c.far = 100
    c.updateProjectionMatrix(); c.updateMatrixWorld(true)
    c.getWorldDirection(this.ahead)
    let near = Infinity, far = 0
    for (let i = 0; i < 4; i++) {
      this.corner.set(i & 1 ? 1 : -1, i & 2 ? 1 : -1, 0.5).unproject(c).sub(c.position).normalize()
      const down = -this.corner.y, along = this.corner.dot(this.ahead)
      near = Math.min(near, down > 0.01 ? (Math.max(s.position[1] - this.shadow.roof, 1) / down) * along : Infinity)
      far = Math.max(far, down > 0.03 ? ((s.position[1] + 5) / down) * along : 9000)
    }
    c.near = THREE.MathUtils.clamp(near * 0.96, 2, 4000); c.far = Math.min(far * 1.04, 9500)
    c.updateProjectionMatrix()
  }

  /** in test runs: triangles of this picture for every material */
  private drawn: Map<string, number> | null = null
  private count(): void {
    const drawn = (this.drawn = new Map<string, number>()), r = this.renderer, direct = r.renderBufferDirect.bind(r), now = r.info.render
    r.renderBufferDirect = (...a) => {
      const before = now.triangles
      direct(...a); drawn.set(a[3].name, (drawn.get(a[3].name) ?? 0) + now.triangles - before)
      if (this.suspicious) this.ask(`${a[3].name}${a[4].name ? ` (${a[4].name})` : ''} into ${r.getRenderTarget()?.width ?? 'the page'}`)
    }
  }
  /** the chip has complained about the last picture: in the next one every single step is asked */
  private suspicious = false
  private readonly told = new Set<string>()
  private ask(what: string): boolean {
    const e = this.renderer.getContext().getError(), text = `the chip refuses with ${e}: ${what}`
    if (e && !this.told.has(text) && this.told.size < 12) { this.told.add(text); console.error(text) }
    return e !== 0
  }

  /** one small piece of what is left from loading, every few pictures */
  private chore(): void {
    if (this.choring || this.still || this.frame % 4 || !this.chores.length) return
    this.choring = true
    this.chores.shift()!().catch((e: unknown) => console.warn('a shader was not built', e)).finally(() => { this.choring = false })
  }

  draw(state: FrameState, dt: number): void {
    if (this.gone) return
    this.chore()
    if (!this.still && !this.full && this.pace.step()) this.fitPicture()
    if (this.pace.tired) { this.pace.tired = false; if (this.ease < 2) { this.ease++; this.shadow.setSize(this.level.shadow); this.make() } }
    const r = this.renderer, thermal = state.camera.mode !== 'day'
    this.frame++
    if (state.time < this.time - 0.5) this.effects.clear()
    this.time = state.time
    const now = `${thermal} ${state.timeOfDay}`, fresh = now !== this.last
    this.last = now
    r.info.reset(); this.drawn?.clear()
    this.sky.set(r, state.timeOfDay as TimeOfDay)
    this.aim(state)
    shared.sfClouds.value.y = -state.time * 6.5; shared.sfClouds.value.z = -state.time * 2.6
    shared.sfTime.value = state.time; shared.sfFrame.value = this.frame % 64; shared.sfMode.value = thermal ? 1 : 0
    this.warmth.show(state.timeOfDay as TimeOfDay)
    this.shadow.fit(this.camera, state.camera, this.height)
    this.effects.update(state, dt)
    this.parts.update(state, this.camera, this.pixelsPerMetre)

    if (this.without === 'shadow') for (const m of shared.sfShadowM.value) m.makeScale(0, 0, 0).setPosition(9, 9, 0)
    this.near = this.pixelsPerMetre(this.camera.position.distanceTo(this.spot)) > 10
    this.shadow.draw(r, this.scene, this.collect())

    const veil = shared.sfAirColor.value
    r.setRenderTarget(this.light)
    r.setClearColor(new THREE.Color().setRGB(thermal ? -8 : veil.x, thermal ? 0 : veil.y, thermal ? 0 : veil.z, THREE.LinearSRGBColorSpace), 1)
    r.clear()
    r.render(this.scene, this.camera)

    const distance = this.camera.position.distanceTo(this.spot), busy = this.effects.busy, j = this.join.uniforms
    let picture = this.light
    if (!thermal && this.shade) {
      j.tShade.value = this.shade.draw(r, this.light, this.camera, distance, this.pixelsPerMetre(distance), this.frame % 64)
      j.uSame.value = this.shade.same.value; j.uStrength.value = this.without === 'shade' || !this.shade.exact ? 0 : 1
    }
    if ((!thermal && this.shade) || busy) {
      if (busy) this.effects.draw(r, this.light.depthTexture!, this.camera, thermal)
      if (!this.shade) j.uStrength.value = 0
      this.join.draw(r, this.light, this.joined, this.camera, distance, !thermal, busy)
      picture = this.joined
    }
    // stronger over warm ground, and only where the lens is long
    const shimmer = Math.min(1.5, 0.62 / state.camera.fov) * (thermal ? 0.7 : 1) * (0.5 + this.sky.hour.warm * 1.4) * (Math.min(this.width, this.height) / 1080)
    // the cloud of a hit must not make the rest of the picture brighter or darker
    const hold = this.effects.since < 7, settle = fresh || (this.still && !hold)
    if (thermal) this.thermal.draw(r, picture, null, state.camera.mode === 'bhot', dt, this.frame, settle, this.effects.blind, state.time, shimmer, hold)
    else this.day.draw(r, picture, null, this.sky.white, this.sky.hour.gain, dt, state.time + this.frame * 0.013, settle, shimmer, this.sky.hour.key, hold)
    if (!this.still) this.pace.measure(r.getContext() as WebGL2RenderingContext)
    if (this.drawn) this.suspicious = this.ask('some step of a picture')
    if (this.drawn && this.phone && r.info.render.triangles > 900_000) console.warn(`a picture of ${r.info.render.triangles} triangles in ${r.info.render.calls} calls: ${[...this.drawn].sort((a, b) => b[1] - a[1]).slice(0, 7).map(([k, n]) => `${k} ${Math.round(n / 1000)}k`).join(', ')}`)
  }

  /** the numbers behind the picture, for tests */
  light0() {
    const v = (x: THREE.Vector3) => x.toArray().map((n) => +n.toFixed(4))
    return { sun: v(shared.sfSunColor.value), up: v(shared.sfSh.value[0]!.clone().add(shared.sfSh.value[1]!)), down: v(shared.sfSh.value[0]!.clone().sub(shared.sfSh.value[1]!)), veil: v(shared.sfAirColor.value), white: v(this.sky.white), stops: this.day.stops, black: +this.day.veil.toFixed(4), heat: [this.thermal.low, this.thermal.high] }
  }

  /** milliseconds of the chip for one picture */
  get cost(): number | null { return this.pace.cost }

  stats(): { drawCalls: number; triangles: number; width: number; height: number; quality: Quality } {
    const i = this.renderer.info.render
    return { drawCalls: i.calls, triangles: i.triangles, width: this.width, height: this.height, quality: this.quality }
  }
}
