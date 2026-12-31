/**
 * The record of this start, kept by the small script in index.html: it runs before the game, so it also knows about a game
 * that never started. A start that ends without a word was closed by the phone, and the next one is light.
 */
export interface Run { build: string; quality: string; step: string; time: number; clean: boolean; falls: number; errors: string[] }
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
  /** it runs well in the usual quality: earlier falls are forgiven */
  well(): void
  /** ends this run as a fall, for a reason that the page knows itself */
  fell(why: string): void
}

const none = (): void => {}
export const guard: Guard = (globalThis as { guard?: Guard }).guard
  ?? { run: { build: '', quality: '', step: '', time: 0, clean: true, falls: 0, errors: [] }, last: null, killed: false, safe: false, step: none, note: none, about: none, well: none, fell: none }

/** One empty frame: the browser can draw the page, and put away what the last piece of work left. */
export const breathe = (): Promise<void> => new Promise((done) => { requestAnimationFrame(() => setTimeout(done)) })

/**
 * Watches over everything that is loaded. Each file, each picture that is unpacked, each large thing that goes to the graphics
 * chip and each shader is written into the record before it begins, so that it says exactly where a phone gave up.
 * With `gently` they also come strictly one after the other, in the order they were asked for, with an empty frame between
 * them: a phone closes the page when sixty pictures are unpacked at the same moment. Call the result when all is ready.
 */
export function watch(gently: boolean): () => void {
  const page = globalThis, { fetch, createImageBitmap } = page, chip = page.WebGL2RenderingContext?.prototype
  const pictures = new WeakMap<object, { name: string; done: () => void }>(), kept: [object, string, unknown][] = []
  let shaders = 0, last: Promise<void> = Promise.resolve()

  page.fetch = async (input, init) => {
    const name = String(input instanceof Request ? input.url : input).split(/[?#]/)[0].split('/').slice(-2).join('/'), before = last
    let done = (): void => {}
    // a turn ends with an empty frame, and never before the turns before it
    if (gently) last = new Promise<void>((ready) => { done = () => void before.then(breathe).then(ready) })
    try {
      guard.step(`file ${name}`)
      const r = await fetch(input, init)
      if (!gently || !r.ok) { done(); return r }
      // the network may bring several files at once; they are opened in turn, and handed out whole
      await before
      guard.step(`open ${name}`)
      const whole = new Response(await r.arrayBuffer(), { status: r.status, headers: r.headers })
      if (!/\.(webp|png|jpe?g)$/.test(name)) { done(); return whole }
      // a picture keeps its turn until it is unpacked, or until it is clear that nobody will
      setTimeout(done, 3000)
      const blob = whole.blob.bind(whole)
      whole.blob = async () => { const b = await blob(); pictures.set(b, { name, done }); return b }
      return whole
    } catch (e) { done(); throw e }
  }

  page.createImageBitmap = (async (source: ImageBitmapSource, ...more: [ImageBitmapOptions]) => {
    const from = pictures.get(source as object)
    if (from) guard.step(`decode ${from.name}`)
    try { return await createImageBitmap(source, ...more) } finally { from?.done() }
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
  return () => {
    page.fetch = fetch; page.createImageBitmap = createImageBitmap
    for (const [on, name, call] of kept) Object.assign(on, { [name]: call })
  }
}
