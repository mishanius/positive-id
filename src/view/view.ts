/** The picture: draws the city, first from the sun, then through the drone's long lens, and hands it to one of the two cameras. */
import * as THREE from 'three'
import type { CityData, FrameState, Quality, TimeOfDay, View } from '../contracts.ts'
import { guard } from '../game/guard.ts'
import { blocksWork } from '../load/blocks.ts'
import { Builder, STRICT } from './builder.ts'
import { Calm, packed } from './calm.ts'
import { Effects } from './fx/effects.ts'
import { Tracks } from './fx/tracks.ts'
import { Join } from './join.ts'
import { Lamps } from './lamps.ts'
import { Pace } from './pace.ts'
import { target, TEN, type Target } from './pass.ts'
import { DayCamera, ThermalCamera } from './sensors.ts'
import { ContactShade } from './shade.ts'
import { CASTS, SunShadow } from './shadow.ts'
import { Sky } from './sky.ts'
import { lean, shared } from './surface.ts'
import { Warmth } from './warmth.ts'

/** Everything that stands or moves in the city. */
export interface Parts {
  objects: THREE.Object3D[]
  /** nothing in the last picture was still coarse or missing */
  readonly settled?: boolean
  /** the city around the centre has been added to the map that was handed over */
  grow?(): void
  update(frame: FrameState, camera: THREE.PerspectiveCamera, pixelsPerMetre: (distance: number) => number): void
}
/** `phone`: fewer triangles, smaller pictures; `blocks`: the chip takes finished ASTC pictures, which come in the size a phone shows */
export interface PartsLoader {
  /** makes the materials, before any data is there */
  early(phone: boolean, blocks: boolean): void
  load(city: CityData, onProgress: (p: number) => void, phone: boolean, blocks: boolean): Promise<Parts>
}

/** `wide`: the largest picture, in dots across. `slices`: directions of the contact shade, 0 for none. A phone stays within the limits below */
const LEVELS: Record<Quality | 'safe', { shadow: number; samples: number; slices: number; steps: number; wide: number }> = {
  high: { shadow: 4096, samples: 4, slices: 3, steps: 5, wide: 2560 },
  medium: { shadow: 3072, samples: 4, slices: 2, steps: 4, wide: 1760 },
  low: { shadow: 2048, samples: 2, slices: 1, steps: 4, wide: 1760 },
  // ?quality=safe: no shadows and nothing that a weak chip could stumble over
  safe: { shadow: 0, samples: 0, slices: 0, steps: 3, wide: 844 },
}
/**
 * The most dots with which a phone draws the city, two for each point of the page. Each takes 52 bytes of the chip's memory, and each dot of the screen 8 more for the sum of the last pictures
 * (calm.ts); there are 185 MB for everything. Added up over half a second they fill all the dots of the screen.
 */
const DOTS = 1.15e6
/** so many dots must one metre have before the shadow of these can be seen: kerbs only from near by, people not in the widest picture, where one is two dots tall */
const SHADOW_FROM: Record<string, number> = { ground: 10, people: 1.6 }

export class GameView implements View {
  /** single pictures for tests: exposure and contrast settle at once; `without`: leave parts out to see what they do: shadow, shade, grain, calm */
  still = false
  without = ''
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(10, 16 / 9, 100, 5000)
  renderer!: THREE.WebGLRenderer
  private quality: Quality = 'high'
  private readonly sky = new Sky(import.meta.env.BASE_URL)
  private builder!: Builder
  private shadow!: SunShadow
  private warmth!: Warmth
  /** everything of the city; the tool that makes the maps of the warm ground needs it too */
  parts!: Parts
  private light!: Target; private joined!: Target
  private readonly join = new Join()
  readonly effects = new Effects(this.join)
  private lamps!: Lamps; private tracks!: Tracks
  private shade: ContactShade | null = null; private calm: Calm | null = null; private day!: DayCamera; private thermal!: ThermalCamera
  private width = 1280; private height = 720
  /**
   * The cameras draw their picture in the dots of the screen itself, however many the city was drawn with. Left to the page, which magnifies by a plain
   * blend, everything fine would be sharp where dots meet and blurred between them: a regular grid over the whole picture
   */
  private screen = { width: 1280, height: 720 }
  /** the canvas on the page, and how many dots of the screen one point has */
  private page = { width: 1280, height: 720, dpr: 1 }
  private readonly pace = new Pace()
  /** the city is there, and the picture has all its dots */
  private awake = false
  /** 0 .. 3: what a machine is spared that is too slow even for the smallest bearable picture, whatever quality was chosen */
  private ease = 0
  private frame = 0
  /** seconds of pictures that were left out because the chip was behind */
  private owed = 0
  /** what was drawn last: after a change of camera or hour the new picture settles at once */
  private last = ''
  /** where the drone was in the last picture, and its lens: nobody flies that far in between, so a mission has begun somewhere else, and that picture too settles at once */
  private readonly was = new THREE.Vector4()
  /** for so many more pictures a new place may still be without some of its ground and houses */
  private young = 0
  private time = 0
  private readonly casters: THREE.Mesh[] = []
  /** dots of one metre under the cross */
  private dots = 100
  /** the chip was taken away from the page: nothing can be drawn until it is back */
  private gone = false
  /** test runs tell when a phone would get too much to draw, and what the chip refuses. The questions stop the page for a moment: ?debug=1&quick leaves them out, to measure time */
  private readonly strict = STRICT
  private readonly spot = new THREE.Vector3()
  private readonly corner = new THREE.Vector3()
  private readonly ahead = new THREE.Vector3()
  private readonly pixelsPerMetre = (distance: number) => this.height / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * distance)

  /** held in the hand and touched: less memory, fewer triangles, and never more dots than such a screen can show */
  private readonly phone = matchMedia('(pointer: coarse)').matches

  private readonly loader: PartsLoader
  /** a test page may hand over just its own `load` */
  constructor(loader: PartsLoader | PartsLoader['load']) { this.loader = typeof loader === 'function' ? { early: () => {}, load: loader } : loader; lean.on = this.phone; lean.screen = false }

  /** As early as possible, while the city is still on its way: wakes the chip, and the shaders of the first picture begin to be built. */
  begin(canvas: HTMLCanvasElement, hour = this.hour): void {
    if (this.renderer) return
    const from = performance.now()
    // the size of the screen from the start: nothing is made twice
    if (!this.still) this.resize(innerWidth, innerHeight, devicePixelRatio)
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: this.still })
    this.renderer.autoClear = false
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.gone = true })
    canvas.addEventListener('webglcontextrestored', () => { this.gone = false; this.sky.forget(); this.warmth?.forget(); this.pace.forget(); this.last = '' })
    this.renderer.info.autoReset = false
    this.hour = hour; void this.sky.load(hour)
    this.renderer.setSize(this.screen.width, this.screen.height, false)
    this.make()
    this.shadow = new SunShadow(this.level.shadow, this.phone)
    // computers have room for the large pictures
    this.blocks = this.phone && blocksWork(this.renderer.getContext())
    const b = (this.builder = new Builder(this.renderer, this.level.samples, this.phone, guard.safe, hour === 'night'))
    b.pass(this.day.last, 'day', 'screen')
    for (const p of this.day.passes) b.pass(p)
    this.shades()
    b.pass(this.join.passes[1]!, 'day', 'ten')
    for (const p of [this.effects.volumes.march, this.effects.volumes.trails]) b.pass(p)
    for (const p of this.thermal.passes) b.pass(p, 'heat', 'one')
    b.pass(this.join.passes[2]!, 'heat', 'ten')
    b.pass(this.thermal.last, 'heat', 'screen')
    this.loader.early(this.phone, this.blocks)
    this.lamps = new Lamps(); this.tracks = new Tracks()
    this.waking = Math.round(performance.now() - from)
  }
  private blocks = false
  /** the hour of the first picture */
  private hour: TimeOfDay = 'morning'
  /** milliseconds of `begin`, for tests */
  private waking = 0

  async init(canvas: HTMLCanvasElement, coming: CityData | Promise<CityData>, onProgress: (p: number) => void): Promise<void> {
    this.begin(canvas)
    if (this.strict) this.count()
    // the chip works on the shaders while the city is on its way
    const city = await coming
    this.builder.held = true
    this.shadow.know(city.buildings ?? []); this.effects.know(city.buildings ?? []); this.lamps.know(city)
    this.warmth = new Warmth(import.meta.env.BASE_URL, (city.half ?? 600) + 60, this.phone ? 1024 : 2048)
    // files count up to six sevenths, the rest is for the shaders
    this.parts = await this.loader.load(city, onProgress, this.phone, this.blocks)
    for (const o of [...this.parts.objects, this.effects.object, this.lamps.object, this.tracks.object]) this.scene.add(o)
    await Promise.all([this.builder.first(), this.sky.load(this.hour)])
    // the next shaders wait until the first picture has been handed over: while the chip builds one it takes no picture and no shape, and the page would stand still for seconds
    this.builder.hurry = false
    setTimeout(() => void this.sky.rest(), 1500)
    onProgress(1)
  }

  private get level(): (typeof LEVELS)[Quality] {
    const q = LEVELS[this.quality] ?? LEVELS.low, e = this.ease
    // more than this a phone cannot show, and it has no memory for it
    const l = this.phone ? { ...q, shadow: Math.min(q.shadow, 2048), slices: Math.min(q.slices, 1), wide: Math.min(q.wide, 1760) } : q
    if (e === 0 || !l.shadow) return l
    // a phone loses first what is seen least: the shade in corners, then the fine edge of shadows, then the second sample of a dot
    if (this.phone) return { ...l, slices: 0, shadow: e > 1 ? 1024 : l.shadow, samples: e > 2 ? 0 : l.samples }
    return { ...l, shadow: Math.max(1024, l.shadow * (e === 1 ? 0.75 : 0.5)), slices: Math.min(l.slices, Math.max(1, l.slices - e)), steps: Math.max(3, l.steps - e) }
  }

  private make(): void {
    const { width: w, height: h, level } = this
    for (const t of [this.light, this.joined]) { t?.depthTexture?.dispose(); t?.dispose() }
    for (const c of [this.shade, this.day, this.thermal]) c?.dispose()
    // near and far lie close around the city, so 16 bits still tell 2 cm apart from two kilometres away
    const depth = new THREE.DepthTexture(w, h, this.phone ? THREE.UnsignedShortType : THREE.UnsignedIntType)
    depth.minFilter = depth.magFilter = THREE.NearestFilter
    this.light = target(w, h, { samples: level.samples, depthBuffer: true, depthTexture: depth })
    this.joined = target(w, h, TEN)
    this.shade = level.slices ? new ContactShade(w, h, level.slices, level.steps, this.renderer.extensions.has('EXT_color_buffer_float')) : null
    // not on a machine that is too slow or has no second sample for a dot: there what moves would tremble
    const calm = level.samples && this.ease < 2, { screen } = this
    if (calm && this.calm?.all === screen) this.calm.size(w, h); else { this.calm?.dispose(); this.calm = calm ? new Calm(screen, w, h) : null }
    shared.sfFine.value = this.calm ? w / screen.width : 1
    // the new ones go on where the old ones were
    this.day = new DayCamera(w, h, !this.phone, this.day)
    this.thermal = new ThermalCamera(w, h, this.thermal)
    this.effects.size(w, h)
    if (this.builder) this.shades()
  }

  resize(width: number, height: number, dpr: number): void {
    this.page = { width: Math.max(16, width), height: Math.max(16, height), dpr }
    this.fitPicture()
  }

  /** for tests: so many dots for one point of the page, however slow this machine is; null: as fast as it can */
  fix(dots: number | null): void { this.fixed = dots; this.fitPicture() }
  private fixed: number | null = null

  private fitPicture(): void {
    const { width, height, dpr } = this.page
    this.pace.limit(Math.min(Math.max(dpr, 1), this.phone ? Math.min(2.25, Math.sqrt(DOTS / (width * height))) : 1.5, this.level.wide / Math.max(width, height)), this.phone ? 1.3 : 0.75)
    const k = this.fixed ? Math.min(dpr, this.fixed) : this.still ? Math.min(dpr, 2560 / width) : this.pace.size, w = Math.round(width * k), h = Math.round(height * k)
    // a slow or a broken chip is spared that
    const full = this.ease > 1 || !this.level.samples ? k : Math.max(k, Math.min(dpr, 3)), sw = Math.round(width * full), sh = Math.round(height * full)
    const same = sw === this.screen.width && sh === this.screen.height
    if (!same) { this.screen = { width: sw, height: sh }; this.renderer?.setSize(sw, sh, false) }
    if (same && w === this.width && h === this.height && this.light) return
    this.width = w; this.height = h
    if (this.renderer) this.make()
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
      // who stops throwing a shadow leaves the layer, or it would be drawn into the map with its normal shader, which reads that same map
      if (m.castShadow && m.customDepthMaterial && this.dots > (SHADOW_FROM[(m.material as THREE.Material).name] ?? 0)) { m.layers.enable(CASTS); this.casters.push(m) } else m.layers.disable(CASTS)
    })
    return this.casters
  }

  /** the steps of the contact shade are built like everything else: until they are there the picture does without */
  private shades(): void {
    if (this.shade) { for (const p of [this.shade.toZ, this.shade.shade, this.shade.blur]) this.builder.pass(p); this.builder.pass(this.join.passes[0]!, 'day', 'ten') }
    if (this.calm) this.builder.pass(this.calm.pass, 'day', 'ten')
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

  draw(state: FrameState, dt: number): void {
    if (this.gone) return
    dt += this.owed; this.owed = 0
    // what has happened (a hit) is told only once: then the picture is drawn in any case
    if (!this.still && !state.events.length && this.pace.full(this.renderer.getContext() as WebGL2RenderingContext)) { this.owed = dt; return }
    if (!this.effects.volumes.ready && !this.builder.hurry) this.effects.volumes.prepare()
    if (!this.still && !this.fixed) {
      // while the city loads the phone needs its memory for that: all the dots come when it is there, or when somebody has taken the still picture away before. Behind that the page
      // wants pictures as quickly as they come, and fewer afterwards
      if (!this.awake && (this.complete || (this.phone && this.pace.rate < 60))) { this.awake = true; this.pace.wake(); this.fitPicture() } else if (this.pace.step()) this.fitPicture()
    }
    if (this.pace.tired) { this.pace.tired = false; if (this.ease < (this.phone ? 3 : 2)) { this.ease++; this.shadow.setSize(this.level.shadow); this.fitPicture(); this.make(); this.pace.rest() } }
    // the other camera comes as soon as its shaders are there: usually they have been ready for long
    const r = this.renderer, thermal = state.camera.mode === 'day' ? !this.builder.ready(false) : this.builder.ready(true)
    this.builder.change(thermal)
    this.frame++
    if (state.time < this.time - 0.5) { this.effects.clear(); this.tracks.clear() }
    this.time = state.time
    this.sky.set(state.timeOfDay as TimeOfDay)
    // measured: before that the day camera uses what is usual at this hour
    const measured = this.builder.has('probe'), now = `${thermal} ${this.sky.now} ${measured}`, { position: [x, y, z], fov } = state.camera, { was } = this
    const moved = Math.hypot(x - was.x, y - was.y, z - was.z) > 60 || Math.abs(Math.log(fov / was.w)) > 0.5, fresh = moved || now !== this.last
    this.last = now; was.set(x, y, z, fov)
    // at a new place they come over the first ten pictures or so: as soon as all of it is there it is measured at once for a second time, whether the clock runs or not
    this.young = moved ? 60 : this.young - 1
    const whole = this.young > 0 && !moved && this.complete; if (whole) this.young = 0
    // the moment of a hit costs the page more than any other, and nobody shall see the picture change its dots then. And while shaders are being built, in the first ten seconds, pictures are
    // late whatever their size: once the very first look at the town had a quarter fewer dots for that
    if (fresh || this.effects.since < 4 || !this.builder.idle) this.pace.rest()
    r.info.reset(); this.drawn?.clear()
    this.aim(state)
    shared.sfClouds.value.y = -state.time * 6.5; shared.sfClouds.value.z = -state.time * 2.6
    shared.sfTime.value = state.time; shared.sfFrame.value = this.frame % 64; shared.sfMode.value = thermal ? 1 : 0
    // the map of the warm ground is not for the first moments: it comes when the shaders are done
    if (thermal || this.builder.idle) this.warmth.show(state.timeOfDay as TimeOfDay)
    this.shadow.fit(this.camera, state.camera, this.height)
    const calm = !this.without.includes('calm') && this.builder.has('calm') ? this.calm : null
    this.effects.update(state, dt)
    this.traffic = state.traffic; this.tracks.update(state.traffic, state.time, this.smoke); this.tracks.stand(state.crowd, this.spot.x, this.spot.z, this.dots > 12 ? 50 : 0); this.tracks.show(thermal)
    this.parts.update(state, this.camera, this.pixelsPerMetre)
    this.lamps.update(1 / this.pixelsPerMetre(1))

    if (this.without.includes('shadow')) for (const m of shared.sfShadowM.value) m.makeScale(0, 0, 0).setPosition(9, 9, 0)
    this.dots = this.pixelsPerMetre(this.camera.position.distanceTo(this.spot))
    this.shadow.draw(r, this.scene, this.collect())

    const veil = this.sky.horizon
    calm?.aside(this.camera)
    r.setRenderTarget(this.light)
    r.setClearColor(new THREE.Color().setRGB(thermal ? -8 : veil.x, thermal ? 0 : veil.y, thermal ? 0 : veil.z, THREE.LinearSRGBColorSpace), 1)
    r.clear()
    r.render(this.scene, this.camera)

    const distance = this.camera.position.distanceTo(this.spot), busy = this.effects.busy && this.builder.has(thermal ? 'join BLASTS' : 'join DAY BLASTS'), j = this.join.uniforms
    let picture = this.light
    // from here on ten bits for each colour are enough (calm.ts)
    packed.uCode.value = thermal ? 2 : 1; packed.uGain.value = 2 ** this.sky.hour.start[0]
    const shade = !thermal && !this.without.includes('shade') && this.builder.has('join DAY') ? this.shade : null
    if (shade) {
      j.tShade.value = shade.draw(r, this.light, this.camera, distance, this.pixelsPerMetre(distance), this.frame % 64)
      j.uSame.value = shade.same.value; j.uStrength.value = shade.exact ? 1 : 0
    }
    if (shade || busy) {
      if (busy) this.effects.draw(r, this.light.depthTexture!, this.camera, thermal)
      if (!shade) j.uStrength.value = 0
      this.join.draw(r, this.light, this.joined, this.camera, distance, !thermal, busy)
      picture = this.joined
    }
    // in the light of a hit everything changes from one picture to the next
    if (calm) picture = calm.draw(r, picture, this.light.depthTexture!, picture === this.joined, fresh, this.effects.since); else if (picture === this.light) packed.uCode.value = 0
    // stronger over warm ground, and only where the lens is long
    const shimmer = Math.min(1.5, 0.62 / state.camera.fov) * (thermal ? 0.7 : 1) * (0.5 + this.sky.hour.warm * 1.4) * (Math.min(this.width, this.height) / 1080)
    // the cloud of a hit must not make the rest of the picture brighter or darker
    const hold = this.effects.since < 7, settle = fresh || ((this.still || whole) && !hold)
    this.day.clean = this.thermal.clean = this.without.includes('grain'); this.day.calm = !!calm
    this.day.towards(this.camera)
    if (thermal) this.thermal.draw(r, picture, null, state.camera.mode === 'bhot', dt, this.frame, settle, this.effects.blind, state.time, shimmer, hold)
    else this.day.draw(r, picture, null, this.sky.white, this.sky.hour, dt, state.time + this.frame * 0.013, settle, shimmer, hold, measured)
    this.builder.held = false
    if (!this.still) this.pace.handed(r.getContext() as WebGL2RenderingContext)
    if (this.drawn) this.suspicious = this.ask('some step of a picture')
    if (this.drawn && this.phone && r.info.render.triangles > 900_000) console.warn(`a picture of ${r.info.render.triangles} triangles in ${r.info.render.calls} calls: ${[...this.drawn].sort((a, b) => b[1] - a[1]).slice(0, 7).map(([k, n]) => `${k} ${Math.round(n / 1000)}k`).join(', ')}`)
  }

  /** a tyre slips: a little smoke and dust behind the car, three times a second */
  private readonly smoke = (x: number, y: number, z: number, strong: number, car: number): void => {
    const t = shared.sfTime.value, { traffic } = this, v = traffic!.speed[car]!, a = traffic!.heading[car]!
    if (Math.abs(t - this.smoked) < 0.3 || v < 3) return
    this.smoked = t
    this.effects.volumes.trails.slip(this.spot2.set(x, y + 0.25, z), Math.sin(a) * v, Math.cos(a) * v, 0.3, 0.8, strong)
  }
  private smoked = -1; private traffic: FrameState['traffic'] | null = null; private readonly spot2 = new THREE.Vector3()

  /** the numbers behind the picture, for tests */
  light0() {
    const v = (x: THREE.Vector3) => x.toArray().map((n) => +n.toFixed(4))
    return { sun: v(shared.sfSunColor.value), up: v(shared.sfSh.value[0]!.clone().add(shared.sfSh.value[1]!)), down: v(shared.sfSh.value[0]!.clone().sub(shared.sfSh.value[1]!)), veil: v(shared.sfAirColor.value), white: v(this.sky.white), stops: this.day.stops, black: +this.day.veil.toFixed(4), heat: [this.thermal.low, this.thermal.high] }
  }

  /** The city that was handed over has got its surroundings. */
  grow(city: CityData): void { this.shadow.know(city.buildings); this.lamps.know(city); this.parts.grow?.() }

  /** The last picture was as good as it gets: now the still one that stood in its place can go. Before that the ground and the finer houses are still missing. */
  get complete(): boolean { return this.last !== '' && (this.parts.settled ?? true) }

  /** for tests: resolves when every shader and the light of every hour are there */
  async settled(): Promise<void> { this.builder.held = false; await this.sky.rest(); await this.builder.when(() => true) }

  /** for tests: what the builder is doing */
  get building(): { waking: number; built: number; left: string[]; took: number; air: number[]; log: string[] } { const { built, left, took, air, log } = this.builder; return { waking: this.waking, built, left, took: Math.round(took), air, log } }

  /** pictures a second that the page wants now: the size of the picture follows from whether they come in time */
  set rate(wanted: number) { this.pace.rate = wanted }

  /** how many steps simpler the picture has become because this machine is too slow, 0 to 3 */
  get eased(): number { return this.ease }

  stats(): { drawCalls: number; triangles: number; width: number; height: number; quality: Quality } {
    const i = this.renderer.info.render
    return { drawCalls: i.calls, triangles: i.triangles, width: this.width, height: this.height, quality: this.quality }
  }
}
