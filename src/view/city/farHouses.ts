/**
 * The far form of all houses: what one sees of them from a district to the horizon, where a dot covers 20 cm at least. It is the first picture, so its
 * shader has to be built before anybody can play: short, one piece of code for every kind of wall, no photographs. From nearer the houses have the
 * material of walls.ts; both throw the same dice, so a shutter that is down here is down there.
 */
import type * as THREE from 'three'
import { surfaceMaterial } from '../surface.ts'
import { MAT, UNPACK } from './mesh.ts'
import { HASH } from './rand.ts'
import { NOISE } from './textures.ts'

export const define = (o: Record<string, number>, prefix = 'M'): string => Object.entries(o).map(([k, v]) => `#define ${prefix}_${k.toUpperCase()} ${v}`).join('\n')

/** what the day camera needs, D(...), and what the thermal one needs, T(...); the other shader does not contain it */
export const SIDES = /* glsl */ `
#if defined(SF_HEAT) || !defined(SF_MAPS)
#define T(x) x
#else
#define T(x)
#endif
#ifdef SF_HEAT
#define D(x)
#else
#define D(x) x
#endif
`

/** measuring on a flat wall, the same for both materials */
export const RULER = /* glsl */ `
uint cSeed;
/* how far a pixel reaches along a wall and up it */
vec2 cPx;
/* share of the pixel that lies in the rectangle r (x0, y0, x1, y1): exact at any distance, so nothing flickers */
float cBox(vec2 q, vec4 r) {
  vec2 a = clamp((q - r.xy) / cPx + .5, 0., 1.) - clamp((q - r.zw) / cPx + .5, 0., 1.);
  return max(a.x, 0.) * max(a.y, 0.);
}
vec4 cAnd(vec4 a, vec4 b) { vec4 r = vec4(max(a.xy, b.xy), min(a.zw, b.zw)); return vec4(r.xy, max(r.xy, r.zw)); }
/* the same for an opening with a round top */
float cArch(vec2 q, vec4 r) {
  float w = (r.z - r.x) * .5, px = max(cPx.x, cPx.y); vec2 m = vec2(r.x + w, r.w - w);
  return q.y < m.y ? 1. : 1. - smoothstep(w - px * .5, w + px * .5, length(q - m));
}
/* a line of width w that comes back every step, blurred by the pixel */
float cLines(float x, float step, float w, float px) {
  float f = abs(fract(x / step - .5) - .5) * step;
  return mix(1. - smoothstep(w * .5 - px * .5, w * .5 + px * .5, f), w / step, smoothstep(.25, .6, px / step));
}
`

/** The coat of paint of one flat, with the dice of flatPaint in design.ts. seed: of the column; parapet: 1 for the front of its balcony. */
export const FLAT = /* glsl */ `
/* SHUTTERS of design.ts */
vec3 cShutter(int tone) { return tone == 0 ? vec3(.62, .59, .52) : tone == 1 ? vec3(.55, .50, .41) : tone == 2 ? vec3(.66, .65, .61) : tone == 3 ? vec3(.42, .41, .38) : tone == 4 ? vec3(.17, .11, .07) : vec3(.16, .20, .16); }
vec3 cCoat(vec3 c, uint seed, float level, bool mixed, float parapet) {
  vec4 t = cParts(cHash(seed & 65534u, uint(max(level, 0.)) + 91u));
  if (mix(t.x, t.w, parapet) < (mixed ? .14 + .08 * parapet : .04 + .03 * parapet)) return t.y < .5 ? mix(c, vec3(.66, .65, .62), .75) : c * (t.y < .8 ? vec3(.86, .80, .70) : vec3(.72, .75, .78));
  return c * (1. + (t.z - .5) * (mixed ? .22 : .13));
}
`

/**
 * A flat roof, for both materials. paint: its colour on the whole, as seen from the air; kind: 0 whitened, 1 sheets of felt, 2 gravel, 3 tiles, 4 red-brown
 * paint; q: metres along the house's own axes; edge: 1 at the parapet .. 0 a step away from it.
 */
export const ROOF = /* glsl */ `
// how light roofs are in a real picture from a drone, dots in the sun only, against the same dots here. Only for the eye: the sun warms them as before
// (grey roofs are a little blue, whitewash is not)
vec3 cRoofLight(vec3 c) { return c * mix(vec3(.84, .84, 1.05), vec3(.99, .97, .94), smoothstep(.42, .60, dot(c, vec3(.3, .6, .1)))); }
vec3 cRoof(int kind, vec2 q, float id, vec3 paint, float edge, float px, out float wet) {
  vec4 big = cNoise(q / 59. + id * .0137), mid = cNoise((q + id) / 23.), small = cNoise((q + id * 1.7) / 9.);
  // the darker the paint, the longer ago somebody has been up there with a brush
  float age = 1. - smoothstep(.2, .56, dot(paint, vec3(.2126, .7152, .0722))), sheets = 1. - smoothstep(.35, .8, px), strip = mix(.5, sfHash(vec2(floor(q.y / 1.02), id)), sheets), old = mid.r * .6 + big.g * .4, rim = smoothstep(.05, .0, abs(old - .6)); vec3 c;
  wet = smoothstep(.56, .74, old);
  if (kind == 0) {
    // whitewash over old sheets: each of them wears in its own way, and all where people walk and where water stands
    float sheet = mix(.5, cNoise(vec2(q.x / 47., (floor(q.y / 1.02) + id) * .0731)).r, sheets);
    c = paint * 1.17 * mix(vec3(1.), vec3(.60, .59, .565), smoothstep(.34, .74, big.r * .5 + sheet * .5) * (.45 + .5 * age)) * (.80 + .40 * mid.g) * (.90 + .20 * small.g) * (.955 + .09 * strip) * (1. - .16 * cLines(q.y, 1.02, .035, px) * (.4 + small.g));
    c *= mix(vec3(1.), vec3(.50, .49, .47), smoothstep(.62 - .10 * age, .84 - .10 * age, small.r * .35 + mid.r * .35 + sheet * .3) * .8);
  } else if (kind == 1) {
    // sheets of roofing felt with slate grains, a metre wide, each from another roll; mended with silver paint
    float along = q.x / 9.6 + strip; vec2 cell = q / 6.3 + id * .21; vec4 h = cParts(cHash(uint(int(floor(cell.x)) + 999), uint(int(floor(cell.y)) + 999) + cSeed)); vec2 o = .5 + h.yz * 3.;
    c = paint * 1.1 * (.84 + .3 * sfHash(vec2(floor(q.y), floor(along)) + id)) * (.86 + .28 * mid.g) * (1. - .38 * (.55 + .6 * small.r) * max(cLines(q.y, 1., .05, px), 1. - smoothstep(0., .03 + px, fract(along) * 9.6)));
    vec2 was = cPx; cPx = vec2(px); c = mix(c, mix(vec3(.44, .445, .45), vec3(.11), step(.6, h.w)), step(h.x, .35) * .8 * cBox(fract(cell) * 6.3, vec4(o, o + .5 + h.wy * vec2(2.2, 1.6)))); cPx = was;
  } else if (kind == 4) c = mix(paint * mix(vec3(.88, .8, .76), vec3(1.14, 1.2, 1.24), smoothstep(.3, .75, mid.g)) * (.88 + .3 * big.r), vec3(.31, .295, .26), smoothstep(.62, .76, small.r * .5 + mid.r * .5) * .7) * (.965 + .06 * strip) * (1. - .16 * cLines(q.y, 1.02, .035, px));
  else if (kind == 2) c = paint * 1.06 * (.84 + .32 * mid.r);
  else c = paint * 1.08 * (.9 + .2 * mid.r) * (1. + (sfHash(floor(q / .4) + id) - .5) * .14 * (1. - smoothstep(.1, .3, px))) * (1. - .3 * max(cLines(q.x, .4, .012, px), cLines(q.y, .4, .012, px)));
  // what has been mended: a sheet of tar over a leak, a piece painted white again; whole fields first, single sheets on top of them
  if (kind != 3) for (int i = 0; i < 2; i++) {
    vec2 wide = i == 0 ? vec2(14.3, 9.7) : vec2(6.3, 5.1), cell = q / wide + id * (i == 0 ? .61 : .37), k = floor(cell), f = (cell - k) * wide, was = cPx; uint n = cSeed * 3u + uint(i * 977);
    vec4 h = cParts(cHash(uint(int(k.x) + 2048), uint(int(k.y) + 2048) + n)), g = cParts(cHash(n + uint(int(k.y) + 700), uint(int(k.x) + 900)));
    bool tar = h.x < .25; vec2 z = i == 0 ? vec2(5., 3.1) + g.xy * vec2(8., 5.) : tar ? .9 + g.xy * vec2(4.4, 2.5) : 1.4 + g.xy * vec2(4.2, 3.2), a = h.yz * max(wide - z, vec2(.1)); cPx = vec2(px); float in_ = cBox(f, vec4(a, a + z)); cPx = was;
    // new tar is black and bleaches, new paint is white and wears off
    c = tar ? mix(c, c * .10 + vec3(.018), in_ * (i == 0 ? .25 + .35 * g.z : .42 + .53 * g.z)) : h.x < .62 ? mix(c, max(c * 1.4, vec3(.78, .77, .74) * (1. - .55 * age)), in_ * (i == 0 ? .3 + .3 * g.z : .55 + .45 * g.z)) : h.x > .72 ? c * (1. - .40 * in_) : c;
  }
  // where a puddle has dried there is dust, with a darker rim; dust and leaves gather along the parapet
  c = mix(c, c * vec3(.72, .65, .54), wet * .7); c = mix(c, c * vec3(.62, .51, .38), rim * (.35 + .65 * small.g) * .85);
  return mix(c, vec3(.25, .22, .175), edge * edge * (.40 + .6 * small.r) * .85);
}
/* every staircase has had its own piece of the roof done, in another year and now and then with something else */
void cSection(float x, vec2 ext, inout int kind, inout vec3 paint) {
  float n = floor(ext.y * 8. + .5); if (n < 1.5) return;
  cSeed = cHash(cSeed, uint(max(floor((x / (ext.x * 128.) + .5) * n), 0.)) + 31u) & 65535u; vec4 h = cParts(cHash(cSeed, 3u));
  // a roof that has just been whitewashed is white from end to end
  if (dot(paint, vec3(.3, .6, .1)) > .55) paint *= .88 + .24 * h.y;
  else if (h.x < .56) paint *= .72 + .5 * h.y;
  else { kind = h.y < .62 ? 0 : h.y < .88 ? 1 : 4; paint = kind == 0 ? vec3(.64, .63, .585) : kind == 1 ? vec3(.25, .24, .205) : vec3(.32, .20, .145); }
}
`

/**
 * A wall of glass: a dark band before every floor, thin upright lines, and panes that each mirror another piece of the city. paint: what it gives back,
 * rise: one floor, every: how many floors lie between two with machines behind louvers (0: there are none).
 */
export const CURTAIN = /* glsl */ `
void cCurtain(inout Surface s, vec2 q, float rise, float every, vec3 paint, vec3 side, vec3 V) {
  const float wide = 1.55; vec2 k = floor(q / vec2(wide, rise)), c = q - k * vec2(wide, rise); vec4 r = cParts(cHash(cSeed + uint(int(k.x) + 4096), uint(int(k.y) + 64))), room = cParts(cHash(cSeed + uint(int(floor(k.x / 3.)) + 2048), uint(int(k.y) + 640)));
  float band = cBox(c, vec4(-9., -.06, 99., rise * .27)) + cBox(c, vec4(-9., rise - .06, 99., rise + 1.)), bar = cLines(q.x, wide, .08, cPx.x), glass = 1. - max(min(band, 1.), bar * .8);
  // who looks down sees streets and roofs in it, who looks up the sky
  vec3 R = reflect(-V, vNormal); vec2 p = vWorld.xz + R.xz * min(vWorld.y / max(-R.y, .1), 500.); float city = cNoise(p / 610.).r * .5 + cNoise(p / 143.).r * .5, up = smoothstep(-.1, .15, R.y);
  vec3 g = paint * mix(.40 + 1.15 * smoothstep(.32, .68, city), 1.15, up) * (.84 + .32 * r.x);
  g = mix(g, paint * (.45 + .3 * r.y), step(.86, r.z) * .6);
  s.albedo = mix(mix(g, paint * .36, min(band, 1.)), paint * .8 + .03, bar * .55);
  D(s.metal = mix(.35, .88, glass); s.roughness = mix(.38, .10, glass); s.normal = normalize(vNormal + (side * (r.y - .5) + vec3(0., r.w - .5, 0.)) * .018 * glass);
    s.emission = mix(vec3(1., .64, .32), vec3(.9, .93, 1.), step(.8, room.y)) * step(room.x, .36 * sfLamps.y) * (.35 + .65 * r.x) * glass * sfLamps.x * .011;)
  T(s.mirror = .6 * glass; s.sunWarm = mix(7., 2., glass); s.heat += .5 * band - 1.2 * glass;)
  if (every > .5 && k.y > .5 && mod(k.y, every) < .5) { float slat = cLines(q.y, .45, .2, cPx.y); s.albedo = vec3(.27, .285, .31) * (1. - .45 * slat) * (1. - .35 * bar); D(s.metal = .2; s.roughness = .5; s.emission = vec3(0.);) T(s.mirror = .1; s.sunWarm = 7.; s.heat = 2.;) }
}
`

const HEAD = /* glsl */ `
#define C_BIAS log2(sfFine)
flat varying vec4 vMat; varying vec4 vExt;
${define(MAT)}${SIDES}${HASH}${NOISE}${RULER}${FLAT}${ROOF}${CURTAIN}`

/** the names are those of walls.ts: cWall, cColumn, cGlass, cDeck, without what is finer than 20 cm */
const SURFACE = /* glsl */ `
  int m = int(vMat.x + .5), code = int(vMat.y + .5); cSeed = uint(vMat.z + .5) + 256u * uint(vMat.w + .5);
  bool flatTop = vNormal.y > .5; vec3 cT = flatTop ? vec3(1., 0., 0.) : normalize(vec3(vNormal.z, 0., -vNormal.x));
  bool roof = m == M_DECK || m == M_FARDECK; vec2 q = roof || m == M_TILES ? vUv : flatTop ? vWorld.xz : vec2(dot(vWorld, cT), vWorld.y);
  // a dot and a half: what is finer melts into its surroundings instead of sparkling while the camera moves
  cPx = max((abs(dFdx(q)) + abs(dFdy(q))) * sfFine, vec2(1e-4)) * 1.4;
  vec3 paint = cPaint(vColor.rgb), V = normalize(cameraPosition - vWorld); float dirt = vColor.a, id = float(cSeed & 4095u);
  bool opened = m == M_FACADE || m == M_OUTER;
  if (!opened) { s.ao = vExt.x; T(s.heat = vExt.y * 16.;) }
  if (m == M_CURTAIN) { q = vec2(vUv.x, vWorld.y - .15); cPx = max((abs(dFdx(q)) + abs(dFdy(q))) * sfFine, vec2(1e-4)); cCurtain(s, q, vExt.z * 8., floor(vExt.w * 64. + .5), paint, cT, V); }
  else if (opened || m <= M_CONCRETE || m == M_SHEET) {
    // --- one column of one floor: c: metres in it, wide: its width, hole: the opening, kind, h: number of the flat
    int skin = m == M_STONE ? 1 : m == M_CONCRETE ? 2 : m == M_SHEET ? 3 : 0, kind = 0, band = 0, habits = 0;
    float wide = vColor.a * 8., level = floor(vUv.y + 1e-3); vec2 c = vec2(0.); vec4 hole = vec4(0.); uint flat_ = cSeed; id = float(cSeed & 1023u);
    if (m == M_FACADE) {
      habits = int(vUv.x + 128.001); kind = code & 15; band = (code >> 4) & 3; skin = code >> 6; hole = vExt * vec4(wide, 3.05, wide, 3.05);
      c = vec2((vUv.x + 128. - float(habits)) * 2. * wide, (vUv.y - level) * 3.05);
    } else if (m == M_OUTER) {
      // a whole wall in one rectangle: uv counts columns and floors, the dice of the house say what stands in each, the same from both ends
      int what = code & 7, floors = int(vExt.x * 255. + .5), n = max(int(vExt.y * 255. + .5), 1); vec4 all = cParts(cHash(cSeed, 3u)), own = cParts(cHash(cSeed, 4u));
      // two columns make a flat, one a little wider than the other
      float both = floor(vUv.x * .5), f = vUv.x - both * 2., cut = int(both) * 2 + 1 >= n ? 1. : (n & 1) == 0 && int(both) * 2 >= n / 2 ? 1.25 - own.x * .5 : .75 + own.x * .5; bool other = f >= cut;
      int col = clamp(int(both) * 2 + int(other), 0, n - 1), k = min(col, n - 1 - col); band = (code >> 3) & 3; skin = code >> 5; habits = int(vExt.z * 255. + .5);
      opened = level >= 0. && int(level) < floors; c = vec2((other ? f - cut : f) * wide, (vUv.y - level) * 3.05); wide *= other ? 2. - cut : cut; flat_ = cHash(cSeed, uint(col >> 1) + 777u) & 65534u | uint(col & 1);
      vec4 a = cParts(cHash(cSeed, uint(k) + 64u)), two = cParts(cHash(cSeed, uint(k >> 1) + 128u));
      if (what < 2) kind = n >= (what == 1 ? 3 : 4) ? (two.x < (what == 1 ? .38 : .24) + .36 * all.y ? 12 : a.x < .08 + .2 * own.z ? 2 : a.x < .13 + .2 * own.z + .34 * own.y ? 0 : 1) : (a.x < .42 ? 0 : a.x < .74 ? 2 : 1);
      else if (what == 2) kind = n < 3 || a.x < .14 ? 0 : 6;
      else if (what == 3) kind = a.x < .22 ? 0 : a.x < .36 ? 2 : 1;
      if (level < .5) {
        if (what < 2) kind = all.x < .36 && n > 2 ? 9 : kind == 12 ? 11 : kind;
        else if (what == 2) kind = kind == 6 && all.y < .5 ? 7 : kind;
        else if (what == 4) kind = (col & 1) == 0 && n > 2 ? 10 : 0;
      }
      float w = wide, mid = w * .5, side = kind == 1 ? (.66 + .2 * all.z) * (a.y < .25 ? .74 : a.y < .44 ? 1.25 : 1.) : kind == 2 ? .36 : 1.2;
      hole = kind == 1 ? vec4(mid - side, own.w < .3 ? .42 : .76 + .3 * own.w, mid + side, 2.18 + .2 * all.w) : kind == 2 ? vec4(mid - side, 1.42, mid + side, 2.22) : kind == 6 ? vec4(.12, .8, w - .12, 2.55)
        : kind == 7 ? vec4(.14, .08, w - .14, 2.5) : kind == 9 ? vec4(.36, 0., w, 2.55) : kind == 10 ? vec4(.45, .02, w - .45, 2.75) : kind == 11 ? vec4(mid - side, .06, mid + side, 2.26) : vec4(0.);
    }
    uint h = cHash(flat_, uint(max(level, 0.))); vec4 r = cParts(h); bool mixed = (habits & 32) > 0;
    if (opened && level > .5 && kind != 0 && (kind == 12 || skin == 0 || skin == 2)) paint = cCoat(paint, flat_, level, mixed, kind == 12 ? 1. : 0.);
    if (opened) {
      float below = hole.y - c.y, under = step(0., below) * exp(-below * 1.4) * step(hole.x - .04, c.x) * step(c.x, hole.z + .04);
      dirt = (float(habits & 3) + .5) * .25 * (.12 + (kind == 9 || kind == 0 ? 0. : .9 * under));
    } else if (m == M_OUTER) dirt = .3;

    // --- the wall: old paint, flakes, rain
    vec4 big = cNoise(q / vec2(67., 53.) + id * .137), run = cNoise(vec2(q.x / 23., q.y / 211.) + id * .053), mid = big.gbar;
    vec3 w = paint * (.80 + .36 * big.r) * mix(vec3(1.035, 1., .95), vec3(.97, 1., 1.03), mid.g);
    D(s.roughness = skin == 1 ? .8 : skin == 3 ? .45 : .9;) T(s.sunWarm = flatTop ? 11. : skin == 3 ? 12. : 7.; s.heat += .7 * (big.g - .5);)
    if (skin == 2) w *= .86 + .28 * mid.r;
    else if (skin == 0) w = mix(w, vec3(.40, .385, .35), smoothstep(.70, .78, mid.r * .62 + mid.a * .38) * smoothstep(.35, .7, dirt * 1.4 + big.g * .55) * .55);
    if (skin == 0 || skin == 2) { float up = (q.y - .15) / 3.05; dirt += .34 * exp(-3.2 * (1. - fract(up))) * smoothstep(.45, .75, mid.r); T(s.heat += .55 * step(1., q.y) * (1. - smoothstep(.10, .16, abs(fract(up + .525) - .5) * 3.05));) }
    float streak = smoothstep(.40, .80, run.r * .65 + run.g * .35 + .12 * (mid.a - .5));
    w *= mix(vec3(1.), vec3(.46, .425, .37), clamp((dirt * 1.25 + .05) * (.2 + streak), 0., 1.) * .88);
    w *= mix(vec3(1.), vec3(.52, .46, .375), (1. - smoothstep(.0, 1.25, q.y - .15 + .8 * (mid.g - .5))) * (.5 + .45 * big.b));
    s.albedo = w;

    // --- what is in the column
    if (opened) {
      if (kind == 1 && r.z < ((habits & 32) > 0 ? .5 : .16)) {
        // an air conditioner under the window: a light box over its own shade
        float u = r.w < .5 ? hole.x - .05 : hole.z - .75; s.albedo *= 1. - .6 * cBox(c, vec4(u - .05, hole.y - 1.2, u + .8, hole.y - .84)); float box = cBox(c, vec4(u, hole.y - .86, u + .8, hole.y - .3));
        s.albedo = mix(s.albedo, vec3(.64, .62, .57), box);
      }
      if (band > 0) {
        float b = min(cBox(c, vec4(-9., 2.81, 99., 3.55)) + cBox(c, vec4(-9., -.5, 99., .05)), 1.);
        s.albedo = mix(s.albedo, band == 1 ? paint * 1.12 : band == 2 ? vec3(.33, .34, .345) : paint * .74, b); T(s.heat += .35 * b;)
      }
      float mouth = cBox(c, kind == 12 ? vec4(.1, 1.02, wide - .1, 2.84) : hole); if (kind == 13) { mouth *= cArch(c, hole); kind = 9; }
      if (kind == 12) {
        // a balcony, by the dice of the whole flat: a light parapet and its cap, the edge of the slab above, and between them panes or plastic, or
        // what stands in the shade: white curtains and walls here, an old cupboard there
        h = cHash(flat_ & 65534u, uint(max(level, 0.))); r = cParts(h); bool shut = r.x < ((habits & 64) > 0 ? .78 : mixed ? .34 : .05);
        vec3 shade = shut ? mix(r.y < .45 ? vec3(.60, .58, .51) : vec3(.14, .15, .157) * (.5 + 2. * r.w), vec3(.62), .1) : paint * mix(vec3(.28, .27, .265), vec3(1.02, 1., .97), r.w);
        s.albedo = mix(mix(s.albedo, paint * 1.06, min(cBox(c, vec4(0., -.2, wide, .02)) + cBox(c, vec4(0., 2.85, wide, 3.2)), 1.) * .8), shade, mouth); s.ao *= 1. - .15 * mouth;
        s.albedo *= 1. + .16 * cBox(c, vec4(0., .95, wide, 1.02)) - .3 * cBox(c, vec4(0., 2.76, wide, 2.85)) * (1. - mouth);
        if (!shut) {
          // every sixth has a blind against the sun (AWNING of design.ts)
          if (r.y < .16) { uint a = h % 5u; s.albedo = mix(s.albedo, a == 0u ? vec3(.523, .448, .319) : a == 1u ? vec3(.263, .319, .274) : a == 2u ? vec3(.393, .233, .163) : a == 3u ? vec3(.570, .538, .477) : vec3(.214, .253, .319), cBox(c, vec4(.1, 1.05 + .9 * r.z, wide - .1, 2.84))); }
          // towels and sheets over the rail
          uint m = cHash(h, 15u); vec4 t = cParts(m); float x = c.x - .3 - .4 * wide * t.w, i = floor(x / .7);
          if (t.z < .3 && (flat_ & 1u) == 0u && i >= 0. && i <= float(m & 3u)) { vec4 g = cParts(cHash(m, uint(i))); s.albedo = mix(s.albedo, g.z < .3 ? vec3(.71) : g.z < .5 ? vec3(.20, .25, .34) : g.z < .62 ? vec3(.40, .16, .13) : g.z < .8 ? vec3(.62, .54, .40) : vec3(.10, .11, .135), cBox(vec2(x - i * .7, c.y), vec4(.03, .71 - .45 * g.y, .62, 1.06)) * (1. - smoothstep(.3, .7, cPx.x))); }
        }
        T(s.sunWarm *= 1. - .5 * mouth;) D(s.emission = vec3(1., .7, .4) * step(r.w, .32 * sfLamps.y) * mouth * sfLamps.x * .006;)
      } else if (kind == 9) {
        // open pillars: one looks into the shade under the house
        s.albedo = mix(s.albedo, mix(vec3(.05, .048, .045), vec3(.13, .125, .115), smoothstep(1.6, .0, c.y)), mouth); s.ao *= 1. - .7 * mouth; T(s.sunWarm *= 1. - .8 * mouth;)
      } else if (kind == 3) {
        // the screen before the place where washing dries: slats, and the dark between them
        s.albedo = mix(s.albedo, (mixed && r.z < .4 ? vec3(.45, .44, .38) : cShutter((habits >> 2) & 7)) * mix(.22, 1., cLines(c.y + .02, .22, .1, cPx.y)), mouth); T(s.heat += .8 * mouth;)
      } else if (mouth > 0.) {
        // a window stands back in the wall: the sides of the opening hide a part of it and throw their shade on it (on a wall that the sun does not
        // reach there is no shade to throw)
        float deep = kind == 4 || kind == 11 ? .12 : kind == 7 ? .28 : kind == 8 ? .62 : kind == 5 ? .14 : .19, vn = max(dot(V, vNormal), .15), ln = dot(sfSunDir, vNormal);
        vec2 view = vec2(dot(V, cT), V.y) / vn * deep, sun = vec2(dot(sfSunDir, cT), sfSunDir.y) / max(ln, .1) * deep;
        vec4 back = cAnd(hole, hole + view.xyxy); float open = cBox(c, back), sunny = ln > 0. ? mix(.3, 1., open > 0. ? cBox(c, cAnd(back, hole + (view - sun).xyxy)) / open : 0.) : .85;
        float span = hole.z - hole.x, n = kind == 6 || kind == 7 ? max(1., floor(span / 1.25 + .5)) : span > 2.3 ? 3. : span > 1. ? 2. : 1.;
        s.albedo = mix(mix(s.albedo, mix(paint * .9, vec3(.52, .49, .43), step(c.y, hole.y + max(view.y, .03))), mouth), ((habits & 128) > 0 ? vec3(.085, .062, .05) : vec3(.62, .62, .6)) * sunny, open); s.ao *= 1. - .2 * mouth;
        // roller shutters
        float down = kind == 10 || kind == 7 && cParts(cHash(flat_, 5u)).y < .22 ? 1. : kind == 1 || kind == 4 || kind == 11 ? (r.x < .25 ? 0. : r.x < .6 ? .18 + .62 * r.y : 1.) : 0.;
        float shut = down > 0. ? cBox(c, vec4(back.x, mix(back.w, back.y, down), back.zw)) : 0.;
        float glass = cBox(c, vec4(back.xy + .05, back.zw - .05)) * (1. - .9 * step(1.5, n) * cLines(c.x - view.x - hole.x, span / n, .06, cPx.x)) * (1. - min(1., shut / max(open, 1e-3)));
        // behind a pane: the floor of the room, blinds or curtains, and what it mirrors of the bright street
        uint g = cHash(h & 65535u, 5u); vec4 a = cParts(g), t = cParts(cHash(g, 9u));
        vec3 room = vec3(.012, .013, .014) + mix(vec3(.26, .22, .17), vec3(.3, .3, .29), t.x) * .22 * exp(-1.25 * max(c.y - view.y, .05) * vn / max(V.y, .08));
        if (kind == 2 || kind == 5) room = vec3(.16, .175, .18) * (.5 + 1.9 * a.x * a.x);
        else if (kind == 6 || kind == 7) room = mix(room * (.8 + .9 * a.x), vec3(.41, .40, .37), step(a.y, .3) * (.25 + .7 * a.z));
        else if (kind == 8) room *= 1.6;
        else if (a.w < .62) room = mix(room, mix(vec3(.46, .45, .43), mix(vec3(.4, .31, .22), vec3(.25, .3, .36), t.x), step(.7, a.z)) * (t.z < .35 ? .54 : .87), .85 * (t.z < .35 ? 1. : min(1., (.12 + .42 * t.y) * (t.w < .6 ? 2. : 1.))));
        // what a pane mirrors is as bright on a wall in the shade
        room += vec3(.086, .091, .093) * (ln > 0. ? 1. : 2.5) * (.5 + 1.3 * smoothstep(.3, .7, cNoise(vec2(q.x / 31. + a.x, q.y / 23. + a.y)).r) + .8 * a.x * a.x);
        s.albedo = mix(s.albedo, room * mix(.6, 1., sunny), glass);
        D(s.roughness = mix(mix(s.roughness, .5, open), .07, glass); s.normal = normalize(vNormal + (cT * (a.x - .5) + vec3(0., a.y - .5, 0.)) * .025 * glass);
          s.emission = mix(vec3(1., .66, .34), vec3(.85, .93, 1.), step(.72, t.x)) * step(a.z, (kind == 2 || kind == 5 ? .2 : kind == 6 || kind == 7 ? .12 : kind == 8 ? .95 : .34) * sfLamps.y) * sfLamps.x * (.0035 + .011 * t.y) * (.35 + .65 * dot(room, vec3(1.6))) * glass;)
        T(s.mirror = mix(s.mirror, .7, glass); s.sunWarm = mix(s.sunWarm, 1.5, glass); s.heat = mix(s.heat, -3. + 5. * smoothstep(.78, 1., t.w), glass);)
        // their colour: that of the house, or what single flats have put in later
        vec4 b = cParts(cHash(h, 21u)); int own = (habits >> 2) & 7, tone = b.x * 255. < (own > 3 ? 129.5 : mixed ? 99.5 : 214.5) ? own : int(b.y * 255. + .5) % (own > 3 ? 3 : 6);
        vec3 slat = kind == 7 || kind == 10 ? vec3(.36, .37, .37) : cShutter(tone);
        s.albedo = mix(s.albedo, slat * .88 * sunny, shut); D(s.roughness = mix(s.roughness, .6, shut);) T(s.mirror = mix(s.mirror, .05, shut); s.sunWarm = mix(s.sunWarm, 5.5 * sunny, shut);)
      }
    }
  } else if (roof) {
    int kind = code; float wet; cSection(q.x, vExt.zw, kind, paint); id = float(cSeed & 4095u);
    vec3 c = cRoof(kind, q, id, paint, m == M_DECK ? dirt : 0., max(sfPixel * 1.4, .2), wet);
    // on the horizon heaters, tanks and stair heads are light and dark specks
    if (m == M_FARDECK) { float k = sfHash(floor(q / 2.6) + float(cSeed & 255u)); c = mix(c, k > .87 ? vec3(.62) : vec3(.06, .07, .09), step(.72, k) * .7); }
    s.albedo = c; D(s.albedo = cRoofLight(c); s.roughness = .92;) T(s.sunWarm = 16. - 3.5 * wet;)
  } else if (m == M_TILES) {
    vec4 n = cNoise((q + float(cSeed & 1023u)) / 13.), o = cNoise(q / 31. + float(cSeed & 63u) * .1); float age = sfHash(vec2(id, 3.));
    s.albedo = paint * (.74 + .46 * n.r) * mix(vec3(1.), vec3(.74, .72, .69), age * .8) * mix(1., .80, step(.5, fract(age * 7. + dot(vNormal.xz, vec2(.31, .77))))) * mix(vec3(1.), vec3(1.10, .98, .86), smoothstep(.55, .75, o.r));
    s.albedo = mix(s.albedo, mix(vec3(.17, .15, .115), vec3(.33, .31, .24), age), smoothstep(.46, .80, o.g * .45 + n.g * .55) * (.30 + .60 * age)); T(s.sunWarm = 13.;)
  } else {
    // --- small things: a line each
    vec4 n = cNoise(q / 7.); vec3 c = paint;
    if (m == M_COPING) { c *= (.88 + .24 * n.r) * mix(vec3(1.), vec3(.66, .62, .56), dirt * smoothstep(.35, .7, n.g)); T(s.sunWarm = 9.;) }
    else if (m == M_METAL || m == M_AC) { c *= 1. - .3 * dirt; D(s.roughness = .45;) T(s.sunWarm = 8.; s.mirror = .1;) }
    else if (m == M_PANEL) {
      // dark glass in an aluminium frame, two plates side by side
      vec2 f = vec2(fract(vExt.z * 2.), vExt.w), e = min(f, 1. - f) * vec2(.95, 1.85); float edge = 1. - smoothstep(.035 - sfPixel * .5, .035 + sfPixel * .5, min(e.x, e.y));
      c = mix(mix(vec3(.030, .035, .046), vec3(.045, .063, .103), sfHash(vec2(float(cSeed & 255u), 7.))), vec3(.45, .46, .46), edge); D(s.roughness = mix(.16, .45, edge);) T(s.mirror = .15; s.sunWarm = 9.; s.heat = 1.5;)
    } else if (m == M_PLANT) { c *= .9 * (.75 + .5 * n.r); T(s.heat = -1.; s.sunWarm = 1.;) }
    else if (m == M_POOL) { c = vec3(.12, .42, .5); D(s.roughness = .06;) T(s.mirror = .4; s.sunWarm = 1.; s.heat = -2.;) }
    else if (m == M_GLASS) { c = vec3(.09, .095, .095); D(s.roughness = .1;) T(s.mirror = .6; s.sunWarm = 2.;) s.ao = 1.; }
    // ... and so do heaters, tanks and the edge of the roof, which are narrower than a dot in the widest view
    s.albedo = m == M_PLANT || m == M_POOL ? c : mix(c, vec3(.40, .39, .37), .8 * smoothstep(.25, .85, sfPixel));
  }
`

export function farMaterial(uniforms: Record<string, THREE.IUniform>): ReturnType<typeof surfaceMaterial> {
  return surfaceMaterial({ name: 'far houses', uniforms, world: true, vertexHead: 'attribute vec4 aSpot, aMat, aExt; flat varying vec4 vMat; varying vec4 vExt;', vertex: `vMat = aMat; vExt = aExt;${UNPACK}`, fragmentHead: HEAD, surface: SURFACE })
}
