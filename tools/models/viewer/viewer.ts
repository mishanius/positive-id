/**
 * Every car, tree and thing on grey ground, in the light of the game. After loading, window.shoot('row=cars&scale=60&mode=whot&time=dusk') draws one picture.
 *   row     cars, trees, things, roof, mixed
 *   i       which one of the row stands under the cross (0 ..), or leave it out for the middle of the row
 *   scale   pixels a metre      down, from   angles of the camera      heat, brake, wreck, night lamps for the cars
 */
import * as THREE from 'three'
import { VEHICLES, type CityData, type FrameState, type SensorMode, type TimeOfDay, type TrafficState, type Vec3 } from '../../../src/contracts.ts'
import { surfaceMaterial } from '../../../src/view/surface.ts'
import { GameView } from '../../../src/view/view.ts'

const page = new URLSearchParams(location.search), base = './'
const PAINT = [0xf2f2f0, 0xb9bcbf, 0x73777b, 0x17181a, 0xefefec, 0x7d1a17, 0x24406b, 0xb8a888]
const SPECIES = ['date_palm', 'washington_palm', 'ficus', 'broadleaf', 'cypress', 'olive', 'bush', 'hedge']
/** where each row runs along x, one thing every `step` metres */
const ROWS: Record<string, { z: number; step: number; n: number; y: number }> = { cars: { z: 0, step: 7, n: 26, y: 0.7 }, trees: { z: 60, step: 11, n: 24, y: 4 }, things: { z: 120, step: 7, n: 0, y: 1.5 }, roof: { z: 160, step: 5, n: 0, y: 0.8 } }

function traffic(): TrafficState {
  const n = ROWS.cars!.n, f = () => new Float32Array(n), b = () => new Uint8Array(n)
  const t: TrafficState = { count: n, x: f(), y: f(), z: f(), heading: f(), kind: b(), colour: new Uint32Array(n), speed: f(), steer: f(), roll: f(), heat: f(), braking: b(), wrecked: b() }
  for (let i = 0; i < n; i++) { t.x[i] = i * ROWS.cars!.step; t.kind[i] = i % 9; t.heading[i] = (i * 0.9) % 6.283; t.colour[i] = VEHICLES[i % 9] === 'taxi' || VEHICLES[i % 9] === 'bus' ? 0xf4f4f1 : PAINT[(i * 3) % 8]!; t.steer[i] = i % 3 ? 0 : 0.4 }
  return t
}

async function main(): Promise<void> {
  const errors: string[] = [], view = new GameView(async () => {
    const files = import.meta.glob(['../../../src/view/objects/vehicles.ts', '../../../src/view/objects/trees.ts', '../../../src/view/objects/props.ts'])
    const names = await fetch(`${base}props/props.json`).then((r) => (r.ok ? r.json() : {})).catch(() => ({})) as Record<string, { roof?: boolean }>
    const street = Object.keys(names).filter((k) => !names[k]!.roof), roof = Object.keys(names).filter((k) => names[k]!.roof)
    ROWS.things!.n = street.length; ROWS.roof!.n = roof.length
    const trees: CityData['trees'] = Array.from({ length: ROWS.trees!.n }, (_, i) => [i * ROWS.trees!.step, ROWS.trees!.z, i % 8, 1, i])
    const city = { trees, species: SPECIES, props: street.map((k, i) => [k, i * ROWS.things!.step, ROWS.things!.z, 0.5]) } as unknown as CityData
    const open = async (file: string, name: string) => { const load = files[`../../../src/view/objects/${file}.ts`]; return load ? ((await load()) as Record<string, { load(b: string, c: CityData, o: object): Promise<never> }>)[name]!.load(base, city, { phone: page.has('phone') }) : null }
    const cars = (await open('vehicles', 'Vehicles')) as import('../../../src/view/objects/vehicles.ts').Vehicles | null, wood = (await open('trees', 'Trees')) as import('../../../src/view/objects/trees.ts').Trees | null
    const things = (await open('props', 'Props')) as { object: THREE.Object3D; update(c: THREE.PerspectiveCamera, s: (d: number) => number, t: number): void; placeOnRoofs(i: { name: string; x: number; y: number; z: number; heading: number }[]): void } | null
    things?.placeOnRoofs(roof.map((name, i) => ({ name, x: i * ROWS.roof!.step, y: 0, z: ROWS.roof!.z, heading: 0.5 })))
    const grey = surfaceMaterial({ name: 'floor', surface: 's.albedo = vec3(.15, .145, .13) * (.86 + .2 * sfFbm(vWorld.xz * .8) + .14 * sfNoise(vWorld.xz * 23.) * smoothstep(.06, .02, sfPixel)); s.roughness = .92; s.sunWarm = 14.;' })
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), grey.material); floor.customDepthMaterial = grey.depth
    return { objects: [floor, ...[cars, wood, things].flatMap((p) => (p ? [p.object] : []))], update: (s: FrameState, c: THREE.PerspectiveCamera, k: (d: number) => number) => { cars?.update(s.traffic, c, k, s.time); wood?.update(c, k, s.time); things?.update(c, k, s.time) } }
  })
  view.still = true
  view.resize(innerWidth, innerHeight, 1); view.setQuality('high')
  console.error = (...a: unknown[]) => { errors.push(a.map((x) => (x instanceof Error ? x.stack ?? x.message : String(x))).join(' ').slice(0, 1200)) }
  const sizes = new Map<THREE.Texture, number>(), real = globalThis.createImageBitmap
  const widths = new WeakMap<ImageBitmap, number>()
  globalThis.createImageBitmap = (async (...a: Parameters<typeof real>) => { const b = await real(...a); widths.set(b, b.width * b.height); return b }) as typeof real
  await view.init(document.querySelector('canvas')!, {} as CityData, () => {})
  view.scene.traverse((o) => { const u = ((o as THREE.Mesh).material as THREE.ShaderMaterial | undefined)?.uniforms; for (const v of Object.values(u ?? {})) { const t = v.value as THREE.Texture; if (t?.isTexture && t.image && widths.has(t.image as ImageBitmap)) sizes.set(t, widths.get(t.image as ImageBitmap)!) } })
  const cars = traffic(), f = new Float32Array(1), b = new Uint8Array(1), gl = view.renderer.getContext(), px = new Uint8Array(4)
  const crowd = { count: 0, x: f, y: f, z: f, heading: f, clip: b, phase: f, avatar: b, seed: f, prop: b, visible: b, alive: b }
  const shoot = (query: string) => {
    const q = new URLSearchParams(query), num = (k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d), row = ROWS[q.get('row') ?? 'cars']!, scale = num('scale', 60), d = (num('down', 45) * Math.PI) / 180, a = (num('from', 200) * Math.PI) / 180, range = 1700
    const at: Vec3 = [num('i', (row.n - 1) / 2) * row.step + num('dx', 0), num('y', row.y), row.z + num('dz', 0)], fov = (2 * Math.atan(innerHeight / scale / 2 / range) * 180) / Math.PI
    cars.heat.fill(num('heat', 0)); cars.speed.fill(num('speed', 0)); cars.braking.fill(num('brake', 0)); cars.wrecked.fill(num('wreck', 0))
    const frame: FrameState = {
      time: num('t', 3), timeOfDay: (q.get('time') as TimeOfDay) ?? 'noon', crowd, traffic: cars, events: [],
      camera: { position: [at[0] + Math.sin(a) * Math.cos(d) * range, at[1] + Math.sin(d) * range, at[2] - Math.cos(a) * Math.cos(d) * range], target: at, fov, mode: (q.get('mode') as SensorMode) ?? 'day' },
      missile: { active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, tgo: 0 }, laser: { on: false, x: 0, y: 0, z: 0 },
    }
    for (let i = 0; i < 3; i++) view.draw(frame, 0)
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
    return { ...view.stats(), errors: errors.splice(0) }
  }
  // graphics memory of what the three classes hold: pictures with their smaller levels, and all numbers of the meshes
  const seen = new Set<object>(), memory = { pictures: 0, meshes: 0, moving: 0 }
  view.scene.traverse((o) => {
    const m = o as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
    if (!m.isMesh || !(m.geometry as THREE.InstancedBufferGeometry).isInstancedBufferGeometry || !m.material.uniforms || !m.geometry.index) return
    for (const u of Object.values(m.material.uniforms)) { const t = u.value as THREE.Texture; if (t?.isTexture && !seen.has(t) && ['tCar', 'tLeaf', 'tFarA', 'tFarB', 'tAtlas'].some((k) => m.material.uniforms[k]?.value === t)) { seen.add(t); memory.pictures += (sizes.get(t) ?? 0) * 4 * 1.334 } }
for (const [name, a] of [...Object.entries(m.geometry.attributes), ['index', m.geometry.index!] as const]) {
      const b = (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? (a as THREE.InterleavedBufferAttribute).data : a
      if (seen.has(b)) continue
      seen.add(b)
      // the copies in memory are gone by now, so the size comes from the counts
      if ((b as THREE.InterleavedBuffer).isInterleavedBuffer) memory.moving += b.count * 32; else if ((b as THREE.InstancedBufferAttribute).isInstancedBufferAttribute) memory.moving += b.count * 16
      else memory.meshes += b.count * (a as THREE.BufferAttribute).itemSize * (name === 'position' ? 4 : name === 'uv' || name === 'index' ? 2 : 1)
    }
  })
  Object.assign(window, { shoot, result: { rows: ROWS, megabytes: Object.fromEntries(Object.entries(memory).map(([k, v]) => [k, +(v / 1e6).toFixed(1)])), errors: errors.splice(0) } })
}
main().catch((e: Error) => Object.assign(window, { result: { failed: e.stack } }))
