/** All kerbs, driving lanes and house walls of the centre as lines: the ground shader looks up which one is nearest, and the kerb stones follow the first. */
import * as THREE from 'three'
import { HALF, LAYER } from './layers.ts'
import type { Range } from './pieces.ts'
import { hash } from './rand.ts'

/** `points`: x, z of all lines after each other; `runs`: how many points each has; `kinds`: a number for each; `sets`: how many are kerbs, lanes, walls */
export interface Lines { points: Float32Array; runs: Uint16Array; kinds: Uint8Array; sets: number[] }
export interface Line { id: number; ax: number; az: number; bx: number; bz: number; /** metres from the start of the whole line, and all of it */ along: number; total: number; number: number; kind: number; set: number }

/** how far from a line the shader still asks for it: kerbs, lanes, walls */
export const REACH = [7.6, 2.9, 5] as const

/** Every straight piece with its number. The maps made at home hold these numbers, so both sides have to count in the same way. */
export function eachLine(l: Lines, use: (line: Line) => void): number {
  const { points: p } = l, line: Line = { id: 0, ax: 0, az: 0, bx: 0, bz: 0, along: 0, total: 0, number: 0, kind: 0, set: 0 }
  let at = 0, i = 0
  l.sets.forEach((many, set) => {
    for (let number = 0; number < many; number++, i++) {
      // walls go round the house and end where they began
      const n = l.runs[i]!, end = set === 2 ? n : n - 1, limit = HALF + REACH[set]!
      let total = 0
      for (let k = 0; k < end; k++) { const a = (at + k) * 2, b = (at + (k + 1) % n) * 2; total += Math.hypot(p[b]! - p[a]!, p[b + 1]! - p[a + 1]!) }
      line.total = total; line.along = 0; line.number = number; line.kind = l.kinds[i]!; line.set = set
      for (let k = 0; k < end; k++) {
        const a = (at + k) * 2, b = (at + (k + 1) % n) * 2, ax = p[a]!, az = p[a + 1]!, bx = p[b]!, bz = p[b + 1]!, length = Math.hypot(bx - ax, bz - az)
        if (length >= 0.02 && Math.min(Math.abs(ax), Math.abs(bx)) <= limit && Math.min(Math.abs(az), Math.abs(bz)) <= limit) { line.id++; line.ax = ax; line.az = az; line.bx = bx; line.bz = bz; use(line) }
        line.along += length
      }
      at += n
    }
  })
  return line.id
}

/** the table that the numbers point to: two texels a line */
export function lineTable(l: Lines): THREE.DataTexture {
  let data = new Float32Array(2048 * 4 * 32)
  const last = eachLine(l, (q) => {
    const i = q.id * 8
    if (i + 8 > data.length) { const more = new Float32Array(data.length * 2); more.set(data); data = more }
    data[i] = q.ax; data[i + 1] = q.az; data[i + 2] = q.bx; data[i + 3] = q.bz; data[i + 4] = q.along; data[i + 5] = q.total; data[i + 6] = q.number; data[i + 7] = q.kind
  })
  const rows = Math.floor(last / 1024) + 1, t = new THREE.DataTexture(data.slice(0, rows * 8192), 2048, rows, THREE.RGBAFormat, THREE.FloatType)
  t.magFilter = t.minFilter = THREE.NearestFilter; t.needsUpdate = true
  return t
}

/** Kerb stones: six corners across, all along the first set of lines, in pieces of 100 m. The kind of a line is the paint of its stones. */
export function kerbs(l: Lines): { geometry: THREE.BufferGeometry; ranges: Range[] } {
  const p = l.points, many = l.sets[0]!, half = 0.075, top = 0.152, low = -0.12, ranges: Range[] = []
  // across the stone: how far to the side, height, direction it faces (sideways, up), place on the picture
  const SHAPE = [[1.12, low, 1, 0.1, half + top - low], [1, top - 0.02, 0.95, 0.3, half + 0.02], [0.75, top, 0.3, 0.95, half * 0.75], [-0.75, top, -0.3, 0.95, -half * 0.75], [-1, top - 0.02, -0.95, 0.3, -half - 0.02], [-1.12, low, -1, 0.1, -half - top + low]] as const
  let rows = 0, spans = 0
  for (let i = 0; i < many; i++) { rows += l.runs[i]!; spans += l.runs[i]! - 1 }
  const position = new Float32Array(rows * 18), face = new Int8Array(rows * 24), uv = new Float32Array(rows * 12), mat = new Uint8Array(rows * 24), index = new Uint32Array(spans * 30)
  let v = 0, at = 0, done = 0, first = 0, block = NaN, x0 = 0, x1 = 0, z0 = 0, z1 = 0
  const close = (): void => { if (at > first) ranges.push({ start: first, count: at - first, x: (x0 + x1) / 2, y: 0, z: (z0 + z1) / 2, r: Math.hypot(x1 - x0, z1 - z0) / 2 + 1 }); first = at; x0 = z0 = Infinity; x1 = z1 = -Infinity }
  for (let i = 0; i < many; i++) {
    const n = l.runs[i]!, e = (done + n - 1) * 2, s = done * 2, m = (done + (n >> 1)) * 2, key = Math.floor((p[m]! + 2000) / 100) * 64 + Math.floor((p[m + 1]! + 2000) / 100), seed = hash(i, 41), closed = Math.hypot(p[s]! - p[e]!, p[s + 1]! - p[e + 1]!) < 0.01
    if (key !== block) { close(); block = key }
    let along = 0
    for (let k = 0; k < n; k++) {
      const c = (done + k) * 2, x = p[c]!, z = p[c + 1]!, a = k ? c - 2 : closed ? e - 2 : -1, b = k < n - 1 ? c + 2 : closed ? s + 2 : -1
      let ux = 0, uz = 0, sides = 0
      if (a >= 0) { const dx = x - p[a]!, dz = z - p[a + 1]!, d = Math.hypot(dx, dz) || 1; ux += dx / d; uz += dz / d; sides++; if (k) along += Math.hypot(dx, dz) }
      if (b >= 0) { const dx = p[b]! - x, dz = p[b + 1]! - z, d = Math.hypot(dx, dz) || 1; ux += dx / d; uz += dz / d; sides++ }
      const d = Math.hypot(ux, uz) || 1, wide = half / Math.max(0.5, d / sides), nx = -uz / d, nz = ux / d
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z
      for (let q = 0; q < 6; q++, v++) {
        const [side, y, out, up, across] = SHAPE[q]!
        position[v * 3] = x + nx * wide * side; position[v * 3 + 1] = y; position[v * 3 + 2] = z + nz * wide * side
        face[v * 4] = nx * out * 127; face[v * 4 + 1] = up * 127; face[v * 4 + 2] = nz * out * 127
        uv[v * 2] = along; uv[v * 2 + 1] = across
        mat[v * 4] = LAYER.kerb; mat[v * 4 + 1] = l.kinds[i]!; mat[v * 4 + 2] = seed; mat[v * 4 + 3] = seed >> 8
        if (k && q < 5) { const r = v - 6; index[at++] = r; index[at++] = r + 1; index[at++] = v + 1; index[at++] = r; index[at++] = v + 1; index[at++] = v }
      }
    }
    done += n
  }
  close()
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(position, 3)); g.setAttribute('aFace', new THREE.BufferAttribute(face, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('aMat', new THREE.BufferAttribute(mat, 4))
  g.setIndex(new THREE.BufferAttribute(index, 1))
  return { geometry: g, ranges }
}
