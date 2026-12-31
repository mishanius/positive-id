/**
 * A block of cloudy noise that repeats in all three directions: red coarse billows, green finer ones, blue the finest, alpha smooth.
 * It takes a fifth of a second to make, so it comes in some hundred small steps: call `next()` until it is done, a few steps a picture.
 */
import * as THREE from 'three'

const N = 64

export function* billows(): Generator<void, THREE.Data3DTexture> {
  let s = 12345
  const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647)
  /** distance to the nearest of some random points, one in every cell of a grid that wraps round */
  function* cells(n: number): Generator<void, Float32Array> {
    const p = Float32Array.from({ length: n * n * n * 3 }, rnd), out = new Float32Array(N * N * N), k = n / N
    for (let z = 0, i = 0; z < N; z++, yield) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, i++) {
      const u = x * k, v = y * k, w = z * k, a = Math.floor(u), b = Math.floor(v), c = Math.floor(w)
      let best = 9
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const q = (((c + dz + n) % n) * n + ((b + dy + n) % n)) * n + ((a + dx + n) % n)
        const ex = a + dx + p[q * 3]! - u, ey = b + dy + p[q * 3 + 1]! - v, ez = c + dz + p[q * 3 + 2]! - w
        best = Math.min(best, ex * ex + ey * ey + ez * ez)
      }
      out[i] = 1 - Math.min(Math.sqrt(best), 1)
    }
    return out
  }
  function* smooth(n: number): Generator<void, Float32Array> {
    const p = Float32Array.from({ length: n * n * n }, rnd), out = new Float32Array(N * N * N), k = n / N, ease = (t: number) => t * t * (3 - 2 * t)
    const at = (x: number, y: number, z: number) => p[((z % n) * n + (y % n)) * n + (x % n)]!
    for (let z = 0, i = 0; z < N; z++, yield) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, i++) {
      const a = Math.floor(x * k), b = Math.floor(y * k), c = Math.floor(z * k), u = ease(x * k - a), v = ease(y * k - b), w = ease(z * k - c)
      const row = (yy: number, zz: number) => at(a, yy, zz) * (1 - u) + at(a + 1, yy, zz) * u, side = (zz: number) => row(b, zz) * (1 - v) + row(b + 1, zz) * v
      out[i] = side(c) * (1 - w) + side(c + 1) * w
    }
    return out
  }
  const a = yield* cells(4), b = yield* cells(8), c = yield* cells(16), d = yield* smooth(4), e = yield* smooth(8), f = yield* smooth(16), data = new Uint8Array(N * N * N * 4)
  for (let i = 0; i < a.length; i++) {
    data[i * 4] = 255 * (a[i]! * 0.62 + b[i]! * 0.26 + c[i]! * 0.12)
    data[i * 4 + 1] = 255 * (b[i]! * 0.7 + c[i]! * 0.3)
    data[i * 4 + 2] = 255 * c[i]!
    data[i * 4 + 3] = 255 * (d[i]! * 0.55 + e[i]! * 0.3 + f[i]! * 0.15)
  }
  const t = new THREE.Data3DTexture(data, N, N, N)
  t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true
  return t
}
