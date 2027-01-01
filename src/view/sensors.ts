/** The two cameras under the drone: what happens between the light (or the heat) that arrives and the picture on the operator's screen. */
import * as THREE from 'three'
import { OPEN, packed } from './calm.ts'
import { ONE, Pass, target, type Target } from './pass.ts'
import { shared } from './surface.ts'

const smallShader = OPEN + /* glsl */ `
uniform sampler2D tIn; uniform float uLog; uniform vec2 uRange;
void main() {
  float sum = 0.; vec2 px = vec2(dFdx(uvAt.x), dFdy(uvAt.y));
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) { vec3 c = opened(textureLod(tIn, uvAt + (vec2(x, y) - 1.5) * .25 * px, 0.).rgb); sum += uLog > .5 ? log2(max(dot(c, vec3(.2126, .7152, .0722)), 1e-7)) : c.r; }
  // sixteen bits in two bytes: plain bytes are what every phone can read back; and once more in one, which can be blended
  float v = clamp((sum / 16. - uRange.x) / uRange.y, 0., 1.) * 255.; o = vec4(floor(v) / 255., fract(v), v / 255., 1.);
}`

/** reads a small copy of the picture back without making anybody wait: the numbers are a few pictures old */
class Probe {
  readonly small: Target
  private readonly w: number; private readonly h: number
  readonly pass: Pass
  private readonly bytes = new Uint8Array(64 * 36 * 4)
  private busy = false
  /** how often somebody could not wait: what was asked before that shows another view, and comes too late */
  private turn = 0
  /** sorted */
  readonly values = new Float32Array(64 * 36)
  fresh = false
  /** `low` and `span`: the numbers that can occur, as binary logarithms with `log` */
  constructor(log: boolean, private readonly low: number, private readonly span: number, upright: boolean) {
    this.w = upright ? 36 : 64; this.h = upright ? 64 : 36
    this.small = target(this.w, this.h, { type: THREE.UnsignedByteType })
    this.pass = new Pass('probe', smallShader, { tIn: { value: null }, uLog: { value: log ? 1 : 0 }, uRange: { value: new THREE.Vector2(low, span) }, ...(log ? packed : { uCode: { value: 0 }, uGain: { value: 1 } }) })
  }

  private odd = false
  look(renderer: THREE.WebGLRenderer, picture: THREE.Texture, now = false): void {
    // nothing that is measured here changes from one picture to the next: every second one is enough
    if ((this.odd = !this.odd) && !now && this.fresh) return
    this.pass.uniforms.tIn!.value = picture
    this.pass.draw(renderer, this.small)
    if (this.busy && !now) return
    const sort = () => {
      for (let i = 0; i < this.values.length; i++) this.values[i] = this.low + (this.span * (this.bytes[i * 4]! + this.bytes[i * 4 + 1]! / 255)) / 255
      this.values.sort(); this.fresh = true; this.busy = false
    }
    if (now) { this.turn++; renderer.readRenderTargetPixels(this.small, 0, 0, this.w, this.h, this.bytes); sort(); return }
    this.busy = true
    const turn = this.turn, mine = (then: () => void) => () => { if (turn === this.turn) then() }
    renderer.readRenderTargetPixelsAsync(this.small, 0, 0, this.w, this.h, this.bytes).then(mine(sort), mine(() => { this.busy = false }))
  }
  at(q: number): number { return this.values[Math.min(this.values.length - 1, Math.floor(q * this.values.length))]! }
}

/* over two kilometres the air is never quite still: seen through the longest lens the picture trembles by a part of a dot */
const SHIMMER = /* glsl */ `
uniform float uShimmer, uClock;
float air1(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1., 0.), vec2(127.1, 311.7)), dot(i + vec2(0., 1.), vec2(127.1, 311.7)), dot(i + 1., vec2(127.1, 311.7)))) * 43758.5453); return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y) - .5; }
vec2 shimmer(vec2 uv, vec2 size) { vec2 p = uv * vec2(size.x / size.y, 1.) * 13.; float t = uClock * 2.3; return uv + uShimmer * vec2(air1(p + vec2(t, -t * .7)) + .5 * air1(p * 2.3 - t * 1.7), air1(p + vec2(9. - t * .8, t)) + .5 * air1(p * 2.3 + 40. + t * 1.4)) / size; }
`

/* Noise of a sensor, in specks two dots wide: read at a slant from the picture of random numbers (surface.ts), each time at another place. Noise as fine as the dots would come out as a grid wherever the page magnifies our picture */
const GRAIN = /* glsl */ `
uniform sampler2D sfGrain;
vec3 grain(vec2 dot_, float t) { vec2 p = mat2(.8, .6, -.6, .8) * dot_ / 512. + fract(t * vec2(.754877, .569840)); return (vec3(textureLod(sfGrain, p, 0.).rg, textureLod(sfGrain, p * 1.13 + .37, 0.).r) - .5) * .54; }
`

// ------------------------------------------------------------------------------------------------------------ day

const brightShader = OPEN + /* glsl */ `
uniform sampler2D tIn; uniform float uOver; // light brighter than this glows
void main() {
  vec2 px = 1. / vec2(textureSize(tIn, 0)); vec3 sum = vec3(0.); float w = 0.;
  for (int i = 0; i < 4; i++) { vec3 c = opened(texture(tIn, uvAt + (vec2(i & 1, i >> 1) * 2. - 1.) * px).rgb); float l = max(max(c.r, c.g), c.b), k = 1. / (1. + l / uOver); sum += min(c * max(l - uOver, 0.) / max(l, 1e-6), vec3(uOver * 5.)) * k; w += k; }
  o = vec4(sum / w, 1.);
}`
const downShader = /* glsl */ `
uniform sampler2D tIn;
void main() { vec2 px = 1. / vec2(textureSize(tIn, 0)); vec3 c = texture(tIn, uvAt).rgb * 4.; for (int i = 0; i < 4; i++) c += texture(tIn, uvAt + (vec2(i & 1, i >> 1) * 2. - 1.) * px * 1.5).rgb; o = vec4(c / 8., 1.); }`
const upShader = /* glsl */ `
uniform sampler2D tIn;
void main() {
  vec2 px = 1.4 / vec2(textureSize(tIn, 0)); vec3 c = texture(tIn, uvAt).rgb * 4.;
  c += 2. * (texture(tIn, uvAt + vec2(px.x, 0.)).rgb + texture(tIn, uvAt - vec2(px.x, 0.)).rgb + texture(tIn, uvAt + vec2(0., px.y)).rgb + texture(tIn, uvAt - vec2(0., px.y)).rgb);
  o = vec4(c / 12., 1.);
}`

const dayShader = SHIMMER + GRAIN + OPEN + /* glsl */ `
uniform sampler2D tIn, tGlow, tLocal; uniform vec3 uWhite, uVeil; uniform float uCalm, uBite, uExposure, uSharp, uTime, uNoise, uGlow, uColour, uBlack, uLocal; uniform vec4 uGlare; uniform vec2 uSide;
/* straight for most of the range, like video; only the last part of the highlights bends over, and very bright things lose their colour */
vec3 curve(vec3 c) {
  float peak = max(c.r, max(c.g, c.b)), knee = .72;
  if (peak > knee) { float room = 1. - knee, p = 1. - room * room / (peak + room - knee); c *= p / peak; c = mix(c, vec3(p), 1. - 1. / (.09 * (peak - p) + 1.)); }
  c = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, uColour);
  c = max(c, 0.); c = mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c));
  c = mix(c, c * c * (3. - 2. * c), uBite);
  return uBlack + (1. - uBlack) * c;
}
/* how bright the surroundings are, in stops: a very coarse copy of the picture, blended smoothly */
float around(vec2 uv) {
  vec2 s = vec2(textureSize(tLocal, 0)), p = uv * s - .5, f = fract(p); p = floor(p) + .5;
  vec2 a = f * f, b = a * f, w0 = (-b + 3. * a - 3. * f + 1.) / 6., w1 = (3. * b - 6. * a + 4.) / 6., w2 = (-3. * b + 3. * a + 3. * f + 1.) / 6., w3 = b / 6., g0 = w0 + w1, g1 = w2 + w3, h0 = (w1 / g0 - 1. + p) / s, h1 = (w3 / g1 + 1. + p) / s;
  return (g0.y * (g0.x * texture(tLocal, h0).b + g1.x * texture(tLocal, vec2(h1.x, h0.y)).b) + g1.y * (g0.x * texture(tLocal, vec2(h0.x, h1.y)).b + g1.x * texture(tLocal, h1).b)) * 28. - 20.;
}
/* between the dots of the sum: a curve through four of them each way, five reads */
vec3 between(vec2 uv, vec2 size) {
  vec2 p = uv * size, c = floor(p - .5) + .5, f = p - c, f2 = f * f, f3 = f2 * f, w0 = -.5 * f3 + f2 - .5 * f, w1 = 1.5 * f3 - 2.5 * f2 + 1., w3 = .5 * f3 - .5 * f2, w12 = 1. - w0 - w3;
  vec2 a = (c - 1.) / size, b = (c + (w12 - w1) / w12) / size, d = (c + 2.) / size; float u = w12.x * w0.y, l = w0.x * w12.y, m = w12.x * w12.y, r = w3.x * w12.y, o = w12.x * w3.y;
  return max((texture(tIn, vec2(b.x, a.y)).rgb * u + texture(tIn, vec2(a.x, b.y)).rgb * l + texture(tIn, b).rgb * m + texture(tIn, vec2(d.x, b.y)).rgb * r + texture(tIn, vec2(b.x, d.y)).rgb * o) / (u + l + m + r + o), 0.);
}
/* light bent as in the sum (calm.ts), which is close to how a screen shows it: here edges and colours are worked on */
vec3 bend(vec3 c) { c = max(c, 0.); return sqrt(uGain * c / (1. + uGain * max(c.r, max(c.g, c.b)))); }
vec3 straight(vec3 e) { e *= e; return e / (uGain * max(1. - max(e.r, max(e.g, e.b)), .002)); }
void main() {
  vec2 size = vec2(textureSize(tIn, 0)), px = 1. / size, at = shimmer(uvAt, size), v = uvAt - .5; float corner = dot(v, v) * 2.; corner *= corner; // 1 in the corners: no lens is as sharp there as in the middle
  vec3 a = vec3(0.), b = vec3(0.);
  for (int i = 0; i < 4; i++) { vec2 q = vec2(i & 1, i >> 1) * 2. - 1.; b += texture(tIn, at + q * px * (1.5 + .7 * corner)).rgb; }
  // the sum has the dots of the screen: only where the air trembles does one look between them
  if (uCalm > .5) a = uShimmer > .08 ? between(at, size) : texelFetch(tIn, ivec2(gl_FragCoord.xy), 0).rgb;
  else {
    // Between our dots and those of the screen lies no whole number. Four reads a third of a dot away from the place keep fine things equally sharp everywhere, one read would not
    for (int i = 0; i < 4; i++) a += texture(tIn, at + (vec2(i & 1, i >> 1) * 2. - 1.) * px * (.36 + .7 * corner)).rgb * .25;
  }
  b *= .25; if (uCode < .5) { a = bend(a); b = bend(b); }
  // the electronics make edges a little harder; and a video signal carries colour more coarsely than brightness
  float ya = dot(a, vec3(.299, .587, .114)), yb = dot(b, vec3(.299, .587, .114));
  a = clamp(a + ((b - yb) - (a - ya)) * .65 + clamp((ya - yb) * uSharp, -.08, .08), 0., .999);
  a = max(straight(a) - uVeil, 0.); b = max(straight(b) - uVeil, 0.);
  // the electronics lift what differs from its surroundings, so that walls in sun and shade stand apart even through two kilometres of air
  float own = log2(max(dot(b, vec3(.2126, .7152, .0722)), 1e-7)), lift = exp2(clamp(own - log2(max(exp2(around(uvAt)) - dot(uVeil, vec3(.2126, .7152, .0722)), 1e-7)), -2.2, 1.6) * uLocal);
  vec3 k = uExposure * uWhite * lift, glow = texture(tGlow, uvAt).rgb * uGlow;
  // light of the sun that strays about in the lens: a warm breath over the side of the picture that looks towards it
  glow += uGlare.rgb * uGlare.a * max(.5 + dot(v, uSide), 0.);
  vec3 c = curve((a + glow) * k) * (1. - .16 * dot(v, v));
  // grain of the sensor: more in the dark parts when the gain is up, with a little colour
  vec3 n = grain(floor(gl_FragCoord.xy), fract(uTime * 7.13) * 91.7);
  c += (n.z * 1.9 + n * .9) * uNoise * mix(1.25, .6, smoothstep(0., .8, dot(c, vec3(.3, .6, .1))));
  o = vec4(c, 1.);
}`

export class DayCamera {
  private readonly probe: Probe
  private readonly glow: Target[] = []
  private readonly bright = new Pass('bright', brightShader, { tIn: { value: null }, uOver: { value: 1 }, ...packed })
  private readonly down = new Pass('down', downShader, { tIn: { value: null } })
  private readonly up = new Pass('up', upShader, { tIn: { value: null } }, { blending: THREE.AdditiveBlending, transparent: true })
  private readonly out = new Pass('day', dayShader, {
    sfGrain: shared.sfGrain, tIn: { value: null }, tGlow: { value: null }, uWhite: { value: new THREE.Vector3(1, 1, 1) }, ...packed, uCalm: { value: 0 }, uBite: { value: 0.36 }, uExposure: { value: 1 }, uSharp: { value: 0.55 }, uVeil: { value: new THREE.Vector3() }, uTime: { value: 0 },
    uNoise: { value: 0.012 }, uGlow: { value: 0.05 }, uColour: { value: 1.12 }, uBlack: { value: 0.012 }, uShimmer: { value: 0 }, uClock: { value: 0 }, tLocal: { value: null }, uLocal: { value: 0.2 }, /** colour and strength of stray sunlight, and where in the picture the sun is */ uGlare: { value: new THREE.Vector4() }, uSide: { value: new THREE.Vector2() },
  })
  /** no grain and no stray light, for a picture that has to be small as a file */
  clean = false
  /** the picture is a sum of many (calm.ts) and has all the dots of the screen */
  calm = false
  /** for tests: how much it is sharpened; null: as usual */
  sharp: number | null = null
  /** stops of light, and the light that lies over everything and is taken off as black */
  stops: number | null = null
  veil = 0

  /** `glows`: light runs over around very bright things; a phone does without */
  constructor(width: number, height: number, private readonly glows: boolean, before?: DayCamera) { if (before) { this.stops = before.stops; this.veil = before.veil } this.probe = new Probe(true, -20, 28, height > width); if (glows) for (let i = 1; i <= 5; i++) this.glow.push(target(width / 2 ** i, height / 2 ** i)) }
  /** stray light of the sun: the more, the more the camera looks towards it, and on that side of the picture */
  towards(camera: THREE.Camera): void {
    const e = camera.matrixWorld.elements, s = shared.sfSunDir.value, c = shared.sfSunColor.value, on = (i: number) => e[i]! * s.x + e[i + 1]! * s.y + e[i + 2]! * s.z, k = Math.max(0.5 - 0.5 * on(8), 0)
    ;(this.out.uniforms.uSide!.value as THREE.Vector2).set(on(0), on(4)); (this.out.uniforms.uGlare!.value as THREE.Vector4).set(c.x, c.y, c.z, this.clean ? 0 : 0.018 * k * k * Math.min(1, s.y * 2.2))
  }

  /** the steps before the last one, and the last one, which draws to the page */
  get passes(): Pass[] { return this.glows ? [this.probe.pass, this.bright, this.down, this.up] : [this.probe.pass] }
  get last(): Pass { return this.out }

  /**
   * `hour`: how far the exposure can go, how bright the middle shall be, and what is usual; `still`: settle at once, for single pictures; `hold`: something bright or
   * dark stands in the way for a while and must not change how the rest looks; `measured`: false: take what is usual at this hour, nothing can be measured yet
   */
  draw(renderer: THREE.WebGLRenderer, picture: Target, to: Target | null, white: THREE.Vector3, hour: { gain: [number, number]; key: number; start: [number, number]; night: number; haze: number }, dt: number, time: number, still: boolean, shimmer: number, hold: boolean, measured: boolean): void {
    const { gain, key } = hour, late = Math.min(hour.night * 2.5, 1)
    // by day the shade is open and the air pale, as on photographs from up there; in the evening and at night it may be deep
    this.out.uniforms.uBite!.value = 0.24 + 0.12 * late
    this.out.uniforms.uSharp!.value = this.sharp ?? (this.calm ? 0.66 : 0.55); this.out.uniforms.uCalm!.value = this.calm ? 1 : 0
    this.out.uniforms.uShimmer!.value = shimmer; this.out.uniforms.uClock!.value = time % 500
    if (measured) this.probe.look(renderer, picture.texture, still); else [this.stops, this.veil] = hour.start
    if (this.probe.fresh) {
      let sum = 0, n = 0
      const v = this.probe.values, dark = 2 ** this.probe.at(0.006)
      // By day the picture stays as it is, with the breath of blue over what is far: taken off everywhere alike, near shade would turn brown. In dust and in the evening the electronics take a part of the veil off
      const share = hour.haze > 1 ? 0.39 : 0.48 * late, veil = Math.min(dark * share, 2 ** this.probe.at(0.5) * 0.5)
      for (let i = Math.floor(v.length * 0.08); i < v.length * 0.95; i++) { sum += Math.log2(Math.max(2 ** v[i]! - veil, 1e-7)); n++ }
      // the middle of the picture goes to a video grey, but bright walls and sand must keep their drawing
      const middle = Math.log2(key) - sum / n, top = Math.log2(1.02) - Math.log2(2 ** this.probe.at(0.985) - veil)
      // where everything is equally dull the picture is pulled up a little, so that it does not stay grey
      const want = THREE.MathUtils.clamp(Math.min(middle + Math.max(top - middle, 0) * 0.3, top + 0.35), Math.log2(gain[0]), Math.log2(gain[1]))
      const k = this.stops === null || still ? 1 : 1 - Math.exp(-dt / (hold ? 12 : 0.45))
      this.stops = (this.stops ?? want) + (want - (this.stops ?? want)) * k
      this.veil += (veil - this.veil) * k
    }
    const exposure = 2 ** (this.stops ?? 0), u = this.out.uniforms
    if (this.glows) {
      this.bright.uniforms.tIn!.value = picture.texture; this.bright.uniforms.uOver!.value = 1.3 / exposure
      this.bright.draw(renderer, this.glow[0]!)
      for (let i = 1; i < 5; i++) { this.down.uniforms.tIn!.value = this.glow[i - 1]!.texture; this.down.draw(renderer, this.glow[i]!) }
      for (let i = 4; i > 0; i--) { this.up.uniforms.tIn!.value = this.glow[i]!.texture; this.up.draw(renderer, this.glow[i - 1]!) }
      u.tGlow!.value = this.glow[0]!.texture
    } else u.uGlow!.value = 0
    u.tLocal!.value = this.probe.small.texture; u.tIn!.value = picture.texture; (u.uWhite!.value as THREE.Vector3).copy(white); u.uExposure!.value = exposure; u.uTime!.value = time
    // the air between is blue: taken off in its own colour, or leaves and shadows would keep a blue breath. Dust and evening gold stay as they are
    const air = shared.sfAirColor.value, level = (u.uVeil!.value as THREE.Vector3).set(1, 1, 1)
    if (air.z > air.x) level.copy(air).divideScalar(Math.max(0.2126 * air.x + 0.7152 * air.y + 0.0722 * air.z, 1e-6))
    level.multiplyScalar(this.veil)
    const high = THREE.MathUtils.clamp(Math.log2(exposure / 2) / 3.5, 0, 1)
    u.uNoise!.value = this.clean ? 0 : 0.016 + 0.085 * high * high; u.uColour!.value = 1.2 - 0.08 * late - 0.65 * high; u.uBlack!.value = 0.012 + 0.03 * high
    this.out.draw(renderer, to)
  }
  dispose(): void { for (const t of [this.probe.small, ...this.glow]) t.dispose() }
}

// ------------------------------------------------------------------------------------------------------------ thermal

/** elements of the detector along the short side of the picture, whichever way the phone is held */
const SHORT = 512
const BINS = 64

const detectorShader = GRAIN + OPEN + /* glsl */ `
uniform sampler2D tIn; uniform float uFrame, uGrain;
float hash(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
void main() {
  // every element of the detector collects the heat of its patch and a little of its neighbours'
  vec2 cell = vec2(dFdx(uvAt.x), dFdy(uvAt.y)); float t = 0., w = 0.;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { float k = exp(-float(x * x + y * y) * .3); t += k * min(opened(texture(tIn, uvAt + vec2(x, y) * .6 * cell).rgb).r, 900.); w += k; }
  vec2 g = floor(gl_FragCoord.xy);
  float n = grain(g, uFrame).x * 3.2;
  float columns = (hash(vec3(g.x, 1.7, 4.)) - .5) * .32 + (hash(vec3(floor(g.x / 2.), 7.7, 9.)) - .5) * .26 + (hash(vec3(g.x, 3.1, floor(uFrame / 9.))) - .5) * .16;
  o = vec4(t / w + uGrain * (n * 1.1 + columns), 0., 0., 1.);
}`
const gaussShader = /* glsl */ `
uniform sampler2D tIn; uniform vec2 uStep; uniform float uTop;
void main() { vec2 px = uStep / vec2(textureSize(tIn, 0)); float t = 0., w = 0.; for (int i = -5; i <= 5; i++) { float k = exp(-float(i * i) * .09); t += k * min(texture(tIn, uvAt + px * float(i) * 1.0).r, uTop); w += k; } o = vec4(t / w, 0., 0., 1.); }`
const thermalShader = SHIMMER + /* glsl */ `
uniform sampler2D tIn, tWide, tHalo, tCurve; uniform float uLow, uHigh, uDetail, uInvert, uFlash, uEnd; // uEnd: where the curve ends
float soft(vec2 uv) { // the same four reads as in the day camera: the elements of the detector must not come out as a grid
  float t = 0.; for (int i = 0; i < 4; i++) t += texture(tIn, uv + (vec2(i & 1, i >> 1) * 2. - 1.) * .36 / vec2(textureSize(tIn, 0))).r; return t * .25;
}
void main() {
  vec2 at = shimmer(uvAt, vec2(textureSize(tIn, 0)) * 2.); float t = soft(at), wide = texture(tWide, at).r, halo = texture(tHalo, at).r, range = uHigh - uLow;
  float v = (t - uLow) / range; v = v < 0. ? v : v > 1. ? uEnd + (v - 1.) * (1.5 - uEnd) : texture(tCurve, vec2(v * .984375 + .0078125, .5)).r;
  // the electronics lift what differs from its surroundings; around very hot things that leaves a dark ring
  v += uDetail * clamp((t - wide) / range, -.35, .35);
  v += .10 * clamp((halo - uHigh) / range, 0., 1.6) * step(t, uHigh);
  v = v < .06 ? .06 * exp((v - .06) / .06 * .9) : v > .9 ? 1. - .1 * exp(-(v - .9) / .1 * .8) : v;
  v = mix(clamp(v, 0., 1.), 1., uFlash);
  v = mix(v, 1. - v, uInvert);
  v = .035 + .93 * v;
  o = vec4(vec3(v), 1.);
}`

export class ThermalCamera {
  private readonly probe: Probe
  private readonly detector: Target; private readonly half: Target; private readonly wide: Target; private readonly halo: Target; private readonly spare: Target
  private readonly read = new Pass('detector', detectorShader, { sfGrain: shared.sfGrain, tIn: { value: null }, uFrame: { value: 0 }, uGrain: { value: 0.075 }, ...packed })
  private readonly gauss = new Pass('gauss', gaussShader, { tIn: { value: null }, uStep: { value: new THREE.Vector2() }, uTop: { value: 1e4 } })
  private readonly out = new Pass('thermal', thermalShader, {
    tIn: { value: null }, tWide: { value: null }, tHalo: { value: null }, tCurve: { value: null }, uLow: { value: 0 }, uHigh: { value: 10 }, uDetail: { value: 0.5 }, uInvert: { value: 0 }, uFlash: { value: 0 }, uEnd: { value: 1 }, uShimmer: { value: 0 }, uClock: { value: 0 },
  })
  low: number | null = null
  high = 10
  /** no noise, for tests */
  clean = false
  get passes(): Pass[] { return [this.read, this.gauss] }
  get last(): Pass { return this.out }
  /** from coldest to warmest: how bright. Temperatures that fill much of the picture get much of the contrast */
  private readonly bright = Float32Array.from({ length: BINS }, (_, i) => i / (BINS - 1))
  private readonly count = new Float32Array(BINS)
  private readonly curve = new THREE.DataTexture(new Uint16Array(BINS), BINS, 1, THREE.RedFormat, THREE.HalfFloatType)

  constructor(width: number, height: number, before?: ThermalCamera) {
    if (before) { this.low = before.low; this.high = before.high; this.bright.set(before.bright) }
    this.probe = new Probe(false, -64, 256, height > width)
    const k = Math.min(1, SHORT / Math.min(width, height)), w = width * k, h = height * k
    this.curve.minFilter = this.curve.magFilter = THREE.LinearFilter
    this.out.uniforms.tCurve!.value = this.curve
    // a temperature is one number: in the room of four all these steps would take seven megabytes
    const t = (w: number, h: number) => target(w, h, ONE)
    this.detector = t(w, h); this.half = t(w / 2, h / 2); this.wide = t(w / 2, h / 2); this.halo = t(w / 4, h / 4); this.spare = t(w / 4, h / 4)
  }

  /** `flash` 0..1: the detector is blinded */
  draw(renderer: THREE.WebGLRenderer, picture: Target, to: Target | null, black: boolean, dt: number, frame: number, still: boolean, flash: number, time: number, shimmer: number, hold: boolean): void {
    this.out.uniforms.uShimmer!.value = shimmer; this.out.uniforms.uClock!.value = time % 500
    this.read.uniforms.tIn!.value = picture.texture; this.read.uniforms.uFrame!.value = frame % 997
    // the electronics turn the gain up until the picture is full, and the noise with it
    this.read.uniforms.uGrain!.value = this.clean ? 0 : 0.06 + 0.031 * (this.high - (this.low ?? 0))
    this.read.draw(renderer, this.detector)
    this.probe.look(renderer, this.detector.texture, still)
    if (this.probe.fresh) {
      const p = this.probe
      // from the coolest to the warmest hundredth, but never so narrow that a calm street turns to noise, nor so wide that one fire turns it black
      let low = p.at(0.015), high = p.at(0.985)
      const middle = p.at(0.5), hot = p.at(0.999)
      high = Math.max(high, Math.min(hot, middle + 13) * 0.75 + high * 0.25)
      high = Math.min(high, middle + 18); low = Math.max(low, middle - 8.5)
      const least = 9
      // A street at night differs by less than that. Then the middle of what is seen keeps its brightness: the few cold lawns that come into the picture or leave it must not change everything else
      if (high - low < least) { low = THREE.MathUtils.clamp(middle - least * 0.47, high - least, low); high = low + least }
      const k = this.low === null || still ? 1 : 1 - Math.exp(-dt / (hold ? 6 : 0.35))
      this.low = (this.low ?? low) + (low - (this.low ?? low)) * k; this.high += (high - this.high) * k
      this.spread(k)
    }
    const g = this.gauss.uniforms, step = g.uStep!.value as THREE.Vector2, blur = (from: Target, over: Target, into: Target, size: number, top: number) => {
      g.uTop!.value = top; g.tIn!.value = from.texture; step.set(size, 0); this.gauss.draw(renderer, over); g.tIn!.value = over.texture; step.set(0, size); this.gauss.draw(renderer, into)
    }
    blur(this.detector, this.half, this.wide, 2.2, this.high + 6)
    blur(this.detector, this.spare, this.halo, 1.6, 400)
    const u = this.out.uniforms
    u.tIn!.value = this.detector.texture; u.tWide!.value = this.wide.texture; u.tHalo!.value = this.halo.texture; u.uLow!.value = this.low ?? 0; u.uHigh!.value = this.high; u.uInvert!.value = black ? 1 : 0; u.uFlash!.value = flash
    u.uEnd!.value = this.bright[BINS - 1]!
    this.out.draw(renderer, to)
  }

  /**
   * Half straight, half by how often each temperature occurs; nothing that is rare is pushed together completely. At night walls and crowns are nearly as warm as people
   * and would come out nearly as bright: there the last part of the brightness is kept for the warmest fortieth of the picture, and a man glows
   */
  private spread(k: number): void {
    const { count, bright } = this, v = this.probe.values, low = this.low!, scale = (BINS - 1) / (this.high - low), most = (2.6 * v.length) / BINS, kept = 0.22 * shared.sfNight.value, edge = (this.probe.at(0.975) - low) / (this.high - low)
    count.fill(0)
    for (const t of v) { const i = Math.round((t - low) * scale); if (i >= 0 && i < BINS) count[i]!++ }
    let sum = 0, all = 0
    for (let i = 0; i < BINS; i++) { count[i] = Math.min(count[i]!, most) + 0.12 * most; all += count[i]! }
    const out = this.curve.image.data as Uint16Array
    for (let i = 0; i < BINS; i++) {
      sum += count[i]!
      const x = i / (BINS - 1), want = (0.38 * x + 0.62 * ((sum - count[i]! * 0.5) / all)) * (1 - kept) + kept * Math.max((x - edge) / Math.max(1 - edge, 0.02), 0)
      bright[i] = bright[i]! + (want - bright[i]!) * k
      out[i] = THREE.DataUtils.toHalfFloat(bright[i]!)
    }
    this.curve.needsUpdate = true
  }
  dispose(): void { this.curve.dispose(); for (const t of [this.probe.small, this.detector, this.half, this.wide, this.halo, this.spare]) t.dispose() }
}
