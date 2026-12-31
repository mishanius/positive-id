/**
 * What a still picture cannot show, measured on the bench: how the gate closes, whether anything jumps while the numbers change,
 * how much is written while playing, what an update costs, and two hands at once.   DIST=<bench> CHROME=<browser> node motion.mjs
 */
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.jpg': 'image/jpeg' }
const server = http.createServer((q, s) => { const f = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0])); fs.readFile(f, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' }); s.end(e ? '' : d) }) }).listen(0, '127.0.0.1')
await new Promise((r) => server.once('listening', r))
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] })
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true })
const page = await context.newPage()
let faults = 0
const check = (ok, what) => { if (!ok) faults++; console.log(ok ? 'ok  ' : 'BAD ', what) }
page.on('pageerror', (e) => check(false, e.message))
await page.goto(`http://127.0.0.1:${server.address().port}/src/ui/dev.html?state=search&still=dark&notch=1`)
await page.waitForTimeout(800)

// the gate: from open to closed, always inward, in about 190 ms
const gate = await page.evaluate(() => new Promise((done) => {
  const q = document.querySelector('.corner'), out = [], t0 = performance.now()
  window.__set({ lock: { state: 'locked', x: 0.5, y: 0.5, w: 0.3, h: 0.14, blockedFor: 0 } })
  const look = () => { const m = new DOMMatrix(getComputedStyle(q).transform); out.push([performance.now() - t0, m.e, m.f, +document.querySelector('.gate').style.opacity]); if (performance.now() - t0 < 500) requestAnimationFrame(look); else done(out) }
  requestAnimationFrame(look)
}))
const last = gate.at(-1), settled = gate.find((g) => Math.abs(g[1] - last[1]) < 0.4 && g[3] > 0.99)
check(gate.every((g, i) => !i || (g[1] >= gate[i - 1][1] - 0.01 && g[2] >= gate[i - 1][2] - 0.01)), 'the gate only closes, never swings back')
check(settled[0] > 100 && settled[0] < 260, `it is closed after ${settled[0].toFixed(0)} ms, from ${gate.find((g) => g[3] > 0)?.[1].toFixed(0)} to ${last[1].toFixed(0)} px`)

// numbers that change: nothing may move
const quiet = await page.evaluate(() => new Promise((done) => {
  const shifts = []; new PerformanceObserver((l) => shifts.push(...l.getEntries().map((e) => e.value))).observe({ type: 'layout-shift', buffered: false })
  let writes = 0; const watch = new MutationObserver((m) => { writes += m.length }); watch.observe(document.querySelector('.play'), { subtree: true, childList: true, characterData: true, attributes: true })
  const places = () => [...document.querySelectorAll('.time, .armed, .count, .killed i, .fire, .fire b, .film button, .lens, .map, .turn button')].map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top].map((v) => v.toFixed(1)).join() }).join('|')
  const before = places(), s = window.__state(); let n = 0
  const id = setInterval(() => {
    n++; s.mission.timeLeft -= 7; s.zoom = 3 + n; s.missiles.left = 8 - (n % 8); s.armed.left = 12 - n; s.unarmedKilled = n % 4; s.mode = ['day', 'whot', 'bhot'][n % 3]; s.sight.range += 3
    if (n === 11) { clearInterval(id); const moved = places() !== before; setTimeout(() => { writes = 0; setTimeout(() => done({ shifts, moved, idle: writes }), 1000) }, 600) }
  }, 100)
}))
check(!quiet.moved, 'nothing changes its place while the numbers change')
check(!quiet.shifts.length, `layout shifts: ${quiet.shifts.length}`)
check(quiet.idle < 5, `writes in a second in which nothing happens: ${quiet.idle}`)

// the price of an update, with everything on
const cost = await page.evaluate(() => { window.__show('flight'); const s = window.__state(), t = performance.now(); let worst = 0; for (let i = 0; i < 600; i++) { const a = performance.now(); s.missiles.tgo = 10 - (i % 300) / 30; s.lock.x = 0.5 + Math.sin(i / 9) * 0.01; window.__hud.update(s, 1 / 30); worst = Math.max(worst, performance.now() - a) } return { mean: (performance.now() - t) / 600, worst } })
check(cost.mean < 0.5, `an update costs ${cost.mean.toFixed(3)} ms, at worst ${cost.worst.toFixed(2)} ms`)

// both hands: the left on the slider, the right on the picture
const cdp = await context.newCDPSession(page), touch = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p.map(([id, x, y]) => ({ id, x, y })) })
await page.evaluate(() => { window.__show('search'); window.__calls.length = 0 })
const l = await page.locator('.lens').boundingBox(), lx = l.x + 34, ly = l.y + l.height / 2
await touch('touchStart', [[1, lx, ly]])
await touch('touchStart', [[1, lx, ly], [2, 250, 400]])
for (let i = 1; i <= 8; i++) { await touch('touchMove', [[1, lx, ly - i * 6], [2, 250 + i * 5, 400]]); await page.waitForTimeout(20) }
await touch('touchEnd', [])
const calls = await page.evaluate(() => window.__calls), zoom = calls.filter((c) => c.startsWith('zoom')), pan = calls.filter((c) => c.startsWith('pan'))
check(zoom.length >= 6 && zoom.every((c) => !/\d, \d/.test(c)), `slider while dragging: ${zoom.length} zoom calls, none from a pinch`)
check(pan.length >= 6 && pan.every((c) => /^pan\(-5, 0, /.test(c)), `${pan.length} pan calls, like ${pan.at(-1)}`)
check(!calls.some((c) => c.startsWith('lock')), 'no lock by accident')

// a short tap locks, a long one and a moving one do not
for (const [name, hold, way, want] of [['tap', 60, 0, 1], ['long press', 600, 0, 0], ['small drag', 60, 14, 0]]) {
  await page.evaluate(() => { window.__calls.length = 0 })
  await touch('touchStart', [[1, 200, 300]]); await page.waitForTimeout(hold); if (way) await touch('touchMove', [[1, 200 + way, 300]]); await touch('touchEnd', []); await page.waitForTimeout(30)
  const locks = (await page.evaluate(() => window.__calls)).filter((c) => c.startsWith('lock'))
  check(locks.length === want, `${name}: ${locks.join(' ') || 'no lock'}`)
}
// held buttons
await page.evaluate(() => { window.__calls.length = 0 })
const b = await page.locator('.turn button').first().boundingBox()
await touch('touchStart', [[1, b.x + 20, b.y + 20]]); await page.waitForTimeout(200); await touch('touchEnd', []); await page.waitForTimeout(50)
check((await page.evaluate(() => window.__calls)).join() === 'circle(-1),circle(0)', `fly left: ${(await page.evaluate(() => window.__calls)).join()}`)

// in full screen the browser sends the start of a touch as "cannot be cancelled": also then no click may follow
await page.evaluate(() => window.__show('menu')); await page.waitForTimeout(200)
await page.tap('.title .main'); await page.waitForTimeout(300); await page.tap('.brief .main'); await page.waitForTimeout(600)
await page.evaluate(() => { window.__clicks = 0; for (const t of ['click', 'mousedown']) addEventListener(t, () => { window.__clicks++ }, true); window.__calls.length = 0 })
const film = await page.locator('.film button').nth(1).boundingBox()
for (const [x, y] of [[film.x + 20, film.y + 20], [200, 330]]) { await touch('touchStart', [[1, x, y]]); await page.waitForTimeout(60); await touch('touchEnd', []); await page.waitForTimeout(400) }
check(await page.evaluate(() => window.__clicks === 0 && window.__calls.join() === 'mode(whot),lock(0.513, 0.391)'), `full screen ${await page.evaluate(() => !!document.fullscreenElement)}: ${(await page.evaluate(() => window.__calls)).join(' ')} and ${await page.evaluate(() => window.__clicks)} clicks`)
await page.evaluate(() => document.fullscreenElement && document.exitFullscreen()); await page.waitForTimeout(300)

// the list of missions scrolls under the thumb and does not start anything
await page.setViewportSize({ width: 360, height: 520 }); await page.evaluate(() => { window.__show('menu'); window.__calls.length = 0 }); await page.waitForTimeout(300)
const r = await page.locator('.rows').boundingBox()
await touch('touchStart', [[1, 150, r.y + r.height - 20]]); for (let i = 1; i <= 10; i++) { await touch('touchMove', [[1, 150, r.y + r.height - 20 - i * 9]]); await page.waitForTimeout(16) } await touch('touchEnd', []); await page.waitForTimeout(400)
const top = await page.evaluate(() => document.querySelector('.rows').scrollTop)
check(top > 20 && !(await page.evaluate(() => window.__calls)).length, `the list scrolled by ${top} px and nothing was started`)
await browser.close(); server.close()
console.log(faults ? `${faults} faults` : 'all right'); process.exit(faults ? 1 : 0)
