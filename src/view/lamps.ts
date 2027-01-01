/** Street lamps in the evening: a warm pool on the street under each, and a small glow around its head. By day, and in a night without current, nothing of it is drawn. */
import * as THREE from 'three'
import type { CityData } from '../contracts.ts'
import { announce, shared } from './surface.ts'

/** where the head of a lamp is, seen from its foot: metres ahead and up (street_lamp in tools/models/things.py), and how far its light reaches on the ground */
const AHEAD = 1.75, HIGH = 9.1, REACH = 11

const vertexShader = /* glsl */ `
attribute vec4 aPlace; uniform float uHalo, uDot; varying vec2 vAt;
void main() {
  vAt = position.xy; float c = cos(aPlace.w), s = sin(aPlace.w); vec3 head = aPlace.xyz + vec3(s, 0., c) * ${AHEAD}, P = head + vec3(vAt.x, .06, vAt.y) * vec3(${REACH}., 1., ${REACH}.);
  // the glow is never smaller than two dots, or the lamps of a wide view would come and go
  if (uHalo > .5) { head.y += ${HIGH}; vec3 to = cameraPosition - head; float far = length(to); to /= far; vec3 right = normalize(vec3(to.z, 0., -to.x)); P = head + (right * vAt.x + cross(to, right) * vAt.y) * max(1.3, far * uDot * 2.2) + to * .8; }
  gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.);
}`
const fragmentShader = /* glsl */ `
uniform float uHalo, uBright; varying vec2 vAt;
void main() {
  float r2 = dot(vAt, vAt); if (r2 > 1.) discard; float rim = 1. - r2; rim *= rim;
  gl_FragColor = vec4(uBright * (uHalo > .5 ? vec3(1., .7, .38) * rim * rim / (1. + 40. * r2) * .5 : vec3(1., .7, .4) * rim / (1. + 2.5 * r2) * .065), 0.);
}`

export class Lamps {
  readonly object = new THREE.Group()
  private readonly bright = { value: 0 }
  private readonly dot = { value: 1e-3 }
  private readonly shape = new THREE.InstancedBufferGeometry()
  private known = 0

  constructor() {
    const card = new THREE.PlaneGeometry(2, 2), { shape } = this
    shape.index = card.index; shape.setAttribute('position', card.getAttribute('position')); shape.instanceCount = 0
    // ground in the shade gets the whole light, ground in the sun little of it: the picture says how much of each spot is sun
    for (const [halo, from] of [[0, THREE.OneMinusDstAlphaFactor], [1, THREE.OneFactor]] as const) {
      const mesh = new THREE.Mesh(shape, announce(new THREE.ShaderMaterial({
        name: 'lamps', uniforms: { uHalo: { value: halo }, uBright: this.bright, uDot: this.dot }, vertexShader, fragmentShader, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
        blending: THREE.CustomBlending, blendSrc: from, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, ...(halo ? {} : { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
      })))
      mesh.frustumCulled = false; this.object.add(mesh)
    }
    this.object.visible = false
  }

  /** all lamps of the city; again when it has got its surroundings */
  know(city: CityData): void {
    const lamps = (city.props ?? []).filter(([name]) => name === 'street_lamp')
    if (lamps.length === this.known) return
    this.known = lamps.length
    this.shape.setAttribute('aPlace', new THREE.InstancedBufferAttribute(Float32Array.from(lamps.flatMap(([, x, z, heading, y]) => [x, y ?? 0.14, z, heading])), 4)); this.shape.instanceCount = lamps.length
  }

  /** `dot`: metres that a dot covers, for each metre of distance */
  update(dot: number): void {
    const night = shared.sfNight.value
    this.dot.value = dot; this.bright.value = THREE.MathUtils.smoothstep(night, 0.2, 0.4) * (1 - THREE.MathUtils.smoothstep(night, 0.7, 0.95))
    this.object.visible = this.bright.value > 0 && shared.sfMode.value === 0 && this.known > 0
  }
}
