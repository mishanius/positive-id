/** Finds the parts of the city that other files bring, and leaves out what is not there yet. */
import type * as THREE from 'three'
import type { CityData, CrowdState, FrameState, TrafficState } from '../contracts.ts'
import type { Parts } from './view.ts'
import { Water } from './water.ts'

type Scale = (distance: number) => number
type RoofItem = { name: string; x: number; y: number; z: number; heading: number; scale?: number }
interface CityPart { object: THREE.Object3D; roofItems: RoofItem[]; update(camera: THREE.PerspectiveCamera, scale: Scale, time: number, night: number): void }
interface CrowdPart { object: THREE.Object3D; update(crowd: CrowdState, camera: THREE.PerspectiveCamera, scale: Scale, time?: number): void }
interface VehiclesPart { object: THREE.Object3D; update(traffic: TrafficState, camera: THREE.PerspectiveCamera, scale: Scale, time?: number): void }
interface TreesPart { object: THREE.Object3D; update(camera: THREE.PerspectiveCamera, scale: Scale, time: number): void }
interface PropsPart extends TreesPart { placeOnRoofs(items: RoofItem[]): void }

const files = import.meta.glob(['./city/city.ts', './people/crowd.ts', './objects/vehicles.ts', './objects/trees.ts', './objects/props.ts'])

/** a part that fails to load must not take the picture with it */
async function part<T>(file: string, name: string, open: (made: { load(...a: unknown[]): Promise<T> }) => Promise<T>): Promise<T | null> {
  const load = files[file]
  if (!load) return null
  try { return await open(((await load()) as Record<string, { load(...a: unknown[]): Promise<T> }>)[name]!) } catch (e) { console.error(`${name} did not load`, e); return null }
}

/** nor may one that stumbles later: it is told once, and the rest goes on */
const told = new Set<string>()
function careful(name: string, run: () => void): void {
  try { run() } catch (e) { if (!told.has(name)) { told.add(name); console.error(`${name} failed`, e) } }
}

export async function loadParts(data: CityData, onProgress: (p: number) => void, phone: boolean): Promise<Parts> {
  const base = import.meta.env.BASE_URL
  let done = 0
  const tick = <T>(p: Promise<T>) => p.then((v) => { onProgress(++done / 7); return v })
  const [city, crowd, vehicles, trees, props, water] = await Promise.all([
    tick(part<CityPart>('./city/city.ts', 'City', (c) => c.load(data, base, { phone }))),
    tick(part<CrowdPart>('./people/crowd.ts', 'Crowd', (c) => c.load(base, { phone }))),
    tick(part<VehiclesPart>('./objects/vehicles.ts', 'Vehicles', (c) => c.load(base, data, { phone }))),
    tick(part<TreesPart>('./objects/trees.ts', 'Trees', (c) => c.load(base, data, { phone }))),
    tick(part<PropsPart>('./objects/props.ts', 'Props', (c) => c.load(base, data, { phone }))),
    tick(Water.load(data, base).catch(() => null)),
  ])
  if (city && props) props.placeOnRoofs(city.roofItems)
  return {
    objects: [city, crowd, vehicles, trees, props, water].flatMap((p) => (p ? [p.object] : [])),
    update(frame: FrameState, camera, scale) {
      const night = frame.timeOfDay === 'night' ? 1 : frame.timeOfDay === 'dusk' ? 0.45 : 0
      careful('City', () => city?.update(camera, scale, frame.time, night))
      careful('Crowd', () => crowd?.update(frame.crowd, camera, scale, frame.time))
      careful('Vehicles', () => vehicles?.update(frame.traffic, camera, scale, frame.time))
      careful('Trees', () => trees?.update(camera, scale, frame.time))
      careful('Props', () => props?.update(camera, scale, frame.time))
    },
  }
}
