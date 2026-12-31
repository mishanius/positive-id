/** Reads known pictures from ASTC blocks through the graphics chip and compares numbers: colours, layer, smaller levels, cut-outs. */
import * as THREE from 'three'
import { blocksWork, loadBlocks, loadFlat } from '../../../src/load/blocks.ts'

async function main(): Promise<unknown> {
  const renderer = new THREE.WebGLRenderer({ antialias: false }), gl = renderer.getContext() as WebGL2RenderingContext
  const chip = gl.getExtension('WEBGL_debug_renderer_info'), who = chip ? gl.getParameter(chip.UNMASKED_RENDERER_WEBGL) as string : ''
  if (!blocksWork(gl)) return { works: false, who, compressed: gl.getSupportedExtensions()!.filter((e) => e.includes('compressed')) }
  const near = { min: THREE.NearestMipmapNearestFilter, mag: THREE.NearestFilter } as const
  const files = { srgb: await loadBlocks('blocks/srgb.bin', near), data: await loadBlocks('blocks/data.bin', near), cover: await loadBlocks('blocks/cover.bin', near), flat: await loadFlat('blocks/flat.bin', near) }
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType }), camera = new THREE.Camera(), px = new Float32Array(4)
  const wear = (kind: string, where: string) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { t: { value: null }, at: { value: new THREE.Vector4() } }, vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: `uniform mediump ${kind} t; uniform vec4 at; out vec4 o; void main() { o = textureLod(t, at.${where}, at.w); }` })
  const array = wear('sampler2DArray', 'xyz'), flat = wear('sampler2D', 'xy'), card = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), array), scene = new THREE.Scene().add(card)
  /** linear value at u, v (from the first row down), layer, level */
  const read = (t: THREE.Texture, u: number, v: number, layer: number, level: number): number[] => {
    const material = card.material = t === files.flat ? flat : array
    material.uniforms.t!.value = t; (material.uniforms.at!.value as THREE.Vector4).set(u, v, layer, level)
    renderer.setRenderTarget(target); renderer.render(scene, camera); renderer.readRenderTargetPixels(target, 0, 0, 1, 1, px); return [...px]
  }
  const light = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
  const bars = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [128, 128, 128], [30, 60, 120], [200, 180, 140], [255, 255, 255], [0, 0, 0]], rows: [string, number][] = []
  const check = (name: string, got: number[], want: number[]) => rows.push([name, Math.max(...want.map((w, i) => Math.abs(got[i]! - w)))])
  bars.forEach((c, i) => {
    const u = ((i % 4) + 0.5) / 4, v = i < 4 ? 0.25 : 0.75
    check(`srgb bar ${i}`, read(files.srgb, u, v, 0, 0), c.map(light)); check(`upside down ${i}`, read(files.srgb, u, 1 - v, 2, 0), c.map(light)); check(`data bar ${i}`, read(files.data, u, v, 0, 0), c.map((x) => x / 255)); check(`flat bar ${i}`, read(files.flat, u, v, 0, 0), c.map(light))
  })
  for (const level of [1, 2, 4, 6]) { check(`stripes srgb level ${level}`, read(files.srgb, 0.4, 0.4, 1, level), [0.5, 0.5, 0.5]); check(`stripes data level ${level}`, read(files.data, 0.4, 0.4, 1, level), [0.5, 0.5, 0.5]) }
  check('flat, half as wide', read(files.flat, 0.125, 0.25, 0, 1), bars[0]!.map(light))
  for (const level of [3, 4, 6]) check(`cut-out level ${level}`, read(files.cover, 0.3, 0.6, 0, level), [light(90), light(160), light(40), 0.5])
  return { works: true, who, worst: [...rows].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([n, e]) => `${n}: ${e.toFixed(3)}`), good: rows.filter((r) => r[1] < 0.03).length, of: rows.length, gl: gl.getError(), given_back: files.srgb.mipmaps.length === 0 }
}
main().then((r) => Object.assign(window, { result: r }), (e: Error) => Object.assign(window, { result: { failed: e.stack } }))
