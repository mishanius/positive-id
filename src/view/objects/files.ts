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
  g.setAttribute('position', new THREE.BufferAttribute(position, 3)); g.setAttribute('normal', new THREE.BufferAttribute(normal, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true))
  g.setAttribute('color', new THREE.BufferAttribute(colour, 4, true)); g.setAttribute('aPart', new THREE.BufferAttribute(part, 1)); g.setIndex(new THREE.BufferAttribute(index, 1))
  return g
}

/** a colour picture; on a phone at half size */
export async function loadPicture(url: string, phone: boolean, linear = false): Promise<THREE.Texture> {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${url}: ${r.status}`)
  const blob = await r.blob(), keep = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' } as const
  let image = await createImageBitmap(blob, keep)
  if (phone && image.width > 512) { const half = { resizeWidth: image.width / 2, resizeHeight: image.height / 2, resizeQuality: 'high' } as const; image.close(); image = await createImageBitmap(blob, { ...keep, ...half }) }
  const t = new THREE.Texture(image)
  t.flipY = false; t.anisotropy = phone ? 2 : 8; t.colorSpace = linear ? THREE.NoColorSpace : THREE.SRGBColorSpace; t.needsUpdate = true
  // the picture is on the graphics chip now, the copy in memory is not needed any more
  t.onUpdate = () => { image.close(); t.onUpdate = null }
  return t
}
