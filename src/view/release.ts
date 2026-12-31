import * as THREE from 'three'

/** smaller things may be written again later, and are not worth it */
const LEAST = 1 << 20

/**
 * Drops the copies that three.js keeps of everything the graphics chip has received, at the moment it has received it. On a
 * phone they are most of the memory of the page. What changes later stays: lists of instances, and small textures.
 */
export function release(objects: readonly THREE.Object3D[]): void {
  const seen = new Set<unknown>()
  const forget = function (this: { array: ArrayLike<number> }): void { this.array = new (this.array.constructor as Float32ArrayConstructor)(0) }
  const buffer = (b: THREE.BufferAttribute | THREE.InterleavedBuffer): void => { if (b.usage === THREE.StaticDrawUsage) b.onUpload(forget as () => void) }
  const texture = (t: unknown): void => {
    if (!(t instanceof THREE.DataTexture || t instanceof THREE.DataArrayTexture || t instanceof THREE.Data3DTexture) || seen.has(t)) return
    seen.add(t)
    const image = t.image as { data: ArrayBufferView | null }
    if (!image.data || image.data.byteLength < LEAST || t.onUpdate) return
    t.onUpdate = () => { image.data = null; t.onUpdate = null }
  }
  for (const object of objects) object.traverse((o) => {
    const { geometry: g, material, customDepthMaterial } = o as THREE.Mesh
    if (!g) return
    // three.js asks for the size of a thing when it sorts and culls, and can no longer count it afterwards
    if (!g.boundingSphere && g.attributes.position) g.computeBoundingSphere()
    for (const a of [...Object.values(g.attributes), g.index]) {
      if (!a || seen.has(a)) continue
      seen.add(a)
      if (a instanceof THREE.InterleavedBufferAttribute) { if (!(a.data instanceof THREE.InstancedInterleavedBuffer) && !seen.has(a.data)) { seen.add(a.data); buffer(a.data) } } else if (a instanceof THREE.BufferAttribute && !(a instanceof THREE.InstancedBufferAttribute)) buffer(a)
    }
    for (const m of [material, customDepthMaterial].flat()) for (const u of Object.values((m as THREE.ShaderMaterial | undefined)?.uniforms ?? {})) texture(u?.value)
  })
}
