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
 *   float sfTime     seconds                     float sfNight           0 day .. 1 night      vec2 sfLamps  for lit windows
 *   float sfHash(vec2), sfHash(vec3), sfNoise(vec2), sfNoise(vec3), sfFbm(vec2)     0..1
 * `s` starts as a dull grey wall: set only what differs. `s.emission` is in the same unit as light: 1 is a white wall in the
 * noon sun, a lit window at night 0.004 to 0.02, the glass of a street lamp 2, a headlamp 10.
 *
 * Own values go from `vertex` to `surface` with `varying`, the same line in both heads. Names that begin with `sf` are taken, and so is `luminance()`.
 *
 * A phone reads and builds every word of a shader, so nothing is in it that it does not use:
 *   - The day camera and the thermal camera have a shader each. What only the thermal one needs (heat, sunWarm, mirror) belongs between
 *     #ifdef SF_HEAT and #endif, what only the day needs (roughness, emission, normal) between #ifndef SF_HEAT and #endif; albedo is for both.
 *   - Things that differ only in numbers share one shader: put the numbers into uniforms, never into `defines` or into the text.
 *   - Safari needs 0.2 s more for every KIND of texture a shader reads (sampler2D, sampler2DArray, sampler3D, usampler2D ...), however often it reads
 *     it. Light, shadow, sky and noise are all sampler2D: what the first picture needs reads nothing else, everything later one kind more at most.
 *   - Make the material as early as you can, before its pictures have arrived: `uniforms: { tColour: { value: null } }`, and set the value later.
 *     The shader is then built while the files are still on their way. A thing stays invisible until its shader is ready; nothing ever waits for one.
 *   - Any other ShaderMaterial of your own: hand it to `announce(material)` when you make it.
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
  /** drawn with an InstancedMesh: `instanceMatrix` is applied before modelMatrix */
  instanced?: boolean
  fragmentHead?: string
  /** fills `Surface s` */
  surface: string
  doubleSided?: boolean
  /** alpha test: `s.alpha` under this is not drawn, in the shadow too */
  cutout?: number
  /** layers of thin things, e.g. glass and marks on the road; 1, 2, 3 … the higher one wins */
  polygonOffset?: number
}

/**
 * Random numbers: smooth noise is then one look-up instead of eight small calculations. A flat picture and not a cube, because Safari needs 0.2 s
 * more for a shader with every further kind of texture in it. Green is the red of another place, which is the next slice: one read gives both.
 */
const GRAIN = 256, ASIDE = [37, 239] as const
function grain(): THREE.DataTexture {
  const n = GRAIN, data = new Uint8Array(n * n * 2)
  let s = 20261231
  for (let i = 0; i < data.length; i += 2) { s = (s * 48271) % 2147483647; data[i] = (s >> 7) & 255 }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) data[(y * n + x) * 2 + 1] = data[(((y + ASIDE[1]) % n) * n + ((x + ASIDE[0]) % n)) * 2]!
  const t = new THREE.DataTexture(data, n, n, THREE.RGFormat)
  t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true
  return t
}

/** One value for all materials. GameView sets them; until then they are a clear afternoon. */
export const shared = {
  sfGrain: { value: grain() },
  /** 0 day camera, 1 thermal camera (writes °C against the air) */
  sfMode: { value: 0 },
  sfTime: { value: 0 },
  /** many pictures are added up (calm.ts) and show things finer than the dots they are drawn with: their size in those dots */
  sfFine: { value: 1 },
  sfNight: { value: 0 },
  /** how bright the lamps behind windows are against the light of the hour (1 at night), and which share of them is on */
  sfLamps: { value: new THREE.Vector2() },
  /** half the width of the sun as seen from the ground, in metres for each metre between a thing and its shadow; the real sun alone: 0.0047 */
  sfSunWide: { value: 0.006 },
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

/** set before the first material is made. `on`: a phone looks up the shadow less often for each dot; `screen`: things are drawn straight to the page, as on a test page */
export const lean = { on: false, screen: true }

/** a pattern that is fixed to the ground would crawl over these */
const MOVES = /^(people|carried|cars|far cars|missile|plume|sea|lump)$/

const TOOLS = /* glsl */ `
struct Surface {
  vec3 albedo; vec3 normal; float roughness; float metal; float ao; float clearcoat; float translucency; vec3 emission; float alpha;
  /* °C above the air */ float heat; /* °C gained in full sun */ float sunWarm; /* 0..1, share of the cold sky it mirrors in thermal */ float mirror; /* only for the names in MOVES: 0 for a thing that stands still now, as a parked car */ float moves;
};
uniform float sfTime, sfNight, sfFine; uniform vec2 sfLamps; uniform sampler2D sfGrain;
float sfPixel;
float luminance(vec3 c) { return dot(c, vec3(.2126729, .7151522, .0721750)); }
float sfHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float sfHash(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float sfNoise(vec3 p) {
  vec3 i = floor(p), f = p - i; f *= f * (3. - 2. * f); i = mod(i, ${GRAIN}.);
  vec2 r = textureLod(sfGrain, (i.xy + vec2(${ASIDE[0]}., ${ASIDE[1]}.) * i.z + f.xy + .5) / ${GRAIN}., 0.).rg; return mix(r.x, r.y, f.z);
}
float sfNoise(vec2 p) { vec2 i = floor(p), f = p - i; return textureLod(sfGrain, (mod(i, ${GRAIN}.) + f * f * (3. - 2. * f) + .5) / ${GRAIN}., 0.).r; }
float sfFbm(vec2 p) {
  float v = 0., a = .5;
  for (int i = 0; i < 4; i++) { v += a * sfNoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 17.3; a *= .5; }
  return v * 1.0667;
}
`

/** both cameras: the sun's shadow and the air */
const LIGHT = /* glsl */ `
uniform float sfFrame, sfSunWide;
uniform vec3 sfSunDir;
uniform sampler2D sfShadowA;
#ifndef SF_LEAN
uniform sampler2D sfShadowB;
#endif
uniform mat4 sfShadowM[SF_MAPS];
uniform vec4 sfShadowP[SF_MAPS];
uniform mat3 sfShadowAxes;
uniform vec4 sfAir;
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

/*
 * The share of the sun's disc that is seen from P. The edge of a shadow is as soft as the thing that throws it is far away: 1 cm under a hand,
 * half a metre at the end of a tower's shadow. The sun is half a degree wide, and the air makes that only a little more: an edge that is softer than in reality looks like a game.
 * Warm walls remember: for temperature the edge is always wide.
 */
#ifdef SF_LEAN
const int SF_SEARCH = 8, SF_SOFT = 12;
#else
const int SF_SEARCH = 10, SF_SOFT = 14;
#endif
float sfSunlight(vec3 P, vec3 n) {
  int k; vec3 q;
  if (!sfInMap(P, k, q)) return 1.;
  vec4 m = sfShadowP[k];
  vec2 slope = sfSlope(n);
  // from read to read the arm of the spiral turns on by the golden angle
  const mat2 ON = mat2(-.7373689, .6754903, -.6754903, -.7373689); float z = q.z * m.z, turn = 6.2831853 * sfDither(gl_FragCoord.xy), lit = 0.; vec2 arm = vec2(cos(turn), sin(turn)); float bias = m.w * (.6 + .8 * length(slope));
#ifdef SF_HEAT
  bias += .05;
  float reach = max(.55, m.w * 2.5);
#else
  bias += .003;
  float sum = 0., found = 0.;
  for (int i = 0; i < SF_SEARCH; i++) {
    float t = (float(i) + .3) / float(SF_SEARCH), r = .9 * t * t + m.w * .7;
    vec2 o = r * arm; arm = ON * arm;
    float gap = z + dot(slope, o) - sfTap(k, q.xy + o * m.xy) * m.z;
    // only what is far enough away to reach over from there counts
    if (gap > bias && r < gap * sfSunWide + 1.6 * m.w) { sum += gap; found += 1.; }
  }
  if (found < .5) return 1.;
  float reach = max(sum / found * sfSunWide, m.w * 1.35);
#endif
  for (int i = 0; i < SF_SOFT; i++) {
    vec2 o = reach * sqrt((float(i) + .5) / float(SF_SOFT)) * arm; arm = ON * arm;
    lit += step(z + dot(slope, o) - sfTap(k, q.xy + o * m.xy) * m.z, bias);
  }
  return lit / float(SF_SOFT);
}

/* how much air lies between the camera and P, as optical thickness; it thins out with height */
float sfAirMass(vec3 P) {
  float a = max(P.y, 0.) / sfAir.y, b = max(cameraPosition.y, 0.) / sfAir.y, d = b - a;
  return sfAir.x * distance(P, cameraPosition) * (abs(d) < 1e-3 ? exp(-a) : (exp(-a) - exp(-b)) / d);
}
`

const DAY = /* glsl */ `
uniform float sfSkyLod;
uniform vec3 sfSunColor, sfAirColor;
uniform vec3 sfSh[9];
uniform sampler2D sfSky;
uniform vec4 sfClouds;
vec3 sfIrradiance(vec3 n) {
  return max(vec3(0.), sfSh[0] + sfSh[1] * n.y + sfSh[2] * n.z + sfSh[3] * n.x + sfSh[4] * (n.x * n.y) + sfSh[5] * (n.y * n.z)
    + sfSh[6] * (3. * n.z * n.z - 1.) + sfSh[7] * (n.x * n.z) + sfSh[8] * (n.x * n.x - n.y * n.y));
}
vec3 sfReflection(vec3 r, float rough) {
  // what is rough mirrors no picture of the sky, only its light from that side: that is most of the town, and angles are dear
  if (rough > .78) return sfIrradiance(r);
  return textureLod(sfSky, vec2(atan(r.z, r.x) * .15915494 + .5, acos(clamp(r.y, -1., 1.)) * .31830989), sqrt(rough) * sfSkyLod).rgb;
}

/* the soft shade of small clouds high above, some hundred metres wide */
float sfCloudShade(vec3 P) {
  if (sfClouds.x <= 0.) return 1.;
  vec2 p = (P.xz - sfSunDir.xz * (P.y / max(sfSunDir.y, .1)) + sfClouds.yz) * .0021;
  return 1. - .25 * smoothstep(.86 - sfClouds.x * .55, 1.0 - sfClouds.x * .3, sfNoise(p) * .66 + sfNoise(p * 2.3 + 9.) * .36);
}

#ifndef SF_MOVES
/*
 * Whatever one looks at, and however closely: real things have small stains, grains and cracks at the size of a few pixels. One pattern,
 * always about three pixels fine, that slides from one size to the next while the camera zooms.
 */
float sfGrit(vec3 P) {
  float o = -log2(max(sfPixel, 1e-3) * 2.4), k = floor(o), f = o - k; vec3 q = P * exp2(k) + 11.3;
  return .5 + (mix(sfNoise(q), sfNoise(q * 2. + 5.1), f) - .5) / sqrt(f * f + (1. - f) * (1. - f));
}

/*
 * sun, rain and dust: no two spots of a city have quite the same tone, and what stands upright is streaked downwards. And not every spot is equally worn: on real pictures from the air a
 * third of all paving and a fifth of all open earth is as plain as paper, and the next piece is full of stains. The same restlessness everywhere is what gives a computer picture away
 */
vec3 sfWeather(vec3 P, vec3 c) {
  float wide = sfNoise(P.xz * .043 + 3.7), near = sfNoise(P * mix(vec3(.33), vec3(1.15, .07, 1.15), smoothstep(.7, .3, abs(vNormal.y))) + 7.9);
  // grass and earth change their colour from step to step, fresh and dry; grey things and sand much less
  float soil = smoothstep(.25, .42, 1. - min(c.r, min(c.g, c.b)) / max(max(c.r, max(c.g, c.b)), .01)) * smoothstep(.3, .7, abs(vNormal.y));
  float busy = smoothstep(.26, .74, wide); vec3 tone = (1. + (wide - .5) * .26 + (near - .5) * .3) * (1. + (1. - 2. * (wide * .4 + near * .6)) * (.4 + .6 * soil) * vec3(.11, 0., -.16));
#ifndef SF_CROWN
  // tufts, stones and bare spots from half a metre to three: on real pictures from the air open earth is as restless as a roof, a lawn much less; and streets and squares have their stains and repairs
  if (P.y < .6 && vNormal.y > .5) {
    vec3 size = vec3(3.1, 1.3, .55), seen = smoothstep(vec3(.9), vec3(.3), sfPixel / size); vec2 a = mat2(.8, .6, -.6, .8) * P.xz, b = mat2(.35, .94, -.94, .35) * P.xz;
    tone *= 1. + mix(.34, mix(.3, 1.1, smoothstep(.95, 1.3, c.r / max(c.g, .01))), soil) * mix(.2, 1.5, busy) * dot(vec3(sfNoise(a / size.x), sfNoise(b / size.y + 31.), sfNoise(a / size.z + 7.)) - .5, seen * vec3(.75, .7, .6)) * vec3(1.05, .95, 1.);
  }
#endif
  return tone * (1. + (sfGrit(P) - .5) * mix(.15, .6, busy));
}
#endif

/* blue away from the sun, in the colour of the sun towards it */
vec3 sfVeil(vec3 V) { float t = max(dot(-V, sfSunDir), 0.); return sfAirColor * (1. + sfAir.w * t * t * t) * mix(vec3(1.), sfSunColor / luminance(sfSunColor), .35 * t * t); }

float sfPeak(float a2, float nh) { float d = nh * nh * (a2 - 1.) + 1.; return a2 / (d * d); }

/* light that reaches the camera; alpha: the share that is not light from the sky, which contact shade must leave alone */
vec4 sfDayLight(Surface s, vec3 V, float sun) {
  vec3 N = s.normal, L = sfSunDir, H = normalize(V + L);
  float nv = max(dot(N, V), .03), nl = dot(N, L), facing = dot(vNormal, L);
  sun *= sfCloudShade(vWorld);
  vec3 paint = s.albedo * (1. - s.metal), f0 = mix(vec3(.04), s.albedo, s.metal);
#ifdef SF_CROWN
  // a crown is darker than its leaves, they shade each other, and as much brown as green: measured on real pictures from the air
  paint *= vec3(.71, .57, .52);
#endif

  // bumps finer than a pixel make a surface rougher, otherwise they glitter; and an edge that turns further within one pixel than the sun is wide would lose its glint
  vec3 dx = dFdx(N) * sfFine, dy = dFdy(N) * sfFine;
  float bend = min(.3, .5 * (dot(dx, dx) + dot(dy, dy))), a2 = s.roughness * s.roughness; a2 = clamp(a2 * a2 + bend, 2e-5, 1.);

  vec3 direct = paint * max(nl, 0.); float shine = 1.;
#ifdef SF_CROWN
  // thousands of leaves shade each other: a crown mirrors much less of the sky than one leaf does, or trees would look grey from above
  shine = .3;
#endif
#ifdef SF_LEAF
  direct += paint * s.translucency * (max(-nl, 0.) + .25 * pow(max(dot(-V, L), 0.), 3.));
#endif
  if (nl > 0.) {
    float nh = max(dot(N, H), 0.), fresnel = pow(1. - max(dot(V, H), 0.), 5.);
    float vis = .5 / (nl * sqrt(nv * nv * (1. - a2) + a2) + nv * sqrt(nl * nl * (1. - a2) + a2));
    direct += shine * (f0 + (1. - f0) * fresnel) * min(sfPeak(a2, nh) * vis * nl, 60.);
  }
  // between houses the sun is thrown on from the street and from the walls across: what stands upright gets most of that, or its shade would be much too dark
  vec3 sky = paint * (sfIrradiance(N) + sfSunColor * (max(L.y, 0.) * (1. - N.y * N.y)) * vec3(.055, .054, .052)) * s.ao;

  // the sky mirrored in the surface
  vec4 r = s.roughness * vec4(-1., -.0275, -.572, .022) + vec4(1., .0425, 1.04, -.04);
  float k = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
  vec3 mirrored = sfReflection(reflect(-V, N), s.roughness) * (f0 * (-1.04 * k + r.z) + (1.04 * k + r.w)) * s.ao * shine;

#ifdef SF_COAT
  if (s.clearcoat > 0.) {
    float cv = max(dot(vNormal, V), .03), coat = s.clearcoat * (.04 + .96 * pow(1. - cv, 5.));
    direct *= 1. - coat; sky *= 1. - coat; mirrored *= 1. - coat;
    // dust makes the coat dull: what it mirrors is blurred, and the glint of the sun is a broad pale spot
    float dull = 1. - s.clearcoat;
    mirrored += sfReflection(reflect(-V, vNormal), .06 + .5 * dull) * coat * s.ao;
    if (facing > 0.) direct += vec3(coat * min(sfPeak(3e-5 + .02 * dull * dull + bend, max(dot(vNormal, H), 0.)) * .25, 300.));
  }
#endif
#ifdef SF_CROWN
  // Into a crown the light of the sky comes only from leaf to leaf, and each of them keeps the blue. Without this trees are blue green; on real pictures of the same place they are not
  sky *= vec3(1.06, 1., .64); mirrored *= vec3(1.05, 1., .7);
#endif
  vec3 colour = direct * sfSunColor * sun + mirrored + s.emission;
  float clear = exp(-sfAirMass(vWorld));
  colour = mix(sfVeil(V), min(colour + sky, vec3(60.)), clear);
  return vec4(colour, 1. - clear * luminance(sky) / max(luminance(colour), 1e-6));
}
`

const HEAT = /* glsl */ `
uniform sampler2D sfWarm; uniform float sfWarmHalf; uniform vec4 sfHeat;
/* the maps hold the root, so that the dark half has more steps */
float sfRemembered(vec2 p) { float v = textureLod(sfWarm, p / sfWarmHalf * .5 + .5, 0.).r; return v * v; }

/* the temperature the thermal camera reads, in °C against the air; lit: the share of the time just past in which the sun was here */
float sfTemperature(Surface s, vec3 V, float lit) {
  float up = vNormal.y, facing = dot(vNormal, sfSunDir), dark = 1.25 - .7 * clamp(luminance(s.albedo), 0., 1.);
  float sun = sfHeat.x > 0. && facing > 0. ? lit * min(facing * 1.35, 1.) : 0.;
  // after sunset heavy things give back the day; thin ones and roofs under the open sky are cold soon
  float heavy = mix(.05, .4, smoothstep(3., 7., s.sunWarm)) * (1. - .7 * smoothstep(.5, .9, up) * smoothstep(2.6, 4., vWorld.y));
  float t = s.heat + s.sunWarm * dark * (sfHeat.x * sun + sfHeat.y * heavy) - 1.6 * sfNight * max(up, 0.) * s.ao;
  t += sfHeat.w * (sfNoise(vWorld * .23) + .5 * sfNoise(vWorld * 1.1) + .25 * sfNoise(vWorld * 5.3) * smoothstep(.3, .05, sfPixel) - .85);
  float m = s.mirror + (1. - s.mirror) * .5 * pow(1. - max(dot(s.normal, V), 0.), 5.);
  t = mix(t, mix(-1., sfHeat.z, smoothstep(-.1, .7, reflect(-V, s.normal).y)), m);
  return t * exp(-sfAirMass(vWorld) * sfAir.z);
}
`

/** no comments and no empty space: every letter has to be read by the phone, and the same text is kept only once */
const texts = new Map<string, string>()
function same(text: string): string {
  const t = text.replace(/\/\*[^]*?\*\/|\/\/[^\n]*/g, '').replace(/[ \t]*\n\s*/g, '\n').replace(/[ \t]+/g, ' ')
  const known = texts.get(t)
  if (known !== undefined) return known
  texts.set(t, t)
  return t
}

/* the library's own beginning would be longer than many of these shaders */
const START = /* glsl */ `
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D; precision highp sampler2DArray; precision highp usampler2D; precision highp isampler2D; precision highp usampler2DArray;
uniform mat4 viewMatrix; uniform vec3 cameraPosition;`

const vertexShader = (spec: SurfaceSpec) => same(/* glsl */ `
#define attribute in
#define varying out
${START}
uniform mat4 modelMatrix, projectionMatrix;
attribute vec3 position, normal; attribute vec2 uv; attribute vec4 color;
#ifdef SF_INSTANCED
attribute mat4 instanceMatrix;
#endif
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
  #ifdef SF_INSTANCED
  sfM = modelMatrix * instanceMatrix;
  #endif
  P = (sfM * vec4(P, 1.)).xyz;
  N = mat3(sfM) * (N / max(vec3(dot(sfM[0].xyz, sfM[0].xyz), dot(sfM[1].xyz, sfM[1].xyz), dot(sfM[2].xyz, sfM[2].xyz)), 1e-12));
#endif
  vWorld = P; sfNormal = N;
  gl_Position = projectionMatrix * (viewMatrix * vec4(P, 1.));
}`)

const fragmentStart = (spec: SurfaceSpec, light: string) => /* glsl */ `
#define varying in
${START}
layout(location = 0) out highp vec4 sfOut;
varying vec3 vWorld;
varying vec3 sfNormal;
varying vec2 vUv;
varying vec4 vColor;
vec3 vNormal;
${TOOLS}${light}
${spec.fragmentHead ?? ''}
void main() {
  sfPixel = max(length(dFdx(vWorld)), length(dFdy(vWorld))) * sfFine;
  vNormal = normalize(sfNormal);
#ifdef SF_DOUBLE
  if (!gl_FrontFacing) vNormal = -vNormal;
#endif
  Surface s = Surface(vec3(.45), vNormal, .85, 0., 1., 0., 0., vec3(0.), 1., 0., 6., .05, 1.);
  {
${spec.surface}
  }`

const fragmentShader = (spec: SurfaceSpec, heat: boolean) => same(/* glsl */ `${fragmentStart(spec, LIGHT + (heat ? HEAT : DAY))}
  float sfCover = 1.;
#ifdef SF_CUTOUT
  // the edge of a leaf becomes a share of the pixel, not a stair
  sfCover = clamp((s.alpha - float(SF_CUTOUT)) / max(fwidth(s.alpha), .02) + .5, 0., 1.);
  if (sfCover < .06) discard;
#endif
  s.normal = normalize(s.normal);
  vec3 V = normalize(cameraPosition - vWorld);
  bool sfFaces = dot(vNormal, sfSunDir) > 0.;
${heat ? /* glsl */ `
  // the ground remembers the last hour; everything above it, as far as we know, only the sun of now
  bool sfGround = vNormal.y > .7 && vWorld.y < .75 && max(abs(vWorld.x), abs(vWorld.z)) < sfWarmHalf;
  sfOut = vec4(sfTemperature(s, V, sfGround ? sfRemembered(vWorld.xz) : sfFaces ? sfSunlight(vWorld, vNormal) : 0.), 0., 0., sfCover);
#ifdef SF_MOVES
  sfOut.g = s.moves;
#endif` : /* glsl */ `
  // asked for only once here: it is by far the longest piece, and every further call would double what has to be built
#ifdef SF_LEAF
  float sfSun = sfFaces || s.translucency > 0. ? sfSunlight(vWorld, sfFaces ? vNormal : sfSunDir) : 0.;
#else
  float sfSun = sfFaces ? sfSunlight(vWorld, vNormal) : 0.;
#endif
#ifndef SF_MOVES
  s.albedo *= sfWeather(vWorld, s.albedo);
#endif
  sfOut = sfDayLight(s, V, sfSun);
#ifdef SF_CUTOUT
  sfOut.a = sfCover;
#endif
#ifdef SF_MOVES
  // over 2: it moves by itself (calm.ts); the rim of a leaf or a sleeve has to stay a share of the dot
  if (s.moves > .5 && sfCover > .98) sfOut.a += 2.;
#endif
#ifdef SF_SCREEN
  sfOut.rgb = mix(sfOut.rgb * 12.92, 1.055 * pow(sfOut.rgb, vec3(.41666)) - .055, step(.0031308, sfOut.rgb));
#endif`}
}`)

const depthShader = (spec: SurfaceSpec) => same(
  spec.cutout === undefined
    ? 'precision mediump float; layout(location = 0) out vec4 sfOut; void main() { sfOut = vec4(1.); }'
    : `${fragmentStart(spec, '')}
  if (s.alpha < float(SF_CUTOUT)) discard;
  sfOut = vec4(1.);
}`)

// ------------------------------------------------------------------------------------------ what has to be built

export interface Made {
  name: string
  material: THREE.ShaderMaterial
  /** the other camera's shader of the same material, for those that have two */
  text?: { day: string; heat: string }
}
const made: Made[] = []
/** GameView listens here and builds the shaders; without it (on a test page) everything is simply drawn */
let listener: ((m: Made) => void) | null = null
export function listen(to: (m: Made) => void): void { listener = to; for (const m of made) to(m) }

/** tells GameView about a material that is not made here, so that its shader is built in good time too */
export function announce<T extends THREE.ShaderMaterial>(material: T, text?: Made['text']): T {
  const m: Made = text ? { name: material.name, material, text } : { name: material.name, material }
  made.push(m)
  listener?.(m)
  return material
}

/** which camera all materials are drawn for */
export function wear(heat: boolean): void {
  for (const { material, text } of made) {
    if (!text || material.fragmentShader === (heat ? text.heat : text.day)) continue
    material.fragmentShader = heat ? text.heat : text.day
    if (heat) material.defines.SF_HEAT = 1; else delete material.defines.SF_HEAT
    material.needsUpdate = true
  }
}

export function surfaceMaterial(spec: SurfaceSpec): { material: THREE.ShaderMaterial; depth: THREE.ShaderMaterial } {
  const defines: Record<string, string | number> = { ...spec.defines, SF_MAPS: lean.on ? 1 : 2 }
  if (spec.world) defines.SF_WORLD = 1
  if (lean.on) defines.SF_LEAN = 1
  if (lean.screen) defines.SF_SCREEN = 1
  if (MOVES.test(spec.name)) defines.SF_MOVES = 1
  if (spec.doubleSided) defines.SF_DOUBLE = 1
  if (spec.instanced) defines.SF_INSTANCED = 1
  if (spec.cutout !== undefined) defines.SF_CUTOUT = spec.cutout
  // what a surface never speaks of is left out
  const words = spec.surface + (spec.fragmentHead ?? '')
  if (words.includes('clearcoat')) defines.SF_COAT = 1
  if (words.includes('translucency')) defines.SF_LEAF = 1
  // cloth and plants on a balcony let light through too, but a house is no tree
  if (/trees$/.test(spec.name)) defines.SF_CROWN = 1
  const uniforms = { ...shared, ...spec.uniforms }, vertex = vertexShader(spec)
  const make = (name: string, fragment: string) =>
    new THREE.RawShaderMaterial({ name, defines: { ...defines }, uniforms, vertexShader: vertex, fragmentShader: fragment, glslVersion: THREE.GLSL3, side: spec.doubleSided ? THREE.DoubleSide : THREE.FrontSide, toneMapped: false })
  const text = { day: fragmentShader(spec, false), heat: fragmentShader(spec, true) }
  const material = make(spec.name, text.day)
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
  announce(material, text); announce(depth)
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
