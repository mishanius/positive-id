/**
 * Builds the shaders a few at a time. A shader is finished only when something is drawn with it, into the same kind of target as later:
 * so every material gets one empty triangle in a tiny picture. All of them at once make the page stand still for many seconds, and a phone
 * closes it. Two at a time with an empty frame after each, the loading bar moves and nothing is ever long.
 */
import * as THREE from 'three'
import { target, type Pass, type Target } from './pass.ts'

const breathe = (): Promise<void> => new Promise((next) => { requestAnimationFrame(() => setTimeout(next)) })
const camera = new THREE.PerspectiveCamera(), nothing = (normals: boolean): THREE.BufferGeometry => {
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(9), 3))
  return normals ? g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(9), 3)) : g
}
/** builds one shader and draws one dot with it */
export type Chore = () => Promise<void>

export class WarmUp {
  private readonly lit: Target
  private readonly dark: Target
  private readonly plain = target(8, 8)
  private readonly bare = nothing(false)
  private readonly dot = nothing(true)
  private readonly had = new Set<string>()

  /** `samples` as in the real picture, `short` as in the real shadow map */
  constructor(private readonly renderer: THREE.WebGLRenderer, samples: number, short: boolean) {
    this.lit = target(8, 8, { samples, depthBuffer: true })
    this.dark = new THREE.WebGLRenderTarget<THREE.Texture>(8, 8, { format: THREE.RedFormat, depthBuffer: true, depthTexture: new THREE.DepthTexture(8, 8, short ? THREE.UnsignedShortType : THREE.UnsignedIntType), generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
  }

  /** what the things in `objects` need: the library builds another shader for every kind of mesh (alone, many, many of different shapes), and one more where there are no normals */
  meshes(objects: readonly THREE.Object3D[]): Chore[] {
    const chores: Chore[] = []
    for (const object of objects) object.traverse((o) => {
      const m = o as THREE.InstancedMesh, mixed = (o as THREE.BatchedMesh).isBatchedMesh === true
      if (!m.isMesh) return
      // what is seen by the sun only never needs its colours
      if (m.layers.isEnabled(0)) for (const wear of [m.material].flat()) this.one(chores, m, wear, mixed, this.lit)
      if (m.customDepthMaterial && (m.castShadow || mixed)) this.one(chores, m, m.customDepthMaterial, mixed, this.dark)
    })
    return chores
  }

  private one(chores: Chore[], m: THREE.InstancedMesh, wear: THREE.Material, mixed: boolean, into: Target): void {
    const many = m.isInstancedMesh, normals = mixed || !!m.geometry.attributes.normal, key = `${wear.uuid} ${many} ${many && !!m.instanceColor} ${normals}`
    if (this.had.has(key)) return
    this.had.add(key)
    const shape = normals ? this.dot : this.bare, coloured = many && !!m.instanceColor
    chores.push(async () => {
      const one = many ? new THREE.InstancedMesh(shape, wear, 1) : new THREE.Mesh(shape, wear)
      if (one instanceof THREE.InstancedMesh) { one.setMatrixAt(0, new THREE.Matrix4()); if (coloured) one.setColorAt(0, new THREE.Color()) }
      one.frustumCulled = false
      await this.draw(new THREE.Scene().add(one), camera, into)
      if (one instanceof THREE.InstancedMesh) one.dispose()
    })
  }

  /** picture-wide steps; `screen`: those that draw to the page itself */
  passes(list: readonly Pass[], screen: readonly Pass[] = []): Chore[] {
    return [...list, ...screen].map((p) => () => this.draw(p.scene, p.eye, screen.includes(p) ? null : this.plain))
  }

  private async draw(scene: THREE.Scene, eye: THREE.Camera, into: Target | null): Promise<void> {
    const r = this.renderer
    r.setRenderTarget(into)
    await r.compileAsync(scene, eye)
    r.setRenderTarget(into)
    // on the page itself only one dot in a corner
    if (!into) { r.setViewport(0, 0, 1, 1); r.setScissor(0, 0, 1, 1); r.setScissorTest(true) }
    r.render(scene, eye)
    if (!into) { const s = r.getSize(new THREE.Vector2()); r.setScissorTest(false); r.setViewport(0, 0, s.x, s.y) }
    r.setRenderTarget(null)
  }

  /** `few`: how many may be in the air at the same time */
  async run(chores: Chore[], few: number, onProgress: (share: number) => void): Promise<void> {
    for (let i = 0; i < chores.length; i += few) {
      await Promise.all(chores.slice(i, i + few).map((c) => c()))
      onProgress(Math.min(1, (i + few) / chores.length))
      await breathe()
    }
  }

  dispose(): void { for (const t of [this.lit, this.dark, this.plain]) t.dispose(); this.bare.dispose(); this.dot.dispose() }
}
