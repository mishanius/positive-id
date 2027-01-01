import type { CityData, Hit, Vec3, WorldQuery } from '../contracts.ts'
import type { Ground } from './ground.ts'
import { type Buckets, buckets, clamp, flat, insidePolygon, space } from './math.ts'

/** The crown of every tree species at scale 1 in metres: height of its middle, half its width, half its height; and the trunk's radius. */
export const CROWNS: Record<string, readonly [middle: number, wide: number, high: number, trunk: number]> = {
  date_palm: [9.0, 3.7, 2.0, 0.26],
  washington_palm: [12.2, 1.75, 1.5, 0.2],
  ficus: [5.4, 3.6, 2.9, 0.3],
  broadleaf: [5.2, 3.1, 2.7, 0.2],
  cypress: [5.6, 1.2, 5.0, 0.16],
  olive: [3.3, 2.3, 1.95, 0.2],
  bush: [0.8, 0.92, 0.7, 0.5],
  hedge: [0.7, 0.95, 0.8, 0.6],
  eucalyptus: [7.5, 3.5, 4.5, 0.3],
  sycamore: [5.2, 4.5, 3.0, 0.35],
  pine: [6.5, 3.0, 3.0, 0.22],
  bougainvillea: [1.1, 1.3, 1.0, 0.5],
}
/** the outer leaves let the view through: only this part of a crown stops it */
const DENSE = 0.75

const CELL = 25
/** nobody walks further out than this: from up there a man at a kilometre and more from the action is not looked at */
const STROLL = 900
/** a finer grid of walls, for people who walk along them */
const FINE = 4, REACH = 1.2

const NONE = 0, GROUND = 1, BUILDING = 2, TREE = 3
const KINDS = ['none', 'ground', 'building', 'tree'] as const

/** Geometry of the city: rays, walls, trees and the ground. No graphics. */
export class World implements WorldQuery {
  readonly city: CityData
  /** half side of the playable square; how far out people walk; how far out the camera looks */
  readonly half: number
  readonly wide: number
  readonly reach: number
  readonly ground: Ground

  // what the last ray hit
  private t = 0
  private kind = NONE
  private index = -1
  private nx = 0
  private ny = 1
  private nz = 0

  // walls: from, to, building, outward normal
  private ax: Float64Array; private az: Float64Array; private bx: Float64Array; private bz: Float64Array
  private of: Int32Array; private ox: Float64Array; private oz: Float64Array
  /** walls already tested by the current ray */
  private seen: Uint32Array
  private ray = 0

  // the coarse grid over everything that stands
  private x0 = 0; private z0 = 0; private cols = 1; private rows = 1
  private walls: Buckets; private roofs: Buckets; private crowns: Buckets
  private topWall: Float32Array; private topTree: Float32Array
  private highWall = 0; private highTree = 0

  /** crowns: x, y, z, radius, half height of the dense part */
  private crown: Float64Array
  /** x, z, radius of every trunk */
  readonly trunks: Float64Array

  private fineCols: number
  private fine: Buckets
  /** where `keepOut` has moved the point */
  px = 0; pz = 0

  constructor(city: CityData, ground: Ground) {
    this.city = city
    this.half = city.half
    this.reach = city.reach ?? city.half + 40
    this.wide = Math.min(this.reach, Math.max(city.half + 40, STROLL))
    this.ground = ground
    const bs = city.buildings
    let count = 0
    for (const b of bs) count += b.p.length / 2
    this.ax = new Float64Array(count); this.az = new Float64Array(count); this.bx = new Float64Array(count); this.bz = new Float64Array(count)
    this.of = new Int32Array(count); this.ox = new Float64Array(count); this.oz = new Float64Array(count)
    this.seen = new Uint32Array(count)
    let e = 0, minX = -city.half, maxX = city.half, minZ = -city.half, maxZ = city.half
    bs.forEach((b, i) => {
      const { p } = b
      let area = 0
      for (let k = 0, j = p.length - 2; k < p.length; j = k, k += 2) area += p[j] * p[k + 1] - p[k] * p[j + 1]
      const sign = area < 0 ? 1 : -1 // counter-clockwise from above, with z to the south, has a negative area here
      for (let k = 0; k < p.length; k += 2, e++) {
        const n = (k + 2) % p.length
        const dx = p[n] - p[k], dz = p[n + 1] - p[k + 1], len = flat(dx, dz) || 1
        this.ax[e] = p[k]; this.az[e] = p[k + 1]; this.bx[e] = p[n]; this.bz[e] = p[n + 1]
        this.of[e] = i; this.ox[e] = (-dz / len) * sign; this.oz[e] = (dx / len) * sign
        minX = Math.min(minX, p[k]); maxX = Math.max(maxX, p[k]); minZ = Math.min(minZ, p[k + 1]); maxZ = Math.max(maxZ, p[k + 1])
      }
      this.highWall = Math.max(this.highWall, b.h)
    })

    this.crown = new Float64Array(city.trees.length * 5)
    this.trunks = new Float64Array(city.trees.length * 3)
    city.trees.forEach(([x, z, species, scale], i) => {
      const [middle, wide, high, trunk] = CROWNS[city.species[species]] ?? CROWNS.broadleaf
      this.crown.set([x, middle * scale, z, wide * scale * DENSE, high * scale * DENSE], i * 5)
      this.trunks.set([x, z, trunk * scale], i * 3)
      this.highTree = Math.max(this.highTree, (middle + high) * scale)
      minX = Math.min(minX, x - 5); maxX = Math.max(maxX, x + 5); minZ = Math.min(minZ, z - 5); maxZ = Math.max(maxZ, z + 5)
    })

    this.x0 = minX - 1; this.z0 = minZ - 1
    this.cols = Math.ceil((maxX + 1 - this.x0) / CELL); this.rows = Math.ceil((maxZ + 1 - this.z0) / CELL)
    const cells = this.cols * this.rows
    const cover = (xa: number, za: number, xb: number, zb: number, add: (cell: number) => void) => {
      const c0 = this.col(Math.min(xa, xb)), c1 = this.col(Math.max(xa, xb)), r0 = this.row(Math.min(za, zb)), r1 = this.row(Math.max(za, zb))
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) add(r * this.cols + c)
    }
    this.walls = buckets(cells, (add) => { for (let i = 0; i < count; i++) cover(this.ax[i], this.az[i], this.bx[i], this.bz[i], (c) => add(c, i)) })
    this.roofs = buckets(cells, (add) => bs.forEach((b, i) => {
      let xa = Infinity, xb = -Infinity, za = Infinity, zb = -Infinity
      for (let k = 0; k < b.p.length; k += 2) { xa = Math.min(xa, b.p[k]); xb = Math.max(xb, b.p[k]); za = Math.min(za, b.p[k + 1]); zb = Math.max(zb, b.p[k + 1]) }
      cover(xa, za, xb, zb, (c) => add(c, i))
    }))
    this.crowns = buckets(cells, (add) => {
      for (let i = 0; i < city.trees.length; i++) {
        const [x, , z, r] = this.crown.subarray(i * 5, i * 5 + 4)
        cover(x - r, z - r, x + r, z + r, (c) => add(c, i))
      }
    })
    this.topWall = new Float32Array(cells); this.topTree = new Float32Array(cells)
    for (let c = 0; c < cells; c++) {
      for (let i = this.roofs.start[c]; i < this.roofs.start[c + 1]; i++) this.topWall[c] = Math.max(this.topWall[c], bs[this.roofs.items[i]].h)
      for (let i = this.crowns.start[c]; i < this.crowns.start[c + 1]; i++) {
        const k = this.crowns.items[i] * 5
        this.topTree[c] = Math.max(this.topTree[c], this.crown[k + 1] + this.crown[k + 4])
      }
    }

    const half = this.wide + 24
    this.fineCols = Math.ceil((half * 2) / FINE)
    this.fine = buckets(this.fineCols * this.fineCols, (add) => {
      const at = (v: number) => clamp(Math.floor((v + half) / FINE), 0, this.fineCols - 1)
      for (let i = 0; i < count; i++) {
        const xa = Math.min(this.ax[i], this.bx[i]) - REACH, xb = Math.max(this.ax[i], this.bx[i]) + REACH
        const za = Math.min(this.az[i], this.bz[i]) - REACH, zb = Math.max(this.az[i], this.bz[i]) + REACH
        if (xb < -half || xa > half || zb < -half || za > half) continue
        for (let r = at(za); r <= at(zb); r++) {
          for (let c = at(xa); c <= at(xb); c++) {
            const mx = (c + 0.5) * FINE - half, mz = (r + 0.5) * FINE - half
            if (this.toWall(i, mx, mz) < FINE * 0.71 + REACH) add(r * this.fineCols + c, i)
          }
        }
      }
    })
  }

  private col(x: number): number { return clamp(Math.floor((x - this.x0) / CELL), 0, this.cols - 1) }
  private row(z: number): number { return clamp(Math.floor((z - this.z0) / CELL), 0, this.rows - 1) }

  /** Distance from a point to wall i; leaves the nearest point of the wall in px, pz. */
  private toWall(i: number, x: number, z: number): number {
    const ex = this.bx[i] - this.ax[i], ez = this.bz[i] - this.az[i], l2 = ex * ex + ez * ez
    const u = l2 > 0 ? clamp(((x - this.ax[i]) * ex + (z - this.az[i]) * ez) / l2, 0, 1) : 0
    this.px = this.ax[i] + ex * u; this.pz = this.az[i] + ez * u
    return flat(x - this.px, z - this.pz)
  }

  /** Follows the ray and keeps the first hit in t, kind, index and the normal. `any`: stop at the first thing found, whichever it is. */
  private cast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, trees: boolean, ground: boolean, any: boolean): boolean {
    let best = max
    this.kind = NONE; this.index = -1; this.nx = 0; this.ny = 1; this.nz = 0
    if (ground && dy < 0) {
      let t = -oy / dy
      t = (this.ground.height(ox + dx * t, oz + dz * t) - oy) / dy
      if (t < best) { best = Math.max(0, t); this.kind = GROUND }
    }
    const top = trees ? Math.max(this.highWall, this.highTree) : this.highWall
    let from = 0, to = best
    if (oy > top) { if (dy >= 0) { this.t = best; return this.kind !== NONE } from = (top - oy) / dy } else if (dy > 0) to = Math.min(to, (top - oy) / dy)
    const x1 = this.x0 + this.cols * CELL, z1 = this.z0 + this.rows * CELL
    if (dx !== 0) { const a = (this.x0 - ox) / dx, b = (x1 - ox) / dx; from = Math.max(from, Math.min(a, b)); to = Math.min(to, Math.max(a, b)) } else if (ox < this.x0 || ox > x1) to = -1
    if (dz !== 0) { const a = (this.z0 - oz) / dz, b = (z1 - oz) / dz; from = Math.max(from, Math.min(a, b)); to = Math.min(to, Math.max(a, b)) } else if (oz < this.z0 || oz > z1) to = -1
    if (from > to) { this.t = best; return this.kind !== NONE }

    const ray = ++this.ray, bs = this.city.buildings
    let c = this.col(ox + dx * from), r = this.row(oz + dz * from)
    const sc = dx > 0 ? 1 : -1, sr = dz > 0 ? 1 : -1
    let tx = dx !== 0 ? (this.x0 + (c + (dx > 0 ? 1 : 0)) * CELL - ox) / dx : Infinity
    let tz = dz !== 0 ? (this.z0 + (r + (dz > 0 ? 1 : 0)) * CELL - oz) / dz : Infinity
    const wx = dx !== 0 ? CELL / Math.abs(dx) : Infinity, wz = dz !== 0 ? CELL / Math.abs(dz) : Infinity
    let enter = from
    for (;;) {
      const leave = Math.min(tx, tz, to), cell = r * this.cols + c
      const low = oy + dy * (dy < 0 ? leave : enter)
      if (low <= this.topWall[cell]) {
        for (let i = this.walls.start[cell], n = this.walls.start[cell + 1]; i < n; i++) {
          const w = this.walls.items[i]
          if (this.seen[w] === ray) continue
          this.seen[w] = ray
          const ex = this.bx[w] - this.ax[w], ez = this.bz[w] - this.az[w], det = dx * ez - dz * ex
          if (det < 1e-12 && det > -1e-12) continue
          const qx = this.ax[w] - ox, qz = this.az[w] - oz
          const t = (qx * ez - qz * ex) / det
          if (t < 0 || t >= best) continue
          const u = (qx * dz - qz * dx) / det
          if (u < 0 || u > 1 || oy + dy * t > bs[this.of[w]].h) continue
          best = t; this.kind = BUILDING; this.index = this.of[w]; this.nx = this.ox[w]; this.ny = 0; this.nz = this.oz[w]
          if (any) { this.t = best; return true }
        }
        if (dy !== 0) {
          for (let i = this.roofs.start[cell], n = this.roofs.start[cell + 1]; i < n; i++) {
            const b = this.roofs.items[i], t = (bs[b].h - oy) / dy
            if (t < enter - 1e-6 || t > leave + 1e-6 || t < 0 || t >= best || !insidePolygon(bs[b].p, ox + dx * t, oz + dz * t)) continue
            best = t; this.kind = BUILDING; this.index = b; this.nx = 0; this.ny = 1; this.nz = 0
            if (any) { this.t = best; return true }
          }
        }
      }
      if (trees && low <= this.topTree[cell]) {
        for (let i = this.crowns.start[cell], n = this.crowns.start[cell + 1]; i < n; i++) {
          const tree = this.crowns.items[i], k = tree * 5, wide = this.crown[k + 3], high = this.crown[k + 4]
          const px = (ox - this.crown[k]) / wide, py = (oy - this.crown[k + 1]) / high, pz = (oz - this.crown[k + 2]) / wide
          const vx = dx / wide, vy = dy / high, vz = dz / wide
          const qa = vx * vx + vy * vy + vz * vz, qb = px * vx + py * vy + pz * vz, qc = px * px + py * py + pz * pz - 1
          const disc = qb * qb - qa * qc
          if (disc < 0) continue
          const root = Math.sqrt(disc)
          if (root < qb) continue // behind the start
          const t = Math.max(0, (-qb - root) / qa)
          if (t >= best) continue
          best = t; this.kind = TREE; this.index = tree
          const gx = (px + vx * t) / wide, gy = (py + vy * t) / high, gz = (pz + vz * t) / wide, g = space(gx, gy, gz) || 1
          this.nx = gx / g; this.ny = gy / g; this.nz = gz / g
          if (any) { this.t = best; return true }
        }
      }
      if (best <= leave || leave >= to) break
      enter = leave
      if (tx < tz) { c += sc; tx += wx; if (c < 0 || c >= this.cols) break } else { r += sr; tz += wz; if (r < 0 || r >= this.rows) break }
    }
    this.t = best
    return this.kind !== NONE
  }

  raycast(origin: Vec3, direction: Vec3, max: number, options?: { trees?: boolean }): Hit {
    this.cast(origin[0], origin[1], origin[2], direction[0], direction[1], direction[2], max, options?.trees ?? true, true, false)
    return { distance: this.t, kind: KINDS[this.kind], index: this.index, normal: [this.nx, this.ny, this.nz] }
  }

  /** Only the distance of the first hit, without making objects. */
  far(o: Vec3, d: Vec3, max: number, trees: boolean): number {
    this.cast(o[0], o[1], o[2], d[0], d[1], d[2], max, trees, true, false)
    return this.t
  }

  blocked(a: Vec3, b: Vec3, options?: { trees?: boolean }): boolean {
    return this.between(a[0], a[1], a[2], b[0], b[1], b[2], options?.trees ?? true)
  }

  /** `blocked` without arrays, for the many tests a second of the simulation. */
  between(ax: number, ay: number, az: number, bx: number, by: number, bz: number, trees: boolean): boolean {
    const dx = bx - ax, dy = by - ay, dz = bz - az, d = space(dx, dy, dz)
    return d > 0.02 && this.cast(ax, ay, az, dx / d, dy / d, dz / d, d - 0.02, trees, false, true)
  }

  insideBuilding(x: number, z: number): number {
    if (x < this.x0 || z < this.z0 || x > this.x0 + this.cols * CELL || z > this.z0 + this.rows * CELL) return -1
    const cell = this.row(z) * this.cols + this.col(x)
    for (let i = this.roofs.start[cell]; i < this.roofs.start[cell + 1]; i++) {
      const b = this.roofs.items[i]
      if (insidePolygon(this.city.buildings[b].p, x, z)) return b
    }
    return -1
  }

  /** Is there a wall within a few steps? Most people are far from any, and need no further tests. */
  nearWall(x: number, z: number): boolean {
    const half = this.wide + 24, c = Math.floor((x + half) / FINE), r = Math.floor((z + half) / FINE), cell = r * this.fineCols + c
    return c >= 0 && r >= 0 && c < this.fineCols && r < this.fineCols && this.fine.start[cell] < this.fine.start[cell + 1]
  }

  /** Moves a point that is closer than `r` to a wall, or behind it, back into the open; the result is in px, pz. True when it was moved. */
  keepOut(x: number, z: number, r: number): boolean {
    const half = this.wide + 24
    const c = Math.floor((x + half) / FINE), row = Math.floor((z + half) / FINE)
    if (c < 0 || row < 0 || c >= this.fineCols || row >= this.fineCols) { this.px = x; this.pz = z; return false }
    const cell = row * this.fineCols + c, { start, items } = this.fine
    let moved = false, near = -1, nearest = Infinity
    for (let round = 0; round < 2; round++) {
      let again = false
      for (let i = start[cell]; i < start[cell + 1]; i++) {
        const w = items[i], d = this.toWall(w, x, z)
        if (d < nearest) { nearest = d; near = w }
        if (d >= r || d < 1e-6 || (x - this.ax[w]) * this.ox[w] + (z - this.az[w]) * this.oz[w] < 0) continue
        x = this.px + ((x - this.px) / d) * r; z = this.pz + ((z - this.pz) / d) * r
        moved = again = true
      }
      if (!again) break
    }
    if (near >= 0 && this.insideBuilding(x, z) >= 0) {
      this.toWall(near, x, z)
      x = this.px + this.ox[near] * r; z = this.pz + this.oz[near] * r
      moved = true
    }
    this.px = x; this.pz = z
    return moved
  }
}
