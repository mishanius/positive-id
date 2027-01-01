/**
 * Calms the picture down and makes it sharp. In the wide view houses, trees, cars and painted lines are finer than a dot, and every dot shows by chance this or that of them, another one with
 * every step of the drone. So the camera looks past its place by a part of a dot, each time by another, and the pictures of the last half second are added up, each moved to where its things
 * are now. The sum has all the dots of the screen, more than the city is drawn with: each picture brings some of them nearer to the truth. What moves by itself (people, driving cars, smoke)
 * is taken from the present picture alone.
 */
import * as THREE from 'three'
import { Pass, target, TEN, type Target } from './pass.ts'

/** so much is added up, in samples that fell right on a dot: about sixteen pictures */
const MOST = 11

/**
 * The sum, and what goes into it, is kept with ten bits for each colour, four bytes a dot: light is bent so that the steps are as fine in the shade as in the sun, and a temperature, which stands there three times, is
 * pressed together the more the hotter it is. Whoever writes it uses PACK, whoever reads it OPEN. `uCode`: 0 plain, 1 light, 2 temperatures; `uGain`: what the day camera usually takes at this hour
 */
export const packed = { uCode: { value: 0 }, uGain: { value: 1 } }
export const PACK = /* glsl */ `
uniform float uCode, uGain;
/* one glint of the sun must not outweigh fifteen calm dots: 0 .. 1, however bright */
vec3 tone(vec3 c) { if (uCode > 1.5) { float t = max(c.r, -30.); return vec3((t + 30.) / (t + 110.)); } c = max(c, 0.); return uGain * c / (1. + uGain * max(c.r, max(c.g, c.b))); }
vec3 shut(vec3 t) { return uCode > 1.5 ? t : sqrt(max(t, 0.)); }
/* what lies between two steps of ten bits is decided by dice, so that nothing gets stuck and no stairs are seen */
vec3 dice(float turn) { float r = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * turn, vec2(.06711056, .00583715)))); return fract(vec3(r, r * 5.7 + .33, r * 9.3 + .71)) - .5; }
`
export const OPEN = /* glsl */ `
uniform float uCode, uGain;
vec3 opened(vec3 e) {
  if (uCode < .5) return e;
  if (uCode > 1.5) { float t = dot(e, vec3(1. / 3.)); return vec3((110. * t - 30.) / max(1. - t, .001), 0., 0.); }
  e *= e; return e / (uGain * max(1. - max(e.r, max(e.g, e.b)), .002));
}
`

const shader = PACK + /* glsl */ `
uniform sampler2D tNow, tDepth, tThen; uniform mat4 uThen; uniform vec2 uJitter; uniform float uMost, uJoined, uSmoke, uFrame, uFine;
vec3 open_(vec3 e) { return uCode > 1.5 ? e : e * e; }
/* between the dots of a picture by a curve through four of them each way, five reads: a plain blend would blur the last sum a little more with every step. Temperatures count from that of the air, at night most are below it: never cut them off at nought */
vec4 between(sampler2D t, vec2 uv, vec2 size) {
  vec2 p = uv * size, c = floor(p - .5) + .5, f = p - c, f2 = f * f, f3 = f2 * f, w0 = -.5 * f3 + f2 - .5 * f, w1 = 1.5 * f3 - 2.5 * f2 + 1., w3 = .5 * f3 - .5 * f2, w12 = 1. - w0 - w3;
  vec2 a = (c - 1.) / size, b = (c + (w12 - w1) / w12) / size, d = (c + 2.) / size; vec4 mid = texture(t, b);
  float u = w12.x * w0.y, l = w0.x * w12.y, m = w12.x * w12.y, r = w3.x * w12.y, o = w12.x * w3.y;
  return vec4(max((texture(t, vec2(b.x, a.y)).rgb * u + texture(t, vec2(a.x, b.y)).rgb * l + mid.rgb * m + texture(t, vec2(d.x, b.y)).rgb * r + texture(t, vec2(b.x, d.y)).rgb * o) / (u + l + m + r + o), uCode > 1.5 ? -99. : 0.), mid.a);
}
/* light between 0 and 1 of a dot of the drawn picture. moves: it moves by itself; here: smoke lies over it. The join has written both into two bits: 0 moves, then how much is seen through the smoke */
vec3 look(ivec2 q, inout float moves, inout float here) {
  vec4 s = texelFetch(tNow, q, 0);
  if (uJoined > .5) { moves = max(moves, step(s.a, .17)); here = max(here, 1.5 - 1.5 * s.a); return open_(s.rgb); }
  moves = max(moves, uCode > 1.5 ? s.g : s.a - 1.2); return tone(s.rgb);
}
void main() {
  // how the dots of the drawn picture lie around this dot of the screen
  vec2 few = vec2(textureSize(tNow, 0)), all_ = vec2(textureSize(tThen, 0)), at = uvAt * few; ivec2 top = ivec2(few) - 1, base = clamp(ivec2(at), ivec2(0), top);
  vec3 sum = vec3(0.), one = vec3(0.), two = vec3(0.); float w = 0., moves = 0., here = 0.; vec2 off = vec2(base) + .5 - uJitter - at;
  // the nearest one and its four neighbours: this runs for every dot of the screen, and every read counts for the warmth of a phone
  for (int i = 0; i < 5; i++) {
    ivec2 to = i == 0 ? ivec2(0) : i < 3 ? ivec2(2 * i - 3, 0) : ivec2(0, 2 * i - 7); vec3 c = look(clamp(base + to, ivec2(0), top), moves, here); vec2 d = off + vec2(to);
    // the nearer a sample is to the middle of this dot, the more it says about it: as exp(-uFine * dot(d, d)), but cheaper
    float k = max(1. - uFine * .2175 * dot(d, d), 0.); k *= k; k *= k; sum += c * k; w += k; one += c; two += c * c;
  }
  vec4 then = uThen * vec4(uvAt * 2. - 1., texelFetch(tDepth, base, 0).r * 2. - 1., 1.); vec2 was = then.xy / then.w * .5 + .5; float speed = length((was - uvAt) * all_);
  vec4 h = speed < .02 ? texelFetch(tThen, ivec2(gl_FragCoord.xy), 0) : between(tThen, was, all_); h.rgb = open_(h.rgb);
  // nothing is known of what comes in at the rim, and of what somebody has walked away from. What moves is never added up, not even twice: a man in his stride would be a blur
  float n = moves > .15 || was.x < 0. || was.y < 0. || was.x > 1. || was.y > 1. ? 0. : min(h.a * h.a * ${MOST}., uMost);
  // what differs too much from everything around it here belongs to something that is no longer in this place
  vec3 mean = one / 5., wide = sqrt(max(two / 5. - mean * mean, 0.)) * mix(3.5, 1.4, smoothstep(.07, 1.3, speed)) + .002; h.rgb = clamp(h.rgb, mean - wide, mean + wide);
  w = min(w, 1.); vec3 now = sum / max(w, 1e-4);
  if (n < 2.5) {
    // what has hardly any past is drawn from the present picture, by a curve through its dots
    vec3 plain = between(tNow, (at + uJitter) / few, few).rgb; now = mix(uJoined > .5 ? open_(plain) : tone(plain), now, smoothstep(0., 2.5, n) * smoothstep(.02, .2, w));
  }
  float a = n > 0. ? max(w / (n + w), uSmoke * min(here, 1.)) : 1.;
  // the count of samples has only four steps
  vec3 by = dice(uFrame); o = vec4(shut(mix(h.rgb, now, a)) + by / 1023., (moves > .15 ? 0. : sqrt(min(n + w, max(uMost, 1.)) / ${MOST}.)) + by.x * .3333);
}`

/** parts of a dot, as evenly spread as possible however many of them one takes */
const halton = (i: number, base: number): number => { let f = 1, r = 0; for (; i > 0; i = Math.floor(i / base)) { f /= base; r += f * (i % base) } return r }
const OFFSETS = Array.from({ length: 16 }, (_, i) => [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5] as const)

export class Calm {
  private readonly two: [Target, Target]
  private turn = 0
  private shown = 0
  /** how the sum is packed */
  private code = 0; private gain = 0
  /** the camera as it was, without its step aside */
  private readonly before = new THREE.Matrix4(); private readonly now = new THREE.Matrix4(); private readonly back = new THREE.Matrix4()
  private jitter: readonly [number, number] = [0, 0]
  readonly pass = new Pass('calm', shader, {
    tNow: { value: null }, tDepth: { value: null }, tThen: { value: null }, uThen: { value: new THREE.Matrix4() }, uJitter: { value: new THREE.Vector2() }, uMost: { value: MOST }, ...packed, uJoined: { value: 0 }, uSmoke: { value: 0.5 },
    uFrame: { value: 0 }, uFine: { value: 3.5 },
  })

  private width = 1; private height = 1
  /** `all`: dots of the screen; `width`, `height`: those the city is drawn with */
  constructor(readonly all: { width: number; height: number }, width: number, height: number) { this.two = [target(all.width, all.height, TEN), target(all.width, all.height, TEN)]; this.size(width, height) }
  /** the sum stays what it is when the city is drawn with fewer dots for a while */
  size(width: number, height: number): void { this.width = width; this.height = height; this.pass.uniforms.uFine!.value = Math.max(3.5, 2 * (this.all.width / width) ** 2) }
  dispose(): void { for (const t of this.two) t.dispose() }

  /** before the city is drawn: the camera looks past its place by a part of a dot */
  aside(camera: THREE.PerspectiveCamera): void {
    const e = camera.projectionMatrix.elements
    this.now.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); this.back.copy(this.now).invert()
    this.jitter = OFFSETS[this.turn % OFFSETS.length]!
    e[8] = e[8]! - (2 * this.jitter[0]) / this.width; e[9] = e[9]! - (2 * this.jitter[1]) / this.height
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
  }

  /**
   * `joined`: `picture` has gone through the join and is packed already; `depth`: of the city; `anew`: another camera, another hour, another place; `hit`: seconds since the last one, in its light everything changes, and its smoke boils
   */
  draw(renderer: THREE.WebGLRenderer, picture: Target, depth: THREE.Texture, joined: boolean, anew: boolean, hit: number): Target {
    const u = this.pass.uniforms, from = this.two[this.turn & 1]!, into = this.two[(this.turn + 1) & 1]!
    if (this.code !== packed.uCode.value || this.gain !== packed.uGain.value) { this.code = packed.uCode.value; this.gain = packed.uGain.value; anew = true }
    u.tNow!.value = picture.texture; u.tDepth!.value = depth; u.tThen!.value = from.texture
    ;(u.uThen!.value as THREE.Matrix4).multiplyMatrices(this.before, this.back); (u.uJitter!.value as THREE.Vector2).set(...this.jitter)
    u.uMost!.value = anew || !this.shown ? 0 : hit < 0.6 ? 1.4 : MOST; u.uSmoke!.value = THREE.MathUtils.lerp(1, 0.4, THREE.MathUtils.smoothstep(hit, 1.5, 6)); u.uJoined!.value = joined ? 1 : 0
    u.uFrame!.value = this.turn % 61
    this.pass.draw(renderer, into)
    this.before.copy(this.now); this.turn++; this.shown++
    return into
  }
}
