/**
 * Reads centre.bin and ring.bin with the reader of the page and compares them with the full map, number by number, and the maps of what lies
 * where with the triangles of ground.bin, cell by cell.
 *
 *   node --experimental-strip-types tools/world/compare.ts [FOLDER WITH city.json AND ground.bin] [FOLDER WITH centre.bin AND ring.bin]
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { CityData } from '../../src/contracts.ts'
import { readCentre, readRing, type Sheet, SHEET_LAYERS } from '../../src/world/read.ts'

const full = process.argv[2] ?? 'public/world', packed = process.argv[3] ?? full
const bytes = (name: string): ArrayBuffer => { const b = readFileSync(name); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }
const map: CityData & { stamp: string; centre: Record<string, number> } = JSON.parse(readFileSync(`${full}/city.json`, 'utf8')), ground = bytes(`${full}/ground.bin`)

/** runs a reader and keeps the time of its longest step */
function timed<T>(what: string, steps: Generator<void, T>): T {
  for (let longest = 0, all = 0, n = 1; ; n++) {
    const t = performance.now(), s = steps.next(), took = performance.now() - t
    longest = Math.max(longest, took); all += took
    if (s.done) { console.log(`${what}: ${all.toFixed(1)} ms in ${n} steps, the longest ${longest.toFixed(1)} ms`); return s.value }
  }
}
/** every number of two trees of lists and objects is the same, up to `off` */
function same(a: unknown, b: unknown, off: number, where: string): void {
  if (typeof a === 'number' && typeof b === 'number') { if (!(Math.abs(a - b) <= off)) assert.fail(`${where}: ${a} and ${b}`); return }
  if (Array.isArray(a) && Array.isArray(b)) { assert.equal(a.length, b.length, `${where}: number of entries`); for (let i = 0; i < a.length; i++) same(a[i], b[i], off, `${where}[${i}]`); return }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort(), where)
    for (const k of Object.keys(a)) same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], off, `${where}.${k}`)
    return
  }
  assert.equal(a, b, where)
}
/** an angle is the same after a full turn */
const turned = <T extends unknown[]>(rows: T[], at: number, like?: T[]): T[] => rows.map((r, i) => {
  const c = [...r] as T, h = c[at] as number
  let a = ((h % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)
  if (like) { const b = like[i][at] as number; if (a - b > Math.PI) a -= 2 * Math.PI; if (b - a > Math.PI) a += 2 * Math.PI }
  c[at] = a
  return c
})

const near = readCentre(bytes(`${packed}/centre.bin`)), centre = timed('centre.bin', near), { city } = centre, n = map.centre
assert.equal(centre.stamp, map.stamp); assert.equal(city.reach, undefined)
// the centre alone: only its own lanes are named
city.lanes.forEach((l, i) => { for (const k of [...l.next, ...(l.yield ?? [])]) assert.ok(k < n.lanes, `lane ${i} names ${k}`) })
for (const [a, b] of city.walks.edges) assert.ok(a < n.nodes && b < n.nodes)
const counts = [city.buildings.length, city.trees.length, city.props.length, city.parking.length, city.lanes.length, city.walks.nodes.length, city.walks.edges.length]
assert.deepEqual(counts, [n.buildings, n.trees, n.props, n.parking, n.lanes, n.nodes, n.edges])
console.log('centre alone: houses, trees, props, bays, lanes, walk nodes, edges', counts.join(' '), '| lanes that end there', city.lanes.filter((l) => !l.next.length).length)
const before = JSON.stringify([city.buildings, city.trees, city.props, city.parking, city.lanes.map((l) => l.p), city.walks])

const ring = timed('ring.bin', readRing(bytes(`${packed}/ring.bin`), city))
assert.equal(ring.stamp, map.stamp); assert.equal(city.reach, map.reach)
const after = JSON.stringify([city.buildings.slice(0, counts[0]), city.trees.slice(0, counts[1]), city.props.slice(0, counts[2]), city.parking.slice(0, counts[3]), city.lanes.slice(0, counts[4]).map((l) => l.p),
  { nodes: city.walks.nodes.slice(0, counts[5]), edges: city.walks.edges.slice(0, counts[6]) }])
assert.ok(before === after, 'the ring has moved something of the centre')

// houses and doors to the last digit: the face of a house is drawn with dice thrown from its corners and its seed, at home and in the page
// `own` stays at home: only the tool that bakes the houses leaves those out that a model draws
same(city.buildings, map.buildings.map(({ own: _, ...b }) => b), 0, 'buildings')
same(city.entrances, map.entrances, 0, 'entrances')
same(city.trees.map((t) => t[5]), map.trees.map((t) => t[5]), 0, 'colour of the trees')
for (const [k, n] of [['trees', 2], ['parking', 2], ['props', 3]] as const) same(city[k].map((q) => q.slice(0, n)), map[k].map((q) => q.slice(0, n)), 0, `places of ${k}`)
same(turned(city.trees, 4, turned(map.trees, 4)), turned(map.trees, 4), 0.0501, 'trees')
same(turned(city.props, 3, turned(map.props, 3)), turned(map.props, 3), 0.0176, 'props')
same(turned(city.parking, 2, turned(map.parking, 2)), turned(map.parking, 2), 0.0082, 'parking')
same(city.lanes, map.lanes, 0, 'lanes')
same(city.walks, map.walks, 0, 'walks')
same(city.areas, map.areas, 0, 'areas')
same(city.names, map.names, 0, 'names')
same([city.origin, city.half, city.species], [map.origin, map.half, map.species], 0, 'head')
console.log(`all numbers agree: ${city.buildings.length} houses, ${city.trees.length} trees, ${city.lanes.length} lanes, ${city.walks.nodes.length} walk nodes`)

/** the rule of the game: a cell belongs to the triangle that holds its middle; and how high that triangle is there */
function drawn({ half, cell, n: rows }: Sheet): { kinds: Uint8Array; tall: Float32Array } {
  const kinds = new Uint8Array(rows * rows).fill(15), tall = new Float32Array(rows * rows)
  for (const g of map.ground) {
    const v = new Float32Array(ground, g.vertexByte, g.vertices * 3), ix = new Uint32Array(ground, g.indexByte, g.indices), kind = SHEET_LAYERS.indexOf(g.layer)
    for (let t = 0; t < ix.length; t += 3) {
      const [xs, ys, zs] = [0, 1, 2].map((a) => [0, 1, 2].map((k) => v[ix[t + k] * 3 + a])), size = (xs[1] - xs[0]) * (zs[2] - zs[0]) - (xs[2] - xs[0]) * (zs[1] - zs[0])
      if (Math.abs(size) < 1e-6) continue
      const east = ((ys[1] - ys[0]) * (zs[2] - zs[0]) - (ys[2] - ys[0]) * (zs[1] - zs[0])) / size, south = ((xs[1] - xs[0]) * (ys[2] - ys[0]) - (xs[2] - xs[0]) * (ys[1] - ys[0])) / size
      const r1 = Math.min(rows - 1, Math.floor((Math.max(...zs) + half) / cell - 0.5))
      for (let r = Math.max(0, Math.ceil((Math.min(...zs) + half) / cell - 0.5)); r <= r1; r++) {
        const z = (r + 0.5) * cell - half
        let from = Infinity, to = -Infinity
        for (let e = 0; e < 3; e++) { const f = (e + 1) % 3; if (zs[e] > z === zs[f] > z) continue; const x = xs[e] + ((xs[f] - xs[e]) * (z - zs[e])) / (zs[f] - zs[e]); from = Math.min(from, x); to = Math.max(to, x) }
        for (let c = Math.max(0, Math.ceil((from + half) / cell - 0.5)); c <= Math.min(rows - 1, Math.floor((to + half) / cell - 0.5)); c++) { kinds[r * rows + c] = kind; tall[r * rows + c] = ys[0] + east * ((c + 0.5) * cell - half - xs[0]) + south * (z - zs[0]) }
      }
    }
  }
  return { kinds, tall }
}
for (const [name, s] of [['centre', centre.sheet], ['ring', ring.sheet]] as const) {
  const { kinds: want, tall } = drawn(s)
  let wrong = 0, empty = 0, low = 0, sand = 0, off = 0
  for (let k = 0; k < want.length; k++) {
    const is = k & 1 ? s.kinds[k >> 1] >> 4 : s.kinds[k >> 1] & 15
    if (is !== want[k]) wrong++
    if (is === 15) empty++
    // the ring's map counts only where the centre's ends
    const row = Math.floor(k / s.n), col = k % s.n, far = Math.max(Math.abs((row + 0.5) * s.cell - s.half), Math.abs((col + 0.5) * s.cell - s.half))
    if (is !== want[k] || (s !== centre.sheet && far < centre.sheet.half)) continue
    if (is === 7) { sand++; off = Math.max(off, Math.abs(s.beach[Math.floor(row / 4) * Math.ceil(s.n / 4) + Math.floor(col / 4)] - tall[k])) } else if (Math.abs(s.levels[is] - tall[k]) > 0.02) low++
  }
  console.log(`${name}: ${s.n} x ${s.n} cells of ${s.cell} m, ${wrong} differ from the triangles, ${empty} are empty; levels ${s.levels.join(' ')}, ${low} cells have another height; ${sand} cells of sand, off by ${off.toFixed(2)} m at most`)
  assert.ok(wrong < want.length * 2e-5 && empty === 0 && low < want.length * 2e-4 && off < 0.3)
}
/** the sea and the lakes: the same triangles, every corner within the rounding */
const waters = map.ground.filter((g) => g.layer === 'water')
assert.equal(waters.length, 2)
for (const [k, { position, index }] of [centre.sea, centre.lakes].entries()) {
  const g = waters[k]
  assert.deepEqual(index, new Uint32Array(ground, g.indexByte, g.indices), 'corners of the water')
  same([...position], [...new Float32Array(ground, g.vertexByte, g.vertices * 3)], 0.0501, 'water')
}
console.log(`water: ${centre.sea.index.length / 3} triangles of the sea and ${centre.lakes.index.length / 3} of lakes agree`)
console.log('ALL GOOD')
