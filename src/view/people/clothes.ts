/** Colours of clothes. The pictures of the people hold only folds and shade in grey; the colour comes from here, by the person's seed. */

/** which rails a person dresses from: upper garment, lower garment */
export interface Wardrobe { upper: keyof typeof RAILS; lower: keyof typeof RAILS }

/** sRGB colours as they are worn on a warm coast: much white, grey, blue and black, some of everything else; repeated ones are common */
const RAILS = {
  shirts: [0xf2f0ea, 0xf2f0ea, 0xe9e6dd, 0xd9dde2, 0xb9c6d6, 0x9fb4cf, 0x6f8fb8, 0x3d5a86, 0x27344d, 0x23252a, 0x23252a, 0x55585c, 0x8b8d8f, 0xb4b3ae, 0xc9bda4, 0x9c3a35, 0xc8a24a, 0x5f7350, 0xb88a8f, 0x7b6a8f, 0x4c8a86],
  jackets: [0x24262b, 0x24262b, 0x2d3442, 0x3b4454, 0x4a4b4d, 0x6b6c6e, 0x8f8e8a, 0x5a4a3c, 0x6e6047, 0x4b5240, 0xa79c86, 0x6a2f33],
  denim: [0x2b3a55, 0x34486b, 0x48618a, 0x6a83a6, 0x26282d, 0x1f2126, 0x4d5157, 0x8b97a6],
  trousers: [0x25272c, 0x25272c, 0x2c3444, 0x4a4c50, 0x6f7072, 0xb7a684, 0xa39373, 0x8a7a5e, 0x5b5240, 0x5d6350, 0xcfc7b4],
  skirts: [0x24262b, 0x3b4c6c, 0x55708f, 0xb9a988, 0xdedad0, 0x7a3b3f, 0x5f6358, 0x8c7f94],
  /** plain dark and khaki; the men who may be armed wear it, and so do many others */
  plain: [0x5b5742, 0x6d664c, 0x7a7055, 0x4a4b3e, 0x3a3c3a, 0x2b2d31, 0x33363c, 0x55524a],
} as const

const linear = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }

function pick(rail: readonly number[], at: number, light: number, out: Float32Array, o: number): void {
  const c = rail[Math.floor(at * rail.length) % rail.length]!
  // no two shirts have faded alike; cloth is never blacker than 1.6% or whiter than 78%
  for (let k = 0; k < 3; k++) out[o + k] = Math.min(Math.max(linear((c >> (16 - 8 * k)) & 255) * light, 0.016), 0.78)
}

/** writes the two colours at `o` and `o + 4` */
export function clothes(w: Wardrobe, seed: number, out: Float32Array, o: number): void {
  pick(RAILS[w.upper], (seed * 13.7 + 0.31) % 1, 0.85 + 0.3 * ((seed * 71.3) % 1), out, o)
  pick(RAILS[w.lower], (seed * 29.3 + 0.77) % 1, 0.85 + 0.3 * ((seed * 37.9) % 1), out, o + 4)
}
