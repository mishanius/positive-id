/**
 * Every car, tree and thing on grey ground, in the light of the game. After loading, window.shoot('row=cars&scale=60&mode=whot&time=dusk') draws one picture.
 *   row     cars, trees, things, roof, mixed
 *   i       which one of the row stands under the cross (0 ..), or leave it out for the middle of the row
 *   scale   pixels a metre      down, from   angles of the camera      heat, brake, wreck, door (0 to 1), night lamps for the cars
 * Page: ?phone   fewer triangles, and finished blocks where the chip reads them (&plain: without)      &early   the materials are made before the data is here      &touch   the light of a phone too
 * window.result tells how long the page stood still for each part, and how much graphics memory it holds.
 */
import * as THREE from 'three'
import { VEHICLES, type CityData, type FrameState, type SensorMode, type TimeOfDay, type TrafficState, type Vec3 } from '../../../src/contracts.ts'
import { blocksWork } from '../../../src/load/blocks.ts'
import { loadMeshes } from '../../../src/view/objects/files.ts'
import { Props } from '../../../src/view/objects/props.ts'
import { Trees } from '../../../src/view/objects/trees.ts'
import { Vehicles } from '../../../src/view/objects/vehicles.ts'
import { surfaceMaterial } from '../../../src/view/surface.ts'
import { GameView } from '../../../src/view/view.ts'

const page = new URLSearchParams(location.search), base = './'
const PAINT = [0xf2f2f0, 0xb9bcbf, 0x73777b, 0x17181a, 0xefefec, 0x7d1a17, 0x24406b, 0xb8a888]
const SPECIES = ['date_palm', 'washington_palm', 'ficus', 'broadleaf', 'cypress', 'olive', 'bush', 'hedge', 'eucalyptus', 'sycamore', 'pine', 'bougainvillea'], GREENS = [0, 0x596352, 0x6f7762, 0x4d634e]
/** where each row runs along x, one thing every `step` metres */
const ROWS: Record<string, { z: number; step: number; n: number; y: number }> = { cars: { z: 0, step: 7, n: 26, y: 0.7 }, trees: { z: 60, step: 11, n: 36, y: 4 }, things: { z: 120, step: 7, n: 0, y: 1.5 }, roof: { z: 160, step: 5, n: 0, y: 0.8 }, marks: { z: 420, step: 150, n: 0, y: 5 } }

function traffic(): TrafficState {
  const n = ROWS.cars!.n, f = () => new Float32Array(n), b = () => new Uint8Array(n)
  const t: TrafficState = { count: n, x: f(), y: f(), z: f(), heading: f(), kind: b(), colour: new Uint32Array(n), speed: f(), steer: f(), roll: f(), heat: f(), braking: b(), wrecked: b(), door: f().fill(-1) }
  for (let i = 0; i < n; i++) { t.x[i] = i * ROWS.cars!.step; t.kind[i] = i % 9; t.heading[i] = (i * 0.9) % 6.283; t.colour[i] = VEHICLES[i % 9] === 'taxi' || VEHICLES[i % 9] === 'bus' ? 0xf4f4f1 : PAINT[(i * 3) % 8]!; t.steer[i] = i % 3 ? 0 : 0.4 }
  return t
}

/** how long nothing else could run while `work` was done: all of it, and the longest piece (ms) */
async function still<T>(name: string, into: Record<string, [number, number]>, work: () => Promise<T>): Promise<T> {
  const bell = new MessageChannel(); let last = performance.now(), all = 0, longest = 0, on = true
  bell.port1.onmessage = () => { const now = performance.now(), gap = now - last; if (gap > 0.5) { all += gap; longest = Math.max(longest, gap) } last = now; if (on) bell.port2.postMessage(0) }
  bell.port2.postMessage(0)
  const made = await work()
  await new Promise((next) => setTimeout(next, 30)); on = false; into[name] = [+all.toFixed(1), +longest.toFixed(1)]
  return made
}
/** the same for calls that hand data to the graphics chip */
function uploads(gl: WebGL2RenderingContext, into: { all: number; longest: number; calls: number }): void {
  for (const name of ['bufferData', 'bufferSubData', 'texSubImage2D', 'texImage2D', 'texSubImage3D', 'texImage3D', 'compressedTexSubImage3D', 'compressedTexSubImage2D', 'texStorage3D', 'texStorage2D', 'generateMipmap'] as const) {
    const real = (gl[name] as (...a: unknown[]) => void).bind(gl)
    ;(gl as unknown as Record<string, unknown>)[name] = (...a: unknown[]) => { const t = performance.now(); real(...a); const d = performance.now() - t; into.all += d; into.longest = Math.max(into.longest, d); into.calls++ }
  }
}

async function main(): Promise<void> {
  const work: Record<string, [number, number]> = {}, given = { all: 0, longest: 0, calls: 0 }
  const errors: string[] = [], view = new GameView(async () => {
    const gl = view.renderer.getContext() as WebGL2RenderingContext, phone = page.has('phone'), options = { phone, blocks: phone && !page.has('plain') && blocksWork(gl) }, names = (await loadMeshes<Record<string, { roof: boolean }>>(`${base}props/things.bin`, 16)).about, marks = Object.keys((await loadMeshes<Record<string, object>>(`${base}props/landmarks.bin`, 64)).about)
    uploads(gl, given)
    if (page.has('early')) for (const p of [Trees, Vehicles, Props]) p.early(options)
    const street = Object.keys(names).filter((k) => !names[k]!.roof), roof = Object.keys(names).filter((k) => names[k]!.roof)
    ROWS.things!.n = street.length; ROWS.roof!.n = roof.length; ROWS.marks!.n = marks.length
    const trees: CityData['trees'] = Array.from({ length: ROWS.trees!.n }, (_, i) => [i * ROWS.trees!.step, ROWS.trees!.z, i % 12, 1, i, GREENS[Math.floor(i / 12)]!]) as unknown as CityData['trees']
    const city = { trees, species: SPECIES, props: [...street.map((k, i) => [k, i * ROWS.things!.step, ROWS.things!.z, 0.5]), ...marks.map((k, i) => [k, i * ROWS.marks!.step, ROWS.marks!.z, 0.35])] } as unknown as CityData
    const cars = await still('cars', work, () => Vehicles.load(base, city, options)), wood = await still('trees', work, () => Trees.load(base, city, options)), things = await still('things', work, () => Props.load(base, city, options))
    if (options.blocks) for (const [name, part] of [['cars', cars], ['trees', wood], ['things', things]] as const) await still(`${name} from near by`, work, () => part.finish())
    things.placeOnRoofs(roof.map((name, i) => ({ name, x: i * ROWS.roof!.step, y: 0, z: ROWS.roof!.z, heading: 0.5 })))
    const grey = surfaceMaterial({ name: 'floor', surface: 's.albedo = vec3(.15, .145, .13) * (.86 + .2 * sfFbm(vWorld.xz * .8) + .14 * sfNoise(vWorld.xz * 23.) * smoothstep(.06, .02, sfPixel)); s.roughness = .92; s.sunWarm = 14.;' })
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(12000, 12000).rotateX(-Math.PI / 2), grey.material); floor.customDepthMaterial = grey.depth
    return { objects: [floor, cars.object, wood.object, things.object], update: (s: FrameState, c: THREE.PerspectiveCamera, k: (d: number) => number) => { cars.update(s.traffic, c, k, s.time); wood.update(c, k, s.time); things.update(c, k, s.time) } }
  })
  view.still = true
  view.resize(innerWidth, innerHeight, 1); view.setQuality('high')
  console.error = (...a: unknown[]) => { errors.push(a.map((x) => (x instanceof Error ? x.stack ?? x.message : String(x))).join(' ').slice(0, 1200)) }
  const sizes = new Map<THREE.Texture, number>(), real = globalThis.createImageBitmap
  const widths = new WeakMap<ImageBitmap, number>()
  globalThis.createImageBitmap = (async (...a: Parameters<typeof real>) => { const b = await real(...a); widths.set(b, b.width * b.height); return b }) as typeof real
  await view.init(document.querySelector('canvas')!, {} as CityData, () => {})
  await view.settled()
  view.scene.traverse((o) => { const u = ((o as THREE.Mesh).material as THREE.ShaderMaterial | undefined)?.uniforms; for (const v of Object.values(u ?? {})) { const t = v.value as THREE.Texture; if (t?.isTexture && t.image && widths.has(t.image as ImageBitmap)) sizes.set(t, widths.get(t.image as ImageBitmap)!) } })
  const cars = traffic(), f = new Float32Array(1), b = new Uint8Array(1), gl = view.renderer.getContext(), px = new Uint8Array(4)
  const crowd = { count: 0, x: f, y: f, z: f, heading: f, clip: b, phase: f, avatar: b, seed: f, prop: b, visible: b, alive: b }
  const shoot = (query: string) => {
    const q = new URLSearchParams(query), num = (k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d), row = ROWS[q.get('row') ?? 'cars']!, scale = num('scale', 60), d = (num('down', 45) * Math.PI) / 180, a = (num('from', 200) * Math.PI) / 180, range = 1700
    const at: Vec3 = [num('i', (row.n - 1) / 2) * row.step + num('dx', 0), num('y', row.y), row.z + num('dz', 0)], fov = (2 * Math.atan(innerHeight / scale / 2 / range) * 180) / Math.PI
    cars.heat.fill(num('heat', 0)); cars.speed.fill(num('speed', 0)); cars.braking.fill(num('brake', 0)); cars.wrecked.fill(num('wreck', 0)); cars.door!.fill(num('door', -1))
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
  for (const row of Object.keys(ROWS)) shoot(`row=${row}&scale=20`)
  const seen = new Set<object>(), memory = { pictures: 0, meshes: 0, moving: 0 }, mine = ['tCar', 'tLeaf', 'tFar', 'tAtlas']
  view.scene.traverse((o) => {
    const m = o as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
    if (!m.isMesh || !(m.geometry as THREE.InstancedBufferGeometry).isInstancedBufferGeometry || !m.material.uniforms || !m.geometry.index) return
    for (const k of mine) {
      const t = m.material.uniforms[k]?.value as THREE.CompressedArrayTexture | null
      if (!t || seen.has(t)) continue
      seen.add(t)
      const { width, height, depth = 1 } = t.image as { width: number; height: number; depth?: number }, block = { [THREE.RGBA_ASTC_5x5_Format]: 25, [THREE.RGBA_ASTC_6x6_Format]: 36, [THREE.RGBA_ASTC_8x8_Format]: 64 }[t.format as number]
      memory.pictures += block ? (width * height * depth * 16 * 1.334) / block : (sizes.get(t) ?? 0) * 4 * 1.334
    }
    for (const a of [...Object.values(m.geometry.attributes), m.geometry.index]) {
      const b = (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? (a as THREE.InterleavedBufferAttribute).data : (a as THREE.BufferAttribute)
      if (seen.has(b)) continue
      seen.add(b)
      const bytes = b.count * ((b as THREE.InterleavedBuffer).stride ?? (b as THREE.BufferAttribute).itemSize) * b.array.BYTES_PER_ELEMENT
      if ((b as THREE.InstancedInterleavedBuffer).isInstancedInterleavedBuffer || (b as THREE.InstancedBufferAttribute).isInstancedBufferAttribute) memory.moving += bytes; else memory.meshes += bytes
    }
  })
  Object.assign(window, { shoot, result: { rows: ROWS, megabytes: Object.fromEntries(Object.entries(memory).map(([k, v]) => [k, +(v / 1e6).toFixed(2)])), stoodStill: work, given, programs: view.renderer.info.programs?.length, errors: errors.splice(0) } })
}
main().catch((e: Error) => Object.assign(window, { result: { failed: e.stack } }))
