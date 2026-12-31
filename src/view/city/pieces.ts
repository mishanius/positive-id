/**
 * Many pieces of one geometry in one draw call; what is out of sight is left out, for the camera and for the sun alike. It does what three's
 * BatchedMesh does (the renderer asks for these very fields), but the pieces lie in one buffer from the start and are never copied: a phone has
 * neither the memory nor the time for that while the game loads.
 */
import * as THREE from 'three'

/** a run of indices and the ball around what they draw */
export interface Range { start: number; count: number; x: number; y: number; z: number; r: number }

const frustum = new THREE.Frustum(), both = new THREE.Matrix4()

export class Pieces extends THREE.Mesh<THREE.BufferGeometry, THREE.Material> {
  readonly isBatchedMesh = true
  readonly _multiDrawStarts: Int32Array
  readonly _multiDrawCounts: Int32Array
  _multiDrawCount = 0
  readonly _matricesTexture = null
  readonly _indirectTexture = null
  readonly _colorsTexture = null
  private readonly ranges: Range[]
  private readonly shown: Uint8Array
  private readonly bytes: number

  /** `all`: every piece is there from the start, otherwise none until `show` */
  constructor(geometry: THREE.BufferGeometry, ranges: Range[], made: { material: THREE.Material; depth: THREE.Material }, casts: boolean, all = true, matrix?: THREE.Matrix4) {
    super(geometry, made.material)
    this.bytes = geometry.getIndex()!.array.BYTES_PER_ELEMENT
    if (matrix) { this.matrixAutoUpdate = false; this.matrix.copy(matrix); this.matrixWorldNeedsUpdate = true }
    this.ranges = ranges
    this._multiDrawStarts = new Int32Array(ranges.length); this._multiDrawCounts = new Int32Array(ranges.length)
    // nothing before somebody has decided: the first picture of a phone must not be the heaviest one
    this.shown = new Uint8Array(ranges.length).fill(all ? 1 : 0)
    this.frustumCulled = false; this.castShadow = casts; this.customDepthMaterial = made.depth
    this.onBeforeRender = (_r, _s, camera) => this.cull(camera)
  }

  show(piece: number, yes: boolean): void { this.shown[piece] = yes ? 1 : 0 }

  cull(camera: THREE.Camera): void {
    frustum.setFromProjectionMatrix(both.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem)
    const p = frustum.planes, list = this.ranges
    let n = 0
    for (let i = 0; i < list.length; i++) {
      if (!this.shown[i]) continue
      const q = list[i]!
      let seen = true
      for (let k = 0; k < 6 && seen; k++) { const e = p[k]!; seen = e.normal.x * q.x + e.normal.y * q.y + e.normal.z * q.z + e.constant >= -q.r }
      if (!seen) continue
      // offsets are in bytes; pieces that follow each other are drawn as one
      const at = q.start * this.bytes
      if (n && this._multiDrawStarts[n - 1]! + this._multiDrawCounts[n - 1]! * this.bytes === at) this._multiDrawCounts[n - 1]! += q.count
      else { this._multiDrawStarts[n] = at; this._multiDrawCounts[n] = q.count; n++ }
    }
    this._multiDrawCount = n
  }
}
