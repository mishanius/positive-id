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

/**
 * While the picture is being loaded every file and every shader goes into the record by its name, so that it says exactly
 * where a phone gave up. Call the result when all is ready.
 */
export function watch(): () => void {
  const { fetch } = globalThis, chip = globalThis.WebGL2RenderingContext?.prototype, link = chip?.linkProgram
  let shaders = 0
  globalThis.fetch = (input, init) => {
    guard.step(`file ${String(input instanceof Request ? input.url : input).split('/').slice(-2).join('/')}`)
    return fetch(input, init)
  }
  if (link) chip.linkProgram = function (program) { guard.step(`shaders ${++shaders}`); link.call(this, program) }
  return () => { globalThis.fetch = fetch; if (link) chip.linkProgram = link }
}
