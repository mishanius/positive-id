/**
 * The materials of the city. They are there before the first of its files: a phone builds the shaders while it waits for the line. Whatever they read
 * is a small empty stand-in until the real thing comes.
 */
import * as THREE from 'three'
import * as surface from '../surface.ts'
import { farMaterial } from './farHouses.ts'
import { bakeMaterial } from './groundShader.ts'
import { Pages } from './pages.ts'
import { Pieces } from './pieces.ts'
import { LAYERS } from './textures.ts'
import { wallMaterial } from './walls.ts'

export interface Skins {
  phone: boolean
  /** what several materials read: the photographed surfaces, the picture of noise */
  common: Record<string, THREE.IUniform>
  /** what only the painter of the ground reads: maps of what is near every point */
  maps: Record<'cNear' | 'cLine' | 'cZone' | 'cBelt' | 'cMap' | 'cShore' | 'cTint' | 'cTintFar' | 'cTintAt', THREE.IUniform>
  /** houses from far away, and what throws every shadow; houses from near by */
  far: ReturnType<typeof farMaterial>
  near: ReturnType<typeof wallMaterial>
  pages: Pages
  bake: THREE.RawShaderMaterial
}
let made: Skins | null = null
/** the picture builds every shader that it has been told of; an older one has to be asked for each */
const announce = (surface as { announce?: (m: THREE.ShaderMaterial) => void }).announce
export const builds = !!announce

export function skins(phone: boolean): Skins {
  if (made) return made
  const grey = (v: number[], srgb = false): THREE.DataTexture => { const t = new THREE.DataTexture(Uint8Array.from(v), 1, 1); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t }
  // half grey: the mean of every surface
  const all = (v: number[], srgb: boolean): THREE.DataArrayTexture => { const t = new THREE.DataArrayTexture(Uint8Array.from({ length: LAYERS.length * 4 }, (_, i) => v[i & 3]!), 1, 1, LAYERS.length); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t }
  const line = new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType); line.needsUpdate = true
  const common = { cColour: { value: all([188, 188, 188, 128], true) }, ...(phone ? {} : { cBump: { value: all([128, 128, 220, 255], false) } }), cClouds: { value: grey([128, 128, 128, 128]) }, cSize: { value: LAYERS.map(() => 2) } }
  const maps = { cNear: { value: grey([0, 0, 0, 0]) }, cLine: { value: line }, cZone: { value: grey([0, 0, 0, 0]) }, cBelt: { value: grey([0, 0, 0, 0]) }, cMap: { value: new THREE.Vector4(0, 0, 0, 0) }, cShore: { value: new Float32Array(65) }, cTint: { value: grey([100, 100, 100, 255]) }, cTintFar: { value: grey([100, 100, 100, 255]) }, cTintAt: { value: [new THREE.Vector4(), new THREE.Vector4()] } }
  const bake = bakeMaterial({ ...common, ...maps }, phone)
  announce?.(bake)
  return (made = { phone, common, maps, far: farMaterial(common), near: wallMaterial(common, phone), pages: new Pages(phone), bake })
}

/**
 * Meshes of nothing, each made exactly like the real one, down to the kinds of its numbers: only then the chip can use again what was built for it.
 * `first` is all that the first picture needs (far houses; the shadow they throw, on layer 1; ground), `later` houses from near by and kerb stones.
 * What has castShadow belongs into the shadow map, what is on layer 0 into the picture.
 */
export function early(phone: boolean): { first: THREE.Mesh[]; later: THREE.Mesh[] } {
  const { far, near, pages } = skins(phone), i16 = (parts: number) => new THREE.BufferAttribute(new Int16Array(12), parts, true), u8 = (whole: boolean) => new THREE.BufferAttribute(new Uint8Array(12), 4, whole), f32 = (parts: number) => new THREE.BufferAttribute(new Float32Array(12), parts)
  const one = (made: { material: THREE.Material; depth: THREE.Material }, casts: boolean, attributes: Record<string, THREE.BufferAttribute>): THREE.Mesh => {
    const g = new THREE.BufferGeometry()
    for (const [k, a] of Object.entries(attributes)) g.setAttribute(k, a)
    g.setIndex([0, 1, 2]); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5)
    return new Pieces(g, [{ start: 0, count: 3, x: 0, y: 0, z: 0, r: 1e6 }], made, casts)
  }
  const shadow = one(far, true, { aSpot: i16(4) }), house = () => ({ aSpot: i16(4), uv: i16(2), color: u8(true), aMat: u8(false), aExt: u8(true) }); shadow.layers.set(1)
  return {
    first: [one(far, false, house()), shadow, one(pages.material, false, { position: f32(3), aMat: u8(false) })],
    later: [one(near, false, house()), one(pages.material, true, { position: f32(3), aFace: new THREE.BufferAttribute(new Int8Array(12), 4, true), uv: f32(2), aMat: u8(false) })],
  }
}
