/**
 * What the ground remembers of the sun. Before a mission starts, the sun of the last ninety minutes passes over the city once, and a map
 * keeps how long every spot was lit. So the thermal camera sees wide, soft, cool shapes behind houses and a cool patch where a car was parked,
 * but no cool shadow that walks along with a man.
 */
import * as THREE from 'three'
import type { TimeOfDay } from '../contracts.ts'
import { Pass, target, type Target } from './pass.ts'
import { CASTS } from './shadow.ts'
import { shared, sight } from './surface.ts'

const STEPS = 12
/** how the sun moved, in degrees every 8 minutes: height, direction */
const MOVE: Partial<Record<TimeOfDay, [number, number]>> = { morning: [1.35, 1.6], noon: [0.05, 2.6], afternoon: [-1.4, 1.9], dusk: [-1.6, 1.4], dust: [-0.7, 2.4] }

const shader = /* glsl */ `
uniform sampler2D tDepth; uniform mat4 uTo; uniform float uHalf, uDeep, uShare;
void main() {
  vec4 q = uTo * vec4((uvAt.x * 2. - 1.) * uHalf, .12, (uvAt.y * 2. - 1.) * uHalf, 1.); float lit = 0.;
  for (int y = 0; y < 3; y++) for (int x = 0; x < 3; x++) lit += step((q.z - texture(tDepth, q.xy + (vec2(x, y) - 1.) * .8 / vec2(textureSize(tDepth, 0))).r) * uDeep, .7);
  o = vec4(lit / 9. * uShare);
}`

export class Warmth {
  private readonly map: Target
  private readonly depth: Target
  private readonly camera = new THREE.OrthographicCamera()
  private readonly add = new Pass('warmth', shader, { tDepth: { value: null }, uTo: { value: new THREE.Matrix4() }, uHalf: { value: 1 }, uDeep: { value: 1 }, uShare: { value: 1 } }, { transparent: true, blending: THREE.AdditiveBlending, premultipliedAlpha: true })

  /** `size`: dots along one side of the map */
  constructor(private readonly half: number, private readonly roof: number, size: number) {
    this.map = target(size, size, { format: THREE.RedFormat, type: THREE.HalfFloatType })
    const depth = new THREE.DepthTexture(size, size, THREE.UnsignedIntType)
    depth.minFilter = depth.magFilter = THREE.NearestFilter
    this.depth = new THREE.WebGLRenderTarget<THREE.Texture>(size, size, { format: THREE.RedFormat, depthTexture: depth, depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
    this.camera.matrixAutoUpdate = this.camera.matrixWorldAutoUpdate = false
    this.camera.layers.set(CASTS)
  }

  /** `show` puts everything that stands still into the scene, as seen from the given height, and returns what throws a shadow */
  bake(renderer: THREE.WebGLRenderer, scene: THREE.Scene, time: TimeOfDay, show: (camera: THREE.PerspectiveCamera) => THREE.Mesh[]): void {
    const move = MOVE[time]
    if (!move) { shared.sfWarmHalf.value = 0; return }
    const planes = sight.planes.slice(), box = sight.box.slice()
    sight.planes.fill(0); for (let i = 3; i < 24; i += 4) sight.planes[i] = 1e9
    sight.box.set([0, 0, 1e9, 1e9, -1e9, 1e9])
    const high = new THREE.PerspectiveCamera(30, 1, 100, 9000)
    high.position.set(0, 5000, 1); high.lookAt(0, 0, 0); high.updateMatrixWorld(true)
    const casters = show(high), worn = casters.map((m) => m.material)
    for (const m of casters) { m.material = m.customDepthMaterial!; m.layers.enable(CASTS) }

    const sun = shared.sfSunDir.value, h0 = Math.asin(sun.y), a0 = Math.atan2(sun.x, -sun.z), s = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(), c = this.camera, H = this.half, u = this.add.uniforms
    let sum = 0
    for (let k = 0; k < STEPS; k++) sum += Math.exp(-k / 5)
    renderer.setRenderTarget(this.map); renderer.setClearColor(new THREE.Color(0, 0, 0), 0); renderer.clear()
    for (let k = 0; k < STEPS; k++) {
      const h = Math.max(h0 - k * THREE.MathUtils.degToRad(move[0]), 0.035), a = a0 - k * THREE.MathUtils.degToRad(move[1])
      s.set(Math.sin(a) * Math.cos(h), Math.sin(h), -Math.cos(a) * Math.cos(h)); right.set(0, 1, 0).cross(s).normalize(); up.copy(s).cross(right)
      const r = H * (Math.abs(right.x) + Math.abs(right.z)), v = H * (Math.abs(up.x) + Math.abs(up.z)) + this.roof * up.y, deep = 2 * H * (Math.abs(s.x) + Math.abs(s.z)) + this.roof * s.y * 2 + 20
      c.left = -r; c.right = r; c.bottom = -v; c.top = v; c.near = 0; c.far = deep
      c.updateProjectionMatrix(); c.matrixWorld.makeBasis(right, up, s).setPosition(up.clone().multiplyScalar(0).addScaledVector(s, deep / 2)); c.matrixWorldInverse.copy(c.matrixWorld).invert()
      renderer.setRenderTarget(this.depth); renderer.clear(); renderer.render(scene, c)
      u.tDepth!.value = this.depth.depthTexture; u.uHalf!.value = H; u.uDeep!.value = deep; u.uShare!.value = Math.exp(-k / 5) / sum
      ;(u.uTo!.value as THREE.Matrix4).set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse)
      this.add.draw(renderer, this.map)
    }
    casters.forEach((m, i) => { m.material = worn[i]! })
    this.depth.dispose() // needed again only when the next mission starts
    sight.planes.set(planes); sight.box.set(box)
    shared.sfWarm.value = this.map.texture; shared.sfWarmHalf.value = H
  }
}
