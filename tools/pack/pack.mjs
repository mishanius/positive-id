/**
 * Puts everything that a phone asks for before the start into one file: one answer to wait for instead of a hundred.
 * The last step of `npm run build`:   node tools/pack/pack.mjs [dist]
 * src/load/pack.ts reads it; the single files stay for computers. The names go into index.html and into the service worker.
 */
import { createHash } from 'node:crypto'
import { existsSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

/**
 * What a phone asks for before the start, in the order of need. Who changes the files of his part changes his lines here.
 * [name, 3]: the page asks for it three times, and until then its bytes are kept.
 */
export const FIRST = [
  // the light of every hour: nobody knows with which level somebody begins
  'sky/*.bin',
  // the game itself
  'world/centre.bin', ['people/people.json', 2], 'vehicles/vehicles.json',
  // houses and ground of the centre as the opening view shows them
  'city/houses.bin', 'city/over.bin',
  // trees and vehicles as the wide view shows them
  'trees/far.json', 'trees/far.bin', 'vehicles/cars_far.bin',
  // people
  ...['people', 'bodies', 'colour', 'mask', 'relief'].map((f) => `people/${f}.bin`),
]

/** What comes while the menu stands: the city around the centre, and what is only seen from near. */
export const MORE = [
  // the next mission takes place in all of the city
  'world/ring.bin',
  'world/warm/*.webp',
  // the city from near by comes before everything else, or the ground stays coarse
  'city/ground.bin', 'city/skins.bin',
  'vehicles/cars.bin', 'vehicles/pictures.bin', 'trees/trees.bin', 'trees/leaves.bin', 'props/things.bin', 'props/landmarks.bin', 'props/atlas.bin',
  'city/ring.bin',
]

/** The files of a list as one, with the names of what the next one brings. `missing`: what the list names and nobody has. */
export function pack(folder, list, next = []) {
  const items = [], bodies = [], missing = []
  for (const entry of list) {
    const [pattern, uses] = Array.isArray(entry) ? entry : [entry, 1], names = globSync(pattern, { cwd: folder }).sort()
    if (!names.length) missing.push(pattern)
    for (const name of names) { const body = readFileSync(`${folder}/${name}`); items.push([name, body.length, uses]); bodies.push(body) }
  }
  const index = Buffer.from(JSON.stringify([items, next])), head = Buffer.alloc(4)
  head.writeUInt32LE(index.length)
  const all = Buffer.concat([head, index, ...bodies])
  return { all, names: items.map(([name]) => name), missing, line: gzipSync(all, { level: 6 }).length }
}

function write(dist) {
  rmSync(`${dist}/packs`, { recursive: true, force: true }); mkdirSync(`${dist}/packs`)
  const save = (kind, { all, names, missing, line }) => {
    const name = `packs/${kind}-${createHash('sha256').update(all).digest('hex').slice(0, 8)}.bin`
    if (missing.length) throw new Error(`${kind}: nothing is called ${missing.join(', ')}`)
    writeFileSync(`${dist}/${name}`, all)
    console.log(`${name}: ${names.length} files, ${(all.length / 1e6).toFixed(1)} MB, ${(line / 1e6).toFixed(1)} MB on the line`)
    return name
  }
  const later = pack(dist, MORE), more = save('more', later), first = save('first', pack(dist, FIRST, later.names))
  const fill = (file, place, value) => {
    const text = readFileSync(`${dist}/${file}`, 'utf8')
    if (!place.test(text)) throw new Error(`${file}: ${place} is missing`)
    writeFileSync(`${dist}/${file}`, text.replace(place, value))
  }
  fill('index.html', /PACK = '[^']*', MORE = '[^']*'/, `PACK = '${first}', MORE = '${more}'`)
  // one still picture for the first view of every level, named like the level: the page asks only for the one it needs, and the phone keeps that of the first level from the beginning
  const ids = [...readFileSync(new URL('../../src/game/missions.ts', import.meta.url), 'utf8').matchAll(/\bid: '(\w+)'/g)].map((m) => m[1]), stills = ids.flatMap((id) => [`still/up-${id}.webp`, `still/side-${id}.webp`])
  const there = stills.filter((f) => existsSync(`${dist}/${f}`)), word = createHash('sha256').update(Buffer.concat(there.map((f) => readFileSync(`${dist}/${f}`)))).digest('hex').slice(0, 8)
  for (const f of stills) if (!there.includes(f)) console.log(`!!! ${f} IS MISSING: src/view/dev/still.mjs makes the pictures`)
  fill('index.html', /LEVELS = \[[^\]]*\], STILLS = '[^']*'/, `LEVELS = ['${ids.join("', '")}'], STILLS = '${word}'`)
  // all that the game needs without a line; a new build has a new name, whatever has changed in it
  const files = ['./', first, more, 'manifest.webmanifest', ...globSync(['assets/*', 'fonts/*.woff2', 'icons/*'], { cwd: dist }).sort(), ...there.filter((f) => stills.indexOf(f) < 2).map((f) => `${f}?${word}`)]
  const build = createHash('sha256').update(files.join() + readFileSync(`${dist}/index.html`)).digest('hex').slice(0, 8)
  fill('sw.js', /BUILD = '[^']*', FILES = \[[^\]]*\]/, `BUILD = '${build}', FILES = ${JSON.stringify(files)}`)
  for (const f of ['city.json', 'ground.bin']) rmSync(`${dist}/world/${f}`, { force: true })      // the full map is only for tools and test pages at home
}

if (process.argv[1] === fileURLToPath(import.meta.url)) write(process.argv[2] ?? 'dist')
