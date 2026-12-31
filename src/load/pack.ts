/**
 * Everything that a phone needs before the game starts comes in one piece, and what it needs later in a second one (made by tools/pack/pack.mjs).
 * A piece is read while it still arrives, and every file is handed out the moment it is complete.
 * The piece: four bytes with the length of the list, the list as JSON, then the files one after the other in the same order.
 * The list: the files of this piece, and the names of those in the next one.
 */
type List = [files: [name: string, length: number, uses: number][], next: string[]]
type Give = (bytes: ArrayBuffer | null) => void

/** A line that hangs is as bad as none: who has waited for so long gives up. */
export const soon = <T>(coming: Promise<T>, within = 15000): Promise<T> => new Promise((done, fail) => {
  const clock = setTimeout(() => fail(new Error(`nothing came for ${within / 1000} s`)), within)
  coming.then(done, fail).finally(() => clearTimeout(clock))
})

interface Options {
  /** the names of its files, when they are known before it comes: what is not in it need not wait for it */
  names?: Promise<string[]>
  /** what this start does not need is not kept */
  spare?: (name: string) => boolean
  /** milliseconds without a byte until it is given up */
  patience?: number
}

export class Pack {
  /** bytes that have come, and how many there will be */
  got = 0
  all = 1
  /** the names of the files in the next pack */
  readonly next: Promise<string[]>
  /** everything is here, or nothing more comes */
  readonly done: Promise<void>
  private files = new Map<string, { bytes: Promise<ArrayBuffer | null>; uses: number }>()
  /** what has not come yet, in the order of the pack; without `give` it is let go */
  private queue: { length: number; give?: Give }[] = []
  private options: Options

  constructor(request: Promise<Response>, options: Options = {}) {
    this.options = options
    let open = (_: string[]): void => {}
    this.next = new Promise((done) => { open = done })
    // a pack that breaks off is no reason to stop: who waits for a file asks for it alone
    this.done = this.read(request, (next) => open(next)).catch((e) => console.warn('the pack broke off', e)).then(() => { open([]); for (const f of this.queue) f.give?.(null) })
  }

  /** The bytes of a file as soon as they are here; null when it is not in the pack. Who has asked as often as expected owns them alone. */
  async take(name: string): Promise<ArrayBuffer | null> {
    const { names } = this.options
    if (names && !(await names).includes(name)) return null
    await this.next
    const f = this.files.get(name)
    if (!f) return null
    if (--f.uses <= 0) this.files.delete(name)
    return f.bytes
  }

  /** The game runs: whatever nobody has asked for goes. */
  end(): void { this.files.clear() }

  private async read(request: Promise<Response>, open: (next: string[]) => void): Promise<void> {
    const r = await request, { queue, options: { spare, patience } } = this
    if (!r.ok || !r.body) throw new Error(`${r.status}`)
    const reader = r.body.getReader()
    // what is being filled at the moment, how large it is, and what happens when it is full
    let into: Uint8Array | null = new Uint8Array(4), size = 4, filled = 0, full = (): void => {
      size = new DataView(into!.buffer).getUint32(0, true); into = new Uint8Array(size); full = list
    }
    const list = (): void => {
      const [files, next] = JSON.parse(new TextDecoder().decode(into!)) as List
      for (const [name, length, uses] of files) {
        this.all += length
        if (spare?.(name)) { queue.push({ length }); continue }
        let give: Give = () => {}
        const bytes = new Promise<ArrayBuffer | null>((done) => { give = done })
        this.files.set(name, { bytes, uses }); queue.push({ length, give })
      }
      open(next)
      begin()
    }
    const begin = (): void => {
      // an empty file is complete at once
      while (queue[0]?.length === 0) queue.shift()!.give?.(new ArrayBuffer(0))
      const [now] = queue
      size = now?.length ?? 0; into = now?.give ? new Uint8Array(size) : null
      full = () => { queue.shift()!.give?.(into!.buffer as ArrayBuffer); begin() }
    }
    try {
      for (;;) {
        const { done, value } = await soon(reader.read(), patience)
        if (done) break
        this.got += value.length
        for (let at = 0; at < value.length && size;) {
          const n = Math.min(value.length - at, size - filled)
          into?.set(value.subarray(at, at + n), filled)
          at += n; filled += n
          if (filled === size) { filled = 0; full() }
        }
      }
    } finally { void reader.cancel().catch(() => { /* it is gone anyway */ }) }
    if (queue.length) throw new Error(`${queue.length} files are missing`)
  }
}

const TYPES: Record<string, string> = { json: 'application/json', webp: 'image/webp', png: 'image/png' }

/** What fetch would have answered. The parts of the game read almost everything as an array buffer, and get it without a copy. */
export function answer(bytes: ArrayBuffer, name: string): Response {
  const type = TYPES[name.split('.').pop()!] ?? 'application/octet-stream', text = (): string => new TextDecoder().decode(bytes)
  const r = Object.assign(new Response(null, { headers: { 'content-type': type } }), {
    arrayBuffer: async () => bytes, blob: async () => new Blob([bytes], { type }), text: async () => text(), json: async () => JSON.parse(text()) as unknown,
  })
  // some libraries read a file through its stream
  return Object.defineProperty(r, 'body', { get: () => new Response(bytes).body })
}
