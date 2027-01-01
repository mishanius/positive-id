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
// like on an iPhone: a finger that comes back has a new number
let glass = 0
const cdp = await context.newCDPSession(page), touch = async (type, p) => { await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p.map(([id, x, y]) => ({ id: glass + id, x, y })) }); if (!p.length) glass += 10 }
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

// a finger that trembles while it taps moves nothing
await page.evaluate(() => { window.__calls.length = 0 })
await touch('touchStart', [[1, 200, 300]]); for (const [x, y] of [[201, 301], [203, 300], [202, 302]]) { await touch('touchMove', [[1, x, y]]); await page.waitForTimeout(15) } await touch('touchEnd', []); await page.waitForTimeout(400)
check((await page.evaluate(() => window.__calls)).join().startsWith('lock(') && (await page.evaluate(() => window.__calls)).length === 1, `trembling tap: ${(await page.evaluate(() => window.__calls)).join(' ')}`)

// a short tap locks, a long one and a moving one do not
for (const [name, hold, way, want] of [['tap', 60, 0, 1], ['long press', 600, 0, 0], ['small drag', 60, 14, 0]]) {
  await page.evaluate(() => { window.__calls.length = 0 })
  await touch('touchStart', [[1, 200, 300]]); await page.waitForTimeout(hold); if (way) await touch('touchMove', [[1, 200 + way, 300]]); await touch('touchEnd', []); await page.waitForTimeout(30)
  const locks = (await page.evaluate(() => window.__calls)).filter((c) => c.startsWith('lock'))
  check(locks.length === want, `${name}: ${locks.join(' ') || 'no lock'}`)
}
// two quick taps come closer, slow ones and far ones lock twice
for (const [name, wait, way, want] of [['two quick taps', 120, 8, 'lock,twice'], ['two slow taps', 500, 0, 'lock,lock'], ['two taps far apart', 120, 90, 'lock,lock'], ]) {
  await page.waitForTimeout(400); await page.evaluate(() => { window.__calls.length = 0 })
  for (const [x, pause] of [[200, wait], [200 + way, 40]]) { await touch('touchStart', [[1, x, 330]]); await page.waitForTimeout(50); await touch('touchEnd', []); await page.waitForTimeout(pause) }
  const got = (await page.evaluate(() => window.__calls)).filter((c) => !c.startsWith('pan')).map((c) => c.split('(')[0]).join()
  check(got === want, `${name}: ${got}`)
}

// the first steps, one after the other: closer, lock, fire; the search only after the first hit
const line = () => page.evaluate(() => { const p = [...document.querySelectorAll('.hints p')].find((e) => !e.classList.contains('done')); return p && getComputedStyle(p.parentElement).visibility !== 'hidden' ? p.querySelector('b').textContent : '' })
const set = async (o) => { await page.evaluate((q) => window.__set(q), o); await page.waitForTimeout(900) }
await page.evaluate(() => { localStorage.clear() }); await page.reload(); await page.waitForTimeout(800)
// a level begins after another screen; only the state `card` leaves the card standing
const level = (state = 'start', o = {}) => page.evaluate(([s, q]) => { window.__show('lostfuel'); window.__show(s); window.__set(q) }, [state, o])
await level(); await page.waitForTimeout(400)
const steps = [await line()], fly = () => page.evaluate(() => getComputedStyle(document.querySelector('.turn')).visibility)
await set({ fov: 1.6, zoom: 30 }); steps.push(await line())
const held = { state: 'locked', x: 0.5, y: 0.5, w: 0.3, h: 0.14, blockedFor: 0 }
await set({ lock: held }); steps.push(await line())
await set({ missiles: { left: 7, total: 8, inFlight: true, tgo: 8 } }); steps.push(await line())
await set({ missiles: { left: 7, total: 8, inFlight: false, tgo: 0 }, lock: { ...held, state: 'off' }, armed: { left: 2, total: 3 } }); steps.push(await line())
check(steps.join(' > ') === 'PINCH OR TAP TWICE > TAP A PERSON > FIRE >  > AMBER AREAS ON THE MAP: LOOK THERE', `first steps: ${steps.join(' > ')}`)
const hidden = await fly()
await set({ lock: { ...held, state: 'blocked' } })
check(hidden === 'hidden' && (await fly()) === 'visible' && (await line()) === 'FLY', `flight buttons: first ${hidden}, after a house in the way ${await fly()} with the line ${await line()}`)
await set({ lock: { ...held, state: 'off' } }); await level(); await page.waitForTimeout(300)
check((await fly()) === 'visible', 'they stay')

// a tap on the small map: the whole city from afar, the piece round the camera when it looks closely
const map = await page.locator('.map').boundingBox(), tapMap = async (x, y) => { await page.evaluate(() => { window.__calls.length = 0 }); await touch('touchStart', [[1, map.x + map.width * x, map.y + map.height * y]]); await page.waitForTimeout(50); await touch('touchEnd', []); await page.waitForTimeout(60); return (await page.evaluate(() => window.__calls)).filter((c) => c.startsWith('goto')).map((c) => c.match(/-?[\d.]+/g).map(Number))[0] }
const wide = await tapMap(0.75, 0.5)
await set({ zoom: 80, fov: 0.6, footprint: [290, 90, 310, 90, 310, 110, 290, 110] })
const close = [await tapMap(0.5, 0.5), await tapMap(0.75, 0.5)]
check(Math.hypot(wide[0] - 300, wide[1]) < 6, `map from afar: a tap at three quarters goes to ${wide}`)
check(Math.hypot(close[0][0] - 300, close[0][1] - 100) < 3 && Math.hypot(close[1][0] - 400, close[1][1] - 100) < 3, `map from close: the middle goes to ${close[0]}, three quarters to ${close[1]}`)
await set({ zoom: 50 }); const still = await tapMap(0.75, 0.5); await set({ zoom: 20 }); const back = await tapMap(0.75, 0.5)
check(Math.abs(still[0] - 400) < 4 && Math.abs(back[0] - 300) < 6, `it stays close at x50 (${still}) and goes back at x20 (${back})`)

// somebody walks in: the same button steers away, and only as long as that is possible
const tapFire = async () => { await page.evaluate(() => { window.__calls.length = 0 }); const b = await page.locator('.fire').boundingBox(), text = await page.evaluate(() => document.querySelector('.fire').innerText.replace(/\s+/g, ' ')); await touch('touchStart', [[1, b.x + 40, b.y + 40]]); await page.waitForTimeout(50); await touch('touchEnd', []); await page.waitForTimeout(60); return `${text}: ${(await page.evaluate(() => window.__calls)).join()}` }
const buttons = []
await page.evaluate(() => window.__show('locked')); await page.waitForTimeout(150); buttons.push(await tapFire())
await page.evaluate(() => window.__show('steer')); await page.waitForTimeout(150); buttons.push(await tapFire())
buttons.push(await page.evaluate(() => document.querySelector('.fire').innerText.replace(/\s+/g, ' ')))
await page.evaluate(() => window.__show('steered')); await page.waitForTimeout(150); buttons.push(await tapFire())
check(buttons.join(' | ') === 'FIRE 8 LEFT: fire() | STEER AWAY: steer() | 6 SEC | 4 SEC: fire()', `the large button: ${buttons.join(' | ')}`)

// nobody to be seen: a word and the flight buttons; it goes, and does not come back at once
const lines = () => page.evaluate(() => [...document.querySelectorAll('.hints p')].filter((p) => !p.classList.contains('done')).map((p) => p.querySelector('b').textContent))
const begin = async (o) => { await level('start', { fov: 1, zoom: 50, ...o }); await page.waitForTimeout(300) }
await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('positive-id')); s.steps = ['zoom', 'lock', 'fire', 'area', 'look']; localStorage.setItem('positive-id', JSON.stringify(s)) })
await page.goto(page.url().replace(/&keep=1/, '') + '&keep=1'); await page.waitForTimeout(800)
await begin({}); const quiet0 = [(await lines()).join(), await fly()]
await set({ nobody: true }); const now0 = [(await lines()).join(), await fly()]
await page.waitForTimeout(3600); await set({ nobody: false }); const gone = (await lines()).join(); await set({ nobody: true }); const again = (await lines()).join()
check(quiet0.join() === ',hidden' && now0.join() === 'NOBODY? FLY ROUND, OR WAIT,visible' && gone === '' && again === '', `nobody in sight: before "${quiet0}", then "${now0}", later "${gone}", again at once "${again}"`)

// once only: in the dust until the heat camera is chosen, on market day until the radio has confirmed a weapon
const mission = (number, tip) => ({ mission: { number, name: '', brief: '', timeLeft: 300, tip } })
await begin(mission(5, 'warm')); const dust = [(await lines())[0], await page.evaluate(() => getComputedStyle(document.querySelector('.film button:nth-child(2)')).outlineStyle)]; await set({ mode: 'whot' }); dust.push((await lines()).join()); await begin({ ...mission(5, 'warm'), mode: 'day' }); dust.push((await lines()).join())
check(dust.join('|') === 'DUST: WARM PEOPLE SHINE IN WHITE HOT|solid||', `dust: ${dust.join(' | ')}`)
await begin(mission(3, 'radio')); const market = [(await lines())[0]]; await set({ confirmed: true }); market.push((await lines()).join()); await begin(mission(3, 'radio')); market.push((await lines()).join())
check(market.join('|') === 'HOLD THE CROSS ON HIM: THE RADIO TELLS YOU IF IT IS A WEAPON||', `market day: ${market.join(' | ')}`)

// the name of the place under the cross, and nothing where there is none
const place = () => page.evaluate(() => { const p = document.querySelector('.place'); return p.classList.contains('show') ? p.textContent : '' }), at = async (x, z) => { await set({ footprint: [x - 10, z - 10, x + 10, z - 10, x + 10, z + 10, x - 10, z + 10] }); return place() }
const names = [await at(30, 140), await at(118, 62), await at(0, -400), await at(-430, 40)]
check(names.join() === 'City park,Bus station,,Promenade', `names of places: ${names.join(', ')}`)

// the arrow to the nearest area can be touched
await page.evaluate(() => window.__show('guide')); await page.waitForTimeout(400)
const arrow = await page.locator('.guide').boundingBox(); await page.evaluate(() => { window.__calls.length = 0 })
await touch('touchStart', [[1, arrow.x + 28, arrow.y + 24]]); await page.waitForTimeout(50); await touch('touchEnd', []); await page.waitForTimeout(60)
const went = (await page.evaluate(() => window.__calls)).join(' ')
check(/^goto\(-?\d+, -?\d+\)$/.test(went) && arrow.width >= 48 && arrow.height >= 48, `the arrow, ${arrow.width.toFixed(0)} x ${arrow.height.toFixed(0)} px: ${went}`)
await page.evaluate(() => window.__show('search')); await page.waitForTimeout(200)

// held buttons
await page.evaluate(() => { window.__calls.length = 0 })
const b = await page.locator('.turn button').first().boundingBox()
await touch('touchStart', [[1, b.x + 20, b.y + 20]]); await page.waitForTimeout(200); await touch('touchEnd', []); await page.waitForTimeout(50)
check((await page.evaluate(() => window.__calls)).join() === 'circle(-1),circle(0)', `fly left: ${(await page.evaluate(() => window.__calls)).join()}`)

// in full screen the browser sends the start of a touch as "cannot be cancelled": also then no click may follow
await page.evaluate(() => window.__show('paused')); await page.waitForTimeout(200)
await page.tap('.paused .main'); await page.waitForTimeout(600)
await page.evaluate(() => { window.__clicks = 0; for (const t of ['click', 'mousedown']) addEventListener(t, () => { window.__clicks++ }, true); window.__calls.length = 0 })
const film = await page.locator('.film button').nth(1).boundingBox()
for (const [x, y] of [[film.x + 20, film.y + 20], [200, 330]]) { await touch('touchStart', [[1, x, y]]); await page.waitForTimeout(60); await touch('touchEnd', []); await page.waitForTimeout(400) }
check(await page.evaluate(() => window.__clicks === 0 && window.__calls.join() === 'mode(whot),lock(0.513, 0.391)'), `full screen ${await page.evaluate(() => !!document.fullscreenElement)}: ${(await page.evaluate(() => window.__calls)).join(' ')} and ${await page.evaluate(() => window.__clicks)} clicks`)
await page.evaluate(() => document.fullscreenElement && document.exitFullscreen()); await page.waitForTimeout(300)

// the card of a level: four seconds, fingers go through it, and the first steps wait until it has gone
const tap = async (x, y) => { await touch('touchStart', [[1, x, y]]); await page.waitForTimeout(50); await touch('touchEnd', []) }
const made = () => page.evaluate(() => window.__calls.join(' ')), clean = () => page.evaluate(() => { window.__calls.length = 0 })
const look = () => page.evaluate(() => `${Math.round(getComputedStyle(document.querySelector('.card:not(.orders)')).opacity * 10) / 10} ${getComputedStyle(document.querySelector('.hints')).visibility}`)
await page.evaluate(() => { localStorage.clear() }); await page.goto(page.url().replace(/&keep=1/, '')); await page.waitForTimeout(600)
await level('card'); await page.waitForTimeout(500)
const plate = await page.locator('.card:not(.orders)').boundingBox(), card = [await look()]
await clean(); await tap(plate.x + plate.width / 2, plate.y + plate.height / 2); await page.waitForTimeout(100); const through = await made()
await page.waitForTimeout(2900); card.push(await look()); await page.waitForTimeout(1000); card.push(await look())
check(card.join() === '1 hidden,1 hidden,0 visible' && /^lock\(/.test(through), `the card after 0.5, 3.6 and 4.6 s: ${card.join(', ')}; a tap on it: ${through}`)

// after a win the next level comes by itself after three seconds, or at once with a tap anywhere, but only once, and not while nobody looks
const count = []
await page.evaluate(() => window.__show('won')); await clean(); await page.waitForTimeout(2700); count.push(await made()); await page.waitForTimeout(700); count.push(await made())
await page.evaluate(() => window.__show('won')); await clean(); await page.waitForTimeout(300); await tap(195, 220); await page.waitForTimeout(300); count.push(await made()); await page.waitForTimeout(3200); count.push(await made())
check(count.join('|') === '|next()|next()|next()', `the next level, after 2.7 s, 3.4 s, a tap, and 3.2 s later: ${count.map((c) => c || 'nothing').join(', ')}`)
const away = (hidden) => page.evaluate((h) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); document.dispatchEvent(new Event('visibilitychange')) }, hidden)
await page.evaluate(() => window.__show('won')); await clean(); await page.waitForTimeout(1000); await away(true); await page.waitForTimeout(3500); const unseen = await made(); await away(false); await page.waitForTimeout(1500); const early = await made(); await page.waitForTimeout(900)
check(!unseen && !early && (await made()) === 'next()', `in another tab for 3.5 s: ${unseen || 'nothing'}, 1.5 s after the return: ${early || 'nothing'}, 2.4 s: ${await made()}`)
// lost: nothing by itself, one tap anywhere
await page.evaluate(() => window.__show('lostfuel')); await clean(); await page.waitForTimeout(3600); const alone = await made(); await tap(195, 220); await page.waitForTimeout(300)
check(!alone && (await made()) === 'restart()', `lost: by itself ${alone || 'nothing'}, a tap: ${await made()}`)

// the chase: the arrow leads to the door, the map shows the whole city even when the camera looks closely, a car at the edge of the ring does not make the words flicker, and the lessons come back
const plateText = () => page.evaluate(() => [document.querySelector('.orders b').textContent, document.querySelector('.laser').textContent, getComputedStyle(document.querySelector('.hints')).visibility].join(' / '))
await page.evaluate(() => { localStorage.clear() }); await page.goto(page.url().replace(/&keep=1/, '')); await page.waitForTimeout(600); await level('chasealert'); await page.evaluate(() => { const s = window.__state(); s.zoom = 90; s.fov = 0.6 }); await page.waitForTimeout(700)
const lead = await page.locator('.guide').boundingBox(); await clean(); await tap(lead.x + 28, lead.y + 24); await page.waitForTimeout(100); const led = await made()
const there = await tapMap((190 + 600) / 1200, (-140 + 600) / 1200), during = await plateText()
check(led === 'goto(190, -140)' && Math.hypot(there[0] - 190, there[1] + 140) < 8 && /^GO! A WANTED MAN .* hidden$/.test(during), `alert: the arrow ${led}, the same place on the map ${there}, ${during}`)
await level('chasecar'); await page.waitForTimeout(500); const word = async (near, wait) => { await page.evaluate((n) => { window.__state().chase.near = n }, near); await page.waitForTimeout(wait); return (await plateText()).split(' / ')[1] }
const edge = [await word(true, 200), await word(false, 200), await word(true, 200), await word(false, 900), await word(true, 200)]
check(edge.join() === 'FOLLOW,FOLLOW,FOLLOW,CLOSER TO THE CAR,FOLLOW', `at the edge of the ring: ${edge.join(', ')}`)
// the order, a missile, the house in the way, the laser by hand, and the next one, which is free
await level('chasecleared'); await page.waitForTimeout(300); const order = async (o) => { await page.evaluate((q) => window.__set(q), o); await page.waitForTimeout(200); return (await plateText()).split(' / ')[0] }, air1 = { left: 8, total: 10, inFlight: true, tgo: 7 }, hold = { state: 'locked', x: 0.5, y: 0.5, w: 0.3, h: 0.14, blockedFor: 0 }
const orders = [await order({}), await order({ missiles: air1, lock: hold, laser: { on: true, blocked: false } }), await order({ lock: { ...hold, state: 'blocked' }, laser: { on: true, blocked: true } }), await order({ lock: hold, laser: { on: true, blocked: false } })]
await page.waitForTimeout(1700); orders.push(await order({}), await order({ lock: { ...hold, state: 'off' } }), await order({ missiles: { ...air1, inFlight: false }, laser: { on: false, blocked: false } }))
check(orders.join(' > ') === 'CLEARED TO ENGAGE > MISSILE ON ITS WAY > HE IS BEHIND A HOUSE > HE IS BEHIND A HOUSE > MISSILE ON ITS WAY > FOLLOW HIM > FIRE AGAIN', `the order: ${orders.join(' > ')}`)
await page.evaluate(() => { window.__state().chase = undefined }); await page.waitForTimeout(600)
check(/visible$/.test(await plateText()) && (await page.evaluate(() => getComputedStyle(document.querySelector('.orders')).opacity)) === '0', `after the chase: the lessons are ${(await plateText()).split(' / ')[2]}, the plate is gone`)

// nothing stays pressed: a finger that lies there while something disappears under it, a button or the slider when a level ends, the page that is left, the phone that is turned
const trail = () => page.evaluate(() => { const q = window.__calls.filter((c) => c.startsWith('pan')).map((c) => c.match(/-?[\d.]+/g).map(Number)); return { way: Math.round(q.reduce((a, c) => a + Math.abs(c[0]) + Math.abs(c[1]), 0)), zoomed: window.__calls.some((c) => c.startsWith('zoom')) } })
const drag = async (id, x, y, dx, more = []) => { for (let i = 1; i <= 6; i++) { await touch('touchMove', [[id, x + (dx * i) / 6, y], ...more]); await page.waitForTimeout(16) } }
const pressed = () => page.evaluate(() => document.querySelectorAll('.down').length)
await page.evaluate(() => localStorage.setItem('positive-id', JSON.stringify({ steps: ['look', 'zoom', 'film', 'lock', 'fire', 'area', 'fly', 'blocked'] }))); await page.goto(`${page.url().replace(/&keep=1/, '')}&keep=1`); await page.waitForTimeout(700)
const open2 = async (state) => { await level(state ?? 'start'); await page.waitForTimeout(200); await clean() }, next = () => page.evaluate(() => { window.__show('won'); window.__show('start') })
await open2(); const fly2 = await page.locator('.turn button').first().boundingBox()
await touch('touchStart', [[1, fly2.x + 20, fly2.y + 20]]); await page.waitForTimeout(80); await page.evaluate(() => window.__show('won')); await page.waitForTimeout(80); const flew = [await made(), await pressed()]; await next(); await touch('touchEnd', [])
check(flew.join() === 'circle(-1) circle(0),0', `FLY is held when the level ends: ${flew[0]}`)
for (const kind of ['blur', 'pagehide', 'resize']) { await open2(); await touch('touchStart', [[1, fly2.x + 20, fly2.y + 20]]); await page.waitForTimeout(60); await page.evaluate((k) => dispatchEvent(new Event(k)), kind); const got = [await made(), await pressed()]; await touch('touchEnd', []); check(got.join() === 'circle(-1) circle(0),0', `FLY is held, then ${kind}: ${got[0]}`) }
await open2(); const rod = await page.locator('.lens').boundingBox(), rx = rod.x + 34, ry = rod.y + rod.height / 2
await touch('touchStart', [[1, rx, ry]]); await touch('touchMove', [[1, rx, ry - 20]]); await page.waitForTimeout(40); await next(); await clean(); await touch('touchMove', [[1, rx, ry - 60]]); await page.waitForTimeout(40); const slid = [await made(), await pressed()]; await touch('touchEnd', [])
check(slid.join() === ',0', `the slider is held when the level ends: afterwards ${slid[0] || 'nothing'}`)
// a finger drags over the end of a level, and the next one; then a new finger
await open2(); await touch('touchStart', [[1, 120, 380]]); await drag(1, 120, 380, 60); await page.evaluate(() => window.__show('won')); await drag(1, 180, 380, 150); await page.evaluate(() => window.__show('start')); await clean(); await drag(1, 330, 380, -24); const over = await trail(); await touch('touchEnd', []); await clean()
await touch('touchStart', [[1, 120, 380]]); await drag(1, 120, 380, 60); const after2 = await trail(); await touch('touchEnd', [])
check(over.way > 8 && over.way < 30 && !over.zoomed && after2.way > 45 && !after2.zoomed, `a finger that stays over the end of a level: ${over.way} px in the next one, a new finger ${after2.way} px, zoomed ${over.zoomed || after2.zoomed}`)
// it rests on the result card, which goes by itself; the next finger moves the camera
await open2('won'); await touch('touchStart', [[1, 195, 760]]); await page.waitForTimeout(3300); const began = await made(); await clean(); await touch('touchStart', [[1, 195, 760], [2, 120, 380]]); await drag(2, 120, 380, 60, [[1, 195, 760]]); const card2 = await trail(); await touch('touchEnd', [])
check(/next\(\)/.test(began) && card2.way > 45 && !card2.zoomed, `a finger rests on the result card when it goes: the next finger moves ${card2.way} px, zoomed ${card2.zoomed}`)
// it is there before the level: on the title
await page.goto(`${page.url().replace(/state=\w+/, 'state=loading')}`); await page.waitForTimeout(600); await touch('touchStart', [[1, 200, 200]]); await page.waitForTimeout(80); await page.evaluate(() => { window.__show('start'); window.__calls.length = 0 }); await page.waitForTimeout(700); await drag(1, 200, 200, 60); const early2 = await trail(); await touch('touchEnd', []); await clean(); await touch('touchStart', [[1, 120, 380]]); await drag(1, 120, 380, 60); const then2 = await trail(); await touch('touchEnd', [])
check(early2.way > 30 && !early2.zoomed && then2.way > 45 && !then2.zoomed, `a finger lies on the title when the level begins: it moves ${early2.way} px, the next one ${then2.way} px, zoomed ${early2.zoomed || then2.zoomed}`)
// the phone is turned under it
await open2(); await touch('touchStart', [[1, 120, 380]]); await drag(1, 120, 380, 30); await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(200); await clean(); await drag(1, 400, 200, 24); const turned = await trail(); await touch('touchEnd', []); await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(200)
check(turned.way < 30 && !turned.zoomed, `the phone is turned under a finger: ${turned.way} px, zoomed ${turned.zoomed}`)

// the list of levels begins at the present one, scrolls under the thumb without starting anything, and a tap starts a level
await page.evaluate(() => document.fullscreenElement && document.exitFullscreen()); await page.waitForTimeout(400)
await page.setViewportSize({ width: 360, height: 560 }); await page.evaluate(() => window.__show('far-levels')); await page.waitForTimeout(300)
const r = await page.locator('.scroll').boundingBox(), now = await page.locator('.now').boundingBox(), from = await page.evaluate(() => document.querySelector('.scroll').scrollTop)
await clean(); await touch('touchStart', [[1, 150, r.y + 40]]); for (let i = 1; i <= 12; i++) { await touch('touchMove', [[1, 150, r.y + 40 + i * 12]]); await page.waitForTimeout(16) } await touch('touchEnd', []); await page.waitForTimeout(700)
const to = await page.evaluate(() => document.querySelector('.scroll').scrollTop)
check(now.y > r.y && now.y + now.height < r.y + r.height && to < from - 60 && !(await made()), `the list stands at the present level, scrolled from ${from.toFixed(0)} to ${to.toFixed(0)}, started: ${(await made()) || 'nothing'}`)
const row = async (n) => { await page.evaluate((i) => document.querySelectorAll('.level')[i - 1].scrollIntoView({ block: 'center' }), n); await page.waitForTimeout(150); const b = await page.locator('.level').nth(n - 1).boundingBox(); await tap(b.x + 90, b.y + b.height / 2); await page.waitForTimeout(250); return made() }
check((await row(3)) === 'start(3)', `a tap on level 3: ${await made()}`)
await browser.close(); server.close()
console.log(faults ? `${faults} faults` : 'all right'); process.exit(faults ? 1 : 0)
