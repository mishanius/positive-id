/**
 * Pictures that come as finished ASTC blocks with all their smaller levels (tools/pack/blocks.py). The graphics chip takes them as they are:
 * nothing is unpacked, and they need an eighth of the memory. Phones read them, many computers do not: ask `blocksWork` first.
 *
 *   const cars = await loadBlocks(`${base}vehicles/cars.bin`, { anisotropy: 2 })
 *   uniform mediump sampler2DArray tCars;      texture(tCars, vec3(uv, layer))
 */
import * as THREE from 'three'

export function blocksWork(gl: WebGL2RenderingContext | WebGLRenderingContext): boolean {
  return gl.getExtension('WEBGL_compressed_texture_astc') !== null
}

export interface BlockOptions { wrap?: THREE.Wrapping; min?: THREE.MinificationTextureFilter; mag?: THREE.MagnificationTextureFilter; anisotropy?: number }

const FORMAT: Record<string, THREE.CompressedPixelFormat> = {
  '4x4': THREE.RGBA_ASTC_4x4_Format, '5x5': THREE.RGBA_ASTC_5x5_Format, '6x5': THREE.RGBA_ASTC_6x5_Format, '6x6': THREE.RGBA_ASTC_6x6_Format, '8x5': THREE.RGBA_ASTC_8x5_Format, '8x6': THREE.RGBA_ASTC_8x6_Format,
  '8x8': THREE.RGBA_ASTC_8x8_Format, '10x8': THREE.RGBA_ASTC_10x8_Format, '10x10': THREE.RGBA_ASTC_10x10_Format, '12x12': THREE.RGBA_ASTC_12x12_Format,
}

/** an array texture out of the bytes of a file; one picture is an array with one layer */
export function blocksTexture(file: ArrayBuffer, options: BlockOptions = {}, name = 'blocks'): THREE.CompressedArrayTexture {
  const head = new DataView(file, 0, 16), magic = String.fromCharCode(...new Uint8Array(file, 0, 4))
  const [bw, bh, srgb, count] = [4, 5, 6, 7].map((i) => head.getUint8(i)) as [number, number, number, number], [width, height, layers] = [8, 10, 12].map((i) => head.getUint16(i, true)) as [number, number, number]
  const format = FORMAT[`${bw}x${bh}`]
  if (magic !== 'PIDB' || !format) throw new Error(`${name}: not a file of blocks`)
  const levels: { data: Uint8Array; width: number; height: number }[] = []
  let at = 16
  for (let i = 0; i < count; i++) {
    const w = Math.max(width >> i, 1), h = Math.max(height >> i, 1), bytes = Math.ceil(w / bw) * Math.ceil(h / bh) * 16 * layers
    levels.push({ data: new Uint8Array(file, at, bytes), width: w, height: h }); at += bytes
  }
  if (at !== file.byteLength) throw new Error(`${name}: ${file.byteLength} bytes, ${at} expected`)
  const t = new THREE.CompressedArrayTexture(levels, width, height, layers, format)
  t.name = name; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.wrapS = t.wrapT = options.wrap ?? THREE.RepeatWrapping
  t.minFilter = options.min ?? THREE.LinearMipmapLinearFilter; t.magFilter = options.mag ?? THREE.LinearFilter; t.anisotropy = options.anisotropy ?? 1
  t.needsUpdate = true
  // the chip has its copy now: the bytes of the file are given back
  t.onUpdate = () => { t.mipmaps = []; t.onUpdate = null }
  return t
}

export async function loadBlocks(url: string, options: BlockOptions = {}): Promise<THREE.CompressedArrayTexture> {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${url}: ${r.status}`)
  return blocksTexture(await r.arrayBuffer(), options, url.split('/').pop())
}
