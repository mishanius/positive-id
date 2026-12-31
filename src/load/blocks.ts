/**
 * Pictures that come as finished ASTC blocks with all their smaller levels (tools/pack/blocks.py). The graphics chip takes them as they are:
 * nothing is unpacked, and they need an eighth of the memory. Phones read them, many computers do not: ask `blocksWork` first.
 *
 *   const cars = await loadBlocks(`${base}vehicles/pictures.bin`, { anisotropy: 2 })
 *   uniform mediump sampler2DArray tCars;      texture(tCars, vec3(uv, layer))
 *
 * A file with one layer can be a flat picture too (`loadFlat`, sampler2D). In Safari every KIND of texture that a shader reads costs 200 ms when it is
 * built; the shadow and the sky are flat, so whatever the first picture needs is flat as well.
 */
import * as THREE from 'three'

export function blocksWork(gl: WebGL2RenderingContext | WebGLRenderingContext): boolean {
  return gl.getExtension('WEBGL_compressed_texture_astc') !== null
}

let answer: boolean | undefined
/** the same for whoever has no renderer at hand: asks a small picture of its own, once, and gives it back */
export function askChip(): boolean {
  if (answer !== undefined) return answer
  const gl = document.createElement('canvas').getContext('webgl2')
  answer = !!gl && blocksWork(gl); gl?.getExtension('WEBGL_lose_context')?.loseContext()
  return answer
}

export interface BlockOptions { wrap?: THREE.Wrapping; min?: THREE.MinificationTextureFilter; mag?: THREE.MagnificationTextureFilter; anisotropy?: number }

const FORMAT: Record<string, THREE.CompressedPixelFormat> = {
  '4x4': THREE.RGBA_ASTC_4x4_Format, '5x5': THREE.RGBA_ASTC_5x5_Format, '6x5': THREE.RGBA_ASTC_6x5_Format, '6x6': THREE.RGBA_ASTC_6x6_Format, '8x5': THREE.RGBA_ASTC_8x5_Format, '8x6': THREE.RGBA_ASTC_8x6_Format,
  '8x8': THREE.RGBA_ASTC_8x8_Format, '10x8': THREE.RGBA_ASTC_10x8_Format, '10x10': THREE.RGBA_ASTC_10x10_Format, '12x12': THREE.RGBA_ASTC_12x12_Format,
}

interface Blocks { width: number; height: number; layers: number; srgb: boolean; format: THREE.CompressedPixelFormat; levels: { data: Uint8Array; width: number; height: number }[] }
function read(file: ArrayBuffer, name: string): Blocks {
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
  return { width, height, layers, srgb: srgb === 1, format, levels }
}
function dress<T extends THREE.CompressedTexture>(t: T, srgb: boolean, options: BlockOptions, name: string): T {
  t.name = name; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.wrapS = t.wrapT = options.wrap ?? THREE.RepeatWrapping
  t.minFilter = options.min ?? THREE.LinearMipmapLinearFilter; t.magFilter = options.mag ?? THREE.LinearFilter; t.anisotropy = options.anisotropy ?? 1
  t.needsUpdate = true
  // the chip has its copy now: the bytes of the file are given back
  t.onUpdate = () => { t.mipmaps = []; t.onUpdate = null }
  return t
}

/** an array texture out of the bytes of a file; one picture is an array with one layer */
export function blocksTexture(file: ArrayBuffer, options: BlockOptions = {}, name = 'blocks'): THREE.CompressedArrayTexture {
  const b = read(file, name)
  return dress(new THREE.CompressedArrayTexture(b.levels, b.width, b.height, b.layers, b.format), b.srgb, options, name)
}
/** the only layer of a file as a flat picture */
export function flatTexture(file: ArrayBuffer, options: BlockOptions = {}, name = 'blocks'): THREE.CompressedTexture {
  const b = read(file, name)
  if (b.layers !== 1) throw new Error(`${name}: ${b.layers} layers are not flat`)
  return dress(new THREE.CompressedTexture(b.levels, b.width, b.height, b.format), b.srgb, options, name)
}

async function bytes(url: string): Promise<ArrayBuffer> {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${url}: ${r.status}`)
  return r.arrayBuffer()
}
export const loadBlocks = async (url: string, options: BlockOptions = {}): Promise<THREE.CompressedArrayTexture> => blocksTexture(await bytes(url), options, url.split('/').pop())
export const loadFlat = async (url: string, options: BlockOptions = {}): Promise<THREE.CompressedTexture> => flatTexture(await bytes(url), options, url.split('/').pop())
