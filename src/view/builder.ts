/**
 * Builds the shaders in good time and never lets anybody wait for one. Every material is announced (surface.ts) as soon as it exists, long before
 * its pictures have arrived. They go to the chip in groups, and it is asked only whether it is done. Any other question, even for the name of a
 * value in a finished shader, is answered after everything the chip was given before, and until then the page stands still: so such questions wait
 * until the whole group is done. A shader is finished only when something has been drawn with it, into the same kind of target as later: so each
 * one draws one empty triangle into a tiny picture. Until then its things stay invisible.
 */
import * as THREE from 'three'
import { listen, wear, type Made } from './surface.ts'
import { bare, ONE, target, TEN, type Pass, type Target } from './pass.ts'

/** a test run in which everything is checked */
export const STRICT = /[?&]debug=1\b/.test(location.search) && !/[?&]quick\b/.test(location.search)

/**
 * How many shaders go to the chip in one group: those of the first picture, and all later ones. `?air=8` for tests. After a fall two in any case,
 * and one where the chip cannot say whether it is done, because the page then waits for each.
 */
const FIRST_GROUP = 8, LATER = 2
function air(gentle: boolean, tells: boolean): [first: number, later: number] {
  const n = !tells ? 1 : gentle ? 2 : Number(new URLSearchParams(location.search).get('air'))
  return n ? [n, n] : [FIRST_GROUP, LATER]
}

/** what the first picture behind the menu needs, in this order; everything else is built while the menu stands, in the order in which it came */
const FIRST = ['day', 'ground', 'far houses', 'far houses shadow', 'far trees', 'far trees shadow', 'sea']
/** and what comes right after it: the fine ground, the houses from near by, life in the streets, the measuring of the light, then the rest in the order in which it came */
const NEXT = ['ground pages', 'houses', 'houses shadow', 'probe', 'cars', 'cars shadow', 'people', 'things', 'people shadow']
/** the steps of the thermal camera, and the measuring, which a level at night needs for its first picture */
const HOT = ['detector', 'gauss', 'thermal', 'probe']
/** these are never drawn */
const NEVER = /^(sea|ground pages) shadow$/

type Side = 'day' | 'heat'
interface Job {
  name: string; side: Side; material: THREE.ShaderMaterial; fragment: string; into: Target | null; scene: THREE.Scene; eye: THREE.Camera
  /** 0 first picture, 1 the rest of its camera and hits, 2 the other camera */
  turn: number
  /** when it was handed to the chip */
  since: number
}
type Built = { isReady(): boolean; getUniforms(): { map: Record<string, { type?: number }> } }

const eye = new THREE.PerspectiveCamera(), nothing = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(9), 3))
/** stands in for tables of whole numbers that have not arrived yet: the chip refuses to draw when it finds anything else in their place */
const WHOLE = new Set([0x8dca, 0x8dcb, 0x8dcf, 0x8dd2, 0x8dd3, 0x8dd7])
const table = new THREE.DataTexture(new Uint8Array(4), 1, 1, THREE.RGBAIntegerFormat, THREE.UnsignedByteType)
table.internalFormat = 'RGBA8UI'; table.minFilter = table.magFilter = THREE.NearestFilter; table.needsUpdate = true

const label = (j: Job): string => `${j.name}${j.side === 'heat' ? ' (thermal)' : ''}`

/** the same words are the same shader, whoever uses it */
const key = (m: THREE.ShaderMaterial, fragment: string, heat: boolean): string => {
  let h = 0
  for (const t of [m.vertexShader, fragment, JSON.stringify(m.defines)]) for (let i = 0; i < t.length; i += 7) h = (Math.imul(h, 31) + t.charCodeAt(i)) | 0
  return `${m.name} ${heat} ${m.vertexShader.length} ${fragment.length} ${h}`
}

export class Builder {
  private readonly waiting: Job[] = []
  private readonly flying = new Set<Job>()
  private readonly done = new Set<string>()
  private readonly known = new Set<string>()
  private readonly all: { made: Made; keys: Record<Side, string> }[] = []
  private readonly lit: Target; private readonly dark: Target; private readonly plain = target(8, 8); private readonly one = target(8, 8, ONE); private readonly ten = target(8, 8, TEN)
  private heat = false
  private running = false
  private wishes: { until: (j: Job) => boolean; done: () => void }[] = []
  /** for tests: milliseconds in which something for the first picture was being built; and for each group when the chip got it, when it was done, and how long the page then stood still for the questions and for the drawing */
  took = 0
  readonly log: string[] = []

  readonly air: [first: number, later: number]

  /** `samples` as in the real picture, `short`: depth in 16 bits, as on a phone; `gentle`: after a fall; `night`: the first picture is one of the thermal camera */
  constructor(private readonly renderer: THREE.WebGLRenderer, samples: number, short: boolean, gentle: boolean, private readonly night = false) {
    this.air = air(gentle, renderer.extensions.has('KHR_parallel_shader_compile'))
    const depth = () => new THREE.DepthTexture(8, 8, short ? THREE.UnsignedShortType : THREE.UnsignedIntType)
    this.lit = target(8, 8, { samples, depthBuffer: true, depthTexture: depth() })
    this.dark = new THREE.WebGLRenderTarget<THREE.Texture>(8, 8, { format: THREE.RedFormat, depthBuffer: true, depthTexture: depth(), generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
    // the library asks the chip what it can do when it sets up its first target: now, before a shader keeps the chip from answering
    for (const t of [this.lit, this.dark, this.plain, this.one, this.ten]) renderer.initRenderTarget(t)
    bare(renderer, this.dark); renderer.setRenderTarget(null)
    // the page must not ask what went wrong: the question alone costs as much as the shader
    renderer.debug.checkShaderErrors = STRICT
    listen((m) => this.notice(m))
  }

  private notice(made: Made): void {
    const { material, text, name } = made, day = text?.day ?? material.fragmentShader, keys = { day: key(material, day, false), heat: text ? key(material, text.heat, true) : '' }
    if (!text) keys.heat = keys.day
    this.all.push({ made, keys })
    material.visible = this.done.has(keys[this.heat ? 'heat' : 'day'])
    if (NEVER.test(name)) return
    const into = name.endsWith(' shadow') ? this.dark : this.lit
    this.add(keys.day, { name, side: 'day', material, fragment: day, into })
    if (text) this.add(keys.heat, { name, side: 'heat', material, fragment: text.heat, into })
  }

  private add(id: string, j: Pick<Job, 'name' | 'side' | 'material' | 'fragment' | 'into'>): void {
    if (this.known.has(id)) return
    this.known.add(id)
    // a twin with the same words but no pictures: the library finds the finished shader for the real one by its text
    const m = j.material, Kind = (m as THREE.RawShaderMaterial).isRawShaderMaterial ? THREE.RawShaderMaterial : THREE.ShaderMaterial, twin = new Kind({ name: m.name, defines: { ...m.defines }, uniforms: m.uniforms, vertexShader: m.vertexShader, fragmentShader: j.fragment, glslVersion: m.glslVersion, side: m.side, depthTest: m.depthTest, depthWrite: m.depthWrite, colorWrite: m.colorWrite, transparent: m.transparent, blending: m.blending })
    twin.alphaToCoverage = m.alphaToCoverage
    if (j.side === 'heat') twin.defines.SF_HEAT = 1; else delete twin.defines.SF_HEAT
    const mesh = new THREE.Mesh(nothing, twin); mesh.frustumCulled = false
    const at = FIRST.indexOf(j.name)
    this.queue({ ...j, material: twin, fragment: id, scene: new THREE.Scene().add(mesh), eye, turn: this.turn(j.name, j.side), since: 0 }, at)
  }

  private turn(name: string, side: Side): number {
    const first = FIRST.includes(name)
    if (!this.night) return side === 'heat' ? 2 : first ? 0 : 1
    // shadows and the measuring are the same for both cameras, and stand with those of the day
    return side === 'heat' ? (first || HOT.includes(name) ? 0 : 1) : (first && name.endsWith(' shadow')) || name === 'probe' ? 0 : 2
  }

  /** picture-wide steps; `into`: it draws to the page itself, keeps one number for each dot, or ten bits for each colour */
  pass(p: Pick<Pass, 'material' | 'scene' | 'eye'>, side: Side = 'day', into: 'screen' | 'one' | 'ten' | null = null): void {
    const id = `pass ${p.material.name}`
    if (this.known.has(id)) return
    this.known.add(id)
    const at = FIRST.indexOf(p.material.name)
    this.queue({ name: p.material.name, side, material: p.material, fragment: id, into: into === 'screen' ? null : into ? this[into] : this.plain, scene: p.scene, eye: p.eye, turn: this.turn(p.material.name, side), since: 0 }, at)
  }

  private readonly rank = new Map<Job, number>()
  private queue(j: Job, at: number): void {
    const soon = NEXT.indexOf(j.name)
    this.rank.set(j, j.turn * 1000 + (at >= 0 ? at : soon >= 0 && (j.side === 'heat') === this.night ? soon : 20 + this.known.size))
    this.waiting.push(j)
    this.waiting.sort((a, b) => this.rank.get(a)! - this.rank.get(b)!)
    if (!this.running) { this.running = true; void this.run() }
  }

  /** all the time: a group goes to the chip; when the last of it is done all are finished, and the next group goes */
  private async run(): Promise<void> {
    // whoever announces one often announces more in the same breath: they go together
    await null
    let before = performance.now()
    while (this.waiting.length || this.flying.size) {
      const now = performance.now()
      if (this.pending((j) => j.turn === 0)) this.took += now - before
      before = now
      if (this.flying.size && [...this.flying].every((j) => this.program(j)?.isReady() ?? true)) this.land()
      if (!this.flying.size) this.launch()
      for (const w of [...this.wishes]) if (!this.pending(w.until)) { this.wishes = this.wishes.filter((x) => x !== w); w.done() }
      await new Promise<void>((next) => { if (this.hurry) setTimeout(next, 8); else requestAnimationFrame(() => setTimeout(next)) })
    }
    this.running = false
  }

  private program(j: Job): Built | undefined { return (this.renderer.properties.get(j.material) as { currentProgram?: Built }).currentProgram }

  private launch(): void {
    const r = this.renderer, turn = this.waiting[0]?.turn, most = this.air[turn === 0 ? 0 : 1]
    if (turn === undefined || (this.held && turn > 0)) return
    while (this.flying.size < most && this.waiting.length && (this.waiting[0]!.turn > 0) === (turn > 0)) {
      const j = this.waiting.shift()!
      this.flying.add(j); j.since = performance.now()
      r.setRenderTarget(j.into); r.compile(j.scene, j.eye); r.setRenderTarget(null)
    }
    // nothing else may be drawn yet: without this the chip never gets to see what it was given, and never says that it is done
    r.getContext().flush()
  }

  private land(): void {
    const group = [...this.flying], from = performance.now()
    this.flying.clear()
    // first all questions, then all drawing: a question after the first triangle would wait for it
    for (const j of group) this.careful(j, () => { this.program(j)?.getUniforms() })
    const asked = performance.now()
    for (const j of group) this.careful(j, () => this.finish(j))
    this.renderer.getContext().flush()
    this.log.push(`${Math.round(group[0]!.since)} to ${Math.round(from)}, page stood still ${Math.round(asked - from)} + ${Math.round(performance.now() - asked)}: ${group.map(label).join(', ')}`)
    this.show()
  }

  /** one that cannot be finished must not stop the others, nor the start of the game */
  private careful(j: Job, run: () => void): void {
    try { run() } catch (e) { console.error(`${j.name} was not built`, e) }
    this.done.add(j.fragment)
  }

  private finish(j: Job): void {
    const r = this.renderer, lent: THREE.IUniform[] = [], map = this.program(j)?.getUniforms().map ?? {}
    for (const [name, { type }] of Object.entries(map)) { const u = j.material.uniforms[name]; if (u && u.value === null && WHOLE.has(type ?? 0)) { u.value = table; lent.push(u) } }
    r.setRenderTarget(j.into)
    // on the page itself only one dot in a corner
    if (!j.into) { r.setViewport(0, 0, 1, 1); r.setScissor(0, 0, 1, 1); r.setScissorTest(true) }
    r.render(j.scene, j.eye)
    if (!j.into) { const s = r.getSize(new THREE.Vector2()); r.setScissorTest(false); r.setViewport(0, 0, s.x, s.y) }
    r.setRenderTarget(null)
    for (const u of lent) u.value = null
  }

  private show(): void { for (const { made, keys } of this.all) made.material.visible = this.done.has(keys[this.heat ? 'heat' : 'day']) }
  private pending(what: (j: Job) => boolean): boolean { return this.waiting.some(what) || [...this.flying].some(what) }

  /** nobody looks at the page yet: no need to wait for the next picture between two looks */
  hurry = true
  /** only what the first picture needs is built: the city has arrived, and the page has better things to do */
  held = false

  /** resolves when the shaders of the first picture are ready, as far as their materials exist by now */
  first(): Promise<void> { return this.when((j) => j.turn === 0) }
  /** can this camera be used without waiting? Asking for the other one than that of the first picture brings its shaders to the front */
  ready(heat: boolean): boolean {
    if (heat === this.night) return true
    const side = heat ? 'heat' : 'day'
    if (!this.pending((j) => j.side === side)) return true
    for (const j of this.waiting) if (j.side === side) this.rank.set(j, (this.rank.get(j)! % 1000) - 5000)
    this.waiting.sort((a, b) => this.rank.get(a)! - this.rank.get(b)!)
    return false
  }
  when(until: (j: Job) => boolean): Promise<void> { return this.pending(until) ? new Promise((done) => { this.wishes.push({ until, done }) }) : Promise.resolve() }

  /** all materials change to the shaders of the other camera */
  change(heat: boolean): void {
    if (heat === this.heat) return
    this.heat = heat
    wear(heat)
    this.show()
  }

  /** nothing is left to be built */
  get idle(): boolean { return !this.running }

  /** has this picture-wide step been built? */
  has(pass: string): boolean { return this.done.has(`pass ${pass}`) }

  /** what is not built yet, for tests */
  get left(): string[] { return [...this.flying, ...this.waiting].map(label) }
  get built(): number { return this.done.size }
}
