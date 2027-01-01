import { CLIPS, type Clip, type PeopleData, VEHICLES, type VehicleKind, type VehiclesData } from '../contracts.ts'

export interface Place { kind: 'seat' | 'bed' | 'window'; x: number; y: number; z: number; heading: number }
export interface VehicleSize { length: number; width: number; height: number; /** front axle and rear axle, metres ahead of the middle */ front: number; rear: number; radius: number; places: Place[] }

/** What the simulation has to know about the models: how long the clips are, how big the cars, where people sit. */
export interface Sizes {
  /** per avatar: may it appear as an armed man, and does it wear things that nobody wears without a weapon */
  avatars: { armed: boolean; geared: boolean }[]
  /** in the order of CLIPS */
  clips: { speed: number; seconds: number }[]
  /** in the order of VEHICLES */
  vehicles: VehicleSize[]
}

const CLIP_SPEED: Partial<Record<Clip, number>> = { walk: 1.35, walk2: 1.25, walkOld: 0.7, run: 3.4, walkRifle: 1.25, runRifle: 3.3, walkShoulder: 1.25, walkUmbrella: 1.25 }

const box = (length: number, width: number, height: number, base: number, radius: number, places: Place[] = []): VehicleSize =>
  ({ length, width, height, front: base / 2, rear: -base / 2, radius, places })
const windows = (x: number, y: number, z: number): Place[] => [
  { kind: 'window', x: -x, y, z, heading: -Math.PI / 2 }, { kind: 'window', x, y, z, heading: Math.PI / 2 },
]
const VEHICLE: Record<VehicleKind, VehicleSize> = {
  hatchback: box(4.0, 1.74, 1.5, 2.5, 0.3), sedan: box(4.6, 1.8, 1.46, 2.7, 0.32, windows(0.8, 0.35, -0.6)), suv: box(4.6, 1.87, 1.7, 2.7, 0.35, windows(0.84, 0.5, -0.6)),
  van: box(5.4, 2.0, 2.3, 3.3, 0.34),
  pickup: box(5.3, 1.88, 1.8, 3.1, 0.37, [{ kind: 'bed', x: -0.4, y: 0.75, z: -1.3, heading: -0.5 }, { kind: 'bed', x: 0.4, y: 0.75, z: -2.0, heading: 0.6 }]),
  taxi: box(4.7, 1.8, 1.62, 2.75, 0.32), bus: box(12, 2.55, 3.1, 5.9, 0.48), truck: box(7, 2.3, 3.0, 4.1, 0.42),
  scooter: box(1.9, 0.75, 1.15, 1.3, 0.24, [{ kind: 'seat', x: 0, y: 0.35, z: -0.2, heading: 0 }]),
}

/** The true numbers from people.json and vehicles.json; sensible ones where a file is missing. */
export function sizes(people?: PeopleData | null, vehicles?: VehiclesData | null): Sizes {
  return {
    avatars: people
      ? people.avatars.map((a: PeopleData['avatars'][number] & { rig?: boolean; wardrobe?: { lower?: string } }) => ({ armed: a.armed, geared: a.rig ?? a.wardrobe?.lower === 'plain' }))
      : Array.from({ length: 14 }, (_, i) => ({ armed: i >= 10, geared: i >= 12 })),
    clips: CLIPS.map((name) => {
      const clip = people?.clips[name]
      return { speed: clip?.speed || CLIP_SPEED[name] || 0, seconds: clip ? clip.frames / people!.fps : name === 'fall' ? 1.2 : 2 }
    }),
    vehicles: VEHICLES.map((name) => {
      const v = vehicles?.kinds[name], own = VEHICLE[name]
      if (!v) return own
      const zs = v.wheels.map((w) => w.z)
      return {
        length: v.length, width: v.width, height: v.height, places: v.places.length ? v.places : own.places,
        front: zs.length ? Math.max(...zs) : own.front, rear: zs.length ? Math.min(...zs) : own.rear, radius: v.wheels[0]?.radius ?? own.radius,
      }
    }),
  }
}
