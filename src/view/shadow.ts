/**
 * The sun's shadow. One map covers everything the camera sees, from the ground to the highest wall or roof in the picture: at the narrow
 * end a texel is about a centimetre, so a shadow shows an arm and what is in the hand. Only where a tower stands in a narrow picture would
 * that be too coarse: then this map covers just the ground under the cross and what stands low, and a second one takes the rest.
 * Both move in whole texels and change size in steps, so that no edge swims while the camera moves.
 */
import * as THREE from 'three'
import type { CameraState } from '../contracts.ts'
import { shared, sight } from './surface.ts'
import { type Target } from './pass.ts'

/** objects with this layer throw a shadow */
export const CASTS = 1

class Map {
  readonly camera = new THREE.OrthographicCamera()
  readonly target: Target
  /** centre and half size in the light's view, lowest and highest along the light */
  u = 0; v = 0; halfU = 1; halfV = 1; low = 0; high = 1
  private stepU = 0; private stepV = 0

  /** `short`: sixteen bits for the depth. That is half a centimetre here, and half the memory */
  constructor(public size: number, short: boolean) {
    const depth = new THREE.DepthTexture(size, size, short ? THREE.UnsignedShortType : THREE.UnsignedIntType)
    depth.minFilter = depth.magFilter = THREE.NearestFilter
    // only the depth is wanted; the smallest colour that a target can have goes with it
    this.target = new THREE.WebGLRenderTarget<THREE.Texture>(size, size, { format: THREE.RedFormat, depthTexture: depth, depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
    this.camera.matrixAutoUpdate = false
    this.camera.matrixWorldAutoUpdate = false
    this.camera.layers.set(CASTS)
  }

  /** sizes grow at once and shrink late, in steps of a fifth of an octave */
  private step(now: number, need: number): number {
    const k = Math.ceil(Math.log2(need) * 5)
    return k > now || k < now - 2 ? k : now
  }

  fit(minU: number, maxU: number, minV: number, maxV: number, low: number, high: number): void {
    this.stepU = this.step(this.stepU, (maxU - minU) * 0.53 + 0.4)
    this.stepV = this.step(this.stepV, (maxV - minV) * 0.53 + 0.4)
    this.halfU = 2 ** (this.stepU / 5); this.halfV = 2 ** (this.stepV / 5)
    const tu = (2 * this.halfU) / this.size, tv = (2 * this.halfV) / this.size
    this.u = Math.round((minU + maxU) / 2 / tu) * tu; this.v = Math.round((minV + maxV) / 2 / tv) * tv
    this.low = low; this.high = high
  }

  aim(right: THREE.Vector3, up: THREE.Vector3, sun: THREE.Vector3, matrix: THREE.Matrix4, numbers: THREE.Vector4): void {
    const c = this.camera, depth = this.high - this.low
    c.left = -this.halfU; c.right = this.halfU; c.bottom = -this.halfV; c.top = this.halfV; c.near = 0; c.far = depth
    c.updateProjectionMatrix()
    const p = c.position.set(0, 0, 0).addScaledVector(right, this.u).addScaledVector(up, this.v).addScaledVector(sun, this.high)
    c.matrixWorld.makeBasis(right, up, sun).setPosition(p)
    c.matrixWorldInverse.copy(c.matrixWorld).invert()
    matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse)
    numbers.set(0.5 / this.halfU, 0.5 / this.halfV, depth, (2 * Math.max(this.halfU, this.halfV)) / this.size)
  }
}

const corner = new THREE.Vector3(), point = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3()
const planes = new THREE.Frustum(), both = new THREE.Matrix4()

export class SunShadow {
  private fine: Map
  private wide: Map

  /** the fine map is good enough for everything in the picture */
  private alone = false

  /** nothing in the city is higher */
  roof = 150
  /** houses as upright posts: x, z, radius, height */
  private posts = new Float32Array(0)

  /** outlines (x0, z0, x1, z1 …) and heights of all houses */
  know(houses: { p: number[]; h: number }[]): void {
    this.roof = houses.reduce((h, b) => Math.max(h, b.h), 60) + 8
    this.posts = Float32Array.from(houses.flatMap(({ p, h }) => {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
      for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]!); x1 = Math.max(x1, p[i]!); z0 = Math.min(z0, p[i + 1]!); z1 = Math.max(z1, p[i + 1]!) }
      return [(x0 + x1) / 2, (z0 + z1) / 2, Math.hypot(x1 - x0, z1 - z0) / 2, h]
    }))
  }

  /** the highest point of a house inside the picture; trees and lamps are lower than the least it gives */
  private highest(): number {
    let top = 14
    const { posts } = this
    for (let i = 0; i < posts.length; i += 4) {
      const x = posts[i]!, z = posts[i + 1]!, r = posts[i + 2]!, h = posts[i + 3]! + 1.5
      if (h <= top) continue
      let from = 0, to = h
      for (const { normal: n, constant } of planes.planes) {
        const d = n.x * x + n.z * z + constant + r
        if (n.y > 1e-6) from = Math.max(from, -d / n.y); else if (n.y < -1e-6) to = Math.min(to, -d / n.y); else if (d < 0) to = -1
        if (to < from) break
      }
      if (to >= from) top = Math.max(top, to)
    }
    return top
  }

  /** no shadows at all: the last way for a machine that can do nothing else */
  private off = false

  /** `single`: a phone has no memory for a second map and takes the one as it is */
  constructor(size: number, private readonly single: boolean) { this.off = size === 0; this.fine = new Map(size || 256, single); this.wide = new Map((size || 256) / 2, single) }

  setSize(size: number): void {
    this.off = size === 0
    if (!size || size === this.fine.size) return
    for (const m of [this.fine, this.wide]) { m.target.depthTexture?.dispose(); m.target.dispose() }
    this.fine = new Map(size, this.single); this.wide = new Map(size / 2, this.single)
  }

  /** where the picture's corner rays pass the two heights, seen from the sun */
  private bounds(camera: THREE.PerspectiveCamera, low: number, high: number, out: number[]): void {
    out[0] = out[2] = Infinity; out[1] = out[3] = -Infinity
    const o = camera.position
    for (let i = 0; i < 4; i++) {
      corner.set(i & 1 ? 1 : -1, i & 2 ? 1 : -1, 0.5).unproject(camera).sub(o).normalize()
      for (const y of [low, high]) {
        const t = corner.y < -0.03 ? Math.min((o.y - y) / -corner.y, 7000) : 7000
        point.copy(o).addScaledVector(corner, t)
        const u = point.dot(right), v = point.dot(up)
        out[0] = Math.min(out[0]!, u); out[1] = Math.max(out[1]!, u); out[2] = Math.min(out[2]!, v); out[3] = Math.max(out[3]!, v)
      }
    }
  }
  private readonly box = [0, 0, 0, 0]

  /** call it before anybody decides what to draw; `lines`: height of the picture in dots */
  fit(camera: THREE.PerspectiveCamera, state: CameraState, lines: number): void {
    const sun = shared.sfSunDir.value
    right.set(0, 1, 0).cross(sun).normalize()
    up.copy(sun).cross(right)
    const y = state.target[1], distance = camera.position.distanceTo(point.fromArray(state.target))
    const steep = Math.max((camera.position.y - y) / distance, 0.2), field = (2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / steep
    const rise = Math.max(sun.y, 0.06), b = this.box
    planes.setFromProjectionMatrix(both.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem)
    planes.planes.forEach((p, i) => { sight.planes.set([p.normal.x, p.normal.y, p.normal.z, p.constant], i * 4) })

    // along the light: from under the lowest thing that can be seen to the highest that can stand in the sun
    const span = (low: number, high: number, m: Map) => {
      this.bounds(camera, low, high, b)
      // for a point at height h and across-position v, the way along the light is (h - v * up.y) / sun.y
      const lowest = (low - Math.max(b[2]! * up.y, b[3]! * up.y)) / rise, highest = (this.roof - Math.min(b[2]! * up.y, b[3]! * up.y)) / rise
      m.fit(b[0]!, b[1]!, b[2]!, b[3]!, lowest - 4, Math.min(highest + 4, lowest + 4000))
    }
    const top = this.highest()
    this.bounds(camera, -2, top, b)
    this.alone = this.single || field > 260 || Math.max(b[1]! - b[0]!, b[3]! - b[2]!) / this.fine.size < (1.5 * field * steep) / lines
    if (this.alone) span(-2, top, this.fine)
    else {
      span(Math.max(y - Math.min(3 + field * 0.1, 40), -2), Math.min(y + Math.max(5, field * 0.3), this.roof), this.fine)
      span(-2, this.roof, this.wide)
      this.wide.aim(right, up, sun, shared.sfShadowM.value[1]!, shared.sfShadowP.value[1]!)
    }
    this.fine.aim(right, up, sun, shared.sfShadowM.value[0]!, shared.sfShadowP.value[0]!)
    if (this.alone) shared.sfShadowM.value[1]!.makeScale(0, 0, 0).setPosition(9, 9, 0)
    if (this.off) shared.sfShadowM.value[0]!.copy(shared.sfShadowM.value[1]!.makeScale(0, 0, 0).setPosition(9, 9, 0))
    shared.sfShadowAxes.value.set(right.x, right.y, right.z, up.x, up.y, up.z, sun.x, sun.y, sun.z)
    shared.sfShadowA.value = this.fine.target.depthTexture
    shared.sfShadowB.value = (this.alone ? this.fine : this.wide).target.depthTexture

    sight.axes.set([right.x, right.y, right.z, up.x, up.y, up.z, sun.x, sun.y, sun.z])
    const w = this.alone ? this.fine : this.wide
    sight.box.set([w.u, w.v, w.halfU, w.halfV, w.low, w.high])
  }

  /** `casters`: every mesh that throws a shadow; they wear their shadow material while they are drawn from the sun */
  draw(renderer: THREE.WebGLRenderer, scene: THREE.Scene, casters: THREE.Mesh[]): void {
    if (this.off) return
    const worn = casters.map((m) => m.material)
    for (const m of casters) m.material = m.customDepthMaterial!
    for (const m of this.alone ? [this.fine] : [this.fine, this.wide]) {
      renderer.setRenderTarget(m.target)
      renderer.clear()
      renderer.render(scene, m.camera)
    }
    casters.forEach((m, i) => { m.material = worn[i]! })
  }
}
