/**
 * Between the drawn city and the cameras: contact shade, and what a blast does to the things around it. Scorched ground, thrown dust,
 * the light of the flash, heat that stays, and the shadow of the smoke are laid on by position, so that they lie on everything alike.
 */
import * as THREE from 'three'
import { PACK, packed } from './calm.ts'
import { SHADE } from './fx/cloud.ts'
import { Pass, type Target } from './pass.ts'
import { shared } from './surface.ts'

export const MARKS = 12, SMOKES = 6
const sunny = new THREE.Vector3()

const shader = PACK + /* glsl */ `
uniform sampler2D tColour, tDepth; uniform vec4 uLens; uniform float sfFrame;
#ifdef DAY
uniform sampler2D tShade; uniform float uSame, uStrength; uniform vec3 uVeil;
#endif
#ifdef BLASTS
uniform sampler2D tSmoke, tCloud; uniform vec4 uWindow; uniform vec2 uPart; uniform float uCloudy; uniform vec3 uEye, uAhead, uRight, uUp, uBurst; uniform float uFlash, uLaser, uTime, uLight; uniform vec4 uFire[${SMOKES}]; uniform vec3 uSpot; uniform mat3 sfShadowAxes; uniform int uMarks;
uniform vec4 uMark[${MARKS}]; uniform vec4 uMarkUp[${MARKS}]; uniform vec4 uSmokeBox[${SMOKES}]; uniform vec4 uFoot[${SMOKES}];
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float far(float d) { return uLens.x * uLens.y / (uLens.y - d * (uLens.y - uLens.x)); }
float cloudy(vec2 p) { return noise(p) * .5 + noise(p * 2.1 + 7.) * .3 + noise(p * 4.7 + 3.) * .2; }
#endif
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy); vec4 c = texelFetch(tColour, p, 0); float open = 1.; // how much of what lies behind the smoke is still seen
#ifdef DAY
  // over 2: it moves by itself (calm.ts). What is left is the share of its light that comes straight from the sun
  bool moves = c.a > 1.35; if (c.a > 1.2) c.a = max(c.a - 2., 0.);
#else
  bool moves = c.g > .15;
#endif
  float d = texelFetch(tDepth, p, 0).r, z = uLens.x * uLens.y / (uLens.y - d * (uLens.y - uLens.x));
#ifdef DAY
  { float zz = z - uLens.z; vec2 s = vec2(textureSize(tShade, 0)), q = uvAt * s - .5, f = fract(q); ivec2 b = ivec2(floor(q)), top = ivec2(s) - 1; float v = 0., w = 0.;
    for (int i = 0; i < 4; i++) { ivec2 e = ivec2(i & 1, i >> 1); vec2 h = texelFetch(tShade, clamp(b + e, ivec2(0), top), 0).rg; float k = (e.x == 1 ? f.x : 1. - f.x) * (e.y == 1 ? f.y : 1. - f.y) * (.001 + clamp(1.5 - abs(h.g - zz) / uSame, 0., 1.)) + 1e-5; v += h.r * k; w += k; }
    // light that is thrown on from wall to wall keeps corners from going black
    // a touch of it lies on sunlit ground too: that is what makes walls, cars and trees stand on it
    v /= w; v = max(v, ((.24 * v - .7) * v + 1.46) * v); v = mix(1., pow(v, 1.15), uStrength); c.rgb *= mix(v, .65 + .35 * v, clamp(c.a, 0., 1.)); }
#endif
#ifdef BLASTS
  vec2 at = uvAt * 2. - 1.; vec3 P = uEye + z * (uAhead + at.x * uRight + at.y * uUp);
#ifdef DAY
  // soot and shade darken the ground, not the air in front of it
  float all = dot(c.rgb, vec3(.2126, .7152, .0722)); c.rgb = max(c.rgb - uVeil, 0.);
  float sunny = clamp(1. - (1. - c.a) * all / max(dot(c.rgb, vec3(.2126, .7152, .0722)), 1e-6), 0., 1.);
#endif
  for (int i = 0; i < uMarks; i++) {
    vec3 v = P - uMark[i].xyz, up = uMarkUp[i].xyz; float R = uMark[i].w, h = dot(v, up), r = length(v) / R;
    // the shock runs over the ground and lifts the dust that lies there: a ragged ring with a sharp front and a long tail
    float young = uMarkUp[i].w;
    if (young < 1.6) { float far_ = length(v - h * up) - 32. * (1. - exp(-young * 3.)) + 3. * (noise(vec2(atan(v.z, v.x) * 6. + 20., float(i))) - .5), front = exp(-far_ * far_ * (far_ > 0. ? 1.8 : .06)) * smoothstep(1.6, .2, young) * smoothstep(3., .4, abs(h));
#ifdef DAY
      c.rgb = mix(c.rgb, c.rgb * .4 + uLight * vec3(.36, .31, .245), front * .8);
#else
      c.r += front * 3.;
#endif
    }
    if (r > 3.2) continue;
    vec3 side = abs(up.y) > .7 ? vec3(1., 0., 0.) : vec3(0., 1., 0.), a = normalize(cross(side, up)), b = cross(up, a); vec2 q = vec2(dot(v, a), dot(v, b)); float turn = atan(q.y, q.x), seed = float(i) * 17.3 + uMark[i].x, flat_ = smoothstep(.55, .12, abs(h));
    // streaks away from the middle, torn edges, and pale dust farther out
    float rays = noise(vec2(turn * 7. + seed, r * 1.3)) * .6 + noise(vec2(turn * 19. + seed, r * 2.)) * .4, spots = cloudy(q * 2.3 + seed);
    float black = smoothstep(1.15, .1, r + (rays - .5) * .95 + (spots - .5) * .25) * (.62 + .38 * smoothstep(.3, .6, noise(q * 9. + seed))) * flat_, pale = smoothstep(3., .7, r + (rays - .5) * 1.5) * flat_ * (.45 + .55 * spots);
#ifdef DAY
    float l = dot(c.rgb, vec3(.2126, .7152, .0722)); c.rgb = mix(c.rgb, l * vec3(1.12, 1., .86) * 1.12 + .004, pale * .42); c.rgb *= mix(1., mix(.24, .55, spots), black * .88);
#else
    // the ground cools slowly, in spots
    float age = uMarkUp[i].w; c.r += flat_ * (black * (26. * exp(-age / 7.) + 9. * exp(-age / 60.) + 1.5) * (.5 + spots) + 60. * exp(-age / 1.6) * smoothstep(.55, .1, r) + pale * 1.2 * exp(-age / 20.));
#endif
  }
#ifdef DAY
  vec3 l = sfShadowAxes * P;
  for (int i = 0; i < ${SMOKES}; i++) { vec4 b = uSmokeBox[i]; vec2 q = (l.xy - b.xy) / b.zw; if (max(abs(q.x), abs(q.y)) < 1.) { float t = texture(tSmoke, vec2(q.x * .5 + .5, (clamp(q.y * .5 + .5, .02, .98) + float(i)) / ${SMOKES}.)).r; c.rgb *= 1. - sunny * (1. - t); } }
  // a column takes a good part of the sky from the ground at its foot, wherever the sun is: without that it stands on nothing when its shadow falls behind it
  for (int i = 0; i < ${SMOKES}; i++) { vec3 v = P - uFoot[i].xyz; c.rgb *= 1. - uFoot[i].w / (1. + dot(v, v) / 60.) * (1. - .55 * sunny); }
  // a fire lights what is around it: brighter than daylight close by, and all there is at night
  for (int i = 0; i < ${SMOKES}; i++) if (uFire[i].w > 0.) { vec3 v = P - uFire[i].xyz; float r2 = dot(v, v), flicker = .8 + .2 * sin(uTime * 11. + float(i)) * sin(uTime * 17.3); c.rgb += c.rgb / uLight * vec3(1., .42, .11) * uFire[i].w * flicker * .7 / (1. + r2 * (uFire[i].w > 1. ? .06 : .13)); }
  if (uFlash > 0.) { float r = distance(P, uBurst); c.rgb += (c.rgb * 3. + .02) * vec3(1., .78, .5) * uFlash / (1. + r * r * .035); }
  c.rgb += uVeil;
#else
  if (uFlash > 0.) { float r = distance(P, uBurst); c.r += min(uFlash * uFlash * 3., 200.) / (1. + r * r * .015); }
  if (uLaser > 0.) { float r = distance(P, uSpot); c.r += uLaser * (52. * exp(-r * r * 60.) + 7. * exp(-r * r * 7.)); }
#endif
  // the clouds' own picture covers only this window, and may have fewer dots: take the neighbours that lie at the same distance, so that edges in front of them stay clean
  vec2 pane = (uvAt - uWindow.xy) / uWindow.zw;
  if (uCloudy > 0. && max(abs(pane.x - .5), abs(pane.y - .5)) < .5) {
    vec2 s = vec2(textureSize(tCloud, 0)), q = pane * uPart * s - .5, f = fract(q), b = floor(q); vec4 v = vec4(0.); float w = 0.;
    for (int i = 0; i < 4; i++) { vec2 e = vec2(i & 1, i >> 1), n = (b + e + .5) / s; float k = (e.x > .5 ? f.x : 1. - f.x) * (e.y > .5 ? f.y : 1. - f.y) / (1. + 4. * abs(far(textureLod(tDepth, uWindow.xy + n / uPart * uWindow.zw, 0.).r) - z)) + 1e-5; v += textureLod(tCloud, n, 0.) * k; w += k; }
    v /= w; c.rgb = v.rgb + c.rgb * v.a; open = v.a;
  }
  // the flash itself: a ball of light in the air, in front of everything that lies behind it
  if (uFlash > .05) {
    vec3 way = P - uEye; float l = length(way); way /= l; float d2 = dot(uBurst - uEye, uBurst - uEye), t = min(dot(uBurst - uEye, way), l); d2 = max(d2 - 2. * t * dot(uBurst - uEye, way) + t * t, 0.);
#ifdef DAY
    c.rgb += uFlash * uLight * (vec3(1.3, 1.15, .95) / (1. + d2 * .9) + vec3(.12, .075, .035) / (1. + d2 * .03));
#else
    c.r += uFlash * 14. / (1. + d2 * .3);
#endif
  }
#endif
  // two bits are left for the adding up (calm.ts): 0 it moves, else how much of what lies behind the smoke is still seen
  o = vec4(shut(tone(c.rgb)) + dice(sfFrame) / 1023., moves ? 0. : (1. + 2. * open) / 3.);
}`

export class Join {
  readonly uniforms = {
    ...packed, sfFrame: shared.sfFrame,
    tColour: { value: null as THREE.Texture | null }, tDepth: { value: null as THREE.Texture | null }, tShade: { value: null as THREE.Texture | null }, tSmoke: { value: null as THREE.Texture | null }, tCloud: { value: null as THREE.Texture | null }, uWindow: { value: new THREE.Vector4(0, 0, 1, 1) }, uPart: { value: new THREE.Vector2(1, 1) }, uCloudy: { value: 0 }, uLens: { value: new THREE.Vector4() },
    uSame: { value: 1 }, uStrength: { value: 1 }, /** light of the air between the camera and the ground */ uVeil: { value: new THREE.Vector3() }, uEye: { value: new THREE.Vector3() }, uAhead: { value: new THREE.Vector3() }, uRight: { value: new THREE.Vector3() }, uUp: { value: new THREE.Vector3() },
    /** the last blast: where, and how bright its light still is */
    uBurst: { value: new THREE.Vector3() }, uFlash: { value: 0 }, uSpot: { value: new THREE.Vector3() }, uLaser: { value: 0 }, uTime: shared.sfTime, sfShadowAxes: shared.sfShadowAxes,
    /** where it burns, and how hard; the light that lies on everything without it */
    uFire: { value: Array.from({ length: SMOKES }, () => new THREE.Vector4()) }, uLight: { value: 1 },
    uMarks: { value: 0 }, uMark: { value: Array.from({ length: MARKS }, () => new THREE.Vector4()) }, /** outward direction, age */ uMarkUp: { value: Array.from({ length: MARKS }, () => new THREE.Vector4()) },
    /** the foot of a column, and how much of the sky it takes from the ground there */ uFoot: { value: Array.from({ length: SMOKES }, () => new THREE.Vector4()) },
    /** in the light's view: centre and half size */
    uSmokeBox: { value: Array.from({ length: SMOKES }, () => new THREE.Vector4(0, 0, 1e-3, 1e-3)) },
  }
  readonly smoke = new THREE.DataTexture(new Uint8Array(SHADE * SHADE * SMOKES), SHADE, SHADE * SMOKES, THREE.RedFormat)
  /** by day; by day with a hit; thermal with a hit */
  readonly passes = [['DAY'], ['DAY', 'BLASTS'], ['BLASTS']].map((d) => new Pass(`join ${d.join(' ')}`, d.map((x) => `#define ${x}\n`).join('') + shader, this.uniforms))

  constructor() {
    this.smoke.minFilter = this.smoke.magFilter = THREE.LinearFilter; this.smoke.unpackAlignment = 1; this.smoke.needsUpdate = true
    this.uniforms.tSmoke.value = this.smoke
  }

  draw(renderer: THREE.WebGLRenderer, from: Target, into: Target, camera: THREE.PerspectiveCamera, off: number, day: boolean, blasts: boolean): void {
    const u = this.uniforms, e = camera.matrixWorld.elements, t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
    u.tColour.value = from.texture; u.tDepth.value = from.depthTexture; u.uLens.value.set(camera.near, camera.far, off, 0)
    u.uEye.value.copy(camera.position); u.uAhead.value.set(-e[8]!, -e[9]!, -e[10]!)
    // the same air as in surface.ts, for a point on the ground under the cross
    const a = shared.sfAir.value, height = Math.max(camera.position.y, 1) / a.y, towards = Math.max(u.uAhead.value.dot(shared.sfSunDir.value), 0)
    const sun = shared.sfSunColor.value, light = 0.2126729 * sun.x + 0.7151522 * sun.y + 0.072175 * sun.z
    u.uVeil.value.set(1, 1, 1).lerp(sunny.copy(sun).divideScalar(Math.max(light, 1e-6)), 0.35 * towards ** 2).multiply(shared.sfAirColor.value).multiplyScalar((1 + a.w * towards ** 3) * (1 - Math.exp((-a.x * off * (1 - Math.exp(-height))) / height)) * 0.96)
    u.uRight.value.set(e[0]!, e[1]!, e[2]!).multiplyScalar(t * camera.aspect); u.uUp.value.set(e[4]!, e[5]!, e[6]!).multiplyScalar(t)
    this.passes[day ? (blasts ? 1 : 0) : 2]!.draw(renderer, into)
  }
}
