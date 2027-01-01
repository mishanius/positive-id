/**
 * Draws up to 512 people who all move, with everything they carry, in one call and with one shader (and one more for their shadows).
 *
 * Every body, at three levels of detail, and every thing is cut into triangle strips of 64 corners that all have the same pattern
 * (tools/people/strips.py). One instance is "strip number and person", so any mixture is one instanced call. The corners come from a table
 * of whole numbers, the movements from another one with a row for each kept moment (tools/people/moves.py), and everything about a person
 * (place, moment, colours, what is carried) is one row of a small table that goes to the graphics chip once a frame. All files are what the
 * chip reads: nothing is worked out while loading. The tables are flat pictures like light and shadow (surface.ts): each other kind of
 * texture makes a shader slow to build.
 */
import * as THREE from 'three'
import { CARRIED, CLIPS, isWeapon, type CrowdState, type PeopleData } from '../../contracts.ts'
import { blocksWork, loadBlocks } from '../../load/blocks.ts'
import { checks, shows } from '../../sim/shows.ts'
import { needed, shared, surfaceMaterial } from '../surface.ts'
import { clothes, type Wardrobe } from './clothes.ts'
import { movementOf, type Shown } from './movement.ts'

const PEOPLE = 512, ITEMS = 12288
const SHOWN: Shown[] = [...CARRIED, 'phone', 'longBagOpen']
/** the rifle under a coat is a short one */
const SHORT = 0.72, CHECK = CLIPS.indexOf('check'), COAT = CARRIED.indexOf('rifleCoat')
/** texels in the row of one person: place, size (below 0: mirrored); turn, picture, metres a pixel; moment, head; last moment; upper, lower, hair, shoes, thing (colours); place and turn of the thing */
const TEXELS = 11
/** corners in one row of their table, four texels each: every chip has pictures of 2,048 */
const CORNERS = 512
/** seconds in which one movement melts into the next: legs are quick, folded arms are not */
const FADE = 0.28, HALT = 0.4, SETTLE = 0.75
/** how far a head turns to see something, in radians, where it is not 0.9: who talks looks at the other one */
const GLANCE: Record<string, number> = { run: 0.2, walkOld: 0.5, talk: 0.3, talkHands: 0.3, listen: 0.15, fall: 0, lie: 0, enterCar: 0, leaveCar: 0 }
/** height in real pixels from which a person gets the full and the middle mesh */
const FINE = 80, MIDDLE = 24
/** triangles for all people in one picture */
const BUDGET = { phone: 120_000, computer: 450_000 }

/** first strip and number of strips */
type Strips = [first: number, count: number]

/** `back`: the same pictures from the end to the beginning */
interface Move { start: number; frames: number; loop: boolean; back?: boolean; speed: number; keys: { f?: number[]; m: number[] }; rows: { f?: number; m: number } }

/** people.json holds a little more than the contract asks for */
interface Data extends PeopleData {
  /**
   * All movements, those of the contract first. `frames` over `fps` is how long one lasts; stored are only the pictures in `keys`, for women
   * from row `f` on, for men from row `m`. Women have no movements with weapons.
   */
  clips: Record<string, Move> & PeopleData['clips']
  /** `things`: the strips from this one on are carried things */
  bodies: { file: string; strip: number; width: number; height: number; things: number }
  /** the points about which the bones turn, in the rest pose, x y z for each bone */
  joints: { f: number[]; m: number[] }
  /** the box in which joints lie: lowest corner, size */
  box: number[]
  avatars: (PeopleData['avatars'][number] & {
    levels: [Strips, Strips, Strips]
    /** red: no cloth (skin, hair, shoes), green: lower garment (or a hole between hairs), blue: bare skin */
    mask: string
    /** the slope of the folds to the right (left half) and down (right half) */
    relief: string
    wardrobe: Wardrobe
    /** wears a chest rig: only drawn with a weapon in the hands, or he would give himself away */
    rig: boolean
  })[]
  carried: Partial<Record<Shown, { file: string; strips: Strips; socket: 'handR' | 'handL' | 'back'; pose: Record<string, number[]> }>>
}

const VARYINGS = 'varying vec3 vUpper, vLower, vRest; varying vec4 vWarm, vOwn; varying vec2 vCut;'
const HEAD = /* glsl */ `
${VARYINGS}
attribute float item;
uniform highp sampler2D tCorner, tMove, tWho;
uniform vec3 uJoint[54], uBox[2];
uniform float uThings;
int whoOf() { return int(item + .5) % ${PEOPLE}; }
int stripOf() { return int(item + .5) / ${PEOPLE}; }
/* four bytes are one whole number of 32 bits, exactly */
uint whole(vec4 bytes) { uvec4 b = uvec4(bytes * 255. + .5); return b.x | b.y << 8 | b.z << 16 | b.w << 24; }
uvec4 corner() {
  int k = stripOf() * 64 + int(position.x + .5), x = k % ${CORNERS} * 4, y = k / ${CORNERS};
  return uvec4(whole(texelFetch(tCorner, ivec2(x, y), 0)), whole(texelFetch(tCorner, ivec2(x + 1, y), 0)), whole(texelFetch(tCorner, ivec2(x + 2, y), 0)), whole(texelFetch(tCorner, ivec2(x + 3, y), 0)));
}
vec3 placeOf(uvec4 c, float floor) { return vec3(c.x & 65535u, c.x >> 16, c.y & 65535u) * (2.5 / 65535.) - vec3(1.25, floor, 1.25); }
vec3 facingOf(uvec4 c) {
  vec2 e = vec2((c.y >> 16) & 255u, c.y >> 24) / 127.5 - 1.;
  vec3 n = vec3(e, 1. - abs(e.x) - abs(e.y)); float t = max(-n.z, 0.);
  n.xy += vec2(n.x >= 0. ? -t : t, n.y >= 0. ? -t : t); return normalize(n);
}
vec4 about(int k) { return texelFetch(tWho, ivec2(k, whoOf()), 0); }
vec3 spin(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
/* one bone in one kept moment: its turn since the rest pose (the largest of the four numbers is left out) and the place of its joint */
void moment(int b, float row, out vec4 q, out vec3 p) {
  int y = int(row + .5);
  uvec2 w = uvec2(whole(texelFetch(tMove, ivec2(b * 2, y), 0)), whole(texelFetch(tMove, ivec2(b * 2 + 1, y), 0)));
  vec3 c = (vec3((w.x >> 20) & 1023u, (w.x >> 10) & 1023u, w.x & 1023u) / 1023. - .5) * 1.41421356;
  float d = sqrt(max(1. - dot(c, c), 0.));
  uint big = w.x >> 30;
  q = big == 0u ? vec4(d, c) : big == 1u ? vec4(c.x, d, c.yz) : big == 2u ? vec4(c.xy, d, c.z) : vec4(c, d);
  p = vec3(w.y >> 22, (w.y >> 11) & 2047u, w.y & 2047u) / vec3(1023., 2047., 2047.) * uBox[1] + uBox[0];
}
void towards(inout vec4 q, inout vec3 p, vec4 r, vec3 s, float share) { q = normalize(mix(q, dot(q, r) < 0. ? -r : r, share)); p = mix(p, s, share); }
/* between two moments, and between two movements while they change */
void bone(int b, vec4 when, vec4 before, out vec4 q, out vec3 p) {
  vec4 r; vec3 s;
  moment(b, when.x, q, p);
  if (when.z > 0.) { moment(b, when.y, r, s); towards(q, p, r, s, when.z); }
  if (before.w > 0.) {
    vec4 u; vec3 v;
    moment(b, before.x, r, s); moment(b, before.y, u, v); towards(r, s, u, v, before.z);
    towards(q, p, r, s, before.w);
  }
  // neck and head look round on their own: a recording does not know what there is to see
  if (when.w != 0. && (b == 4 || b == 5)) {
    float a = when.w * (b == 5 ? .5 : .2), i = sin(a), k = cos(a);
    q = vec4(k * q.x + i * q.z, k * q.y + i * q.w, k * q.z - i * q.x, k * q.w - i * q.y);
  }
}
/* in the mirror left is right: bones 6 to 14 and 15 to 23 */
int twin(int b) { return b < 6 || b > 23 ? b : b < 15 ? b + 9 : b - 9; }
`

const VERTEX = /* glsl */ `
uvec4 c = corner();
vec4 place = about(0), turn = about(1), when = about(2), before = about(3), colour = about(8), q;
vec3 p, x, n = facingOf(c);
float side = sign(place.w); place.w = abs(place.w);
// a person of three pixels would fade into the pavement: a little wider and darker it stays a small dark figure
float tiny = clamp((7. - 1.75 / turn.w) / 5., 0., 1.);
if (float(stripOf()) < uThings) {
  vec4 upper = about(4), lower = about(5), hair = about(6), shoe = about(7);
  vec3 weight = vec3((c.w >> 15) & 255u, (c.w >> 23) & 255u, 0.) / 255.; weight.z = max(1. - weight.x - weight.y, 0.);
  ivec3 bones = ivec3(c.w & 31u, (c.w >> 5) & 31u, (c.w >> 10) & 31u);
  float trunk = dot(weight, vec3(lessThan(bones, ivec3(5)))), wide = dot(weight, vec3(lessThan(bones, ivec3(4))));
  x = vRest = placeOf(c, .25);
  // some are heavier: the trunk grows along its own surface
  x += n * shoe.a * wide * smoothstep(1.5, 1.35, x.y);
  vUv = vec2(c.z & 65535u, c.z >> 16) / 65535.;
  // the lower right corner of the picture belongs to worn things. 0: the hat stays at home, 1: a man wears it, 3: a woman, 2: a chest rig, always there
  float worn = floor(turn.z / 32. + .001), brow = worn > 2.5 ? 1.65 : 1.718;
  bool gear = vUv.x > .6885 && vUv.y > .658;
  if (gear) { if (worn < .5) x = vec3(0., brow, 0.); }
  else if (worn != 0. && worn != 2. && x.y > brow - .01) x = mix(vec3(0., brow - .01, .004), x, .84); // a hat presses the hair down
  P = vec3(0.); N = vec3(0.);
  // a mirrored person: the mirror image of this body in the movement, and then the mirror image of that
  x.x *= side; n.x *= side;
  for (int i = 0; i < 3; i++) {
    if (weight[i] < .006) break;
    int b = side < 0. ? twin(bones[i]) : bones[i];
    bone(b, when, before, q, p);
    P += weight[i] * (spin(q, x - uJoint[b + int(lower.a + .5)]) + p); N += weight[i] * spin(q, n);
  }
  P *= vec3(place.w, place.w, 1.);
  vUpper = gear && worn != 2. ? colour.rgb : upper.rgb; vLower = lower.rgb;
  vWarm = vec4(trunk, upper.a, 1. - .45 * tiny, turn.z - 32. * worn);
  float pattern = floor(hair.a * .5 + .001);
  vOwn = vec4(vRest.y > .5 ? hair.rgb : shoe.rgb, hair.a - 2. * pattern);
  vCut = vec2(gear ? 0. : pattern, fract(shoe.r * 91.7 + upper.g * 57.3));
} else {
  vec4 at = about(9), how = about(10);
  // a thing for both hands says which corner belongs to the other one, or to the back
  bone(int(at.w + .5) + int((c.w >> 16) & 3u), when, before, q, p);
  n = spin(how, n);
  vRest = placeOf(c, 1.25);
  // weapons are drawn a little larger when the person is small, and true to size close by; and a barrel is half a pixel wide when a person is
  // 45 pixels tall: every part swells by a share of a pixel, so the outline stays readable. Not while it is hidden
  float kind = floor(colour.a), open = kind > 2.5 ? before.w : 1.;
  x = spin(how, vRest * fract(colour.a)* 2.) + at.xyz + n * min(turn.w * .42, .02) * open;
  P = spin(q, x) + p * vec3(place.w, place.w, 1.); N = spin(q, n) * side; // its triangles are turned inside out in the mirror
  vec3 paint = vec3(c.z & 255u, (c.z >> 8) & 255u, (c.z >> 16) & 255u) / 255.;
  vUpper = paint * paint * mix(vec3(1.), colour.rgb * 1.8, float(c.z >> 24) / 255.);
  // steel stays cold: a dark line on a warm body. Cloth, wood and plastic get as hot in the sun as the street; what is on the back lies
  // between ground and body, so its outline melts into neither
  // in an open bag the rifle is steel too, and the foam under it is warm from his back
  uint other = c.w >> 8 & 255u; if (kind > 2.5 || other > 127u) kind = 0.;
  vOwn = vec4(float(c.w & 255u) / 255., 0., kind < .5 ? 1.2 : kind < 1.5 ? 4.5 : 13., kind < .5 ? 0. : other > 0u ? 8.5 : 2.6);
  vLower = vec3(0.); vWarm = vec4(0.); vCut = vec2(-1., 0.);
}
P.x *= side; N.x *= side;
P.xz *= 1. + .9 * tiny;
// taller people do not take longer steps than the simulation thinks: size leaves the way ahead alone, so feet do not slide
P = vec3(P.x * turn.x + P.z * turn.y, P.y, P.z * turn.x - P.x * turn.y) + place.xyz;
N = vec3(N.x * turn.x + N.z * turn.y, N.y, N.z * turn.x - N.x * turn.y);
`

const BODY_SURFACE = /* glsl */ `
// far away the parts of the picture would run into each other: stop at a level where they do not
vec2 fine = vec2(textureSize(tColour, 0).xy);
float level = min(log2(max(length(dFdx(vUv) * fine), length(dFdy(vUv) * fine)) + 1e-6), log2(fine.x) - 6.);
vec3 at = vec3(vUv, floor(vWarm.w + .5)), m = textureLod(tMask, at, level - 1.).rgb;
s.alpha = 1. - m.r * m.g * (1. - m.b);
vec3 c = textureLod(tColour, at, level).rgb, upper = vUpper, lower = vLower, plain = vOwn.rgb;
float own = m.r, skin = m.b;
#ifndef SF_HEAT
if (level < 3.) { // folds that the mesh does not have; the frame of the picture on the body comes from how it lies on the screen
  vec2 slope = (textureLod(tRelief, at, level + log2(float(textureSize(tRelief, 0).x) / fine.x)).SLOPE * 2. - 1.) * 1.7;
  vec3 dx = dFdx(vWorld), dy = dFdy(vWorld), e = cross(dy, vNormal), f = cross(vNormal, dx);
  vec2 ux = dFdx(vUv), uy = dFdy(vUv);
  vec3 right = e * ux.x + f * uy.x, down = e * ux.y + f * uy.y;
  float k = inversesqrt(max(max(dot(right, right), dot(down, down)), 1e-20));
  s.normal = normalize(vNormal + (right * slope.x + down * slope.y) * k);
}
// worn cloth is never one even colour: bleached on the shoulders, dusty at the hems, uneven everywhere
float worn = sfNoise(vRest * 6.3 + vCut.y * 31.) - .5;
upper *= (1. + .16 * worn) * mix(.93, 1.08, smoothstep(1.05, 1.5, vRest.y));
lower = mix(lower, vec3(.3, .26, .2), .12 * smoothstep(.5, .1, vRest.y)) * (1. + .2 * worn);
if (vCut.x > .5 && sfPixel < .05) { // stripes and checks run round trunk and sleeves, a print sits on the chest
  bool sleeve = abs(vRest.x) > .2;
  float wide = mix(.028, .075, vCut.y), edge = sfPixel / wide + .06, clear = smoothstep(.05, .02, sfPixel);
  vec2 run = (sleeve ? vec2(abs(vRest.x) * .707 + (1.43 - vRest.y) * .707, atan(vRest.z, vRest.y - 1.63 + abs(vRest.x)) * .06) : vec2(vRest.y, atan(vRest.x, vRest.z) * .17)) / wide;
  vec2 band = smoothstep(.5 + edge, .5 - edge, abs(fract(run) - .5) * 2.);
  vec3 other = dot(vUpper, vec3(.33)) > .22 ? vUpper * vec3(.3, .33, .42) : vUpper * 1.6 + .16;
  if (vCut.x < 1.5) upper = mix(upper, other, band.x * clear * .85);
  else if (vCut.x < 2.5) upper = mix(upper, other, (band.x + band.y) * .42 * clear);
  else if (!sleeve && vRest.z > 0.) { vec2 d = (vRest.xy - vec2(0., 1.27)) / vec2(.095, .075); upper = mix(upper, other, .7 * smoothstep(1.1, .8, length(d) + .5 * (sfNoise(vRest * 38.) - .5)) * clear); }
}
// hair runs down from the crown in strands, light and dark, and they break up its shine
vec2 head = vRest.xz - vec2(0., .01);
if (own > .5 && vRest.y > 1.2 && sfPixel < .04) {
  float turn = atan(head.x, head.y), fall = vRest.y * 6. - length(head) * 5.;
  float strand = .6 * sfNoise(vec2(turn * 7., fall)) + .4 * sfNoise(vec2(turn * 19. + 5., fall * 1.7)) - .5;
  float clear = smoothstep(.04, .012, sfPixel);
  plain *= 1. + 1.5 * strand * clear;
  s.normal = normalize(s.normal + vec3(head.y, 0., -head.x) / max(length(head), .02) * strand * .9 * clear * (1. - skin));
}
s.roughness = mix(.88, mix(.58, .56, skin), own);
#endif
// darker skin is redder in its shade than a plain grey filter would make it
s.albedo = mix(c * 2.5 * mix(mix(upper, lower, m.g), plain, own), c * pow(vec3(vOwn.w), vec3(.8, 1., 1.15)), skin) * vWarm.z;
#ifdef SF_HEAT
// face and hands are hottest, then hair and the trunk; sleeves and trousers hang away from the body
float loose = sfNoise(vRest * 11.) - .5;
float dressed = mix(4., 7., vWarm.x) + 2.2 * loose;
float bare = mix(vRest.y > .4 ? 7. : 3.5, 13., skin) + .8 * loose;
s.heat = max(mix(dressed, bare, own) + vWarm.y, 0.);
s.sunWarm = mix(3., 1.5, skin);
#endif
`

const THING_SURFACE = /* glsl */ `
s.albedo = vUpper;
#ifndef SF_HEAT
// used things: rubbed, scratched, a little dirty; along their length the marks are longer
float marks = sfNoise(vRest * vec3(60., 60., 14.)) * .6 + sfNoise(vRest * vec3(170., 170., 50.)) * .4 - .5;
s.albedo *= 1. + .75 * marks * smoothstep(.04, .012, sfPixel);
s.roughness = clamp(vOwn.x - .25 * marks, .2, .95);
#endif
#ifdef SF_HEAT
s.sunWarm = vOwn.z;
s.heat = vOwn.w + .7 * (sfNoise(vRest * 9.) - .5);
#endif
`

export interface CrowdOptions {
  phone?: boolean
  /** the chip reads finished ASTC pictures (blocksWork); left out: it is asked here */
  blocks?: boolean
}

export class Crowd {
  readonly object = new THREE.Group()
  /** strips drawn in the last picture, 62 triangles each */
  drawn = 0
  private readonly list = new Float32Array(ITEMS)
  private readonly items = new THREE.InstancedBufferAttribute(this.list, 1).setUsage(THREE.DynamicDrawUsage)
  private readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>
  private readonly who = new Float32Array(PEOPLE * TEXELS * 4)
  private readonly tWho = table(this.who, TEXELS)
  private readonly phone: boolean
  private readonly blocks: boolean
  private readonly uniforms: Record<'tCorner' | 'tMove' | 'tWho' | 'tColour' | 'tMask' | 'tRelief' | 'uJoint' | 'uBox' | 'uThings', THREE.IUniform>
  private data: Data | null = null
  /** the movements by number, those of the contract first; `still`: on the spot and without an end */
  private loops = new Uint8Array(0); private frames = new Int32Array(0); private still = new Uint8Array(0); private back = new Uint8Array(0); private glance = new Float32Array(0)
  /** for women and men: the kept moments, which of them comes before each picture, and the first row */
  private keys: number[][] = []; private stretch: Uint8Array[] = []; private rows = new Int32Array(0)
  /** first strip and number of strips: 3 levels a person, one a thing */
  private levels = new Int32Array(0); private readonly loads = new Int32Array(SHOWN.length * 2)
  /** for every pair of clip and thing: the movement, the one in which a hidden rifle is seen, its share of the speed, the thing that is shown */
  private readonly instead = new Uint8Array(CLIPS.length * CARRIED.length); private readonly out = new Int16Array(CLIPS.length * CARRIED.length).fill(-1); private readonly pace = new Float32Array(CLIPS.length * CARRIED.length); private readonly shown = new Uint8Array(CLIPS.length * CARRIED.length)
  /** place and turn of every thing in every movement: 7 numbers each; and the bone it hangs on */
  private pose = new Float32Array(0); private readonly socket = new Float32Array(SHOWN.length)
  // what was drawn last (two rows, the share between them), to melt movements into each other and to let the dead grow cold
  private readonly lastClip = new Int16Array(PEOPLE).fill(-1); private readonly last = new Float32Array(PEOPLE * 3)
  private readonly fadeFrom = new Float32Array(PEOPLE * 3); private readonly fadeStart = new Float64Array(PEOPLE).fill(-1e9); private readonly fadeTime = new Float32Array(PEOPLE)
  /** where the head looks, and where it is going to look */
  private readonly gaze = new Float32Array(PEOPLE * 2); private then = 0
  private readonly lastX = new Float32Array(PEOPLE); private readonly lastZ = new Float32Array(PEOPLE)
  private readonly dressed = new Float64Array(PEOPLE).fill(-1); private readonly died = new Float64Array(PEOPLE).fill(Infinity)
  private readonly tall = new Float32Array(PEOPLE); private readonly look = new Uint8Array(PEOPLE); private readonly body = new Uint8Array(PEOPLE)
  /** men who look like everybody else and take the place of a man with a rig when he has no weapon */
  private plain: number[] = []

  /** The mesh and its two shaders exist at once, so they can be built while the files are on their way; `fill` brings the people. */
  constructor(options: CrowdOptions = {}) {
    this.phone = options.phone ?? false
    this.blocks = options.blocks ?? askChip()
    this.uniforms = {
      tCorner: { value: null }, tMove: { value: null }, tWho: { value: this.tWho }, tColour: { value: null }, tMask: { value: null }, tRelief: { value: null },
      uJoint: { value: new Float32Array(162) }, uBox: { value: new Float32Array(6) }, uThings: { value: 0 },
    }
    const m = surfaceMaterial({
      name: 'people', world: true, doubleSided: true, cutout: 0.5, uniforms: this.uniforms, defines: { SLOPE: this.blocks ? 'ra' : 'rg' }, vertexHead: HEAD, vertex: VERTEX,
      fragmentHead: `uniform highp sampler2DArray tColour, tMask, tRelief; ${VARYINGS}`, surface: `if (vCut.x < -.5) {${THING_SURFACE}} else {${BODY_SURFACE}}`,
    })
    const g = new THREE.InstancedBufferGeometry(), index: number[] = [], slot = new Float32Array(64 * 3)
    // the pattern of a strip: every corner makes a triangle with the two before it, turned the right way round
    for (let i = 0; i < 62; i++) index.push(i + (i & 1), i + 1 - (i & 1), i + 2)
    for (let i = 0; i < 64; i++) slot[i * 3] = i
    g.setIndex(index); g.setAttribute('position', new THREE.BufferAttribute(slot, 3)); g.setAttribute('item', this.items); g.instanceCount = 0
    this.mesh = new THREE.Mesh(g, m.material)
    this.mesh.customDepthMaterial = m.depth; this.mesh.castShadow = true; this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.matrixAutoUpdate = false
    this.object.add(this.mesh)
  }

  private static ready: Crowd | null = null
  /** before any file is here: makes both materials, so that their shaders are built while the files are on their way; `load` takes them */
  static early(options: CrowdOptions = {}): void { Crowd.ready = new Crowd(options) }

  /** `base`: the folder in which `people/` lies, with its last slash */
  static async load(base: string, options: CrowdOptions = {}): Promise<Crowd> {
    const crowd = Crowd.ready ?? new Crowd(options)
    Crowd.ready = null
    await crowd.fill(base)
    return crowd
  }

  async fill(base: string): Promise<void> {
    const at = `${base}people/`, u = this.uniforms, data = (await ok(`${at}people.json`).then((r) => r.json())) as Data, { texture: t, bodies: b, avatars } = data
    const bin = (file: string) => ok(at + file).then((r) => r.arrayBuffer()).then((a) => new Uint8Array(a))
    const [move, corners, colour, mask, relief] = await Promise.all([
      bin(t.file), bin(b.file),
      ...(this.blocks
        ? ['colour.bin', 'mask.bin', 'relief.bin'].map((f) => loadBlocks(at + f, { wrap: THREE.ClampToEdgeWrapping, anisotropy: 4 }))
        : [layers(avatars.map((a) => at + a.texture), this.phone ? 512 : 1024, 'colour'), layers(avatars.map((a) => at + a.mask), this.phone ? 256 : 512, 'mask'), layers(avatars.map((a) => at + a.relief), 512, 'relief')]),
    ])
    u.tMove.value = table(move, t.width * 2); u.tCorner.value = table(corners, CORNERS * 4)
    u.tColour.value = colour; u.tMask.value = mask; u.tRelief.value = relief
    u.uJoint.value = Float32Array.from([...data.joints.f, ...data.joints.m]); u.uBox.value = Float32Array.from(data.box); u.uThings.value = b.things

    const names = Object.keys(data.clips), clips = Object.values<Move>(data.clips)
    this.loops = Uint8Array.from(clips, (c) => +c.loop); this.frames = Int32Array.from(clips, (c) => c.frames)
    this.back = Uint8Array.from(clips, (c) => +!!c.back); this.still = Uint8Array.from(clips, (c) => +(c.loop && !c.speed)); this.glance = Float32Array.from(names, (name) => GLANCE[name] ?? 0.9)
    this.keys = clips.flatMap((c) => [c.keys.f ?? c.keys.m, c.keys.m]); this.rows = Int32Array.from(clips.flatMap((c) => [c.rows.f ?? c.rows.m, c.rows.m]))
    this.stretch = this.keys.map((keys, i) => { let k = 0; return Uint8Array.from({ length: this.frames[i >> 1]! + 1 }, (_, f) => { while (k + 1 < keys.length && keys[k + 1]! <= f) k++; return k }) })
    this.levels = Int32Array.from(avatars.flatMap((a) => a.levels.flat()))
    this.plain = avatars.flatMap((a, i) => (a.gender === 'm' && !a.rig ? [i] : []))
    CLIPS.forEach((clip, c) => CARRIED.forEach((carried, p) => {
      const to = movementOf(clip, carried), k = c * CARRIED.length + p, now = data.clips[clip], then = data.clips[to.clip]!
      this.instead[k] = names.indexOf(to.clip)
      if (to.out) this.out[k] = names.indexOf(to.out)
      // phase counts the way: the same way needs another time in a movement with another speed
      this.pace[k] = now.speed > 0 && then.speed > 0 ? now.speed / then.speed : 1
      this.shown[k] = SHOWN.indexOf(to.thing)
    }))
    this.pose = new Float32Array(names.length * SHOWN.length * 7)
    SHOWN.forEach((carried, p) => {
      const d = data.carried[carried]
      if (!d) return
      this.socket[p] = data.sockets[d.socket]; this.loads.set(d.strips, p * 2)
      names.forEach((clip, c) => this.pose.set(d.pose[clip] ?? d.pose['*'] ?? [0, 0, 0, 0, 0, 0, 1], (c * SHOWN.length + p) * 7))
    })
    this.data = data
  }

  update(crowd: CrowdState, camera: THREE.PerspectiveCamera, pixelsPerMetre: (distance: number) => number): void {
    const { data, who, tall, look, body, levels, last, gaze, still } = this
    if (!data) return
    const now = shared.sfTime.value, eye = camera.position, count = Math.min(crowd.count, PEOPLE), ease = 1 - Math.exp(-Math.min(Math.max(now - this.then, 0), 0.2) / 0.16)
    this.then = now
    for (let i = 0; i < count; i++) {
      const x = crowd.x[i]!, y = crowd.y[i]!, z = crowd.z[i]!
      const wanted = crowd.avatar[i]!
      // a chest rig would give away who hides his rifle
      body[i] = data.avatars[wanted]!.rig && (!isWeapon(crowd.prop[i]!) || crowd.prop[i]! > 3) ? this.plain[Math.floor(crowd.seed[i]! * 97) % this.plain.length]! : wanted
      look[i] = crowd.visible[i] ? needed(x, y + 0.9, z, 1.5) : 0
      tall[i] = look[i] ? 1.75 * pixelsPerMetre(Math.hypot(x - eye.x, y - eye.y, z - eye.z)) : 0
    }
    // a crowd close by is more than the budget: then only the nearer ones get the full mesh
    let fine = FINE, middle = MIDDLE
    for (let k = 0; k < 12; k++) {
      let sum = 0
      for (let i = 0; i < count; i++) if (look[i]) sum += levels[(body[i]! * 3 + this.level(i, fine, middle)) * 2 + 1]!
      if (sum * 62 <= (this.phone ? BUDGET.phone : BUDGET.computer)) break
      fine *= 1.25; middle *= 1.25
    }

    let n = 0
    for (let i = 0; i < count; i++) {
      if (!crowd.visible[i]) { this.lastClip[i] = -1; continue }
      const x = crowd.x[i]!, z = crowd.z[i]!, avatar = body[i]!, kind = data.avatars[avatar]!, man = kind.gender === 'm', seed = crowd.seed[i]!, armed = isWeapon(crowd.prop[i]!)
      const pair = crowd.clip[i]! * CARRIED.length + crowd.prop[i]!, clip = this.instead[pair]!, thing = this.shown[pair]!, own = clip * 2 + (man ? 1 : 0)
      // the moment: the two kept ones around it, and how far between them
      const keys = this.keys[own]!, frames = this.frames[clip]!, loop = this.loops[clip]!, first = this.rows[own]!
      let f = crowd.phase[i]! * data.fps * this.pace[pair]!
      // no two who stand beside each other move alike: everybody has his own pace and begins somewhere else
      if (still[clip]) f = f * (0.85 + 0.3 * ((seed * 43.7) % 1)) + seed * 7 * frames
      f = loop ? ((f % frames) + frames) % frames : Math.min(Math.max(f, 0), frames)
      if (this.back[clip]) f = frames - f
      const k = this.stretch[own]![Math.floor(f)]!, end = k + 1 === keys.length, from = keys[k]!, to = end ? (loop ? frames : from) : keys[k + 1]!
      const a = first + k, b = first + (end ? (loop ? 0 : k) : k + 1), between = to > from ? (f - from) / (to - from) : 0
      // a hidden rifle comes out for a moment: the same legs, other arms. Not while one movement still melts into another
      const before = this.lastClip[i]!, other = this.out[pair]!, faded = now - this.fadeStart[i]! - this.fadeTime[i]!
      const seen = other < 0 || clip !== before || faded < 0 ? 0 : (crowd.clip[i] === CHECK ? checks(crowd.phase[i]!) : shows(seed, crowd.phase[i]!)) * Math.min(faded / 0.3, 1), shift = seen > 0 ? this.rows[other * 2 + 1]! - first : 0
      const wish = (armed && (other < 0 || seen > 0)) || !crowd.alive[i] ? 0 : glance(seed, now) * this.glance[clip]!
      gaze[i * 2 + 1]! += (wish - gaze[i * 2 + 1]!) * (before < 0 ? 1 : ease); gaze[i * 2]! += (gaze[i * 2 + 1]! - gaze[i * 2]!) * (before < 0 ? 1 : ease)
      if (clip !== before) {
        const jumped = Math.abs(x - this.lastX[i]!) + Math.abs(z - this.lastZ[i]!) > 2
        this.fadeStart[i] = before < 0 || jumped ? -1e9 : now; this.fadeTime[i] = !still[clip] ? FADE : still[before] ? SETTLE : HALT
        for (let j = 0; j < 3; j++) this.fadeFrom[i * 3 + j] = last[i * 3 + j]!
        this.lastClip[i] = clip
      }
      const half = seen > 0.5 ? shift : 0
      last[i * 3] = a + half; last[i * 3 + 1] = b + half; last[i * 3 + 2] = between; this.lastX[i] = x; this.lastZ[i] = z
      if (crowd.alive[i]) this.died[i] = Infinity
      else if (this.died[i]! > now) this.died[i] = now
      if (!look[i]) continue

      const o = i * TEXELS * 4, h = crowd.heading[i]!, px = tall[i]!, level = this.level(i, fine, middle)
      if (this.dressed[i] !== seed + avatar) { this.dressed[i] = seed + avatar; clothes(kind.wardrobe, seed, who, o + 16) }
      const late = (now - this.fadeStart[i]!) / this.fadeTime[i]!
      // every second person is a mirror image; a weapon is always in the right hand
      who[o] = x; who[o + 1] = crowd.y[i]!; who[o + 2] = z; who[o + 3] = (0.94 + 0.12 * ((seed * 57.31) % 1)) * (!armed && (seed * 63.3) % 1 > 0.5 ? -1 : 1)
      who[o + 4] = Math.cos(h); who[o + 5] = Math.sin(h); who[o + 6] = avatar + 32 * (kind.rig ? 2 : (seed * 77.7) % 1 > 0.42 ? 0 : man ? 1 : 3); who[o + 7] = 1.75 / px
      // at the lowest level nobody sees the steps between two moments
      who[o + 8] = level < 2 || between < 0.5 ? a : b; who[o + 9] = b; who[o + 10] = level < 2 ? between : 0; who[o + 11] = gaze[i * 2]!
      who[o + 12] = this.fadeFrom[i * 3]!; who[o + 13] = this.fadeFrom[i * 3 + 1]!; who[o + 14] = this.fadeFrom[i * 3 + 2]!; who[o + 15] = late < 1 && late >= 0 ? 1 - late * late * (3 - 2 * late) : 0
      if (seen > 0) { who[o + 12] = a + shift; who[o + 13] = b + shift; who[o + 14] = between; who[o + 15] = seen }
      who[o + 19] = 2 * ((seed * 91.7) % 1) - 1 - (this.died[i]! < now ? Math.min((now - this.died[i]!) / 40, 14) : 0)
      who[o + 23] = man ? 27 : 0
      n = this.put(n, levels, (avatar * 3 + level) * 2, i)
      if (this.loads[thing * 2 + 1]) {
        const p = (clip * SHOWN.length + thing) * 7, t = this.pose, weapon = thing >= 1 && thing <= 3, worn = this.socket[thing] === data.sockets.back || SHOWN[thing] === 'longBagOpen'
        // the kind of matter (0 steel, 1 on the back, 2 anything else, 3 steel that hides) before the point, half of the size behind it
        const open = other < 0 ? 1 : seen
        who[o + 35] = (weapon ? (other < 0 ? 0 : 3) : worn ? 1 : 2) + 0.5 * (crowd.prop[i] === COAT ? SHORT + (1 - SHORT) * open : 1) + (weapon ? 0.15 * open * Math.min(Math.max((100 - px) / 50, 0), 1) : 0)
        who[o + 36] = t[p]!; who[o + 37] = t[p + 1]!; who[o + 38] = t[p + 2]!; who[o + 39] = this.socket[thing]!
        who[o + 40] = t[p + 3]!; who[o + 41] = t[p + 4]!; who[o + 42] = t[p + 5]!; who[o + 43] = t[p + 6]!
        n = this.put(n, this.loads, thing * 2, i)
      }
    }
    this.drawn = n
    this.tWho.needsUpdate = true
    this.mesh.visible = n > 0
    this.mesh.geometry.instanceCount = n
    if (n) { this.items.clearUpdateRanges(); this.items.addUpdateRange(0, n); this.items.needsUpdate = true }
  }

  private put(n: number, strips: Int32Array, at: number, person: number): number {
    const first = strips[at]!, count = Math.min(strips[at + 1]!, ITEMS - n)
    for (let k = 0; k < count; k++) this.list[n + k] = (first + k) * PEOPLE + person
    return n + count
  }

  /** who is only needed for the shadow gets a simpler mesh */
  private level(i: number, fine: number, middle: number): number {
    const px = this.tall[i]!
    return Math.min((px > fine ? 0 : px > middle ? 1 : 2) + (this.look[i] === 1 ? 1 : 0), 2)
  }
}

/** Every few seconds something else is worth a look, or nothing at all: -1 to 1, always the same for the same person and second. */
function glance(seed: number, time: number): number {
  const turn = Math.floor(time / (2 + 2.5 * ((seed * 31.7) % 1)) + seed * 97), r = Math.abs(Math.sin(turn * 12.9898 + seed * 78.233) * 43758.5453) % 1
  return r < 0.45 ? 0 : (r - 0.725) / 0.275
}

/** asks a small picture of its own, which is given back at once */
function askChip(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2'), works = !!gl && blocksWork(gl)
  gl?.getExtension('WEBGL_lose_context')?.loseContext()
  return works
}

/** numbers for texelFetch, four a texel, in rows of `width` */
function table(numbers: Uint8Array | Float32Array, width: number): THREE.DataTexture {
  const t = new THREE.DataTexture(numbers, width, numbers.length / 4 / width, THREE.RGBAFormat, numbers instanceof Float32Array ? THREE.FloatType : THREE.UnsignedByteType)
  t.needsUpdate = true
  return t
}

/** For chips that cannot read finished blocks: the pictures of all people as the layers of one texture. A relief comes as two grey halves and becomes two channels. */
async function layers(urls: string[], size: number, kind: 'colour' | 'mask' | 'relief'): Promise<THREE.DataArrayTexture> {
  const two = kind === 'relief', step = size * size * (two ? 2 : 4), all = new Uint8Array(step * urls.length), canvas = document.createElement('canvas')
  canvas.width = two ? size * 2 : size; canvas.height = size
  const c = canvas.getContext('2d', { willReadFrequently: true })!
  c.imageSmoothingQuality = 'high'
  await Promise.all(urls.map(async (url, i) => {
    const im = await createImageBitmap(await (await ok(url)).blob())
    c.drawImage(im, 0, 0, canvas.width, size); im.close()
    const d = c.getImageData(0, 0, canvas.width, size).data
    if (!two) { all.set(d, i * step); return }
    for (let y = 0, o = i * step; y < size; y++) for (let x = 0; x < size; x++) { const k = (y * size * 2 + x) * 4; all[o++] = d[k]!; all[o++] = d[k + size * 4]! }
  }))
  const t = new THREE.DataArrayTexture(all, size, size, urls.length)
  if (two) t.format = THREE.RGFormat
  t.colorSpace = kind === 'colour' ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true
  return t
}

async function ok(url: string): Promise<Response> {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${url}: ${r.status}`)
  return r
}
