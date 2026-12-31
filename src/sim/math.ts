export const TAU = Math.PI * 2
export const RAD = Math.PI / 180

/** Lengths. Math.hypot makes a number object on every call, and these run a hundred thousand times a second. */
export const flat = (x: number, z: number): number => Math.sqrt(x * x + z * z)
export const space = (x: number, y: number, z: number): number => Math.sqrt(x * x + y * y + z * z)

export const clamp = (v: number, low: number, high: number): number => (v < low ? low : v > high ? high : v)
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
export const smooth = (t: number): number => { const k = clamp(t, 0, 1); return k * k * (3 - 2 * k) }

/** The turn from heading a to heading b, the short way round. */
export function turn(a: number, b: number): number {
  let d = (b - a) % TAU
  if (d > Math.PI) d -= TAU
  else if (d < -Math.PI) d += TAU
  return d
}

/** Share of the way a value goes towards its goal in dt seconds, when it needs `time` seconds for 63% of it. */
export const ease = (dt: number, time: number): number => 1 - Math.exp(-dt / time)

/** Is the point inside the outline x0, z0, x1, z1 … */
export function insidePolygon(p: ArrayLike<number>, x: number, z: number): boolean {
  let odd = false
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const za = p[i + 1], zb = p[j + 1]
    if (za > z !== zb > z && x < ((p[j] - p[i]) * (z - za)) / (zb - za) + p[i]) odd = !odd
  }
  return odd
}

/** Seeded random numbers (mulberry32): the same seed gives the same run. */
export class Rng {
  private s: number
  constructor(seed: number) { this.s = seed >>> 0 }
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0
    let t = this.s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  range(low: number, high: number): number { return low + (high - low) * this.next() }
  int(n: number): number { return Math.floor(this.next() * n) }
  chance(p: number): boolean { return this.next() < p }
  pick<T>(list: readonly T[]): T { return list[this.int(list.length)] }
  /** an index, more often where the weight is higher */
  weighted(weights: readonly number[]): number {
    let sum = 0
    for (const w of weights) sum += w
    let r = this.next() * sum
    for (let i = 0; i < weights.length; i++) if ((r -= weights[i]) < 0) return i
    return weights.length - 1
  }
}

/** Lists of things per cell of a grid, packed into two arrays. `fill` runs twice and has to add the same things both times. */
export interface Buckets { start: Uint32Array; items: Uint32Array }
export function buckets(cells: number, fill: (add: (cell: number, item: number) => void) => void): Buckets {
  const start = new Uint32Array(cells + 1)
  fill((c) => { start[c + 1]++ })
  for (let i = 0; i < cells; i++) start[i + 1] += start[i]
  const items = new Uint32Array(start[cells]), at = start.slice()
  fill((c, item) => { items[at[c]++] = item })
  return { start, items }
}
