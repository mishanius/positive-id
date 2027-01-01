/**
 * Draws the clouds into a picture of their own, which covers only the window in which there are any: walks through each grid along the line of sight and carves fine
 * billows into it. So a cloud far away is as sharp as the houses beside it, and one that fills the screen still costs little. The join lays them over the picture.
 */
import * as THREE from 'three'
import { Pass, target, type Target } from '../pass.ts'
import { shared } from '../surface.ts'
import type { Cloud, CloudKind } from './cloud.ts'
import { billows } from './noise.ts'
import { Trails } from './trails.ts'

const marchShader = /* glsl */ `
precision highp sampler3D;
uniform sampler3D tGrid, tNoise; uniform sampler2D tDepth; uniform vec4 uLens, uWindow; uniform vec3 uEye, uAhead, uRight, uUp, uMin, uSize, uDrift;
uniform float uPeak, uThick, uFine, uFire, uAge, uFrame, uThermal, uSmoke, sfTime; uniform int uSteps;
uniform vec3 sfSunDir, sfSunColor, sfAirColor, uSky, uBounce, uEarth, uStone; uniform vec4 sfAir;
vec3 glow(float h) { h = max(h - .1, 0.) * 1.11; return mix(vec3(1., .16, .015), vec3(1., .62, .2), smoothstep(.15, .85, h)) * h * h; }
void main() {
  vec2 here_ = uWindow.xy + uvAt * uWindow.zw, q = here_ * 2. - 1.; vec3 way = uAhead + q.x * uRight + q.y * uUp; float per = length(way); way /= per;
  float d = textureLod(tDepth, here_, 0.).r, ground = uLens.x * uLens.y / (uLens.y - d * (uLens.y - uLens.x)) * per;
  vec3 a = (uMin - uEye) / way, b = (uMin + uSize - uEye) / way, lo = min(a, b), hi = max(a, b);
  float t0 = max(max(lo.x, lo.y), lo.z), t1 = min(min(min(hi.x, hi.y), hi.z), ground);
  if (t1 <= t0) discard;
  float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * uFrame, vec2(.06711056, .00583715)))), n = float(uSteps), dt = (t1 - t0) / n, through = 1., warm = 0.;
  vec3 light = vec3(0.), towards = way * dt; float mu = dot(way, sfSunDir), phase = .62 + .55 * pow(max(mu, 0.), 4.) + .22 * mu * mu;
  float fine = mix(.86, .62, smoothstep(0., 10., uAge));
  // A low sun lights what stands upright three times as much as the street: a column of smoke would be as bright as the ground behind it, and from far away nobody would see it
  vec3 sunlight = sfSunColor * mix(1., min(sfSunDir.y * 1.25, 1.), .6);
  for (int i = 0; i < uSteps; i++) {
    float t = t0 + (float(i) + turn) * dt; vec3 p = uEye + way * t, u = (p - uMin) / uSize; vec4 g = texture(tGrid, u);
    if (g.r < .02) continue;
    float rho = g.r * g.r * uPeak, thin = clamp(g.r * 1.7, 0., 1.);
    // billows: big ones drift with the cloud, small ones ride on them and turn faster while it is young; soft at the ground
    vec3 f = (p - uDrift) * uFine, bend = vec3(texture(tNoise, f * .031).a, texture(tNoise, f * .031 + .37).a, texture(tNoise, f * .031 + .71).a) - .5, w = f + bend * 5.5, ride = (w - uDrift * uFine * .3) * .27;
    vec4 big = texture(tNoise, w * .072);
    // the block of noise repeats every four metres here: each large billow sets its small ones aside by another step, or one would see rows of the same lumps
    ride += (big.gba - .5) * .5; vec4 small = texture(tNoise, ride), tiny = texture(tNoise, (f - uDrift * uFine * .5 + bend * 2.) * .93);
    float n = big.r * .46 + small.r * .31 + tiny.r * .23;
    // hot gas boils in round lumps; what is left of it after some seconds is drawn out into threads
    n = mix(n, clamp(1. - 2.4 * abs(dot(vec3(big.a, small.a, tiny.a), vec3(1., .6, .4)) - 1.), 0., 1.), .62 * smoothstep(.8, 4., uAge)); float edge = (1. - n) * fine;
    // here a billow ends sharply, there the wind has pulled it to shreds
    float loose = smoothstep(-.12, .2, bend.z) * smoothstep(.2, 2., uAge); rho *= .03 + .97 * smoothstep(edge - .03 - .1 * loose, edge + .13 + .3 * loose, thin * (.5 + .55 * big.g));
    if (rho < .0008) continue;
    float soft = clamp((ground - t) * .9, 0., 1.), kill = exp(-rho * uThick * dt * soft), here = through * (1. - kill);
    float hot = max(g.a * 2. - 1., 0.), burnt = min(g.a * 2., 1.);
    if (uThermal > .5) { warm += here * (hot * hot * 900. * (.6 + .8 * n) + 5. * hot + burnt * 6. * exp(-uAge * .35) + mix(1.6, -.8, smoothstep(0., 6., uAge))); }
    else {
      // earth is brown, broken concrete grey, both in patches; burnt things are nearly black, and the first seconds are dark in the middle
      float patch_ = clamp(.5 + 2.4 * bend.y, 0., 1.); vec3 dust = mix(uEarth, uStone, patch_) * .86, soot = mix(vec3(.075, .066, .057), vec3(.028, .026, .025), max(uSmoke, hot)); vec3 skin = mix(dust, soot, clamp(smoothstep(.12, .85, burnt + .35 * (.5 - n)), 0., .96));
      // each billow has a bright side and a dark one: is it getting thicker or thinner towards the sun? And between two of them is a crease into which little light falls:
      // with the sun behind the camera every side is the bright one, and only the creases give the smoke a shape
      float powder = 1. - .3 * exp(-rho * 1.4), lump = clamp(1. - 4. * (texture(tNoise, w * .072 + sfSunDir * .055).r - big.r) - 3. * (texture(tNoise, ride + sfSunDir * .045).r - small.r), .2, 1.9), top = smoothstep(.3, .7, n), s = g.g * lump * mix(.1, 1.1, top);
      // light wanders from grain to grain, so the side away from the sun is never black, and it takes on the colour of the dust
      s *= mix(1., 1. / sqrt(max(g.g, .02)), .65);
      // and what looks up is brighter than what looks down, in the shade too: without this the dark side is flat
      float above = clamp(1. - 3. * (texture(tNoise, ride + vec3(0., .05, 0.)).r - small.r) + 1.3 * (n - .5), .3, 1.8) * mix(.3, 1., top);
      light += here * (skin * (sunlight * (s * phase * powder * .92 + .26 * (.3 + .7 * g.b) * above) + uSky * (.35 + .75 * g.b) * above + uBounce * (1. - g.b * .6)) + glow(clamp(hot * (1.25 - .7 * n + .3 * small.g), 0., 1.)) * mix(24., 7., uFire));
    }
    through *= kill; if (through < .012) { through = 0.; break; }
  }
  if (uThermal > .5) { float left = pow(through, .42); o = vec4(warm * (1. - left) / max(1. - through, 1e-4), 0., 0., left); return; }
  float clear = exp(-sfAir.x * distance(uEye, uMin + uSize * .5) * .62);
  o = vec4(light * clear + sfAirColor * (1. - clear) * (1. - through), through);
}`

/** the two colours of the dust: earth from below is dark and damp; what the blast sweeps off the street is dry and pale, and plaster is paler still */
const DUST: Partial<Record<CloudKind, [number[], number[]]>> = { blast: [[0.335, 0.262, 0.188], [0.262, 0.238, 0.21]], dust: [[0.45, 0.355, 0.24], [0.36, 0.3, 0.225]], wall: [[0.45, 0.4, 0.34], [0.37, 0.35, 0.325]], fall: [[0.45, 0.4, 0.34], [0.37, 0.35, 0.325]] }
const middle = new THREE.Vector3(), corner = new THREE.Vector3(), room = new THREE.Box3()
/** their picture has two thirds of the dots of the real one, each way: half would blur the billows when a cloud fills the screen */
const SHARE = 0.66

export class Volumes {
  private half: Target
  private readonly depth = { value: null as THREE.Texture | null }
  private readonly lens = { value: new THREE.Vector4() }
  /** the piece of the picture that holds all clouds: left, bottom, width, height, 0..1; and how much of their own picture is used for it */
  readonly window = new THREE.Vector4(0, 0, 1, 1)
  readonly part = new THREE.Vector2(1, 1)
  readonly march: Pass
  readonly trails = new Trails()
  private readonly making = billows()
  /** the noise of the billows is made: before that a cloud has none */
  ready = false

  constructor() {
    this.half = target(16, 16)
    const v = () => ({ value: new THREE.Vector3() }), f = (n = 0) => ({ value: n })
    this.march = new Pass('cloud', marchShader, {
      tGrid: { value: null }, tNoise: { value: null }, tDepth: this.depth, uLens: this.lens, uWindow: { value: this.window }, uEye: v(), uAhead: v(), uRight: v(), uUp: v(), uMin: v(), uSize: v(), uDrift: v(), uPeak: f(1), uThick: f(1), uFine: f(1), uFire: f(), uAge: f(),
      uFrame: shared.sfFrame, uThermal: f(), uSmoke: f(), uEarth: v(), uStone: v(), uSteps: { value: 44 }, sfTime: shared.sfTime, sfSunDir: shared.sfSunDir, sfSunColor: shared.sfSunColor, sfAirColor: shared.sfAirColor, sfAir: shared.sfAir, uSky: v(), uBounce: v(),
    }, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.SrcAlphaFactor })
  }

  /** makes a small piece of the noise, a few milliseconds of work; or all that is left */
  prepare(all = false): void {
    for (const until = performance.now() + 2; !this.ready && (all || performance.now() < until);) {
      const step = this.making.next()
      if (step.done) { this.march.uniforms.tNoise!.value = step.value; this.ready = true }
    }
  }

  size(width: number, height: number): void { this.half.setSize(Math.ceil(width * SHARE), Math.ceil(height * SHARE)) }

  /** never more than one dot for a dot of the picture */
  private frame(clouds: Cloud[], camera: THREE.PerspectiveCamera): void {
    let x0 = 1, x1 = 0, y0 = 1, y1 = 0
    const box = (min: THREE.Vector3, max: THREE.Vector3): void => {
      for (let i = 0; i < 8; i++) {
        middle.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).project(camera)
        x0 = Math.min(x0, middle.x * 0.5 + 0.5); x1 = Math.max(x1, middle.x * 0.5 + 0.5); y0 = Math.min(y0, middle.y * 0.5 + 0.5); y1 = Math.max(y1, middle.y * 0.5 + 0.5)
      }
    }
    for (const c of clouds) box(c.min, corner.copy(c.min).add(c.size))
    if (this.trails.busy) { this.trails.box(room); box(room.min, room.max) }
    const { width: w, height: h } = this.half, rim = 0.006
    x0 = THREE.MathUtils.clamp(x0 - rim, 0, 0.99); y0 = THREE.MathUtils.clamp(y0 - rim, 0, 0.99); x1 = THREE.MathUtils.clamp(x1 + rim, x0 + 0.01, 1); y1 = THREE.MathUtils.clamp(y1 + rim, y0 + 0.01, 1)
    const vw = Math.min(w, Math.ceil(((x1 - x0) * w) / SHARE)), vh = Math.min(h, Math.ceil(((y1 - y0) * h) / SHARE))
    this.window.set(x0, y0, x1 - x0, y1 - y0); this.part.set(vw / w, vh / h); this.half.viewport.set(0, 0, vw, vh)
  }

  /** light in rgb, and in alpha what still comes through from behind */
  draw(renderer: THREE.WebGLRenderer, clouds: Cloud[], depth: THREE.Texture, camera: THREE.PerspectiveCamera, wind: THREE.Vector3, thermal: boolean): THREE.Texture {
    if (!this.ready) this.prepare(true)
    const u = this.march.uniforms, e = camera.matrixWorld.elements, t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), v = (k: string) => u[k]!.value as THREE.Vector3
    this.depth.value = depth; this.lens.value.set(camera.near, camera.far, 0, 0)
    v('uEye').copy(camera.position); v('uAhead').set(-e[8]!, -e[9]!, -e[10]!)
    v('uRight').set(e[0]!, e[1]!, e[2]!).multiplyScalar(t * camera.aspect); v('uUp').set(e[4]!, e[5]!, e[6]!).multiplyScalar(t)
    const sh = shared.sfSh.value
    v('uSky').copy(sh[0]!).add(sh[1]!); v('uBounce').copy(sh[0]!).sub(sh[1]!).multiplyScalar(0.6)
    u.uThermal!.value = thermal ? 1 : 0
    const colour = new THREE.Color(0, 0, 0)
    this.frame(clouds, camera)
    renderer.setRenderTarget(this.half); renderer.setClearColor(colour, 1); renderer.clear()
    // the farthest first
    clouds.sort((a, b) => middle.copy(b.size).multiplyScalar(0.5).add(b.min).distanceToSquared(camera.position) - middle.copy(a.size).multiplyScalar(0.5).add(a.min).distanceToSquared(camera.position))
    for (const c of clouds) {
      // while it grows the column stays as dense as it was: thinned out by its size alone it would be a veil after four seconds. Later it dissolves
      u.tGrid!.value = c.texture; v('uMin').copy(c.min); v('uSize').copy(c.size); u.uPeak!.value = c.peak; u.uThick!.value = c.thickness * (c.kind === 'blast' || c.kind === 'wall' ? 1.5 + 6 * THREE.MathUtils.smoothstep(c.age, 0.6, 4) * (1 - THREE.MathUtils.smoothstep(c.age, 9, 20)) : 1); u.uFine!.value = c.kind === 'fire' ? 2.7 : 1; u.uFire!.value = c.kind === 'fire' ? 1 : 0; u.uAge!.value = c.kind === 'fire' ? 3 : c.age
      u.uSmoke!.value = c.kind === 'fire' ? 1 : 0; u.uSteps!.value = c.kind === 'dust' ? 22 : 44; const [earth, stone] = DUST[c.kind] ?? DUST.blast!; v('uEarth').fromArray(earth); v('uStone').fromArray(stone)
      // what the billows drift with: the wind, and upwards where it burns
      v('uDrift').copy(wind).multiplyScalar(c.age * 0.7).add(middle.set(c.source.x, c.source.y + (c.kind === 'fire' ? c.age * 2.7 : 3.2 * (1 - Math.exp(-c.age * 0.5)) * 2 + c.age * 0.35), c.source.z))
      this.march.draw(renderer, this.half)
    }
    if (this.trails.busy) this.trails.draw(renderer, this.half, this.window, depth, camera, wind, middle.copy(shared.sfSunColor.value).multiplyScalar(0.62 * Math.max(shared.sfSunDir.value.y + 0.25, 0.2)).add(v('uSky')), thermal)
    return this.half.texture
  }
}
