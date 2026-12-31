/**
 * The hours of the day. One small model of the air gives everything that belongs together: the colour of the sun, the sky that
 * is mirrored in windows and cars, the light in the shade, and the veil between the camera and the ground.
 */
import * as THREE from 'three'
import type { TimeOfDay } from '../contracts.ts'
import { Pass, target, type Target } from './pass.ts'
import { shared } from './surface.ts'

interface Hour {
  /** height over the horizon and direction (from north over east), in degrees; at night it is the moon */
  height: number; azimuth: number
  /** dust and moisture between the ground and space: 0.1 washed clean, 0.3 a humid coast */
  haze: number
  /** share of the sky with small clouds */
  clouds: number
  /** share of the ground in the shade of clouds */
  shade: number
  /** thickness of the air at the ground in 1/m, share of it that thermal feels */
  air: number; thermalAir: number
  /** thermal: the sun's warming now, what is kept of the day, the sky in °C against the air */
  warm: number; kept: number; sky: number
  night: number
  /** the day camera: how far its exposure can go, and how much of the light's colour it takes away */
  gain: [number, number]; white: number
  /** how bright the middle of the picture shall be: an evening is not a noon with less light */
  key: number
}

export const HOURS: Record<TimeOfDay, Hour> = {
  morning: { height: 19, azimuth: 121, haze: 0.07, clouds: 0.15, shade: 0.25, air: 1.5e-4, thermalAir: 0.48, warm: 0.2, kept: 0.1, sky: -42, night: 0, gain: [0.5, 4.5], white: 0.76, key: 0.175 },
  noon: { height: 52, azimuth: 188, haze: 0.12, clouds: 0.25, shade: 0.3, air: 1.45e-4, thermalAir: 0.45, warm: 0.36, kept: 0, sky: -38, night: 0, gain: [0.45, 1.8], white: 0.97, key: 0.2 },
  afternoon: { height: 30, azimuth: 238, haze: 0.1, clouds: 0.3, shade: 0.35, air: 1.55e-4, thermalAir: 0.49, warm: 0.42, kept: 0.08, sky: -38, night: 0, gain: [0.45, 2.6], white: 0.86, key: 0.19 },
  dusk: { height: 11, azimuth: 256, haze: 0.1, clouds: 0.35, shade: 0, air: 1.5e-4, thermalAir: 0.55, warm: 0.08, kept: 0.45, sky: -41, night: 0.45, gain: [1, 14], white: 0.34, key: 0.115 },
  night: { height: 40, azimuth: 146, haze: 0.16, clouds: 0.1, shade: 0, air: 6.0e-5, thermalAir: 0.8, warm: 0, kept: 0.7, sky: -45, night: 1, gain: [8, 26], white: 0.3, key: 0.2 },
  dust: { height: 40, azimuth: 212, haze: 1.5, clouds: 0, shade: 0, air: 7.5e-4, thermalAir: 0.3, warm: 0.18, kept: 0.2, sky: -14, night: 0, gain: [0.6, 2.4], white: 0.55, key: 0.24 },
}

/** air molecules, for red, green and blue: how much one metre at sea level scatters, and the ozone above */
const RAYLEIGH = [5.802e-6, 13.558e-6, 33.1e-6] as const, OZONE = [0.65e-6, 1.881e-6, 0.085e-6] as const
/** the sun above the air, chosen so that a white wall in the noon sun comes out near 1 */
const SUN = 1.36
const MOON = 0.0036

const skyShader = /* glsl */ `
uniform vec3 uSun, uGround, uTint; uniform float uHaze, uClouds, uPower, uNight, uDust;
const vec3 R = vec3(5.802e-6, 13.558e-6, 33.1e-6), Z = vec3(.65e-6, 1.881e-6, .085e-6);
const float EARTH = 6371e3, TOP = 6451e3;
float hash(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float noise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); vec2 e = vec2(0, 1);
  return mix(mix(mix(hash(i), hash(i + e.yxx), f.x), mix(hash(i + e.xyx), hash(i + e.yyx), f.x), f.y), mix(mix(hash(i + e.xxy), hash(i + e.yxy), f.x), mix(hash(i + e.xyy), hash(i + e.yyy), f.x), f.y), f.z); }
float leave(vec3 p, vec3 d, float r) { float b = dot(p, d); return -b + sqrt(max(b * b - dot(p, p) + r * r, 0.)); }
/* thickness of air, haze and ozone from p to space */
vec3 above(vec3 p, vec3 d) {
  float l = leave(p, d, TOP) / 8.; vec3 t = vec3(0.);
  for (int i = 0; i < 8; i++) { float h = max(length(p + d * l * (float(i) + .5)) - EARTH, 0.); t += l * vec3(exp(-h / 8000.), exp(-h / 1300.), max(0., 1. - abs(h - 25000.) / 15000.)); }
  return t;
}
vec3 lost(vec3 t) { return exp(-(R * t.x + uHaze / 1300. * 1.1 * t.y + Z * t.z)); }
vec3 air(vec3 d) {
  vec3 p = vec3(0., EARTH + 60., 0.), sum = vec3(0.), t = vec3(0.); float mu = dot(d, uSun), l = leave(p, d, TOP), before = 0.;
  float pr = .0596831 * (1. + mu * mu), g = .76, pm = .1193662 * (1. - g * g) / (2. + g * g) * (1. + mu * mu) / pow(1. + g * g - 2. * g * mu, 1.5);
  for (int i = 0; i < 28; i++) {
    float x = (float(i) + 1.) / 28.; x *= x; float s = l * x, dl = s - before; vec3 q = p + d * (before + s) * .5; before = s;
    float h = max(length(q) - EARTH, 0.); vec3 w = vec3(exp(-h / 8000.), exp(-h / 1300.), max(0., 1. - abs(h - 25000.) / 15000.)) * dl; t += w;
    vec3 seen = lost(t + above(q, uSun));
    // light that was scattered more than once fills the sky from all sides
    vec3 again = lost(t * .8) * lost(vec3(8000., 900., 0.) / (max(uSun.y, 0.) + .42)) * .075 * smoothstep(-.02, .12, uSun.y + .05);
    sum += (R * w.x + uHaze / 1300. * w.y) * again + R * w.x * pr * seen + uHaze / 1300. * w.y * pm * seen;
  }
  // checked against what the air takes from the sun: about half of it comes down as skylight
  return sum * 12.566 * uPower * .155;
}
void main() {
  float a = (uvAt.x - .5) * 6.2831853, b = (1. - uvAt.y) * 3.14159265; vec3 d = vec3(cos(a) * sin(b), cos(b), sin(a) * sin(b));
  vec3 up = normalize(vec3(d.x, max(d.y, .015), d.z)), c = air(up);
  if (d.y > .02 && uClouds > 0.) {
    vec3 q = vec3(d.xz / (d.y + .12) * 1.7, 3.); float n = 0., k = .5; for (int i = 0; i < 5; i++) { n += k * noise(q); q = q * 2.1 + 5.; k *= .5; }
    float cover = smoothstep(1. - uClouds, 1. - uClouds + .22, n * 1.05 + .12) * smoothstep(.02, .2, d.y);
    vec3 lit = lost(above(vec3(0., EARTH + 1500., 0.), uSun)) * uPower * (.42 + .5 * pow(max(dot(d, uSun), 0.), 6.)) * max(uSun.y + .1, .1) / (uSun.y + .25) + air(vec3(0., 1., 0.)) * .9;
    c = mix(c, lit, cover * .85);
  }
  c = mix(c, uTint * (.75 + .5 * pow(max(dot(d, uSun), 0.), 3.)), uDust);
  // below the horizon: the city, brighter where the sun lies on it, pale with distance
  vec3 low = mix(uGround, c * .8, exp(-max(-d.y, 0.) * 14.) * .7);
  o = vec4(mix(c, low, smoothstep(.01, -.02, d.y)), 1.);
}`

/** what is left of the sun after the way through the air */
function sunLeft(height: number, haze: number): THREE.Vector3 {
  const earth = 6371e3, top = 6451e3, s = Math.sin(THREE.MathUtils.degToRad(height)), c = Math.cos(THREE.MathUtils.degToRad(height))
  const l = -earth * s + Math.sqrt(earth * earth * s * s + top * top - earth * earth), n = 200
  let air = 0, mist = 0, ozone = 0
  for (let i = 0; i < n; i++) {
    const d = (l * (i + 0.5)) / n, h = Math.hypot(d * c, earth + d * s) - earth
    air += (Math.exp(-h / 8000) * l) / n; mist += (Math.exp(-h / 1300) * l) / n; ozone += (Math.max(0, 1 - Math.abs(h - 25000) / 15000) * l) / n
  }
  const f = (i: 0 | 1 | 2) => Math.exp(-(RAYLEIGH[i] * air + (haze / 1300) * 1.1 * mist + OZONE[i] * ozone))
  return new THREE.Vector3(f(0), f(1), f(2))
}

export class Sky {
  hour: Hour = HOURS.noon
  /** what the day camera multiplies its picture with, so that white things look nearly white */
  readonly white = new THREE.Vector3(1, 1, 1)
  private now: TimeOfDay | null = null
  private readonly map: Target = target(512, 256, { minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, wrapS: THREE.RepeatWrapping })
  private small: Target | null = null
  readonly pass = new Pass('sky', skyShader, {
    uSun: shared.sfSunDir, uGround: { value: new THREE.Vector3() }, uTint: { value: new THREE.Vector3(0.6, 0.49, 0.33) }, uHaze: { value: 0.2 }, uClouds: { value: 0 },
    uPower: { value: SUN }, uNight: { value: 0 }, uDust: { value: 0 },
  })

  /** the chip has lost its memory (a phone may do that to a page in the background): draw it again */
  forget(): void { this.now = null }

  set(renderer: THREE.WebGLRenderer, time: TimeOfDay): void {
    if (time === this.now) return
    this.now = time
    const h = (this.hour = HOURS[time]), u = this.pass.uniforms
    const e = THREE.MathUtils.degToRad(h.height), a = THREE.MathUtils.degToRad(h.azimuth)
    shared.sfSunDir.value.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e))
    const power = time === 'night' ? MOON : SUN, sun = shared.sfSunColor.value.copy(sunLeft(h.height, h.haze)).multiplyScalar(power)
    if (time === 'night') sun.multiply(new THREE.Vector3(0.82, 0.93, 1.1))
    if (time === 'dust') sun.set(0.3, 0.23, 0.14)
    // the evening as one remembers it: a little more of the low sun than the air would leave
    if (time === 'dusk') sun.multiplyScalar(1.6)
    u.uHaze!.value = h.haze; u.uClouds!.value = h.clouds; u.uPower!.value = power; u.uNight!.value = h.night; u.uDust!.value = time === 'dust' ? 0.93 : 0
    // the city seen from above mirrors about a quarter of what falls on it
    const ground = u.uGround!.value as THREE.Vector3
    ground.copy(sun).multiplyScalar(Math.max(Math.sin(e), 0) * 0.8).addScalar(power * 0.1).multiply(new THREE.Vector3(0.27, 0.25, 0.215))
    // whole floats are the one kind of number that every chip which can draw them can also read back
    const exact = renderer.extensions.has('EXT_color_buffer_float'), small = (this.small ??= target(64, 32, { type: exact ? THREE.FloatType : THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }))
    const clear = renderer.autoClear
    renderer.autoClear = false
    this.pass.draw(renderer, this.map)
    this.pass.draw(renderer, small)
    renderer.autoClear = clear
    this.light(renderer, small, exact)
    shared.sfSky.value = this.map.texture
    shared.sfSkyLod.value = 6.5
    shared.sfNight.value = h.night
    shared.sfHeat.value.set(h.warm, h.kept, h.sky, 0.24)
    shared.sfClouds.value.x = h.shade
    shared.sfAir.value.set(h.air, time === 'dust' ? 1800 : 1200, h.thermalAir, time === 'dust' ? 0.5 : 0.7)
  }

  /** the light of this sky on a surface that faces any way, as nine numbers a colour, and the colours that depend on it */
  private light(renderer: THREE.WebGLRenderer, small: Target, exact: boolean): void {
    const w = 64, hh = 32, read = exact ? new Float32Array(w * hh * 4) : new Uint16Array(w * hh * 4), value = (i: number) => (exact ? read[i]! : THREE.DataUtils.fromHalfFloat(read[i]!))
    renderer.readRenderTargetPixels(small, 0, 0, w, hh, read)
    const sh = shared.sfSh.value, ring = new THREE.Vector3(), all = new THREE.Vector3(), c = new THREE.Vector3()
    for (const v of sh) v.set(0, 0, 0)
    let rings = 0, alls = 0
    for (let y = 0; y < hh; y++) {
      const b = (1 - (y + 0.5) / hh) * Math.PI, area = ((2 * Math.PI) / w) * (Math.PI / hh) * Math.sin(b)
      for (let x = 0; x < w; x++) {
        const a = ((x + 0.5) / w - 0.5) * 2 * Math.PI, dx = Math.cos(a) * Math.sin(b), dy = Math.cos(b), dz = Math.sin(a) * Math.sin(b), i = (y * w + x) * 4
        c.set(value(i), value(i + 1), value(i + 2))
        const basis = [1, dy, dz, dx, dx * dy, dy * dz, 3 * dz * dz - 1, dx * dz, dx * dx - dy * dy]
        basis.forEach((f, k) => sh[k]!.addScaledVector(c, f * area))
        if (dy > 0.05 && dy < 0.35) { ring.add(c); rings++ }
        if (dy > 0) { all.addScaledVector(c, area * dy); alls += area * dy }
      }
    }
    const y0 = 0.282095, y1 = 0.488603, y2 = 1.092548, constants = [y0 * y0, ...[1, 1, 1].map(() => y1 * y1 * (2 / 3)), y2 * y2 / 4, y2 * y2 / 4, 0.315392 ** 2 / 4, y2 * y2 / 4, 0.546274 ** 2 / 4]
    sh.forEach((v, k) => v.multiplyScalar(constants[k]!))
    ring.divideScalar(rings); all.divideScalar(alls)
    // the veil: what the air near the ground throws back towards the camera, bluer than the horizon
    shared.sfAirColor.value.copy(ring).multiplyScalar(0.8).addScaledVector(all, 0.6)
    if (this.now !== 'dust' && this.now !== 'dusk') shared.sfAirColor.value.multiply(new THREE.Vector3(0.86, 1, 1.2))
    // white balance on a grey card in the sun: what lies in the shade of the blue sky then looks blue, as it does to every camera
    const h = Math.max(shared.sfSunDir.value.y, 0.12), card = shared.sfSunColor.value.clone().multiplyScalar(h).addScaledVector(all, 0.45), mean = (card.x + card.y + card.z) / 3
    this.white.set(1, 1, 1).lerp(new THREE.Vector3(mean / card.x, mean / card.y, mean / card.z), this.hour.white)
    // through two kilometres of air real pictures come out a little cool
    this.white.multiply(new THREE.Vector3(0.975, 1, 1.04))
  }
}
