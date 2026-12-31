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
import { Warmth } from './warmth.ts'

/** Everything that stands or moves in the city. */
export interface Parts {
  objects: THREE.Object3D[]
  update(frame: FrameState, camera: THREE.PerspectiveCamera, pixelsPerMetre: (distance: number) => number): void
}
export type LoadParts = (city: CityData, onProgress: (p: number) => void, phone: boolean) => Promise<Parts>

/** `wide`: the largest picture, in dots across. A phone gets `medium` within the limits below; `low` is for one that has little memory */
const LEVELS: Record<Quality, { shadow: number; samples: number; slices: number; steps: number; wide: number }> = {
  high: { shadow: 4096, samples: 4, slices: 3, steps: 5, wide: 2560 },
  medium: { shadow: 3072, samples: 4, slices: 2, steps: 4, wide: 1760 },
  low: { shadow: 1536, samples: 2, slices: 1, steps: 3, wide: 1040 },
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
  /** when the ground's memory was made: again with every new mission */
  private remembered = { of: '', time: 0 }
  private parts!: Parts
  private light!: Target; private joined!: Target
  private readonly join = new Join()
  readonly effects = new Effects(this.join)
  private shade!: ContactShade; private day!: DayCamera; private thermal!: ThermalCamera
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
  private readonly spot = new THREE.Vector3()
  private readonly corner = new THREE.Vector3()
  private readonly ahead = new THREE.Vector3()
  private readonly pixelsPerMetre = (distance: number) => this.height / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * distance)

  /** held in the hand and touched: less memory, fewer triangles, and never more dots than such a screen can show */
  private readonly phone = matchMedia('(pointer: coarse)').matches

  constructor(private readonly load: LoadParts) { lean.on = this.phone }

  async init(canvas: HTMLCanvasElement, city: CityData, onProgress: (p: number) => void): Promise<void> {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: this.still })
    this.renderer.autoClear = false
    canvas.addEventListener('webglcontextrestored', () => { this.sky.forget(); this.remembered.of = ''; this.last = '' })
    this.renderer.info.autoReset = false
    this.camera.matrixAutoUpdate = true
    this.shadow = new SunShadow(this.level.shadow)
    this.shadow.know(city.buildings ?? [])
    this.warmth = new Warmth((city.half ?? 600) + 60, this.shadow.roof, this.phone ? 1024 : 2048)
    // files count up to six sevenths, the rest is for the shaders
    this.parts = await this.load(city, onProgress, this.phone)
    for (const o of [...this.parts.objects, this.effects.object]) this.scene.add(o)
    this.renderer.setSize(this.width, this.height, false)
    this.make()
    await this.prepare((p) => onProgress((6 + p * 0.95) / 7))
    onProgress(1)
  }

  /**
   * Every shader is built now, not in the middle of the game. The library builds another one for every kind of mesh (alone, many, many of
   * different shapes), and one is finished only when something is drawn with it: so each material gets one empty triangle of each kind.
   * A phone builds a few at a time: all at once would need more memory than it gives to a page.
   */
  private async prepare(onProgress: (p: number) => void): Promise<void> {
    const r = this.renderer, ones: THREE.Mesh[] = [], had = new Set<string>(), bare = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(9), 3))
    const dot = bare.clone().setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(9), 3)), stay = new THREE.Matrix4()
    this.scene.traverse((o) => {
      const m = o as THREE.InstancedMesh
      if (m.isMesh) for (const wear of [m.material, m.customDepthMaterial].flat()) if (wear) {
        const many = m.isInstancedMesh, shape = !(o as THREE.BatchedMesh).isBatchedMesh && !m.geometry.attributes.normal ? bare : dot, key = `${wear.uuid} ${many} ${many && !!m.instanceColor} ${shape.uuid}`
        if (had.has(key)) continue
        had.add(key)
        const one = many ? new THREE.InstancedMesh(shape, wear, 1) : new THREE.Mesh(shape, wear)
        if (one instanceof THREE.InstancedMesh) { one.setMatrixAt(0, stay); if (m.instanceColor) one.setColorAt(0, new THREE.Color()) }
        one.frustumCulled = false; ones.push(one)
      }
    })
    this.sky.set(r, 'noon')
    const few = this.phone ? 3 : ones.length
    for (let i = 0; i < ones.length; i += few) {
      const group = new THREE.Scene().add(...ones.slice(i, i + few))
      r.setRenderTarget(this.light)
      await r.compileAsync(group, this.camera)
      r.setRenderTarget(this.light); r.render(group, this.camera)
      onProgress(((i + few) / ones.length) * 0.9)
    }
    for (const o of ones) if (o instanceof THREE.InstancedMesh) o.dispose()
    dot.dispose(); bare.dispose()
    r.setRenderTarget(null)
    // one hit that nobody sees: afterwards the first real one comes without a stutter
    const none = new Float32Array(1), byte = new Uint8Array(1), events: GameEvent[] = [{ type: 'impact', x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, surface: 'ground' }], still = this.still
    const frame: FrameState = {
      time: 0, timeOfDay: 'noon', events, camera: { position: [0, 900, 1200], target: [0, 0, 0], fov: 4, mode: 'day' }, missile: { active: true, x: 0, y: 60, z: 0, vx: 0, vy: -300, vz: 0, tgo: 1 }, laser: { on: true, x: 0, y: 0, z: 0 },
      crowd: { count: 0, x: none, y: none, z: none, heading: none, clip: byte, phase: none, avatar: byte, seed: none, prop: byte, visible: byte, alive: byte },
      traffic: { count: 0, x: none, y: none, z: none, heading: none, kind: byte, colour: new Uint32Array(1), speed: none, steer: none, roll: none, heat: none, braking: byte, wrecked: byte },
    }
    this.still = true
    for (let i = 0; i < 9; i++) { frame.camera.mode = i % 3 === 2 ? 'whot' : 'day'; this.draw(frame, 0.08); events.length = 0 }
    this.still = still; this.last = ''; this.remembered.of = ''
    this.effects.clear()
  }

  private get level(): (typeof LEVELS)[Quality] {
    const q = LEVELS[this.quality], e = this.ease
    // more than this a phone cannot show, and it has no memory for it
    const l = this.phone ? { ...q, shadow: Math.min(q.shadow, 2048), slices: 1, wide: Math.min(q.wide, 1366) } : q
    return e === 0 ? l : { ...l, shadow: Math.max(1024, l.shadow * (e === 1 ? 0.75 : 0.5)), slices: Math.max(1, l.slices - e), steps: Math.max(3, l.steps - e) }
  }

  private make(): void {
    const { width: w, height: h, level } = this
    for (const t of [this.light, this.joined]) { t?.depthTexture?.dispose(); t?.dispose() }
    for (const c of [this.shade, this.day, this.thermal]) c?.dispose()
    const depth = new THREE.DepthTexture(w, h, THREE.UnsignedIntType)
    depth.minFilter = depth.magFilter = THREE.NearestFilter
    this.light = target(w, h, { samples: level.samples, depthBuffer: true, depthTexture: depth })
    this.joined = target(w, h)
    this.shade = new ContactShade(w, h, level.slices, level.steps, this.renderer.extensions.has('EXT_color_buffer_float'))
    this.day = new DayCamera(w, h)
    this.thermal = new ThermalCamera(w, h)
    this.effects.size(w, h)
  }

  resize(width: number, height: number, dpr: number): void {
    this.page = { width: Math.max(16, width), height: Math.max(16, height), dpr }
    this.fitPicture()
  }

  private fitPicture(): void {
    const { width, height, dpr } = this.page
    this.pace.limit(Math.min(Math.max(dpr, 1), 1.5, this.level.wide / Math.max(width, height)), this.phone ? 0.825 : 0.62)
    const k = this.still ? Math.min(dpr, 2560 / width) : this.pace.size, w = Math.round(width * k), h = Math.round(height * k)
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

  private collect(): THREE.Mesh[] {
    this.casters.length = 0
    this.scene.traverseVisible((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh && m.castShadow && m.customDepthMaterial) { m.layers.enable(CASTS); this.casters.push(m) }
    })
    return this.casters
  }

  /** the sun of the last hour, over everything that stands still: no people, no cars on the road */
  private remember(state: FrameState): void {
    this.remembered = { of: state.timeOfDay, time: state.time }
    const t = state.traffic, y = Float32Array.from(t.y, (v, i) => (t.speed[i]! > 0.2 ? -60 : v)), still: FrameState = { ...state, events: [], traffic: { ...t, y }, crowd: { ...state.crowd, count: 0 } }
    this.warmth.bake(this.renderer, this.scene, state.timeOfDay, (camera) => { this.parts.update(still, camera, () => 0.25); return [...this.collect()] })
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

  draw(state: FrameState, dt: number): void {
    if (!this.still && this.pace.step()) this.fitPicture()
    if (this.pace.tired) { this.pace.tired = false; if (this.ease < 2) { this.ease++; this.shadow.setSize(this.level.shadow); this.make() } }
    const r = this.renderer, thermal = state.camera.mode !== 'day'
    this.frame++
    if (state.time < this.time - 0.5) this.effects.clear()
    this.time = state.time
    const now = `${thermal} ${state.timeOfDay}`, fresh = now !== this.last
    this.last = now
    r.info.reset()
    this.sky.set(r, state.timeOfDay as TimeOfDay)
    this.aim(state)
    shared.sfClouds.value.y = -state.time * 6.5; shared.sfClouds.value.z = -state.time * 2.6
    shared.sfTime.value = state.time; shared.sfFrame.value = this.frame % 64; shared.sfMode.value = thermal ? 1 : 0
    // done with the first picture of a mission, so that the change to thermal later is instant
    if (this.remembered.of !== state.timeOfDay || state.time < this.remembered.time - 1) this.remember(state)
    this.shadow.fit(this.camera, state.camera, this.height)
    this.effects.update(state, dt)
    this.parts.update(state, this.camera, this.pixelsPerMetre)

    if (this.without === 'shadow') for (const m of shared.sfShadowM.value) m.makeScale(0, 0, 0).setPosition(9, 9, 0)
    this.shadow.draw(r, this.scene, this.collect())

    const veil = shared.sfAirColor.value
    r.setRenderTarget(this.light)
    r.setClearColor(new THREE.Color().setRGB(thermal ? -8 : veil.x, thermal ? 0 : veil.y, thermal ? 0 : veil.z, THREE.LinearSRGBColorSpace), 1)
    r.clear()
    r.render(this.scene, this.camera)

    const distance = this.camera.position.distanceTo(this.spot), busy = this.effects.busy, j = this.join.uniforms
    let picture = this.light
    if (!thermal) {
      j.tShade.value = this.shade.draw(r, this.light, this.camera, distance, this.pixelsPerMetre(distance), this.frame % 64)
      j.uSame.value = this.shade.same.value; j.uStrength.value = this.without === 'shade' || !this.shade.exact ? 0 : 1
    }
    if (!thermal || busy) {
      if (busy) this.effects.draw(r, this.light.depthTexture!, this.camera, thermal)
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
