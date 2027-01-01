/**
 * The ground is expensive to work out (stones, cracks, paint, dirt, dozens of texture reads) but it never changes. So it is drawn once, from
 * straight above, into square pages at the resolution of the current zoom, and the picture itself only reads the pages: three reads for a pixel,
 * whatever lies there. Pages that are not ready are stood in for by the coarser one above them.
 */
import * as THREE from 'three'
import { surfaceMaterial } from '../surface.ts'

/** pixels of a page, of its rim (for soft reading across the edge), and of what counts */
const PAGE = 256, RIM = 4, CORE = PAGE - 2 * RIM
/** side of a page of level 0 in metres; every level halves it, down to 5 mm a pixel */
const SIDE = 640, LEVELS = 10
/** the table wraps round: no picture is more than 32 pages wide */
const TABLE = 32
/** one small picture of everything around the square (half side in metres, pixels): what shows before a page is ready. A phone gets it as a file */
const OVER = 1792, OVER_PX = 1024

interface Slot { key: number; used: number }

export class Pages {
  readonly material: ReturnType<typeof surfaceMaterial>
  /** everything in the last picture had its full resolution */
  complete = false
  /** draws the ground with the baking material through the camera it is given; `fine`: with kerbs, marks and all that lies on it */
  draw: (r: THREE.WebGLRenderer, eye: THREE.Camera, fine: boolean) => void = () => {}
  /** pages can be painted inside a square of this half side; 0 while something for that is still on its way */
  reach = 0
  private readonly table = new Uint8Array(TABLE * TABLE * 4)
  private readonly tableTexture: THREE.DataTexture
  private readonly target: THREE.WebGLRenderTarget<THREE.Texture>
  private readonly across: number
  private readonly slots: Slot[]
  private readonly at = new Map<number, number>()
  private readonly eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 200)
  private readonly place = { value: new THREE.Vector4() }
  private tick = 0
  private level = -1
  /** after a jump, until everything is there */
  private hurry = false
  private readonly centre = new THREE.Vector2(1e9, 0)

  private readonly over: THREE.IUniform<THREE.Texture>
  /** how many pages may be drawn for one picture, and for the first one after a jump */
  private readonly each: number
  private readonly most: number

  /** A phone gets one texture instead of two: no relief, and roughness and warmth are guessed from each other. */
  constructor(phone: boolean) {
    this.each = phone ? 2 : 6; this.most = phone ? 2 : 48
    const bare = new THREE.DataTexture(Uint8Array.of(139, 127, 107, 255), 1, 1); bare.colorSpace = THREE.SRGBColorSpace; bare.needsUpdate = true
    this.over = { value: bare }
    this.across = phone ? 8 : 16
    const down = phone ? 10 : 14
    this.slots = Array.from({ length: this.across * down }, () => ({ key: -1, used: -1 }))
    this.target = new THREE.WebGLRenderTarget<THREE.Texture>(this.across * PAGE, down * PAGE, { count: phone ? 1 : 2, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter })
    this.target.textures[0]!.colorSpace = THREE.SRGBColorSpace
    this.target.scissorTest = true
    // an ordinary picture, not one of whole numbers: every further kind of texture makes a shader a fifth of a second slower to build in Safari
    const t = (this.tableTexture = new THREE.DataTexture(this.table, TABLE, TABLE))
    t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true
    this.eye.up.set(0, 0, -1); this.eye.position.set(0, 100, 0); this.eye.lookAt(0, 0, 0)
    this.material = surfaceMaterial({
      name: 'ground', world: true,
      // flat pieces have no direction of their own
      vertexHead: 'attribute vec4 aFace;', vertex: 'N = dot(aFace.xyz, aFace.xyz) < .5 ? vec3(0., 1., 0.) : aFace.xyz;',
      uniforms: { cPages: { value: t }, cPageA: { value: this.target.textures[0] }, ...(phone ? {} : { cPageB: { value: this.target.textures[1] } }), cPlace: this.place, cOver: this.over },
      defines: phone ? { C_FLAT: 1 } : {},
      fragmentHead: /* glsl */ `
        uniform sampler2D cPages, cPageA, cOver;
        #ifndef C_FLAT
        uniform sampler2D cPageB;
        #endif
        /* 1 / side of a page, 1 / size of the atlas */
        uniform vec4 cPlace;`,
      surface: /* glsl */ `
        vec2 g = vWorld.xz * cPlace.x; ivec2 i = ivec2(floor(g)) & ${TABLE - 1}; uvec4 e = uvec4(texelFetch(cPages, i, 0) * 255. + .5);
        if (e.a > 0u) {
          vec2 f = fract(g * exp2(-float(e.b))); f.y = 1. - f.y;
          vec2 at = (vec2(e.xy) * ${PAGE}. + ${RIM}. + f * ${CORE}.) * cPlace.yz;
          // seen at a slant a dot covers two or three dots of the page: reading it twice along that line keeps lines and edges from sparkling
          vec2 dx = dFdx(vWorld.xz), dy = dFdy(vWorld.xz), o = (dot(dx, dx) > dot(dy, dy) ? dx : dy) * vec2(1., -1.) * cPlace.x * exp2(-float(e.b)) * ${CORE}. * sfFine; float far = length(o);
          o *= min(.36 * max(far - 1., 0.), 1.6) / max(far, 1e-3) * cPlace.yz;
          vec4 a = .5 * (textureLod(cPageA, at + o, 0.) + textureLod(cPageA, at - o, 0.)); s.albedo = a.rgb;
          #ifdef C_FLAT
          // what the sun hardly warms is wet, what it warms a little is green, what it warms most is iron
          float t = a.a * 20.; s.sunWarm = t; s.heat = mix(-1.3, 0., smoothstep(3., 8., t)) + 2.6 * smoothstep(15.8, 16.8, t); s.roughness = mix(.3, .92, smoothstep(2., 3.2, t));
          #else
          vec4 b = textureLod(cPageB, at, 0.); s.heat = a.a * 8. - 3.; s.roughness = b.z; s.sunWarm = b.w * 20.;
          s.normal = vNormal + vec3(b.x * 2. - 1., 0., b.y * 2. - 1.);
          #endif
          s.mirror = .05 + .2 * smoothstep(.5, .3, s.roughness);
          // the foot of a kerb is dirtier than its top
          s.albedo *= mix(.62, 1., smoothstep(.2, .9, vNormal.y));
        } else {
          vec2 o = vWorld.xz / ${2 * OVER}. + .5; s.sunWarm = 11.; s.roughness = .92;
          s.albedo = max(abs(o.x - .5), abs(o.y - .5)) < .499 ? textureLod(cOver, vec2(o.x, 1. - o.y), 0.).rgb : vec3(.26, .215, .145);
          #ifdef SF_HEAT
          // what is green stays cool, as in the pages: or a new place would seem too warm for its first ten pictures, and the camera would begin too dark
          float green = smoothstep(1., 1.1, s.albedo.g / max(s.albedo.r, .003)) * (1. - smoothstep(.13, .2, luminance(s.albedo))); s.sunWarm -= 7.4 * green; s.heat = -1.3 * green;
          #endif
        }`,
    })
  }

  private static key(level: number, x: number, z: number): number { return ((x + 32768) * 65536 + (z + 32768)) * 16 + level }

  /** what the camera sees of the ground, as four corners x, z */
  private readonly quad = new Float64Array(8)
  private readonly ray = new THREE.Vector3()
  private look(camera: THREE.PerspectiveCamera): void {
    const o = camera.position, order = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
    for (let i = 0; i < 4; i++) {
      this.ray.set(order[i]![0]!, order[i]![1]!, 0.5).unproject(camera).sub(o).normalize()
      const t = this.ray.y < -0.03 ? Math.min(o.y / -this.ray.y, 9000) : 9000
      this.quad[i * 2] = o.x + this.ray.x * t; this.quad[i * 2 + 1] = o.z + this.ray.z * t
    }
  }
  /** pages of a level that the camera sees, the nearest to the middle first; `rim`: how many metres more all round */
  private visible(level: number, rim: number): { x: number; z: number; d: number }[] {
    const q = this.quad, s = SIDE / 2 ** level, out: { x: number; z: number; d: number }[] = []
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, area = 0
    for (let i = 0; i < 8; i += 2) {
      x0 = Math.min(x0, q[i]!); x1 = Math.max(x1, q[i]!); z0 = Math.min(z0, q[i + 1]!); z1 = Math.max(z1, q[i + 1]!)
      const j = (i + 2) & 7; area += q[i]! * q[j + 1]! - q[j]! * q[i + 1]!
    }
    const side = area > 0 ? 1 : -1, half = s * 0.7072 + rim, cx = this.centre.x, cz = this.centre.y
    for (let z = Math.floor((z0 - rim) / s); z <= Math.floor((z1 + rim) / s); z++) for (let x = Math.floor((x0 - rim) / s); x <= Math.floor((x1 + rim) / s); x++) {
      const px = (x + 0.5) * s, pz = (z + 0.5) * s
      let ok = true
      for (let i = 0; i < 8 && ok; i += 2) {
        const j = (i + 2) & 7, ex = q[j]! - q[i]!, ez = q[j + 1]! - q[i + 1]!, l = Math.hypot(ex, ez) || 1
        ok = ((ex * (pz - q[i + 1]!) - ez * (px - q[i]!)) * side) / l > -half
      }
      if (ok) out.push({ x, z, d: Math.hypot(px - cx, pz - cz) })
    }
    return out.sort((a, b) => a.d - b.d)
  }

  /** for tests: a square of ground from straight above, as the pages show it (colour without light) */
  plan(r: THREE.WebGLRenderer, x: number, z: number, half: number, px: number): THREE.WebGLRenderTarget {
    const to = new THREE.WebGLRenderTarget<THREE.Texture>(px, px, { depthBuffer: false }), e = this.eye, before = r.getRenderTarget(), clear = r.autoClear
    to.texture.colorSpace = THREE.SRGBColorSpace
    e.left = -half; e.right = half; e.top = half; e.bottom = -half; e.position.set(x, 100, z); e.updateProjectionMatrix(); e.updateMatrixWorld()
    r.autoClear = false; r.setRenderTarget(to); this.draw(r, e, true); r.setRenderTarget(before); r.autoClear = clear
    return to
  }

  /** the small picture of everything, from a file */
  setOver(t: THREE.Texture): void { this.over.value.dispose(); this.over.value = t }
  /** or painted here, by a computer; also by the tool that makes the file. The last of four steps puts it in place. */
  paintOver(px = OVER_PX): ((r: THREE.WebGLRenderer) => THREE.WebGLRenderTarget)[] {
    const to = new THREE.WebGLRenderTarget<THREE.Texture>(px, px, { depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }), e = this.eye, half = OVER / 2, tile = px / 2
    to.texture.colorSpace = THREE.SRGBColorSpace; to.scissorTest = true
    return [0, 1, 2, 3].map((quarter) => (r: THREE.WebGLRenderer) => {
      const x = quarter & 1, z = quarter >> 1, before = r.getRenderTarget(), clear = r.autoClear
      e.left = -half; e.right = half; e.top = half; e.bottom = -half; e.position.set((x - 0.5) * OVER, 100, (z - 0.5) * OVER); e.updateProjectionMatrix(); e.updateMatrixWorld()
      // north is up in the picture
      to.viewport.set(x * tile, (1 - z) * tile, tile, tile); to.scissor.copy(to.viewport)
      r.autoClear = false; r.setRenderTarget(to); this.draw(r, e, false); r.setRenderTarget(before); r.autoClear = clear
      if (quarter === 3) this.setOver(to.texture)
      return to
    })
  }

  /** Call it before the picture is drawn; `metres` is the size of a pixel on the ground. */
  update(r: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, metres: number): void {
    this.tick++
    this.look(camera)
    const q = this.quad, cx = (q[0]! + q[2]! + q[4]! + q[6]!) / 4, cz = (q[1]! + q[3]! + q[5]! + q[7]!) / 4, wide = Math.hypot(q[0]! - q[4]!, q[1]! - q[5]!)
    const jump = Math.hypot(cx - this.centre.x, cz - this.centre.y) > wide * 0.7
    this.centre.set(cx, cz)
    let level = Math.min(LEVELS - 1, Math.max(0, Math.ceil(Math.log2(SIDE / CORE / (metres * 1.2))))), pages = this.visible(level, metres * 2)
    while (level > 0 && pages.length > this.slots.length * 0.62) pages = this.visible(--level, metres * 2)
    // the whole page, with its rim, has to lie inside
    const may = (l: number, p: { x: number; z: number }): boolean => { const s = SIDE / 2 ** l; return (Math.max(Math.abs(p.x + 0.5), Math.abs(p.z + 0.5)) + 0.52) * s <= this.reach }
    pages = pages.filter((p) => may(level, p))
    this.hurry = jump || Math.abs(level - this.level) > 1 || (this.hurry && !this.complete)
    const all = this.hurry
    this.level = level

    // keep what is seen, and what stands in for what is missing
    const missing: { x: number; z: number; d: number }[] = [], rough = new Map<number, [number, number, number]>()
    for (const p of pages) {
      const slot = this.at.get(Pages.key(level, p.x, p.z))
      if (slot !== undefined) { this.slots[slot]!.used = this.tick; continue }
      missing.push(p)
      let up = 1
      for (; up <= level; up++) { const s = this.at.get(Pages.key(level - up, p.x >> up, p.z >> up)); if (s !== undefined) { this.slots[s]!.used = this.tick; break } }
      // outside the small picture a coarse page has to come first
      if (up > level) { const u = Math.min(3, level), x = p.x >> u, z = p.z >> u, side = SIDE / 2 ** (level - u); if (Math.max(Math.abs(x + 0.5), Math.abs(z + 0.5)) * side > OVER && may(level - u, { x, z })) rough.set(Pages.key(level - u, x, z), [level - u, x, z]) }
    }
    const before = r.getRenderTarget(), clear = r.autoClear
    r.autoClear = false
    // a page of 320 metres or more holds some 65,000 triangles: one of them is enough for one picture of a phone
    let room = this.most < 8 && level < 2 ? 1 : all ? this.most : this.each
    if (!all || missing.length > this.most) for (const [l, x, z] of rough.values()) if (room > 0) { this.bake(r, l, x, z); room-- }
    const now = Math.min(missing.length, room)
    for (let i = 0; i < now; i++) this.bake(r, level, missing[i]!.x, missing[i]!.z)
    // with nothing else to do, look a little ahead
    if (!missing.length) {
      const next = this.visible(level, SIDE / 2 ** level * 0.6).find((p) => may(level, p) && !this.at.has(Pages.key(level, p.x, p.z)))
      if (next) this.bake(r, level, next.x, next.z)
    }
    r.setRenderTarget(before); r.autoClear = clear
    this.complete = this.reach > 0 && now === missing.length

    const t = this.table
    t.fill(0)
    for (const p of pages) {
      const e = ((p.z & (TABLE - 1)) * TABLE + (p.x & (TABLE - 1))) * 4
      for (let up = 0; up <= level; up++) {
        const s = this.at.get(Pages.key(level - up, p.x >> up, p.z >> up))
        if (s === undefined) continue
        t[e] = s % this.across; t[e + 1] = Math.floor(s / this.across); t[e + 2] = up; t[e + 3] = 1
        break
      }
    }
    this.tableTexture.needsUpdate = true
    this.place.value.set(2 ** level / SIDE, 1 / this.target.width, 1 / this.target.height, 0)
  }

  private bake(r: THREE.WebGLRenderer, level: number, x: number, z: number): void {
    // the slot that has not been looked at for the longest time
    let best = 0
    for (let i = 1; i < this.slots.length; i++) if (this.slots[i]!.used < this.slots[best]!.used) best = i
    const slot = this.slots[best]!
    if (slot.key >= 0) this.at.delete(slot.key)
    slot.key = Pages.key(level, x, z); slot.used = this.tick
    this.at.set(slot.key, best)
    const s = SIDE / 2 ** level, half = (s * PAGE) / CORE / 2, e = this.eye, px = (best % this.across) * PAGE, py = Math.floor(best / this.across) * PAGE
    e.left = -half; e.right = half; e.top = half; e.bottom = -half; e.position.set((x + 0.5) * s, 100, (z + 0.5) * s)
    e.updateProjectionMatrix(); e.updateMatrixWorld()
    this.target.viewport.set(px, py, PAGE, PAGE); this.target.scissor.set(px, py, PAGE, PAGE)
    r.setRenderTarget(this.target)
    // over a metre a pixel nothing is left of a kerb or a line
    this.draw(r, e, level > 1)
  }
}
