import * as THREE from 'three'
import type { Range } from './pieces.ts'

export type RGB = readonly [number, number, number]

/** Surfaces of buildings; the shader (wall.glsl.ts) switches on these numbers. */
export const MAT = {
  plaster: 0, stone: 1, concrete: 2, metal: 3, glass: 4, shutter: 5, door: 6, louver: 7, deck: 8, tiles: 9, ac: 10, sign: 11,
  awning: 12, floor: 13, plant: 14, cloth: 15, sheet: 16, pool: 17, facade: 18, rail: 20, wood: 21, void: 22, coping: 23, farDeck: 24, panel: 25, outer: 26, curtain: 27,
} as const

/**
 * Growing buffers for the mesh of one building. Every vertex carries what the shader needs to know about its surface, so that a whole
 * building is one draw call:
 *   color  the paint (sRGB), alpha: dirt that has run down here (facade: width of the column / 8 m)
 *   aMat   surface, kind, seed low, seed high
 *   aExt   shade in a corner (1 open), warmth / 16 °C, two free values (facade: the opening, as shares of the column)
 */
export class MeshWriter {
  count = 0
  indices = 0
  private cap = 0
  private icap = 0
  private position = new Float32Array(0)
  private normal = new Int8Array(0)
  private uv = new Float32Array(0)
  private color = new Uint8Array(0)
  private mat = new Uint8Array(0)
  private ext = new Uint8Array(0)
  private index = new Uint32Array(0)
  private m = 0; private k = 0; private s0 = 0; private s1 = 0
  private r = 0; private g = 0; private b = 0
  /** set freely between calls */
  dirt = 0; ao = 1; warm = 0; e2 = 0; e3 = 0
  /** 0..1, how dirty the house is as a whole */
  grime = 1

  reset(): void { this.count = 0; this.indices = 0; this.fromIndex = 0; this.fromVertex = 0; this.dirt = 0; this.ao = 1; this.warm = 0; this.e2 = 0; this.e3 = 0; this.grime = 1 }

  /** back to plain values, whatever the last one has left behind */
  calm(): void { this.dirt = 0; this.ao = 1; this.warm = 0; this.e2 = 0; this.e3 = 0; this.grime = 1 }

  paint(material: number, colour: RGB, kind = 0, seed = 0): this {
    this.m = material; this.k = kind; this.s0 = seed & 255; this.s1 = (seed >> 8) & 255
    this.r = colour[0] * 255; this.g = colour[1] * 255; this.b = colour[2] * 255
    return this
  }

  add(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, dirt = this.dirt): number {
    if (this.count === this.cap) this.grow()
    const i = this.count++, a = i * 3, c = i * 4
    this.position[a] = x; this.position[a + 1] = y; this.position[a + 2] = z
    this.normal[c] = Math.round(nx * 127); this.normal[c + 1] = Math.round(ny * 127); this.normal[c + 2] = Math.round(nz * 127)
    this.uv[i * 2] = u; this.uv[i * 2 + 1] = v
    this.color[c] = this.r; this.color[c + 1] = this.g; this.color[c + 2] = this.b; this.color[c + 3] = Math.min(255, dirt * this.grime * 255)
    this.mat[c] = this.m; this.mat[c + 1] = this.k; this.mat[c + 2] = this.s0; this.mat[c + 3] = this.s1
    this.ext[c] = this.ao * 255; this.ext[c + 1] = this.warm * 255; this.ext[c + 2] = this.e2 * 255; this.ext[c + 3] = this.e3 * 255
    return i
  }
  tri(a: number, b: number, c: number): void {
    if (this.indices + 3 > this.icap) this.growIndex()
    const n = this.indices, x = this.index
    x[n] = a; x[n + 1] = b; x[n + 2] = c
    this.indices = n + 3
  }
  /** a rectangle over four corners in a row that starts at i */
  quad(i: number): void { this.tri(i, i + 1, i + 2); this.tri(i, i + 2, i + 3) }

  /** A free rectangle a, b, c, d (counter-clockwise from its front); u runs along ab, v along ad, in metres. */
  face(a: THREE.Vector3Like, b: THREE.Vector3Like, c: THREE.Vector3Like, d: THREE.Vector3Like): void {
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = d.x - a.x, vy = d.y - a.y, vz = d.z - a.z
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l
    const w = Math.hypot(ux, uy, uz), h = Math.hypot(vx, vy, vz)
    const i = this.add(a.x, a.y, a.z, nx, ny, nz, 0, 0)
    this.add(b.x, b.y, b.z, nx, ny, nz, w, 0); this.add(c.x, c.y, c.z, nx, ny, nz, w, h); this.add(d.x, d.y, d.z, nx, ny, nz, 0, h)
    this.quad(i)
  }

  private grow(): void {
    const n = (this.cap = Math.max(4096, this.cap * 2))
    const more = <T extends Float32Array | Int8Array | Uint8Array>(old: T, fresh: T): T => { fresh.set(old as never); return fresh }
    this.position = more(this.position, new Float32Array(n * 3)); this.normal = more(this.normal, new Int8Array(n * 4))
    this.uv = more(this.uv, new Float32Array(n * 2)); this.color = more(this.color, new Uint8Array(n * 4))
    this.mat = more(this.mat, new Uint8Array(n * 4)); this.ext = more(this.ext, new Uint8Array(n * 4))
  }
  private growIndex(): void {
    this.icap = Math.max(8192, this.icap * 2)
    const old = this.index; this.index = new Uint32Array(this.icap); this.index.set(old)
  }

  private fromIndex = 0
  private fromVertex = 0
  /** what has been written since the last call, as one piece of the whole */
  piece(): Range {
    const start = this.fromIndex, p = this.position
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity
    for (let i = this.fromVertex * 3; i < this.count * 3; i += 3) {
      const x = p[i]!, y = p[i + 1]!, z = p[i + 2]!
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z
    }
    const empty = this.fromVertex === this.count
    this.fromIndex = this.indices; this.fromVertex = this.count
    return empty ? { start, count: 0, x: 0, y: 0, z: 0, r: 0 } : { start, count: this.indices - start, x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, r: Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 }
  }

  /**
   * The finished mesh in 24 bytes a corner: positions as 16-bit numbers in a box around it, which `matrix` puts back in its place (`even`: with the
   * same step in all directions), the direction of the face folded into the fourth number, uv in steps of 4 mm up to 128 m. The shader undoes
   * all that (UNPACK). `bare`: positions alone, for shadows.
   */
  packed(even: boolean, bare = false): { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 } {
    const { box: [x, y, z, ...c], lists, index } = this.lists(even, bare), g = new THREE.BufferGeometry()
    for (const [name, { data, parts, whole }] of Object.entries(lists)) g.setAttribute(name, new THREE.BufferAttribute(data, parts, whole))
    g.setIndex(new THREE.BufferAttribute(this.count < 65536 ? new Uint16Array(index) : index.slice(), 1))
    return { geometry: g, matrix: new THREE.Matrix4().makeScale(x!, y!, z!).setPosition(c[0]!, c[1]!, c[2]!) }
  }
  /** the same as plain lists. box: half sizes, middle; index: a view that the next house overwrites */
  lists(even: boolean, bare = false): { lists: Record<string, { data: Int16Array | Uint8Array; parts: number; whole: boolean }>; index: Uint32Array; box: number[] } {
    const n = this.count, p = this.position, low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < n * 3; i++) { const v = p[i]!, k = i % 3; if (v < low[k]!) low[k] = v; if (v > high[k]!) high[k] = v }
    const c = low.map((v, k) => (n ? (v + high[k]!) / 2 : 0)), e = low.map((v, k) => (n ? Math.max(0.5, (high[k]! - v) / 2) : 1)), s = even ? e.map(() => Math.max(...e)) : e
    const q = new Int16Array(n * 4)
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) q[i * 4 + k] = Math.round(((p[i * 3 + k]! - c[k]!) / s[k]!) * 32767)
      // the ball of directions pressed onto an octahedron and that unfolded into a square, 8 bits a side
      const x = this.normal[i * 4]!, y = this.normal[i * 4 + 1]!, z = this.normal[i * 4 + 2]!, l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1
      let a = x / l, b = z / l
      if (y < 0) { const t = a; a = (1 - Math.abs(b)) * (t < 0 ? -1 : 1); b = (1 - Math.abs(t)) * (b < 0 ? -1 : 1) }
      q[i * 4 + 3] = Math.round((a * 0.5 + 0.5) * 255) * 256 + Math.round((b * 0.5 + 0.5) * 255) - 32768
    }
    const lists: Record<string, { data: Int16Array | Uint8Array; parts: number; whole: boolean }> = { aSpot: { data: q, parts: 4, whole: true } }
    if (!bare) {
      const uv = new Int16Array(n * 2)
      for (let i = 0; i < n * 2; i++) uv[i] = Math.round(Math.max(-1, Math.min(1, this.uv[i]! / 128)) * 32767)
      lists.uv = { data: uv, parts: 2, whole: true }; lists.color = { data: this.color.slice(0, n * 4), parts: 4, whole: true }
      lists.aMat = { data: this.mat.slice(0, n * 4), parts: 4, whole: false }; lists.aExt = { data: this.ext.slice(0, n * 4), parts: 4, whole: true }
    }
    return { lists, index: this.index.subarray(0, this.indices), box: [...s, ...c] }
  }

  /** plain numbers in metres, for the ground, where a centimetre counts */
  geometry(...without: string[]): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), n = this.count, add = (name: string, make: () => THREE.BufferAttribute): void => { if (!without.includes(name)) g.setAttribute(name, make()) }
    add('position', () => new THREE.BufferAttribute(this.position.slice(0, n * 3), 3)); add('normal', () => new THREE.BufferAttribute(this.normal.slice(0, n * 4), 4, true))
    add('uv', () => new THREE.BufferAttribute(this.uv.slice(0, n * 2), 2)); add('color', () => new THREE.BufferAttribute(this.color.slice(0, n * 4), 4, true))
    add('aMat', () => new THREE.BufferAttribute(this.mat.slice(0, n * 4), 4)); add('aExt', () => new THREE.BufferAttribute(this.ext.slice(0, n * 4), 4, true))
    g.setIndex(new THREE.BufferAttribute(this.index.slice(0, this.indices), 1))
    return g
  }
}

/** GLSL for the vertex shader: sets P and N in world space and vUv in metres from what `packed` has written. */
export const UNPACK = /* glsl */ `
  mat3 cBox3 = mat3(modelMatrix); P = (modelMatrix * vec4(aSpot.xyz, 1.)).xyz; vUv = uv * 128.;
  int cFold = int(round(aSpot.w * 32767.)) + 32768; vec2 cO = vec2(float(cFold >> 8), float(cFold & 255)) / 127.5 - 1.;
  N = vec3(cO.x, 1. - abs(cO.x) - abs(cO.y), cO.y);
  if (N.y < 0.) N.xz = (1. - abs(N.zx)) * vec2(N.x < 0. ? -1. : 1., N.z < 0. ? -1. : 1.);
  N = normalize(N);`

/** Once the chip has a mesh for good the page need not keep it. */
export function forget(g: THREE.BufferGeometry): THREE.BufferGeometry {
  // whoever sorts or culls must not look for corners that are gone
  g.boundingSphere ??= new THREE.Sphere(new THREE.Vector3(), 1e5)
  for (const a of [...Object.values(g.attributes), g.index]) if (a instanceof THREE.BufferAttribute) a.onUpload(function (this: THREE.BufferAttribute) { this.array = new (this.array.constructor as Uint8ArrayConstructor)(0) })
  return g
}

/**
 * A wall's own axes: u along the wall (to the right for somebody who stands in front of it), v up, d out of the wall. All shapes of a house
 * are written in these.
 */
export class Frame {
  readonly w: MeshWriter
  ox: number; oz: number; y: number
  readonly tx: number; readonly tz: number; readonly nx: number; readonly nz: number
  constructor(w: MeshWriter, ox: number, oz: number, tx: number, tz: number, y = 0) {
    this.w = w; this.ox = ox; this.oz = oz; this.tx = tx; this.tz = tz; this.nx = -tz; this.nz = tx; this.y = y
  }
  x(u: number, d: number): number { return this.ox + this.tx * u + this.nx * d }
  z(u: number, d: number): number { return this.oz + this.tz * u + this.nz * d }

  /** facing out; `low` and `high` are the dirt at the lower and upper edge */
  front(u0: number, v0: number, u1: number, v1: number, d: number, low = this.w.dirt, high = this.w.dirt): void {
    const { w, y, nx, nz } = this, x0 = this.x(u0, d), z0 = this.z(u0, d), x1 = this.x(u1, d), z1 = this.z(u1, d)
    const i = w.add(x0, y + v0, z0, nx, 0, nz, u0, v0, low)
    w.add(x1, y + v0, z1, nx, 0, nz, u1, v0, low); w.add(x1, y + v1, z1, nx, 0, nz, u1, v1, high); w.add(x0, y + v1, z0, nx, 0, nz, u0, v1, high)
    w.quad(i)
  }
  back(u0: number, v0: number, u1: number, v1: number, d: number): void {
    const { w, y, nx, nz } = this, x0 = this.x(u0, d), z0 = this.z(u0, d), x1 = this.x(u1, d), z1 = this.z(u1, d)
    const i = w.add(x1, y + v0, z1, -nx, 0, -nz, u1, v0)
    w.add(x0, y + v0, z0, -nx, 0, -nz, u0, v0); w.add(x0, y + v1, z0, -nx, 0, -nz, u0, v1); w.add(x1, y + v1, z1, -nx, 0, -nz, u1, v1)
    w.quad(i)
  }
  /** lying, seen from above */
  top(u0: number, u1: number, d0: number, d1: number, v: number, v1 = v): void {
    const { w } = this, l = Math.hypot(d1 - d0, v - v1) || 1, up = (d1 - d0) / l, out = (v - v1) / l
    // v is the height at d0 (at the wall), v1 at d1: awnings and sills slope
    const nx = this.nx * out, nz = this.nz * out
    const i = w.add(this.x(u0, d1), this.y + v1, this.z(u0, d1), nx, up, nz, u0, d1)
    w.add(this.x(u1, d1), this.y + v1, this.z(u1, d1), nx, up, nz, u1, d1)
    w.add(this.x(u1, d0), this.y + v, this.z(u1, d0), nx, up, nz, u1, d0)
    w.add(this.x(u0, d0), this.y + v, this.z(u0, d0), nx, up, nz, u0, d0)
    w.quad(i)
  }
  under(u0: number, u1: number, d0: number, d1: number, v: number): void {
    const { w } = this
    const i = w.add(this.x(u0, d0), this.y + v, this.z(u0, d0), 0, -1, 0, u0, d0)
    w.add(this.x(u1, d0), this.y + v, this.z(u1, d0), 0, -1, 0, u1, d0); w.add(this.x(u1, d1), this.y + v, this.z(u1, d1), 0, -1, 0, u1, d1)
    w.add(this.x(u0, d1), this.y + v, this.z(u0, d1), 0, -1, 0, u0, d1)
    w.quad(i)
  }
  /** facing to larger u */
  right(u: number, d0: number, d1: number, v0: number, v1: number): void {
    const { w, y, tx, tz } = this, x0 = this.x(u, d0), z0 = this.z(u, d0), x1 = this.x(u, d1), z1 = this.z(u, d1)
    const i = w.add(x1, y + v0, z1, tx, 0, tz, d1, v0)
    w.add(x0, y + v0, z0, tx, 0, tz, d0, v0); w.add(x0, y + v1, z0, tx, 0, tz, d0, v1); w.add(x1, y + v1, z1, tx, 0, tz, d1, v1)
    w.quad(i)
  }
  left(u: number, d0: number, d1: number, v0: number, v1: number): void {
    const { w, y, tx, tz } = this, x0 = this.x(u, d0), z0 = this.z(u, d0), x1 = this.x(u, d1), z1 = this.z(u, d1)
    const i = w.add(x0, y + v0, z0, -tx, 0, -tz, d0, v0)
    w.add(x1, y + v0, z1, -tx, 0, -tz, d1, v0); w.add(x1, y + v1, z1, -tx, 0, -tz, d1, v1); w.add(x0, y + v1, z0, -tx, 0, -tz, d0, v1)
    w.quad(i)
  }
  /** a block without its hidden sides (back and underside) */
  box(u0: number, u1: number, v0: number, v1: number, d0: number, d1: number): void {
    this.front(u0, v0, u1, v1, d1); this.top(u0, u1, d0, d1, v1); this.left(u0, d0, d1, v0, v1); this.right(u1, d0, d1, v0, v1)
  }
  /** a block seen from all sides but below */
  block(u0: number, u1: number, v0: number, v1: number, d0: number, d1: number): void {
    this.box(u0, u1, v0, v1, d0, d1); this.back(u0, v0, u1, v1, d0)
  }
  /** a piece of wall with a hole; rain dirt hangs under the lower edge of the hole */
  ring(u0: number, v0: number, u1: number, v1: number, a0: number, b0: number, a1: number, b1: number, d: number, dirt = 0.8, high = 0): void {
    const { w, y, nx, nz } = this
    const p = (u: number, v: number, k: number) => w.add(this.x(u, d), y + v, this.z(u, d), nx, 0, nz, u, v, k)
    const i = p(u0, v0, 0.05); p(u1, v0, 0.05); p(u1, v1, high); p(u0, v1, high)
    p(a0, b0, dirt); p(a1, b0, dirt); p(a1, b1, high); p(a0, b1, high)
    for (let k = 0; k < 4; k++) { const n = (k + 1) & 3; w.tri(i + k, i + n, i + 4 + n); w.tri(i + k, i + 4 + n, i + 4 + k) }
  }
}
