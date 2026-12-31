/**
 * The same 32-bit hash exists in GLSL (HASH below), so a shutter that is down in the far picture is down close by as well.
 */
export function hash(a: number, b = 0): number {
  let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + 1013904223) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h = Math.imul(h ^ (h >>> 15), 2246822519)
  return (h ^ (h >>> 16)) >>> 0
}
/** byte k of a hash as 0..1 */
export const part = (h: number, k: number): number => ((h >>> (k * 8)) & 255) / 255

export const HASH = /* glsl */ `
uint cHash(uint a, uint b) {
  uint h = a * 374761393u + b * 668265263u + 1013904223u;
  h = (h ^ (h >> 13)) * 1274126177u; h = (h ^ (h >> 15)) * 2246822519u;
  return h ^ (h >> 16);
}
vec4 cParts(uint h) { return vec4(uvec4(h, h >> 8, h >> 16, h >> 24) & 255u) / 255.; }
`

/** A repeatable stream of random numbers. */
export class Rand {
  private s: number
  constructor(seed: number) { this.s = seed | 0 }
  next(): number {
    this.s = (this.s + 0x6d2b79f5) | 0
    let t = Math.imul(this.s ^ (this.s >>> 15), 1 | this.s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  range(a: number, b: number): number { return a + (b - a) * this.next() }
  int(n: number): number { return Math.floor(this.next() * n) }
  chance(p: number): boolean { return this.next() < p }
  pick<T>(list: readonly T[]): T { return list[this.int(list.length)]! }
}
