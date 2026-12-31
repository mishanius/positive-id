/** People and cars that stand still, for pictures: on the real pavements, lanes and in the real parking bays. */
import { CARRIED, CLIPS, VEHICLES, type CityData, type CrowdState, type TrafficState } from '../../contracts.ts'

let seed = 4711
const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647)
const f = (n: number) => new Float32Array(n), b = (n: number) => new Uint8Array(n)

/** `bodies`: for each person model whether it may carry a weapon */
export function crowdOf(city: CityData | null, x: number, z: number, count: number, bodies: boolean[]): CrowdState {
  const armedOnes = bodies.flatMap((a, i) => (a ? [i] : []))
  const n = Math.max(count, 1), c: CrowdState = { count, x: f(n), y: f(n), z: f(n), heading: f(n), clip: b(n), phase: f(n), avatar: b(n), seed: f(n), prop: b(n), visible: b(n), alive: b(n) }
  const near = city?.walks?.nodes.filter(([a, d]) => Math.hypot(a - x, d - z) < 420) ?? []
  if (!near.length || !bodies.length) { c.count = 0; return c }
  near.sort((p, q) => Math.hypot(p[0] - x, p[1] - z) - Math.hypot(q[0] - x, q[1] - z))
  for (let i = 0; i < count; i++) {
    const p = near[i < 9 ? Math.min(i, near.length - 1) : Math.floor(rnd() * near.length)]!, armed = i === 1 || i % 40 === 7
    c.x[i] = p[0] + (rnd() - 0.5) * 2.2; c.z[i] = p[1] + (rnd() - 0.5) * 2.2; c.y[i] = 0.14; c.heading[i] = rnd() * 6.283
    const clip = armed ? (rnd() < 0.5 ? 'walkRifle' : 'idleRifle') : (['walk', 'walk2', 'walk', 'idle', 'talk', 'phone'] as const)[Math.floor(rnd() * 6)]!
    c.clip[i] = CLIPS.indexOf(clip); c.phase[i] = rnd() * 3; c.avatar[i] = armed && armedOnes.length ? armedOnes[Math.floor(rnd() * armedOnes.length)]! : Math.floor(rnd() * bodies.length); c.seed[i] = rnd(); c.visible[i] = 1; c.alive[i] = 1
    c.prop[i] = armed ? CARRIED.indexOf('rifle') : rnd() < 0.2 ? CARRIED.indexOf((['backpack', 'shoppingBags', 'umbrella', 'guitarCase'] as const)[Math.floor(rnd() * 4)]!) : 0
    if (c.prop[i] === CARRIED.indexOf('umbrella')) c.clip[i] = CLIPS.indexOf('walkUmbrella')
  }
  return c
}

const PAINT = [0xf2f2f0, 0xf2f2f0, 0xefefec, 0xeeeeea, 0xb9bcbf, 0xb4b7ba, 0x73777b, 0x6a6e73, 0x17181a, 0x1c1d20, 0x7d1a17, 0x24406b, 0xb8a888]

export function trafficOf(city: CityData | null): TrafficState {
  const park = city?.parking.filter(() => rnd() < 0.62) ?? [], roads = city?.lanes.filter((l) => l.kind === 'lane' && l.p.length >= 4) ?? [], moving = roads.length ? 90 : 0, n = Math.max(1, park.length + moving)
  const t: TrafficState = { count: park.length + moving, x: f(n), y: f(n), z: f(n), heading: f(n), kind: b(n), colour: new Uint32Array(n), speed: f(n), steer: f(n), roll: f(n), heat: f(n), braking: b(n), wrecked: b(n) }
  const kinds = [0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 4], set = (i: number, x: number, z: number, h: number, heat: number, speed: number) => {
    t.x[i] = x; t.z[i] = z; t.heading[i] = h; t.kind[i] = heat && i % 17 === 0 ? VEHICLES.indexOf('bus') : heat && i % 13 === 0 ? VEHICLES.indexOf('taxi') : kinds[Math.floor(rnd() * kinds.length)]!
    t.colour[i] = PAINT[Math.floor(rnd() * PAINT.length)]!; t.heat[i] = heat; t.speed[i] = speed
  }
  park.forEach((p, i) => set(i, p[0], p[1], p[2], rnd() < 0.08 ? rnd() * 0.7 : 0, 0))
  for (let k = 0; k < moving; k++) {
    const l = roads[Math.floor(rnd() * roads.length)]!, s = Math.floor(rnd() * (l.p.length / 2 - 1)) * 2, w = rnd(), dx = l.p[s + 2]! - l.p[s]!, dz = l.p[s + 3]! - l.p[s + 1]!
    set(park.length + k, l.p[s]! + dx * w, l.p[s + 1]! + dz * w, Math.atan2(dx, dz), 0.7 + 0.3 * rnd(), l.speed)
  }
  return t
}
