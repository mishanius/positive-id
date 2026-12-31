/** Reads the finished models and pictures of cars, trees and things. */
import * as THREE from 'three'
import { askChip } from '../../load/blocks.ts'

/** `phone`: fewer triangles; `blocks`: its chip reads finished blocks (src/load/blocks.ts), so everything comes in the size a phone shows; left out: a phone is asked here */
export interface Options { phone?: boolean; blocks?: boolean }
export const settled = ({ phone = false, blocks = phone && askChip() }: Options): Required<Options> => ({ phone, blocks })

/** Something that is asked for once, by whoever needs it first. When the line breaks, the next one who asks some seconds later starts it again. */
export function once(name: string, work: () => Promise<void>): () => Promise<void> {
  let run: Promise<void> | null = null
  return () => (run ??= work().catch((e) => { console.error(`${name} did not load`, e); setTimeout(() => { run = null }, 8000) }))
}

/** once the graphics chip has the numbers, the copy in memory is only a burden: phones close pages that keep too much */
function forget(this: THREE.BufferAttribute | THREE.InterleavedBuffer): void { this.array = new (this.array.constructor as Int16ArrayConstructor)(0) }

/** in the shader places are parts of so many metres: the first line of every `vertex` multiplies them */
export interface Meshes<T> { about: T; shapes: Record<string, THREE.BufferGeometry> }

/** All meshes of a file of tools/models/buffers.py. They are stretches of the same few buffers, which go to the graphics chip as they came. */
export async function loadMeshes<T>(url: string, metres: number): Promise<Meshes<T>> {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${url}: ${r.status}`)
  const file = await r.arrayBuffer(), view = new DataView(file), length = view.getUint32(4, true), text = new TextDecoder()
  if (text.decode(new Uint8Array(file, 0, 4)) !== 'PIDG') throw new Error(`${url}: not a file of meshes`)
  const head = JSON.parse(text.decode(new Uint8Array(file, 8, length))) as { metres: number; buffers: Record<'place' | 'normal' | 'uv' | 'colour' | 'index', [number, number]>; meshes: Record<string, [number, number]>; about: T }
  if (head.metres !== metres) throw new Error(`${url}: made for ${head.metres} m`)
  const at = (k: keyof typeof head.buffers): [ArrayBuffer, number, number] => [file, 8 + length + head.buffers[k][0], head.buffers[k][1]], total = Object.values(head.meshes).reduce((n, m) => n + m[1], 0)
  const [b, from, bytes] = at('index'), place = at('place'), normal = at('normal'), uv = at('uv'), colour = at('colour')
  const places = new THREE.InterleavedBuffer(new Int16Array(place[0], place[1], place[2] / 2), 4), index = new THREE.BufferAttribute(bytes === total * 2 ? new Uint16Array(b, from, total) : new Uint32Array(b, from, total), 1)
  const attributes = {
    position: new THREE.InterleavedBufferAttribute(places, 3, 0, true), aPart: new THREE.InterleavedBufferAttribute(places, 1, 3, false), normal: new THREE.BufferAttribute(new Int8Array(...normal), 4, true),
    uv: new THREE.BufferAttribute(new Uint16Array(uv[0], uv[1], uv[2] / 2), 2, true), color: new THREE.BufferAttribute(new Uint8Array(...colour), 4, true),
  }
  for (const buffer of [places, index, attributes.normal, attributes.uv, attributes.color]) buffer.onUpload(forget)
  const shapes: Meshes<T>['shapes'] = {}
  for (const [name, [first, count]] of Object.entries(head.meshes)) {
    const g = shapes[name] = new THREE.BufferGeometry()
    g.setIndex(index); g.setDrawRange(first, count)
    for (const [k, a] of Object.entries(attributes)) g.setAttribute(k, a)
  }
  return { about: head.about, shapes }
}

/** a shape that is drawn many times: it shares the corners and gets lists of its own */
export function many(shape: THREE.BufferGeometry): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry()
  g.setIndex(shape.index); g.setDrawRange(shape.drawRange.start, shape.drawRange.count); g.instanceCount = 0
  // three asks for it when it sorts; the corners are gone from memory by then
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5)
  for (const [name, a] of Object.entries(shape.attributes)) g.setAttribute(name, a)
  return g
}
export const triangles = (shape: THREE.BufferGeometry): number => (Number.isFinite(shape.drawRange.count) ? shape.drawRange.count : shape.index!.count) / 3

/** a picture for chips that cannot read blocks; `size` unpacks it smaller than it is */
export async function loadPicture(url: string, { linear = false, size = 0 } = {}): Promise<THREE.Texture> {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${url}: ${r.status}`)
  const keep = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' } as const, image = await createImageBitmap(await r.blob(), size ? { ...keep, resizeWidth: size, resizeHeight: size, resizeQuality: 'high' } : keep), t = new THREE.Texture(image)
  t.flipY = false; t.anisotropy = size ? 2 : 8; t.colorSpace = linear ? THREE.NoColorSpace : THREE.SRGBColorSpace; t.needsUpdate = true
  t.onUpdate = () => { image.close(); t.onUpdate = null }
  return t
}

/**
 * Keeps the triangles of one picture under a limit, before anything is drawn. Every instance says at which `stretch` of the limits it falls to the next
 * simpler level and what that saves; the smallest stretch that fits is taken. It depends on the picture alone, so levels do not swing to and fro.
 */
export class Budget {
  /** eighths of an octave, up to 2^8 */
  static readonly STEPS = 64
  private readonly saved = new Float64Array(Budget.STEPS + 1)
  private total = 0
  readonly limit: number
  constructor(limit: number) { this.limit = limit }
  clear(): void { this.saved.fill(0); this.total = 0 }
  /** `scale`: pixels a metre, `from`: limits of the levels, `triangles`: of each level (one more than limits, or the last is nothing), `times`: so many of them */
  count(scale: number, from: readonly number[], triangles: readonly number[], first: number, times = 1): void {
    let level = first
    while (level < from.length && scale < from[level]!) level++
    this.total += (triangles[level] ?? 0) * times
    for (; level < from.length; level++) {
      const step = Math.ceil(Math.log2(scale / Math.max(from[level]!, 1e-3)) * 8 + 1e-3)
      if (step > Budget.STEPS) break
      this.saved[Math.max(step, 0)]! += ((triangles[level] ?? 0) - (triangles[level + 1] ?? 0)) * times
    }
  }
  stretch(): number {
    let t = this.total, k = 0
    while (t > this.limit && k < Budget.STEPS) t -= this.saved[++k]!
    return 2 ** (k / 8)
  }
}
