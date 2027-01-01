/**
 * What driving leaves on the street. Tyres leave dark marks where somebody brakes as hard as he can or throws his car round a corner, and for a few seconds they are warm.
 * And under a car that has stood for a while with its engine on lies a warm patch, which only the thermal camera sees: there he was.
 * At the feet of people the ground sees hardly any sky: without that bit of shade they float as soon as one sees their shoes.
 */
import * as THREE from 'three'
import type { CrowdState, TrafficState } from '../../contracts.ts'
import { announce, shared } from '../surface.ts'

/** pieces of marks, patches, and people seen from near, at most; the oldest make room */
const MARKS = 512, PATCHES = 24, FEET = 96
/** m/s² sideways and while braking: where a tyre begins to slip, and where it leaves all it can */
const ASIDE = [5.2, 7.6] as const, BRAKES = [4.9, 6.4] as const
/** wheels: metres from the middle of the car to the side, and ahead of it and behind it; a piece of a mark is so long */
const SIDE = 0.74, AXLE = 1.35, PIECE = 0.9
/** seconds a car has to stand to warm the street */
const STOOD = 4

const vertexShader = /* glsl */ `
attribute vec4 aPlace, aShape; attribute float aBorn; uniform float uWarm, uFade, sfTime; varying vec4 vAt; flat varying vec4 vShape;
void main() {
  vShape = aShape; if (uWarm > 0.) vShape.w *= uWarm * exp((aBorn - sfTime) / uFade);
  vec2 at = vec2(position.x, position.y * 2. - 1.) * (aShape.xy + aShape.z); float c = cos(aPlace.w), s = sin(aPlace.w); vec3 P = aPlace.xyz + vec3(at.x * c + at.y * s, .045, at.y * c - at.x * s); vAt = vec4(at, P.xz);
  gl_Position = vShape.w < .01 ? vec4(0., 0., 2., 1.) : projectionMatrix * viewMatrix * vec4(P, 1.);
}`
const fragmentShader = /* glsl */ `
uniform float uWarm; varying vec4 vAt; flat varying vec4 vShape;
void main() {
  // a box with round corners: half its width and length, how soft its rim is, how strong it is
  float r = vShape.z; vec2 q = abs(vAt.xy) - vShape.xy + r; float k = vShape.w * (1. - smoothstep(-.5 * r, .8 * r, length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r));
  // rubber stays where the road is rough, and not where it is smooth
  k *= .72 + .28 * sin(vAt.z * 5.3 + vAt.w * 3.1) * sin(vAt.w * 6.7 - vAt.z * 2.3);
  gl_FragColor = uWarm > 0. ? vec4(k, 0., 0., 0.) : vec4(vec3(1. - k), 1.);
}`

/** boxes on the ground with a place, a shape and a time of birth each; a new one takes the room of the oldest */
class Boxes {
  readonly shape = new THREE.InstancedBufferGeometry()
  private next = 0
  private readonly place: THREE.InstancedBufferAttribute; private readonly form: THREE.InstancedBufferAttribute; private readonly born: THREE.InstancedBufferAttribute
  private readonly room: number
  constructor(room: number) {
    this.room = room
    const card = new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0), make = (n: number) => new THREE.InstancedBufferAttribute(new Float32Array(room * n), n), { shape } = this
    shape.index = card.index; shape.setAttribute('position', card.getAttribute('position')); shape.instanceCount = 0
    shape.setAttribute('aPlace', (this.place = make(4))); shape.setAttribute('aShape', (this.form = make(4))); shape.setAttribute('aBorn', (this.born = make(1)))
  }
  add(x: number, y: number, z: number, heading: number, wide: number, long: number, soft: number, strong: number, time: number): void {
    const i = this.next++ % this.room
    this.place.setXYZW(i, x, y, z, heading); this.form.setXYZW(i, wide, long, soft, strong); this.born.setX(i, time)
    for (const a of [this.place, this.form, this.born]) a.needsUpdate = true
    this.shape.instanceCount = Math.min(this.next, this.room)
  }
  clear(): void { this.next = 0; this.shape.instanceCount = 0 }
}

const lay = (shape: THREE.InstancedBufferGeometry, warm: number, fade: number): THREE.Mesh => {
  const mesh = new THREE.Mesh(shape, announce(new THREE.ShaderMaterial({
    name: 'tracks', uniforms: { uWarm: { value: warm }, uFade: { value: fade }, sfTime: shared.sfTime }, vertexShader, fragmentShader, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    // dark marks take light away, warm ones add degrees
    blending: THREE.CustomBlending, blendSrc: warm ? THREE.OneFactor : THREE.ZeroFactor, blendDst: warm ? THREE.OneFactor : THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  })))
  mesh.frustumCulled = false; mesh.visible = false
  return mesh
}

export class Tracks {
  readonly object = new THREE.Group()
  private readonly marks = new Boxes(MARKS); private readonly patches = new Boxes(PATCHES); private readonly feet = new Boxes(FEET)
  private readonly dark = lay(this.marks.shape, 0, 1); private readonly warm = lay(this.marks.shape, 7, 9); private readonly stood = lay(this.patches.shape, 1, 55); private readonly under = lay(this.feet.shape, 0, 1)
  /** of every car: heading, speed, slip sideways and while braking, seconds it has stood; and where the open piece of the mark of each of its four wheels began (x, z; NaN: there is none) */
  private cars = new Float32Array(0); private open = new Float32Array(0)
  private time = -1

  constructor() { this.object.add(this.dark, this.warm, this.stood, this.under) }

  clear(): void { this.marks.clear(); this.patches.clear(); this.cars.fill(NaN); this.open.fill(NaN); this.time = -1 }

  /** `slips`: a wheel has just drawn a piece of a mark there, this strong */
  update(t: TrafficState, time: number, slips: (x: number, y: number, z: number, strong: number, car: number) => void): void {
    if (this.cars.length < t.x.length * 5) { this.cars = new Float32Array(t.x.length * 5).fill(NaN); this.open = new Float32Array(t.x.length * 8).fill(NaN) }
    const dt = time - this.time, { cars, open } = this
    if (this.time < 0 || dt > 0.5) { this.time = time; cars.fill(NaN); open.fill(NaN); return }
    if (dt < 0.004) return
    this.time = time
    const k = 1 - Math.exp(-dt / 0.09), { smoothstep } = THREE.MathUtils
    for (let i = 0; i < t.count; i++) {
      const o = i * 5, v = t.speed[i]!
      // thousands are parked
      if (v < 0.1 && cars[o + 1]! < 0.1) { cars[o + 4]! += dt; continue }
      const heading = t.heading[i]!, turned = heading - cars[o]!, turn = turned - Math.round(turned / (2 * Math.PI)) * 2 * Math.PI, was = cars[o + 1]!
      cars[o] = heading; cars[o + 1] = v
      // the first picture of this car, or it was put somewhere else
      if (Number.isNaN(turned)) { cars[o + 2] = cars[o + 3] = cars[o + 4] = 0; continue }
      const wreck = t.wrecked[i]! > 0
      const aside = (cars[o + 2]! += ((Math.abs(turn) * v) / dt - cars[o + 2]!) * k), brake = (cars[o + 3]! += ((was - v) / dt - cars[o + 3]!) * k), x = t.x[i]!, y = t.y[i]!, z = t.z[i]!, s = Math.sin(heading), c = Math.cos(heading)
      if (v < 0.1) cars[o + 4]! += dt
      else if (cars[o + 4]! > 0) {
        // it drives off: the street under it is warm, most of all where the engine was
        const warm = smoothstep(cars[o + 4]!, STOOD, 40) * t.heat[i]!
        if (cars[o + 4]! > STOOD && warm > 0.02) { this.patches.add(x, y, z, heading, 0.75, 1.9, 0.5, 1.2 + 1.6 * warm, time); this.patches.add(x + s * 1.45, y, z + c * 1.45, heading, 0.55, 0.55, 0.5, 2 + 5 * warm, time) }
        cars[o + 4] = 0
      }
      // a burning wreck drags its rims over the street until it stands
      const both = wreck ? 1 : smoothstep(brake, ...BRAKES), side = v < 2 ? 0 : smoothstep(aside, ...ASIDE)
      for (let w = 0; w < 4; w++) {
        // in a bend the back breaks out, and its weight lies on the outer wheel; under the brakes all four stand still
        const p = i * 8 + w * 2, ahead = w < 2 ? -AXLE : AXLE, left = w & 1 ? SIDE : -SIDE, wx = x + c * left + s * ahead, wz = z - s * left + c * ahead, ax = open[p]!, az = open[p + 1]!, on = w < 2 ? Math.max(side * (turn > 0 === !!(w & 1) ? 0.4 : 1), both) : both
        if (on < 0.05) { open[p] = NaN; continue }
        if (Number.isNaN(ax)) { open[p] = wx; open[p + 1] = wz; continue }
        const long = Math.hypot(wx - ax, wz - az)
        if (long < PIECE) continue
        if (long < 4) { this.marks.add((ax + wx) / 2, y, (az + wz) / 2, Math.atan2(wx - ax, wz - az), 0.1, long / 2, 0.05, 0.62 * on, time); if (w < 2 && !wreck) slips(wx, y, wz, on, i) }
        open[p] = wx; open[p + 1] = wz
      }
    }
  }

  /** pieces of marks, and warm patches, that lie there now */
  counts(): [number, number] { return [this.marks.shape.instanceCount, this.patches.shape.instanceCount] }

  /** who stands or walks within so many metres of the cross; 0: nobody is seen from near */
  stand(c: CrowdState, x: number, z: number, reach: number): void {
    this.feet.clear()
    for (let i = 0, n = 0; i < c.count && n < FEET && reach > 0; i++) {
      if (!c.visible[i] || !c.alive[i] || Math.abs(c.x[i]! - x) > reach || Math.abs(c.z[i]! - z) > reach) continue
      this.feet.add(c.x[i]!, c.y[i]!, c.z[i]!, c.heading[i]!, 0.12, 0.16, 0.3, 0.45, 0); n++
    }
  }

  /** by day the marks, in the heat only what is warm of them */
  show(thermal: boolean): void {
    const some = this.marks.shape.instanceCount > 0
    this.under.visible = !thermal && this.feet.shape.instanceCount > 0; this.dark.visible = !thermal && some; this.warm.visible = thermal && some; this.stood.visible = thermal && this.patches.shape.instanceCount > 0
  }
}
