/** The sea: slow swell, foam where it breaks on the beach, the sun's glitter; a calm cool plain for the thermal camera. And the still, murky water of lakes. */
import * as THREE from 'three'
import type { CityData } from '../contracts.ts'
import { surfaceMaterial } from './surface.ts'

/** the coast runs north to south: one position of the shore for every metre or so along it is enough */
const SAMPLES = 2048, REACH = 3400

function shoreOf(position: Float32Array, index: Uint32Array): THREE.DataTexture {
  const x = new Float32Array(SAMPLES).fill(-1e5), at = (z: number) => ((z + REACH) / (2 * REACH)) * SAMPLES - 0.5
  for (let t = 0; t < index.length; t += 3) for (let e = 0; e < 3; e++) {
    let a = index[t + e]! * 3, b = index[t + ((e + 1) % 3)]! * 3
    if (position[a + 2]! > position[b + 2]!) [a, b] = [b, a]
    const za = at(position[a + 2]!), zb = at(position[b + 2]!)
    for (let i = Math.max(0, Math.ceil(za)); i <= Math.min(SAMPLES - 1, Math.floor(zb)); i++) {
      const k = zb > za ? (i - za) / (zb - za) : 0
      x[i] = Math.max(x[i]!, position[a]! + (position[b]! - position[a]!) * k)
    }
  }
  const texture = new THREE.DataTexture(x, SAMPLES, 1, THREE.RedFormat, THREE.FloatType)
  texture.minFilter = texture.magFilter = THREE.NearestFilter
  texture.needsUpdate = true
  return texture
}

type Surface = NonNullable<CityData['water']>['sea']
/** the same out of ground.bin: only test pages still hand over the map in its old form */
async function old(data: CityData, base: string): Promise<Surface[]> {
  const layers = data.ground.filter((g) => g.layer === 'water')
  if (!layers.length) return []
  const file = await (await fetch(`${base}world/ground.bin`)).arrayBuffer()
  // copies: otherwise the whole file would stay in memory because of these few numbers
  return layers.map((g) => ({ position: new Float32Array(file, g.vertexByte, g.vertices * 3).slice(), index: new Uint32Array(file, g.indexByte, g.indices).slice() }))
}

export class Water {
  private static readonly shore = { value: null as THREE.Texture | null }
  private static made: THREE.Material | null = null
  private constructor(readonly object: THREE.Object3D) {}

  static async load(data: CityData, base: string): Promise<Water | null> {
    // the first is the sea, the others are lakes and canals
    const surfaces = data.water ? [data.water.sea, data.water.lakes] : await old(data, base)
    if (!surfaces.length) return null
    const shapes = surfaces.map(({ position, index }, k) => {
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
      geometry.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(position.length).map((_, i) => (i % 3 === 1 ? 127 : 0)), 3, true))
      geometry.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(position.length).fill(k ? 0 : 255), 3, true))
      geometry.setIndex(new THREE.BufferAttribute(index, 1))
      return geometry
    })
    Water.shore.value = shoreOf(surfaces[0]!.position, surfaces[0]!.index)
    const all = new THREE.Group(), material = Water.early()
    for (const shape of shapes) { const mesh = new THREE.Mesh(shape, material); mesh.frustumCulled = false; all.add(mesh) }
    return new Water(all)
  }

  /** the material, before the map of the coast is there */
  static early(): THREE.Material {
    return (Water.made ??= surfaceMaterial({
      name: 'sea', world: true, uniforms: { tShore: Water.shore },
      fragmentHead: /* glsl */ `
        uniform sampler2D tShore;
        float shoreX(float z) { float k = clamp((z + ${REACH}.) / ${2 * REACH}. * ${SAMPLES}. - .5, 0., ${SAMPLES - 1}.), f = fract(k); int i = int(k); return mix(texelFetch(tShore, ivec2(i, 0), 0).r, texelFetch(tShore, ivec2(min(i + 1, ${SAMPLES - 1}), 0), 0).r, f); }
        #ifndef SF_HEAT
        #ifdef SF_LEAN
        #define CALM(p) sfNoise(p)
        const int SHORT = 3, LINES = 2;
        #else
        #define CALM(p) sfFbm(p)
        const int SHORT = 5, LINES = 3;
        #endif
        /* slope of a train of waves: direction, length in metres, height in metres */
        vec2 wave(vec2 p, vec2 d, float l, float h, float bend) { float k = 6.2831853 / l, a = dot(p, d) * k - sqrt(9.81 * k) * sfTime + bend; return d * k * h * cos(a) * exp(sin(a) - 1.); }
        #endif`,
      surface: /* glsl */ `
        s.moves = 0.;
        #ifdef SF_HEAT
        // Water has nearly the same temperature day and night: cooler than streets in the sun, warmer than all the land on a winter night. Seen from above it hardly
        // mirrors the cold sky. Swell and wind draw faint streaks on it, waves that break are cooler, and so are the shallows
        vec2 p = vWorld.xz; float off = vColor.r < .5 ? 400. : max(shoreX(p.y) - p.x, 0.);
        vec2 lane = vec2(p.x * .004 + p.y * .0016, p.y * .024 - p.x * .009) + sfTime * .004;
        float swell = (sfNoise(vec2(p.x * .05 - sfTime * .12, p.y * .007 + 4.)) - .5) * exp(-off / 260.), wind = sfNoise(lane) * .42 + sfNoise(lane * vec2(1.7, 3.1) + 9.) * .58 - .5;
        float waves = smoothstep(.56, .8, sfNoise(vec2(off * .2 + sfTime * .45, p.y * .018))) * exp(-off / 26.);
        s.sunWarm = 0.; s.mirror = .035; s.heat = mix(.7, 3.2, sfNight) + mix(1., 1.9, sfNight) * (.9 * swell + 1.6 * wind) - mix(.5, 1.7, sfNight) * (exp(-off / 24.) + .55 * waves); s.albedo = vec3(.05);
        #else
        if (vColor.r < .5) {
          vec2 q = vWorld.xz; float murk = sfFbm(q * .05), seen = smoothstep(.6, .12, sfPixel);
          s.normal = normalize(vec3(sfNoise(q * .9 + sfTime * vec2(.35, .2)) - .5, 14. / max(seen, .02), sfNoise(q * 1.7 - sfTime * vec2(.4, .1)) - .5));
          s.roughness = .06; s.albedo = mix(vec3(.018, .034, .014), vec3(.04, .053, .025), murk);
        } else {
        vec2 p = vWorld.xz; float shore = shoreX(p.y), slant = shoreX(p.y + 12.) - shoreX(p.y - 12.), off = (shore - p.x) / sqrt(1. + slant * slant / 576.); // metres from the beach
        vec2 bent = p + (vec2(sfNoise(p * .011), sfNoise(p * .011 + 50.)) - .5) * 46.; float deep = smoothstep(0., 190., off);
        // two long trains of swell from the west; everything shorter is irregular, or a pattern shows from above. What is finer than a pixel becomes roughness
        vec2 g = vec2(0.); float lost = 0.;
        for (int i = 0; i < 2; i++) { float fi = float(i), l = 38. - 15. * fi, seen = smoothstep(.3, .1, sfPixel / l), group = .3 + 1.2 * sfNoise(p * .008 + fi * 31. + sfTime * .015); g += wave(bent, vec2(cos(.15 + .5 * fi), sin(.15 + .5 * fi)), l, .2 * group, fi * 2.) * seen; }
        float l = 13., steep = .085;
        for (int i = 0; i < SHORT; i++) {
          float turn = .1 + .7 * sin(float(i) * 2.4), seen = smoothstep(.34, .1, sfPixel / l); vec2 d = vec2(cos(turn), sin(turn));
          if (seen > 0.) { vec2 q = vec2(dot(bent, d) - sfTime * sqrt(1.56 * l), dot(bent, vec2(-d.y, d.x)) * .38) / l + float(i) * 13.7; float n0 = sfNoise(q); g += (d * (sfNoise(q + vec2(.16, 0.)) - n0) + vec2(-d.y, d.x) * .4 * (sfNoise(q + vec2(0., .16)) - n0)) * steep * 9. * seen; }
          lost += steep * steep * (1. - seen); l *= .48; steep *= .93;
        }
        g *= mix(1., .5, smoothstep(.42, .7, CALM(p * .006 + sfTime * .003))); // calmer lanes in the wind
        s.normal = normalize(vec3(-g.x, 1., -g.y));
        // of every wave one sees the side that looks at the camera: it mirrors the deep blue high up and not the pale sky over the horizon
        vec2 eye = cameraPosition.xz - p; float low = smoothstep(1., .25, cameraPosition.y / length(eye)); s.normal = normalize(s.normal + .2 * low * vec3(normalize(eye), 0.).xzy);
        // a low sun is drawn flash by flash (below): spread evenly over the water its gold would turn the sea brown
        s.roughness = sfSunDir.y < .3 ? .06 : clamp(sqrt(sqrt(.0004 + lost * .55)), .05, .5);
        // sand shines through where it is shallow, and clouds of it hang in the water
        float cloud = CALM(p * .012 + 3.), reef = smoothstep(.52, .68, CALM(vec2(p.x * .022, p.y * .011) + 70.)) * smoothstep(20., 60., off) * smoothstep(420., 160., off), silt = CALM(vec2(p.x * .03, p.y * .008) + 20.); vec3 shallow = vec3(.105, .155, .14), mid = mix(vec3(.02, .088, .092), vec3(.01, .09, .12), low), sea = mix(vec3(.005, .034, .044), vec3(.002, .056, .108), low); // dark and green from straight above, blue from the side: both measured
        s.albedo = mix(mix(shallow, mid, smoothstep(6., 60., off + 40. * (silt - .5))), sea, clamp(deep * 1.3 - .1 + .5 * (cloud - .5), 0., 1.)) * (.85 + .3 * cloud) * (1. - .45 * reef);
        // breakers: three uneven lines that start, run up the beach and die out; the foam behind them is torn into lace
        float tear = sfFbm(p * vec2(.42, .2) + vec2(sfTime * .1, 0.)), lace = 1. - abs(2. * sfFbm(p * mix(.75, .3, smoothstep(.06, .3, sfPixel)) + vec2(sfTime * .12, 0.)) - 1.), foam = 0.;
        for (int j = 0; j < LINES; j++) {
          float fj = float(j), z = p.y + fj * 91., way = fract(sfTime * (.085 + .012 * fj) + sfNoise(vec2(z * .009, fj * 5.)) * 2.7), here = 9. + 21. * fj + 16. * (sfNoise(vec2(z * .013, fj * 7. + sfTime * .015)) - .5) + 13. * (1. - way) + 3. * (tear - .5);
          float behind = off - here, some = smoothstep(.4, .62, sfNoise(vec2(z * .019 - sfTime * .02, fj * 13.)) + .12 * (1. - fj)) * smoothstep(0., .18, way) * smoothstep(1., .7, way);
          foam = max(foam, some * smoothstep(-.35, .15, behind) * max(smoothstep(.8 + 2.2 * sfNoise(vec2(z * .05, fj * 3.)), .1, behind) * (.5 + .5 * tear), smoothstep(13., 1., behind) * smoothstep(.66, .92, lace) * .8));
        }
        float wash = 1.4 + 2.4 * sin(sfTime * .38 + 7. * sfNoise(vec2(p.y * .02, 1.))) + 2. * tear; foam = max(foam, smoothstep(1., .15, abs(off - wash - 1.)) * .75);
        foam = max(foam, .5 * smoothstep(.8, .95, lace) * smoothstep(48., 6., off));
        foam *= .88; float bubbles = mix(1., .55 + .7 * sfNoise(p * 14.), smoothstep(.1, .02, sfPixel)); foam = clamp(foam * bubbles, 0., 1.);
        // towards a low sun the slopes of the small waves flash one after the other, each for a second
        if (sfSunDir.y < .3) {
          vec3 half_ = normalize(normalize(cameraPosition - vWorld) + sfSunDir); float cell = exp2(ceil(log2(max(sfPixel, .05) * 1.5))), tilt = 1. / max(half_.y * half_.y, .01) - 1.;
          // the crests lie across the wind, so each flash is a short line
          vec2 q = mat2(.95, -.31 * .3, .31, .95 * .3) * bent / cell; float flash = sfNoise(q + sfTime * vec2(.6, .1)) + sfNoise(q.yx * vec2(.9, 2.1) - sfTime * vec2(.2, .9)) * .7 + sfNoise(q * .13 + 40.) * .5;
          s.emission = sfSunColor * smoothstep(1.42, 1.85, flash) * exp(-tilt / .1) * 3.5 * (1. - foam);
        }
        s.albedo = mix(s.albedo, vec3(.6, .63, .63), foam); s.roughness = mix(s.roughness, .8, foam); s.normal = normalize(mix(s.normal, vNormal, foam * .6)); }
        #endif`,
    }).material)
  }
}
