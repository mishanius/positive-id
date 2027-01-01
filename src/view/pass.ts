/** A picture-wide step: one triangle that covers everything, drawn with one fragment shader. */
import * as THREE from 'three'

const triangle = new THREE.BufferGeometry()
triangle.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))
triangle.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 10)
const eye = new THREE.Camera()

const vertexShader = `in vec3 position; out vec2 uvAt; void main() { uvAt = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`

export type Target = THREE.WebGLRenderTarget<THREE.Texture>

export class Pass {
  readonly material: THREE.RawShaderMaterial
  readonly scene = new THREE.Scene()
  readonly eye = eye

  /** the shader gets `in vec2 uvAt` (0..1 from the bottom left) and writes `out vec4 o` */
  constructor(name: string, fragment: string, readonly uniforms: Record<string, THREE.IUniform>, options: Partial<THREE.ShaderMaterialParameters> = {}) {
    this.material = new THREE.RawShaderMaterial({
      name, uniforms, vertexShader, glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, toneMapped: false, ...options,
      fragmentShader: `precision highp float; precision highp int; precision highp sampler2D;\nin vec2 uvAt; layout(location = 0) out vec4 o;\n${fragment}`,
    })
    const mesh = new THREE.Mesh(triangle, this.material)
    mesh.frustumCulled = false
    this.scene.add(mesh)
  }

  draw(renderer: THREE.WebGLRenderer, target: Target | null): void {
    renderer.setRenderTarget(target)
    renderer.render(this.scene, eye)
  }
}

/**
 * A shadow map needs no colours, but the library cannot make a target without: they are taken off again. That is a third of its memory (4 MB on a phone), and nothing has to be carried there
 * with every picture. Call it before each drawing: after a lost chip everything is made anew.
 */
export function bare(renderer: THREE.WebGLRenderer, t: Target): void {
  // the library notes which colours it draws into: once it has done that, it does not ask again
  renderer.setRenderTarget(t)
  const gl = renderer.getContext() as WebGL2RenderingContext, made = renderer.properties.get(t) as { bare?: boolean }, colour = renderer.properties.get(t.texture) as { __webglTexture?: WebGLTexture }
  if (made.bare) return
  made.bare = true
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0); gl.drawBuffers([gl.NONE]); gl.deleteTexture(colour.__webglTexture ?? null)
}

/** for steps that keep a single number for each dot */
export const ONE: THREE.RenderTargetOptions = { format: THREE.RedFormat }
/** ten bits for each of three colours and two for the rest: half the room of half floats. The library has no name for the type, but takes that of the browser */
export const TEN = { type: 'UNSIGNED_INT_2_10_10_10_REV' as unknown as THREE.TextureDataType, internalFormat: 'RGB10_A2' } as const

export function target(width: number, height: number, options: THREE.RenderTargetOptions = {}): Target {
  return new THREE.WebGLRenderTarget<THREE.Texture>(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)), {
    type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false, ...options,
  })
}
