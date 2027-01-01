/**
 * Everything of the city that is the same for every player is worked out here, once, and not on his phone: the ground with its marks and maps, and
 * the far form of every house. Run it after every new map and after every change in the files that inputs.ts names:
 *
 *   node --experimental-strip-types tools/city/finish.ts [folder of the full city.json, ground.bin and facts.json]
 *
 * It writes three files into public/city, in the order in which they are needed: houses.bin (the first picture), ground.bin (what the ground looks like
 * from near by), ring.bin (the city around the centre). A test tells when they are old.
 */
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import type { CityData } from '../../src/contracts.ts'
import { findPlans, Footprints, makeDesign, type Site } from '../../src/view/city/design.ts'
import { GRID, LAYER } from '../../src/view/city/layers.ts'
import { MeshWriter } from '../../src/view/city/mesh.ts'
import { outer } from '../../src/view/city/outer.ts'
import type { Range } from '../../src/view/city/pieces.ts'
import { plots } from '../../src/view/city/plots.ts'
import { roofPlan, type RoofItem } from '../../src/view/city/roof.ts'
import { caster, distant, things, wide } from '../../src/view/city/simple.ts'
import { LAYERS } from '../../src/view/city/textures.ts'
import { LOOK_BYTES, readLook, writeLook, type Look } from '../../src/view/city/looks.ts'
import { edgesOf, type Street } from './edges.ts'
import { nets, type Court, type Walk } from './fields.ts'
import { makeGround, type Land, type Marks } from './ground.ts'
import { MAP, note, OUT, SURFACES } from './inputs.ts'
import { floors, greens, looksOf, type Facts } from './looks.ts'
import { bare, type Track } from './tracks.ts'
import { SectionWriter } from './write.ts'

/** the houses around the centre come in squares of this size, each a mesh of its own */
const SQUARE = 800
const from = process.argv[2] ?? MAP, data = JSON.parse(fs.readFileSync(`${from}/city.json`, 'utf8')) as CityData & { stamp?: string }, file = fs.readFileSync(`${from}/ground.bin`), bin = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer
const surfaces = JSON.parse(fs.readFileSync(SURFACES, 'utf8')) as Record<string, { size: number }>
const stamp = data.stamp ?? '', houses = new SectionWriter(stamp), floor = new SectionWriter(stamp), ring = new SectionWriter(stamp)
const facts = JSON.parse(fs.readFileSync(`${from}/facts.json`, 'utf8')) as Facts & { tracks?: Track[]; courts?: Court[]; promenade?: Walk[]; strips?: Street[]; beach?: { what: string; p?: [number, number][] }[] }
const worn = bare(data, bin, facts.tracks ?? []), ground = makeGround(worn.data, worn.bin, greens(facts), floors(data, facts), worn.runs, { courts: facts.courts ?? [], promenade: facts.promenade ?? [] })

/** a house with a model of its own is drawn by somebody else: here it is an empty piece */
const mine = (b: CityData['buildings'][number]): boolean => (b as { own?: boolean }).own === true
const mesh = (to: SectionWriter, name: string, w: MeshWriter, ranges: Range[], bare = false): void => { const { lists, index, box } = w.lists(false, bare); to.mesh(name, lists, index, ranges, box) }

// ------------------------------------------------------------------------------------------ houses of the centre

/** the looks as the page reads them, so that both sides see the same colours to the last bit */
const looks = looksOf(data, facts, (data.reach ?? 1600) + 120).map((l) => { const b = new Uint8Array(LOOK_BYTES); if (l) writeLook(l, b, 0); return { bytes: b, look: readLook(b, 0) as Look } })

const plans = findPlans(data.buildings), prints = new Footprints(data.buildings), doors: Site['doors'] = new Map()
for (const [x, z, heading, i] of data.entrances) { const list = doors.get(i); if (list) list.push({ x, z, heading }); else doors.set(i, [{ x, z, heading }]) }
const site: Site = { built: (x, z) => { const i = prints.at(x, z); return i < 0 ? 0 : data.buildings[i]!.h }, soft: (x, z) => { const l = ground.layerAt(x, z); return l === LAYER.grass || l === LAYER.soil }, plan: (i) => plans[i]!, look: (i) => looks[i]!.look, doors }
{
  const seen = new MeshWriter(), dark = new MeshWriter(), pieces: Range[] = [], shadows: Range[] = [], gardens: number[] = [], items: RoofItem[] = []
  data.buildings.forEach((b, i) => {
    if (!b.near) return
    // the page counts the pieces like the houses
    if (pieces.length !== i) throw new Error('the houses of the centre have to come first in the map')
    if (mine(b)) { pieces.push(seen.piece()); shadows.push(dark.piece()); return }
    const d = makeDesign(b, i, site), g = d.garden
    seen.calm(); wide(seen, d); things(seen, d, 2); pieces.push(seen.piece()); dark.calm(); caster(dark, d, false); shadows.push(dark.piece())
    if (g) gardens.push(i, g.x, g.z, g.axis, g.u0, g.u1, g.v0, g.v1, g.walls.reduce((n, w, k) => n + (w ? 1 << k : 0), 0), g.street, g.high, g.a, g.b)
    items.push(...roofPlan(d).items)
  })
  mesh(houses, 'houses', seen, pieces); mesh(houses, 'shadows', dark, shadows, true)
  floor.list('looks', Uint8Array.from(pieces.flatMap((_, i) => [...looks[i]!.bytes])), LOOK_BYTES, { apart: true })
  floor.list('gardens', Float32Array.from(gardens), 13, { raw: true })
  const names = [...new Set(items.map((q) => q.name))].sort()
  houses.words('items', names)
  houses.list('items.where', Float32Array.from(items.flatMap((q) => [q.x, q.y, q.z])), 3, { step: GRID }); houses.list('items.name', Uint8Array.from(items, (q) => names.indexOf(q.name)))
  houses.list('items.turn', Uint16Array.from(items, (q) => Math.round((q.heading / (2 * Math.PI)) * 65536) & 65535)); houses.list('items.scale', Uint8Array.from(items, (q) => Math.round((q.scale ?? 1) * 100)))
}
{
  // the walk by the sea ends at a low wall with a broad top; where a rail was seen, it stands on it
  const beach = (facts.beach ?? []).filter((q) => q.p), sea = beach.filter((q) => q.what === 'wall').map((q) => ({ p: q.p!, wide: 0.9, high: 0.45, rail: beach.some((r) => r.what === 'handrail' && r.p![0]![0] === q.p![0]![0]) }))
  const low = new MeshWriter(), pieces = await plots(low, data, bin, (i) => ground.seeds[i], ground.layerAt, edgesOf(facts.strips ?? []), sea, nets(facts.courts ?? []))
  mesh(floor, 'fences', low, pieces)
}

// ------------------------------------------------------------------------------------------ the ground

const land = (to: SectionWriter, name: string, l: Land): void => to.mesh(name, { position: { data: l.position, parts: 3, whole: false, step: GRID }, aMat: { data: l.mat, parts: 4, whole: false } }, l.index, l.ranges)
const marks = (to: SectionWriter, name: string, m: Marks): void => {
  to.list(`${name}.where`, m.where, 2, { step: GRID }); to.list(`${name}.turn`, m.turn); to.list(`${name}.size`, m.size, 2); to.list(`${name}.what`, m.what); to.list(`${name}.seed`, m.seed)
  to.list(`${name}.runs`, Uint32Array.from(m.ranges.flatMap((r) => [r.start, r.count])), 2); to.list(`${name}.balls`, Float32Array.from(m.ranges.flatMap((r) => [r.x, r.y, r.z, r.r])), 4, { raw: true })
}
// how the real ground differs in colour from what the shader paints, in cells; the list may be missing
if (fs.existsSync(`${from}/tint.json`)) {
  const tint = JSON.parse(fs.readFileSync(`${from}/tint.json`, 'utf8')) as Record<'near' | 'far', { cell: number; x0: number; z0: number; n: number; rgb: number[]; scrub?: number[] }>
  for (const [to, t] of [[floor, tint.near], [ring, tint.far]] as const) { to.numbers('tint', [t.x0, t.z0, t.cell, t.n]); to.list('tint', Uint8Array.from(t.rgb), 3); if (t.scrub) to.list('scrub', Uint8Array.from(t.scrub)) }
}
houses.numbers('sizes', LAYERS.map((k) => surfaces[k]?.size ?? 2))
houses.mesh('plain', { position: { data: ground.plain.position, parts: 3, whole: false, step: GRID } }, ground.plain.index, [])
land(floor, 'land', ground.land.centre); marks(floor, 'marks', ground.marks.centre)
floor.list('lines.points', ground.lines.points, 2, { step: GRID }); floor.list('lines.runs', ground.lines.runs); floor.list('lines.kinds', ground.lines.kinds); floor.numbers('lines.sets', ground.lines.sets)
floor.list('nearest', ground.nearest, 1, { raw: true }); floor.list('zone', ground.zone.data, 4, { apart: true }); floor.numbers('shore', ground.shore)

land(ring, 'land', ground.land.ring); marks(ring, 'marks', ground.marks.ring); ring.list('belt', ground.belt.data, 4, { apart: true })

// ------------------------------------------------------------------------------------------ houses around the centre

{
  const squares = new Map<string, number[]>(), horizon: number[] = [], sky = new MeshWriter(), far: Range[] = []
  data.buildings.forEach((b, i) => {
    if (b.near) return
    if (Math.hypot(b.p[0]!, b.p[1]!) >= (data.reach ?? 1600) + 120) { horizon.push(i); return }
    const key = `${Math.floor(b.p[0]! / SQUARE)} ${Math.floor(b.p[1]! / SQUARE)}`, list = squares.get(key)
    if (list) list.push(i); else squares.set(key, [i])
  })
  const nearest = [...squares].sort(([a], [b]) => away(a) - away(b)), numbers: number[] = []
  nearest.forEach(([, list], k) => {
    const seen = new MeshWriter(), dark = new MeshWriter(), pieces: Range[] = [], shadows: Range[] = []
    for (const i of list) { if (mine(data.buildings[i]!)) continue; outer(seen, dark, data.buildings[i]!, i, plans[i]!, looks[i]!.look); const q = seen.piece(), t = dark.piece(); if (q.count) { pieces.push(q); shadows.push(t); numbers.push(k, i, data.buildings[i]!.floors, data.buildings[i]!.h) } }
    mesh(ring, `houses ${k}`, seen, pieces); mesh(ring, `shadows ${k}`, dark, shadows, true)
  })
  // square, number of the house, floors, height
  ring.list('numbers', Float32Array.from(numbers), 4, { raw: true })
  ring.list('looks', Uint8Array.from(Array.from({ length: numbers.length / 4 }, (_, k) => [...looks[numbers[k * 4 + 1]!]!.bytes]).flat()), LOOK_BYTES, { apart: true })
  // the horizon in squares of 600 m
  const blocks = new Map<string, number[]>()
  for (const i of horizon) { const p = data.buildings[i]!.p, key = `${Math.floor(p[1]! / 600)} ${Math.floor(p[0]! / 600)}`, list = blocks.get(key); if (list) list.push(i); else blocks.set(key, [i]) }
  for (const [, list] of [...blocks].sort()) { for (const i of list) distant(sky, data.buildings[i]!); far.push(sky.piece()) }
  mesh(ring, 'horizon', sky, far)
}
function away(key: string): number { const [x, z] = key.split(' ').map(Number) as [number, number]; return Math.hypot(x + 0.5, z + 0.5) }

// ------------------------------------------------------------------------------------------

fs.mkdirSync(OUT, { recursive: true })
for (const [name, w] of [['houses', houses], ['ground', floor], ['ring', ring]] as const) {
  const bytes = w.file(), to = path.join(OUT, `${name}.bin`)
  fs.writeFileSync(`${to}.new`, bytes); fs.renameSync(`${to}.new`, to)
  console.log(`${name}.bin: ${(bytes.length / 1e6).toFixed(2)} MB, on the line ${(zlib.gzipSync(bytes, { level: 6 }).length / 1e6).toFixed(2)} MB`)
}
note('meshes', from)
