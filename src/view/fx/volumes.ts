/** Draws the clouds: walks through each grid along the line of sight, carves fine billows into it, and lays the result over the picture. */
import * as THREE from 'three'
import { Pass, target, type Target } from '../pass.ts'
import { shared } from '../surface.ts'
import type { Cloud } from './cloud.ts'
import { billows } from './noise.ts'

const marchShader = /* glsl */ `
precision highp sampler3D;
uniform sampler3D tGrid, tNoise; uniform sampler2D tDepth; uniform vec4 uLens; uniform vec3 uEye, uAhead, uRight, uUp, uMin, uSize, uDrift;
uniform float uPeak, uThick, uFine, uFire, uAge, uFrame, uThermal, uSmoke, sfTime;
uniform vec3 sfSunDir, sfSunColor, sfAirColor, uSky, uBounce; uniform vec4 sfAir;
const int STEPS = 44;
vec3 glow(float h) { h = max(h - .1, 0.) * 1.11; return mix(vec3(1., .16, .015), vec3(1., .62, .2), smoothstep(.15, .85, h)) * h * h; }
void main() {
  vec2 q = uvAt * 2. - 1.; vec3 way = uAhead + q.x * uRight + q.y * uUp; float per = length(way); way /= per;
  float d = textureLod(tDepth, uvAt, 0.).r, ground = uLens.x * uLens.y / (uLens.y - d * (uLens.y - uLens.x)) * per;
  vec3 a = (uMin - uEye) / way, b = (uMin + uSize - uEye) / way, lo = min(a, b), hi = max(a, b);
  float t0 = max(max(lo.x, lo.y), lo.z), t1 = min(min(min(hi.x, hi.y), hi.z), ground);
  if (t1 <= t0) discard;
  float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * uFrame, vec2(.06711056, .00583715)))), n = float(STEPS), dt = (t1 - t0) / n, through = 1., warm = 0.;
  vec3 light = vec3(0.), towards = way * dt; float mu = dot(way, sfSunDir), phase = .62 + .55 * pow(max(mu, 0.), 4.) + .22 * mu * mu;
  float young = exp(-uAge * .8), fine = mix(.86, .62, smoothstep(0., 10., uAge));
  for (int i = 0; i < STEPS; i++) {
    float t = t0 + (float(i) + turn) * dt; vec3 p = uEye + way * t, u = (p - uMin) / uSize; vec4 g = texture(tGrid, u);
    if (g.r < .02) continue;
    float rho = g.r * g.r * uPeak, thin = clamp(g.r * 1.7, 0., 1.);
    // billows: big ones drift with the cloud, small ones ride on them and turn faster while it is young; soft at the ground
    vec3 f = (p - uDrift) * uFine, bend = vec3(texture(tNoise, f * .031).a, texture(tNoise, f * .031 + .37).a, texture(tNoise, f * .031 + .71).a) - .5, w = f + bend * 5.5;
    vec4 big = texture(tNoise, w * .072), small = texture(tNoise, (w - uDrift * uFine * .3) * .27), tiny = texture(tNoise, (f - uDrift * uFine * .5 + bend * 2.) * .93);
    float n = big.r * .5 + small.r * .32 + tiny.r * .18, edge = (1. - n) * fine; rho *= .03 + .97 * smoothstep(edge - .05, edge + .2, thin * (.5 + .55 * big.g));
    if (rho < .0008) continue;
    float soft = clamp((ground - t) * .9, 0., 1.), kill = exp(-rho * uThick * dt * soft), here = through * (1. - kill);
    float hot = g.a; 
    if (uThermal > .5) { warm += here * (hot * hot * 900. * (.6 + .8 * n) + 5. * hot + mix(1.6, -.8, smoothstep(0., 6., uAge))); }
    else {
      // dust of the street is pale, burnt things are nearly black, and the first seconds are dark in the middle
      vec3 dust = mix(vec3(.6, .49, .365), vec3(.45, .38, .3), n), soot = vec3(.028, .026, .025); vec3 skin = mix(dust, soot, clamp(uSmoke + hot * 1.4 + young * .5 * (1. - n), 0., 1.));
      float powder = 1. - .3 * exp(-rho * 1.4), s = g.g * mix(1., .55 + .6 * n, .7);
      light += here * (skin * (sfSunColor * s * phase * powder * 1.15 + uSky * (.35 + .75 * g.b) + uBounce * (1. - g.b * .6)) + glow(clamp(hot * (1.25 - .7 * n + .3 * small.g), 0., 1.)) * mix(24., 7., uFire));
    }
    through *= kill; if (through < .012) { through = 0.; break; }
  }
  if (uThermal > .5) { float left = pow(through, .42); o = vec4(warm * (1. - left) / max(1. - through, 1e-4), 0., 0., left); return; }
  float clear = exp(-sfAir.x * distance(uEye, uMin + uSize * .5) * .62);
  o = vec4(light * clear + sfAirColor * (1. - clear) * (1. - through), through);
}`

const layShader = /* glsl */ `
uniform sampler2D tCloud, tDepth; uniform vec4 uLens;
float far(float d) { return uLens.x * uLens.y / (uLens.y - d * (uLens.y - uLens.x)); }
void main() {
  // the cloud is drawn at half size: take the neighbours that lie at the same distance, so that edges in front of it stay clean
  float z = far(texelFetch(tDepth, ivec2(gl_FragCoord.xy), 0).r); vec2 s = vec2(textureSize(tCloud, 0)), q = uvAt * s - .5, f = fract(q), b = floor(q); vec4 c = vec4(0.); float w = 0.;
  for (int i = 0; i < 4; i++) { vec2 e = vec2(i & 1, i >> 1), at = (b + e + .5) / s; float k = (e.x > .5 ? f.x : 1. - f.x) * (e.y > .5 ? f.y : 1. - f.y) / (1. + 4. * abs(far(textureLod(tDepth, at, 0.).r) - z)) + 1e-5; c += texture(tCloud, at) * k; w += k; }
  o = c / w;
}`

const middle = new THREE.Vector3()

export class Volumes {
  private half: Target
  private readonly depth = { value: null as THREE.Texture | null }
  private readonly lens = { value: new THREE.Vector4() }
  private readonly march: Pass
  private readonly lay = new Pass('cloud lay', layShader, { tCloud: { value: null }, tDepth: this.depth, uLens: this.lens }, {
    transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  })

  constructor() {
    this.half = target(16, 16)
    const v = () => ({ value: new THREE.Vector3() }), f = (n = 0) => ({ value: n })
    this.march = new Pass('cloud', marchShader, {
      tGrid: { value: null }, tNoise: { value: billows() }, tDepth: this.depth, uLens: this.lens, uEye: v(), uAhead: v(), uRight: v(), uUp: v(), uMin: v(), uSize: v(), uDrift: v(), uPeak: f(1), uThick: f(1), uFine: f(1), uFire: f(), uAge: f(),
      uFrame: shared.sfFrame, uThermal: f(), uSmoke: f(), sfTime: shared.sfTime, sfSunDir: shared.sfSunDir, sfSunColor: shared.sfSunColor, sfAirColor: shared.sfAirColor, sfAir: shared.sfAir, uSky: v(), uBounce: v(),
    }, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.SrcAlphaFactor })
  }

  size(width: number, height: number): void { this.half.setSize(Math.ceil(width / 2), Math.ceil(height / 2)) }

  draw(renderer: THREE.WebGLRenderer, clouds: Cloud[], into: Target, depth: THREE.Texture, camera: THREE.PerspectiveCamera, wind: THREE.Vector3, thermal: boolean): void {
    const u = this.march.uniforms, e = camera.matrixWorld.elements, t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), v = (k: string) => u[k]!.value as THREE.Vector3
    this.depth.value = depth; this.lens.value.set(camera.near, camera.far, 0, 0)
    v('uEye').copy(camera.position); v('uAhead').set(-e[8]!, -e[9]!, -e[10]!)
    v('uRight').set(e[0]!, e[1]!, e[2]!).multiplyScalar(t * camera.aspect); v('uUp').set(e[4]!, e[5]!, e[6]!).multiplyScalar(t)
    const sh = shared.sfSh.value
    v('uSky').copy(sh[0]!).add(sh[1]!); v('uBounce').copy(sh[0]!).sub(sh[1]!).multiplyScalar(0.6)
    u.uThermal!.value = thermal ? 1 : 0
    const colour = new THREE.Color(0, 0, 0)
    renderer.setRenderTarget(this.half); renderer.setClearColor(colour, 1); renderer.clear()
    // the farthest first
    clouds.sort((a, b) => middle.copy(b.size).multiplyScalar(0.5).add(b.min).distanceToSquared(camera.position) - middle.copy(a.size).multiplyScalar(0.5).add(a.min).distanceToSquared(camera.position))
    for (const c of clouds) {
      u.tGrid!.value = c.texture; v('uMin').copy(c.min); v('uSize').copy(c.size); u.uPeak!.value = c.peak; u.uThick!.value = c.thickness; u.uFine!.value = c.kind === 'fire' ? 2.7 : 1; u.uFire!.value = c.kind === 'fire' ? 1 : 0; u.uAge!.value = c.kind === 'fire' ? 3 : c.age
      u.uSmoke!.value = c.kind === 'fire' ? 1 : 0.12
      // what the billows drift with: the wind, and upwards where it burns
      v('uDrift').copy(wind).multiplyScalar(c.age * 0.7).add(middle.set(c.source.x, c.source.y + (c.kind === 'fire' ? c.age * 2.7 : 3.2 * (1 - Math.exp(-c.age * 0.5)) * 2 + c.age * 0.35), c.source.z))
      this.march.draw(renderer, this.half)
    }
    this.lay.uniforms.tCloud!.value = this.half.texture
    this.lay.draw(renderer, into)
  }
}
