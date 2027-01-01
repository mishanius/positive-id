/**
 * Plays the real game with fingers, in a browser on another machine, and takes a picture at every step.
 *   DIST=<built game> OUT=<folder> CHROME=<browser> node play.mjs [upright|sideways] [visitor|fingers|still|levels|chase|round3]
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
}).listen(0, '127.0.0.1')
await new Promise((r) => server.once('listening', r))
const [w, h] = process.argv[2] === 'sideways' ? [844, 390] : [390, 844]
const tag = w > h ? 'sideways' : 'upright'
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] })
const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
const page = await context.newPage(), t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1), ...a)
page.on('pageerror', (e) => log('ERROR', e.message.slice(0, 300)))
const said = new Map()
page.on('console', (m) => { if (m.type() !== 'error' && m.type() !== 'warning') return; const t = m.text().replace(/0x[0-9a-f]+/g, '').slice(0, 200), n = (said.get(t) ?? 0) + 1; said.set(t, n); if (n === 1) log('console', t) })
await page.addInitScript(() => { window.__heard = []; const start = AudioBufferSourceNode.prototype.start; AudioBufferSourceNode.prototype.start = function (when = 0, from = 0, length) { window.__heard.push([performance.now() / 1000, from]); return start.call(this, when, from, length) }
  window.__mouse = []; for (const t of ['mousedown', 'mouseup', 'mousemove', 'click', 'dblclick']) addEventListener(t, (e) => window.__mouse.push(`${t} ${e.target.className || e.target.id || e.target.tagName}`), true) })
const shot = async (name) => { await page.screenshot({ path: `${process.env.OUT}/play-${tag}-${name}.png` }); log('picture', name) }
/** Fingers as an iPhone tells them: whoever comes back to the glass has a new number. */
async function hand() { const cdp = await context.newCDPSession(page); let n = 0; return async (type, points) => { await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id: n + id })) }); if (!points.length) n += 10 } }
if (process.argv[3] === 'fingers') {
  // a finger that is on the glass in every moment in which something disappears under it: the title, the still picture, the end of a level. It and every later one move the camera and never zoom
  const touch = await hand(), look = () => page.evaluate(() => { const s = window.__pid.state(), f = s.footprint; return { x: (f[0] + f[2] + f[4] + f[6]) / 4, z: (f[1] + f[3] + f[5] + f[7]) / 4, zoom: s.zoom, phase: s.phase, level: s.mission.number } })
  const drag = async (x, y, dx, dy) => { for (let i = 1; i <= 12; i++) { await touch('touchMove', [[x + (dx * i) / 12, y + (dy * i) / 12]]); await page.waitForTimeout(25) } }
  // the camera comes closer by itself until it is touched: the finger that was there already takes hold first, then the zoom is compared
  const hold = async (x, y) => { await drag(x, y, 16, 0); await page.waitForTimeout(200) }
  const tell = async (what, work) => { const a = await look(); await work(); await page.waitForTimeout(350); const b = await look(), way = Math.hypot(b.x - a.x, b.z - a.z); log(`${way > 15 && Math.abs(b.zoom / a.zoom - 1) < 0.02 ? 'ok  ' : 'BAD '} ${what}: the camera moved ${way.toFixed(0)} m, zoom ${a.zoom.toFixed(2)} to ${b.zoom.toFixed(2)}`) }
  const again = (what, n = 2) => tell(`${what}, the next finger`, async () => { await touch('touchStart', [[w * 0.3, h * 0.6]]); await drag(w * 0.3, h * 0.6, 70, -50); await touch('touchEnd', []) }).then(() => (n > 1 ? again(what, n - 1) : null))
  for (const from of ['title', 'still']) {
    await page.goto('about:blank'); await page.goto(`http://127.0.0.1:${server.address().port}/?debug=1`, { waitUntil: 'commit' })
    if (from === 'title') await page.waitForFunction(() => document.querySelector('.loading')); else await page.waitForFunction(() => document.querySelector('.hud.playing') && document.querySelector('#still:not(.gone)'), null, { timeout: 60000, polling: 30 })
    await touch('touchStart', [[w / 2, h * 0.55]]); await page.waitForFunction(() => window.__pid && document.querySelector('.hud.playing') && !document.querySelector('#still'), null, { timeout: 60000 }); await page.waitForTimeout(600)
    await hold(w / 2, h * 0.55); await tell(`a finger from the ${from} on`, () => drag(w / 2 + 16, h * 0.55, 90, 70)); await touch('touchEnd', []); await again(`after the ${from}`)
  }
  await page.evaluate(() => window.__pid.start(1)); await page.waitForTimeout(300); await touch('touchStart', [[w * 0.3, h * 0.5]]); await drag(w * 0.3, h * 0.5, 40, 0)
  await page.evaluate(() => { window.__pid.game.hud.armed.left = 0 }); await page.waitForFunction(() => window.__pid.state().phase === 'won', null, { timeout: 20000 }); await drag(w * 0.4, h * 0.5, 120, 60); await page.waitForFunction(() => window.__pid.state().mission.number === 2, null, { timeout: 15000 }); await page.waitForTimeout(600)
  await hold(w * 0.5, h * 0.6); await tell('a finger over the end of a level', () => drag(w * 0.5 + 16, h * 0.6, -80, 60)); await touch('touchEnd', []); await again('after the end of a level')
  // the graphics are taken away: the button of the page needs its tap, also while a level runs
  await page.evaluate(() => { window.__old = 1; const c = document.querySelector('#picture'); (c.getContext('webgl2')).getExtension('WEBGL_lose_context').loseContext() }); await page.waitForFunction(() => !document.querySelector('#lost').hidden, null, { timeout: 10000 }); await page.waitForTimeout(300)
  await touch('touchStart', [[w / 2, h / 2]]); await page.waitForTimeout(60); await touch('touchEnd', []); await page.waitForTimeout(2500); log(`${await page.evaluate(() => !window.__old) ? 'ok  ' : 'BAD '} the picture was lost: one tap loads the page again`)
  await browser.close(); server.close(); process.exit(0)
}
if (process.argv[3] === 'visitor') {
  // what a normal visitor sees: the title, the level with its card, the first step; no record, no line for builders. And what he hears: nothing until he touches.
  // Everything is read through the protocol, because evaluate() of Playwright counts as a gesture of the user, which would give the page its sound
  const cdp = await context.newCDPSession(page), peek = async (e) => (await cdp.send('Runtime.evaluate', { expression: e, returnByValue: true })).result.value
  await page.goto(`http://127.0.0.1:${server.address().port}/`)
  while (!(await peek(`!!document.querySelector('.hud.playing .card.show:not(.orders)')`))) await page.waitForTimeout(200)
  const names = Object.fromEntries([...fs.readFileSync(path.join(process.env.DIST, 'table.txt'), 'utf8').matchAll(/(\w+): \[([\d.]+), ([\d.]+)\]/g)].map((m) => [m[1], +m[2]]))
  const extra = async () => { const s = await peek(`(() => { const q = document.querySelector('#quiet'), t = (s) => document.querySelector(s)?.innerText.replace(/\\n/g, ' / ') ?? ''; return { record: !!document.querySelector('#record'), quiet: q.hidden ? 'hidden' : q.textContent, card: t('.card.show:not(.orders)'), hint: t('.hints:not(.later) p'), clock: t('.time'), gesture: navigator.userActivation.hasBeenActive, heard: window.__heard.map((h) => h[1]) } })()`); s.heard = s.heard.map((from) => Object.keys(names).find((k) => Math.abs(names[k] - from) < 0.01) ?? from.toFixed(1)).join(' ') || 'nothing'; return JSON.stringify(s) }
  log('the level runs:', await extra()); await shot('visitor-card')
  await page.waitForTimeout(4500); log('later:', await extra()); await shot('visitor-hint')
  await page.waitForTimeout(6000); log('later:', await extra())
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: w / 2, y: h * 0.3, id: 1 }] }); await page.waitForTimeout(60); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await page.waitForTimeout(3000); log('3 s after the first touch:', await extra()); await shot('visitor-playing')
  await browser.close(); server.close(); process.exit(0)
}
if (process.argv[3] === 'still') {
  // the still picture and the living one behind it, without the words: both are compared outside. Level 1, then three later ones for who has won those before
  for (const [n, kept] of [[1, '{}'], [3, '{"light":1,"rush":3}'], [8, '{"light":1,"rush":3,"market":7,"blackout":1,"getaway":1,"walk":1,"doors":1}'], [10, '{"light":1,"rush":3,"market":7,"blackout":1,"getaway":1,"walk":1,"doors":1,"stop":1,"dust":1}']]) {
    await page.goto(`http://127.0.0.1:${server.address().port}/?debug=1`); await page.evaluate((v) => localStorage.setItem('pid.stars', v), kept); await page.reload()
    await page.addStyleTag({ content: '#hud, #record, #quiet { display: none !important }' })
    await page.waitForFunction(() => document.querySelector('#still img')?.complete && window.__pid); const name = await page.evaluate(() => document.querySelector('#still img').currentSrc.split('/').pop())
    // the game is stopped in the very moment in which the still picture begins to go
    await page.evaluate(() => { const s = document.querySelector('#still'); new MutationObserver(() => window.__pid.freeze()).observe(s, { attributes: true }) }); await page.screenshot({ path: `${process.env.OUT}/still-${tag}-${n}-a.png` })
    await page.waitForFunction(() => !document.querySelector('#still'), null, { timeout: 20000 }); await page.waitForTimeout(300)
    await page.screenshot({ path: `${process.env.OUT}/still-${tag}-${n}-b.png` }); log(`kept ${kept}: level ${await page.evaluate(() => window.__pid.state().mission.number)}, picture ${name}`)
  }
  await browser.close(); server.close(); process.exit(0)
}
if (process.argv[3] === 'chase') {
  // a whole chase in the real game, followed by a script, with a picture of every part: once too late and lost, then to the end
  await page.goto(`http://127.0.0.1:${server.address().port}/?debug=1`)
  await page.waitForFunction(() => window.__pid, null, { timeout: 60000 }); await page.evaluate(() => window.__pid.ready)
  await page.addStyleTag({ content: '#record { display: none !important }' }); await page.waitForTimeout(3000)
  const text = () => page.evaluate(() => { const s = window.__pid.state(), c = s.chase, t = (q) => { const e = document.querySelector(q); return e && getComputedStyle(e).visibility !== 'hidden' && +getComputedStyle(e).opacity > 0.5 ? e.innerText.replace(/\s+/g, ' ') : '' }; return `${c?.phase ?? 'no chase'} ${c ? `${c.left.toFixed(0)}/${c.of} s, ${c.metres.toFixed(0)} m, follow ${c.follow.toFixed(2)}${c.near ? ' near' : ''}` : ''} | plate "${t('.orders')}" | arrow "${t('.guide')}" | frame "${t('.bracket')}" | under the cross "${t('.laser')}" "${t('.message')}" | button "${t('.fire')}"` })
  const phase = (want, wait = 40000) => page.waitForFunction((w) => window.__pid.state().chase?.phase === w, want, { timeout: wait }).then(() => true, () => { log('never came:', want); return false })
  // the camera on the door, the man or the car, ten times a second, like a very good hand; always from the same distance, or it creeps closer with every call
  const follow = (on) => page.evaluate((o) => { clearInterval(window.__eye); if (o) window.__eye = setInterval(() => { const g = window.__pid.game, c = g.sim.chase; if (!c || g.hud.phase !== 'playing') return; const p = c.stage === 'drives' ? c.car : c.man.visible ? c.man : { x: c.door[0], z: c.door[2] }; window.__pid.look({ x: p.x, z: p.z, fov: o, range: 1800, depression: 0.78 }) }, 100) }, on)
  for (const round of ['lost', 'stopped']) {
    // the alert comes after two minutes; the level begins once more when the whole city has arrived, so the clock is put forward until it is there
    await page.evaluate(() => { window.__pid.start(3); const id = setInterval(() => { const g = window.__pid.game; if (g.hud.chase) clearInterval(id); else if (g.seconds < 121) g.seconds = 121 }, 500) }); await phase('alert'); await page.waitForTimeout(700); log(await text()); await shot(`chase-${round}-alert`)
    if (round === 'stopped') { await follow(3); await page.waitForTimeout(1500); log(await text()); await shot('chase-door') }
    await phase('door'); await page.waitForTimeout(1500); log(await text()); await shot(`chase-${round}-man`)
    if (round === 'lost') { await phase('lost'); await page.waitForTimeout(600); log(await text()); await shot('chase-lost'); await phase('away'); await page.waitForTimeout(500); log(await text()); continue }
    await phase('car'); await page.waitForTimeout(3500); log(await text()); await shot('chase-car')
    await phase('approved'); await page.waitForTimeout(700); log(await text()); await shot('chase-cleared')
    // the hand lets go of the camera and takes the car in the same moment: it drives
    await page.evaluate(() => { clearInterval(window.__eye); const { car } = window.__pid.game.sim.chase; window.__pid.look({ x: car.x, z: car.z, fov: 2 }); window.__pid.lock() }); await page.waitForTimeout(700); log('lock', await page.evaluate(() => window.__pid.state().lock.state)); await page.evaluate(() => window.__pid.fire()); await page.waitForTimeout(5000); log(await text()); await shot('chase-flight')
    await phase('stopped'); await page.waitForTimeout(900); log(await text()); await shot('chase-stopped')
  }
  await page.waitForTimeout(3500); log('afterwards:', await text())
  await browser.close(); server.close(); process.exit(0)
}
if (process.argv[3] === 'levels') {
  // from level to level: win the first by script, the card with the stars, the next one by itself; lose it, one tap, the same again; the list behind the pause
  await page.goto(`http://127.0.0.1:${server.address().port}/?debug=1`)
  await page.waitForFunction(() => window.__pid, null, { timeout: 60000 }); await page.evaluate(() => window.__pid.ready)
  await page.addStyleTag({ content: '#record { display: none !important }' })
  const text = () => page.evaluate(() => { const s = window.__pid.state(), p = document.querySelector('.page:not(.leave)'), c = document.querySelector('.card.show:not(.orders)'); return `level ${s.mission.number} ${s.phase} ${s.mission.timeLeft.toFixed(0)} s${s.mission.waits ? ' waits' : ''} | ${(p ?? c)?.innerText.replace(/\s+/g, ' ') ?? ''}` })
  log('begins:', await text())
  // the worker keeps the still pictures as they come: after a win the one of the next level has to be there as well
  const stills = () => page.evaluate(async () => { const out = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) if (/still/.test(r.url)) out.push(r.url.split('/').pop()); return `${navigator.serviceWorker.controller ? 'worker' : 'no worker'}: ${out.join(' ')}` })
  await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 40000 }).catch(() => log('no worker')); log('kept at the beginning,', await stills())
  const shots = await page.evaluate(() => {
    const p = window.__pid
    for (let round = 0; round < 12 && p.state().armed.left; round++) for (const a of p.find('armed')) { p.look({ x: a.x, z: a.z, fov: 1.6 }); p.step(0.2); p.lock(); p.step(0.4); if (p.state().lock.state !== 'locked' || !p.state().missiles.left) continue; p.fire(); p.step(11.5); if (p.state().phase !== 'playing') return p.state().result?.shots; if (!p.state().armed.left) break }
    return p.state().missiles.total - p.state().missiles.left
  })
  await page.waitForFunction(() => window.__pid.state().phase !== 'playing', null, { timeout: 15000 }).catch(() => log('the level did not end'))
  await page.waitForTimeout(900); log(`after ${shots} missiles:`, await text(), JSON.stringify(await page.evaluate(() => window.__pid.state().result))); await shot('won')
  await page.waitForTimeout(2900); log('3.8 s after the end:', await text(), '| kept,', await stills()); await shot('next')
  await page.evaluate(() => { window.__pid.game.hud.unarmedKilled = 4 }); await page.waitForFunction(() => window.__pid.state().phase === 'lost', null, { timeout: 15000 }).catch(() => log('not lost'))
  await page.waitForTimeout(700); log('lost:', await text()); await shot('lost'); await page.waitForTimeout(3500); log('3.5 s later:', await text())
  await page.touchscreen.tap(w / 2, h * 0.3); await page.waitForTimeout(500); log('one tap:', await text())
  await page.tap('.pause'); await page.waitForTimeout(500); log('pause:', await text()); await shot('paused')
  await page.tap('.list .row:nth-child(2)'); await page.waitForTimeout(500); log('levels:', await text()); await shot('levels')
  await page.tap('.level:nth-of-type(1)'); await page.waitForTimeout(500); log('level 1 chosen:', await text())
  await page.reload(); await page.waitForFunction(() => window.__pid, null, { timeout: 60000 }); await page.evaluate(() => window.__pid.ready); log('loaded again:', await text())
  await browser.close(); server.close(); process.exit(0)
}
if (process.argv[3] === 'round3') {
  // the later missions: what is said at their start, and an unarmed man who steps into the ring while the missile flies
  await page.goto(`http://127.0.0.1:${server.address().port}/?debug=1`)
  await page.waitForFunction(() => window.__pid, null, { timeout: 60000 }); await page.evaluate(() => window.__pid.ready)
  const touch = await hand()
  const tapAt = async (x, y) => { await touch('touchStart', [[x, y]]); await page.waitForTimeout(50); await touch('touchEnd', []) }
  const words = () => page.evaluate(() => ['.hints p', '.laser', '.message', '.fire'].map((q) => { const e = document.querySelector(q); return e && getComputedStyle(e).visibility !== 'hidden' && +getComputedStyle(e).opacity > 0.5 ? e.innerText.replace(/\s+/g, ' ') : '' }).filter(Boolean).join(' / '))
  const steps = ['zoom', 'lock', 'fire', 'area', 'look']
  await page.evaluate((list) => localStorage.setItem('positive-id', JSON.stringify({ steps: list })), steps); await page.reload()
  await page.waitForFunction(() => window.__pid, null, { timeout: 60000 }); await page.evaluate(() => window.__pid.ready)
  await page.addStyleTag({ content: '#record { display: none !important }' })
  for (const mission of [5, 3]) { await page.evaluate((n) => window.__pid.start(n, 7), mission); await page.waitForTimeout(1200); log('mission', mission, '|', await words()); await shot(`mission${mission}`) }
  // lock an armed man on foot
  const man = await page.evaluate(() => { const p = window.__pid; for (const a of p.find('armed')) { p.look({ x: a.x, z: a.z, fov: 2 }); p.step(0.1); p.lock(); p.step(0.3); const m = p.game.sim.drone.mark; if (p.state().lock.state === 'locked' && m.kind === 'person') return a } return null })
  await page.waitForTimeout(500); log('locked', JSON.stringify(man), '|', await words())
  const f = await page.locator('.fire').boundingBox(), fire = () => tapAt(f.x + f.width / 2, f.y + f.height / 2)
  await fire(); await page.waitForTimeout(2600); log('in flight |', await words())
  const guest = await page.evaluate(() => { const { sim } = window.__pid.game, t = sim.crowd.list[sim.drone.mark.id], q = sim.crowd.list.filter((p) => !p.armed && p.alive && p.visible && p.car < 0).sort((a, b) => Math.hypot(a.x - t.x, a.z - t.z) - Math.hypot(b.x - t.x, b.z - t.z))[0]; const there = [0, 0]; sim.crowd.later(t, window.__pid.state().missiles.tgo, there); q.x = there[0] + 1.5; q.z = there[1] + 1; q.doing = 'stand'; q.until = 1e9; return q.id })
  const t1 = Date.now(); await page.waitForFunction(() => window.__pid.state().steer, null, { timeout: 5000 }).catch(() => log('no steer'))
  await page.waitForTimeout(150); log(`somebody (${guest}) stepped in, ${Date.now() - t1} ms later |`, await words(), '| left', await page.evaluate(() => window.__pid.state().missiles.tgo.toFixed(1))); await shot('steer')
  await fire(); await page.waitForTimeout(700); log('after the tap |', await words(), '|', JSON.stringify(await page.evaluate(() => { const s = window.__pid.state(); return { steer: s.steer, steered: s.steered, lock: s.lock.state, inRing: s.danger?.unarmed } }))); await shot('steered')
  await page.waitForFunction(() => !window.__pid.state().missiles.inFlight, null, { timeout: 20000 }); await page.waitForTimeout(1200)
  log('after the hit |', await words(), '| unarmed killed', await page.evaluate(() => window.__pid.state().unarmedKilled), '| messages', await page.evaluate(() => window.__pid.state().messages.map((m) => m.text).join(', '))); await shot('steered-hit')
  // an area in which nobody armed is to be seen: the camera looks into each one for nine seconds
  const empty = await page.evaluate(() => { const p = window.__pid; for (const a of p.state().hints ?? []) for (const [dx, dz] of [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) { p.look({ x: a.x + dx * a.r, z: a.z + dz * a.r, fov: 2.4 }); p.step(9.5); if (p.state().nobody) return [Math.round(a.x), Math.round(a.z), dx, dz] } return null })
  await page.waitForTimeout(600); log('looked in vain at', JSON.stringify(empty), '|', await words(), '| flight buttons', await page.evaluate(() => getComputedStyle(document.querySelector('.turn')).visibility)); await shot('nobody')
  await browser.close(); server.close(); process.exit(0)
}
await page.goto(`http://127.0.0.1:${server.address().port}/?debug=1`)
await page.waitForTimeout(700); await shot('0-loading')
await page.waitForFunction(() => window.__pid, null, { timeout: 100000 })
await page.evaluate(() => Promise.race([window.__pid.ready, new Promise((_, no) => setTimeout(() => no(new Error('not ready after 90 s')), 90000))]))
const touch = await hand()
const state = () => page.evaluate(() => { const s = window.__pid.state(); return { phase: s.phase, zoom: +s.zoom.toFixed(2), lock: s.lock.state, mode: s.mode, foot: s.footprint.map(Math.round), left: s.missiles.left, flying: s.missiles.inFlight, tgo: +s.missiles.tgo.toFixed(1), messages: s.messages.map((m) => m.text) } })
// the place under the cross is where the diagonals of the ground in the picture meet
const middle = ([ax, az, bx, bz, cx, cz, dx, dz]) => { const px = cx - ax, pz = cz - az, qx = dx - bx, qz = dz - bz, t = ((bx - ax) * qz - (bz - az) * qx) / (px * qz - pz * qx); return [ax + px * t, az + pz * t] }
const press = async (selector, hold = 60) => { const b = await page.locator(selector).first().boundingBox(); const p = [b.x + b.width / 2, b.y + b.height / 2]; await touch('touchStart', [p]); await page.waitForTimeout(hold); const down = await page.evaluate((s) => document.querySelector(s).classList.contains('down'), selector); await touch('touchEnd', []); return down }

// nothing has been touched: the level runs, its clock and the sound wait
const begins = () => page.evaluate(() => { const { mission } = window.__pid.state(); return `${mission.timeLeft.toFixed(1)} s${mission.waits ? ', waits' : ''}, ${window.__heard.length} sounds, card ${document.querySelector('.card:not(.orders)').classList.contains('show') ? 'there' : 'gone'}, hint "${document.querySelector('.hints:not(.later) p')?.innerText.replace('\n', ' / ') ?? ''}"` })
await page.waitForTimeout(900); log('without a touch:', await begins()); await shot('1-card')
await page.waitForTimeout(4200); log('4.2 s later:', await begins()); await shot('2-hint')
await page.touchscreen.tap(w / 2, h * 0.3); await page.waitForTimeout(1600); log('1.6 s after the first touch:', await begins())
let s = await state(); log('playing', JSON.stringify(s)); await shot('3-wide')
await page.evaluate(() => { window.__mouse.length = 0 })

// the marked areas: a tap on the map takes the camera into the one that is furthest away
const areas = await page.evaluate(() => (window.__pid.state().hints ?? []).map((a) => ({ x: a.x, z: a.z, r: a.r })))
log('areas', areas.map((a) => `${a.x.toFixed(0)}, ${a.z.toFixed(0)} r ${a.r.toFixed(0)}`).join(' | '))
if (areas.length) {
  const [mx, mz] = middle(s.foot), a = areas.sort((p, q) => Math.hypot(q.x - mx, q.z - mz) - Math.hypot(p.x - mx, p.z - mz))[0], m = await page.locator('.map').boundingBox(), at = (v) => (v + 600) / 1200
  await touch('touchStart', [[m.x + at(a.x) * m.width, m.y + at(a.z) * m.height]]); await page.waitForTimeout(60); await touch('touchEnd', []); await page.waitForTimeout(1800)
  s = await state(); const now = middle(s.foot)
  log('tap on the map: from', Math.hypot(a.x - mx, a.z - mz).toFixed(0), 'm to', Math.hypot(a.x - now[0], a.z - now[1]).toFixed(0), 'm from the middle of the area'); await shot('3-map')
}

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

// a tap on an armed man who can be seen: bring him into the picture first, from as far away as a mission begins
const placed = await page.evaluate(() => {
  const p = window.__pid
  for (const a of p.find('armed')) { p.look({ x: a.x, z: a.z, fov: 6.4 }); p.step(0.1); p.lock(); p.step(0.2); if (p.state().lock.state === 'locked') { p.lock(); p.step(0.2); return a } }
  return null
})
log('armed man in view', JSON.stringify(placed))
await page.waitForTimeout(300)
const seen = (q) => page.evaluate((sel) => { let o = 1; const first = document.querySelector(sel); if (!first || getComputedStyle(first).visibility === 'hidden') return 0; for (let e = first; e; e = e.parentElement) o *= +getComputedStyle(e).opacity; return +o.toFixed(2) }, q)
const words = () => page.evaluate(() => ['.hints p', '.laser', '.message', 'p.sure'].map((q) => { const e = document.querySelector(q); return e && getComputedStyle(e).visibility !== 'hidden' && +getComputedStyle(e).opacity > 0.5 ? e.textContent : '' }).filter(Boolean).join(' / '))
const tapAt = async (x, y) => { await touch('touchStart', [[x, y]]); await page.waitForTimeout(50); await touch('touchEnd', []) }
await tapAt(w / 2 + 3, h / 2 + 2); await page.waitForTimeout(700); s = await state(); log('tap:', s.lock, '| words:', await words()); await shot('4-locked')
// two quick taps come closer
const far = s.zoom
const lockNow = async () => { const q = await page.evaluate(() => { const g = window.__pid.game, d = g?.sim.drone, p = d?.mark && d.mark.kind === 'person' ? g.sim.crowd.list[d.mark.id] : null; return `${window.__pid.state().lock.state} ${d?.mark ? `${d.mark.kind} ${d.mark.id}` : 'nobody'}${p ? ` visible ${p.visible} ${p.doing ?? ''}` : ''}` }); return q }
log('before the two taps:', await lockNow())
await tapAt(w / 2 + 3, h / 2 + 2); await page.waitForTimeout(40); const between = await lockNow(); await page.waitForTimeout(30); await tapAt(w / 2 + 3, h / 2 + 2)
const after = []; for (let i = 0; i < 6; i++) { await page.waitForTimeout(250); after.push(await lockNow()) }
log('after the first tap:', between, '| after the second:', after.join(', '))
s = await state(); log('two quick taps: zoom from', far, 'to', s.zoom, ', lock', s.lock)
if (s.lock !== 'locked') { await tapAt(w / 2, h / 2); await page.waitForTimeout(700); log('locked again:', (await state()).lock) }
await page.waitForTimeout(1500)
const danger = await page.evaluate(() => { const d = window.__pid.state().danger, e = document.querySelector('.reach .line'), r = e?.getBoundingClientRect(); return { game: d && [d.x * innerWidth, d.y * innerHeight, d.w * innerWidth, d.h * innerHeight, d.unarmed].map((v) => +v.toFixed(0)), drawn: r && [r.x + r.width / 2, r.y + r.height / 2, r.width, r.height].map((v) => +v.toFixed(0)) } })
log('ring of 5.5 m: game', JSON.stringify(danger.game), 'drawn', JSON.stringify(danger.drawn), 'seen', await seen('.reach'), '| words:', await words())
log('confirmed', JSON.stringify({ state: await page.evaluate(() => window.__pid.state().confirmed), word: await seen('p.sure'), cross: await seen('.arm'), gate: await seen('.corner') }))
await shot('5-sure')
for (const [name, selector] of [['white', '.film button:nth-child(2)'], ['black', '.film button:nth-child(3)']]) { const down = await press(selector); await page.waitForTimeout(500); log(name, 'pressed state', down, 'mode', (await state()).mode); await shot(`6-${name}`) }
await press('.film button:nth-child(1)')
log('fire pressed state', await press('.fire')); await page.waitForTimeout(3500); s = await state(); log('flight', s.tgo, 's left, lock', s.lock, '| words:', await words()); await shot('7-flight')
await page.waitForFunction(() => !window.__pid.state().missiles.inFlight, null, { timeout: 60000 }); await page.waitForTimeout(500); await shot('8-hit')
await page.waitForTimeout(3500); s = await state(); log('after the hit', JSON.stringify(s.messages), '| words:', await words(), '| zoom', s.zoom); await shot('9-after')
log('flight buttons seen', await seen('.turn'))
await press('.pause'); await page.waitForTimeout(500); log('pause', (await state()).phase); await shot('10-paused')
log('mouse events made by fingers on the picture:', JSON.stringify((await page.evaluate(() => window.__mouse)).filter((m) => /picture/.test(m)).slice(0, 5)))
log('stats', JSON.stringify(await page.evaluate(() => window.__pid.stats())))
const table = Object.fromEntries([...fs.readFileSync(path.join(process.env.DIST, 'table.txt'), 'utf8').matchAll(/(\w+): \[([\d.]+), ([\d.]+)\]/g)].map((m) => [m[1], +m[2]]))
log('sounds', (await page.evaluate(() => window.__heard)).map(([t, from]) => `${t.toFixed(1)} ${Object.keys(table).find((k) => Math.abs(table[k] - from) < 0.01) ?? from.toFixed(2)}`).join(', '))
for (const [t, n] of said) if (n > 1) log(`${n} times:`, t.slice(0, 120))
if (missing.size) log('missing files', [...missing].join(' '))
await browser.close(); server.close()
