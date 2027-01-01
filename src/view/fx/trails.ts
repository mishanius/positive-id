/**
 * Trails of dust behind the large pieces that a hit throws into the air. Each is a ribbon along the path of its piece, which is worked out from where and
 * how fast it started: the older the dust, the wider and thinner. They are drawn into the same picture as the clouds.
 * A tyre that slips leaves one too: along its way, close to the street.
 */
import * as THREE from 'three'
import { shared } from '../surface.ts'
import type { Target } from '../pass.ts'

const MOST = 48, STEPS = 22
/** the air slows a piece down by this share of its speed every second: the same number as in debris.ts */
export const SLOW = 0.28
const G = 9.81, P = new THREE.Vector3()

const vertexShader = /* glsl */ `
precision highp float; precision highp int;
uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition, uWind; uniform vec4 uWindow; uniform float sfTime;
in vec3 position; in vec4 start, speed, look; out vec2 vAcross; out vec3 vAt; out vec4 vWhat;
// look.w: 1 for what a tyre throws up: it stays where it was
vec3 path(float t) { if (look.w > .5) return start.xyz + speed.xyz * t; float e = (1. - exp(-${SLOW} * t)) / ${SLOW}; return start.xyz + speed.xyz * e - vec3(0., ${G}, 0.) * (t - e) / ${SLOW}; }
void main() {
  // position.x: 0 at the piece, 1 where it started; position.y: the two sides
  float age = sfTime - start.w, now = min(age, look.x), t = now * (1. - position.x * position.x), old = age - t;
  vec3 p = path(t) + uWind * old * min(old * .5, .6) + vec3(0., .4 * look.w * old, 0.), along = path(t + .02) - path(t - .02), side = normalize(cross(along, cameraPosition - p) + 1e-5);
  p += side * position.y * speed.w * (.32 + 1.5 * pow(max(old, 0.), .65));
  vAcross = vec2(position.y, old); vAt = p; vWhat = vec4(age < 0. || age > 5. ? 0. : 1., look.yzw); gl_Position = projectionMatrix * (viewMatrix * vec4(p, 1.));
  // into the window that the clouds' picture covers
  gl_Position.xy = (((gl_Position.xy / gl_Position.w) * .5 + .5 - uWindow.xy) / uWindow.zw * 2. - 1.) * gl_Position.w;
}`
const fragmentShader = /* glsl */ `
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D tDepth, sfGrain; uniform vec4 uLens, uWindow; uniform vec3 uLight, sfAirColor; uniform float uThermal; uniform mat4 viewMatrix;
in vec2 vAcross; in vec3 vAt; in vec4 vWhat; layout(location = 0) out vec4 o;
float grain(vec2 p) { vec2 i = floor(p), f = p - i; return textureLod(sfGrain, (mod(i, 256.) + f * f * (3. - 2. * f) + .5) / 256., 0.).r; }
void main() {
  float d = texelFetch(tDepth, ivec2((uWindow.xy + gl_FragCoord.xy / uLens.zw * uWindow.zw) * vec2(textureSize(tDepth, 0))), 0).r, ground = uLens.x * uLens.y / (uLens.y - d * (uLens.y - uLens.x)), z = -(viewMatrix * vec4(vAt, 1.)).z;
  // torn into tufts, and thinner from second to second
  float old = vAcross.y, tuft = grain(vAt.xy * 2.1 + vAt.z * 1.7 + vWhat.y * 40.) * .6 + grain(vAt.zy * 5.3 + vWhat.y * 90.) * .4, edge = 1. - vAcross.x * vAcross.x;
  float cover = vWhat.x * clamp(edge * 1.5 - .9 * (1. - tuft), 0., 1.) * exp(-old * 1.5) * smoothstep(5., 3., old) * mix(.3 + .7 * fract(vWhat.y * 5.3), .8 * vWhat.z, vWhat.w) * clamp((ground - z) * 1.5 + .5, 0., 1.);
  if (cover < .004) discard;
  if (uThermal > .5) { o = vec4(cover * (mix(60., 9., vWhat.w) * exp(-old * 2.4) + 2.), 0., 0., 1. - cover); return; }
  o = vec4(mix(mix(vec3(.3, .245, .18), vec3(.4, .375, .34), vWhat.w), vec3(.075, .065, .055), vWhat.z * (1. - vWhat.w) * exp(-old * .9)) * uLight * (.55 + .75 * tuft) * cover, 1. - cover);
}`

export class Trails {
  readonly material: THREE.RawShaderMaterial
  readonly scene = new THREE.Scene()
  /** only for the first triangle, which nobody sees */
  readonly eye = new THREE.Camera()
  private readonly start = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4)
  private readonly speed = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4)
  private readonly look = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4)
  private readonly geometry = new THREE.InstancedBufferGeometry()
  private next = 0
  /** where each of them flies, and until when */
  private readonly rooms = Array.from({ length: MOST }, () => new THREE.Box3()); private readonly until = new Float64Array(MOST).fill(-1)

  constructor() {
    const g = this.geometry, corners: number[] = [], index: number[] = []
    for (let i = 0; i <= STEPS; i++) { corners.push(i / STEPS, -1, 0, i / STEPS, 1, 0); if (i < STEPS) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3) }
    g.setIndex(index); g.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3)); g.setAttribute('start', this.start); g.setAttribute('speed', this.speed); g.setAttribute('look', this.look); g.instanceCount = 1
    for (let i = 0; i < MOST; i++) this.start.setW(i, -1e6)
    this.material = new THREE.RawShaderMaterial({
      name: 'trail', glslVersion: THREE.GLSL3, vertexShader, fragmentShader, side: THREE.DoubleSide, depthTest: false, depthWrite: false, toneMapped: false, transparent: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.SrcAlphaFactor,
      uniforms: { tDepth: { value: null }, sfGrain: shared.sfGrain, sfTime: shared.sfTime, sfAirColor: shared.sfAirColor, uLens: { value: new THREE.Vector4() }, uWindow: { value: new THREE.Vector4(0, 0, 1, 1) }, uLight: { value: new THREE.Vector3() }, uWind: { value: new THREE.Vector3() }, uThermal: { value: 0 } },
    })
    const mesh = new THREE.Mesh(g, this.material); mesh.frustumCulled = false; this.scene.add(mesh)
  }

  /** a piece of this size leaves `at` with this speed and will land at the height `floor` */
  add(at: THREE.Vector3, vx: number, vy: number, vz: number, size: number, floor: number, seed: number): void {
    let t = 0, top = at.y
    for (let y = at.y, v = vy; t < 6 && (y > floor || v > 0); t += 0.02) { v = (v - G * 0.02) * Math.exp(-0.02 * SLOW); y += v * 0.02; top = Math.max(top, y) }
    const e = (1 - Math.exp(-SLOW * t)) / SLOW
    this.put(at, P.set(at.x + vx * e, top + 1, at.z + vz * e), vx, vy, vz, size, t, seed, 0.35 + 0.65 * ((seed * 7.7) % 1), 0)
  }

  /** a tyre slips from `at` on for so many seconds, this hard (0..1) */
  slip(at: THREE.Vector3, vx: number, vz: number, seconds: number, size: number, hard: number): void { this.put(at, P.set(at.x + vx * seconds, at.y + 1.5, at.z + vz * seconds), vx, 0, vz, size, seconds, Math.abs(at.x * 0.37 + at.z * 0.61) % 1, hard, 1) }

  private put(at: THREE.Vector3, to: THREE.Vector3, vx: number, vy: number, vz: number, size: number, seconds: number, seed: number, dark: number, flat: number): void {
    const i = this.next, time = shared.sfTime.value; this.next = (i + 1) % MOST
    this.rooms[i]!.setFromPoints([at, to]); this.until[i] = time + 5
    this.start.setXYZW(i, at.x, at.y, at.z, time); this.speed.setXYZW(i, vx, vy, vz, size); this.look.setXYZW(i, seconds, seed, dark, flat)
    this.geometry.instanceCount = MOST
    for (const a of [this.start, this.speed, this.look]) a.needsUpdate = true
  }

  clear(): void { for (let i = 0; i < MOST; i++) this.start.setW(i, -1e6); this.start.needsUpdate = true; this.until.fill(-1) }

  get busy(): boolean { return this.until.some((t) => shared.sfTime.value < t) }
  /** where they are now */
  box(into: THREE.Box3): THREE.Box3 { into.makeEmpty(); this.rooms.forEach((b, i) => { if (shared.sfTime.value < this.until[i]!) into.union(b) }); return into }

  /** over the clouds, into their picture */
  draw(renderer: THREE.WebGLRenderer, into: Target, window: THREE.Vector4, depth: THREE.Texture, camera: THREE.PerspectiveCamera, wind: THREE.Vector3, light: THREE.Vector3, thermal: boolean): void {
    const u = this.material.uniforms
    u.tDepth!.value = depth; (u.uLens!.value as THREE.Vector4).set(camera.near, camera.far, into.viewport.z, into.viewport.w); (u.uWindow!.value as THREE.Vector4).copy(window); (u.uWind!.value as THREE.Vector3).copy(wind); (u.uLight!.value as THREE.Vector3).copy(light); u.uThermal!.value = thermal ? 1 : 0
    renderer.setRenderTarget(into); renderer.render(this.scene, camera)
  }
}
