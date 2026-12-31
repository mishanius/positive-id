/** Does every kind of material compile and draw? Straight to the canvas, as a builder's own test page would do it. */
import * as THREE from 'three'
import { shared, surfaceMaterial } from '../surface.ts'

const errors: string[] = []
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
renderer.debug.onShaderError = (gl, program, vs, fs) => {
  errors.push(gl.getProgramInfoLog(program) + '\n' + gl.getShaderInfoLog(vs) + '\n' + gl.getShaderInfoLog(fs))
}
renderer.setSize(innerWidth, innerHeight); document.body.append(renderer.domElement)
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(20, innerWidth / innerHeight, 1, 500)
camera.position.set(30, 34, 40); camera.lookAt(0, 1, 0)
const add = (g: THREE.BufferGeometry, m: ReturnType<typeof surfaceMaterial>, x = 0, y = 0, z = 0) => {
  const mesh = new THREE.Mesh(g, m.material); mesh.position.set(x, y, z); mesh.customDepthMaterial = m.depth; mesh.castShadow = true; scene.add(mesh); return mesh
}
const ground = surfaceMaterial({ name: 'ground', surface: 's.albedo = vec3(.12) * (.7 + .6 * sfFbm(vWorld.xz * 2.)); s.roughness = .9; s.sunWarm = 14.;' })
add(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), ground)
const paint = surfaceMaterial({ name: 'paint', surface: 's.albedo = vec3(.5, .05, .04); s.roughness = .35; s.clearcoat = 1.; s.mirror = .25;' })
add(new THREE.SphereGeometry(2, 48, 24), paint, -6, 2, 0)
const metal = surfaceMaterial({ name: 'metal', surface: 's.albedo = vec3(.8); s.metal = 1.; s.roughness = .3;' })
add(new THREE.SphereGeometry(2, 48, 24), metal, -1, 2, 0)
const moved = surfaceMaterial({
  name: 'world', world: true, vertexHead: 'varying float vHigh;', vertex: 'P = P * vec3(1., 1.5, 1.) + vec3(5., 3., 0.); vHigh = P.y;', fragmentHead: 'varying float vHigh;',
  surface: 's.albedo = mix(vec3(.7, .6, .45), vec3(.3, .5, .7), vHigh / 6.);',
})
add(new THREE.BoxGeometry(3, 4, 3), moved)
const leaf = surfaceMaterial({ name: 'leaf', doubleSided: true, cutout: 0.5, surface: 'vec2 q = vUv * 2. - 1.; s.alpha = 1. - dot(q, q) + .3 * sfNoise(vUv * 12.); s.albedo = vec3(.1, .2, .05); s.translucency = .5; s.heat = -1.;' })
for (let i = 0; i < 5; i++) add(new THREE.PlaneGeometry(3, 3).rotateY(i), leaf, 10, 2, -4)
const many = surfaceMaterial({ name: 'many', polygonOffset: 1, vertexHead: 'varying vec3 vTint;', vertex: '#ifdef USE_INSTANCING_COLOR\nvTint = instanceColor;\n#else\nvTint = vec3(1.);\n#endif', fragmentHead: 'varying vec3 vTint;', surface: 's.albedo = vTint; s.emission = vec3(0.);' })
const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1.8, 0.5), many.material, 20), M = new THREE.Matrix4()
for (let i = 0; i < 20; i++) { im.setMatrixAt(i, M.makeRotationY(i).setPosition(-12 + i * 1.3, 0.9, 7 + (i % 3))); im.setColorAt(i, new THREE.Color().setHSL(i / 20, 0.5, 0.4)) }
im.customDepthMaterial = many.depth; scene.add(im)
const batch = new THREE.BatchedMesh(8, 2000, 4000, ground.material); const id = batch.addGeometry(new THREE.CylinderGeometry(0.6, 0.6, 3, 24))
for (let i = 0; i < 8; i++) batch.setMatrixAt(batch.addInstance(id), M.makeTranslation(-10 + i * 3, 1.5, -9))
scene.add(batch)
const sky = new THREE.DataTexture(new Uint8Array([90, 130, 190, 255, 90, 130, 190, 255, 80, 76, 70, 255, 80, 76, 70, 255]), 2, 2); sky.flipY = false; sky.needsUpdate = true; shared.sfSky.value = sky
renderer.render(scene, camera)
// the shadow materials, drawn once so that they compile too
const keep = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>()
scene.traverse((o) => { if (o instanceof THREE.Mesh && o.customDepthMaterial) { keep.set(o, o.material); o.material = o.customDepthMaterial } })
renderer.setRenderTarget(new THREE.WebGLRenderTarget<THREE.Texture>(64, 64)); renderer.render(scene, camera); renderer.setRenderTarget(null)
for (const [mesh, m] of keep) mesh.material = m
shared.sfMode.value = 1; renderer.setRenderTarget(new THREE.WebGLRenderTarget<THREE.Texture>(64, 64, { type: THREE.HalfFloatType })); renderer.render(scene, camera); renderer.setRenderTarget(null)
shared.sfMode.value = 0; renderer.render(scene, camera)
Object.assign(window, { result: { errors, programs: renderer.info.programs?.length, gl: renderer.getContext().getError() } })
