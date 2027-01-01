/**
 * How fast the game starts, in one line to compare between releases. And it is kept on the phone: a later visit takes nothing over the line but
 * the page itself, it starts without a line and with one that does not answer, and a new version is there at once.      DIST=<built page> CHROME=<browser> node kept.mjs
 */
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff2': 'font/woff2' }
/** milliseconds before every answer, as on the public server; and how many answers a phone may wait for before it can start */
const WAIT = 300, ANSWERS = 8
let line = 'good', version = '', asked = [], waiting = []
// a new version: other names for the pack and the build, everything else as it was
const fresh = (name, text) => (version && /index\.html$|sw\.js$/.test(name) ? text.toString().replace(/first-\w{8}/g, `first-${version}`).replace(/BUILD = '\w+'/, `BUILD = '${version}'`).replace('<html', `<html data-version="${version}"`) : text)
const server = http.createServer((q, s) => {
  if (line === 'none') { q.socket.destroy(); return }
  const name = q.url.split('?')[0].replace(/^\/game\//, '').replace(/^$/, 'index.html'), at = path.join(process.env.DIST, name.replace(/first-\w{8}/, fs.readdirSync(path.join(process.env.DIST, 'packs')).find((f) => f.startsWith('first-')).slice(0, -4)))
  asked.push(name)
  const send = () => fs.readFile(at, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(at)] ?? 'application/octet-stream', 'cache-control': 'max-age=600' }); s.end(e ? '' : fresh(name, d)) })
  if (line === 'slow') waiting.push(q.socket); else setTimeout(send, WAIT)
}).listen(0, '127.0.0.1')
await new Promise((r) => server.once('listening', r))

const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] })
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
context.on('serviceworker', (w) => console.log('   worker', w.url().split('/').pop()))
browser.on('disconnected', () => console.log('   the browser is gone'))
let bad = 0
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'BAD '} ${what}`); if (!ok) bad++ }
async function visit(name, wait = 0) {
  asked = []
  const page = await context.newPage(), errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('crash', () => console.log('   the page crashed')); page.on('console', (m) => { if (/error|warn/.test(m.type())) errors.push(m.text().slice(0, 200)) })
  await page.goto(`http://127.0.0.1:${server.address().port}/game/?debug=1`, { waitUntil: 'commit', timeout: 60000 })
  await page.waitForFunction(() => window.__pid, null, { timeout: 60000 })
  await page.evaluate(() => window.__pid.ready)
  // the page itself knows best what it has asked for before the start button worked
  const before = await page.evaluate(() => ['index.html', ...performance.getEntriesByType('resource').filter((r) => r.startTime < window.guard.run.load.total * 1000).map((r) => new URL(r.name).pathname.replace('/game/', ''))])
  const seen = await page.evaluate(() => ({ line: document.querySelector('#quiet').textContent, version: document.documentElement.dataset.version ?? '', load: window.guard.run.load }))
  // the worker of a new version takes over some seconds after the level has begun
  const names = () => page.evaluate(async () => (navigator.serviceWorker.controller ? caches.keys() : []))
  for (const end = Date.now() + wait; Date.now() < end; await page.waitForTimeout(500)) { const [name, more] = await names(); if (!more && name?.endsWith(version)) break }
  const kept = await page.evaluate(async () => { const out = {}; for (const k of await caches.keys()) out[k] = (await (await caches.open(k)).keys()).length; return out })
  console.log(`-- ${name}: "${seen.line}", ${asked.length} files over the line: ${[...new Set(asked)].join(' ').slice(0, 300)}`, JSON.stringify(kept), JSON.stringify(seen.load), errors.join(' | '))
  await page.close()
  return { ...seen, kept, errors, before, asked: [...asked] }
}
const first = await visit('first visit', 30000)
check(!/kept/.test(first.line) && Object.values(first.kept)[0] > 10, 'the first visit comes over the line, and is kept afterwards')
check(first.before.filter((f) => !/^packs\/more/.test(f)).length <= ANSWERS, `a phone asks for few things before the start: ${first.before.join(' ')}`)
check(!first.before.some((f) => /^(city|people|sky|textures|vehicles|trees|props|world)\//.test(f)), 'and everything of the city comes in the pack')
const second = await visit('second visit')
check(/kept on this phone/.test(second.line) && !second.asked.some((f) => /pack|assets/.test(f)), 'the second visit takes program and pack from the phone')
const START = `START: first visit ${first.load.total.toFixed(2)} s, later visit ${second.load.total.toFixed(2)} s, with ${WAIT} ms before every answer`
line = 'none'
check(/Loaded/.test((await visit('no line')).line), 'it starts without a line')
line = 'slow'
const slow = await visit('a line that does not answer')
check(/Loaded/.test(slow.line) && slow.load.page < 4, 'it starts when the line does not answer')
line = 'good'; version = '0a1b2c3d'; for (const s of waiting) s.destroy()
const next = await visit('a new version', 40000)
check(next.version === version, 'a new version is seen at once')
check(Object.keys(next.kept).join() === `game-${version}`, 'and the old one is deleted')
check(!next.asked.some((f) => /assets\/index-.*js/.test(f)), 'what has not changed is not asked for again')
const last = await visit('the new version again')
check(last.version === version && /kept/.test(last.line), 'the next visit takes the new one from the phone')
await browser.close(); server.close()
console.log(bad ? `${bad} BAD` : 'all good')
console.log(START)
process.exit(bad ? 1 : 0)
