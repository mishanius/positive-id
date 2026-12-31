/** All photographed surfaces in two texture arrays, and one picture of noise for everything that has to look accidental. */
import * as THREE from 'three'
import { hash } from './rand.ts'

/** the order is the layer number in the shaders */
export const LAYERS = [
  'asphalt', 'asphalt_worn', 'concrete', 'concrete_rough', 'grass', 'grass_dry', 'soil', 'sand', 'sand_ripples', 'court',
  'plaster', 'stone_cladding', 'roof_bitumen', 'roof_white', 'roof_tiles', 'gravel',
] as const

/** `bump` is null on a phone: there colour alone has to do, in smaller pictures (what one dot shows at the closest zoom is still larger than a texel) */
export interface Atlas { colour: THREE.DataArrayTexture; bump: THREE.DataArrayTexture | null; size: number[] }

const DECODE = Float32Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 })
const ENCODE = Uint8Array.from({ length: 4096 }, (_, i) => { const v = i / 4095; return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)) })

/**
 * Colour is stored divided by its mean (0.5 = the mean): the shader decides how bright and what colour a surface is, the photograph only says
 * how it varies. Slow changes are taken out, they are what gives a repeated picture away.
 *   colour: rgb, height      bump: normal x, normal y, roughness, shade in the joints
 */
export async function loadAtlas(base: string, phone: boolean, onProgress?: (p: number) => void): Promise<Atlas> {
  const n = LAYERS.length, PX = phone ? 384 : 512, colour = new Uint8Array(PX * PX * 4 * n), bump = phone ? null : new Uint8Array(PX * PX * 4 * n)
  const info: Record<string, { size: number }> = await fetch(`${base}textures/textures.json`).then((r) => r.json()).catch(() => ({}))
  const canvas = typeof OffscreenCanvas === 'undefined' ? Object.assign(document.createElement('canvas'), { width: PX, height: PX }) : new OffscreenCanvas(PX, PX)
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D
  // open, copy, close: an open picture takes 4 MB, and a phone has no room for sixty of them
  const read = async (file: string): Promise<Uint8ClampedArray | null> => {
    const r = await fetch(`${base}textures/${file}.webp`).catch(() => null)
    if (!r?.ok) return null
    const picture = await createImageBitmap(await r.blob(), { resizeWidth: PX, resizeHeight: PX, resizeQuality: 'high', colorSpaceConversion: 'none' }).catch(() => null)
    if (!picture) return null
    ctx.drawImage(picture, 0, 0, PX, PX); picture.close()
    return ctx.getImageData(0, 0, PX, PX).data
  }
  const todo = [...LAYERS.keys()]
  let done = 0
  await Promise.all(Array.from({ length: phone ? 1 : 4 }, async () => {
    for (let layer = todo.shift(); layer !== undefined; layer = todo.shift()) {
      const name = LAYERS[layer]!, at = layer * PX * PX * 4, wide = (info[name]?.size ?? 2) > 8
      // the two pictures taken from the air cover 20 m: their slow changes are real stains and stay
      packColour(await read(`${name}_c`), at, wide ? 0.15 : 0.7)
      if (bump) { packRest(await read(`${name}_r`), at, bump); packNormal(await read(`${name}_n`), at, bump) }
      onProgress?.(++done / n)
    }
  }))
  return { colour: array(colour, PX, n, true), bump: bump && array(bump, PX, n, false), size: LAYERS.map((k) => info[k]?.size ?? 2) }

  function packColour(c: Uint8ClampedArray | null, at: number, even: number): void {
    const total = PX * PX * 4, G = 8, cell = PX / G, local = new Float64Array(G * G * 3), mean = [0, 0, 0]
    if (!c) { colour.fill(188, at, at + total); return }
    for (let i = 0; i < total; i += 4) {
      const q = i >> 2, g = (((q / PX) | 0) / cell | 0) * G + ((q % PX) / cell | 0)
      for (let k = 0; k < 3; k++) local[g * 3 + k]! += DECODE[c[i + k]!]!
    }
    for (let g = 0; g < G * G; g++) for (let k = 0; k < 3; k++) { local[g * 3 + k]! /= cell * cell; mean[k]! += local[g * 3 + k]! / (G * G) }
    for (let y = 0; y < PX; y++) {
      const gy = y / cell - 0.5, y0 = Math.floor(gy), fy = gy - y0, a = ((y0 + G) % G) * G, b = ((y0 + 1) % G) * G
      for (let x = 0; x < PX; x++) {
        const i = (y * PX + x) * 4, gx = x / cell - 0.5, x0 = Math.floor(gx), fx = gx - x0, l = (x0 + G) % G, m = (x0 + 1) % G
        let light = 0
        for (let k = 0; k < 3; k++) {
          const near = (local[(a + l) * 3 + k]! * (1 - fx) + local[(a + m) * 3 + k]! * fx) * (1 - fy) + (local[(b + l) * 3 + k]! * (1 - fx) + local[(b + m) * 3 + k]! * fx) * fy
          const v = DECODE[c[i + k]!]! / Math.max(1e-4, (1 - even) * mean[k]! + even * near)
          colour[at + i + k] = ENCODE[Math.min(4095, (v * 2047.5) | 0)]!; light += v
        }
        // without a picture of the heights the bright grains are the high ones
        colour[at + i + 3] = Math.min(255, light * 42)
      }
    }
  }
  /** the third picture: red shade, green roughness, blue height */
  function packRest(r: Uint8ClampedArray | null, at: number, out: Uint8Array): void {
    for (let i = 0; i < PX * PX * 4; i += 4) { if (r) colour[at + i + 3] = r[i + 2]!; out[at + i + 2] = r ? r[i + 1]! : 220; out[at + i + 3] = r ? r[i]! : 255 }
  }
  function packNormal(p: Uint8ClampedArray | null, at: number, out: Uint8Array): void {
    for (let i = 0; i < PX * PX * 4; i += 4) { out[at + i] = p ? p[i]! : 128; out[at + i + 1] = p ? p[i + 1]! : 128 }
  }
}

/** Once the chip has it the page need not keep it. (When the chip loses its memory the whole page starts again.) */
export function forgetTexture(t: THREE.Texture): void {
  t.onUpdate = () => { (t.image as { data: unknown }).data = null; t.onUpdate = null }
}

function array(data: Uint8Array, px: number, depth: number, srgb: boolean): THREE.DataArrayTexture {
  const t = new THREE.DataArrayTexture(data, px, px, depth)
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true
  return t
}

/**
 * Seamless noise, 512 pixels: r and g clouds of several sizes (the largest an eighth and a quarter of the picture), b slow waves, a fine grain.
 */
export function makeNoise(): THREE.DataTexture {
  const N = 512, data = new Uint8Array(N * N * 4), sum = new Float32Array(N * N)
  const channel = (k: number, seed: number, first: number, octaves: number, fall: number): void => {
    sum.fill(0)
    let cells = first, amp = 1, total = 0
    for (let o = 0; o < octaves; o++, cells *= 2, amp *= fall) {
      const step = N / cells, lattice = Float32Array.from({ length: cells * cells }, (_, i) => hash(i, seed * 131 + o) / 4294967296)
      const ease = Float32Array.from({ length: step }, (_, i) => { const f = i / step; return f * f * (3 - 2 * f) })
      for (let y = 0; y < N; y++) {
        const cy = (y / step) | 0, fy = ease[y % step]!, r0 = cy * cells, r1 = ((cy + 1) % cells) * cells
        for (let x = 0; x < N; x++) {
          const cx = (x / step) | 0, fx = ease[x % step]!, cx1 = (cx + 1) % cells
          const a = lattice[r0 + cx]!, b = lattice[r0 + cx1]!, c = lattice[r1 + cx]!, d = lattice[r1 + cx1]!
          sum[y * N + x]! += amp * (a + (b - a) * fx + (c - a + (a - b - c + d) * fx) * fy)
        }
      }
      total += amp
    }
    // spread the values so that the whole range is used
    for (let i = 0; i < N * N; i++) data[i * 4 + k] = Math.max(0, Math.min(255, ((sum[i]! / total - 0.5) * 1.7 + 0.5) * 255))
  }
  channel(0, 1, 8, 5, 0.55); channel(1, 2, 4, 5, 0.6); channel(2, 3, 8, 2, 0.4); channel(3, 4, 64, 3, 0.7)
  const t = new THREE.DataTexture(data, N, N)
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true
  return t
}

/** GLSL for both: `cTex` samples a photographed surface without a visible repeat, `cNoise` is the picture above. */
export const TEXTURES = /* glsl */ `
uniform sampler2DArray cColour;
#ifndef C_FLAT
uniform sampler2DArray cBump;
#endif
uniform sampler2D cClouds;
uniform float cSize[${LAYERS.length}];
${LAYERS.map((n, i) => `#define L_${n.toUpperCase()} ${i}`).join('\n')}
struct Tex { vec3 c; float h; vec2 n; float r; float ao; };
vec2 cDx, cDy;
vec4 cNoise(vec2 p) { return texture(cClouds, p); }
/* the picture repeats every L metres (its largest clouds are an eighth of that); two of them, turned against each other, never do */
vec4 cN(vec2 p, float L) {
#ifdef C_PHONE
  return texture(cClouds, p / L);
#else
  vec4 a = texture(cClouds, p / L), b = texture(cClouds, mat2(.8, .6, -.6, .8) * p / (L * 1.618) + .37);
  return clamp((a + b - 1.) * .74 + .5, 0., 1.);
#endif
}
/* p in metres; two copies of the picture, moved by chance, take turns every few metres; the higher grain wins at the seam */
Tex cTex(int layer, vec2 p) {
  float size = cSize[layer];
#ifdef C_PHONE
  // read in every picture: one copy
  vec4 one = texture(cColour, vec3(p / size, layer));
  return Tex(one.rgb * 2., one.a, vec2(0.), .9, 1.);
#else
  float k = textureGrad(cClouds, p * .021, cDx * .021, cDy * .021).b * 9., i = floor(k), f = k - i;
  vec2 uv = p / size, dx = cDx / size * .85, dy = cDy / size * .85, oa = fract(vec2(i * .3819 + .13, i * .7265)), ob = fract(vec2(i * .3819 + .5119, i * .7265 + .7265));
  vec4 ca = textureGrad(cColour, vec3(uv + oa, layer), dx, dy), cb = textureGrad(cColour, vec3(uv + ob, layer), dx, dy);
  float w = smoothstep(.3, .7, f + .5 * (cb.a - ca.a));
  vec4 c = mix(ca, cb, w);
  #ifdef C_FLAT
  return Tex(c.rgb * 2., c.a, vec2(0.), .9, 1.);
  #else
  vec4 b = mix(textureGrad(cBump, vec3(uv + oa, layer), dx, dy), textureGrad(cBump, vec3(uv + ob, layer), dx, dy), w);
  return Tex(c.rgb * 2., c.a, b.xy * 2. - 1., b.z, b.w);
  #endif
#endif
}
/* only the average is left of what is finer than a pixel */
const Tex cFlat = Tex(vec3(1.), .5, vec2(0.), .9, 1.);
vec3 cPaint(vec3 c) { return c * (c * (c * .305306011 + .682171111) + .012522878); }
`

export function textureUniforms(atlas: Atlas, noise: THREE.Texture): Record<string, THREE.IUniform> {
  return { cColour: { value: atlas.colour }, ...(atlas.bump ? { cBump: { value: atlas.bump } } : {}), cClouds: { value: noise }, cSize: { value: atlas.size } }
}
