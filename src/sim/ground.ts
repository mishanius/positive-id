import type { CityData, GroundLayer } from '../contracts.ts'

const LAYERS: readonly GroundLayer[] = [
  'asphalt', 'parking', 'pavement', 'plaza', 'path', 'grass', 'soil', 'sand', 'court', 'playground', 'water',
]
const SAND = LAYERS.indexOf('sand')
/** cells of half a metre for what lies where, and of two metres for the height of the beach, the only ground that slopes */
const CELL = 0.5, COARSE = 4, NONE = 15

/**
 * What lies where, and how high: the triangles of ground.bin drawn into a grid. People stand on it, so a pavement is a
 * pavement and not a line where feet sink in. Two cells share a byte, because this map lives as long as the page.
 * Without the file (tests) everything is flat ground without a name.
 */
export class Ground {
  private n = 0
  private m = 0
  private half: number
  private kinds = new Uint8Array(0)
  private levels = new Float32Array(LAYERS.length)
  private beach = new Float32Array(0)

  constructor(city: CityData, bin?: ArrayBuffer) {
    this.half = city.half + 20
    if (!bin) return
    const n = (this.n = Math.ceil((this.half * 2) / CELL)), m = (this.m = Math.ceil(n / COARSE))
    this.kinds = new Uint8Array(Math.ceil((n * n) / 2)).fill(NONE | (NONE << 4))
    this.beach = new Float32Array(m * m)
    for (const g of city.ground) this.draw(new Float32Array(bin, g.vertexByte, g.vertices * 3), new Uint32Array(bin, g.indexByte, g.indices), LAYERS.indexOf(g.layer))
  }

  private draw(v: Float32Array, index: Uint32Array, kind: number): void {
    const { n, m, half } = this, xs = [0, 0, 0], ys = [0, 0, 0], zs = [0, 0, 0]
    let cells = 0, sum = 0
    for (let i = 0; i < index.length; i += 3) {
      for (let k = 0; k < 3; k++) { const at = index[i + k] * 3; xs[k] = v[at]; ys[k] = v[at + 1]; zs[k] = v[at + 2] }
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
          const y = ys[0] + slopeX * ((col + 0.5) * CELL - half - xs[0]) + slopeZ * (z - zs[0]), cell = row * n + col, byte = cell >> 1
          this.kinds[byte] = cell & 1 ? (this.kinds[byte] & 15) | (kind << 4) : (this.kinds[byte] & 240) | kind
          cells++; sum += y
          if (kind === SAND) this.beach[Math.floor(row / COARSE) * m + Math.floor(col / COARSE)] = y
        }
      }
    }
    if (cells) this.levels[kind] = sum / cells
  }

  private kind(x: number, z: number): number {
    const col = Math.floor((x + this.half) / CELL), row = Math.floor((z + this.half) / CELL)
    if (col < 0 || row < 0 || col >= this.n || row >= this.n) return NONE
    const cell = row * this.n + col, two = this.kinds[cell >> 1]
    return cell & 1 ? two >> 4 : two & 15
  }

  height(x: number, z: number): number {
    const kind = this.kind(x, z)
    if (kind === NONE) return 0
    return kind === SAND ? this.beach[Math.floor((z + this.half) / CELL / COARSE) * this.m + Math.floor((x + this.half) / CELL / COARSE)] : this.levels[kind]
  }

  layer(x: number, z: number): GroundLayer | undefined { return LAYERS[this.kind(x, z)] }
}
