import { readFileSync } from 'node:fs'
import type { PeopleData, VehiclesData } from '../src/contracts.ts'
import { Ground } from '../src/sim/ground.ts'
import { Town } from '../src/sim/simulation.ts'
import { sizes } from '../src/sim/sizes.ts'
import { readCentre, readRing, whole } from '../src/world/read.ts'
import { makeCity } from './city.ts'
import { MISSIONS } from '../src/game/missions.ts'

const file = (name: string): URL => new URL(`../public/${name}`, import.meta.url)
/** a file that is missing, or just being written by somebody, is no reason to test nothing */
const json = <T>(name: string): T | null => { try { return JSON.parse(readFileSync(file(name), 'utf8')) as T } catch { return null } }

const bytes = (name: string): ArrayBuffer | null => { try { const b = readFileSync(file(name)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer } catch { return null } }

const centre = bytes('world/centre.bin'), ring = bytes('world/ring.bin')
export const real = !!centre && !!ring
/** the city as the page builds it: first the centre alone, then all of it */
function both(): Town {
  const { city, sheet } = whole(readCentre(centre!)), around = whole(readRing(ring!, city))
  return whole(Town.make(city, new Ground(sheet, around.sheet)))
}
/** The real city when its files are there, the made-up one otherwise. */
export const town = real ? both() : whole(Town.make(makeCity()))
export const small = whole(Town.make(makeCity()))
/** the made-up city with streets that go on far outside the square */
export const large = whole(Town.make(makeCity(true)))
/** the number of a level: new ones come in between, the names stay */
export const level = (id: string): number => MISSIONS.findIndex((m) => m.id === id) + 1
export const models = sizes(json<PeopleData>('people/people.json'), json<VehiclesData>('vehicles/vehicles.json'))
