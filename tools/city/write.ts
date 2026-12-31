/** Writes the files that src/view/city/sections.ts reads. */
import type { Range } from '../../src/view/city/pieces.ts'
import { TYPES, type Entry, type Head, type Numbers, type Type } from '../../src/view/city/sections.ts'

export class SectionWriter {
  private readonly head: Head
  private readonly parts: Uint8Array[] = []
  private size = 0
  constructor(stamp: string) { this.head = { stamp, lists: {}, meshes: {}, numbers: {}, words: {} } }

  numbers(name: string, list: number[]): void { this.head.numbers[name] = list }
  words(name: string, list: string[]): void { this.head.words[name] = list }

  list(name: string, data: Numbers, parts = 1, how: Pick<Entry, 'raw' | 'apart' | 'step'> = {}): void {
    const type = (Object.keys(TYPES) as Type[]).find((t) => data instanceof TYPES[t])!, n = data.length / parts, plain = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    let bytes: Uint8Array
    if (how.raw) bytes = plain
    else {
      const size = how.step ? 3 : data.BYTES_PER_ELEMENT, value = (i: number): number => (how.step ? Math.round(data[i]! / how.step) : data[i]!)
      bytes = new Uint8Array(data.length * size)
      for (let p = 0, at = 0; p < parts; p++, at += n * size) for (let i = 0, last = 0; i < n; i++) {
        const v = value(i * parts + p), d = how.apart ? v : v - last
        if (how.step && Math.abs(d) >= 1 << 23) throw new Error(`${name}: a step of ${d} does not fit into three bytes`)
        for (let k = 0; k < size; k++) bytes[at + n * k + i] = d >> (8 * k)
        last = v
      }
    }
    this.head.lists[name] = { type, parts, count: data.length, at: this.size, ...how }
    this.parts.push(bytes, new Uint8Array((4 - (bytes.length & 3)) & 3)); this.size += (bytes.length + 3) & ~3
  }

  mesh(name: string, attributes: Record<string, { data: Numbers; parts: number; whole: boolean; step?: number }>, index: Uint32Array, ranges: Range[], box?: number[]): void {
    const corners = Object.values(attributes)[0]!
    this.head.meshes[name] = { attributes: Object.fromEntries(Object.entries(attributes).map(([k, a]) => [k, [a.parts, a.whole]])), ...(box ? { box } : {}) }
    for (const [k, a] of Object.entries(attributes)) this.list(`${name}.${k}`, a.data, a.parts, a.step ? { step: a.step } : {})
    this.list(`${name}.index`, corners.data.length / corners.parts < 65536 ? Uint16Array.from(index) : index)
    this.list(`${name}.runs`, Uint32Array.from(ranges.flatMap((r) => [r.start, r.count])), 2); this.list(`${name}.balls`, Float32Array.from(ranges.flatMap((r) => [r.x, r.y, r.z, r.r])), 4, { raw: true })
  }

  file(): Uint8Array {
    // the head ends at a multiple of 4 as well: spaces do no harm in JSON
    let head = JSON.stringify(this.head); head += ' '.repeat((4 - (new TextEncoder().encode(head).length & 3)) & 3)
    const text = new TextEncoder().encode(head), out = new Uint8Array(8 + text.length + this.size)
    out.set(new TextEncoder().encode('PIDC')); new DataView(out.buffer).setUint32(4, text.length, true); out.set(text, 8)
    let at = 8 + text.length
    for (const p of this.parts) { out.set(p, at); at += p.length }
    return out
  }
}
