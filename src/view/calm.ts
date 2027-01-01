/**
 * Calms the picture down: in the wide view houses, trees, cars and painted lines are finer than a dot, and every dot shows by chance this or that of them, another one with every step of the
 * drone. So the camera looks past its place by a part of a dot, each time by another, and the pictures of the last half second are added up, each moved to where its things are now. That is
 * as good as sixteen samples for every dot, for the work of one. What moves by itself (people, driving cars, smoke) is taken from the present picture alone.
 */
import * as THREE from 'three'
import { Pass, target, type Target } from './pass.ts'

/** so many pictures are added up */
const MOST = 16

const shader = /* glsl */ `
uniform sampler2D tNow, tFlags, tDepth, tThen; uniform mat4 uThen; uniform vec2 uJitter; uniform float uMost, uHeat, uGain, uJoined, uSmoke;
/* one glint of the sun must not outweigh fifteen calm dots */
vec3 tone(vec3 c) { return c / (1. + uGain * max(c.r, max(c.g, c.b))); }
vec3 untone(vec3 c) { return c / max(1. - uGain * max(c.r, max(c.g, c.b)), .002); }
/* between the dots of the last picture: a plain blend would blur it a little more with every step */
vec4 old(vec2 uv, vec2 size) {
  vec2 p = uv * size, c = floor(p - .5) + .5, f = p - c, f2 = f * f, f3 = f2 * f, w0 = -.5 * f3 + f2 - .5 * f, w1 = 1.5 * f3 - 2.5 * f2 + 1., w3 = .5 * f3 - .5 * f2, w12 = 1. - w0 - w3, w2 = w12 - w1;
  vec2 a = (c - 1.) / size, b = (c + w2 / w12) / size, d = (c + 2.) / size; vec4 mid = texture(tThen, b);
  float u = w12.x * w0.y, l = w0.x * w12.y, m = w12.x * w12.y, r = w3.x * w12.y, o = w12.x * w3.y;
  return vec4(max((tone(texture(tThen, vec2(b.x, a.y)).rgb) * u + tone(texture(tThen, vec2(a.x, b.y)).rgb) * l + tone(mid.rgb) * m + tone(texture(tThen, vec2(d.x, b.y)).rgb) * r + tone(texture(tThen, vec2(b.x, d.y)).rgb) * o) / (u + l + m + r + o), uHeat > .5 ? -99. : 0.), mid.a);
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), top = textureSize(tNow, 0) - 1; vec2 size = vec2(top + 1); vec3 sum = vec3(0.), one = vec3(0.), two = vec3(0.); float w = 0., moves = 0., here = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec2 q = clamp(p + ivec2(x, y), ivec2(0), top); vec4 s = texelFetch(tNow, q, 0), g = texelFetch(tFlags, q, 0); vec3 c = tone(s.rgb); vec2 d = vec2(x, y) - uJitter;
    // how near the sample is to the middle of this dot
    float k = exp(-3.5 * dot(d, d)); sum += c * k; w += k; one += c; two += c * c;
    moves = max(moves, uHeat > .5 ? g.g : g.a - 1.2); here = max(here, uJoined > .5 ? 1. - s.a : 0.);
  }
  vec3 now = sum / w;
  vec4 then = uThen * vec4(uvAt * 2. - 1., texelFetch(tDepth, p, 0).r * 2. - 1., 1.); vec2 at = then.xy / then.w * .5 + .5; float speed = length((at - uvAt) * size);
  vec4 h = speed < .015 ? texelFetch(tThen, p, 0) : vec4(0.); if (speed < .015) h.rgb = tone(h.rgb); else h = old(at, size);
  // nothing is known of what comes in at the rim, and of what somebody has walked away from
  float n = moves > .15 || at.x < 0. || at.y < 0. || at.x > 1. || at.y > 1. ? 0. : min(h.a, uMost - 1.);
  // what differs too much from everything around it here belongs to something that is no longer in this place
  vec3 mean = one / 9., wide = sqrt(max(two / 9. - mean * mean, 0.)) * mix(3.5, 1.25, smoothstep(.05, .9, speed)) + .004; h.rgb = clamp(h.rgb, mean - wide, mean + wide);
  float a = max(1. / (n + 1.), uSmoke * here);
  o = vec4(untone(mix(h.rgb, now, a)), moves > .15 ? 0. : n + 1.);
}`

/** parts of a dot, as evenly spread as possible however many of them one takes */
const halton = (i: number, base: number): number => { let f = 1, r = 0; for (; i > 0; i = Math.floor(i / base)) { f /= base; r += f * (i % base) } return r }
const OFFSETS = Array.from({ length: MOST }, (_, i) => [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5] as const)

export class Calm {
  private readonly two: [Target, Target]
  private turn = 0
  private shown = 0
  /** the camera as it was, without its step aside */
  private readonly before = new THREE.Matrix4(); private readonly now = new THREE.Matrix4(); private readonly back = new THREE.Matrix4()
  private jitter: readonly [number, number] = [0, 0]
  readonly pass = new Pass('calm', shader, {
    tNow: { value: null }, tFlags: { value: null }, tDepth: { value: null }, tThen: { value: null }, uThen: { value: new THREE.Matrix4() }, uJitter: { value: new THREE.Vector2() }, uMost: { value: MOST }, uHeat: { value: 0 }, uGain: { value: 1 }, uJoined: { value: 0 }, uSmoke: { value: 0.5 },
  })

  constructor(width: number, height: number) { this.two = [target(width, height), target(width, height)] }
  dispose(): void { for (const t of this.two) t.dispose() }

  /** before the city is drawn: the camera looks past its place by a part of a dot */
  aside(camera: THREE.PerspectiveCamera): void {
    const { width, height } = this.two[0], e = camera.projectionMatrix.elements
    this.now.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); this.back.copy(this.now).invert()
    this.jitter = OFFSETS[this.turn % MOST]!
    e[8] = e[8]! - (2 * this.jitter[0]) / width; e[9] = e[9]! - (2 * this.jitter[1]) / height
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
  }

  /**
   * `flags`: the city as it was drawn, which says what moves; `joined`: the alpha of `picture` says how much of what lies behind the smoke is still seen; `anew`: another camera, another hour,
   * another place; `hit`: seconds since the last one, in its light everything changes, and its smoke boils; `gain`: of the day camera, 0 for temperatures
   */
  draw(renderer: THREE.WebGLRenderer, picture: Target, flags: Target, joined: boolean, heat: boolean, gain: number, anew: boolean, hit: number): Target {
    const u = this.pass.uniforms, from = this.two[this.turn & 1]!, into = this.two[(this.turn + 1) & 1]!
    u.tNow!.value = picture.texture; u.tFlags!.value = flags.texture; u.tDepth!.value = flags.depthTexture; u.tThen!.value = from.texture
    ;(u.uThen!.value as THREE.Matrix4).multiplyMatrices(this.before, this.back); (u.uJitter!.value as THREE.Vector2).set(...this.jitter)
    u.uMost!.value = anew || !this.shown ? 1 : hit < 0.6 ? 2 : MOST; u.uSmoke!.value = THREE.MathUtils.lerp(1, 0.4, THREE.MathUtils.smoothstep(hit, 1.5, 6)); u.uHeat!.value = heat ? 1 : 0; u.uGain!.value = gain; u.uJoined!.value = joined ? 1 : 0
    this.pass.draw(renderer, into)
    this.before.copy(this.now); this.turn++; this.shown++
    return into
  }
}
