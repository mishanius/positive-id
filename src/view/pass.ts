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
  private readonly scene = new THREE.Scene()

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

export function target(width: number, height: number, options: THREE.RenderTargetOptions = {}): Target {
  return new THREE.WebGLRenderTarget<THREE.Texture>(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)), {
    type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false, ...options,
  })
}
