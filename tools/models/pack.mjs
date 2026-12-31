// Packs raw meshes into small GLB files: node pack.mjs IN.json OUT.glb
// IN.json: { meshes: [{ name, vertices, triangles, attributes: { POSITION: [offset, 3], NORMAL: [offset, 3], TEXCOORD_0: [offset, 2], COLOR_0: [offset, 4] }, index: offset }] }
// beside IN.bin (little-endian float32 and uint32). Positions become 16 bit, normals 8 bit, uv 16 bit, colours 8 bit; buffers are compressed with meshopt.
import fs from 'node:fs'
import { MeshoptEncoder as E } from 'meshoptimizer'

const [src, out] = process.argv.slice(2)
await E.ready
const spec = JSON.parse(fs.readFileSync(src, 'utf8')), raw = fs.readFileSync(src.replace(/json$/, 'bin'))
const floats = (at, n) => new Float32Array(raw.buffer, raw.byteOffset + at, n)
const g = { asset: { version: '2.0' }, extensionsUsed: ['KHR_mesh_quantization', 'EXT_meshopt_compression'], extensionsRequired: ['KHR_mesh_quantization', 'EXT_meshopt_compression'],
  scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], accessors: [], bufferViews: [], buffers: [{ byteLength: 0 }, { byteLength: 0, extensions: { EXT_meshopt_compression: { fallback: true } } }] }
const parts = []; let packed = 0, plain = 0

/** one compressed buffer view; `stride` 0 is an index list */
function view(bytes, count, stride, target) {
  const data = stride ? E.encodeGltfBuffer(bytes, count, stride, 'ATTRIBUTES') : E.encodeGltfBuffer(bytes, count, bytes.length / count, 'TRIANGLES')
  const size = bytes.length
  g.bufferViews.push({ buffer: 1, byteOffset: plain, byteLength: size, ...(stride ? { byteStride: stride } : {}), target,
    extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: packed, byteLength: data.length, byteStride: stride || size / count, count, mode: stride ? 'ATTRIBUTES' : 'TRIANGLES' } } })
  parts.push(data, new Uint8Array((4 - (data.length % 4)) % 4)); packed += Math.ceil(data.length / 4) * 4; plain += Math.ceil(size / 4) * 4
  return g.bufferViews.length - 1
}

for (const m of spec.meshes) {
  const n = m.vertices, index = new Uint32Array(raw.buffer.slice(raw.byteOffset + m.index, raw.byteOffset + m.index + m.triangles * 12))
  const [remap, unique] = E.reorderMesh(index, true, true)
  const move = (from, size) => { const to = new Float32Array(unique * size); for (let i = 0; i < n; i++) if (remap[i] !== 0xffffffff) for (let k = 0; k < size; k++) to[remap[i] * size + k] = from[i * size + k]; return to }
  const at = {}, get = (name) => { const a = m.attributes[name]; return a && move(floats(a[0], n * a[1]), a[1]) }
  const P = get('POSITION'), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]
  for (let i = 0; i < P.length; i++) { lo[i % 3] = Math.min(lo[i % 3], P[i]); hi[i % 3] = Math.max(hi[i % 3], P[i]) }
  const mid = lo.map((v, k) => (v + hi[k]) / 2), half = Math.max(1e-6, ...hi.map((v, k) => (v - lo[k]) / 2)), q = new Int16Array(unique * 4)
  for (let i = 0; i < unique; i++) for (let k = 0; k < 3; k++) q[i * 4 + k] = Math.round(((P[i * 3 + k] - mid[k]) / half) * 32767)
  const bound = (k, f) => { let v = q[k]; for (let i = 1; i < unique; i++) v = f(v, q[i * 4 + k]); return v }
  const accessor = (o) => { g.accessors.push(o); return g.accessors.length - 1 }
  at.POSITION = accessor({ bufferView: view(new Uint8Array(q.buffer), unique, 8, 34962), componentType: 5122, normalized: true, count: unique, type: 'VEC3', min: [0, 1, 2].map((k) => bound(k, Math.min) / 32767), max: [0, 1, 2].map((k) => bound(k, Math.max) / 32767) })
  const small = (name, size, type, scale, code) => {
    const a = get(name); if (!a) return
    const w = code === 5123 ? new Uint16Array(unique * 2) : code === 5120 ? new Int8Array(unique * 4) : new Uint8Array(unique * 4), step = w.length / unique
    for (let i = 0; i < unique; i++) for (let k = 0; k < size; k++) w[i * step + k] = Math.round(Math.max(code === 5120 ? -1 : 0, Math.min(1, a[i * size + k])) * scale)
    at[name] = accessor({ bufferView: view(new Uint8Array(w.buffer), unique, 4, 34962), componentType: code, normalized: true, count: unique, type })
  }
  small('NORMAL', 3, 'VEC3', 127, 5120); small('TEXCOORD_0', 2, 'VEC2', 65535, 5123); small('COLOR_0', 4, 'VEC4', 255, 5121)
  const short = unique < 65536 ? new Uint16Array(index) : index
  const indices = accessor({ bufferView: view(new Uint8Array(short.buffer), index.length, 0, 34963), componentType: short === index ? 5125 : 5123, count: index.length, type: 'SCALAR' })
  g.meshes.push({ name: m.name, primitives: [{ attributes: at, indices }] })
  g.nodes.push({ name: m.name, mesh: g.meshes.length - 1, translation: mid, scale: [half, half, half] }); g.scenes[0].nodes.push(g.nodes.length - 1)
}
g.buffers[0].byteLength = packed; g.buffers[1].byteLength = plain
const json = Buffer.from(JSON.stringify(g)), pad = (b, c) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, c)])
const head = (n, type) => { const b = Buffer.alloc(8); b.writeUInt32LE(n, 0); b.write(type, 4, 'latin1'); return b }
const j = pad(json, 32), b = Buffer.concat(parts.map((p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength))), top = Buffer.alloc(12)
top.write('glTF', 0, 'latin1'); top.writeUInt32LE(2, 4); top.writeUInt32LE(28 + j.length + b.length, 8)
fs.writeFileSync(out + '.tmp', Buffer.concat([top, head(j.length, 'JSON'), j, head(b.length, 'BIN\0'), b])); fs.renameSync(out + '.tmp', out)
console.log(out.split('/').pop(), spec.meshes.map((m) => `${m.name} ${m.triangles}`).join(', '), (fs.statSync(out).size / 1000).toFixed(0) + ' kB')
