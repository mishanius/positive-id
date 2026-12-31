/** Brings the parts of the city together: houses and ground, trees, cars, things in the street, people, water. */
import * as THREE from 'three'
import type { CityData, FrameState, TrafficState } from '../contracts.ts'
import { guard } from '../game/guard.ts'
import { City } from './city/city.ts'
import { Props } from './objects/props.ts'
import { Trees } from './objects/trees.ts'
import { Vehicles } from './objects/vehicles.ts'
import { Crowd } from './people/crowd.ts'
import { release } from './release.ts'
import type { Parts } from './view.ts'
import { Water } from './water.ts'

type Scale = (distance: number) => number
type RoofItem = { name: string; x: number; y: number; z: number; heading: number; scale?: number }
interface CityPart { object: THREE.Object3D; roofItems: RoofItem[]; readonly settled: boolean; update(camera: THREE.PerspectiveCamera, scale: Scale, time: number, night: number): void }
interface VehiclesPart { object: THREE.Object3D; update(traffic: TrafficState, camera: THREE.PerspectiveCamera, scale: Scale, time?: number): void }
interface TreesPart { object: THREE.Object3D; grow(city: CityData): void; update(camera: THREE.PerspectiveCamera, scale: Scale, time: number): void }
interface PropsPart extends TreesPart { placeOnRoofs(items: RoofItem[]): void }

let crowd: Crowd | null = null
/**
 * The shaders do not need the data: a part that has a static `early({ phone, blocks })` makes its materials there, before anything has arrived. The others
 * make them while they load.
 */
export function early(phone: boolean, blocks: boolean): void {
  const chip = { phone, blocks }
  for (const p of [City, Trees, Vehicles, Props, Water] as { early?(options: typeof chip): unknown }[]) {
    try { p.early?.(chip) } catch (e) { console.error('materials came too late', e) }
  }
  crowd = new Crowd(chip)
}

/** a part that fails to load must not take the picture with it */
async function part<T>(name: string, load: () => Promise<T>): Promise<T | null> {
  try { return await load() } catch (e) { console.error(`${name} did not load`, e); return null }
}

/** nor may one that stumbles later: it is told once, and the rest goes on */
const told = new Set<string>()
function careful(name: string, run: () => void): void {
  try { run() } catch (e) { if (!told.has(name)) { told.add(name); console.error(`${name} failed`, e) } }
}

export async function loadParts(data: CityData, onProgress: (p: number) => void, phone: boolean, blocks = false): Promise<Parts> {
  const base = import.meta.env.BASE_URL, chip = { phone, blocks }
  let done = 0
  // one after the other, with an empty frame between them: a phone closes the page when all of them need memory at the same time
  const tick = async <T>(made: Promise<T>): Promise<T> => {
    const v = await made
    onProgress(++done / 7)
    await new Promise<void>((next) => { requestAnimationFrame(() => setTimeout(next)) })
    return v
  }
  const city = await tick(part<CityPart>('City', () => City.load(data, base, chip)))
  const trees = await tick(part<TreesPart>('Trees', () => Trees.load(base, data, chip)))
  const vehicles = await tick(part<VehiclesPart>('Vehicles', () => Vehicles.load(base, data, chip)))
  const props = await tick(part<PropsPart>('Props', () => Props.load(base, data, chip)))
  const people = crowd ?? new Crowd(chip); crowd = null
  await tick(part('Crowd', () => people.fill(base)))
  const water = await tick(Water.load(data, base).catch(() => null))
  // after a start that the phone has cut off nothing stands on the roofs
  if (city && props && !guard.safe) props.placeOnRoofs(city.roofItems)
  // what hides others is drawn first, the ground under everything last: then no dot of it is worked out for nothing
  for (const p of [city, trees, water]) p?.object.traverse((o) => {
    const m = (o as THREE.Mesh).material
    if (m instanceof THREE.Material) o.renderOrder = m.name === 'trees' ? 1 : m.name === 'ground' || m.name === 'sea' ? 2 : o.renderOrder
  })
  const objects = [city, people, vehicles, trees, props, water].flatMap((p) => (p ? [p.object] : []))
  // the city hands its own things over in portions and lets go of them itself
  release(objects.filter((o) => o !== city?.object))
  return {
    objects,
    get settled() { return city?.settled ?? true },
    // the houses find out by themselves
    grow() { careful('Trees', () => trees?.grow(data)); careful('Props', () => props?.grow(data)) },
    update(frame: FrameState, camera, scale) {
      const night = frame.timeOfDay === 'night' ? 1 : frame.timeOfDay === 'dusk' ? 0.45 : 0
      careful('City', () => city?.update(camera, scale, frame.time, night))
      careful('Crowd', () => people.update(frame.crowd, camera, scale))
      careful('Vehicles', () => vehicles?.update(frame.traffic, camera, scale, frame.time))
      careful('Trees', () => trees?.update(camera, scale, frame.time))
      careful('Props', () => props?.update(camera, scale, frame.time))
    },
  }
}
