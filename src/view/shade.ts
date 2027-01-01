/**
 * Contact shade: how much of the sky a point sees between the things around it (ground-truth ambient occlusion, Jimenez 2016), at half
 * size from the depth of the finished picture. It darkens the light of the sky, and the sun's only a little: the picture's alpha says how much is what.
 */
import * as THREE from 'three'
import { Pass, target, type Target } from './pass.ts'

const depthShader = /* glsl */ `
uniform sampler2D tDepth; uniform vec4 uLens; // near, far, distance taken off
void main() {
  float d = texelFetch(tDepth, ivec2(gl_FragCoord.xy) * 2, 0).r;
  o = vec4(uLens.x * uLens.y / (uLens.y - d * (uLens.y - uLens.x)) - uLens.z, 0., 0., 1.);
}`

const shadeShader = /* glsl */ `
uniform sampler2D tZ; uniform vec2 uTan; uniform float uOff, uReach, uPixels, uFrame;
const float PI = 3.14159265;
vec2 size;
vec3 at(vec2 uv) { float z = textureLod(tZ, uv, 0.).r + uOff; return vec3((uv * 2. - 1.) * uTan * z, -z); }
void main() {
  size = vec2(textureSize(tZ, 0)); vec2 px = 1. / size; vec3 c = at(uvAt);
  vec3 l = at(uvAt - vec2(px.x, 0.)), r = at(uvAt + vec2(px.x, 0.)), b = at(uvAt - vec2(0., px.y)), t = at(uvAt + vec2(0., px.y));
  vec3 n = normalize(cross(abs(l.z - c.z) < abs(r.z - c.z) ? c - l : r - c, abs(b.z - c.z) < abs(t.z - c.z) ? c - b : t - c)), V = normalize(-c);
  float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * uFrame, vec2(.06711056, .00583715)))), start = fract(turn * 7.31 + .37 * gl_FragCoord.y), seen = 0.;
  for (int s = 0; s < SLICES; s++) {
    float a = (float(s) + turn) * PI / float(SLICES); vec3 d = vec3(cos(a), sin(a), 0.);
    vec3 along = d - dot(d, V) * V, axis = normalize(cross(d, V)), q = n - axis * dot(n, axis); float ql = max(length(q), 1e-4), cn = clamp(dot(q, V) / ql, 0., 1.), g = sign(dot(along, q)) * acos(cn);
    vec2 h = vec2(-1.);
    for (int i = 0; i < STEPS; i++) {
      float k = (float(i) + start) / float(STEPS); vec2 off = d.xy * max(k * k * uPixels, float(i) + 1.) * px;
      vec3 e = at(uvAt + off) - c, f = at(uvAt - off) - c; vec2 len = vec2(length(e), length(f));
      vec2 near = clamp(1.2 - 1.2 * (len * len) / (uReach * uReach), 0., 1.);
      h = max(h, mix(vec2(-1.), vec2(dot(e, V), dot(f, V)) / max(len, 1e-4), near));
    }
    float x = g + max(-acos(h.y) - g, -PI * .5), y = g + min(acos(h.x) - g, PI * .5), sg = sin(g);
    seen += ql * .25 * ((-cos(2. * x - g) + cn + 2. * x * sg) + (-cos(2. * y - g) + cn + 2. * y * sg));
  }
  o = vec4(clamp(seen / float(SLICES), 0., 1.), textureLod(tZ, uvAt, 0.).r, 0., 1.);
}`

const blurShader = /* glsl */ `
uniform sampler2D tShade; uniform vec2 uStep; uniform float uSame;
void main() {
  vec2 c = texture(tShade, uvAt).rg, px = uStep / vec2(textureSize(tShade, 0)); float v = c.r, w = 1.;
  // the ground runs away from the camera: compare with the tilt, not with the point
  float tilt = clamp((texture(tShade, uvAt + px).g - texture(tShade, uvAt - px).g) * .5, -uSame, uSame);
  for (int i = -3; i <= 3; i++) if (i != 0) {
    vec2 q = texture(tShade, uvAt + px * float(i)).rg; float k = exp(-float(i * i) * .16) * clamp(1.5 - abs(q.g - c.g - tilt * float(i)) / uSame, 0., 1.); v += q.r * k; w += k;
  }
  o = vec4(v / w, c.g, 0., 1.);
}`

export class ContactShade {
  private z: Target; private a: Target; private b: Target
  private readonly lens = { value: new THREE.Vector4() }
  private readonly depth = { value: null as THREE.Texture | null }
  /** depths closer than this belong to the same surface */
  readonly same = { value: 1 }
  readonly toZ = new Pass('depth', depthShader, { tDepth: this.depth, uLens: this.lens })
  readonly shade: Pass
  readonly blur = new Pass('shade blur', blurShader, { tShade: { value: null }, uStep: { value: new THREE.Vector2() }, uSame: this.same })

  /** `exact`: the chip can draw into 32 bit numbers; with 16 there would be steps on the ground, then the shade is left out */
  constructor(width: number, height: number, slices: number, steps: number, readonly exact: boolean) {
    const w = Math.ceil(width / 2), h = Math.ceil(height / 2), sharp = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }
    this.z = target(w, h, { type: exact ? THREE.FloatType : THREE.HalfFloatType, format: THREE.RedFormat, ...sharp })
    this.a = target(w, h, { type: exact ? THREE.FloatType : THREE.HalfFloatType, format: THREE.RGFormat, ...sharp })
    this.b = target(w, h, { type: exact ? THREE.FloatType : THREE.HalfFloatType, format: THREE.RGFormat, ...sharp })
    this.shade = new Pass('shade', shadeShader.replaceAll('SLICES', String(slices)).replaceAll('STEPS', String(steps)), {
      tZ: { value: null }, uTan: { value: new THREE.Vector2() }, uOff: { value: 0 }, uReach: { value: 3 }, uPixels: { value: 60 }, uFrame: { value: 0 },
    })
  }

  /** `off`: distance to the cross, taken off so that small numbers stay exact; `pixelsPerMetre` of the full picture there */
  draw(renderer: THREE.WebGLRenderer, colour: Target, camera: THREE.PerspectiveCamera, off: number, pixelsPerMetre: number, frame: number): THREE.Texture {
    const height = Math.min(colour.width, colour.height) * 2
    // 3 m in the world, but from far away 30 m: a street between houses sees half as much sky as an open square
    const pixels = THREE.MathUtils.clamp((3 * pixelsPerMetre) / 2, height / 38, 130), reach = (pixels * 2) / pixelsPerMetre
    const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), u = this.shade.uniforms
    this.depth.value = colour.depthTexture
    this.lens.value.set(camera.near, camera.far, off, 0)
    this.same.value = reach * 0.09 + 1.5 / pixelsPerMetre
    this.toZ.draw(renderer, this.z)
    u.tZ!.value = this.z.texture; u.uOff!.value = off; u.uReach!.value = reach; u.uPixels!.value = pixels; u.uFrame!.value = frame
    ;(u.uTan!.value as THREE.Vector2).set(t * camera.aspect, t)
    this.shade.draw(renderer, this.a)
    const b = this.blur.uniforms, step = b.uStep!.value as THREE.Vector2
    b.tShade!.value = this.a.texture; step.set(1, 0); this.blur.draw(renderer, this.b)
    b.tShade!.value = this.b.texture; step.set(0, 1); this.blur.draw(renderer, this.a)
    return this.a.texture
  }

  dispose(): void { for (const t of [this.z, this.a, this.b]) t.dispose() }
}
