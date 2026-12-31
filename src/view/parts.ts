/** Finds the parts of the city that other files bring, and leaves out what is not there yet. */
import * as THREE from 'three'
import type { CityData, CrowdState, FrameState, TrafficState } from '../contracts.ts'
import { guard } from '../game/guard.ts'
import { release } from './release.ts'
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
  // after a start that the phone has cut off: only the houses one can fly over, and nothing on their roofs
  if (guard.safe) data = { ...data, buildings: data.buildings.filter((b) => b.near || Math.max(Math.abs(b.p[0]!), Math.abs(b.p[1]!)) < data.half + 350) }
  let done = 0
  // one after the other, with an empty frame between them: a phone closes the page when all of them need memory at the same time
  const tick = async <T>(made: Promise<T>): Promise<T> => {
    const v = await made
    onProgress(++done / 7)
    await new Promise<void>((next) => { requestAnimationFrame(() => setTimeout(next)) })
    return v
  }
  const city = await tick(part<CityPart>('./city/city.ts', 'City', (c) => c.load(data, base, { phone })))
  const trees = await tick(part<TreesPart>('./objects/trees.ts', 'Trees', (c) => c.load(base, data, { phone })))
  const vehicles = await tick(part<VehiclesPart>('./objects/vehicles.ts', 'Vehicles', (c) => c.load(base, data, { phone })))
  const props = await tick(part<PropsPart>('./objects/props.ts', 'Props', (c) => c.load(base, data, { phone })))
  const crowd = await tick(part<CrowdPart>('./people/crowd.ts', 'Crowd', (c) => c.load(base, { phone })))
  const water = await tick(Water.load(data, base).catch(() => null))
  if (city && props && !guard.safe) props.placeOnRoofs(city.roofItems)
  // what hides others is drawn first, the ground under everything last: then no dot of it is worked out for nothing
  for (const p of [city, trees, water]) p?.object.traverse((o) => {
    const m = (o as THREE.Mesh).material
    if (m instanceof THREE.Material) o.renderOrder = m.name === 'trees' ? 1 : m.name === 'ground' || m.name === 'sea' ? 2 : o.renderOrder
  })
  const objects = [city, crowd, vehicles, trees, props, water].flatMap((p) => (p ? [p.object] : []))
  // the city hands its own things over in portions and lets go of them itself
  release(objects.filter((o) => o !== city?.object))
  return {
    objects,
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
