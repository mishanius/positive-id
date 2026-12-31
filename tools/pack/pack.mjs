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
  'sky/dusk.bin',
  // the game itself
  'world/centre.bin', ['people/people.json', 2], 'vehicles/vehicles.json',
  // houses and ground of the centre as the opening view shows them
  'city/houses.bin', 'city/over.bin',
  // trees and vehicles as the wide view shows them
  'trees/trees.bin', 'trees/far.bin', 'vehicles/cars_far.bin',
  // people
  ...['people', 'bodies', 'colour', 'mask', 'relief'].map((f) => `people/${f}.bin`),
]

/** What comes while the menu stands: the city around the centre, and what is only seen from near. */
const MORE = [
  // the next mission takes place in all of the city
  'world/ring.bin',
  'sky/morning.bin', 'sky/noon.bin', 'sky/afternoon.bin', 'sky/dust.bin', 'sky/night.bin', 'world/warm/*.webp',
  // the city from near by comes before everything else, or the ground stays coarse
  'city/ground.bin', 'city/skins.bin',
  'vehicles/cars.bin', 'vehicles/pictures.bin', 'trees/leaves.bin', 'props/things.bin', 'props/atlas.bin', 'trees/trees_near.bin',
  'city/ring.bin',
]

rmSync(`${dist}/packs`, { recursive: true, force: true }); mkdirSync(`${dist}/packs`)
/** Writes a list of files as one, with the names of what the next one brings, and says how large it is on the line. */
function pack(kind, list, next = []) {
  const items = [], bodies = []
  for (const entry of list) {
    const [pattern, uses] = Array.isArray(entry) ? entry : [entry, 1], names = globSync(pattern, { cwd: dist }).sort()
    if (!names.length) console.warn(`pack: nothing is called ${pattern}`)
    for (const name of names) { const body = readFileSync(`${dist}/${name}`); items.push([name, body.length, uses]); bodies.push(body) }
  }
  if (!items.length) return ['', []]
  const index = Buffer.from(JSON.stringify([items, next])), head = Buffer.alloc(4)
  head.writeUInt32LE(index.length)
  const all = Buffer.concat([head, index, ...bodies]), line = gzipSync(all, { level: 6 }).length, name = `packs/${kind}-${createHash('sha256').update(all).digest('hex').slice(0, 8)}.bin`
  writeFileSync(`${dist}/${name}`, all)
  console.log(`${name}: ${items.length} files, ${(all.length / 1e6).toFixed(1)} MB, ${(line / 1e6).toFixed(1)} MB on the line${kind === 'first' && line > LIMIT ? `: more than ${LIMIT / 1e6} MB, a phone waits too long` : ''}`)
  return [name, items.map(([name]) => name)]
}
const [more, later] = pack('more', MORE), [first] = pack('first', FIRST, later)

const fill = (file, place, value) => {
  const text = readFileSync(`${dist}/${file}`, 'utf8')
  if (!place.test(text)) throw new Error(`${file}: ${place} is missing`)
  writeFileSync(`${dist}/${file}`, text.replace(place, value))
}
fill('index.html', /PACK = '[^']*', MORE = '[^']*'/, `PACK = '${first}', MORE = '${more}'`)
// all that the game needs without a line; a new build has a new name, whatever has changed in it
const files = ['./', first, ...(more ? [more] : []), 'manifest.webmanifest', ...globSync(['assets/*', 'fonts/*.woff2', 'icons/*', 'still/*'], { cwd: dist }).sort()]
const build = createHash('sha256').update(files.join() + readFileSync(`${dist}/index.html`)).digest('hex').slice(0, 8)
fill('sw.js', /BUILD = '[^']*', FILES = \[[^\]]*\]/, `BUILD = '${build}', FILES = ${JSON.stringify(files)}`)
