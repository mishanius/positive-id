import type { CityData, GroundLayer } from '../contracts.ts'

const LAYERS: readonly GroundLayer[] = [
  'asphalt', 'parking', 'pavement', 'plaza', 'path', 'grass', 'soil', 'sand', 'court', 'playground', 'water',
]
const CELL = 0.5
const NONE = 255
/** heights are kept in steps of 5 mm above this one */
const LOW = -0.6, STEP = 0.005

/**
 * What lies where, and how high: the triangles of ground.bin drawn into a grid of half a metre. People stand on it, so a
 * pavement is a pavement and not a line where feet sink in. Without the file (tests) everything is flat asphalt-less ground.
 */
export class Ground {
  private n = 0
  private half: number
  private heights = new Uint8Array(0)
  private kinds = new Uint8Array(0)

  constructor(city: CityData, bin?: ArrayBuffer) {
    this.half = city.half + 20
    if (!bin) return
    const n = (this.n = Math.ceil((this.half * 2) / CELL))
    this.heights = new Uint8Array(n * n).fill(Math.round(-LOW / STEP))
    this.kinds = new Uint8Array(n * n).fill(NONE)
    for (const g of city.ground) {
      this.draw(new Float32Array(bin, g.vertexByte, g.vertices * 3), new Uint32Array(bin, g.indexByte, g.indices), LAYERS.indexOf(g.layer))
    }
  }

  private draw(v: Float32Array, index: Uint32Array, kind: number): void {
    const { n, half } = this
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i] * 3, b = index[i + 1] * 3, c = index[i + 2] * 3
      const xs = [v[a], v[b], v[c]], ys = [v[a + 1], v[b + 1], v[c + 1]], zs = [v[a + 2], v[b + 2], v[c + 2]]
      const x0 = Math.min(xs[0], xs[1], xs[2]), x1 = Math.max(xs[0], xs[1], xs[2])
      const z0 = Math.min(zs[0], zs[1], zs[2]), z1 = Math.max(zs[0], zs[1], zs[2])
      if (x1 < -half || x0 > half || z1 < -half || z0 > half) continue
      const area = (xs[1] - xs[0]) * (zs[2] - zs[0]) - (xs[2] - xs[0]) * (zs[1] - zs[0])
      if (Math.abs(area) < 1e-9) continue
      const slopeX = ((ys[1] - ys[0]) * (zs[2] - zs[0]) - (ys[2] - ys[0]) * (zs[1] - zs[0])) / area
      const slopeZ = ((ys[2] - ys[0]) * (xs[1] - xs[0]) - (ys[1] - ys[0]) * (xs[2] - xs[0])) / area
      const first = Math.max(0, Math.ceil((z0 + half) / CELL - 0.5)), last = Math.min(n - 1, Math.floor((z1 + half) / CELL - 0.5))
      for (let row = first; row <= last; row++) {
        const z = (row + 0.5) * CELL - half
        let from = Infinity, to = -Infinity
        for (let e = 0; e < 3; e++) {
          const f = (e + 1) % 3
          if (zs[e] > z === zs[f] > z) continue
          const x = xs[e] + ((xs[f] - xs[e]) * (z - zs[e])) / (zs[f] - zs[e])
          if (x < from) from = x
          if (x > to) to = x
        }
        const left = Math.max(0, Math.ceil((from + half) / CELL - 0.5)), right = Math.min(n - 1, Math.floor((to + half) / CELL - 0.5))
        for (let col = left; col <= right; col++) {
          const y = ys[0] + slopeX * ((col + 0.5) * CELL - half - xs[0]) + slopeZ * (z - zs[0])
          this.heights[row * n + col] = Math.round((y - LOW) / STEP)
          this.kinds[row * n + col] = kind
        }
      }
    }
  }

  private cell(x: number, z: number): number {
    const col = Math.floor((x + this.half) / CELL), row = Math.floor((z + this.half) / CELL)
    return col < 0 || row < 0 || col >= this.n || row >= this.n ? -1 : row * this.n + col
  }

  height(x: number, z: number): number {
    const c = this.cell(x, z)
    return c < 0 ? 0 : LOW + this.heights[c] * STEP
  }

  layer(x: number, z: number): GroundLayer | undefined {
    const c = this.cell(x, z)
    return c < 0 ? undefined : LAYERS[this.kinds[c]]
  }
}
