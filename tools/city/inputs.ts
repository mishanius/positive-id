/**
 * What the finished files in public/city are made of. A test compares: whoever changes the map, a picture or one of these files has to finish the city
 * again. made.json holds a hash of all that for each of the three steps. The Python steps ask here too:  node inputs.ts STEP  notes it down.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { LAYERS } from '../../src/view/city/textures.ts'

const ROOT = fileURLToPath(new URL('../..', import.meta.url)), at = (f: string): string => path.join(ROOT, f), files = (folder: string, end: string, names: string): string[] => names.split(' ').map((n) => at(`${folder}/${n}${end}`))
export const OUT = at('public/city')
/** the full map: the page itself gets a shorter one */
export const MAP = at('tools/world/out')
/** how many metres each photographed surface covers */
export const SURFACES = at('public/textures/textures.json')

export const STEPS = {
  /** houses.bin, ground.bin and ring.bin */
  meshes: {
    how: 'node --experimental-strip-types tools/city/finish.ts',
    of: (map = MAP) => [`${map}/city.json`, `${map}/ground.bin`, `${map}/facts.json`, `${map}/tint.json`, SURFACES, ...files('src/view/city', '.ts', 'design layers lines looks mesh outer pieces plots poly rand roof simple towers'), ...files('tools/city', '.ts', 'edges fields finish ground looks tracks write')],
  },
  /** skins.bin */
  skins: {
    how: 'python3 tools/city/skins.py',
    of: () => [SURFACES, ...LAYERS.flatMap((n) => files('public/textures', '.webp', `${n}_c ${n}_r`)), at('tools/city/skins.py'), at('tools/pack/blocks.py')],
  },
  /** over.bin: it shows what the others have made */
  over: {
    how: 'GPU_RUN=... python3 tools/city/over.py',
    of: () => [`${OUT}/ground.bin`, `${OUT}/ring.bin`, `${OUT}/skins.bin`, ...files('src/view/city', '.ts', 'groundShader pages'), at('tools/city/over.py'), at('tools/city/over.mjs')],
  },
} as const
export type Step = keyof typeof STEPS

const MADE = `${OUT}/made.json`
export const made = (): Partial<Record<Step, string>> => (fs.existsSync(MADE) ? (JSON.parse(fs.readFileSync(MADE, 'utf8')) as Partial<Record<Step, string>>) : {})
export function inputs(step: Step, map?: string): string {
  const h = createHash('sha256')
  for (const f of step === 'meshes' ? STEPS.meshes.of(map) : STEPS[step].of()) if (fs.existsSync(f)) h.update(fs.readFileSync(f)); else h.update(`no ${path.basename(f)}`)
  return h.digest('hex').slice(0, 16)
}
export function note(step: Step, map?: string): void { fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(MADE, `${JSON.stringify({ ...made(), [step]: inputs(step, map) }, null, 1)}\n`) }

if (process.argv[1] === fileURLToPath(import.meta.url)) note(process.argv[2] as Step)
