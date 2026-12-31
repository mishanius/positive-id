/**
 * Lists of numbers that were finished at home (tools/city), ready for the graphics chip. Mixed numbers do not pack; so most lists are written as
 * the difference from one corner to the next, first all their low bytes, then all the higher ones. That halves what goes over the line, and
 * undoing it costs a phone a few milliseconds for everything.
 *
 * File: "PIDC", length of the head (uint32), the head as JSON, then the lists, each at a multiple of 4.
 */
import * as THREE from 'three'
import { Pieces, type Range } from './pieces.ts'

export const TYPES = { i8: Int8Array, u8: Uint8Array, i16: Int16Array, u16: Uint16Array, u32: Uint32Array, f32: Float32Array } as const
export type Type = keyof typeof TYPES
export type Numbers = Int8Array | Uint8Array | Int16Array | Uint16Array | Uint32Array | Float32Array
/**
 * `parts`: numbers of one corner; `raw`: written as they are; `apart`: bytes, first those of all first parts, then all second ones, without differences;
 * `step`: these f32 are whole numbers of this size, in three bytes
 */
export interface Entry { type: Type; parts: number; count: number; at: number; raw?: true; apart?: true; step?: number }
/** a mesh made of lists: its attributes with their parts and whether 1 stands for the largest number; `box`: size and middle that the corners are measured in */
export interface MeshHead { attributes: Record<string, [parts: number, whole: boolean]>; box?: number[] }
export interface Head { stamp: string; lists: Record<string, Entry>; meshes: Record<string, MeshHead>; numbers: Record<string, number[]>; words: Record<string, string[]> }

export class Sections {
  readonly head: Head
  private readonly file: ArrayBuffer
  private readonly bytes: Uint8Array
  private readonly body: number

  constructor(file: ArrayBuffer, name = 'city') {
    const length = new DataView(file).getUint32(4, true)
    if (new TextDecoder().decode(new Uint8Array(file, 0, 4)) !== 'PIDC') throw new Error(`${name}: not a file of lists`)
    this.head = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 8, length))) as Head
    this.file = file; this.bytes = new Uint8Array(file); this.body = 8 + length
  }

  /** a raw list is a view of the file, every other one a new array */
  get<T extends Numbers>(name: string): T {
    const e = this.head.lists[name]
    if (!e) throw new Error(`the city has no ${name}`)
    const Type = TYPES[e.type], b = this.bytes, { parts, count, step } = e, n = count / parts
    let at = this.body + e.at
    if (e.raw) return new Type(this.file, at, count) as Numbers as T
    const out: Numbers = new Type(count)
    if (e.apart) for (let p = 0; p < parts; p++, at += n) for (let i = 0, k = p; i < n; i++, k += parts) out[k] = b[at + i]!
    else if (step) for (let p = 0; p < parts; p++, at += 3 * n) for (let i = 0, v = 0, k = p; i < n; i++, k += parts) { v += ((b[at + i]! | (b[at + n + i]! << 8) | (b[at + 2 * n + i]! << 16)) << 8) >> 8; out[k] = v * step }
    else if (Type.BYTES_PER_ELEMENT === 1) for (let p = 0; p < parts; p++, at += n) for (let i = 0, v = 0, k = p; i < n; i++, k += parts) { v = (v + b[at + i]!) & 255; out[k] = v }
    else if (Type.BYTES_PER_ELEMENT === 2) for (let p = 0; p < parts; p++, at += 2 * n) for (let i = 0, v = 0, k = p; i < n; i++, k += parts) { v = (v + (b[at + i]! | (b[at + n + i]! << 8))) & 65535; out[k] = v }
    else for (let p = 0; p < parts; p++, at += 4 * n) for (let i = 0, v = 0, k = p; i < n; i++, k += parts) { v = (v + (b[at + i]! | (b[at + n + i]! << 8) | (b[at + 2 * n + i]! << 16) | (b[at + 3 * n + i]! << 24))) | 0; out[k] = v }
    return out as T
  }

  /** the pieces of a mesh: where each begins, how long it is, and the ball around it */
  ranges(name: string): Range[] {
    const runs = this.get<Uint32Array>(`${name}.runs`), balls = this.get<Float32Array>(`${name}.balls`), out: Range[] = []
    for (let i = 0; i < runs.length / 2; i++) out.push({ start: runs[i * 2]!, count: runs[i * 2 + 1]!, x: balls[i * 4]!, y: balls[i * 4 + 1]!, z: balls[i * 4 + 2]!, r: balls[i * 4 + 3]! })
    return out
  }

  geometry(name: string): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), { attributes } = this.head.meshes[name]!
    for (const [k, [parts, whole]] of Object.entries(attributes)) g.setAttribute(k, new THREE.BufferAttribute(this.get(`${name}.${k}`), parts, whole))
    g.setIndex(new THREE.BufferAttribute(this.get(`${name}.index`), 1))
    return g
  }

  pieces(name: string, made: { material: THREE.Material; depth: THREE.Material }, casts: boolean): Pieces {
    const { box } = this.head.meshes[name]!, m = box && new THREE.Matrix4().makeScale(box[0]!, box[1]!, box[2]!).setPosition(box[3]!, box[4]!, box[5]!)
    return new Pieces(this.geometry(name), this.ranges(name), made, casts, true, m)
  }
}
