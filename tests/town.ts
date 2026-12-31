import { readFileSync } from 'node:fs'
import type { CityData, PeopleData, VehiclesData } from '../src/contracts.ts'
import { Town } from '../src/sim/simulation.ts'
import { sizes } from '../src/sim/sizes.ts'
import { makeCity } from './city.ts'

const file = (name: string): URL => new URL(`../public/${name}`, import.meta.url)
/** a file that is missing, or just being written by somebody, is no reason to test nothing */
const json = <T>(name: string): T | null => { try { return JSON.parse(readFileSync(file(name), 'utf8')) as T } catch { return null } }

const city = json<CityData>('world/city.json'), bin = city ? readFileSync(file('world/ground.bin')) : null
export const real = !!city
/** The real city when its files are there, the made-up one otherwise. */
export const town = city && bin ? new Town(city, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length)) : new Town(makeCity())
export const small = new Town(makeCity())
export const models = sizes(json<PeopleData>('people/people.json'), json<VehiclesData>('vehicles/vehicles.json'))
