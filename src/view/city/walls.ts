/**
 * Houses from near by: one material for everything they are made of; `aMat.x` says which surface a triangle is (mesh.ts). From far away they have the
 * short one of farHouses.ts.
 */
import type * as THREE from 'three'
import { surfaceMaterial } from '../surface.ts'
import { define, RULER, SIDES } from './farHouses.ts'
import { MAT, UNPACK } from './mesh.ts'
import { HASH } from './rand.ts'
import { TEXTURES } from './textures.ts'

const HEAD = /* glsl */ `
flat varying vec4 vMat; varying vec4 vExt;
${define(MAT)}${SIDES}${HASH}${TEXTURES}${RULER}
float luminance3(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }
/* roller shutter: 1 = the slat, less = the slit between two */
float cSlats(float y, float step) {
  float f = fract(y / step), fine = .74 + .26 * smoothstep(.0, .22, f) * (1. - .35 * smoothstep(.6, 1., f));
  return mix(fine, .88, smoothstep(.22, .5, cPx.y / step));
}

/* the wall itself; q: metres along the wall and height over the street; dirt: how much rain has carried down here */
void cWall(inout Surface s, int skin, vec3 paint, vec2 q, float dirt) {
  float id = float(cSeed & 1023u);
  vec4 big = cNoise(q / vec2(67., 53.) + id * .137), run = cNoise(vec2(q.x / 23., q.y / 211.) + id * .053);
#ifdef C_PHONE
  vec4 mid = big.gbar;
#else
  vec4 mid = cN(q + id, 29.);
#endif
  // sun and salt take the colour out of whole parts of a wall
  vec3 c = paint * (.80 + .36 * big.r) * mix(vec3(1.035, 1., .95), vec3(.97, 1., 1.03), mid.g);
  float grain = 1. - smoothstep(.02, .1, sfPixel); vec3 stone = vec3(0.);
  D(s.roughness = .9;) T(s.sunWarm = 7.;)
  if (skin == 1) {
    // slabs of sawn stone in a running bond
    vec2 size = vec2(.6, .3); float row = floor(q.y / size.y); vec2 k = floor(vec2(q.x / size.x + .5 * mod(row, 2.), q.y / size.y)); stone = vec3(k, 1.);
    float fine = 1. - smoothstep(.12, .35, sfPixel);
    c *= 1. + (sfHash(k + id) - .5) * .2 * fine;
    c *= mix(vec3(1.), mix(vec3(1.04, 1., .92), vec3(.97, 1., 1.05), sfHash(k + 7.1)), .6 * fine);
    c *= 1. - .34 * max(cLines(q.y, size.y, .008, cPx.y), cLines(q.x + .5 * mod(row, 2.) * size.x, size.x, .006, cPx.x) * .8); D(s.roughness = .8;)
  } else if (skin == 3) {
    D(s.normal += cT * sin(q.x * 25.13) * .5 * (1. - smoothstep(.08, .2, cPx.x)); s.roughness = .45;) c *= .95 + .1 * mid.r; T(s.sunWarm = 12.;)
  } else {
    // concrete shows the lines of its boards
    if (skin == 2) { c *= .86 + .28 * mid.r; c *= 1. - .16 * cLines(q.y, 1.22, .015, cPx.y); }
    else {
      // paint that has come off in flakes, grey plaster under it
      float flake = smoothstep(.70, .78, mid.r * .62 + mid.a * .38) * smoothstep(.35, .7, dirt * 1.4 + big.g * .55); c = mix(c, vec3(.40, .385, .35), flake * .55);
      // where somebody has filled a crack and painted over it with what was left in the tin
      vec2 cell = q / vec2(4.3, 3.7) + id * .37, k = floor(cell); vec4 h = cParts(cHash(uint(int(k.x) + 4096), uint(int(k.y) + 4096) + cSeed));
      if (h.x < .34) { vec2 f = fract(cell) * vec2(4.3, 3.7), m = .4 + h.yz * vec2(2.2, 1.8); c *= 1. + (h.w - .45) * .24 * cBox(f, vec4(m, m + .35 + h.wy * vec2(1.3, 1.1))); }
    }
    // the edge of every floor shows as a fine line, and as a warmer one at night: there the concrete lies close behind the plaster
    float up = (q.y - .15) / 3.05, band = 1. - smoothstep(.10, .16, abs(fract(up + .525) - .5) * 3.05);
    c *= 1. - .20 * cLines(q.y - .15, 3.05, .018, cPx.y) - .045 * band * (mid.b - .2); T(s.heat += .55 * band * step(1., q.y);)
    dirt += .34 * exp(-3.2 * (1. - fract(up))) * smoothstep(.45, .75, mid.r);
  }
  if (grain > 0. && skin != 3) {
    Tex x = cTex(skin == 1 ? L_STONE_CLADDING : skin == 2 ? L_CONCRETE : L_PLASTER, q + stone.xy * 3.7); c *= mix(vec3(1.), x.c, (skin == 1 ? .55 : skin == 2 ? .9 : .75) * grain);
    D(s.normal += (x.n.x * cT + x.n.y * vec3(0., 1., 0.)) * (skin == 1 ? .25 : skin == 2 ? .35 : .6) * grain;)
  }
  // rain: streaks under sills and edges, and what splashes up from the street
  float streak = smoothstep(.40, .80, run.r * .65 + run.g * .35 + .12 * (mid.a - .5)), wet = clamp((dirt * 1.25 + .05) * (.2 + streak), 0., 1.);
  c *= mix(vec3(1.), vec3(.50, .465, .41), wet * .82);
#ifndef C_PHONE
  if (sfPixel < .06) {
    float near = 1. - smoothstep(.02, .06, sfPixel); vec4 drip = cNoise(vec2(q.x / 4.7, q.y / 97.) + id * .19);
    c *= 1. - .34 * near * smoothstep(.56, .80, drip.r * .6 + drip.a * .4) * smoothstep(.03, .5, dirt + .12 * mid.r);
    if (skin == 0) { float n = abs(cNoise(q / 41. + id * .3).g - .5) * .5; c *= 1. - .30 * near * (1. - smoothstep(.0, .0022 + sfPixel * .035, n)) * smoothstep(.55, .75, mid.g); }
  }
#endif
  float foot = q.y - .15; c *= mix(vec3(1.), vec3(.60, .54, .45), (1. - smoothstep(.0, .9, foot + .45 * (mid.g - .5))) * .6);
  s.albedo = c;
  T(s.heat += .7 * (big.g - .5);)
}

/* what is behind a pane: f 0..1 in the pane, y height over the floor, r four random numbers */
void cGlass(inout Surface s, vec2 f, float y, uint h, int kind, float share) {
  h = cHash(h & 65535u, 5u); vec4 r = cParts(h), t = cParts(cHash(h, 9u));
  vec3 V = normalize(cameraPosition - vWorld); float vn = max(dot(V, vNormal), .08), vy = V.y;
  // looking down one sees the floor of the room next to the window, where some daylight falls
  float deep = max(y, .05) * vn / max(vy, .08);
  vec3 room = vec3(.012, .013, .014) + mix(vec3(.26, .22, .17), vec3(.3, .3, .29), t.x) * .22 * exp(-deep * 1.25);
  float side = dot(V, cT) / vn, u = f.x + side * .12;
  if (kind == 1) room = vec3(.16, .175, .18) * (.9 + .2 * r.x);
  else if (kind == 2) { room *= .8 + .9 * r.x; if (r.y < .3) { float b = 1. - smoothstep(0., .02, .25 + r.z * .7 - (1. - f.y)); room = mix(room, vec3(.42, .41, .38) * (.8 + .2 * cSlats(y, .05)), 1. - b); } }
  else if (kind == 3) room *= 1.6;
  else if (r.w < .62) {
    // curtains, drawn to one or both sides, or a net across it all
    float edge = .12 + .42 * t.y, folds = .82 + .18 * sin(u * 70. + 4. * sin(u * 9.)); folds = mix(folds, .87, smoothstep(.02, .06, sfPixel));
    float drawn = t.z < .35 ? 1. : max(1. - smoothstep(edge - .03, edge + .03, u), t.w < .6 ? smoothstep(1. - edge - .03, 1. - edge + .03, u) : 0.);
    vec3 cloth = mix(vec3(.46, .45, .43), mix(vec3(.4, .31, .22), vec3(.25, .3, .36), t.x), step(.7, r.z)) * folds * (t.z < .35 ? .62 : 1.);
    room = mix(room, cloth, drawn * .85);
  }
  // looking down, a pane mirrors the bright ground and the house across the street
  float across = cNoise(vec2(dot(vWorld, cT) / 31. + r.x, vWorld.y / 23. + r.y)).r; room += vec3(.036, .038, .038) * (.35 + 1.5 * smoothstep(.3, .7, across));
  s.albedo = room; s.ao = 1.; D(s.roughness = .07;) T(s.mirror = .7; s.sunWarm = 1.5; s.heat = -3. + 5. * smoothstep(.78, 1., t.w);)
  // panes are never quite in one plane: each mirrors another piece of the sky
  D(s.normal = normalize(vNormal + (cT * (r.x - .5) + vec3(0., r.y - .5, 0.)) * .025);)
#ifndef SF_HEAT
  if (sfNight > .01) {
    float on = step(r.z, kind == 1 ? .2 : kind == 2 ? .12 : kind == 3 ? .95 : .34);
    vec3 lamp = mix(vec3(1., .66, .34), vec3(.85, .93, 1.), step(.72, t.x));
    s.emission = lamp * on * sfNight * (.0035 + .011 * t.y) * (.35 + .65 * dot(room, vec3(1.6)));
  }
#endif
}

/*
 * A balcony that lies inside the wall: behind the opening over the parapet one sees the floor, the back wall with its door, or a side, and the sun
 * comes in as far as it can. All of it worked out for the pixel; nothing is there but the flat wall.
 */
vec3 cLoggia(vec2 q, vec4 gap, float wide, vec3 paint, vec4 r, vec3 V, out float warm) {
  float deep = 1.45, vn = max(dot(V, vNormal), .1), vy = max(V.y, .03), vx = dot(V, cT);
  float back = deep / vn, ground = q.y / vy, side = (vx > 0. ? q.x - gap.x : gap.z - q.x) / max(abs(vx), 1e-3), t = min(back, min(ground, side));
  vec3 hit = vec3(q.x - vx * t, q.y - vy * t, vn * t), c; float ln = dot(sfSunDir, vNormal), face;
  if (t == ground) { c = vec3(.44, .385, .31); face = sfSunDir.y; }
  else if (t == side) { c = paint; face = abs(dot(sfSunDir, cT)); }
  else {
    c = paint; face = ln; vec4 door = vec4(wide * .5 - 1.15, .05, wide * .5 + 1.15, 2.2);
    float in_ = cBox(hit.xy, door), down = r.x < .45 ? 0. : r.x < .7 ? .4 : 1., shut = cBox(hit.xy, vec4(door.x, mix(door.w, door.y, down), door.zw));
    c = mix(c, vec3(.05, .055, .058), in_); c = mix(c, vec3(.58, .55, .48), shut * step(.01, down));
    c = mix(c, vec3(.6), in_ * cLines(hit.x - door.x, 1.15, .07, cPx.x) * .8);
  }
  // does a ray to the sun leave through the opening?
  float lit = 0.;
  if (ln > .03) { vec2 e = hit.xy + vec2(dot(sfSunDir, cT), sfSunDir.y) * hit.z / ln, o = smoothstep(vec2(-.04), vec2(.04), min(e - gap.xy, gap.zw - e)); lit = o.x * o.y; }
  warm = mix(.35, 1., lit);
  return c * (ln > 0. ? mix(.27, clamp(face / max(ln, .25), .5, 1.5), lit) : .55) * mix(1., .72, hit.z / deep * step(lit, .5));
}

/*
 * One floor of one column of windows on a flat wall, with the depth of the openings worked out for every pixel, so that it looks like the real
 * one next to it (detail.ts). q: metres in the column, hole: the opening, h: number of the flat, wall: metres along the house and over the street.
 */
void cColumn(inout Surface s, vec2 wall, vec2 q, float wide, vec4 hole, int kind, int band, int habits, uint h, uint shopSeed, vec3 paint) {
  const float rise = 3.05;
  vec3 V = normalize(cameraPosition - vWorld); vec4 r = cParts(h);
  if (band > 0) {
    float b = cBox(q, vec4(-9., rise - .24, 99., rise + .5)) + cBox(q, vec4(-9., -.5, 99., .05));
    vec3 trim = band == 1 ? paint * 1.12 : band == 2 ? vec3(.33, .34, .345) : paint * .74;
    s.albedo = mix(s.albedo, trim * (.92 + .16 * cNoise(wall / 9.).r), min(b, 1.)); T(s.heat += .35 * min(b, 1.);)
  }
  if (kind == 12) {
    // a balcony: a light parapet, the shade behind it, the edge of the slab above
    vec4 gapR = vec4(.1, 1.02, wide - .1, 2.84);
    float gap = cBox(q, gapR), slab = cBox(q, vec4(0., -.2, wide, .02)) + cBox(q, vec4(0., 2.85, wide, 3.2)), warm = .5;
    vec3 shadeOf;
    if (r.z < .34) {
      // closed with panes or plastic
      shadeOf = mix(vec3(.085, .095, .10), vec3(.56, .54, .48) * cSlats(wall.y, .046), step(.5, r.w)); shadeOf = mix(shadeOf, vec3(.62), cLines(q.x, 1.05, .07, cPx.x) * .9 + cBox(q, vec4(.1, 1.02, wide - .1, 1.09)));
    } else if (sfPixel < .3) shadeOf = mix(cLoggia(q, gapR, wide, paint, r, V, warm), paint * mix(vec3(.20, .19, .185), vec3(.34, .32, .30), r.y), smoothstep(.2, .3, sfPixel));
    else shadeOf = paint * mix(vec3(.20, .19, .185), vec3(.34, .32, .30), r.y);
    s.albedo = mix(mix(s.albedo, paint * 1.06, min(slab, 1.) * .8), shadeOf, gap); T(s.sunWarm *= mix(1., warm, gap);) s.ao *= 1. - .3 * gap;
    // the cap of the parapet catches the light, the slab above throws a line of shade
    s.albedo *= 1. + .16 * cBox(q, vec4(0., .95, wide, 1.02)) - .3 * cBox(q, vec4(0., 2.76, wide, 2.85)) * (1. - gap);
    D(s.emission = vec3(1., .7, .4) * step(r.w, .32) * gap * sfNight * .006;)
    return;
  }
  if (hole.z <= hole.x) return;
  float mouth = cBox(q, hole);
  if (mouth <= 0.) return;
  if (kind == 9) {
    // open pillars: one looks into the shade under the house
    vec3 dark = mix(vec3(.05, .048, .045), vec3(.13, .125, .115), smoothstep(1.6, .0, q.y));
    s.albedo = mix(s.albedo, dark, mouth); s.ao *= 1. - .7 * mouth; T(s.sunWarm *= 1. - .8 * mouth;) return;
  }
  float deep = kind == 4 || kind == 11 ? .12 : kind == 7 ? .28 : kind == 8 ? .62 : kind == 5 ? .14 : .19;
  float vn = max(dot(V, vNormal), .15), ln = dot(sfSunDir, vNormal);
  vec2 view = vec2(dot(V, cT), V.y) / vn * deep, sun = vec2(dot(sfSunDir, cT), sfSunDir.y) / max(ln, .1) * deep;
  // the back plane as it shows through the opening, and the part of it that the sun reaches past the edges
  vec4 back = cAnd(hole, hole + view.xyxy), lit = ln > 0. ? cAnd(back, hole + (view - sun).xyxy) : vec4(0.);
  float open = cBox(q, back), sunny = mix(.3, 1., open > 0. ? cBox(q, lit) / open : 0.);
  Surface w = s;
  // the sides of the opening and the stone sill, which looks up into the light
  w.albedo = mix(paint * .9, vec3(.52, .49, .43), step(q.y, hole.y + max(view.y, .03)));
  s.albedo = mix(s.albedo, w.albedo, mouth); s.ao *= 1. - .2 * mouth;
  vec4 pane = vec4(back.xy + .05, back.zw - .05);
  float glass = cBox(q, pane), n = hole.z - hole.x > 2.3 ? 3. : hole.z - hole.x > 1. ? 2. : 1.;
  if (kind == 6 || kind == 7) n = max(1., floor((hole.z - hole.x) / 1.25 + .5));
  float bars = cLines(q.x - view.x - hole.x, (hole.z - hole.x) / n, .06, cPx.x) * step(1.5, n);
  s.albedo = mix(s.albedo, vec3(.62, .62, .6) * sunny, open); D(s.roughness = mix(s.roughness, .5, open);)
  glass *= 1. - bars * .9;
  float down = 0.;
  if (kind == 1 || kind == 4 || kind == 11) { float a = r.x; down = a < .4 ? 0. : a < .62 ? .22 + .3 * r.y : a < .75 ? .62 + .25 * r.y : 1.; }
  if (kind == 7 && cParts(cHash(shopSeed, 5u)).y < .22) down = 1.;
  if (kind == 10) down = 1.;
  float shut = down > 0. ? cBox(q, vec4(back.x, mix(back.w, back.y, down), back.zw)) : 0.;
  glass *= 1. - min(1., shut / max(open, 1e-3));
  if (glass > .003) {
    Surface g = s; cGlass(g, (q - hole.xy) / max(hole.zw - hole.xy, vec2(.1)), max(q.y - view.y, .02), h, kind == 2 || kind == 5 ? 1 : kind == 6 || kind == 7 ? 2 : kind == 8 ? 3 : 0, glass);
    s.albedo = mix(s.albedo, g.albedo * mix(.6, 1., sunny), glass); D(s.roughness = mix(s.roughness, g.roughness, glass); s.emission = g.emission * glass; s.normal = normalize(mix(s.normal, g.normal, glass));)
    T(s.mirror = mix(s.mirror, g.mirror, glass); s.sunWarm = mix(s.sunWarm, g.sunWarm, glass); s.heat = mix(s.heat, g.heat, glass);)
  }
  if (shut > 0.) {
    vec4 t = cParts(cHash(h, 21u)); int tone = habits < 16 || t.x * 255. < 139.5 ? (habits >> 2) & 3 : int(t.y * 255. + .5) % 6;
    vec3 cloth = tone == 0 ? vec3(.62, .59, .52) : tone == 1 ? vec3(.55, .50, .41) : tone == 2 ? vec3(.66, .65, .61) : tone == 3 ? vec3(.42, .41, .38) : tone == 4 ? vec3(.17, .11, .07) : vec3(.16, .20, .16);
    vec3 slat = (kind == 7 || kind == 10 ? vec3(.36, .37, .37) : cloth) * cSlats(wall.y, kind == 7 || kind == 10 ? .09 : .046);
    s.albedo = mix(s.albedo, slat * sunny, shut); D(s.roughness = mix(s.roughness, .6, shut);) T(s.mirror = mix(s.mirror, .05, shut); s.sunWarm = mix(s.sunWarm, 5.5 * sunny, shut);)
  }
}

/* A roof: q metres along the house's own axes, edge: 1 at the parapet .. 0 a step away from it. */
void cDeck(inout Surface s, int kind, vec2 q, float edge) {
  float id = float(cSeed & 4095u);
  vec4 big = cNoise(q / 59. + id * .0137), mid = cN(q + id, 23.), small = cN(q + id * 1.7, 9.);
  float fine = 1. - smoothstep(.03, .14, sfPixel), px = sfPixel;
  vec3 c; D(s.roughness = .92;) int skin = L_ROOF_WHITE; float much = .8, rough = .5;
  float wet = smoothstep(.56, .74, mid.r * .6 + big.g * .4), rim = smoothstep(.05, .0, abs(mid.r * .6 + big.g * .4 - .6));
  if (kind == 0) {
    // whitewash over old sheets: worn where people walk and where water stands
    // new paint is nearly white, old paint has gone grey and yellow
    float age = fract(id * .7548); c = mix(mix(vec3(.68, .665, .61), vec3(.38, .355, .29), age * age), vec3(.40, .38, .32), smoothstep(.35, .85, big.r) * (.35 + .6 * age)) * (.82 + .36 * mid.g);
    float strip = floor(q.y / 1.02); c *= .97 + .07 * sfHash(vec2(strip, id));
    c *= 1. - .16 * cLines(q.y, 1.02, .035, px) * (.4 + small.g);
    float bare = smoothstep(.72 - .22 * age, .86 - .22 * age, small.r * .45 + mid.r * .55); c = mix(c, vec3(.27, .26, .22), bare * .75);
  } else if (kind == 1) {
    // sheets of roofing felt with slate grains, a metre wide, each from another roll
    float strip = floor(q.y / 1.0), along = q.x / 9.6 + sfHash(vec2(strip, id * .7)), piece = floor(along);
    c = (fract(id * .618) < .16 ? vec3(.075, .075, .073) : vec3(.31, .30, .25)) * (.84 + .3 * sfHash(vec2(strip, piece) + id)) * (.86 + .28 * mid.g);
    float seam = max(cLines(q.y, 1.0, .05, px), 1. - smoothstep(.0, .03 + px, abs(fract(along) - .0) * 9.6));
    c *= 1. - .38 * seam * (.55 + .6 * small.r);
    skin = L_ROOF_BITUMEN;
    // mended with silver paint
    vec2 cell = q / 6.3 + id * .21; vec4 h = cParts(cHash(uint(int(floor(cell.x)) + 999), uint(int(floor(cell.y)) + 999) + cSeed));
    if (h.x < .35) { vec2 f = fract(cell) * 6.3, m = .5 + h.yz * 3.; cPx = vec2(px); c = mix(c, mix(vec3(.44, .445, .45), vec3(.11), step(.6, h.w)), .8 * cBox(f, vec4(m, m + .5 + h.wy * vec2(2.2, 1.6)))); }
  } else if (kind == 4) {
    // red-brown paint against the rain, bleached and walked off
    c = mix(vec3(.30, .165, .115), vec3(.38, .255, .195), smoothstep(.3, .75, mid.g)) * (.84 + .3 * big.r); float strip = floor(q.y / 1.02); c *= 1. - .16 * cLines(q.y, 1.02, .035, px);
    c = mix(c, vec3(.31, .295, .26), smoothstep(.62, .76, small.r * .5 + mid.r * .5) * .7); c *= .97 + .06 * sfHash(vec2(strip, id));
  } else if (kind == 2) {
    c = vec3(.36, .34, .305) * (.84 + .32 * mid.r);
    skin = L_GRAVEL; much = rough = 1.;
  } else {
    vec2 k = floor(q / .4); c = vec3(.42, .405, .38) * (.9 + .2 * mid.r) * (1. + (sfHash(k + id) - .5) * .14 * (1. - smoothstep(.1, .3, px)));
    c *= 1. - .3 * max(cLines(q.x, .4, .012, px), cLines(q.y, .4, .012, px));
    skin = L_CONCRETE; much = .7; rough = 0.;
  }
  if (fine > 0.) { Tex x = cTex(skin, q); c *= mix(vec3(1.), x.c, much * fine); D(s.normal += (x.n.x * cT + x.n.y * cB) * rough * fine; if (skin == L_GRAVEL) s.ao *= mix(1., x.ao, fine);) }
  // where a puddle has dried there is dust, with a darker rim; dust and leaves gather along the parapet
  c = mix(c, c * vec3(.72, .65, .54), wet * .7); c = mix(c, c * vec3(.62, .51, .38), rim * (.35 + .65 * small.g) * .85);
  c = mix(c, vec3(.27, .235, .185), edge * edge * (.28 + .5 * small.r) * .8);
  s.albedo = c; T(s.sunWarm = 16. - 3.5 * wet;)
}
`

const SURFACE = /* glsl */ `
  int m = int(vMat.x + .5); cSeed = uint(vMat.z + .5) + 256u * uint(vMat.w + .5);
  bool flatTop = vNormal.y > .5;
  cT = flatTop ? vec3(1., 0., 0.) : normalize(vec3(vNormal.z, 0., -vNormal.x)); cB = flatTop ? vec3(0., 0., -1.) : vec3(0., 1., 0.);
  vec2 q = flatTop ? vWorld.xz : vec2(dot(vWorld, cT), vWorld.y);
  cDx = dFdx(q); cDy = dFdy(q); cPx = max(abs(cDx) + abs(cDy), vec2(1e-4));
  vec3 paint = cPaint(vColor.rgb); float dirt = vColor.a;
  bool strip = m == M_FACADE; int code = int(vMat.y + .5);
  if (!strip) { s.ao = vExt.x; T(s.heat = vExt.y * 16.;) }
  if (strip || m == M_PLASTER || m == M_STONE || m == M_CONCRETE || m == M_SHEET) {
    int skin = strip ? code >> 6 : m == M_STONE ? 1 : m == M_CONCRETE ? 2 : m == M_SHEET ? 3 : 0, kind = code & 15, habits = int(vUv.x * .5 + 1e-3);
    // a strip of simple.ts: the opening and all habits come with the corners
    float wide = vColor.a * 8., level = floor(vUv.y + 1e-4); vec2 at = vec2((vUv.x - 2. * float(habits)) * wide, (vUv.y - level) * 3.05); vec4 hole = vExt * vec4(wide, 3.05, wide, 3.05);
    if (strip) { float below = hole.y - at.y, under = step(0., below) * exp(-below * 1.4) * smoothstep(.0, .12, at.x - hole.x + .1) * smoothstep(.0, .12, hole.z - at.x + .1); dirt = (float(habits & 3) + .5) * .25 * (.12 + (kind == 9 || kind == 0 ? 0. : .9 * under)); }
    cWall(s, skin, paint, q, dirt);
    if (strip) cColumn(s, q, at, wide, hole, kind, (code >> 4) & 3, habits, cHash(cSeed, uint(max(level, 0.))), cSeed, paint);
    else if (flatTop) { T(s.sunWarm = 11.;) }
    } else if (m == M_COPING) {
      vec4 n = cNoise(q / 7.); s.albedo = paint * (.88 + .24 * n.r) * mix(vec3(1.), vec3(.66, .62, .56), dirt * smoothstep(.35, .7, n.g)); T(s.sunWarm = 9.;)
      if (sfPixel < .06) { Tex x = cTex(L_CONCRETE, q); s.albedo *= mix(vec3(1.), x.c, .5); }
    } else if (m == M_METAL) { s.albedo = paint * (.93 + .14 * cNoise(q / 3.).r) * (1. - .3 * dirt); D(s.roughness = .45;) T(s.sunWarm = 9.; s.mirror = .15;) }
    else if (m == M_GLASS) {
      // from 4 on a closed balcony in the middle distance: a row of panes or of plastic shutters
      bool row = code >= 4; float pane = floor(vUv.x / 1.1); uint h = row ? cHash(cSeed, uint(int(pane) + 64)) : cSeed;
      cGlass(s, row ? vec2(fract(vUv.x / 1.1), .5) : vExt.zw, row ? 1.4 : max(vUv.y, .02), h, row ? 0 : code, 1.);
      if (row) {
        if (code == 5 && cParts(h).x < .75) { s.albedo = vec3(.6, .58, .51) * cSlats(q.y, .046); D(s.roughness = .6; s.normal = vNormal;) T(s.mirror = .05; s.sunWarm = 7.;) }
        float bar = cLines(vUv.x, 1.1, .07, cPx.x); s.albedo = mix(s.albedo, vec3(.66), bar); D(s.roughness = mix(s.roughness, .5, bar);)
      }
      s.ao = 1.;
    } else if (m == M_SHUTTER) {
      bool gate = code == 1; float step = gate ? .09 : .046, f = fract(q.y / step), fine = 1. - smoothstep(.22, .5, cPx.y / step);
      s.albedo = paint * cSlats(q.y, step) * (.9 + .2 * cNoise(q / 5.).r) * (1. - .35 * dirt * cNoise(vec2(q.x / 3., q.y / 40.)).g);
      D(s.normal = normalize(vNormal + vec3(0., 1., 0.) * (f - .5) * .5 * fine); s.roughness = .55;) T(s.sunWarm = gate ? 9. : 5.5;)
    } else if (m == M_LOUVER) {
      s.albedo = paint * (.88 + .2 * cNoise(q / 3.).r) * (1. - .3 * dirt); D(s.roughness = .6;)
      if (code == 1) { float gap = 1. - cLines(q.y + .02, .22, .1, cPx.y); s.albedo *= mix(1., .22, gap); s.ao *= 1. - .5 * gap; T(s.heat += 1.5 * gap;) }
    } else if (m == M_DECK) {
      cT = vec3(1., 0., 0.); cB = vec3(0., 0., -1.); cDx = dFdx(vUv); cDy = dFdy(vUv);
      int surface = code; float sections = floor(vExt.w * 8. + .5);
      if (sections > 1.5) {
        // every staircase has had its own piece of the roof done, in another year and with another paint
        float k = floor((vUv.x / (vExt.z * 128.) + .5) * sections); cSeed = cHash(cSeed, uint(max(k, 0.)) + 31u) & 65535u; vec4 h = cParts(cHash(cSeed, 3u));
        if (h.x < .55) surface = h.y < .56 ? 0 : h.y < .80 ? 1 : h.y < .88 ? 4 : h.y < .94 ? 2 : 3;
      }
      cDeck(s, surface, vUv, dirt);
      s.ao = min(s.ao, vExt.x);
    } else if (m == M_TILES) {
      vec2 u = vUv; cDx = dFdx(u); cDy = dFdy(u); vec4 n = cN(u + float(cSeed & 1023u), 13.), o = cNoise(u / 31. + float(cSeed & 63u) * .1);
      float fine = 1. - smoothstep(.05, .16, sfPixel), age = sfHash(vec2(float(cSeed & 4095u), 3.));
      // clay pantiles: rows of 33 cm, waves of 21 cm
      float row = u.y / .33, wave = sin(u.x / .21 * 6.2832), lap = fract(row); vec2 tile = vec2(floor(u.x / .21), floor(row)); float t = sfHash(tile), v = sfHash(tile.yx + 5.);
      s.albedo = paint * (.74 + .46 * n.r) * mix(vec3(1.), vec3(.74, .72, .69), age * .8);
      // one slope has been laid again, the other has gone dark; lichen in soft patches
      s.albedo *= mix(1., .80, step(.5, fract(age * 7. + dot(vNormal.xz, vec2(.31, .77))))) * mix(vec3(1.), vec3(1.10, .98, .86), smoothstep(.55, .75, o.r));
      s.albedo = mix(s.albedo, mix(vec3(.17, .15, .115), vec3(.33, .31, .24), age), smoothstep(.46, .80, o.g * .45 + n.g * .55) * (.30 + .60 * age));
      s.albedo *= 1. + fine * ((t - .5) * .42 - .20 * step(.93, v) + .16 * step(v, .05));
      T(s.sunWarm = 13.;)
      if (code == 0) {
        s.albedo *= 1. + fine * (wave * .10 - .40 * smoothstep(.80, 1., lap));
        D(s.normal = normalize(vNormal + normalize(cross(vec3(0., 1., 0.), vNormal)) * cos(u.x / .21 * 6.2832) * .75 * fine);)
        if (sfPixel < .05) { Tex x = cTex(L_ROOF_TILES, u); s.albedo *= mix(vec3(1.), x.c, .4); }
      }
    } else if (m == M_AC) {
      s.albedo = paint * (1. - .25 * dirt); D(s.roughness = .5;) T(s.sunWarm = 7.;)
      if (code == 1) {
        // the fan behind its grille
        vec2 c = (vExt.zw - vec2(.40, .5)) * vec2(.8, .56); float d = length(c), px = max(sfPixel, .001), hole = 1. - smoothstep(.215 - px, .215 + px, d), k = 1. - smoothstep(.01, .03, px);
        float ring = .5 + .5 * sin(d * 190.), blade = .5 + .5 * sin(atan(c.y, c.x) * 5. + d * 14.);
        s.albedo *= mix(1., mix(.32, .10 + .42 * ring * ring + .12 * blade, k), hole); T(s.heat *= mix(.7, 1.15, hole);)
      }
    } else if (m == M_FLOOR) {
      vec2 k = floor(q / .33); s.albedo = paint * (.94 + .1 * sfHash(k)) * (1. - .22 * max(cLines(q.x, .33, .006, sfPixel), cLines(q.y, .33, .006, sfPixel))); D(s.roughness = .4;) T(s.sunWarm = 9.;)
    } else if (m == M_PLANT) { s.albedo = paint * mix(.5 + .8 * sfNoise(vWorld * 14.), .9, smoothstep(.05, .2, sfPixel)) * (.75 + .5 * cNoise(q / 9.).r); T(s.heat = -1.; s.sunWarm = 1.;) D(s.translucency = .2;) }
    else if (m == M_CLOTH) { s.albedo = paint * (.85 + .3 * cNoise(q / 1.3).r); D(s.roughness = 1.; s.translucency = .15;) T(s.sunWarm = 6.;) }
    else if (m == M_AWNING) {
      float stripe = code == 1 ? cLines(vUv.x, .5, .25, sfPixel) : 0.;
      s.albedo = mix(paint, vec3(.66, .64, .6), stripe) * (.84 + .3 * cNoise(q / 6.).g); D(s.translucency = .25;) T(s.sunWarm = 11.;)
    } else if (m == M_SIGN) {
      // block letters that belong to no alphabet and no shop: a bar on top, a stem at the right, more by chance
      vec4 r = cParts(cHash(cSeed, 17u)); float n = 4. + floor(r.x * 6.), px = sfPixel; vec2 at = vec2((vExt.z - .5) * 4. + .5 * n * .27, (vExt.w - .5) * .55 + .16) / vec2(.27, .32), k = fract(at); float cell = floor(at.x);
      uint bits = cHash(cSeed, uint(max(cell, 0.)) + 40u); vec2 e = vec2(px / .27, px / .32);
      float top = smoothstep(.74 - e.y, .74 + e.y, k.y), right = smoothstep(.60 - e.x, .60 + e.x, k.x), left = 1. - smoothstep(.16 - e.x, .16 + e.x, k.x), low = 1. - smoothstep(.20 - e.y, .20 + e.y, k.y);
      float ink = max(max(top, right), max((bits & 1u) > 0u ? left * step(k.y, (bits & 8u) > 0u ? .55 : 1.) : 0., (bits & 6u) == 2u ? low : 0.)) * step(k.x, .82) * step(.0, at.x) * step(at.x, n) * step(0., at.y) * step(at.y, 1.);
      ink = mix(ink, .3 * step(abs(at.x - n * .5), n * .5) * step(abs(at.y - .5), .5), smoothstep(.05, .12, px));
      vec3 letter = luminance3(paint) > .3 ? (r.y < .5 ? vec3(.32, .03, .025) : vec3(.03, .05, .16)) : r.y < .7 ? vec3(.74, .73, .69) : vec3(.70, .52, .10);
      s.albedo = mix(paint * (.9 + .16 * cNoise(q / 4.).r), letter, ink); D(s.roughness = .4; s.emission = s.albedo * sfNight * .02 * step(r.z, .45);) T(s.sunWarm = 9.;)
    }
    else if (m == M_RAIL) {
      s.albedo = paint * .62; D(s.roughness = .12;) T(s.mirror = .5;)
      if (code == 1) { float b = cLines(q.y, .13, .045, cPx.y); s.albedo = mix(vec3(.06), paint, b); D(s.roughness = .6;) T(s.mirror = .05;) }
    } else if (m == M_DOOR) { s.albedo = paint * (.9 + .15 * cNoise(q / 2.).r); D(s.roughness = .5;) }
    else if (m == M_WOOD) { s.albedo = paint * (.75 + .5 * cNoise(vec2(q.x / 7., q.y / .8)).r); }
    else if (m == M_VOID) { s.albedo = paint * .12; T(s.sunWarm = 1.;) }
    else if (m == M_PANEL) {
      // dark glass in an aluminium frame, pipes behind it; two plates side by side
      vec2 f = vExt.zw, z = vec2(code == 1 ? 2. : 1.9, 1.85); f.x = fract(f.x * 2.); z.x *= .5; vec2 e = min(f, 1. - f) * z; float px = sfPixel, rim = 1. - smoothstep(.035 - px * .5, .035 + px * .5, min(e.x, e.y));
      float tubes = cLines(f.x * z.x, .115, .022, px); float r = sfHash(vec2(float(cSeed & 255u), 7.));
      s.albedo = mix(mix(vec3(.022, .026, .036), vec3(.035, .05, .085), r) * (1. + .8 * tubes) + .010 * cNoise(q / 5.).r, vec3(.45, .46, .46), rim);
      D(s.roughness = mix(.16, .45, rim);) T(s.mirror = mix(.16, .1, rim); s.sunWarm = 9.; s.heat = 1.5;)
    }
    else if (m == M_POOL) { s.albedo = vec3(.12, .42, .5); D(s.roughness = .06;) T(s.mirror = .4; s.sunWarm = 1.; s.heat = -2.;) }
`

export function wallMaterial(uniforms: Record<string, THREE.IUniform>, phone: boolean): ReturnType<typeof surfaceMaterial> {
  return surfaceMaterial({
    name: 'houses', uniforms, world: true, ...(phone ? { defines: { C_PHONE: 1, C_FLAT: 1 } } : {}),
    vertexHead: 'attribute vec4 aSpot, aMat, aExt; flat varying vec4 vMat; varying vec4 vExt;',
    vertex: `vMat = aMat; vExt = aExt;${UNPACK}`,
    // cT and cB: the directions of the wall's two axes; declared first, the functions above use them
    fragmentHead: `vec3 cT, cB;\n${HEAD}`,
    surface: SURFACE,
  })
}
