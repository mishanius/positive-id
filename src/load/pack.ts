/**
 * Everything that a phone needs before the game starts comes in one piece (made by tools/pack/pack.mjs). It is read while it
 * still arrives, and every file is handed out the moment it is complete.
 * The piece: four bytes with the length of the list, the list as JSON, then the files one after the other in the same order.
 */
type Item = [name: string, length: number, uses: number]
type Give = (bytes: ArrayBuffer | null) => void

export class Pack {
  /** bytes that have come, and how many there will be */
  got = 0
  all = 1
  private files = new Map<string, { bytes: Promise<ArrayBuffer | null>; uses: number }>()
  /** what has not come yet, in the order of the pack */
  private queue: { length: number; give: Give }[] = []
  private known: Promise<void>
  /** everything is here, or nothing more comes */
  readonly done: Promise<void>

  constructor(request: Promise<Response>) {
    let open = (): void => {}
    this.known = new Promise((done) => { open = done })
    // a pack that breaks off is no reason to stop: who waits for a file asks for it alone
    this.done = this.read(request, open).catch((e) => console.warn('the pack broke off', e)).then(() => { open(); for (const f of this.queue) f.give(null) })
  }

  /** The bytes of a file as soon as they are here; null when it is not in the pack. Who has asked as often as expected owns them alone. */
  async take(name: string): Promise<ArrayBuffer | null> {
    await this.known
    const f = this.files.get(name)
    if (!f) return null
    if (--f.uses <= 0) this.files.delete(name)
    return f.bytes
  }

  /** The game runs: whatever nobody has asked for goes. */
  end(): void { this.files.clear() }

  private async read(request: Promise<Response>, open: () => void): Promise<void> {
    const r = await request
    if (!r.ok || !r.body) throw new Error(`${r.status}`)
    const reader = r.body.getReader(), { queue } = this
    // what is being filled at the moment, and what happens when it is full
    let into = new Uint8Array(4), filled = 0, full = (): void => {
      into = new Uint8Array(new DataView(into.buffer).getUint32(0, true)); full = list
    }
    const list = (): void => {
      for (const [name, length, uses] of JSON.parse(new TextDecoder().decode(into)) as Item[]) {
        let give: Give = () => {}
        const bytes = new Promise<ArrayBuffer | null>((done) => { give = done })
        this.files.set(name, { bytes, uses }); queue.push({ length, give }); this.all += length
      }
      open()
      next()
    }
    const next = (): void => {
      // an empty file is complete at once
      while (queue[0]?.length === 0) queue.shift()!.give(new ArrayBuffer(0))
      into = new Uint8Array(queue[0]?.length ?? 0)
      full = () => { queue.shift()!.give(into.buffer); next() }
    }
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      this.got += value.length
      for (let at = 0; at < value.length && into.length;) {
        const n = Math.min(value.length - at, into.length - filled)
        into.set(value.subarray(at, at + n), filled)
        at += n; filled += n
        if (filled === into.length) { filled = 0; full() }
      }
    }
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
