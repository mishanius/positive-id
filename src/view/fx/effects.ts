/** Turns what happens in the game into what is seen: missile, flash, blast, dust, fire, scorched ground, and the laser's spot. */
import * as THREE from 'three'
import type { FrameState } from '../../contracts.ts'
import { MARKS, SMOKES, type Join } from '../join.ts'
import { shared } from '../surface.ts'
import { Cloud, SHADE } from './cloud.ts'
import { Debris } from './debris.ts'
import { Volumes } from './volumes.ts'

const at = new THREE.Vector3(), normal = new THREE.Vector3()

export class Effects {
  /** solid things: they are drawn with the city */
  readonly object: THREE.Object3D
  /** 0..1: how far the flash blinds the thermal camera */
  blind = 0
  /** seconds since the last hit */
  since = 1e3
  readonly wind = new THREE.Vector3(2.7, 0, 1.1)
  private readonly debris = new Debris()
  private readonly clouds = Array.from({ length: SMOKES }, () => new Cloud())
  readonly volumes = new Volumes()
  private readonly drawn: Cloud[] = []
  private readonly fires = new Map<number, Cloud>()
  /** wrecks that still roll */
  private readonly rolling = new Set<number>()
  private marks = 0
  private turn = 0
  private seed = 99

  constructor(private readonly join: Join) { this.object = this.debris.object }

  private readonly rnd = () => ((this.seed = (this.seed * 48271) % 2147483647) / 2147483647)
  size(width: number, height: number): void { this.volumes.size(width, height) }

  /** anything at all for the picture-wide steps to do? */
  get busy(): boolean { return this.marks > 0 || this.volumes.trails.busy || this.join.uniforms.uLaser.value > 0 || this.clouds.some((c) => c.alive) }

  /** a new mission begins on clean streets */
  clear(): void {
    const u = this.join.uniforms
    this.marks = 0; u.uMarks.value = 0; u.uFlash.value = 0; u.uLaser.value = 0; this.blind = 0; this.since = 1e3
    for (const c of this.clouds) c.alive = false
    for (const b of u.uSmokeBox.value) b.set(0, 0, 1e-3, 1e-3)
    for (const f of u.uFire.value) f.w = 0
    this.fires.clear(); this.rolling.clear(); this.debris.clear(); this.volumes.trails.clear()
  }

  /** outlines (x0, z0, x1, z1 …) and heights of the houses: the shock shakes dust off the walls near by */
  know(houses: { p: number[]; h: number }[]): void { this.houses = houses }
  private houses: { p: number[]; h: number }[] = []
  private shake(x: number, z: number): void {
    const walls: [far: number, ...numbers: [number, number, number, number, number, number, number]][] = []
    for (const { p, h } of this.houses) {
      if (Math.hypot(p[0]! - x, p[1]! - z) > 90) continue
      let turn = 0
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) turn += p[j]! * p[i + 1]! - p[i]! * p[j + 1]!
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        const ax = p[j]!, az = p[j + 1]!, dx = p[i]! - ax, dz = p[i + 1]! - az, l = Math.hypot(dx, dz)
        if (l < 1) continue
        const k = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (l * l), 0, 1), far = Math.hypot(ax + dx * k - x, az + dz * k - z), side = turn > 0 ? 1 : -1, nx = (dz / l) * side, nz = (-dx / l) * side
        // only what faces the hit, and eight metres to each side of the nearest point
        if (far > 24 || (x - ax) * nx + (z - az) * nz < 0.5) continue
        const a = Math.max(k - 8 / l, 0), b = Math.min(k + 8 / l, 1)
        walls.push([far, ax + dx * a, az + dz * a, ax + dx * b, az + dz * b, Math.min(h, 15) * (1 - far / 30), nx, nz])
      }
    }
    if (!walls.length) return
    const cloud = this.free(); cloud.start('fall', at, normal, this.rnd())
    for (const [, ...wall] of walls.sort((a, b) => a[0] - b[0]).slice(0, 4)) cloud.shaken(...wall)
  }

  /** burnt ground; `age`: in its first second and a half a ring of dust runs over the ground */
  private scorch(at: THREE.Vector3, up: THREE.Vector3, size: number, age: number): void {
    const u = this.join.uniforms, k = this.marks % MARKS
    u.uMark.value[k]!.set(at.x, at.y, at.z, size); u.uMarkUp.value[k]!.set(up.x, up.y, up.z, age)
    this.marks++; u.uMarks.value = Math.min(this.marks, MARKS)
  }

  private free(): Cloud {
    // nothing free: the oldest smoke has to go, a fire last
    let best = this.clouds[0]!, worst = -1
    for (const c of this.clouds) { if (!c.alive) return c; const k = c.age * (c.kind === 'fire' ? 0.4 : 1); if (k > worst) { worst = k; best = c } }
    return best
  }

  update(frame: FrameState, dt: number): void {
    const u = this.join.uniforms
    for (const e of frame.events) {
      if (e.type === 'impact') {
        at.set(e.x, e.y, e.z); normal.set(e.nx, e.ny, e.nz).normalize()
        const wall = normal.y < 0.6
        this.free().start(wall ? 'wall' : 'blast', at, normal, this.rnd())
        if (!wall) this.free().start('dust', at, normal, this.rnd())
        this.shake(e.x + normal.x * 2, e.z + normal.z * 2)
        this.debris.burst(at, normal, e.surface === 'ground', this.rnd, (from, vx, vy, vz, size, floor, seed) => this.volumes.trails.add(from, vx, vy, vz, size, floor, seed))
        this.scorch(at, normal, wall ? 2.4 : 3.1, 0)
        u.uBurst.value.copy(at).addScaledVector(normal, 1.2); this.since = 0
      } else if (e.type === 'wreck') {
        const t = frame.traffic, i = e.vehicle, c = this.free()
        c.start('fire', at.set(t.x[i] ?? 0, t.y[i] ?? 0, t.z[i] ?? 0), normal.set(0, 1, 0), this.rnd())
        this.fires.set(i, c)
      }
    }
    this.since += dt
    for (let i = 0; i < u.uMarks.value; i++) u.uMarkUp.value[i]!.w += dt
    // filling a grid is the only real work here: two clouds a picture, in turns. At the moment of a hit one, the column first: the flash must not wait
    let filled = 0
    this.turn++
    const most = this.since < 0.12 ? 1 : 2, turns = this.clouds.map((_, i) => this.clouds[(i + this.turn) % SMOKES]!)
    if (most === 1) turns.sort((a, b) => Number(a.filled) - Number(b.filled) || Number(b.kind === 'blast') - Number(a.kind === 'blast'))
    for (const c of turns) {
      if (c.kind === 'fire') c.burn = c.age < 50 ? 1 : Math.max(0, 1 - (c.age - 50) / 40)
      if (c.step(dt, this.wind, shared.sfShadowAxes.value, c.kind === 'wall' ? 0 : c.source.y, filled < most)) filled++
    }
    const t = frame.traffic
    for (const [i, c] of this.fires) {
      if (!c.alive || c.kind !== 'fire') { this.fires.delete(i); this.rolling.delete(i); continue }
      c.source.set(t.x[i] ?? c.source.x, t.y[i] ?? c.source.y, t.z[i] ?? c.source.z)
      // where it has come to a stand the street burns too
      if (t.speed[i]! > 0.1) this.rolling.add(i); else if (this.rolling.delete(i)) this.scorch(c.source, normal.set(0, 1, 0), 2.6, 2)
    }
    this.clouds.forEach((c, i) => {
      const b = u.uSmokeBox.value[i]!
      if (c.alive) { b.copy(c.shadeBox); this.join.smoke.image.data!.set(c.shade, i * SHADE * SHADE) } else b.set(0, 0, 1e-3, 1e-3)
    })
    if (this.clouds.some((c) => c.alive)) this.join.smoke.needsUpdate = true
    this.clouds.forEach((c, i) => { u.uFire.value[i]!.set(c.source.x, c.source.y + 1.6, c.source.z, !c.alive ? 0 : c.kind === 'fire' ? c.burn : c.age < 1.2 ? 6 * c.hottest ** 2 : 0) })
    this.clouds.forEach((c, i) => { u.uFoot.value[i]!.set(c.source.x, c.source.y, c.source.z, !c.alive || c.kind === 'dust' || c.kind === 'fall' ? 0 : 0.55 * Math.min(c.age * 1.5, 1) * Math.exp(-Math.max(c.age - 12, 0) / 9)) })
    const sh = shared.sfSh.value, sun = shared.sfSunColor.value
    u.uLight.value = Math.max(sh[0]!.y + sh[1]!.y + 0.5 * sun.y * Math.max(shared.sfSunDir.value.y, 0), 2e-4)
    this.debris.step(dt, frame.missile)

    const s = this.since
    // white for two pictures, then a glow that dies away while the ball of fire turns to smoke
    u.uFlash.value = s < 0.5 ? 26 * Math.exp(-s * 24) : 0
    this.blind = s < 0.05 ? 0.9 : s < 0.6 ? Math.exp(-(s - 0.05) * 24) * 0.7 : 0
    const l = frame.laser
    u.uSpot.value.set(l.x, l.y, l.z); u.uLaser.value = l.on ? 0.65 + 0.35 * Math.sin(frame.time * 61) * Math.sin(frame.time * 97) : 0
  }

  /** before the join, which lays the clouds over the picture */
  draw(renderer: THREE.WebGLRenderer, depth: THREE.Texture, camera: THREE.PerspectiveCamera, thermal: boolean): void {
    this.drawn.length = 0
    for (const c of this.clouds) if (c.alive && c.filled && c.age > 0.012) this.drawn.push(c)
    const u = this.join.uniforms
    u.uCloudy.value = this.drawn.length || this.volumes.trails.busy ? 1 : 0
    if (!u.uCloudy.value) return
    u.tCloud.value = this.volumes.draw(renderer, this.drawn, depth, camera, this.wind, thermal); u.uWindow.value.copy(this.volumes.window); u.uPart.value.copy(this.volumes.part)
  }
}
