import { answer, type Pack, soon } from '../load/pack.ts'
import type { Played } from './diary.ts'

/**
 * The record of this start, kept by the small script in index.html: it runs before the game, so it also knows about a game
 * that never started. A start that ends without a word was closed by the phone, and the next one is light.
 */
export interface Run { build: string; quality: string; step: string; time: number; clean: boolean; falls: number; errors: string[]; load?: Load; played: Played[] }
export interface Guard {
  run: Run
  last: Run | null
  /** the last start was closed by the phone, a few minutes ago */
  killed: boolean
  /** start with the light picture */
  safe: boolean
  /** what is done next: whatever stops the page stops it there */
  step(name: string): void
  note(what: string): void
  about(build: string, quality: string): void
  /** the start is over, and this is what it took */
  loaded(load: Load): void
  /** it runs well in the usual quality: earlier falls are forgiven */
  well(): void
  /** ends this run as a fall, for a reason that the page knows itself */
  fell(why: string): void
}

const none = (): void => {}
export const guard: Guard = (globalThis as { guard?: Guard }).guard
  ?? { run: { build: '', quality: '', step: '', time: 0, clean: true, falls: 0, errors: [], played: [] }, last: null, killed: false, safe: false, step: none, note: none, about: none, loaded: none, well: none, fell: none }

/** One empty frame: the browser can draw the page, and put away what the last piece of work left. */
export const breathe = (): Promise<void> => new Promise((done) => { requestAnimationFrame(() => setTimeout(done)) })

/** Lets the browser do what waits, a file that has come or a finger on the screen, and goes on at once. */
const turn = (): Promise<void> => new Promise((done) => {
  const { port1, port2 } = new MessageChannel()
  port1.onmessage = () => { port1.close(); done() }
  port2.postMessage(0)
})

/** Runs work that is cut into steps: never longer than `stretch` milliseconds without a pause. */
export async function calmly<T>(steps: Generator<void, T>, stretch = 25, pause = turn): Promise<T> {
  for (let since = performance.now(); ;) {
    const s = steps.next()
    if (s.done) return s.value
    if (performance.now() - since > stretch) { await pause(); since = performance.now() }
  }
}

/** Seconds of the start and what they went into: waiting for the net, unpacking pictures, building shaders. Kept in the record. */
export interface Load { total: number; page: number; net: number; unpack: number; shaders: number; rest: number; kept: boolean }

/** Counts the time in which at least one thing of a kind was going on. */
export class Clock {
  private busy = 0
  private since = 0
  private sum = 0
  start(): void { if (!this.busy++) this.since = performance.now() }
  stop(): void { if (!--this.busy) this.sum += performance.now() - this.since }
  get seconds(): number { return (this.sum + (this.busy ? performance.now() - this.since : 0)) / 1000 }
}

/** so many bytes of unpacked pictures come between two empty frames */
const BREATH = 4e6

interface Care {
  /** the folder of the game, and the packs that hold its files, if there are any */
  base: string; packs: Pack[]
  /** never two pictures unpacked at the same time: a phone closes the page when sixty of them are open at once */
  phone: boolean
  /** after a fall: everything strictly one after the other, with an empty frame between them */
  gently: boolean
}

/**
 * Watches over everything that is loaded. Files are answered from the pack, and only what is not in it is asked from the
 * net. Each file, each picture that is unpacked, each large thing that goes to the graphics chip and each shader is written
 * into the record before it begins, so that it says exactly where a phone gave up. Call `end` when all is ready.
 */
export function watch({ base, packs, phone, gently }: Care): { net: Clock; unpack: Clock; end(): void } {
  const page = globalThis, { fetch, createImageBitmap } = page, chip = page.WebGL2RenderingContext?.prototype, root = new URL(base, location.href).pathname
  const pictures = new WeakMap<object, { name: string; done: () => void }>(), kept: [object, string, unknown][] = [], net = new Clock(), unpack = new Clock()
  let shaders = 0, unpacked = 0, last: Promise<void> = Promise.resolve(), turn: Promise<void> = Promise.resolve()

  page.fetch = async (input, init) => {
    const path = new URL(input instanceof Request ? input.url : input, location.href).pathname, name = path.startsWith(root) ? path.slice(root.length) : path, before = last
    // a pack is asked for while the packs are open: looked for in them it would wait for itself
    if (name.startsWith('packs/')) return fetch(input, init)
    let done = (): void => {}
    // a turn ends with an empty frame, and never before the turns before it
    if (gently) last = new Promise<void>((ready) => { done = () => void before.then(breathe).then(ready) })
    net.start()
    let waits = true
    const arrived = (): void => { if (waits) { waits = false; net.stop() } }
    try {
      let bytes: ArrayBuffer | null = null
      for (const p of packs) bytes ??= await p.take(name)
      if (!bytes) guard.step(`file ${name}`)
      const r = bytes ? answer(bytes, name) : await soon(fetch(input, init))
      arrived()
      if (!r.ok || (!phone && !gently)) { done(); return r }
      // the net may bring several files at once: after a fall they are opened in turn, and handed out whole
      if (gently) await before
      guard.step(`open ${name}`)
      const whole = bytes || !gently ? r : answer(await r.arrayBuffer(), name)
      if (!/\.(webp|png|jpe?g)$/.test(name)) { done(); return whole }
      // a picture keeps its turn until it is unpacked, or until it is clear that nobody will
      if (gently) setTimeout(done, 3000)
      const blob = whole.blob.bind(whole)
      whole.blob = async () => { const b = await blob(); pictures.set(b, { name, done }); return b }
      return whole
    } catch (e) { arrived(); done(); throw e }
  }

  page.createImageBitmap = (async (source: ImageBitmapSource, ...more: [ImageBitmapOptions]) => {
    const from = pictures.get(source as object), before = turn
    let next = (): void => {}
    if (phone) { turn = new Promise((ready) => { next = ready }); await before }
    if (from) guard.step(`decode ${from.name}`)
    unpack.start()
    try {
      const picture = await createImageBitmap(source, ...more)
      unpacked += picture.width * picture.height * 4
      return picture
    } finally {
      unpack.stop()
      from?.done()
      if (unpacked > BREATH) { unpacked = 0; void breathe().then(next) } else next()
    }
  }) as typeof createImageBitmap

  const tell = (name: string, what: (args: unknown[]) => string): void => {
    const calls = chip as unknown as Record<string, (...args: unknown[]) => unknown>, call = calls?.[name]
    if (!call) return
    kept.push([chip, name, call])
    calls[name] = function (this: unknown, ...args: unknown[]) { const text = what(args); if (text) guard.step(text); return call.apply(this, args) }
  }
  const size = (bytes: number): string => (bytes > 400_000 ? `upload ${(bytes / 1e6).toFixed(1)} MB` : '')
  tell('linkProgram', () => `shaders ${++shaders}`)
  tell('bufferData', ([, data]) => size(typeof data === 'number' ? data : (data as ArrayBufferView | null)?.byteLength ?? 0))
  tell('texStorage2D', ([, , , w, h]) => size(Number(w) * Number(h) * 4))
  tell('texStorage3D', ([, , , w, h, d]) => size(Number(w) * Number(h) * Number(d) * 4))
  tell('texSubImage3D', ([, , , , , w, h, d]) => size(Number(w) * Number(h) * Number(d) * 4))
  return {
    net, unpack,
    end() {
      page.fetch = fetch; page.createImageBitmap = createImageBitmap
      for (const [on, name, call] of kept) Object.assign(on, { [name]: call })
      for (const p of packs) p.end()
    },
  }
}
