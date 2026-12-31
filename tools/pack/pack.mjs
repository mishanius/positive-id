/**
 * Puts everything that a phone asks for before the start into one file: one answer to wait for instead of a hundred.
 * The last step of `npm run build`:   node tools/pack/pack.mjs [dist]
 * src/load/pack.ts reads it; the single files stay for computers. The names go into index.html and into the service worker.
 */
import { createHash } from 'node:crypto'
import { globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const dist = process.argv[2] ?? 'dist', LIMIT = 7e6
/**
 * What a phone asks for before the start, in the order of need. Who changes the files of his part changes his lines here.
 * [name, 3]: the page asks for it three times, and until then its bytes are kept.
 */
const FIRST = [
  // the game itself
  'world/centre.bin', ['people/people.json', 2], ['vehicles/vehicles.json', 2],
  // the city, which still reads the map in its old form
  'world/city.json', ['world/ground.bin', 2], 'textures/textures.json',
  ...['asphalt', 'asphalt_worn', 'concrete', 'concrete_rough', 'grass', 'grass_dry', 'soil', 'sand', 'sand_ripples', 'court', 'plaster', 'stone_cladding', 'roof_bitumen', 'roof_white', 'roof_tiles', 'gravel'].map((t) => `textures/${t}_c.webp`),
  // trees, vehicles, props
  'trees/trees.glb', 'trees/leaves.webp', 'trees/far_a.webp', 'trees/far_b.webp', 'trees/far.json',
  ...['hatchback', 'sedan', 'compact', 'wagon', 'suv', 'van', 'offroad', 'minivan', 'pickup', 'taxi', 'bus', 'truck', 'scooter'].flatMap((v) => [`vehicles/${v}.glb`, `vehicles/${v}.webp`]),
  'props/props.json', 'props/things.glb', 'props/atlas.webp',
  // people
  ...['people', 'bodies', 'colour', 'mask', 'relief'].map((f) => `people/${f}.bin`),
]

/** What comes while the menu stands: the city around the centre, and what is only seen from near. */
const MORE = ['world/ring.bin', 'vehicles/cars_near.bin', 'trees/trees_near.bin']

rmSync(`${dist}/packs`, { recursive: true, force: true }); mkdirSync(`${dist}/packs`)
/** Writes a list of files as one, and says how large it is on the line. */
function pack(kind, list) {
  const items = [], bodies = []
  for (const entry of list) {
    const [pattern, uses] = Array.isArray(entry) ? entry : [entry, 1], names = globSync(pattern, { cwd: dist }).sort()
    if (!names.length) console.warn(`pack: nothing is called ${pattern}`)
    for (const name of names) { const body = readFileSync(`${dist}/${name}`); items.push([name, body.length, uses]); bodies.push(body) }
  }
  if (!items.length) return ''
  const index = Buffer.from(JSON.stringify(items)), head = Buffer.alloc(4)
  head.writeUInt32LE(index.length)
  const all = Buffer.concat([head, index, ...bodies]), line = gzipSync(all, { level: 6 }).length, name = `packs/${kind}-${createHash('sha256').update(all).digest('hex').slice(0, 8)}.bin`
  writeFileSync(`${dist}/${name}`, all)
  console.log(`${name}: ${items.length} files, ${(all.length / 1e6).toFixed(1)} MB, ${(line / 1e6).toFixed(1)} MB on the line${kind === 'first' && line > LIMIT ? `: more than ${LIMIT / 1e6} MB, a phone waits too long` : ''}`)
  return name
}
const first = pack('first', FIRST), more = pack('more', MORE)

const fill = (file, place, value) => {
  const text = readFileSync(`${dist}/${file}`, 'utf8')
  if (!place.test(text)) throw new Error(`${file}: ${place} is missing`)
  writeFileSync(`${dist}/${file}`, text.replace(place, value))
}
fill('index.html', /PACK = '[^']*', MORE = '[^']*'/, `PACK = '${first}', MORE = '${more}'`)
// all that the game needs without a line; a new build has a new name, whatever has changed in it
const files = ['./', first, ...(more ? [more] : []), 'manifest.webmanifest', ...globSync(['assets/*', 'fonts/*.woff2', 'icons/*'], { cwd: dist }).sort()]
const build = createHash('sha256').update(files.join() + readFileSync(`${dist}/index.html`)).digest('hex').slice(0, 8)
fill('sw.js', /BUILD = '[^']*', FILES = \[[^\]]*\]/, `BUILD = '${build}', FILES = ${JSON.stringify(files)}`)
