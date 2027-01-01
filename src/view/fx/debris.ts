/** Solid things of a hit: lumps that fly and stay lying, the torn-up rim of the crater, and the missile on its last metres. */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { MissileState } from '../../contracts.ts'
import { shared, surfaceMaterial } from '../surface.ts'
import { SLOW } from './trails.ts'

const MOST = 480, EACH = 120, HOLES = 8
/** so many of the pieces are large and leave a trail */
const LARGE = 8
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), E = new THREE.Euler(), Z = new THREE.Vector3(0, 0, 1)

function withShadow(mesh: THREE.Mesh, made: ReturnType<typeof surfaceMaterial>): void { mesh.material = made.material; mesh.customDepthMaterial = made.depth; mesh.castShadow = true; mesh.frustumCulled = false }

export class Debris {
  readonly object = new THREE.Group()
  private readonly lumps: THREE.InstancedMesh
  /** moment of birth, heat at birth, seconds in which it cools, brightness */
  private readonly about: THREE.InstancedBufferAttribute
  /** place, speed, turn, turning, size, floor */
  private readonly m = new Float32Array(MOST * 14)
  private next = 0
  private moving = 0
  private readonly holes: THREE.Mesh[] = []
  private hole = 0
  private readonly missile = new THREE.Group()

  constructor() {
    const lump = new THREE.IcosahedronGeometry(0.5, 1), at = lump.attributes.position!
    for (let i = 0; i < at.count; i++) { P.fromBufferAttribute(at, i); const k = 0.72 + 0.5 * Math.abs(Math.sin(P.x * 9.1 + P.y * 7.3) * Math.cos(P.z * 8.7 - P.y * 3.1)); at.setXYZ(i, P.x * k, P.y * k * 0.62, P.z * k * 0.86) }
    lump.computeVertexNormals()
    this.about = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4)
    lump.setAttribute('about', this.about)
    const stone = surfaceMaterial({
      name: 'lump', instanced: true, vertexHead: 'attribute vec4 about; varying vec4 vAbout;', vertex: 'vAbout = about;', fragmentHead: 'varying vec4 vAbout;',
      surface: `float age = max(sfTime - vAbout.x, 0.), glow = vAbout.y * exp(-age / vAbout.z); s.albedo = vec3(.2, .185, .165) * vAbout.w * (.7 + .5 * sfNoise(vWorld * 14.)); s.roughness = .95; s.sunWarm = 9.;
        s.heat = glow; s.emission = vec3(1., .2, .03) * smoothstep(320., 700., glow) * 3.;`,
    })
    this.lumps = new THREE.InstancedMesh(lump, stone.material, MOST)
    withShadow(this.lumps, stone)
    M.makeScale(0, 0, 0)
    for (let i = 0; i < MOST; i++) this.lumps.setMatrixAt(i, M)
    // nothing lies there yet, so nothing is drawn
    this.lumps.count = 0
    this.object.add(this.lumps)

    // one shader for three things, told apart by the green of the vertices: torn earth, the missile, the flame behind it
    const earth = surfaceMaterial({
      name: 'crater', surface: `if (vColor.g > .75) { float k = clamp(-vUv.y + 1., 0., 1.); s.albedo = vec3(0.); s.emission = mix(vec3(1., .5, .16), vec3(1., .9, .7), k * k) * (6. + 20. * k * k); s.heat = 300. + 500. * k; }
        else if (vColor.g > .25) { s.albedo = vec3(.09, .095, .085); s.roughness = .45; s.heat = 22.; s.sunWarm = 4.; }
        else { float n = sfFbm(vWorld.xz * 3.1), f = sfFbm(vWorld.xz * 11.); s.albedo = mix(vec3(.05, .045, .04), vec3(.2, .165, .125), smoothstep(.35, .75, n) * vColor.r) * (.6 + .8 * f); s.normal = normalize(vNormal + vec3(f - .5, 0., n - .5) * .9); s.roughness = .97; s.ao = .55 + .45 * vColor.r; s.sunWarm = 8.; }`,
    })
    for (let i = 0; i < HOLES; i++) { const h = new THREE.Mesh(Debris.crater(i + 1)); withShadow(h, earth); h.visible = false; this.holes.push(h); this.object.add(h) }

    const body = new THREE.CylinderGeometry(0.09, 0.09, 1.3, 14).rotateX(Math.PI / 2), nose = new THREE.SphereGeometry(0.09, 14, 8, 0, 6.3, 0, 1.58).rotateX(Math.PI / 2).translate(0, 0, 0.65)
    const green = (g: THREE.BufferGeometry, v: number) => g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position!.count * 3 }, (_, k) => (k % 3 === 1 ? v : 0)), 3))
    const b = new THREE.Mesh(green(mergeGeometries([body, nose].map((g) => g.toNonIndexed()))!, 0.5)), f = new THREE.Mesh(green(new THREE.ConeGeometry(0.075, 1.5, 12, 4, true).rotateX(-Math.PI / 2).translate(0, 0, -1.4), 1), earth.material)
    withShadow(b, earth); f.frustumCulled = false
    this.missile.add(b, f); this.missile.visible = false
    this.object.add(this.missile)
  }

  /** a ring of torn asphalt and earth: low in the middle, highest at the rim, running out in tongues */
  private static crater(seed: number): THREE.BufferGeometry {
    const around = 56, out = 11, position: number[] = [], colour: number[] = [], index: number[] = [], wave = (a: number, k: number) => Math.sin(a * k + seed * 2.7) * 0.5 + Math.sin(a * (k * 2 + 1) + seed * 5.1) * 0.3 + Math.sin(a * (k * 5 + 2) + seed) * 0.2
    for (let j = 0; j <= out; j++) for (let i = 0; i < around; i++) {
      const a = (i / around) * Math.PI * 2, t = j / out, r = (0.25 + 3.1 * t) * (1 + 0.07 * wave(a, 5)), rough = 0.5 + 0.5 * wave(a + t * 3, 7)
      const rim = Math.exp(-(((r - 1.45) / 0.55) ** 2)) * 0.26, tail = Math.max(0, 1 - t) * 0.09 * rough, y = j === out ? -0.03 : rim * (0.55 + 0.75 * rough) + tail * (r > 1 ? 1 : 0.3) + 0.012
      position.push(Math.cos(a) * r, y, Math.sin(a) * r); colour.push(Math.min(1, Math.max(0, (r - 0.7) / 1.1)), 0, 0)
      if (j < out) { const b = (i + 1) % around, p = j * around; index.push(p + i, p + b, p + around + i, p + b, p + around + b, p + around + i) }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3)); g.setIndex(index); g.computeVertexNormals()
    if (g.attributes.normal!.getY(60) < 0) { for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1]!, index[i]!]; g.setIndex(index); g.computeVertexNormals() }
    return g
  }

  clear(): void {
    M.makeScale(0, 0, 0)
    for (let i = 0; i < MOST; i++) { this.lumps.setMatrixAt(i, M); this.m[i * 14 + 10] = 0 }
    this.lumps.instanceMatrix.needsUpdate = true; this.moving = 0; this.lumps.count = 0; this.next = 0
    for (const h of this.holes) h.visible = false
    this.missile.visible = false
  }

  /** `trail` is told of every large piece: where it starts, how fast, how large, where it lands */
  burst(at: THREE.Vector3, n: THREE.Vector3, ground: boolean, rnd: () => number, trail: (from: THREE.Vector3, vx: number, vy: number, vz: number, size: number, floor: number, seed: number) => void): void {
    const flat = n.y > 0.7
    for (let i = 0; i < EACH; i++) {
      // the large ones go where chance sends them, some far and some hardly at all: spread evenly, their trails would stand around the crater like the spokes of a wheel
      const large = i < LARGE, o = this.next * 14, a = rnd() * 6.2832, up = flat ? 0.25 + (large ? 0.7 : 0.75) * rnd() : (rnd() - 0.35) * 0.9
      const v = large ? 5 + 23 * rnd() ** 1.7 : 7 + 25 * rnd() * rnd() + (i % 9 === 0 ? 12 : 0), side = Math.sqrt(Math.max(0.05, 1 - up * up)), size = large ? 0.3 + 0.45 * rnd() * rnd() : 0.07 + 0.3 * rnd() ** 1.7
      const x = Math.cos(a) * side + n.x * (flat ? 0 : 0.8), z = Math.sin(a) * side + n.z * (flat ? 0 : 0.8)
      this.m.set([at.x + n.x * 0.2, at.y + n.y * 0.2 + 0.1, at.z + n.z * 0.2, x * v, up * v, z * v, rnd() * 6, rnd() * 6, (rnd() - 0.5) * 26, (rnd() - 0.5) * 26, size, flat ? at.y : 0.05, 0, rnd()], o)
      if (large) trail(P.set(at.x + n.x * 0.2, at.y + n.y * 0.2 + 0.1, at.z + n.z * 0.2), x * v, up * v, z * v, size, flat ? at.y : 0.05, rnd())
      this.about.setXYZW(this.next, shared.sfTime.value, i % 3 === 0 ? 240 + 700 * rnd() : 20 + 90 * rnd(), 2.5 + 5 * rnd() + size * 22, 0.45 + 0.9 * rnd())
      this.lumps.count = Math.max(this.lumps.count, this.next + 1)
      this.next = (this.next + 1) % MOST
    }
    this.about.needsUpdate = true; this.moving = 6
    if (ground && flat) {
      const h = this.holes[this.hole]!
      this.hole = (this.hole + 1) % HOLES
      h.position.set(at.x, at.y, at.z); h.rotation.y = rnd() * 6.28; h.scale.setScalar(0.58 + rnd() * 0.22); h.visible = true
    }
  }

  step(dt: number, missile: MissileState): void {
    const near = missile.active && missile.tgo < 1.7
    this.missile.visible = near
    if (near) {
      P.set(missile.vx, missile.vy, missile.vz); const v = P.length() || 1
      this.missile.position.set(missile.x, missile.y, missile.z); this.missile.quaternion.setFromUnitVectors(Z, P.divideScalar(v))
      // while one picture is taken it flies some metres: nobody sees fins, only a streak
      this.missile.scale.set(1.7, 1.7, Math.max(1, v / 40))
    }
    if (this.moving <= 0) return
    this.moving -= dt
    const m = this.m
    for (let i = 0; i < MOST; i++) {
      const o = i * 14, size = m[o + 10]!
      if (size === 0 || m[o + 12] === 1) continue
      const k = Math.exp(-dt * SLOW)
      m[o + 3] = m[o + 3]! * k; m[o + 4] = (m[o + 4]! - 9.81 * dt) * k; m[o + 5] = m[o + 5]! * k
      m[o] = m[o]! + m[o + 3]! * dt; m[o + 1] = m[o + 1]! + m[o + 4]! * dt; m[o + 2] = m[o + 2]! + m[o + 5]! * dt; m[o + 6] = m[o + 6]! + m[o + 8]! * dt; m[o + 7] = m[o + 7]! + m[o + 9]! * dt
      const floor = m[o + 11]! + size * 0.22
      if (m[o + 1]! < floor && m[o + 4]! < 0) {
        m[o + 1] = floor
        const fast = Math.hypot(m[o + 3]!, m[o + 5]!)
        if (-m[o + 4]! < 1.4 && fast < 0.6) m[o + 12] = 1
        m[o + 4] = -m[o + 4]! * 0.28; m[o + 3] = m[o + 3]! * 0.55; m[o + 5] = m[o + 5]! * 0.55; m[o + 8] = m[o + 8]! * 0.4; m[o + 9] = m[o + 9]! * 0.4
      }
      this.lumps.setMatrixAt(i, M.compose(P.set(m[o]!, m[o + 1]!, m[o + 2]!), Q.setFromEuler(E.set(m[o + 6]!, m[o + 13]! * 6, m[o + 7]!)), S.setScalar(size)))
    }
    this.lumps.instanceMatrix.needsUpdate = true
  }
}
