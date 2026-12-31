/**
 * Colours of people. Their pictures hold only folds, strands and shade in grey, and the colour of the skin; the rest comes from
 * here, by the person's seed.
 */

/** which rails a person dresses from, the hair, and how much heavier the heaviest are (metres round the trunk) */
export interface Wardrobe { upper: keyof typeof RAILS; lower: keyof typeof RAILS; hair: keyof typeof HAIR; girth: number }

/** sRGB colours as they are worn on a warm coast: much white, grey, blue and black, some of everything else; repeated ones are common */
const RAILS = {
  shirts: [0xf2f0ea, 0xf2f0ea, 0xe9e6dd, 0xd9dde2, 0xb9c6d6, 0x9fb4cf, 0x6f8fb8, 0x3d5a86, 0x27344d, 0x23252a, 0x23252a, 0x55585c, 0x8b8d8f, 0xb4b3ae, 0xc9bda4, 0x8f4540, 0xbfa66a, 0x65745a, 0xb08e90, 0x766e84, 0x5d8583],
  jackets: [0x24262b, 0x24262b, 0x2d3442, 0x3b4454, 0x4a4b4d, 0x6b6c6e, 0x8f8e8a, 0x5a4a3c, 0x6e6047, 0x4b5240, 0xa79c86, 0x6a2f33],
  denim: [0x2b3a55, 0x34486b, 0x48618a, 0x6a83a6, 0x26282d, 0x1f2126, 0x4d5157, 0x8b97a6],
  trousers: [0x25272c, 0x25272c, 0x2c3444, 0x4a4c50, 0x6f7072, 0xb7a684, 0xa39373, 0x8a7a5e, 0x5b5240, 0x5d6350, 0xcfc7b4],
  skirts: [0x24262b, 0x3b4c6c, 0x55708f, 0xb9a988, 0xdedad0, 0x7a3b3f, 0x5f6358, 0x8c7f94],
  /** plain khaki, olive and grey, light enough for a dark weapon to stand out; the men who may be armed wear it, and so do many others */
  plain: [0x6d664c, 0x7a7055, 0x8a7d60, 0x9a8c6c, 0x6b6f50, 0x5f6448, 0x6a6c6c, 0x5a6470, 0x75705f],
} as const
const HAIR = {
  dark: [0x1a1512, 0x1f1813, 0x2a1e16, 0x35261b, 0x4a3323, 0x161413],
  any: [0x1f1813, 0x2f2118, 0x4a3323, 0x6b4a2e, 0x8a6a42, 0xb39360, 0x6a3520, 0x2a1e16],
  old: [0x8d8a86, 0xb5b2ae, 0x6b6660, 0x4a423b, 0xc9c7c4],
  /** a knitted mask */
  mask: [0x1d1e20, 0x24261f, 0x2e2f33],
} as const
const SHOES = [0x1c1c1e, 0x1c1c1e, 0x3a2a20, 0x5a4030, 0x6e6f72, 0xc9c8c4, 0xdedddA, 0x2a3346] as const
/** open umbrellas, closed ones, backpacks, bags */
const THINGS = [0x1f2126, 0x1f2126, 0x27344d, 0x8f2f30, 0x3d5a86, 0x4b5240, 0xb99a50, 0x9aa0a6, 0x6a3f6b, 0xd8d5cc] as const

const linear = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
const part = (seed: number, k: number) => (seed * k + k * 0.0731) % 1

/** no two shirts have faded alike; cloth is never blacker than 1.6% or whiter than 78% */
function pick(rail: readonly number[], at: number, light: number, low: number, out: Float32Array, o: number): void {
  const c = rail[Math.floor(at * rail.length) % rail.length]!
  for (let k = 0; k < 3; k++) out[o + k] = Math.min(Math.max(linear((c >> (16 - 8 * k)) & 255) * light, low), 0.78)
}

/** how common a pattern is on the upper garment: none, stripes, checks, a print on the chest */
const PATTERNS = { shirts: [0.55, 0.72, 0.86, 1], jackets: [0.82, 0.88, 0.94, 1], plain: [0.86, 0.86, 1, 1] } as const

/** writes upper, lower, hair, shoes and thing at `o`, `o + 4` …, and in the free fourth places of hair and shoes: skin tone with the pattern, girth */
export function clothes(w: Wardrobe, seed: number, out: Float32Array, o: number): void {
  pick(RAILS[w.upper], part(seed, 13.7), 0.85 + 0.3 * part(seed, 71.3), 0.016, out, o)
  pick(RAILS[w.lower], part(seed, 29.3), 0.85 + 0.3 * part(seed, 37.9), 0.016, out, o + 4)
  pick(HAIR[w.hair], part(seed, 47.1), 0.8 + 0.4 * part(seed, 53.9), 0.006, out, o + 8)
  pick(SHOES, part(seed, 83.3), 0.9, 0.012, out, o + 12)
  pick(THINGS, part(seed, 61.7), 0.9 + 0.2 * part(seed, 97.1), 0.012, out, o + 16)
  // light skin is a little more common here; the pictures are of light skin, or dark where the person is
  const tan = part(seed, 41.9)
  const often = PATTERNS[w.upper as keyof typeof PATTERNS] ?? PATTERNS.shirts, pattern = often.findIndex((p) => part(seed, 23.9) <= p)
  out[o + 11] = 1 - 0.42 * tan * tan + 2 * pattern
  const heavy = part(seed, 67.3)
  out[o + 15] = w.girth * heavy * heavy * 1.25 - 0.004
}
