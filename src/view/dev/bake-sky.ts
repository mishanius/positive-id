/**
 * Makes public/sky/<hour>.bin: the sky of every hour, worked out once at home. One small model of the air gives everything that belongs together:
 * the colour of the sun, the sky that is mirrored in windows and cars, the light in the shade, and the veil between the camera and the ground.
 * window.sky(hour) on the test page; again only when HOURS or this file change.
 */
import * as THREE from 'three'
import type { TimeOfDay } from '../../contracts.ts'
import { Pass, target } from '../pass.ts'
import { HOURS, NUMBERS, SKY } from '../sky.ts'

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


/** three colours share one exponent: nine bits each, five for the exponent */
function packed(r: number, g: number, b: number): number {
  const top = Math.max(r, g, b, 1e-9), e = Math.max(-16, Math.floor(Math.log2(top))) + 16
  let step = 2 ** (e - 24), up = e
  if (Math.round(top / step) > 511) { step *= 2; up++ }
  const q = (v: number) => Math.min(511, Math.max(0, Math.round(v / step)))
  return ((up << 27) | (q(b) << 18) | (q(g) << 9) | q(r)) >>> 0
}

export function bakeSky(renderer: THREE.WebGLRenderer, time: TimeOfDay): string {
  const h = HOURS[time], e = THREE.MathUtils.degToRad(h.height), a = THREE.MathUtils.degToRad(h.azimuth), direction = new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e))
  const power = time === 'night' ? MOON : SUN, sun = sunLeft(h.height, h.haze).multiplyScalar(power)
  if (time === 'night') sun.multiply(new THREE.Vector3(0.82, 0.93, 1.1))
  if (time === 'dust') sun.set(0.3, 0.23, 0.14)
  // the evening as one remembers it: a little more of the low sun than the air would leave
  if (time === 'dusk') sun.multiplyScalar(1.6)
  // the city seen from above mirrors about a quarter of what falls on it
  const ground = sun.clone().multiplyScalar(Math.max(Math.sin(e), 0) * 0.8).addScalar(power * 0.1).multiply(new THREE.Vector3(0.27, 0.25, 0.215))
  const pass = new Pass('sky', skyShader, { uSun: { value: direction }, uGround: { value: ground }, uTint: { value: new THREE.Vector3(0.6, 0.49, 0.33) }, uHaze: { value: h.haze }, uClouds: { value: h.clouds }, uPower: { value: power }, uNight: { value: h.night }, uDust: { value: time === 'dust' ? 0.93 : 0 } })
  // four times finer than the file, then the mean of every sixteen
  const w = SKY.width, hh = SKY.height, W = w * 4, fine = target(W, hh * 4, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), read = new Float32Array(W * hh * 4 * 4)
  pass.draw(renderer, fine); renderer.readRenderTargetPixels(fine, 0, 0, W, hh * 4, read); renderer.setRenderTarget(null)
  let level = new Float32Array(w * hh * 3), lw = w, lh = hh
  for (let y = 0; y < hh * 4; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) level[((y >> 2) * w + (x >> 2)) * 3 + c]! += read[(y * W + x) * 4 + c]! / 16

  // away from a low sun the sky is deep blue; the small model of the air above, and its clouds, leave it grey and a little red
  if (time === 'dusk') for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    const b = (1 - (y + 0.5) / hh) * Math.PI, a = ((x + 0.5) / w - 0.5) * 2 * Math.PI, to = Math.max(Math.cos(a) * Math.sin(b) * direction.x + Math.cos(b) * direction.y + Math.sin(a) * Math.sin(b) * direction.z, 0) ** 3
    ;[0.52, 0.8, 1.22].forEach((t, k) => { level[(y * w + x) * 3 + k]! *= t + (1 - t) * to })
  }

  const sh = Array.from({ length: 9 }, () => new THREE.Vector3()), ring = new THREE.Vector3(), all = new THREE.Vector3(), c = new THREE.Vector3()
  let rings = 0, alls = 0
  for (let y = 0; y < hh; y++) {
    const b = (1 - (y + 0.5) / hh) * Math.PI, area = ((2 * Math.PI) / w) * (Math.PI / hh) * Math.sin(b)
    for (let x = 0; x < w; x++) {
      const a = ((x + 0.5) / w - 0.5) * 2 * Math.PI, dx = Math.cos(a) * Math.sin(b), dy = Math.cos(b), dz = Math.sin(a) * Math.sin(b)
      c.fromArray(level, (y * w + x) * 3)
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
  const veil = ring.clone().multiplyScalar(0.8).addScaledVector(all, 0.6)
  // the low sun of the morning makes the air pale, at noon it is blue
  const blue = time === 'morning' ? 0.2 : time === 'afternoon' ? 0.7 : 1, tint = (r: number, b: number) => new THREE.Vector3(1 + (r - 1) * blue, 1, 1 + (b - 1) * blue)
  if (time !== 'dust' && time !== 'dusk') veil.multiply(tint(0.86, 1.2))
  // white balance on a grey card in the sun: what lies in the shade of the blue sky then looks blue, as it does to every camera
  const noon = time === 'noon', card = sun.clone().multiplyScalar(Math.max(direction.y, 0.12)).addScaledVector(all, noon ? 1 : 0.45), mean = noon ? card.y : (card.x + card.y + card.z) / 3
  const white = new THREE.Vector3(1, 1, 1).lerp(new THREE.Vector3(mean / card.x, mean / card.y, mean / card.z), h.white)
  // at noon a grey street is grey, on real pictures too; the lower sun leaves them a little cool
  if (!noon) white.multiply(tint(0.975, 1.04))

  const numbers = Float32Array.from([...sh.flatMap((v) => v.toArray()), ...sun.toArray(), ...veil.toArray(), ...white.toArray()]), texels: number[] = []
  if (numbers.length !== NUMBERS) throw new Error('the file and its reader do not agree')
  for (;;) {
    for (let i = 0; i < lw * lh; i++) texels.push(packed(level[i * 3]!, level[i * 3 + 1]!, level[i * 3 + 2]!))
    if (lw === 1 && lh === 1) break
    const nw = Math.max(1, lw >> 1), nh = Math.max(1, lh >> 1), next = new Float32Array(nw * nh * 3)
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) for (let k = 0; k < 3; k++) {
      let sum = 0
      for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) sum += level[(Math.min(y * 2 + j!, lh - 1) * lw + Math.min(x * 2 + i!, lw - 1)) * 3 + k]!
      next[(y * nw + x) * 3 + k] = sum / 4
    }
    level = next; lw = nw; lh = nh
  }
  const bytes = new Uint8Array(numbers.byteLength + texels.length * 4)
  bytes.set(new Uint8Array(numbers.buffer)); bytes.set(new Uint8Array(Uint32Array.from(texels).buffer), numbers.byteLength)
  let text = ''
  for (const b of bytes) text += String.fromCharCode(b)
  return btoa(text)
}
