import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import type { CityData } from '../src/contracts.ts'
import { detail } from '../src/view/city/detail.ts'
import { findPlans, Footprints, makeDesign, type Design, type Site } from '../src/view/city/design.ts'
import { eachLine, kerbs, type Lines } from '../src/view/city/lines.ts'
import { MeshWriter } from '../src/view/city/mesh.ts'
import { outer } from '../src/view/city/outer.ts'
import { signedArea, triangulate, inset } from '../src/view/city/poly.ts'
import { roofPlan } from '../src/view/city/roof.ts'
import { Sections } from '../src/view/city/sections.ts'
import { caster, distant, simple, things, wide } from '../src/view/city/simple.ts'
import { inputs, made, MAP, OUT, STEPS, type Step } from '../tools/city/inputs.ts'
import { looksOf } from '../tools/city/looks.ts'
import { bare } from '../tools/city/tracks.ts'
import { SectionWriter } from '../tools/city/write.ts'
import { LOOK_BYTES, readLook, writeLook } from '../src/view/city/looks.ts'

const data: CityData = JSON.parse(fs.readFileSync(`${MAP}/city.json`, 'utf8')), open = (name: string): Sections => { const b = fs.readFileSync(`${OUT}/${name}.bin`); return new Sections(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, name) }

const looks = looksOf(data, JSON.parse(fs.readFileSync(`${MAP}/facts.json`, 'utf8')), 1720)

for (const step of Object.keys(STEPS) as Step[]) test(`public/city is not older than what it is made of: ${step}`, () => {
  assert.equal(made()[step], inputs(step), `the city has to be finished again: ${STEPS[step].how}`)
})

test('the small picture of the ground shows something', () => {
  const b = fs.readFileSync(`${OUT}/over.bin`), blocks = new Set<string>()
  for (let i = 16; i < 16 + 128 * 128 * 16; i += 16) blocks.add(b.toString('latin1', i, i + 16))
  assert.ok(blocks.size > 8000, `only ${blocks.size} of 16384 blocks differ: it was painted before the ground had been loaded`)
})

test('a list comes back from the file as it was', () => {
  const w = new SectionWriter('here'), n = 300, dice = (k: number): number => ((k * 7919 + 13) % 65537) - 32768
  const lists = { i8: Int8Array.from({ length: n }, (_, i) => dice(i)), u8: Uint8Array.from({ length: n }, (_, i) => dice(i)), i16: Int16Array.from({ length: n }, (_, i) => dice(i)), u16: Uint16Array.from({ length: n }, (_, i) => dice(i)), u32: Uint32Array.from({ length: n }, (_, i) => Math.abs(dice(i) * 70001)), f32: Float32Array.from({ length: n }, (_, i) => Math.round(dice(i) * 0.4) * 0.01) }
  for (const [k, a] of Object.entries(lists)) { w.list(`${k} raw`, a, 1, { raw: true }); w.list(k, a, 3, k === 'f32' ? { step: 0.01 } : {}) }
  w.list('apart', lists.u8, 4, { apart: true })
  const file = w.file(), s = new Sections(file.buffer.slice(0) as ArrayBuffer)
  assert.equal(s.head.stamp, 'here')
  for (const [k, a] of Object.entries(lists)) { assert.deepEqual(s.get(k), a, k); assert.deepEqual(s.get(`${k} raw`), a, `${k} raw`) }
  assert.deepEqual(s.get('apart'), lists.u8)
})

test('what has been seen of a house comes back from its 20 bytes', () => {
  let seen = 0
  for (const l of looks) {
    if (!l) continue
    const b = new Uint8Array(LOOK_BYTES), again = new Uint8Array(LOOK_BYTES); writeLook(l, b, 0); writeLook(readLook(b, 0), again, 0)
    assert.deepEqual(again, b); if (l.wall && l.balconies) seen++
  }
  assert.ok(seen > 1500, `${seen} houses have a look`)
})

test('a track goes back to the land around it, and wheels run along all of it', () => {
  // a field of 200 m with a path of 3 m across it, and another path that nobody has driven
  const strip = (x0: number, z0: number, x1: number, z1: number): number[] => [x0, 0, z0, x0, 0, z1, x1, 0, z1, x1, 0, z0], at = [strip(-100, -100, 100, -1.5), strip(-100, 1.5, 100, 40), strip(-100, 43, 100, 100), strip(-100, -1.5, 100, 1.5), strip(-100, 40, 100, 43)]
  const v = Float32Array.from(at.flat()), quads = (list: number[]): number[] => list.flatMap((q) => [0, 1, 2, 0, 2, 3].map((k) => q * 4 + k)), ix = Uint32Array.from([...quads([0, 1, 2]), ...quads([3, 4])])
  const bin = new Uint8Array(v.byteLength + ix.byteLength); bin.set(new Uint8Array(v.buffer)); bin.set(new Uint8Array(ix.buffer), v.byteLength)
  const map = { ground: [{ layer: 'soil', vertexByte: 0, vertices: 20, indexByte: v.byteLength, indices: 18 }, { layer: 'path', vertexByte: 0, vertices: 20, indexByte: v.byteLength + 72, indices: 12 }] } as unknown as CityData
  const { data: after, runs } = bare(map, bin.buffer, [{ p: [[-90, 0], [0, 0.3], [90, 0]], width: 3.2, tone: 'light' }])
  assert.deepEqual(after.ground.map((g) => [g.layer, g.indices]), [['soil', 18], ['path', 6], ['soil', 6]])
  assert.ok(Math.abs(runs.reduce((a, r) => a + r.length, 0) - 180) < 1); assert.ok(runs.every((r) => r.layer === 'soil' && r.length < 18.1))
  assert.deepEqual([runs.filter((r) => r.first).length, runs.filter((r) => r.last).length], [1, 1])
})

test('the page counts the same lines as the maps that point to them', () => {
  const s = open('ground'), l: Lines = { points: s.get('lines.points'), runs: s.get('lines.runs'), kinds: s.get('lines.kinds'), sets: s.head.numbers['lines.sets']! }, near = s.get<Uint16Array>('nearest'), n = near.length / 3, side = Math.sqrt(n), cell = 1408 / side
  const lines: { set: number; d(x: number, z: number): number }[] = [{ set: -1, d: () => 0 }]
  const last = eachLine(l, ({ ax, az, bx, bz, set }) => { const dx = bx - ax, dz = bz - az; lines.push({ set, d: (x, z) => { const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); return Math.hypot(x - ax - dx * t, z - az - dz * t) } }) })
  let seen = 0
  near.forEach((id, i) => {
    if (!id || i % 37) return
    const at = i % n, line = lines[id]!
    assert.ok(id <= last && line.set === Math.floor(i / n), `line ${id} of ${last} in map ${Math.floor(i / n)}`)
    assert.ok(line.d(((at % side) + 0.5) * cell - 704, (Math.floor(at / side) + 0.5) * cell - 704) < 7.7); seen++
  })
  assert.ok(seen > 5000)
  const k = kerbs(l), corners = k.geometry.getAttribute('position').count
  assert.ok(corners > 40000 && (k.geometry.getIndex()!.array as Uint32Array).every((i) => i < corners)); assert.equal(k.ranges.reduce((a, r) => a + r.count, 0), k.geometry.getIndex()!.count)
})

test('every house of the map has its far form in the files', () => {
  const near = data.buildings.filter((b) => b.near).length, houses = open('houses').ranges('houses'), ring = open('ring'), numbers = ring.get<Float32Array>('numbers')
  assert.equal(houses.length, near)
  houses.forEach((q, i) => { const p = data.buildings[i]!.p; assert.ok(q.count > 0 || 'own' in data.buildings[i]!, `house ${i} is empty`); assert.ok(!q.count || Math.hypot(p[0]! - q.x, p[1]! - q.z) < q.r + 2, `house ${i}`) })
  const inner = data.buildings.filter((b) => !b.near && !('own' in b) && Math.hypot(b.p[0]!, b.p[1]!) < (data.reach ?? 1600) + 120).length
  assert.ok(numbers.length / 4 > inner - 5 && numbers.length / 4 <= inner)
  for (let i = 0; i < numbers.length; i += 4) assert.equal(data.buildings[numbers[i + 1]!]!.floors, numbers[i + 2])
})

test('the outline tools keep the order of the corners', () => {
  const square = [0, 0, 10, 0, 10, -10, 0, -10]
  assert.equal(signedArea(square), 100)
  assert.ok(Math.abs(signedArea(inset(square, 1)) - 64) < 1e-9)
  assert.equal(triangulate(square).length, 6)
})

test('every house near by can be built, in all forms, with sound triangles', () => {
  const prints = new Footprints(data.buildings), plans = findPlans(data.buildings), doors: Site['doors'] = new Map()
  for (const [x, z, heading, i] of data.entrances) doors.set(i, [...(doors.get(i) ?? []), { x, z, heading }])
  const site: Site = { built: (x, z) => { const i = prints.at(x, z); return i < 0 ? 0 : data.buildings[i]!.h }, soft: () => true, plan: (i) => plans[i]!, look: (i) => looks[i] ?? {}, doors }
  const w = new MeshWriter()
  let near = 0, close = 0, far = 0, most = 0, ms = 0, items = 0
  const forms = { wide: 0, simple: 0, things: 0, shadowFar: 0, shadowNear: 0 }
  data.buildings.forEach((b, i) => {
    w.reset()
    if (!b.near) { distant(w, b); far += w.indices / 3; return }
    const d: Design = makeDesign(b, i, site)
    // rooms of different width still fill their wall, and both columns of a flat have the same dice but for the lowest bit
    for (const q of d.walls) q.up.forEach((c, k) => {
      const before = q.up[k - 1]
      assert.ok(Math.abs(c.u0 - (before?.u1 ?? 0)) < 1e-6 && c.u1 > c.u0 && (k < q.up.length - 1 || Math.abs(c.u1 - q.length) < 1e-6), `columns of ${i}`)
      assert.ok(!(c.seed & 1) || (before && before.seed === c.seed - 1), `flats of ${i}`)
    })
    const form = (name: keyof typeof forms, make: () => void, turned = true): void => { w.reset(); make(); forms[name] += w.indices / 3; sound(w, b.p, b.h, i, turned) }
    form('wide', () => { wide(w, d); things(w, d, 2) }); form('simple', () => simple(w, d)); form('things', () => things(w, d, 0)); form('shadowFar', () => caster(w, d, false), false); form('shadowNear', () => caster(w, d, true), false)
    const t = performance.now(); w.reset(); detail(w, d); ms += performance.now() - t
    sound(w, b.p, b.h, i)
    near++; close += w.indices / 3; most = Math.max(most, w.indices / 3)
    const plan = roofPlan(d); items += plan.items.length
    for (const q of plan.items) assert.ok(q.y > 1 && q.y < b.h + 11, `item height ${q.y} on ${i}`)
  })
  console.log({ near, ...forms, detailed: close, mean: Math.round(close / near), most, far, 'ms per house': +(ms / near).toFixed(2), items })
  assert.ok(ms / near < 12)
})

test('the houses around the centre are sound and light', () => {
  const w = new MeshWriter(), t = new MeshWriter(), plans = findPlans(data.buildings)
  let n = 0, seen = 0, dark = 0, most = 0
  const start = performance.now()
  data.buildings.forEach((b, i) => {
    if (b.near || Math.max(Math.abs(b.p[0]!), Math.abs(b.p[1]!)) > (data.reach ?? 1600)) return
    w.reset(); t.reset(); outer(w, t, b, i, plans[i]!, looks[i] ?? {}); if (n % 7 === 0) sound(w, b.p, b.h, i)
    n++; seen += w.indices / 3; dark += t.indices / 3; most = Math.max(most, w.indices / 3)
  })
  console.log({ outer: n, triangles: seen, mean: Math.round(seen / n), most, shadow: dark, ms: Math.round(performance.now() - start) })
  assert.ok(seen / n < 105)
})

/** no NaN, normals agree with the winding, nothing far outside the outline */
/** `turned`: shadows are thrown by both sides, so their winding does not matter */
function sound(w: MeshWriter, p: number[], h: number, id: number, turned = true): void {
  if (!w.indices) return
  const g = w.geometry(), pos = g.getAttribute('position').array, nrm = g.getAttribute('normal').array, ix = g.getIndex()!.array
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, bad = 0
  for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]!); x1 = Math.max(x1, p[i]!); z0 = Math.min(z0, p[i + 1]!); z1 = Math.max(z1, p[i + 1]!) }
  for (let i = 0; i < pos.length; i += 3) {
    assert.ok(Number.isFinite(pos[i]! + pos[i + 1]! + pos[i + 2]!), `NaN in ${id}`)
    assert.ok(pos[i]! > x0 - 13 && pos[i]! < x1 + 13 && pos[i + 2]! > z0 - 13 && pos[i + 2]! < z1 + 13 && pos[i + 1]! < h + 14, `outside ${id}: ${pos[i]} ${pos[i + 1]} ${pos[i + 2]}`)
  }
  for (let i = 0; i < ix.length; i += 3) {
    const [a, b, c] = [ix[i]! * 3, ix[i + 1]! * 3, ix[i + 2]! * 3], u = [0, 1, 2].map((k) => pos[b + k]! - pos[a + k]!), v = [0, 1, 2].map((k) => pos[c + k]! - pos[a + k]!)
    const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!], l = Math.hypot(...n)
    if (l < 1e-5) continue
    const m = (ix[i]! * 4), dot = (n[0]! * nrm[m]! + n[1]! * nrm[m + 1]! + n[2]! * nrm[m + 2]!) / l / 127
    if (dot < 0.2) bad++
  }
  // an outline with a needle for a corner may twist one narrow strip
  if (turned) assert.ok(bad <= 2, `${bad} of ${ix.length / 3} triangles of house ${id} face the wrong way`)
}
