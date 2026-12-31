/**
 * What the ground looks like: all layers, kerbs and everything painted on them or let into them. `aMat.x`: layer, `aMat.y`: what lies on it (DECAL).
 * It is drawn from above into pages (pages.ts), never straight into the picture, so it may be as thorough as it likes.
 */
import * as THREE from 'three'
import type { GroundLayer } from '../../contracts.ts'
import { HASH } from './rand.ts'
import { TEXTURES } from './textures.ts'

export const LAYER: Record<Exclude<GroundLayer, 'water'> | 'kerb' | 'under', number> = {
  asphalt: 0, parking: 1, pavement: 2, plaza: 3, path: 4, grass: 5, soil: 6, sand: 7, court: 8, playground: 9, kerb: 10, under: 11,
}
export const DECAL = { none: 0, paint: 1, arrow: 2, triangles: 3, manhole: 4, patch: 5, oil: 6, pit: 7, gully: 8, crack: 9, skid: 10, studs: 11, trail: 12, kerb: 13 } as const

const define = (prefix: string, o: Record<string, number>): string => Object.entries(o).map(([k, v]) => `#define ${prefix}_${k.toUpperCase()} ${v}`).join('\n')

const HEAD = /* glsl */ `
flat varying vec4 vMat;
${define('G', LAYER)}
${define('D', DECAL)}
${HASH}
${TEXTURES}
uniform highp usampler2DArray cNear; uniform highp sampler2D cLine; uniform sampler2D cZone, cBelt;
/* x, z of the map's corner; 1 / its side; pixels along a side */
uniform vec4 cMap;
/* x of the waterline for 65 values of z, 22 m apart, the first at -704 */
uniform float cShore[65];
uint cSeed;

/*
 * The nearest kerb (0), driving lane (1) or house wall (2): the map holds the number of the nearest line for every 70 cm; its exact distance is
 * worked out here, so edges stay sharp at any zoom. d: distance, along: metres along the line, across: to its left or right, more: length of the
 * whole line, a number that belongs to it, its kind.
 */
struct Near { float d, along, across; vec4 more; };
Near cNearest(int set, vec2 p) {
  Near best = Near(99., p.x, p.y, vec4(0.));
  vec2 t = (p - cMap.xy) * cMap.z * cMap.w - .5;
  if (min(t.x, t.y) < 0. || max(t.x, t.y) > cMap.w - 2.) return best;
  ivec2 i = ivec2(t); uint seen = 0u;
  for (int k = 0; k < 4; k++) {
    uint id = texelFetch(cNear, ivec3(i + ivec2(k & 1, k >> 1), set), 0).r;
    if (id == 0u || id == seen) continue;
    seen = id;
    ivec2 at = ivec2(int(id & 1023u) * 2, int(id >> 10u));
    vec4 l = texelFetch(cLine, at, 0);
    vec2 u = l.zw - l.xy, q = p - l.xy; float len = length(u); u /= len;
    float x = dot(q, u); vec2 r = q - u * clamp(x, 0., len); float d = length(r);
    if (d < best.d) { vec4 m = texelFetch(cLine, at + ivec2(1, 0), 0); best = Near(d, m.x + x, u.x * q.y - u.y * q.x, m); }
  }
  return best;
}
/* soft ground near by, grass near by, crown of a tree above, house near by (each 0..1) */
vec4 cAround(vec2 p) {
  vec2 t = (p - cMap.xy) * cMap.z; if (min(t.x, t.y) > 0. && max(t.x, t.y) < 1.) return texture(cZone, t);
  t = p / 3520. + .5; return min(t.x, t.y) < 0. || max(t.x, t.y) > 1. ? vec4(0.) : texture(cBelt, t);
}

/* small things that lie about, at most one in a cell and only in this share of the cells (0..1); r: numbers of the one that was hit */
float cSpeck(vec2 p, float cell, float many, float size, out vec4 r) {
  vec2 k = floor(p / cell); r = cParts(cHash(uint(int(k.x) + 70000), uint(int(k.y) + 70000)));
  if (r.x > many) return 0.;
  vec2 f = p - (k + .25 + .5 * r.yz) * cell; float t = r.w * 6.2832, s = size * (.55 + .9 * fract(r.y * 7.3)); f = mat2(cos(t), -sin(t), sin(t), cos(t)) * f; f.y *= 1. + 1.2 * r.z;
  return 1. - smoothstep(s - sfPixel * .6, s + sfPixel * .6, length(f));
}
/* leaves under trees and along kerbs, blown together in drifts; a scrap of paper now and then */
void cLitter(inout vec3 col, vec2 p, float tree, float kerb) {
  float near = 1. - smoothstep(.02, .06, sfPixel); if (near <= 0.) return;
  vec4 n = cN(p, 7.), r; float drift = smoothstep(.45, .8, n.g * .6 + n.r * .4 + .30 * tree + .28 * kerb);
  float a = cSpeck(p, .13, drift * (.10 + .55 * tree + .35 * kerb), .034, r); vec3 leaf = r.y < .4 ? vec3(.165, .105, .045) : r.y < .75 ? vec3(.24, .18, .08) : vec3(.10, .10, .045);
  col = mix(col, leaf * (.8 + .4 * r.z), a * .9 * near);
  float b = cSpeck(p + 3.7, 1.9, .10 + .12 * kerb, .05, r); col = mix(col, r.y < .5 ? vec3(.62, .61, .57) : r.y < .8 ? vec3(.33, .27, .19) : r.z < .5 ? vec3(.35, .06, .05) : vec3(.08, .17, .36), b * near);
}
float cBump1(float x, float w) { x /= w; return exp(-x * x); }
void cGrain(inout Surface s, Tex x, float k) { s.normal += vec3(x.n.x, 0., -x.n.y) * k; }

/* stones of a pavement: number of the stone (xy), distance to the nearest joint (z). bond 0 rows with half a stone offset, 1 herringbone, 2 grid */
vec3 cStone(vec2 q, int bond, vec2 size) {
  if (bond == 1) {
    vec2 g = q / size.y; ivec2 c = ivec2(floor(g)); int k = (((c.x - c.y) % 4) + 4) % 4; bool lying = k < 2;
    if (k == 1) c.x -= 1; else if (k == 2) c.y -= 1;
    vec2 l = g - vec2(c), z = lying ? vec2(2., 1.) : vec2(1., 2.), e = min(l, z - l) * size.y;
    return vec3(vec2(c) + (lying ? 0. : .37), min(e.x, e.y));
  }
  float row = floor(q.y / size.y); vec2 g = vec2(q.x / size.x + (bond == 0 ? .5 * mod(row, 2.) : 0.), q.y / size.y), f = fract(g), e = min(f, 1. - f) * size;
  return vec3(floor(g), min(e.x, e.y));
}

void cAsphalt(inout Surface s, vec2 p, bool lot) {
  vec4 a = cN(p, 91.), b = cN(p, 23.), c = cN(p, 6.1), e = cN(p, 1.7);
  float fine = 1. - smoothstep(.05, .2, sfPixel);
  Near l = cNearest(1, p);
  bool drive = l.d < 2.7 && !lot;
  // roads are laid in sections of different age: greyer and coarser, or younger and darker
  vec4 age = cParts(cHash(uint(l.more.z) + 7u, uint(max(l.along, 0.) / 57.)));
  float old = drive ? age.x : a.r, worn = smoothstep(.40, .60, a.g * .4 + b.r * .35 + old * .25);
  vec3 col = (lot ? vec3(1.12, 1.13, 1.08) : vec3(1.)) * mix(vec3(.088, .080, .066), vec3(.172, .155, .124), old * .7 + a.r * .3) * (.68 + .60 * b.g) * (.76 + .46 * c.r) * (.86 + .28 * e.r);
  float rough = .93;
  if (fine > 0.) { Tex x = cTex(worn < .5 ? L_ASPHALT : L_ASPHALT_WORN, p); col *= mix(vec3(1.), x.c * x.c * .6 + x.c * .4, fine); cGrain(s, x, .9 * fine); rough = mix(rough, x.r, fine); }
  if (drive) {
    // tyres polish two tracks and leave rubber; between them oil drips, most where cars wait
    float side = l.across + .16 * (c.g - .5), wait = 1. - smoothstep(1., 24., l.more.y - l.along);
    float tracks = cBump1(abs(side) - .80, .27), oil = cBump1(side, .32) * (.4 + .9 * wait) * smoothstep(.2, .65, c.r + .25 * wait);
    col *= 1. - .34 * tracks * (.5 + .8 * b.r) - .48 * oil; rough -= .10 * tracks + .14 * oil;
    col *= 1. - .10 * smoothstep(2.5, 1.5, l.d);
    // the joint between two strips of asphalt opens after some years and is poured with tar
    float seam = 1. - smoothstep(.012, .03 + sfPixel, abs(l.d - 1.74 - .05 * (e.g - .5))); col *= 1. - .5 * seam * smoothstep(.35, .55, b.a * .5 + old * .5) * (1. - smoothstep(.06, .2, sfPixel));
    // drops of oil and spilt water, drawn out in the direction of travel
    float drops = smoothstep(.70, .80, cNoise(vec2(l.along / 4.7, l.across / 2.1) + age.y).a); col *= 1. - .22 * drops * (1. - smoothstep(.05, .3, sfPixel));
  } else if (!lot) col *= mix(1.06, .88, smoothstep(.35, .7, b.r));
  else col *= mix(1.08, .84, smoothstep(.38, .62, c.g * .5 + b.r * .5));
  // pale rings where puddles have dried
  float pool = b.b * .6 + c.g * .4, ring = smoothstep(.045, .0, abs(pool - .60)); col *= 1. + .10 * smoothstep(.60, .66, pool) - .10 * ring;
  // dust from the sea side and from gardens lies where no wheel goes, thickest along the kerb
  Near k = cNearest(0, p); vec4 z = cAround(p);
  float dust = (1. - smoothstep(.0, .55 + .7 * c.g, k.d)) * .6 + .5 * z.r * smoothstep(.35, .8, c.g + z.r * .4) + .12 * a.g + (drive ? 0. : .10 * smoothstep(.4, .8, b.g));
  col = mix(col, vec3(.31, .265, .195) * (.85 + .3 * c.r), clamp(dust, 0., .8) * .62);
  float gutter = 1. - smoothstep(.12, .6, k.d);
  // silt that the rain has left in the gutter
  col = mix(col, vec3(.235, .195, .135) * (.8 + .4 * e.r), gutter * smoothstep(.3, .7, c.r * .6 + e.g * .4) * .75);
  { vec4 r; float spot = max(cSpeck(p, .62, .16 + .2 * b.r, .055, r), cSpeck(p + 1.3, 2.3, .20, .17, r)); col *= 1. - .42 * spot * (1. - smoothstep(.04, .12, sfPixel)); }
  cLitter(col, p, z.b, gutter);
  // fine cracks, a net of them where the road is old
  if (sfPixel < .06) {
    float net = smoothstep(.54, .70, b.b * .6 + old * .4), n = min(abs(cN(p + 3., 31.).g - .5) * .33, abs(cN(p + 5.6, 23.).r - .5) * .4), crack = 1. - smoothstep(.0, .0035 + sfPixel * .05, n);
    col *= 1. - .42 * crack * net * smoothstep(.45, .7, e.g) * (1. - smoothstep(.02, .05, sfPixel));
  }
  s.albedo = col; s.roughness = rough; s.sunWarm = 14.;
}

void cPavers(inout Surface s, vec2 p, int layer) {
  vec4 rnd = cParts(cHash(cSeed, 3u)), a = cN(p, 67.), b = cN(p, 13.), c = cN(p, 3.1);
  Near k = cNearest(0, p);
  vec2 q; float border = 9.;
  if (k.d < 7.5) { q = vec2(k.along, k.across); border = k.d; }
  else { Near w = cNearest(2, p); if (w.d < 4.8) q = vec2(w.along, w.across); else { float t = rnd.w * 3.1416; q = mat2(cos(t), -sin(t), sin(t), cos(t)) * p; } }
  int style = layer == G_PLAZA ? 5 + int(rnd.x * 1.99) : layer == G_PATH ? (rnd.x < .6 ? 7 : 1) : rnd.x < .38 ? 0 : rnd.x < .58 ? 1 : rnd.x < .72 ? 2 : rnd.x < .88 ? 3 : 4;
  vec2 size = vec2(.2, .1); int bond = 0; vec3 col = vec3(.27, .25, .21); float mixed = .16;
  if (style == 0) { bond = rnd.y < .4 ? 1 : 0; if (border < .52) { col = vec3(.28, .13, .09); bond = 0; } }
  else if (style == 1) { col = vec3(.42, .35, .25); mixed = .2; bond = rnd.y < .5 ? 1 : 0; if (border < .52) col = vec3(.22, .205, .175); }
  else if (style == 2) { col = vec3(.28, .135, .092); bond = rnd.y < .6 ? 1 : 0; if (border < .52) { col = vec3(.29, .27, .23); bond = 0; } }
  else if (style == 3) { size = vec2(.4); bond = 2; col = vec3(.32, .295, .245); mixed = .11; }
  else if (style == 4) { size = vec2(.2); bond = 2; col = vec3(.29, .27, .23); }
  else if (style == 5) { size = vec2(.6, .3); bond = 0; col = vec3(.41, .355, .265); mixed = .1; }
  else { size = vec2(.4); bond = 2; col = vec3(.375, .33, .25); mixed = .1; }
  if (style == 7) { size = vec2(.2, .1); col = vec3(.33, .26, .17); mixed = .08; }
  mixed *= 1.35; float px = sfPixel, whole = 1. - smoothstep(size.y * .35, size.y * 1.1, px), fine = 1. - smoothstep(.012, .045, px);
  if (whole > 0.) {
    vec3 st = cStone(q, bond, size); float r = sfHash(st.xy + rnd.x * 50.), r2 = sfHash(st.yx + 19.7);
    col *= 1. + (r - .5) * 2. * mixed * whole;
    if (style == 1) col = mix(col, vec3(.33, .3, .26), step(.72, r2) * .8 * whole);
    if (style == 4) col = mix(col, vec3(.2, .195, .19), step(.5, fract((floor(st.x) + floor(st.y / 3.)) * .5)) * .75 * whole);
    // here and there one stone has been replaced
    col *= 1. + (.34 * step(.985, r2) - .30 * step(r2, .012)) * whole;
    // some have sunk or tipped a little and catch the light in another way
    s.normal += vec3(r - .5, 0., r2 - .5) * .09 * fine;
    float open = 1. - smoothstep(-px * .5, .004 + px * .6, st.z - .0015); col *= 1. - .5 * open * fine - .1 * (1. - fine) * whole;
    if (fine > 0.) { Tex x = cTex(L_CONCRETE_ROUGH, q + st.xy * 1.7); col *= mix(vec3(1.), x.c, .6 * fine); cGrain(s, x, .5 * fine); }
  } else if (style == 1) col = mix(col, vec3(.33, .3, .26), .22);
  if (style == 5 || style == 6) { float band = cBump1(abs(fract(q.x / 5.4) - .5) * 5.4, .22); col = mix(col, vec3(.26, .235, .2), smoothstep(.3, .6, band) * .7); }
  // feet, rain and time
  col *= (.80 + .26 * a.r + .20 * b.g) * (.88 + .24 * c.r);
  vec4 z = cAround(p);
  float soil = z.r * smoothstep(.25, .8, c.g * .7 + b.r * .5 + z.r * .35 - .2) + z.g * .35 * smoothstep(.45, .8, c.r);
  col = mix(col, vec3(.33, .265, .18) * (.85 + .3 * c.r), clamp(soil, 0., .75));
  float stain = smoothstep(.56, .78, b.g * .5 + c.g * .5); col *= 1. - .30 * stain; float bleached = smoothstep(.60, .80, cN(p + 31., 19.).r); col = mix(col, vec3(.40, .37, .31), bleached * .28);
  { vec4 r; float gum = max(cSpeck(p, .30, .22, .020, r), cSpeck(p + 2.1, 1.1, .16, .075, r)); col *= 1. - .40 * gum * (1. - smoothstep(.02, .06, px)); }
  cLitter(col, p, z.b, 1. - smoothstep(.1, .7, border));
  col *= 1. - .22 * (1. - smoothstep(.0, .35, border));
  s.albedo = col; s.roughness = .86; s.sunWarm = 11.5;
}

/*
 * Open land is never just brown: people cross it, cars park on it, some of it is ploughed against fire, some overgrown. Plots of 30 to 70 m with a
 * path between many of them, double tracks of tyres that wind over everything, bushes with their shade. open: 0 in a yard .. 1 far from houses.
 * bush: how much of the pixel is a bush, for temperature.
 */
void cLand(inout vec3 col, inout float weed, vec2 p, float open, out float bush) {
  bush = 0.; if (open <= 0.) return;
  vec4 b = cN(p, 37.), c = cN(p, 13.); vec2 g = p / 52. + .16 * (b.rg - .5), k = floor(g); float near = 9., next = 9.; vec2 id = k;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
    vec2 q = k + vec2(i, j); vec4 h = cParts(cHash(uint(int(q.x) + 5000), uint(int(q.y) + 5000))); float d = distance(g, q + .15 + .7 * h.xy);
    if (d < near) { next = near; near = d; id = q; } else if (d < next) next = d;
  }
  vec4 r = cParts(cHash(uint(int(id.x) + 5000), uint(int(id.y) + 9000))); float edge = (next - near) * 26.;
  // each plot has its own tone and its own use
  // it fades out towards its borders: a field has no edge as sharp as a line on the map
  float inner = open * smoothstep(0., 9., edge + 3. * (c.r - .5));
  col *= mix(1., .86 + .28 * r.x, inner); weed = mix(weed, clamp(weed * (.55 + .8 * r.y), 0., .7), inner);
  if (r.z < .13) { float t = r.w * 3.1416, x = dot(p, vec2(cos(t), sin(t))) + .5 * (c.r - .5); col *= 1. + open * smoothstep(1., 3., edge) * (.16 * sin(x * 9.) * (1. - smoothstep(.15, .35, sfPixel)) - .10); weed *= .4; }
  // the path along its border, where there is one
  float path = (1. - smoothstep(.45, 1.15, edge + .8 * (c.g - .5))) * step(.35, fract(r.x * 7. + r.y * 5.)) * open;
  // tyres: two lines at a constant distance from a level line of slow noise
  for (int i = 0; i < 2; i++) {
    float n = i == 0 ? cNoise(p / 610. + .13).r : cNoise(vec2(p.y, -p.x) / 470. + .57).g, slope = max(length(vec2(dFdx(n), dFdy(n))) / sfPixel, 2e-4), d = abs(n - (i == 0 ? .5 : .46)) / slope;
    float ruts = max(1. - smoothstep(.16, .34 + sfPixel, abs(d - .78)), .35 * (1. - smoothstep(.6, 1.6, d))) * smoothstep(.30, .5, b.b); path = max(path, ruts * open * .8);
  }
  col = mix(col, vec3(.385, .315, .215) * (.86 + .28 * c.r), path * .75); weed *= 1. - path;
  // bushes and their shade, thick where nobody goes
  float many = inner * smoothstep(.40, .80, b.r * .5 + c.g * .3 + r.y * .2) * .26 * (1. - path); vec4 q;
  float shade = cSpeck(p + vec2(-.35, .45), 3.1, many, .62, q); bush = cSpeck(p, 3.1, many, .60, q);
  col = mix(col, col * .55, shade * (1. - bush)); col = mix(col, mix(vec3(.066, .078, .034), vec3(.140, .130, .068), q.y) * (.7 + .6 * cN(p, 3.).r), bush);
}

void cGrass(inout Surface s, vec2 p) {
  vec4 rnd = cParts(cHash(cSeed, 5u)), wide = cN(p, 171.), a = cN(p, 83.), b = cN(p, 37.), c = cN(p, 13.), e = cN(p, 5.), z = cAround(p);
  float fine = 1. - smoothstep(.06, .25, sfPixel);
  bool lawn = rnd.x < .3;
  // each piece is watered in its own way; inside it dry patches fade in and out over many metres
  float dry = smoothstep(.12, .92, wide.g * .30 + a.g * .30 + b.r * .24 + c.g * .16 + (lawn ? -.34 : .10 + .28 * rnd.x)), t = rnd.y * 3.1416;
  vec3 green = mix(vec3(.052, .086, .026), vec3(.098, .124, .044), b.g * .6 + c.r * .4), straw = mix(vec3(.170, .144, .076), vec3(.225, .190, .108), a.g * .5 + c.g * .5), col = mix(green, straw, dry * .85);
  // the sprinklers leave dark rich spots, weeds stand in clumps
  col *= mix(vec3(1.), vec3(.66, .80, .64), smoothstep(.56, .74, cN(p + 40., 47.).r) * (lawn ? .9 : .35));
  col *= .74 + .24 * c.a + .28 * e.r; col = mix(col, vec3(.050, .075, .024), smoothstep(.66, .82, e.g * .6 + c.r * .4) * .55 * (1. - dry * .5));
  // the mower goes up and down
  float lane = sin(dot(p, vec2(cos(t), sin(t))) * 5.2 + .6 * (c.r - .5)); if (lawn) col *= 1. + .11 * smoothstep(-.4, .4, lane) * (1. - smoothstep(.3, .9, sfPixel)) - .055;
  // where people play and sit the ground shows through, and always under the trees
  float bare = smoothstep(.45, 1., z.b * .72 + c.r * .26 + .22 * b.r + .26 * dry - .1) * .9;
  bare = max(bare, smoothstep(.60, .80, cN(p - 70., 61.).g * .62 + c.g * .38) * (lawn ? .45 : .75));
  bare = max(bare, smoothstep(.30, .78, z.r + .55 * (c.r - .5) + .3 * (b.g - .5)));
  vec3 earth = mix(vec3(.245, .190, .118), vec3(.325, .255, .160), a.r * .5 + c.g * .5) * (.88 + .24 * e.r);
  if (fine > 0.) {
    Tex x = cTex(L_GRASS, p), y = cTex(L_GRASS_DRY, p * .93), g = cTex(L_SOIL, p);
    col *= mix(vec3(1.), mix(x.c, y.c, smoothstep(.35, .8, dry)), fine); earth *= mix(vec3(1.), g.c, fine);
    // single tufts at the border, not blots
    bare = mix(bare, smoothstep(.08, .92, bare * 1.05 + .55 * (g.h - x.h) + .25 * (e.g - .5)), fine);
    cGrain(s, x, .9 * fine * (1. - bare)); cGrain(s, g, .8 * fine * bare); s.ao = mix(1., x.ao, .6 * fine);
  }
  float bush = 0.;
  if (!lawn) { float none = 0.; cLand(col, none, p, 1. - smoothstep(.02, .25, z.a), bush); bare *= 1. - bush; }
  col = mix(col, earth, bare);
  // fallen leaves
  col = mix(col, vec3(.15, .11, .06), smoothstep(.72, .80, e.a * .6 + z.b * .35) * .5 * fine);
  Near w = cNearest(2, p); col *= 1. - .3 * exp(-w.d * 1.6);
  s.albedo = col; s.roughness = 1.; s.sunWarm = mix(3.4, 9., max(bare, dry * .45)); s.heat = mix(-1.2, 0., bare);
}

void cSoil(inout Surface s, vec2 p) {
  vec4 rnd = cParts(cHash(cSeed, 6u)), wide = cN(p, 193.), a = cN(p, 71.), b = cN(p, 14.), c = cN(p, 3.7), z = cAround(p);
  float fine = 1. - smoothstep(.06, .25, sfPixel);
  // sand of the dunes under a thin crust; where feet and wheels go it is lighter, where water stood it is darker
  vec3 col = mix(vec3(.275, .212, .130), vec3(.350, .280, .180), smoothstep(.2, .8, wide.r * .5 + a.r * .5)) * (.80 + .20 * b.r + .20 * c.g) * (.90 + .20 * cN(p, 5.3).r);
  float trodden = smoothstep(.55, .75, cNoise(vec2(p.x * .6 + p.y * .8, p.y * .6 - p.x * .8) / vec2(9., 60.)).r) * smoothstep(.4, .7, a.g); col = mix(col, vec3(.39, .32, .215), trodden * .4);
  // thin dry weeds: never a clear border, only more or fewer tufts
  float weed = smoothstep(.2, .95, wide.g * .35 + a.g * .3 + b.g * .27 + c.r * .08 + (rnd.x - .5) * .35) * .62;
  weed = max(weed, .8 * smoothstep(.35, .85, z.g + .6 * (c.g - .5) + .3 * (b.r - .5)));
  vec3 herb = mix(vec3(.165, .150, .085), vec3(.115, .118, .055), smoothstep(.3, .8, b.b));
  if (fine > 0.) {
    Tex x = cTex(L_SOIL, p), g = cTex(L_GRASS_DRY, p); col *= mix(vec3(1.), x.c, fine); herb *= mix(vec3(1.), g.c, fine);
    weed = mix(weed, smoothstep(.12, .92, weed * 1.05 + .55 * (g.h - x.h)) * .85, fine);
    cGrain(s, x, fine * (1. - weed)); cGrain(s, g, fine * weed);
  }
  float bush; cLand(col, weed, p, 1. - smoothstep(.02, .25, z.a), bush);
  col = mix(col, herb, weed * (1. - bush));
  // dead leaves under trees
  col = mix(col, vec3(.13, .098, .06) * (.7 + .6 * c.a), smoothstep(.3, .9, z.b + .5 * (c.g - .5)) * .7);
  Near w = cNearest(2, p); col *= 1. - .3 * exp(-w.d * 1.4);
  s.albedo = col; s.roughness = .97; s.sunWarm = mix(mix(10., 5., weed), 2.6, bush); s.heat = -1. * bush;
}

/* prints of feet: small dents that come in crowds */
float cPrints(vec2 p, float many, out vec2 tilt) {
  float hole = 0.; tilt = vec2(0.);
  for (int o = 0; o < 2; o++) {
    vec2 g = p / .42 + float(o) * vec2(.37, .71), k = floor(g); vec4 r = vec4(sfHash(k), sfHash(k + 31.7), sfHash(k + 7.3), sfHash(k + 99.1));
    if (r.x > many) continue;
    float t = r.y * 6.2832; vec2 f = (g - k - .5 - (r.zw - .5) * .35) * .42; f = mat2(cos(t), -sin(t), sin(t), cos(t)) * f;
    float d = length(f / vec2(.055, .13)), h = 1. - smoothstep(.55, 1.05, d); hole = max(hole, h);
    tilt += normalize(f + 1e-4) * smoothstep(.5, .85, d) * (1. - smoothstep(.95, 1.25, d));
  }
  return hole;
}

void cSand(inout Surface s, vec2 p) {
  vec4 a = cN(p, 77.), b = cN(p, 19.), c = cN(p, 4.9);
  float fine = 1. - smoothstep(.05, .2, sfPixel), high = vWorld.y + (b.r - .5) * .10 + (c.g - .5) * .03, wet = 1. - smoothstep(-.13, .02, high), damp = 1. - smoothstep(-.02, .11, high);
  vec3 col = vec3(.515, .432, .298) * (.87 + .16 * a.r + .1 * b.g);
  float busy = smoothstep(.25, .7, a.g * .5 + b.r * .5) * (1. - damp);
  if (fine > 0.) {
    Tex x = cTex(L_SAND, p); col *= mix(vec3(1.), x.c, fine); cGrain(s, x, .8 * fine);
    float ripple = smoothstep(.55, .75, b.g) * (1. - busy) * (1. - damp);
    if (ripple > .01) { Tex y = cTex(L_SAND_RIPPLES, p); cGrain(s, y, ripple * fine); col *= mix(vec3(1.), y.c, ripple * .5 * fine); }
  }
  if (sfPixel < .12) {
    float near = 1. - smoothstep(.05, .12, sfPixel); vec2 tilt; float hole = cPrints(p, .25 + .75 * busy, tilt);
    s.normal += vec3(tilt.x, 0., tilt.y) * .55 * near * (1. - wet); col *= 1. - .16 * hole * near;
  } else col *= 1. - .05 * busy;
  // the tractor that cleans the beach drives along the water
  float zs = clamp((p.y + 704.) / 22., 0., 63.99), inland = p.x - mix(cShore[int(zs)], cShore[int(zs) + 1], fract(zs)) + 3. * (cNoise(vec2(p.y / 310., .37)).r - .5);
  float lane = abs(fract(inland / 17.3) - .5) * 17.3, wheels = cBump1(abs(lane) - .85, .19) * (1. - damp) * step(.38, a.b);
  float lugs = .5 + .5 * sin(p.y * 28.); col *= 1. - .13 * wheels * mix(.8, lugs * 1.4, fine); 
  float tide = smoothstep(.02, .0, abs(high - .035)) * smoothstep(.3, .6, c.r); col = mix(col, vec3(.16, .125, .08), tide * .5);
  col = mix(col, col * vec3(.66, .63, .60), damp * .7); col = mix(col, vec3(.225, .18, .115) * (.9 + .2 * c.r), wet);
  s.albedo = col; s.roughness = mix(.97, .28, wet); s.sunWarm = mix(12., 2., max(wet, damp * .6)); s.heat = -1.5 * wet; s.mirror = .05 + .2 * wet;
}

void cPlay(inout Surface s, vec2 p, bool court) {
  vec4 rnd = cParts(cHash(cSeed, 7u)), a = cN(p, 31.), c = cN(p, 5.3);
  vec3 col;
  // the running track beside the boulevard: brick red, its lanes are drawn as marks
  bool track = court && p.x > -95. && p.x < 75. && p.y > -670. && p.y < -140.;
  if (track) col = vec3(.30, .088, .055);
  else if (court) col = rnd.x < .4 ? vec3(.085, .165, .105) : rnd.x < .7 ? vec3(.075, .135, .235) : rnd.x < .85 ? vec3(.25, .105, .07) : vec3(.17, .165, .155);
  else {
    // rubber in the colours of toys, poured in big round shapes
    vec3 one = vec3(.32, .12, .075), two = vec3(.09, .2, .36), three = vec3(.48, .33, .08), four = vec3(.14, .27, .11);
    float w = cN(p + (rnd.xy) * 53.0, 53.).b; col = w < .36 ? two : w < .5 ? one : w < .64 ? three : four;
    float e = fwidth(w) + .004; col = mix(col, vec3(.4, .38, .33), 1. - smoothstep(.0, e, min(min(abs(w - .36), abs(w - .5)), abs(w - .64))));
  }
  col *= (.84 + .2 * a.r + .12 * c.g);
  if (sfPixel < .15) { Tex x = cTex(L_COURT, p); float f = 1. - smoothstep(.04, .15, sfPixel); col *= mix(vec3(1.), x.c, .8 * f); cGrain(s, x, .5 * f); }
  vec4 z = cAround(p); col = mix(col, vec3(.34, .28, .19), clamp(z.r * .6 + z.g * .3, 0., 1.) * smoothstep(.4, .8, c.r));
  s.albedo = col; s.roughness = .85; s.sunWarm = court ? 13. : 12.;
}

/* kerb stones, a metre long; uv: along, across (0 is the middle of the top) */
void cKerb(inout Surface s, vec2 uv, int kind) {
  float stone = floor(uv.x), r = sfHash(vec2(stone, float(cSeed & 255u))), px = sfPixel; vec4 n = cN(vWorld.xz, 3.3), m = cN(vWorld.xz, .9);
  vec3 grey = vec3(.36, .35, .325) * (.88 + .24 * r) * (.86 + .28 * n.r), col = grey;
  if (kind > 0) {
    float odd = mod(stone, 2.), f = fract(uv.x), e = px * .7 + .004, side = odd > .5 ? smoothstep(0., e, min(f, 1. - f)) : 1. - smoothstep(0., e, min(f, 1. - f));
    // painted by hand, over and over; it wears off on the edge first
    vec3 first = kind == 1 ? vec3(.46, .045, .030) : vec3(.030, .115, .40), paint = mix(vec3(.66, .65, .60), first, clamp(odd > .5 ? .5 + .5 * side : .5 * (1. - side), 0., 1.));
    float edge = 1. - smoothstep(.0, .03, abs(abs(uv.y) - .07)), worn = smoothstep(.62, .92, n.g * .5 + m.a * .35 + edge * .26 + .2 * (r - .5));
    col = mix(paint * (.88 + .2 * n.r), grey, worn * .75);
  }
  float joint = 1. - smoothstep(.004, .008 + px, min(fract(uv.x), 1. - fract(uv.x))); col *= 1. - .45 * joint * (1. - smoothstep(.02, .06, px));
  if (abs(uv.y) > .08) col *= mix(1., .62, smoothstep(.3, .75, n.g) * .8) * mix(.72, 1., smoothstep(.23, .12, abs(uv.y)));
  if (px < .05) { Tex x = cTex(L_CONCRETE, vWorld.xz + vWorld.y); col *= mix(vec3(1.), x.c, .5); }
  s.albedo = col; s.roughness = .82; s.sunWarm = 10.;
}

float cLinesG(float x, float step, float px) { float f = abs(fract(x / step - .5) - .5) * step; return (1. - smoothstep(.004, .006 + px, f)) * (1. - smoothstep(.03, .1, px)); }
float cInside(vec2 q, vec2 half_, float px) { vec2 e = half_ - abs(q); return clamp(e.x / px + .5, 0., 1.) * clamp(e.y / px + .5, 0., 1.); }

/* what lies on the ground: q metres from its middle, along and across; size: half its length and width */
void cDecal(inout Surface s, int kind, vec2 q, vec2 size, vec2 p) {
  float px = max(sfPixel, .002); vec4 r = cParts(cHash(cSeed, 11u)), n = cN(p + (r.xy) * 3.7, 3.7), m = cN(p, .83);
  if (kind == D_PAINT || kind == D_ARROW || kind == D_TRIANGLES) {
    float in_ = cInside(q, size - .03, px);
    if (kind == D_ARROW) {
      float l = size.x, x = q.x + l, w = abs(q.y); in_ = x < l * 1.25 ? 1. - smoothstep(.07, .07 + px, w) : 1. - smoothstep(0., px, w - (2. * l - x) / (.75 * l) * .3); in_ *= step(x, 2. * l) * step(.02, x);
    } else if (kind == D_TRIANGLES) { float f = fract(q.y / .75 + .5) - .5, tall = (q.x + size.x) / (2. * size.x); in_ = 1. - smoothstep(0., px, abs(f) * .75 - .26 * (1. - tall)); in_ *= step(0., tall) * step(tall, 1.); }
    Near l = cNearest(1, p); float wheel = l.d < 2.5 ? cBump1(abs(l.across) - .8, .3) : 0.;
    float worn = smoothstep(.38, .74, n.g * .45 + m.a * .32 + n.r * .2 + .24 * wheel + .34 * (r.x - .5) + (kind == D_PAINT && size.y < .07 ? .06 : 0.));
    float ragged = 1. - smoothstep(-.01, .03, m.r * .05 - min(size.x - abs(q.x), size.y - abs(q.y)) + .012);
    in_ *= mix(1., ragged, 1. - smoothstep(.01, .03, px));
    vec3 white = mix(vec3(.62, .61, .58), vec3(.47, .45, .40), r.y * .7) * (.84 + .24 * n.r) * (1. - .30 * wheel);
    s.albedo = mix(s.albedo, white, in_ * (1. - .82 * worn)); s.roughness = mix(s.roughness, .68, in_ * (1. - worn)); s.sunWarm -= 4. * in_ * (1. - worn);
  } else if (kind == D_MANHOLE) {
    float d = length(q), lid = 1. - smoothstep(.31 - px * .5, .31 + px * .5, d), ring = (1. - smoothstep(.355 - px * .5, .355 + px * .5, d)) - lid;
    float square = cInside(q, vec2(.52, .5), px + .02);
    s.albedo = mix(s.albedo, vec3(.085, .083, .078) * (.9 + .2 * n.r), square * .75);
    float knobs = step(.5, fract((q.x + q.y) / .056)) * step(.5, fract((q.x - q.y) / .056));
    vec3 iron = vec3(.105, .088, .07) * (.8 + .5 * mix(knobs, .25, smoothstep(.01, .03, px))) * (.8 + .4 * n.g);
    s.albedo = mix(s.albedo, iron, lid); s.albedo = mix(s.albedo, vec3(.05), ring); s.roughness = mix(s.roughness, .5, lid); s.metal = .3 * lid; s.heat += 2.6 * lid; s.sunWarm = mix(s.sunWarm, 17., lid);
  } else if (kind == D_PATCH) {
    // dug up and closed again: new asphalt, sealed with tar round the edge
    float in_ = cInside(q, size, px + .01), rim = in_ - cInside(q, size - .05, px + .01), tone = r.z < .62 ? mix(.50, .82, r.z / .62) : mix(1.08, 1.34, (r.z - .62) / .38);
    s.albedo = mix(s.albedo, s.albedo * tone * (.93 + .14 * n.r), in_); s.albedo = mix(s.albedo, vec3(.035), rim * .8 * smoothstep(.2, .5, n.g + .2)); s.roughness = mix(s.roughness, .5, rim * .6);
  } else if (kind == D_OIL) {
    float d = length(q / size) + .55 * (n.g - .5) + .25 * (m.r - .5), in_ = 1. - smoothstep(.35, .95, d); s.albedo *= 1. - (.28 + .45 * r.z) * in_; s.roughness -= .25 * in_;
  } else if (kind == D_PIT) {
    vec2 a = abs(q); float in_ = max(a.x, a.y), frame = step(size.x - .11, in_);
    vec3 earth = vec3(.17, .128, .083) * (.6 + .7 * n.r + .3 * m.a); if (px < .06) { Tex x = cTex(L_SOIL, p); earth *= x.c; cGrain(s, x, 1.); }
    vec3 stone = vec3(.37, .36, .335) * (.86 + .28 * n.g); float gap = 1. - smoothstep(.0, .012 + px, abs(size.x - .11 - in_));
    s.albedo = mix(earth, stone, frame) * (1. - .6 * gap); s.sunWarm = mix(6., 10., frame); s.roughness = .95; s.ao = mix(.75, 1., frame);
  } else if (kind == D_GULLY) {
    float in_ = cInside(q, size, px), bars = step(.42, fract(q.x / .055)), k = 1. - smoothstep(.015, .035, px);
    s.albedo = mix(s.albedo, mix(vec3(.07), mix(vec3(.012), vec3(.12, .11, .1), bars), k), in_ * .9); s.roughness = mix(s.roughness, .5, in_); s.heat += 1.5 * in_;
  } else if (kind == D_CRACK) {
    // a crack poured full of tar
    float mid = (cNoise(vec2(p.x + p.y, p.x - p.y) / 7. + r.zw).r - .5) * .42 * (1. - pow(abs(q.x) / size.x, 6.)), w = .022 + .02 * n.g;
    float in_ = (1. - smoothstep(w - px * .5, w + px * .5 + .004, abs(q.y - mid))) * smoothstep(size.x, size.x - .3, abs(q.x));
    s.albedo = mix(s.albedo, vec3(.032, .031, .03), in_ * .9); s.roughness = mix(s.roughness, .42, in_); s.sunWarm += 2. * in_;
  } else if (kind == D_KERB) {
    // as in the centre: red and white at junctions, blue and white where one pays for parking, bare stone elsewhere; by chance for a stretch of street
    float where_ = cNoise(p / 700.).g; Surface k = s; cKerb(k, vec2(q.x + size.x + r.x * 9., q.y), where_ < .44 ? 0 : where_ < .55 ? 1 : 2); float in_ = cInside(q, size, px);
    s.albedo = mix(s.albedo, k.albedo, in_); s.sunWarm = mix(s.sunWarm, 10., in_);
  } else if (kind == D_TRAIL) {
    // a short cut that many feet have made
    float mid = (cNoise(vec2(q.x / 47. + r.x, r.y)).r - .5) * 1.1, out_ = abs(q.y - mid) / (size.y * .62), ends = smoothstep(size.x, size.x - 1.2, abs(q.x));
    float in_ = (1. - smoothstep(.35, 1.05, out_ + .7 * (n.g - .5) + .35 * (m.a - .5))) * ends * (.7 + .3 * r.z);
    vec3 earth = vec3(.33, .262, .168) * (.86 + .26 * n.r); if (px < .06) { Tex x = cTex(L_SOIL, p); earth *= mix(vec3(1.), x.c, .7); cGrain(s, x, .5 * in_); }
    s.albedo = mix(s.albedo, earth, in_ * .88); s.sunWarm = mix(s.sunWarm, 10., in_); s.heat = mix(s.heat, 0., in_);
  } else if (kind == D_STUDS) {
    float in_ = cInside(q, size, px); vec2 f = fract(q / .067) - .5; float stud = 1. - smoothstep(.22, .34, length(f)), k = 1. - smoothstep(.015, .04, px);
    vec3 c = (r.x < .5 ? vec3(.40, .33, .17) : vec3(.40, .385, .34)) * (.88 + .24 * n.r) * (1. + .22 * (stud - .35) * k) * (1. - .3 * max(cLinesG(q.x, .4, px), cLinesG(q.y, .4, px)));
    s.albedo = mix(s.albedo, c, in_);
  } else if (kind == D_SKID) {
    float two = max(cBump1(q.y - .72, .09), cBump1(q.y + .72, .09)), fade = smoothstep(size.x, size.x * .4, abs(q.x));
    s.albedo *= 1. - .55 * two * fade * smoothstep(.25, .6, n.r + .2);
  }
}
`

const SURFACE = /* glsl */ `
  int layer = int(vMat.x + .5), kind = int(vMat.y + .5); cSeed = uint(vMat.z + .5) + 256u * uint(vMat.w + .5);
  vec2 p = vWorld.xz; cDx = dFdx(p); cDy = dFdy(p);
  if (layer == G_KERB) cKerb(s, vUv, kind);
  else if (layer == G_ASPHALT || layer == G_PARKING) {
    if (layer == G_PARKING && cParts(cHash(cSeed, 2u)).x < .3) cPavers(s, p, layer); else cAsphalt(s, p, layer == G_PARKING);
  } else if (layer == G_PAVEMENT || layer == G_PLAZA || layer == G_PATH) cPavers(s, p, layer);
  else if (layer == G_GRASS) cGrass(s, p);
  else if (layer == G_SOIL) cSoil(s, p);
  else if (layer == G_SAND) cSand(s, p);
  else if (layer == G_COURT || layer == G_PLAYGROUND) cPlay(s, p, layer == G_COURT);
  else { s.albedo = vec3(.06, .05, .038); s.sunWarm = 4.; }
  if (layer != G_KERB && layer != G_UNDER) {
    if (kind > 0) cDecal(s, kind, vUv, vec2(vColor.x * 255. * 256. + vColor.y * 255., vColor.z * 255. * 256. + vColor.a * 255.) * .001, p);
    // dirt and shade at the foot of walls
    if (sfPixel < .3 && max(abs(p.x), abs(p.y)) < 700.) {
      Near w = cNearest(2, p);
      if (w.d < 5.) { float n = cN(p, 2.9).r; s.ao *= 1. - .5 * exp(-w.d * 2.6) - .18 * exp(-w.d * .7); s.albedo *= 1. - .3 * exp(-w.d * (3. + 3. * n)); }
    } else s.ao *= 1. - .3 * cAround(p).a;
  }
`

/** The few things of surface.ts that this shader needs, for a picture without light: albedo and °C, normal, roughness and warmth by sun. */
const STAGE = /* glsl */ `
layout(location = 0) out highp vec4 oA;
#ifndef C_FLAT
layout(location = 1) out highp vec4 oB;
#endif
varying vec3 vWorld; varying vec2 vUv; varying vec4 vColor;
struct Surface { vec3 albedo; vec3 normal; float roughness; float metal; float ao; float heat; float sunWarm; float mirror; };
float sfPixel;
float sfHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
`

export function bakeMaterial(uniforms: Record<string, THREE.IUniform>, phone: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: 'ground pages', uniforms, defines: phone ? { C_FLAT: 1 } : {}, glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    vertexShader: /* glsl */ `
      attribute vec4 color, aMat; varying vec3 vWorld; varying vec2 vUv; varying vec4 vColor; flat varying vec4 vMat;
      void main() { vWorld = position; vUv = uv; vColor = color; vMat = aMat; gl_Position = projectionMatrix * (viewMatrix * vec4(position, 1.)); }`,
    fragmentShader: `${STAGE}${HEAD}
      void main() {
        sfPixel = max(length(dFdx(vWorld)), length(dFdy(vWorld)));
        Surface s = Surface(vec3(.3), vec3(0., 1., 0.), .85, 0., 1., 0., 6., .05);
        {${SURFACE}}
        vec3 n = normalize(s.normal);
        vec3 paint = s.albedo * mix(1., s.ao, .75);
        #ifdef C_FLAT
        oA = vec4(paint, clamp(s.sunWarm / 20., 0., 1.));
        #else
        oA = vec4(paint, clamp((s.heat + 3.) / 8., 0., 1.)); oB = vec4(n.x * .5 + .5, n.z * .5 + .5, clamp(s.roughness, 0., 1.), clamp(s.sunWarm / 20., 0., 1.));
        #endif
      }`,
  })
}
