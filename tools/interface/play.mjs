/**
 * Plays the real game with fingers, in a browser on another machine, and takes a picture at every step.
 *   DIST=<built game> OUT=<folder> CHROME=<browser> node play.mjs [upright|sideways]
 * It checks what only shows in the real thing: that a drag moves the ground with the finger, that a pinch zooms round the fingers,
 * that a tap on a person locks this person, that the buttons do what they say, and that nothing of this makes a mouse event.
 */
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg' }
const missing = new Set()
const server = http.createServer((q, s) => {
  const name = decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'), file = path.join(process.env.DIST, name)
  fs.readFile(file, (e, d) => { if (e) missing.add(name); s.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'content-length': e ? 0 : d.length }); s.end(e ? '' : d) })
}).listen(0)
const [w, h] = process.argv[2] === 'sideways' ? [844, 390] : [390, 844]
const tag = w > h ? 'sideways' : 'upright'
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] })
const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
const page = await context.newPage(), t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1), ...a)
page.on('pageerror', (e) => log('ERROR', e.message.slice(0, 300)))
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') log('console', m.text().slice(0, 200)) })
await page.addInitScript(() => { window.__heard = []; const start = AudioBufferSourceNode.prototype.start; AudioBufferSourceNode.prototype.start = function (when = 0, from = 0, length) { window.__heard.push([performance.now() / 1000, from]); return start.call(this, when, from, length) }
  window.__mouse = []; for (const t of ['mousedown', 'mouseup', 'mousemove', 'click', 'dblclick']) addEventListener(t, (e) => window.__mouse.push(`${t} ${e.target.className || e.target.id || e.target.tagName}`), true) })
const shot = async (name) => { await page.screenshot({ path: `${process.env.OUT}/play-${tag}-${name}.png` }); log('picture', name) }
await page.goto(`http://127.0.0.1:${server.address().port}/?debug=1`)
await page.waitForTimeout(700); await shot('0-loading')
await page.waitForFunction(() => window.__pid && document.querySelector('.title'), null, { timeout: 100000 })
await page.waitForTimeout(300); await shot('1-waiting')
// the menu stands before the city is ready
await page.evaluate(() => Promise.race([window.__pid.ready, new Promise((_, no) => setTimeout(() => no(new Error('not ready after 90 s')), 90000))]))
await page.waitForTimeout(1500); await shot('1-menu')
const cdp = await context.newCDPSession(page)
const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) })
const state = () => page.evaluate(() => { const s = window.__pid.state(); return { phase: s.phase, zoom: +s.zoom.toFixed(2), lock: s.lock.state, mode: s.mode, foot: s.footprint.map(Math.round), left: s.missiles.left, flying: s.missiles.inFlight, tgo: +s.missiles.tgo.toFixed(1), messages: s.messages.map((m) => m.text) } })
const middle = (f) => [(f[0] + f[2] + f[4] + f[6]) / 4, (f[1] + f[3] + f[5] + f[7]) / 4]
const press = async (selector, hold = 60) => { const b = await page.locator(selector).first().boundingBox(); const p = [b.x + b.width / 2, b.y + b.height / 2]; await touch('touchStart', [p]); await page.waitForTimeout(hold); const down = await page.evaluate((s) => document.querySelector(s).classList.contains('down'), selector); await touch('touchEnd', []); return down }

await page.tap('.title .main'); await page.waitForTimeout(1200); log('after Start', JSON.stringify(await state())); await shot('2-brief')
await page.tap('.brief .main'); await page.waitForTimeout(1500); let s = await state(); log('playing', JSON.stringify(s)); await shot('3-wide')
await page.evaluate(() => { window.__mouse.length = 0 })

// a drag: the ground under the finger has to stay under the finger
const before = middle(s.foot)
await touch('touchStart', [[w / 2, h * 0.6]])
for (let i = 1; i <= 10; i++) { await touch('touchMove', [[w / 2 + i * 6, h * 0.6 - i * 8]]); await page.waitForTimeout(30) }
await touch('touchEnd', []); await page.waitForTimeout(500)
s = await state(); log('drag moved the middle by', middle(s.foot).map((v, i) => Math.round(v - before[i])), 'm, lock', s.lock)

// a pinch
const z = s.zoom
for (let n = 0; n < 2; n++) {
  await touch('touchStart', [[w / 2 - 30, h / 2 - 20], [w / 2 + 30, h / 2 + 20]])
  for (let i = 1; i <= 10; i++) { await touch('touchMove', [[w / 2 - 30 - i * 8, h / 2 - 20 - i * 4], [w / 2 + 30 + i * 8, h / 2 + 20 + i * 4]]); await page.waitForTimeout(30) }
  await touch('touchEnd', []); await page.waitForTimeout(200)
}
await page.waitForTimeout(500); s = await state(); log('pinch: zoom from', z, 'to', s.zoom)

// a tap on an armed man who can be seen: bring him into the picture first
const placed = await page.evaluate(() => {
  const p = window.__pid
  for (const a of p.find('armed')) { p.look({ x: a.x, z: a.z, fov: 1.6 }); p.step(0.1); p.lock(); p.step(0.2); if (p.state().lock.state === 'locked') { p.lock(); p.step(0.2); return a } }
  return null
})
log('armed man in view', JSON.stringify(placed))
await page.waitForTimeout(300)
await touch('touchStart', [[w / 2 + 3, h / 2 + 2]]); await page.waitForTimeout(70); await touch('touchEnd', [])
await page.waitForTimeout(700); s = await state(); log('tap:', s.lock, s.messages.join(', ')); await shot('4-locked')
// closer, until the game confirms the weapon: the cross and the gate must stay where they are
await touch('touchStart', [[w / 2 - 25, h / 2 - 25], [w / 2 + 25, h / 2 + 25]])
for (let i = 1; i <= 10; i++) { await touch('touchMove', [[w / 2 - 25 - i * 7, h / 2 - 25 - i * 7], [w / 2 + 25 + i * 7, h / 2 + 25 + i * 7]]); await page.waitForTimeout(30) }
await touch('touchEnd', []); await page.waitForTimeout(2200)
log('confirmed', JSON.stringify(await page.evaluate(() => { const seen = (q) => { let o = 1; for (let e = document.querySelector(q); e; e = e.parentElement) o *= +getComputedStyle(e).opacity; return +o.toFixed(2) }; return { state: window.__pid.state().confirmed, word: seen('p.sure'), cross: seen('.arm'), gate: seen('.corner'), zoom: +window.__pid.state().zoom.toFixed(0), lock: window.__pid.state().lock.state } })))
await shot('5-sure')
for (const [name, selector] of [['white', '.film button:nth-child(2)'], ['black', '.film button:nth-child(3)']]) { const down = await press(selector); await page.waitForTimeout(500); log(name, 'pressed state', down, 'mode', (await state()).mode); await shot(`6-${name}`) }
await press('.film button:nth-child(1)')
log('fire pressed state', await press('.fire')); await page.waitForTimeout(3500); s = await state(); log('flight', JSON.stringify(s)); await shot('7-flight')
await page.waitForFunction(() => !window.__pid.state().missiles.inFlight, null, { timeout: 60000 }); await page.waitForTimeout(500); await shot('8-hit')
await page.waitForTimeout(2500); s = await state(); log('after the hit', JSON.stringify(s)); await shot('9-after')
log('circle button pressed state', await press('.turn button:last-child', 900))
await press('.pause'); await page.waitForTimeout(500); log('pause', (await state()).phase); await shot('10-paused')
log('mouse events made by fingers on the picture:', JSON.stringify((await page.evaluate(() => window.__mouse)).filter((m) => /picture/.test(m)).slice(0, 5)))
log('stats', JSON.stringify(await page.evaluate(() => window.__pid.stats())))
const table = Object.fromEntries([...fs.readFileSync(path.join(process.env.DIST, 'table.txt'), 'utf8').matchAll(/(\w+): \[([\d.]+), ([\d.]+)\]/g)].map((m) => [m[1], +m[2]]))
log('sounds', (await page.evaluate(() => window.__heard)).map(([t, from]) => `${t.toFixed(1)} ${Object.keys(table).find((k) => Math.abs(table[k] - from) < 0.01) ?? from.toFixed(2)}`).join(', '))
if (missing.size) log('missing files', [...missing].join(' '))
await browser.close(); server.close()
