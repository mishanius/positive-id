/**
 * Every material in the game is made here, so that light, shadow, air and temperature are the same on everything.
 *
 *   const { material, depth } = surfaceMaterial({
 *     name: 'asphalt',
 *     uniforms: { tColour: { value: texture } },
 *     fragmentHead: 'uniform sampler2D tColour;',
 *     surface: `
 *       vec3 c = texture(tColour, vWorld.xz / 3.0).rgb;
 *       s.albedo = c * c;       // linear: 0.05 fresh asphalt, 0.3 concrete, 0.8 white paint
 *       s.roughness = 0.9;
 *       s.sunWarm = 14.0;       // °C it gains in full sun
 *     `,
 *   })
 *   const mesh = new THREE.Mesh(geometry, material)
 *   mesh.castShadow = true
 *   mesh.customDepthMaterial = depth
 *
 * Given in `surface` (and in functions of `fragmentHead`):
 *   vec3 vWorld      metres                      vec2 vUv, vec4 vColor   from the geometry; vColor is 1 without colours
 *   vec3 vNormal     world, length 1, on double sided things turned to the camera; `s.normal` starts with it
 *   float sfPixel    metres one pixel covers here: fade out what is finer, or it flickers
 *   float sfTime     seconds                     float sfNight           0 day .. 1 night, for lamps and lit windows
 *   float sfHash(vec2), sfHash(vec3), sfNoise(vec2), sfNoise(vec3), sfFbm(vec2)     0..1
 * `s` starts as a dull grey wall: set only what differs. `s.emission` is in the same unit as light: 1 is a white wall in the
 * noon sun, a lit window at night 0.004 to 0.02, the glass of a street lamp 2, a headlamp 10.
 *
 * Own values go from `vertex` to `surface` with `varying`, the same line in both heads. Instanced and batched meshes work,
 * `instanceColor` too (in `vertex`, under #ifdef USE_INSTANCING_COLOR). Names that begin with `sf` are taken, and so is `luminance()`.
 * To test on a page of your own, draw straight to the canvas: the picture is then a plain sunny day without shadows.
 *
 * Leaving out what the camera does not see: ask `needed(x, y, z, radius)`. A tower outside the picture may still throw its shadow into it.
 * The ground layer `water` is drawn by src/view/water.ts, nobody else.
 */
import * as THREE from 'three'

export interface SurfaceSpec {
  name: string
  uniforms?: Record<string, THREE.IUniform>
  defines?: Record<string, string | number>
  /** declarations for the vertex shader */
  vertexHead?: string
  /** may change `vec3 P` and `vec3 N`: object space, with instanceMatrix and modelMatrix applied after it; with `world: true` they are taken as world space */
  vertex?: string
  world?: boolean
  fragmentHead?: string
  /** fills `Surface s` */
  surface: string
  doubleSided?: boolean
  /** alpha test: `s.alpha` under this is not drawn, in the shadow too */
  cutout?: number
  /** layers of thin things, e.g. glass and marks on the road; 1, 2, 3 … the higher one wins */
  polygonOffset?: number
}

/** random numbers in a cube: smooth noise is then one look-up instead of eight small calculations, which a phone builds and draws much faster */
const GRAIN = 64
function grain(): THREE.Data3DTexture {
  const data = new Uint8Array(GRAIN ** 3)
  let s = 20261231
  for (let i = 0; i < data.length; i++) { s = (s * 48271) % 2147483647; data[i] = (s >> 7) & 255 }
  const t = new THREE.Data3DTexture(data, GRAIN, GRAIN, GRAIN)
  t.format = THREE.RedFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true
  return t
}

/** One value for all materials. GameView sets them; until then they are a clear afternoon. */
export const shared = {
  sfGrain: { value: grain() },
  /** 0 day camera, 1 thermal camera (writes °C against the air) */
  sfMode: { value: 0 },
  sfTime: { value: 0 },
  sfNight: { value: 0 },
  /** changes every frame, so that the fine pattern in soft shadows does not stand still */
  sfFrame: { value: 0 },
  sfSunDir: { value: new THREE.Vector3(-0.45, 0.72, 0.53).normalize() },
  sfSunColor: { value: new THREE.Vector3(1.0, 0.93, 0.82) },
  /** light of the sky and of the bright ground, divided by pi, as spherical harmonics with the constants multiplied in */
  sfSh: {
    value: [
      new THREE.Vector3(0.15, 0.165, 0.19), new THREE.Vector3(0.03, 0.05, 0.085), ...Array.from({ length: 7 }, () => new THREE.Vector3()),
    ],
  },
  /** the sky all round (equirectangular, with mip levels for rough surfaces) */
  sfSky: { value: null as THREE.Texture | null },
  sfSkyLod: { value: 6 },
  sfShadowA: { value: null as THREE.Texture | null },
  sfShadowB: { value: null as THREE.Texture | null },
  /** world to map: u, v, and depth away from the sun (all 0..1) */
  sfShadowM: { value: [new THREE.Matrix4().makeScale(0, 0, 0).setPosition(9, 9, 0), new THREE.Matrix4().makeScale(0, 0, 0).setPosition(9, 9, 0)] },
  /** map: uv per metre right and up, depth in metres, size of a texel in metres */
  sfShadowP: { value: [new THREE.Vector4(1, 1, 1, 1), new THREE.Vector4(1, 1, 1, 1)] },
  /** turns world directions into the light's: right, up, towards the sun */
  sfShadowAxes: { value: new THREE.Matrix3() },
  /** air: thickness at the ground (1/m), height in which it thins out (m), share that thermal feels, how much brighter towards the sun */
  sfAir: { value: new THREE.Vector4(5e-5, 1100, 0.7, 0.6) },
  sfAirColor: { value: new THREE.Vector3(0.3, 0.37, 0.47) },
  /** clouds drifting past the sun: share of the ground in their shade, and how far they have come (m) */
  sfClouds: { value: new THREE.Vector4(0, 0, 0, 0) },
  /** thermal: how long each spot of ground was in the sun before now (0..1), seen from above, and half the side of that map in metres; 0: there is none */
  sfWarm: { value: null as THREE.Texture | null },
  sfWarmHalf: { value: 0 },
  /** thermal: how much the sun warms now, how much of the day is left, the sky in °C against the air, slow noise in °C */
  sfHeat: { value: new THREE.Vector4(1, 0, -38, 0.9) },
}

/** set before the first material is made: a phone looks up the shadow less often for each dot */
export const lean = { on: false }

/** a pattern that is fixed to the ground would crawl over these */
const MOVES = /^(people|carried|cars|far cars|missile|plume|sea)$/

const TOOLS = /* glsl */ `
struct Surface {
  vec3 albedo; vec3 normal; float roughness; float metal; float ao; float clearcoat; float translucency; vec3 emission; float alpha;
  /* °C above the air */ float heat; /* °C gained in full sun */ float sunWarm; /* 0..1, share of the cold sky it mirrors in thermal */ float mirror;
};
uniform float sfTime, sfNight; uniform sampler3D sfGrain;
float sfPixel;
float sfHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float sfHash(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float sfNoise(vec3 p) { vec3 i = floor(p), f = p - i; return textureLod(sfGrain, (i + f * f * (3. - 2. * f) + .5) / 64., 0.).r; }
float sfNoise(vec2 p) { return sfNoise(vec3(p, 32.)); }
float sfFbm(vec2 p) {
  float v = 0., a = .5;
  for (int i = 0; i < 4; i++) { v += a * sfNoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 17.3; a *= .5; }
  return v * 1.0667;
}
`

const LIGHT = /* glsl */ `
uniform int sfMode;
uniform float sfFrame, sfSkyLod;
uniform vec3 sfSunDir, sfSunColor, sfAirColor;
uniform vec3 sfSh[9];
uniform sampler2D sfSky, sfShadowA, sfShadowB, sfWarm;
uniform float sfWarmHalf;
uniform mat4 sfShadowM[2];
uniform vec4 sfShadowP[2];
uniform mat3 sfShadowAxes;
uniform vec4 sfAir, sfHeat, sfClouds;

vec3 sfIrradiance(vec3 n) {
  return max(vec3(0.), sfSh[0] + sfSh[1] * n.y + sfSh[2] * n.z + sfSh[3] * n.x + sfSh[4] * (n.x * n.y) + sfSh[5] * (n.y * n.z)
    + sfSh[6] * (3. * n.z * n.z - 1.) + sfSh[7] * (n.x * n.z) + sfSh[8] * (n.x * n.x - n.y * n.y));
}
vec3 sfReflection(vec3 r, float rough) {
  return textureLod(sfSky, vec2(atan(r.z, r.x) * .15915494 + .5, acos(clamp(r.y, -1., 1.)) * .31830989), sqrt(rough) * sfSkyLod).rgb;
}
float sfDither(vec2 p) { return fract(52.9829189 * fract(dot(p + 5.588238 * sfFrame, vec2(.06711056, .00583715)))); }
#ifdef SF_LEAN
/* a phone has only one map */
float sfTap(int k, vec2 uv) { return textureLod(sfShadowA, uv, 0.).r; }
bool sfInMap(vec3 P, out int k, out vec3 q) { k = 0; q = (sfShadowM[0] * vec4(P, 1.)).xyz; return max(abs(q.x - .5), abs(q.y - .5)) < .498; }
#else
float sfTap(int k, vec2 uv) { return k == 0 ? textureLod(sfShadowA, uv, 0.).r : textureLod(sfShadowB, uv, 0.).r; }

/* where P lies in the finer of the two maps that holds it; false: in none, so nothing is known to stand in the sun */
bool sfInMap(vec3 P, out int k, out vec3 q) {
  k = 0; q = (sfShadowM[0] * vec4(P, 1.)).xyz;
  if (max(abs(q.x - .5), abs(q.y - .5)) < .494) return true;
  k = 1; q = (sfShadowM[1] * vec4(P, 1.)).xyz;
  return max(abs(q.x - .5), abs(q.y - .5)) < .498;
}
#endif
/* on a tilted surface the depth changes from tap to tap: this is by how much for one metre right and up in the light's view */
vec2 sfSlope(vec3 n) { vec3 l = sfShadowAxes * n; return clamp(l.xy / max(l.z, .05), -14., 14.); }

/* the soft shade of small clouds high above, some hundred metres wide */
float sfCloudShade(vec3 P) {
  if (sfClouds.x <= 0.) return 1.;
  vec2 p = (P.xz - sfSunDir.xz * (P.y / max(sfSunDir.y, .1)) + sfClouds.yz) * .0021;
  return 1. - .72 * smoothstep(.86 - sfClouds.x * .55, 1.0 - sfClouds.x * .3, sfNoise(p) * .62 + sfNoise(p * 2.3 + 9.) * .27 + sfNoise(p * 5.1 + 4.) * .13);
}

/*
 * The share of the sun's disc that is seen from P. The sun is half a degree wide, so the edge of a shadow is as soft as the thing that
 * throws it is far away: 1 cm under a hand, a metre at the end of a tower's shadow.
 */
#ifdef SF_LEAN
const int SF_SEARCH = 6, SF_SOFT = 8;
#else
const int SF_SEARCH = 10, SF_SOFT = 14;
#endif
/* memory: warm ground remembers, so for temperature the edge of a shadow is wide, whatever throws it */
float sfSunlight(vec3 P, vec3 n, bool memory) {
  int k; vec3 q;
  if (!sfInMap(P, k, q)) return 1.;
  vec4 m = sfShadowP[k];
  vec2 slope = sfSlope(n);
  float z = q.z * m.z, bias = m.w * (.6 + .8 * length(slope)) + (memory ? .05 : .003);
  float turn = 6.2831853 * sfDither(gl_FragCoord.xy), sum = 0., found = 0., reach = max(.55, m.w * 2.5);
  if (!memory) {
  for (int i = 0; i < SF_SEARCH; i++) {
    float t = (float(i) + .3) / float(SF_SEARCH), r = .9 * t * t + m.w * .7, a = turn + float(i) * 2.399963;
    vec2 o = r * vec2(cos(a), sin(a));
    float gap = z + dot(slope, o) - sfTap(k, q.xy + o * m.xy) * m.z;
    // only what is far enough away to reach over from there counts
    if (gap > bias && r < gap * .0058 + 1.6 * m.w) { sum += gap; found += 1.; }
  }
  if (found < .5) return 1.;
  reach = max(sum / found * .0058, m.w * 1.15);
  }
  float lit = 0.;
  for (int i = 0; i < SF_SOFT; i++) {
    float r = reach * sqrt((float(i) + .5) / float(SF_SOFT)), a = turn + float(i) * 2.399963;
    vec2 o = r * vec2(cos(a), sin(a));
    lit += step(z + dot(slope, o) - sfTap(k, q.xy + o * m.xy) * m.z, bias);
  }
  return lit / float(SF_SOFT);
}

/*
 * Whatever one looks at, and however closely: real things have small stains, grains and cracks at the size of a few pixels. One pattern,
 * always about three pixels fine, that slides from one size to the next while the camera zooms.
 */
float sfGrit(vec3 P) {
  float o = -log2(max(sfPixel, 1e-3) * 2.4), k = floor(o), f = o - k; vec3 q = P * exp2(k) + 11.3;
  return .5 + (mix(sfNoise(q), sfNoise(q * 2. + 5.1), f) - .5) / sqrt(f * f + (1. - f) * (1. - f));
}

/* sun, rain and dust: no two spots of a city have quite the same tone, and what stands upright is streaked downwards */
vec3 sfWeather(vec3 P) {
  float wide = sfNoise(P.xz * .043 + 3.7), near = sfNoise(P * mix(vec3(.33), vec3(1.15, .07, 1.15), smoothstep(.7, .3, abs(vNormal.y))) + 7.9);
  return (1. + (wide - .5) * .26 + (near - .5) * .3) * mix(vec3(1.045, 1., .93), vec3(.965, 1., 1.05), wide * .6 + near * .4);
}

/* how much air lies between the camera and P, as optical thickness; it thins out with height */
float sfAirMass(vec3 P) {
  float a = max(P.y, 0.) / sfAir.y, b = max(cameraPosition.y, 0.) / sfAir.y, d = b - a;
  return sfAir.x * distance(P, cameraPosition) * (abs(d) < 1e-3 ? exp(-a) : (exp(-a) - exp(-b)) / d);
}
vec3 sfVeil(vec3 V) { float t = max(dot(-V, sfSunDir), 0.); return sfAirColor * (1. + sfAir.w * t * t * t); }

float sfPeak(float a2, float nh) { float d = nh * nh * (a2 - 1.) + 1.; return a2 / (d * d); }

/* light that reaches the camera; alpha: the share that is not light from the sky, which contact shade must leave alone */
vec4 sfDayLight(Surface s, vec3 V, float sun) {
  vec3 N = s.normal, L = sfSunDir, H = normalize(V + L);
  float nv = max(dot(N, V), .03), nl = dot(N, L), facing = dot(vNormal, L);
  sun *= sfCloudShade(vWorld);
  vec3 paint = s.albedo * (1. - s.metal), f0 = mix(vec3(.04), s.albedo, s.metal);

  // bumps finer than a pixel make a surface rougher, otherwise they glitter
  vec3 dx = dFdx(N), dy = dFdy(N);
  float a2 = s.roughness * s.roughness; a2 = clamp(a2 * a2 + min(.3, .5 * (dot(dx, dx) + dot(dy, dy))), 2e-5, 1.);

  vec3 direct = paint * max(nl, 0.);
  direct += paint * s.translucency * (max(-nl, 0.) + .25 * pow(max(dot(-V, L), 0.), 3.));
  if (nl > 0.) {
    float nh = max(dot(N, H), 0.), fresnel = pow(1. - max(dot(V, H), 0.), 5.);
    float vis = .5 / (nl * sqrt(nv * nv * (1. - a2) + a2) + nv * sqrt(nl * nl * (1. - a2) + a2));
    direct += (f0 + (1. - f0) * fresnel) * min(sfPeak(a2, nh) * vis * nl, 60.);
  }
  vec3 sky = paint * sfIrradiance(N) * s.ao;

  // the sky mirrored in the surface
  vec4 r = s.roughness * vec4(-1., -.0275, -.572, .022) + vec4(1., .0425, 1.04, -.04);
  float k = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
  vec3 mirrored = sfReflection(reflect(-V, N), s.roughness) * (f0 * (-1.04 * k + r.z) + (1.04 * k + r.w)) * s.ao;

  if (s.clearcoat > 0.) {
    float cv = max(dot(vNormal, V), .03), coat = s.clearcoat * (.04 + .96 * pow(1. - cv, 5.));
    direct *= 1. - coat; sky *= 1. - coat; mirrored *= 1. - coat;
    mirrored += sfReflection(reflect(-V, vNormal), .06) * coat * s.ao;
    if (facing > 0.) direct += vec3(coat * min(sfPeak(3e-5, max(dot(vNormal, H), 0.)) * .25, 300.));
  }
  vec3 colour = direct * sfSunColor * sun + mirrored + s.emission;
  float clear = exp(-sfAirMass(vWorld));
  colour = mix(sfVeil(V), min(colour + sky, vec3(60.)), clear);
  return vec4(colour, 1. - clear * luminance(sky) / max(luminance(colour), 1e-6));
}

/* the maps hold the root, so that the dark half has more steps */
float sfRemembered(vec2 p) { float v = textureLod(sfWarm, p / sfWarmHalf * .5 + .5, 0.).r; return v * v; }

/* the temperature the thermal camera reads, in °C against the air */
float sfTemperature(Surface s, vec3 V, bool ground, float lit) {
  float up = vNormal.y, facing = dot(vNormal, sfSunDir), dark = 1.25 - .7 * clamp(luminance(s.albedo), 0., 1.);
  float sun = sfHeat.x > 0. && facing > 0. ? (ground ? sfRemembered(vWorld.xz) : lit) * min(facing * 1.35, 1.) : 0.;
  // after sunset heavy things give back the day; thin ones and roofs under the open sky are cold soon
  float heavy = mix(.05, .4, smoothstep(3., 7., s.sunWarm)) * (1. - .7 * smoothstep(.5, .9, up) * smoothstep(2.6, 4., vWorld.y));
  float t = s.heat + s.sunWarm * dark * (sfHeat.x * sun + sfHeat.y * heavy) - 1.6 * sfNight * max(up, 0.) * s.ao;
  t += sfHeat.w * (sfNoise(vWorld * .23) + .5 * sfNoise(vWorld * 1.1) + .25 * sfNoise(vWorld * 5.3) * smoothstep(.3, .05, sfPixel) - .85);
  float m = s.mirror + (1. - s.mirror) * .5 * pow(1. - max(dot(s.normal, V), 0.), 5.);
  t = mix(t, mix(-1., sfHeat.z, smoothstep(-.1, .7, reflect(-V, s.normal).y)), m);
  return t * exp(-sfAirMass(vWorld) * sfAir.z);
}
`

const vertexShader = (spec: SurfaceSpec) => /* glsl */ `
#include <batching_pars_vertex>
attribute vec4 color;
varying vec3 vWorld;
varying vec3 sfNormal;
varying vec2 vUv;
varying vec4 vColor;
${spec.vertexHead ?? ''}
void main() {
  vec3 P = position, N = normal;
  vUv = uv; vColor = color;
  {
${spec.vertex ?? ''}
  }
#ifndef SF_WORLD
  mat4 sfM = modelMatrix;
  #ifdef USE_INSTANCING
  sfM = modelMatrix * instanceMatrix;
  #endif
  #ifdef USE_BATCHING
  #include <batching_vertex>
  sfM = modelMatrix * batchingMatrix;
  #endif
  P = (sfM * vec4(P, 1.)).xyz;
  N = mat3(sfM) * (N / max(vec3(dot(sfM[0].xyz, sfM[0].xyz), dot(sfM[1].xyz, sfM[1].xyz), dot(sfM[2].xyz, sfM[2].xyz)), 1e-12));
#endif
  vWorld = P; sfNormal = N;
  gl_Position = projectionMatrix * (viewMatrix * vec4(P, 1.));
}`

const fragmentStart = (spec: SurfaceSpec, lit: boolean) => /* glsl */ `
layout(location = 0) out highp vec4 sfOut;
varying vec3 vWorld;
varying vec3 sfNormal;
varying vec2 vUv;
varying vec4 vColor;
vec3 vNormal;
${TOOLS}${lit ? LIGHT : ''}
${spec.fragmentHead ?? ''}
void main() {
  sfPixel = max(length(dFdx(vWorld)), length(dFdy(vWorld)));
  vNormal = normalize(sfNormal);
#ifdef SF_DOUBLE
  if (!gl_FrontFacing) vNormal = -vNormal;
#endif
  Surface s = Surface(vec3(.45), vNormal, .85, 0., 1., 0., 0., vec3(0.), 1., 0., 6., .05);
  {
${spec.surface}
  }`

const fragmentShader = (spec: SurfaceSpec) => /* glsl */ `${fragmentStart(spec, true)}
  float sfCover = 1.;
#ifdef SF_CUTOUT
  // the edge of a leaf becomes a share of the pixel, not a stair
  sfCover = clamp((s.alpha - float(SF_CUTOUT)) / max(fwidth(s.alpha), .02) + .5, 0., 1.);
  if (sfCover < .06) discard;
#endif
  s.normal = normalize(s.normal);
  vec3 V = normalize(cameraPosition - vWorld);
  // the ground remembers the last hour; everything above it, as far as we know, only the sun of now
  bool sfThermal = sfMode != 0, sfGround = sfThermal && vNormal.y > .7 && vWorld.y < .75 && max(abs(vWorld.x), abs(vWorld.z)) < sfWarmHalf, sfFaces = dot(vNormal, sfSunDir) > 0.;
  // asked for only once here: it is by far the longest piece, and every further call would double what has to be built
  float sfSun = !sfGround && (sfFaces || !sfThermal && s.translucency > 0.) ? sfSunlight(vWorld, sfFaces ? vNormal : sfSunDir, sfThermal) : 0.;
  if (!sfThermal) {
#ifndef SF_MOVES
    s.albedo *= sfWeather(vWorld) * (1. + (sfGrit(vWorld) - .5) * .5 * (1. - s.clearcoat));
#endif
    sfOut = sfDayLight(s, V, sfSun);
#ifdef SF_CUTOUT
    sfOut.a = sfCover;
#endif
    sfOut = linearToOutputTexel(sfOut);
  } else sfOut = vec4(sfTemperature(s, V, sfGround, sfSun), 0., 0., sfCover);
}`

const depthShader = (spec: SurfaceSpec) =>
  spec.cutout === undefined
    ? 'layout(location = 0) out highp vec4 sfOut;\nvoid main() { sfOut = vec4(1.); }'
    : `${fragmentStart(spec, false)}
  if (s.alpha < float(SF_CUTOUT)) discard;
  sfOut = vec4(1.);
}`

export function surfaceMaterial(spec: SurfaceSpec): { material: THREE.ShaderMaterial; depth: THREE.ShaderMaterial } {
  const defines: Record<string, string | number> = { ...spec.defines }
  if (spec.world) defines.SF_WORLD = 1
  if (lean.on) defines.SF_LEAN = 1
  if (MOVES.test(spec.name)) defines.SF_MOVES = 1
  if (spec.doubleSided) defines.SF_DOUBLE = 1
  if (spec.cutout !== undefined) defines.SF_CUTOUT = spec.cutout
  const make = (name: string, fragment: string) =>
    new THREE.ShaderMaterial({
      name, defines: { ...defines }, uniforms: { ...shared, ...spec.uniforms }, vertexShader: vertexShader(spec), fragmentShader: fragment,
      glslVersion: THREE.GLSL3, side: spec.doubleSided ? THREE.DoubleSide : THREE.FrontSide, toneMapped: false, fog: false,
    })
  const material = make(spec.name, fragmentShader(spec))
  if (spec.cutout !== undefined) material.alphaToCoverage = true
  if (spec.polygonOffset) {
    material.polygonOffset = true
    material.polygonOffsetFactor = -spec.polygonOffset
    material.polygonOffsetUnits = -4 * spec.polygonOffset
  }
  const depth = make(`${spec.name} shadow`, depthShader(spec))
  // open shells (leaves, awnings, walls without a back) must stop the sun from both sides
  depth.side = THREE.DoubleSide
  depth.colorWrite = false
  material.userData.depth = depth
  return { material, depth }
}

// ------------------------------------------------------------------------------------------ what has to be drawn

/** six planes of the camera (nx, ny, nz, d) and the box in the light's view whose content can throw a shadow into the picture; GameView fills them */
export const sight = {
  planes: new Float64Array(24),
  /** light's right, up, towards the sun, each x y z */
  axes: new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]),
  /** centre right, centre up, half width, half height, lowest and highest along the light */
  box: new Float64Array([0, 0, 1e9, 1e9, -1e9, 1e9]),
}

/** For a ball around x, y, z: 2 = in the picture, 1 = outside, but its shadow may fall into it (the simplest level will do), 0 = leave it out. */
export function needed(x: number, y: number, z: number, radius: number): 0 | 1 | 2 {
  const p = sight.planes
  let seen = true
  for (let i = 0; i < 24; i += 4) {
    if (p[i]! * x + p[i + 1]! * y + p[i + 2]! * z + p[i + 3]! < -radius) { seen = false; break }
  }
  if (seen) return 2
  const a = sight.axes, b = sight.box
  if (Math.abs(a[0]! * x + a[1]! * y + a[2]! * z - b[0]!) > b[2]! + radius) return 0
  if (Math.abs(a[3]! * x + a[4]! * y + a[5]! * z - b[1]!) > b[3]! + radius) return 0
  const along = a[6]! * x + a[7]! * y + a[8]! * z
  return along > b[4]! - radius && along < b[5]! + radius ? 1 : 0
}
