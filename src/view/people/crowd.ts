/**
 * Draws up to 512 people who all move, in two calls: one for the bodies, one for what they carry.
 *
 * Every body, at three levels of detail, is cut into triangle strips of 64 corners that all have the same pattern (tools/people/strips.py).
 * One instance is "strip number and person", so any mixture of people and levels is one instanced call. The corners come from a table of
 * whole numbers, the movements from a picture with one row for each moment, and everything about a person (place, moment, colours, what is
 * carried) is one row of a small table that goes to the graphics chip once a frame. Only texelFetch, no filtering: phones can do it.
 */
import * as THREE from 'three'
import { CARRIED, CLIPS, isWeapon, type CrowdState, type PeopleData } from '../../contracts.ts'
import { needed, shared, surfaceMaterial } from '../surface.ts'
import { clothes, type Wardrobe } from './clothes.ts'
import { movementOf, type Shown } from './movement.ts'

const PEOPLE = 512, ITEMS = 12288
const SHOWN: Shown[] = [...CARRIED, 'phone']
/** texels in the row of one person: place and size; turn, picture, width; moment; last movement; upper, lower, hair, shoes, thing (colours); place and turn of the thing */
const TEXELS = 11
/** seconds in which one movement melts into the next */
const FADE = 0.28
/** height in real pixels from which a person gets the full and the middle mesh */
const FINE = 80, MIDDLE = 24
/** triangles for all people in one picture */
const BUDGET = { phone: 120_000, computer: 450_000 }

interface Table { file: string; strip: number; width: number; height: number }
/** first strip and number of strips */
type Strips = [first: number, count: number]

/** people.json holds a little more than the contract asks for */
interface Data extends PeopleData {
  /** all movements, those of the contract first */
  clips: Record<string, { start: number; frames: number; loop: boolean; speed: number }> & PeopleData['clips']
  bodies: Table
  things: Table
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

const HEAD = /* glsl */ `
attribute float item;
uniform highp usampler2D tCorner;
uniform highp sampler2D tMove, tWho;
int whoOf() { return int(item + .5) % ${PEOPLE}; }
uvec4 corner() { int k = int(item + .5) / ${PEOPLE} * 64 + int(position.x + .5); return texelFetch(tCorner, ivec2(k & 1023, k >> 10), 0); }
vec3 placeOf(uvec4 c, float floor) { return vec3(c.x & 65535u, c.x >> 16, c.y & 65535u) * (2.5 / 65535.) - vec3(1.25, floor, 1.25); }
vec3 facingOf(uvec4 c) {
  vec2 e = vec2((c.y >> 16) & 255u, c.y >> 24) / 127.5 - 1.;
  vec3 n = vec3(e, 1. - abs(e.x) - abs(e.y)); float t = max(-n.z, 0.);
  n.xy += vec2(n.x >= 0. ? -t : t, n.y >= 0. ? -t : t); return normalize(n);
}
vec4 about(int k) { return texelFetch(tWho, ivec2(k, whoOf()), 0); }
/* the frame of bone b, three rows of a matrix: between two moments, and between two movements while they change */
void bone(int b, vec4 when, vec4 before, out vec4 x, out vec4 y, out vec4 z) {
  int c = b * 3, r = int(when.x + .5);
  x = texelFetch(tMove, ivec2(c, r), 0); y = texelFetch(tMove, ivec2(c + 1, r), 0); z = texelFetch(tMove, ivec2(c + 2, r), 0);
  if (when.z > 0.) {
    r = int(when.y + .5);
    x = mix(x, texelFetch(tMove, ivec2(c, r), 0), when.z); y = mix(y, texelFetch(tMove, ivec2(c + 1, r), 0), when.z); z = mix(z, texelFetch(tMove, ivec2(c + 2, r), 0), when.z);
  }
  if (before.w > 0.) {
    r = int(before.x + .5);
    x = mix(x, texelFetch(tMove, ivec2(c, r), 0), before.w); y = mix(y, texelFetch(tMove, ivec2(c + 1, r), 0), before.w); z = mix(z, texelFetch(tMove, ivec2(c + 2, r), 0), before.w);
  }
}
/* taller people do not take longer steps than the simulation thinks: size leaves the way ahead alone, so feet do not slide */
void stand(inout vec3 P, inout vec3 N, vec4 place, vec4 turn) {
  P *= vec3(place.w, place.w, 1.);
  P.xz *= turn.w;
  P = vec3(P.x * turn.x + P.z * turn.y, P.y, P.z * turn.x - P.x * turn.y) + place.xyz;
  N = vec3(N.x * turn.x + N.z * turn.y, N.y, N.z * turn.x - N.x * turn.y);
}
`

const BODY_VARYINGS = 'varying vec3 vUpper, vLower, vRest; varying vec4 vWarm, vOwn; varying vec2 vCut;'
const BODY = /* glsl */ `
uvec4 c = corner();
vec4 place = about(0), turn = about(1), when = about(2), before = about(3), upper = about(4), lower = about(5), hair = about(6), shoe = about(7);
vec4 X = vec4(0.), Y = vec4(0.), Z = vec4(0.), x, y, z;
vec3 weight = vec3((c.w >> 15) & 255u, (c.w >> 23) & 255u, 0.) / 255.; weight.z = max(1. - weight.x - weight.y, 0.);
float trunk = 0., wide = 0.;
for (int i = 0; i < 3; i++) {
  float w = weight[i];
  if (w < .006) break;
  int b = int((c.w >> (5 * i)) & 31u);
  bone(b, when, before, x, y, z);
  X += w * x; Y += w * y; Z += w * z;
  if (b < 5) trunk += w;
  if (b < 4) wide += w;
}
vec4 q = vec4(placeOf(c, .25), 1.);
vec3 n = facingOf(c);
vRest = q.xyz;
// some are heavier: the trunk grows along its own surface
q.xyz += n * shoe.a * wide * smoothstep(1.5, 1.35, q.y);
vUv = vec2(c.z & 65535u, c.z >> 16) / 65535.;
// the lower right corner of the picture belongs to worn things. 0: the hat stays at home, 1: a man wears it, 3: a woman, 2: a chest rig, always there
float worn = floor(turn.z / 32. + .001), brow = worn > 2.5 ? 1.65 : 1.718;
bool gear = vUv.x > .6885 && vUv.y > .658;
if (gear) { if (worn < .5) q.xyz = vec3(0., brow, 0.); }
else if (worn != 0. && worn != 2. && q.y > brow - .01) q.xyz = mix(vec3(0., brow - .01, .004), q.xyz, .84); // a hat presses the hair down
P = vec3(dot(X, q), dot(Y, q), dot(Z, q));
N = vec3(dot(X.xyz, n), dot(Y.xyz, n), dot(Z.xyz, n));
stand(P, N, place, turn);
vUpper = upper.rgb; vLower = lower.rgb;
vWarm = vec4(trunk, upper.a, lower.a, turn.z - 32. * worn);
if (gear && worn != 2.) vUpper = about(8).rgb;
float pattern = floor(hair.a * .5 + .001);
vOwn = vec4(vRest.y > .5 ? hair.rgb : shoe.rgb, hair.a - 2. * pattern);
vCut = vec2(gear ? 0. : pattern, fract(shoe.r * 91.7 + upper.g * 57.3));
`

const BODY_SURFACE = /* glsl */ `
// far away the parts of the picture would run into each other: stop at a level where they do not
vec2 fine = vec2(textureSize(tColour, 0).xy);
float level = min(log2(max(length(dFdx(vUv) * fine), length(dFdy(vUv) * fine)) + 1e-6), log2(fine.x) - 6.);
vec3 at = vec3(vUv, floor(vWarm.w + .5));
vec3 c = textureLod(tColour, at, level).rgb, m = textureLod(tMask, at, level - 1.).rgb;
s.alpha = 1. - m.r * m.g * (1. - m.b);
if (level < 3.) { // folds that the mesh does not have; the frame of the picture on the body comes from how it lies on the screen
  vec2 slope = (textureLod(tRelief, at, level + log2(float(textureSize(tRelief, 0).x) / fine.x)).rg * 2. - 1.) * 1.7;
  vec3 dx = dFdx(vWorld), dy = dFdy(vWorld), e = cross(dy, vNormal), f = cross(vNormal, dx);
  vec2 ux = dFdx(vUv), uy = dFdy(vUv);
  vec3 right = e * ux.x + f * uy.x, down = e * ux.y + f * uy.y;
  float k = inversesqrt(max(max(dot(right, right), dot(down, down)), 1e-20));
  s.normal = normalize(vNormal + (right * slope.x + down * slope.y) * k);
}
float own = m.r, skin = m.b;
// worn cloth is never one even colour: bleached on the shoulders, dusty at the hems, uneven everywhere
float worn = sfNoise(vRest * 6.3 + vCut.y * 31.) - .5;
vec3 upper = vUpper * (1. + .16 * worn) * mix(.93, 1.08, smoothstep(1.05, 1.5, vRest.y)), lower = mix(vLower, vec3(.3, .26, .2), .12 * smoothstep(.5, .1, vRest.y)) * (1. + .2 * worn);
if (vCut.x > .5 && sfPixel < .05) { // stripes and checks run round trunk and sleeves, a print sits on the chest
  bool sleeve = abs(vRest.x) > .2;
  vec2 run = (sleeve ? vec2(abs(vRest.x) * .707 + (1.43 - vRest.y) * .707, atan(vRest.z, vRest.y - 1.63 + abs(vRest.x)) * .06) : vec2(vRest.y, atan(vRest.x, vRest.z) * .17)) / mix(.028, .075, vCut.y);
  float edge = sfPixel / mix(.028, .075, vCut.y) + .06, clear = smoothstep(.05, .02, sfPixel);
  vec2 band = smoothstep(.5 + edge, .5 - edge, abs(fract(run) - .5) * 2.);
  vec3 other = dot(vUpper, vec3(.33)) > .22 ? vUpper * vec3(.3, .33, .42) : vUpper * 1.6 + .16;
  if (vCut.x < 1.5) upper = mix(upper, other, band.x * clear * .85);
  else if (vCut.x < 2.5) upper = mix(upper, other, (band.x + band.y) * .42 * clear);
  else if (!sleeve && vRest.z > 0.) { vec2 d = (vRest.xy - vec2(0., 1.27)) / vec2(.095, .075); upper = mix(upper, other, .7 * smoothstep(1.1, .8, length(d) + .5 * (sfNoise(vRest * 38.) - .5)) * clear); }
}
// hair runs down from the crown in strands, light and dark, and they break up its shine
vec3 plain = vOwn.rgb;
vec2 head = vRest.xz - vec2(0., .01);
if (own > .5 && vRest.y > 1.2 && sfPixel < .04) {
  float turn = atan(head.x, head.y), fall = vRest.y * 6. - length(head) * 5.;
  float strand = .6 * sfNoise(vec2(turn * 7., fall)) + .4 * sfNoise(vec2(turn * 19. + 5., fall * 1.7)) - .5;
  float clear = smoothstep(.04, .012, sfPixel);
  plain *= 1. + 1.5 * strand * clear;
  s.normal = normalize(s.normal + vec3(head.y, 0., -head.x) / max(length(head), .02) * strand * .9 * clear * (1. - skin));
}
// darker skin is redder in its shade than a plain grey filter would make it
vec3 bareSkin = c * pow(vec3(vOwn.w), vec3(.8, 1., 1.15));
s.albedo = mix(c * 2.5 * mix(mix(upper, lower, m.g), plain, own), bareSkin, skin) * vWarm.z;
s.roughness = mix(.88, mix(.58, .56, skin), own);
// face and hands are hottest, then hair and the trunk; sleeves and trousers hang away from the body
float loose = sfNoise(vRest * 11.) - .5;
float dressed = mix(4., 7., vWarm.x) + 2.2 * loose;
float bare = mix(vRest.y > .4 ? 7. : 3.5, 13., skin) + .8 * loose;
s.heat = max(mix(dressed, bare, own) + vWarm.y, 0.);
s.sunWarm = mix(3., 1.5, skin);
`

const THING_VARYINGS = 'varying vec3 vThing, vLocal; varying vec4 vMatter;'
const SPIN = 'vec3 spin(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }'
const THING = /* glsl */ `
uvec4 c = corner();
vec4 place = about(0), turn = about(1), when = about(2), before = about(3), colour = about(8), at = about(9), how = about(10), x, y, z;
// a thing for both hands says which corner belongs to the other one
bone(int(at.w + .5) + int((c.w >> 16) & 1u), when, before, x, y, z);
vec3 n = spin(how, facingOf(c)), base = vec3(x.w, y.w, z.w);
vLocal = placeOf(c, 1.25);
// weapons are drawn a little larger when the person is small, and true to size close by
vec4 q = vec4(spin(how, placeOf(c, 1.25) * colour.a) + at.xyz, 1.);
// a barrel is half a pixel wide when a person is 45 pixels tall: every part swells by a share of a pixel, so the outline stays readable
q.xyz += n * min(before.y * .42, .02);
P = vec3(dot(x.xyz, q.xyz), dot(y.xyz, q.xyz), dot(z.xyz, q.xyz)) + base * vec3(place.w, place.w, 1.);
N = vec3(dot(x.xyz, n), dot(y.xyz, n), dot(z.xyz, n));
place.w = 1.;
stand(P, N, place, turn);
vec3 paint = vec3(c.z & 255u, (c.z >> 8) & 255u, (c.z >> 16) & 255u) / 255.;
vThing = paint * paint * mix(vec3(1.), colour.rgb * 1.8, float(c.z >> 24) / 255.);
vMatter = vec4(vec2(c.w & 255u, (c.w >> 8) & 255u) / 255., when.w, before.z);
`

const THING_SURFACE = /* glsl */ `
// used things: rubbed, scratched, a little dirty; along their length the marks are longer
float marks = sfNoise(vLocal * vec3(60., 60., 14.)) * .6 + sfNoise(vLocal * vec3(170., 170., 50.)) * .4 - .5;
s.albedo = vThing * (1. + .75 * marks * smoothstep(.04, .012, sfPixel));
s.roughness = clamp(vMatter.x - .25 * marks, .2, .95);
s.metal = vMatter.y;
s.sunWarm = vMatter.z;
s.heat = vMatter.w + .7 * (sfNoise(vLocal * 9.) - .5);
`

interface Batch { list: Float32Array; attribute: THREE.InstancedBufferAttribute; mesh: THREE.Mesh<THREE.InstancedBufferGeometry> }

export class Crowd {
  readonly object = new THREE.Group()
  /** strips drawn in the last picture, 62 triangles each */
  readonly drawn = { bodies: 0, things: 0 }
  private readonly bodies: Batch
  private readonly things: Batch
  private readonly who = new Float32Array(PEOPLE * TEXELS * 4)
  private readonly tWho = new THREE.DataTexture(this.who, TEXELS, PEOPLE, THREE.RGBAFormat, THREE.FloatType)
  /** the movements by number, those of the contract first */
  private readonly start: Int32Array; private readonly frames: Int32Array; private readonly loops: Uint8Array
  private readonly rows: Int32Array
  /** first strip and number of strips: 3 levels a person, one a thing */
  private readonly levels: Int32Array; private readonly loads = new Int32Array(SHOWN.length * 2)
  /** for every pair of clip and thing: the movement, its share of the speed, the thing that is shown */
  private readonly instead: Uint8Array; private readonly pace: Float32Array; private readonly shown: Uint8Array
  /** place and turn of every thing in every movement: 7 numbers each; and the bone it hangs on */
  private readonly pose: Float32Array; private readonly socket = new Float32Array(SHOWN.length)
  // what was drawn last, to melt movements into each other and to let the dead grow cold
  private readonly lastClip = new Int16Array(PEOPLE).fill(-1); private readonly lastRow = new Float32Array(PEOPLE)
  private readonly fadeFrom = new Float32Array(PEOPLE); private readonly fadeStart = new Float64Array(PEOPLE).fill(-1e9)
  private readonly lastX = new Float32Array(PEOPLE); private readonly lastZ = new Float32Array(PEOPLE)
  private readonly dressed = new Float64Array(PEOPLE).fill(-1); private readonly died = new Float64Array(PEOPLE).fill(Infinity)
  private readonly tall = new Float32Array(PEOPLE); private readonly look = new Uint8Array(PEOPLE); private readonly body = new Uint8Array(PEOPLE)
  /** men who look like everybody else and take the place of a man with a rig when he has no weapon */
  private readonly plain: number[]

  private constructor(private readonly data: Data, private readonly budget: number, move: THREE.Texture, corners: THREE.Texture, loads: THREE.Texture, colour: THREE.Texture, mask: THREE.Texture, relief: THREE.Texture) {
    plain(this.tWho)
    const both = { tMove: { value: move }, tWho: { value: this.tWho } }
    this.bodies = this.batch(surfaceMaterial({
      name: 'people', world: true, doubleSided: true, cutout: 0.5, uniforms: { ...both, tCorner: { value: corners }, tColour: { value: colour }, tMask: { value: mask }, tRelief: { value: relief } },
      vertexHead: BODY_VARYINGS + HEAD, vertex: BODY, fragmentHead: `uniform highp sampler2DArray tColour, tMask, tRelief; ${BODY_VARYINGS}`, surface: BODY_SURFACE,
    }))
    this.things = this.batch(surfaceMaterial({
      name: 'carried', world: true, doubleSided: true, uniforms: { ...both, tCorner: { value: loads } }, vertexHead: THING_VARYINGS + HEAD + SPIN, vertex: THING,
      fragmentHead: THING_VARYINGS, surface: THING_SURFACE,
    }))

    const names = Object.keys(data.clips), clips = Object.values(data.clips), n = CLIPS.length * CARRIED.length
    this.start = Int32Array.from(clips, (c) => c.start); this.frames = Int32Array.from(clips, (c) => c.frames); this.loops = Uint8Array.from(clips, (c) => +c.loop)
    this.rows = Int32Array.from(data.avatars, (a) => a.row); this.levels = Int32Array.from(data.avatars.flatMap((a) => a.levels.flat()))
    this.plain = data.avatars.flatMap((a, i) => (a.gender === 'm' && !a.rig ? [i] : []))
    this.instead = new Uint8Array(n); this.pace = new Float32Array(n); this.shown = new Uint8Array(n)
    CLIPS.forEach((clip, c) => CARRIED.forEach((carried, p) => {
      const to = movementOf(clip, carried), k = c * CARRIED.length + p, now = data.clips[clip], then = data.clips[to.clip]!
      this.instead[k] = names.indexOf(to.clip)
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
  }

  /** `base`: the folder in which `people/` lies, with its last slash. On a phone: pictures at half size and fewer triangles. */
  static async load(base: string, options: { phone?: boolean } = {}): Promise<Crowd> {
    const at = `${base}people/`, phone = options.phone ?? false, size = phone ? 512 : 1024
    const data = (await ok(`${at}people.json`).then((r) => r.json())) as Data, { texture: t, bodies, things, avatars } = data
    const bin = (file: string) => ok(at + file).then((r) => r.arrayBuffer())
    const whole = async (b: Table) => plain(new THREE.DataTexture(new Uint32Array(await bin(b.file)), b.width, b.height, THREE.RGBAIntegerFormat, THREE.UnsignedIntType))
    const [move, corners, loads, colour, mask, relief] = await Promise.all([
      bin(t.file).then((b) => plain(new THREE.DataTexture(new Uint16Array(b), t.width, t.height, THREE.RGBAFormat, THREE.HalfFloatType))),
      whole(bodies), whole(things),
      layers(avatars.map((a) => at + a.texture), size, 'colour'), layers(avatars.map((a) => at + a.mask), size / 2, 'mask'), layers(avatars.map((a) => at + a.relief), 512, 'relief'),
    ])
    return new Crowd(data, phone ? BUDGET.phone : BUDGET.computer, move, corners, loads, colour, mask, relief)
  }

  private batch(m: ReturnType<typeof surfaceMaterial>): Batch {
    const g = new THREE.InstancedBufferGeometry(), index: number[] = [], slot = new Float32Array(64 * 3)
    // the pattern of a strip: every corner makes a triangle with the two before it, turned the right way round
    for (let i = 0; i < 62; i++) index.push(i + (i & 1), i + 1 - (i & 1), i + 2)
    for (let i = 0; i < 64; i++) slot[i * 3] = i
    const list = new Float32Array(ITEMS), attribute = new THREE.InstancedBufferAttribute(list, 1).setUsage(THREE.DynamicDrawUsage)
    g.setIndex(index); g.setAttribute('position', new THREE.BufferAttribute(slot, 3)); g.setAttribute('item', attribute); g.instanceCount = 0
    const mesh = new THREE.Mesh(g, m.material)
    mesh.customDepthMaterial = m.depth; mesh.castShadow = true; mesh.frustumCulled = false; mesh.visible = false; mesh.matrixAutoUpdate = false
    this.object.add(mesh)
    return { list, attribute, mesh }
  }

  update(crowd: CrowdState, camera: THREE.PerspectiveCamera, pixelsPerMetre: (distance: number) => number): void {
    const { who, tall, look, body, levels } = this, now = shared.sfTime.value, fps = this.data.fps, eye = camera.position, count = Math.min(crowd.count, PEOPLE)
    for (let i = 0; i < count; i++) {
      const x = crowd.x[i]!, y = crowd.y[i]!, z = crowd.z[i]!
      const wanted = crowd.avatar[i]!
      body[i] = this.data.avatars[wanted]!.rig && !isWeapon(crowd.prop[i]!) ? this.plain[Math.floor(crowd.seed[i]! * 97) % this.plain.length]! : wanted
      look[i] = crowd.visible[i] ? needed(x, y + 0.9, z, 1.5) : 0
      tall[i] = look[i] ? 1.75 * pixelsPerMetre(Math.hypot(x - eye.x, y - eye.y, z - eye.z)) : 0
    }
    // a crowd close by is more than the budget: then only the nearer ones get the full mesh
    let fine = FINE, middle = MIDDLE
    for (let k = 0; k < 12; k++) {
      let sum = 0
      for (let i = 0; i < count; i++) if (look[i]) sum += levels[(body[i]! * 3 + this.level(i, fine, middle)) * 2 + 1]!
      if (sum * 62 <= this.budget) break
      fine *= 1.25; middle *= 1.25
    }

    let bodies = 0, things = 0
    for (let i = 0; i < count; i++) {
      if (!crowd.visible[i]) { this.lastClip[i] = -1; continue }
      const x = crowd.x[i]!, z = crowd.z[i]!, avatar = body[i]!, pair = crowd.clip[i]! * CARRIED.length + crowd.prop[i]!, clip = this.instead[pair]!, thing = this.shown[pair]!
      // the moment: two rows of the movement and how far between them
      const frames = this.frames[clip]!, first = this.rows[avatar]! + this.start[clip]!, f = crowd.phase[i]! * fps * this.pace[pair]!
      let a = Math.floor(f), b = a + 1
      const between = f - a
      if (this.loops[clip]) { a = ((a % frames) + frames) % frames; b = (a + 1) % frames } else { a = Math.min(Math.max(a, 0), frames - 1); b = Math.min(b, frames - 1) }
      if (clip !== this.lastClip[i]) {
        const jumped = Math.abs(x - this.lastX[i]!) + Math.abs(z - this.lastZ[i]!) > 2
        this.fadeStart[i] = this.lastClip[i]! < 0 || jumped ? -1e9 : now
        this.fadeFrom[i] = this.lastRow[i]!
        this.lastClip[i] = clip
      }
      this.lastRow[i] = first + (between < 0.5 ? a : b); this.lastX[i] = x; this.lastZ[i] = z
      if (crowd.alive[i]) this.died[i] = Infinity
      else if (this.died[i]! > now) this.died[i] = now
      if (!look[i]) continue

      const o = i * TEXELS * 4, h = crowd.heading[i]!, seed = crowd.seed[i]!, px = tall[i]!, level = this.level(i, fine, middle)
      const kind = this.data.avatars[avatar]!
      if (this.dressed[i] !== seed + avatar) { this.dressed[i] = seed + avatar; clothes(kind.wardrobe, seed, who, o + 16) }
      who[o] = x; who[o + 1] = crowd.y[i]!; who[o + 2] = z; who[o + 3] = 0.94 + 0.12 * ((seed * 57.31) % 1)
      // a person of three pixels would fade into the pavement: a little wider and darker it stays a small dark figure
      const tiny = Math.min(Math.max((7 - px) / 5, 0), 1), late = (now - this.fadeStart[i]!) / FADE
      who[o + 4] = Math.cos(h); who[o + 5] = Math.sin(h); who[o + 6] = avatar + 32 * (kind.rig ? 2 : (seed * 77.7) % 1 > 0.42 ? 0 : kind.gender === 'm' ? 1 : 3); who[o + 7] = 1 + 0.9 * tiny
      // at the lowest level nobody sees the steps between two rows
      who[o + 8] = first + (level < 2 || between < 0.5 ? a : b); who[o + 9] = first + b; who[o + 10] = level < 2 ? between : 0
      who[o + 12] = this.fadeFrom[i]!; who[o + 13] = 1.75 / px; who[o + 15] = late < 1 && late >= 0 ? 1 - late * late * (3 - 2 * late) : 0
      who[o + 19] = 2 * ((seed * 91.7) % 1) - 1 - (this.died[i]! < now ? Math.min((now - this.died[i]!) / 40, 14) : 0)
      who[o + 23] = 1 - 0.45 * tiny
      // steel stays cold and shows as a dark line on a warm body; cloth and plastic take warmth from hand and sun
      const weapon = isWeapon(thing)
      who[o + 35] = weapon ? 1 + 0.3 * Math.min(Math.max((100 - px) / 50, 0), 1) : 1
      who[o + 11] = weapon ? 1.2 : 6; who[o + 14] = weapon ? 0 : 1.8
      bodies = put(this.bodies.list, bodies, levels, (avatar * 3 + level) * 2, i)
      if (this.loads[thing * 2 + 1]) {
        const p = (clip * SHOWN.length + thing) * 7, t = this.pose
        who[o + 36] = t[p]!; who[o + 37] = t[p + 1]!; who[o + 38] = t[p + 2]!; who[o + 39] = this.socket[thing]!
        who[o + 40] = t[p + 3]!; who[o + 41] = t[p + 4]!; who[o + 42] = t[p + 5]!; who[o + 43] = t[p + 6]!
        things = put(this.things.list, things, this.loads, thing * 2, i)
      }
    }
    this.drawn.bodies = bodies; this.drawn.things = things
    this.tWho.needsUpdate = true
    show(this.bodies, bodies); show(this.things, things)
  }

  /** who is only needed for the shadow gets a simpler mesh */
  private level(i: number, fine: number, middle: number): number {
    const px = this.tall[i]!
    return Math.min((px > fine ? 0 : px > middle ? 1 : 2) + (this.look[i] === 1 ? 1 : 0), 2)
  }
}

function put(list: Float32Array, n: number, strips: Int32Array, at: number, person: number): number {
  const first = strips[at]!, count = Math.min(strips[at + 1]!, ITEMS - n)
  for (let k = 0; k < count; k++) list[n + k] = (first + k) * PEOPLE + person
  return n + count
}

function show(k: Batch, n: number): void {
  k.mesh.visible = n > 0
  k.mesh.geometry.instanceCount = n
  if (!n) return
  k.attribute.clearUpdateRanges(); k.attribute.addUpdateRange(0, n); k.attribute.needsUpdate = true
}

function plain<T extends THREE.Texture>(t: T): T {
  t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true
  return t
}

/** The pictures of all people as the layers of one texture. A relief comes as two grey halves and becomes two channels. */
async function layers(urls: string[], size: number, kind: 'colour' | 'mask' | 'relief'): Promise<THREE.DataArrayTexture> {
  const two = kind === 'relief', step = size * size * (two ? 2 : 4), all = new Uint8Array(step * urls.length), canvas = document.createElement('canvas')
  canvas.width = two ? size * 2 : size; canvas.height = size
  const c = canvas.getContext('2d', { willReadFrequently: true })!
  c.imageSmoothingQuality = 'high'
  await Promise.all(urls.map(async (url, i) => {
    const im = new Image()
    im.src = url
    await im.decode()
    c.drawImage(im, 0, 0, canvas.width, size)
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
