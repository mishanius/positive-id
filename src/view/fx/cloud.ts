/**
 * One cloud of dust, smoke or fire. Puffs move by simple physics (the push of the blast, the brake of the air, heat that rises, wind) and
 * are poured into a small grid. Sunlight and skylight are then carried through the grid, so that the cloud has a bright and a dark side.
 */
import * as THREE from 'three'

export const GRID = 40
/** size of the picture of its shadow */
export const SHADE = 48
const MOST = 640
/** what is known of a puff */
const X = 0, Y = 1, Z = 2, VX = 3, VY = 4, VZ = 5, R = 6, GROW = 7, MASS = 8, HEAT = 9, AGE = 10, LIFE = 11, DRAG = 12, LIFT = 13, COOL = 14, SOOT = 15, F = 16

/** `dust`: what runs along the ground after a hit, and the spikes of earth. It is a cloud of its own, because it is wide and flat: the column keeps the fine grid for itself */
export type CloudKind = 'blast' | 'wall' | 'fire' | 'dust' | 'fall'

export class Cloud {
  age = 0
  alive = false
  /** the grid holds this cloud and no longer the one before it */
  filled = false
  kind: CloudKind = 'blast'
  readonly texture: THREE.Data3DTexture
  /** the box around the cloud */
  readonly min = new THREE.Vector3()
  readonly size = new THREE.Vector3(1, 1, 1)
  /** the grid holds: density, sunlight, skylight, and what it is made of: 0 pale dust .. 0.5 black smoke .. 1 fire. Density is stored from 0 to this */
  peak = 1
  /** shadow: how much sun comes through, seen from the sun; centre and half size in the light's view */
  readonly shade = new Uint8Array(SHADE * SHADE)
  readonly shadeBox = new THREE.Vector4(0, 0, 1, 1)
  /** the hottest puff, 0..1 */
  hottest = 0
  /** for `fire`: how hard it burns, 0..1, and where */
  burn = 0
  readonly source = new THREE.Vector3()
  /** a wall that was hit: the cloud rolls along it and not through it */
  private readonly off = new THREE.Vector3()

  private readonly p = new Float32Array(MOST * F)
  private count = 0
  private readonly data = new Uint8Array(GRID ** 3 * 4)
  private readonly density = new Float32Array(GRID ** 3)
  private readonly heat = new Float32Array(GRID ** 3)
  private readonly sun = new Float32Array(GRID ** 3)
  /** sunlight behind each cell */
  private readonly passed = new Float32Array(GRID ** 3)
  private readonly depth = new Float32Array(SHADE * SHADE)
  private due = 0
  private seed = 1
  private spawn = 0
  private smoulder = 0
  private readonly lowest = new THREE.Vector3()
  private readonly highest = new THREE.Vector3()

  constructor() {
    const t = (this.texture = new THREE.Data3DTexture(this.data, GRID, GRID, GRID))
    t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true
  }

  private rnd(): number { this.seed = (this.seed * 48271) % 2147483647; return this.seed / 2147483647 }

  private puff(x: number, y: number, z: number, vx: number, vy: number, vz: number, r: number, grow: number, mass: number, heat: number, life: number, drag: number, lift: number, cool: number, soot: number): void {
    // when all places are taken the oldest faint one makes room
    let i = this.count
    if (i >= MOST) { let best = 0; for (let k = 0, w = -1; k < MOST; k++) { const a = this.p[k * F + AGE]! / this.p[k * F + LIFE]!; if (a > w) { w = a; best = k } } i = best } else this.count++
    this.p.set([x, y, z, vx, vy, vz, r, grow, mass, heat, 0, life, drag, lift, cool, soot], i * F)
  }

  start(kind: CloudKind, at: THREE.Vector3, normal: THREE.Vector3, seed: number): void {
    this.kind = kind; this.age = 0; this.alive = true; this.filled = false; this.count = 0; this.due = 0; this.spawn = 0; this.smoulder = 0; this.seed = 1 + Math.floor(Math.abs(seed) * 1e6) % 2147483000
    this.source.copy(at); this.burn = kind === 'fire' ? 1 : 0
    // `fall`: whoever starts it puts the dust where the walls are (shaken)
    if (kind === 'fire' || kind === 'fall') return
    const n = normal, r = () => this.rnd(), wall = kind === 'wall'
    this.off.set(wall ? n.x : 0, 0, wall ? n.z : 0).normalize()
    const dir = (spread: number): [number, number, number] => {
      // a direction around the normal of what was hit
      const a = r() * 6.2832, c = 1 - r() * spread, s = Math.sqrt(Math.max(0, 1 - c * c)), side = Math.abs(n.y) > 0.7 ? [1, 0, 0] : [0, 1, 0]
      const ux = side[1]! * n.z - side[2]! * n.y, uy = side[2]! * n.x - side[0]! * n.z, uz = side[0]! * n.y - side[1]! * n.x, l = Math.hypot(ux, uy, uz) || 1, u = [ux / l, uy / l, uz / l]
      const v = [n.y * u[2]! - n.z * u[1]!, n.z * u[0]! - n.x * u[2]!, n.x * u[1]! - n.y * u[0]!], ca = Math.cos(a) * s, sa = Math.sin(a) * s
      return [n.x * c + u[0]! * ca + v[0]! * sa, n.y * c + u[1]! * ca + v[1]! * sa, n.z * c + u[2]! * ca + v[2]! * sa]
    }
    if (kind === 'dust') {
      // farthest in two directions, as along a street, and low
      const street = r() * 3.1416
      for (let i = 0; i < 150; i++) {
        const a = (i + r()) / 150 * 6.2832, along = Math.cos(a - street) ** 4, v = (6 + 15 * Math.sqrt(r())) * (0.75 + 0.75 * along)
        this.puff(at.x + Math.cos(a) * 1.5, at.y + 0.25 + r() * 0.4, at.z + Math.sin(a) * 1.5, Math.cos(a) * v, 0.6 + 6 * r() * r() * Math.max(0.15, 1 - v / 24), Math.sin(a) * v, 0.5 + r() * 0.6, 0.34 + r() * 0.46, 6 + r() * 6, 0, 5 + r() * 7, 1.5 + r() * 0.8, 0, 1, 0.06 + r() * 0.2 + 0.75 * Math.max(0, 1 - v / 15))
      }
      // the front of it: fast, thin and soon gone
      for (let i = 0; i < 90; i++) {
        const a = (i + r()) / 90 * 6.2832, along = Math.cos(a - street) ** 4, v = (17 + 15 * r()) * (0.8 + 0.4 * along)
        this.puff(at.x + Math.cos(a) * 1.5, at.y + 0.3 + r() * 0.3, at.z + Math.sin(a) * 1.5, Math.cos(a) * v, 0.5 + r() * 2, Math.sin(a) * v, 0.6 + r() * 0.5, 0.9 + r() * 0.8, 6 + r() * 5, 0, 1.4 + r() * 2.2, 2 + r() * 0.5, 0, 1, 0.05 + r() * 0.12)
      }
      this.spikes(at, dir)
      return
    }
    if (wall) this.spikes(at, dir)
    // the ball of fire: it breaks out in a few lobes, never evenly, and turns to black smoke
    const lobe = [r() * 6.3, r() * 6.3, 2 + Math.floor(r() * 2)]
    for (let i = 0; i < 84; i++) {
      const [x, y, z] = dir(1), k = 0.35 + 1.25 * Math.abs(Math.sin(lobe[2]! * Math.atan2(z, x) + lobe[0]!) * Math.cos(3.7 * y + lobe[1]!)), v = (7 + 32 * Math.sqrt(r())) * k, dust = i % 5 > 2
      this.puff(at.x + n.x * 0.6, at.y + n.y * 0.6 + 0.2, at.z + n.z * 0.6, x * v, y * v, z * v, 0.8 + r() * 0.7, 0.26 + r() * 0.24, 24 + r() * 20, dust ? 0.3 : 0.8 + r() * 0.2, 22 + r() * 16, 4.3 + r() * 2, 3.4, 1.15 + r() * 1.6, dust ? 0.6 : 0.95)
    }
    // the slow heavy dust that makes the column: lumps of unequal size, one of them black, all darker where they come out of the ground; the wind tears the side away from it
    const lumps = Array.from({ length: 6 }, (_, k) => { const [x, y, z] = dir(0.95); return { x, y, z, v: 0.5 + 1.1 * r(), mass: 0.45 + 1.1 * r(), soot: k === 0 ? 0.8 : 0.32 + 0.24 * r() } })
    for (let i = 0; i < 90; i++) {
      const l = lumps[i % 6]!, [x, y, z] = dir(0.9), v = (4 + 12 * r()) * l.v, X = x * 0.5 + l.x * 0.7, Y = y * 0.5 + l.y * 0.7, Z = z * 0.5 + l.z * 0.7, lee = Math.max(0, Math.min(1, X * 0.93 + Z * 0.38 + 0.25)), low = r() * r()
      this.puff(at.x + X * r() * 2, at.y + 0.5 + Y * r() * 2, at.z + Z * r() * 2, X * v * (0.75 + 0.45 * lee), Y * v + (wall ? 3 + 8 * r() : 4 + 16 * (1 - low)), Z * v * (0.75 + 0.45 * lee), 0.9 + r() * (1.2 - 0.5 * lee), 0.18 + r() * 0.24, (32 + r() * 30) * l.mass * (1 - 0.6 * lee), 0.26 * r(), 26 + r() * 20, 1.25 + r() * 0.5, 4.4, 1.3, Math.min(0.97, l.soot + 0.5 * low))
    }
  }

  /** dust that the shock has shaken off a wall: from (x0, z0) to (x1, z1), up to `top`; (nx, nz) points away from the house */
  shaken(x0: number, z0: number, x1: number, z1: number, top: number, nx: number, nz: number): void {
    const r = () => this.rnd(), n = Math.min(50, Math.round(Math.hypot(x1 - x0, z1 - z0) * top * 0.22))
    for (let i = 0; i < n; i++) {
      const k = r(), y = top * Math.sqrt(r()), out = 0.3 + r() * 0.5, v = 0.5 + 1.6 * r()
      this.puff(x0 + (x1 - x0) * k + nx * out, y, z0 + (z1 - z0) * k + nz * out, nx * v, 0.3 - 1.4 * r(), nz * v, 0.45 + r() * 0.5, 0.35 + r() * 0.3, 1.1 + r() * 1.7, 0, 2.2 + r() * 3, 0.9, -1.1, 1, 0.03 + r() * 0.08)
    }
  }

  /** earth and broken asphalt, thrown far */
  private spikes(at: THREE.Vector3, dir: (spread: number) => [number, number, number]): void {
    const r = () => this.rnd()
    for (let j = 0; j < 30; j++) { const [x, y, z] = dir(0.8), v = 17 + 34 * r() * r(), dark = 0.35 + 0.5 * r(); for (let k = 0; k < 7; k++) { const f = 0.22 + 0.78 * (k + r()) / 7; this.puff(at.x, at.y + 0.2, at.z, x * v * f, y * v * f, z * v * f, 0.26 + 0.09 * k, 0.45 + r() * 0.5, 0.8 + r() * 1.1, 0.42 * r(), 2 + r() * 3, 2.3 + r() * 0.8, -5, 6, dark) } }
  }

  /** `turn`: the light's right, up and towards-the-sun; `may`: there is time to fill the grid now. True when that was done */
  step(dt: number, wind: THREE.Vector3, turn: THREE.Matrix3, floor: number, may: boolean): boolean {
    if (!this.alive) return false
    this.age += dt
    const p = this.p, t = this.age
    if (this.kind === 'fire' && this.burn > 0.02) {
      this.spawn += dt * (18 + 20 * this.burn)
      for (; this.spawn > 1; this.spawn--) {
        const a = this.rnd() * 6.2832, l = this.rnd() * 1.3, s = this.source, k = 0.5 + 0.5 * this.burn
        this.puff(s.x + Math.cos(a) * l * 0.8, s.y + 0.6 + this.rnd() * 0.5, s.z + Math.sin(a) * l, 0, 1.6 + this.rnd() * 1.6, 0, 0.5 * k + this.rnd() * 0.3, 0.36 + this.rnd() * 0.24, 0.6 + 0.7 * k * this.rnd(), k * (0.8 + 0.2 * this.rnd()), 9 + this.rnd() * 8, 0.8, 5.2, 0.72 + this.rnd() * 0.45, 1)
      }
    }
    // what was torn up burns for a few seconds more, and smokes for much longer: the column stands on the crater and leans with the wind
    if ((this.kind === 'blast' || this.kind === 'wall') && t < 17) {
      const s = this.source, put = (what: 'flame' | 'smoke') => {
        const a = this.rnd() * 6.2832, l = 1.4 * this.rnd(), x = s.x + Math.cos(a) * l + this.off.x, z = s.z + Math.sin(a) * l + this.off.z
        if (what === 'flame') this.puff(x, s.y + 0.3, z, 0, 1.2 + this.rnd() * 1.6, 0, 0.32 + this.rnd() * 0.25, 0.5 + this.rnd() * 0.3, 0.5 + 0.6 * this.rnd(), 0.75 + 0.25 * this.rnd(), 1.4 + this.rnd() * 1.4, 1, 5, 1 + this.rnd() * 0.6, 1)
        else this.puff(x, s.y + 0.6, z, 0, 3.6 + this.rnd() * 2.4, 0, 0.7 + this.rnd() * 0.5, 0.4 + this.rnd() * 0.26, 10 + this.rnd() * 11, 0.16, 9 + this.rnd() * 7, 0.5 + this.rnd() * 0.25, 7.5, 0.35, 0.42 + 0.4 * Math.exp(-t * 0.25) + this.rnd() * 0.15)
      }
      if (t < 5) for (this.spawn += dt * 20 * (1 - t / 5); this.spawn > 1; this.spawn--) put('flame')
      for (this.smoulder += dt * 9 * (1 - t / 17); this.smoulder > 1; this.smoulder--) put('smoke')
    }
    this.hottest = 0
    this.lowest.set(1e9, 1e9, 1e9); this.highest.set(-1e9, -1e9, -1e9)
    for (let i = 0; i < this.count; i++) {
      const o = i * F, age = (p[o + AGE]! += dt)
      if (age > p[o + LIFE]!) { this.count--; p.copyWithin(o, this.count * F, (this.count + 1) * F); i--; continue }
      const k = Math.exp(-p[o + DRAG]! * dt), h = p[o + HEAT]!, high = Math.max(p[o + Y]! - floor, 0), blow = this.kind === 'fire' ? Math.min(high * 0.055 + 0.06, 1) : Math.min(high * 0.085 + 0.12, 1.1)
      // the air carries it along: wind that grows with height, and slow whirls
      const px = p[o + X]!, py = p[o + Y]!, pz = p[o + Z]!, w = Math.min(age * 0.8, 1) * (0.5 + 0.09 * high)
      const cx = Math.sin(py * 0.31 + t * 0.7 + i) + Math.sin(pz * 0.23 - t * 0.5), cy = Math.sin(px * 0.27 + t * 0.6 + i * 1.3), cz = Math.sin(px * 0.29 - t * 0.55) + Math.sin(py * 0.25 + i * 0.7)
      p[o + VX] = (p[o + VX]! - wind.x * blow - cx * w) * k + wind.x * blow + cx * w
      p[o + VY] = (p[o + VY]! - cy * w * 0.4) * k + cy * w * 0.4 + p[o + LIFT]! * (p[o + LIFT]! > 0 ? h + 0.22 * Math.exp(-age * 0.12) : 1) * dt
      p[o + VZ] = (p[o + VZ]! - wind.z * blow - cz * w) * k + wind.z * blow + cz * w
      p[o + X] = px + p[o + VX]! * dt; p[o + Z] = pz + p[o + VZ]! * dt
      p[o + Y] = Math.max(py + p[o + VY]! * dt, floor + p[o + R]! * 0.3)
      if (this.kind === 'wall') {
        const w = this.off, s = this.source, d = p[o + R]! * 0.62 - (p[o + X]! - s.x) * w.x - (p[o + Z]! - s.z) * w.z
        if (d > 0) {
          p[o + X] = p[o + X]! + w.x * d; p[o + Z] = p[o + Z]! + w.z * d
          const into = Math.min(p[o + VX]! * w.x + p[o + VZ]! * w.z, 0)
          p[o + VX] = p[o + VX]! - w.x * into; p[o + VZ] = p[o + VZ]! - w.z * into
        }
      }
      p[o + R] = p[o + R]! + (p[o + GROW]! + 5.5 * Math.exp(-age * 6) * (p[o + MASS]! > 5 ? 1 : 0.2)) * dt
      p[o + HEAT] = h * Math.exp(-p[o + COOL]! * dt)
      if (this.kind !== 'fire') p[o + SOOT] = p[o + SOOT]! * Math.exp(-dt * 0.07)
      this.hottest = Math.max(this.hottest, p[o + HEAT]!)
      const r = p[o + R]!
      this.lowest.x = Math.min(this.lowest.x, p[o + X]! - r); this.lowest.y = Math.min(this.lowest.y, p[o + Y]! - r); this.lowest.z = Math.min(this.lowest.z, p[o + Z]! - r)
      this.highest.x = Math.max(this.highest.x, p[o + X]! + r); this.highest.y = Math.max(this.highest.y, p[o + Y]! + r); this.highest.z = Math.max(this.highest.z, p[o + Z]! + r)
    }
    if (this.count === 0) { if (this.kind !== 'fire' || this.burn <= 0.02) this.alive = false; return false }
    this.due -= dt
    if (this.due > 0 || !may) return false
    // a young cloud changes fast, an old one hardly
    this.due = this.kind === 'fire' ? 0.05 : this.kind === 'dust' || this.kind === 'fall' ? (t < 0.6 ? 0.03 : 0.08) : t < 1.5 ? 0 : t < 8 ? 0.04 : 0.09
    this.pour(turn, floor)
    return true
  }

  private pour(turn: THREE.Matrix3, floor: number): void {
    this.filled = true
    const p = this.p, G = GRID, d = this.density, h = this.heat
    this.lowest.y = Math.max(this.lowest.y, floor - 0.2)
    this.min.copy(this.lowest).addScalar(-0.3); this.size.copy(this.highest).sub(this.min).addScalar(0.3)
    const sx = this.size.x / G, sy = this.size.y / G, sz = this.size.z / G, least = Math.max(sx, sy, sz) * 1.05
    d.fill(0); h.fill(0)
    for (let i = 0; i < this.count; i++) {
      const o = i * F, r = Math.max(p[o + R]!, least), left = 1 - p[o + AGE]! / p[o + LIFE]!, m = (p[o + MASS]! * Math.min(left * 1.8, 1) * Math.min(p[o + AGE]! * 30, 1)) / (r * r * r), hot = 0.5 * p[o + SOOT]! + 0.5 * p[o + HEAT]!
      const x = (p[o + X]! - this.min.x) / sx - 0.5, y = (p[o + Y]! - this.min.y) / sy - 0.5, z = (p[o + Z]! - this.min.z) / sz - 0.5, rx = r / sx, ry = r / sy, rz = r / sz
      const x0 = Math.max(0, Math.ceil(x - rx)), x1 = Math.min(G - 1, Math.floor(x + rx)), y0 = Math.max(0, Math.ceil(y - ry)), y1 = Math.min(G - 1, Math.floor(y + ry)), z0 = Math.max(0, Math.ceil(z - rz)), z1 = Math.min(G - 1, Math.floor(z + rz))
      for (let c = z0; c <= z1; c++) { const ez = ((c - z) / rz) ** 2; for (let b = y0; b <= y1; b++) { const ey = ez + ((b - y) / ry) ** 2; if (ey >= 1) continue; const row = (c * G + b) * G; for (let a = x0; a <= x1; a++) { const e = ey + ((a - x) / rx) ** 2; if (e < 1) { const w = m * (1 - e) * (1 - e); d[row + a]! += w; h[row + a]! += w * hot } } } }
    }
    // a small flame can be a hundred times denser than the smoke around it: measured against it, the smoke would count as nothing
    let peak = 0.02, sum = 0, filled = 0
    for (let i = 0; i < d.length; i++) { const v = d[i]!; if (v > 0.01) { sum += v; filled++; if (v > peak) peak = v } }
    this.peak = peak = Math.min(peak, Math.max(0.05, (7 * sum) / Math.max(filled, 1)))

    // light is thrown on from grain to grain, so it reaches much deeper than the eye: only a part of the thickness counts
    // sunlight, plane by plane away from the sun, along the axis on which the sun stands highest
    const e = turn.elements, s = [e[2]!, e[5]!, e[8]!], cell = [sx, sy, sz], step = [1, G, G * G]
    const m = Math.abs(s[1]!) >= Math.abs(s[0]!) && Math.abs(s[1]!) >= Math.abs(s[2]!) ? 1 : Math.abs(s[0]!) > Math.abs(s[2]!) ? 0 : 2, a = (m + 1) % 3, b = (m + 2) % 3
    const way = cell[m]! / Math.abs(s[m]!), da = (s[a]! * way) / cell[a]!, db = (s[b]! * way) / cell[b]!, from = s[m]! > 0 ? G - 1 : 0, to = s[m]! > 0 ? -1 : 1, light = this.sun, passed = this.passed, thick = this.thickness * way * (this.kind === 'fire' ? 0.3 : 0.42)
    for (let k = 0; k < G; k++) {
      const plane = from + to * k
      for (let v = 0; v < G; v++) for (let u = 0; u < G; u++) {
        const i = plane * step[m]! + u * step[a]! + v * step[b]!
        let t = 1
        if (k > 0) {
          const pu = u + da, pv = v + db, fu = Math.floor(pu), fv = Math.floor(pv), qu = pu - fu, qv = pv - fv, up = (plane - to) * step[m]!
          const at = (x: number, y: number) => (x < 0 || y < 0 || x >= G || y >= G ? 1 : passed[up + x * step[a]! + y * step[b]!]!)
          t = (at(fu, fv) * (1 - qu) + at(fu + 1, fv) * qu) * (1 - qv) + (at(fu, fv + 1) * (1 - qu) + at(fu + 1, fv + 1) * qu) * qv
        }
        light[i] = t
        passed[i] = t * Math.exp(-thick * d[i]!)
      }
    }
    // light of the sky comes down from above and is lost slower
    const out = this.data, k = this.thickness * sy * 0.11
    for (let z = 0; z < G; z++) for (let x = 0; x < G; x++) {
      let sky = 1
      for (let y = G - 1; y >= 0; y--) {
        const i = (z * G + y) * G + x, q = i * 4, v = d[i]!
        out[q] = 255 * Math.min(1, Math.sqrt(v / peak)); out[q + 1] = 255 * light[i]!; out[q + 2] = 255 * sky; out[q + 3] = v > 0 ? 255 * Math.min(1, h[i]! / v) : 0
        sky *= Math.exp(-k * v)
      }
    }
    this.texture.needsUpdate = true
    this.shadow(turn)
  }

  /** light lost in one metre of density 1 */
  get thickness(): number { return this.kind === 'fire' ? 1.7 : 0.5 }

  private shadow(turn: THREE.Matrix3): void {
    const e = turn.elements, p = this.p, S = SHADE, D = this.depth
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9
    const at = (o: number, r: number) => e[r]! * p[o + X]! + e[r + 3]! * p[o + Y]! + e[r + 6]! * p[o + Z]!
    for (let i = 0; i < this.count; i++) { const o = i * F, u = at(o, 0), v = at(o, 1), r = p[o + R]!; u0 = Math.min(u0, u - r); u1 = Math.max(u1, u + r); v0 = Math.min(v0, v - r); v1 = Math.max(v1, v + r) }
    this.shadeBox.set((u0 + u1) / 2, (v0 + v1) / 2, (u1 - u0) / 2 + 0.5, (v1 - v0) / 2 + 0.5)
    const b = this.shadeBox, cu = (2 * b.z) / S, cv = (2 * b.w) / S
    D.fill(0)
    for (let i = 0; i < this.count; i++) {
      const o = i * F, r = Math.max(p[o + R]! * 1.3, cu * 2, cv * 2), left = 1 - p[o + AGE]! / p[o + LIFE]!, m = (p[o + MASS]! * Math.min(left * 1.8, 1) * Math.min(r, 1.6) * 0.62) / (r * r), u = (at(o, 0) - b.x + b.z) / cu - 0.5, v = (at(o, 1) - b.y + b.w) / cv - 0.5
      for (let y = Math.max(0, Math.ceil(v - r / cv)); y <= Math.min(S - 1, v + r / cv); y++) for (let x = Math.max(0, Math.ceil(u - r / cu)); x <= Math.min(S - 1, u + r / cu); x++) {
        const q = 1 - (((x - u) * cu) ** 2 + ((y - v) * cv) ** 2) / (r * r); if (q > 0) D[y * S + x]! += m * q * q * 1.07
      }
    }
    const k = this.thickness * (this.kind === 'dust' || this.kind === 'fall' ? 0.4 : 1.1)
    for (let i = 0; i < D.length; i++) this.shade[i] = 255 * (0.08 + 0.92 * Math.exp(-k * D[i]!))
  }
}
