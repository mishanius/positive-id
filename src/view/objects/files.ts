/** Reads the packed models and pictures of cars, trees and things. */
import * as THREE from 'three'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

/** triangles with places in metres; the rest stays packed in bytes */
export interface Shape { count: number; position: Float32Array; normal: Int8Array; uv: Uint16Array; colour: Uint8Array; index: Uint32Array }

/** all meshes of a glb by name */
export async function loadShapes(url: string): Promise<Record<string, Shape>> {
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url), out: Record<string, Shape> = {}
  gltf.scene.updateMatrixWorld(true)
  gltf.scene.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    const g = mesh.geometry, p = g.getAttribute('position'), n = p.count, v = new THREE.Vector3()
    const pack = (name: string, size: number, full: number, empty: number): number[] => {
      const a = g.getAttribute(name), to = new Array<number>(n * size).fill(empty)
      if (a) for (let i = 0; i < n; i++) for (let k = 0; k < Math.min(size, a.itemSize); k++) to[i * size + k] = Math.round(a.getComponent(i, k) * full)
      return to
    }
    const position = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld).toArray(position, i * 3)
    out[mesh.name] = { count: n, position, normal: Int8Array.from(pack('normal', 4, 127, 0)), uv: Uint16Array.from(pack('uv', 2, 65535, 0)), colour: Uint8Array.from(pack('color', 4, 255, 255)), index: Uint32Array.from(g.index!.array) }
  })
  return out
}

/** once the graphics chip has the numbers, the copy in memory is only a burden: phones close pages that keep too much */
function forget(this: THREE.BufferAttribute): void { (this as { array: unknown }).array = null }

/** at most `n` at the same time, so that not everything is unpacked in memory at once */
export async function few<T, U>(list: T[], n: number, work: (t: T) => Promise<U>): Promise<U[]> {
  const out: U[] = []; let next = 0
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (next < list.length) { const i = next++; out[i] = await work(list[i]!) } }))
  return out
}

/** one geometry out of several shapes; `move` changes places and normals of a shape, `part` is written to its corners as `aPart` */
export function join(parts: { shape: Shape; part?: number; move?: THREE.Matrix4 }[]): THREE.BufferGeometry {
  const n = parts.reduce((a, p) => a + p.shape.count, 0), m = parts.reduce((a, p) => a + p.shape.index.length, 0), g = new THREE.BufferGeometry()
  const position = new Float32Array(n * 3), normal = new Int8Array(n * 4), uv = new Uint16Array(n * 2), colour = new Uint8Array(n * 4), part = new Uint8Array(n), index = n < 65536 ? new Uint16Array(m) : new Uint32Array(m)
  let at = 0, to = 0
  const v = new THREE.Vector3(), turn = new THREE.Matrix3()
  for (const { shape: s, part: k = 0, move } of parts) {
    position.set(s.position, at * 3); normal.set(s.normal, at * 4); uv.set(s.uv, at * 2); colour.set(s.colour, at * 4); part.fill(k, at, at + s.count)
    if (move) {
      turn.setFromMatrix4(move)
      for (let i = at; i < at + s.count; i++) {
        v.fromArray(position, i * 3).applyMatrix4(move).toArray(position, i * 3)
        v.set(normal[i * 4]!, normal[i * 4 + 1]!, normal[i * 4 + 2]!).applyMatrix3(turn).normalize().multiplyScalar(127).round().toArray(normal, i * 4)
      }
    }
    for (let i = 0; i < s.index.length; i++) index[to + i] = s.index[i]! + at
    at += s.count; to += s.index.length
  }
  const add = (name: string, a: THREE.TypedArray, size: number, bytes = false) => { const b = new THREE.BufferAttribute(a, size, bytes); b.onUpload(forget); g.setAttribute(name, b) }
  add('position', position, 3); add('normal', normal, 4, true); add('uv', uv, 2, true); add('color', colour, 4, true); add('aPart', part, 1)
  g.setIndex(new THREE.BufferAttribute(index, 1)); g.index!.onUpload(forget)
  return g
}

/** a picture; `size` unpacks it smaller than it is (phones) */
export async function loadPicture(url: string, options: { size?: [number, number]; linear?: boolean; smooth?: number } = {}): Promise<THREE.Texture> {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${url}: ${r.status}`)
  const { size, linear, smooth = 8 } = options, keep = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' } as const
  const image = await createImageBitmap(await r.blob(), size ? { ...keep, resizeWidth: size[0], resizeHeight: size[1], resizeQuality: 'high' } : keep)
  const t = new THREE.Texture(image)
  t.flipY = false; t.anisotropy = size ? 2 : smooth; t.colorSpace = linear ? THREE.NoColorSpace : THREE.SRGBColorSpace; t.needsUpdate = true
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
  constructor(readonly limit: number) {}
  clear(): void { this.saved.fill(0); this.total = 0 }
  /** `scale`: pixels a metre, `from`: limits of the levels, `triangles`: of each level (one more than limits, or the last is nothing) */
  count(scale: number, from: readonly number[], triangles: readonly number[], first: number): void {
    let level = first
    while (level < from.length && scale < from[level]!) level++
    this.total += triangles[level] ?? 0
    for (; level < from.length; level++) {
      const step = Math.ceil(Math.log2(scale / Math.max(from[level]!, 1e-3)) * 8 + 1e-3)
      if (step > Budget.STEPS) break
      this.saved[Math.max(step, 0)]! += (triangles[level] ?? 0) - (triangles[level + 1] ?? 0)
    }
  }
  stretch(): number {
    let t = this.total, k = 0
    while (t > this.limit && k < Budget.STEPS) t -= this.saved[++k]!
    return 2 ** (k / 8)
  }
}
