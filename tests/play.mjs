// Plays the built game in a real browser: DIST=<built folder> OUT=<folder for the pictures> CHROME=<browser> node play.mjs [what]
import { chromium } from 'playwright-core'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.svg': 'image/svg+xml' }
const server = http.createServer((q, s) => {
  const p = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'))
  fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(p)] ?? 'application/octet-stream', ...(d ? { 'content-length': d.length } : {}) }); s.end(e ? '' : d) })
}).listen(0)
const url = `http://127.0.0.1:${server.address().port}/?debug=1`, what = process.argv[2] ?? 'start'
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] })
const shape = { phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true }, desk: { viewport: { width: 1280, height: 720 } } }
const errors = []
async function open(kind) {
  const context = await browser.newContext(shape[kind]), page = await context.newPage(), t = Date.now()
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') { errors.push(m.text().slice(0, 300)); console.log('console', m.type(), m.text().slice(0, 300)) } })
  page.on('pageerror', (e) => { errors.push(e.message); console.log('page error', e.stack?.slice(0, 600)) })
  page.on('response', (r) => { if (r.status() >= 400) console.log('missing', r.url().replace(/^.*?\d\//, '')) })
  await page.goto(url)
  await page.evaluate(() => window.__pid.ready)
  console.log(kind, 'ready after', ((Date.now() - t) / 1000).toFixed(1), 's')
  return page
}
const shot = (page, name) => page.screenshot({ path: `${process.env.OUT}/${name}.png` })

if (what === 'start') {
  const page = await open('desk')
  await page.waitForTimeout(3000)
  await shot(page, 'menu')
  console.log('menu', JSON.stringify(await page.evaluate(() => window.__pid.stats())))
  await page.evaluate(() => window.__pid.start(1, 7))
  await page.waitForTimeout(3000)
  await shot(page, 'mission')
  console.log('mission', JSON.stringify(await page.evaluate(() => window.__pid.stats())), JSON.stringify(await page.evaluate(() => window.__pid.state())))
  const man = await page.evaluate(() => { const p = window.__pid.find('armed')[0]; window.__pid.look({ x: p.x, z: p.z, fov: 1.2 }); return p })
  await page.waitForTimeout(700)
  await page.evaluate(() => { window.__pid.lock() })
  await page.waitForTimeout(1800)
  await shot(page, 'locked')
  await page.evaluate(() => window.__pid.fire())
  await page.waitForTimeout(4000)
  await shot(page, 'flying')
  console.log('man', JSON.stringify(man), JSON.stringify(await page.evaluate(() => { const s = window.__pid.state(); return [s.lock, s.missiles, s.laser, s.messages] })))
  await page.waitForTimeout(7500)
  await shot(page, 'after')
  console.log('after', JSON.stringify(await page.evaluate(() => { const s = window.__pid.state(); return [s.armed, s.unarmedKilled, s.missiles, s.messages, window.__pid.stats()] })))
}

const say = (...x) => console.log(...x.map((v) => (typeof v === 'string' ? v : JSON.stringify(v))))
const state = (page) => page.evaluate(() => window.__pid.state())
/** Where a point of the city is on the screen, in CSS pixels: the test may not know it from the game, so it counts it from the numbers of the overlay. */
const place = (page, p) => page.evaluate((p) => {
  const s = window.__pid.state(), a = s.sight.azimuth, d = s.sight.depression, r = s.sight.range, o = window.__pid.origin
  const x = (s.sight.lon - o.lon) * 111320 * Math.cos((o.lat * Math.PI) / 180), z = -(s.sight.lat - o.lat) * 111320
  const dx = p.x - x, dy = p.y + 0.9, dz = p.z - z, right = -dx * Math.cos(a) + dz * Math.sin(a), ahead = dx * Math.sin(a) + dz * Math.cos(a)
  const up = ahead * Math.sin(d) + dy * Math.cos(d), deep = r + ahead * Math.cos(d) - dy * Math.sin(d), k = innerHeight / 2 / Math.tan((s.fov * Math.PI) / 360) / deep
  return { x: innerWidth / 2 + right * k, y: innerHeight / 2 - up * k }
}, p)

/** Looks at an armed man who can be seen from here, as a player would; steps on when a house hides all of them. */
const seek = async (page, fov) => {
  for (let i = 0; i < 25; i++) {
    const man = await page.evaluate(([i, fov]) => { const all = window.__pid.find('armed'), p = all[i % Math.max(1, all.length)]; if (p) window.__pid.look({ x: p.x, z: p.z, fov: innerHeight > innerWidth ? fov * 1.7 : fov }); return p }, [i, fov])
    if (man) {
      await page.evaluate(() => window.__pid.step(0.1))
      await page.evaluate(() => { window.__pid.lock(); window.__pid.step(0.4) })
      const s = await state(page), now = await page.evaluate((id) => window.__pid.find('armed').find((q) => q.id === id), man.id), at = now && await place(page, now)
      const { width: W, height: H } = page.viewportSize()
      if (s.lock.state !== 'off') await page.evaluate(() => { window.__pid.lock(); window.__pid.step(0.05) })
      if (at && s.lock.state === 'locked' && Math.hypot(at.x - W / 2, at.y - H / 2) < 12) return now
    }
    await page.evaluate(() => window.__pid.step(3))
  }
  return null
}

if (what === 'touch' || what === 'touch-wide') {
  if (what === 'touch-wide') shape.phone.viewport = { width: 844, height: 390 }
  const page = await open('phone'), cdp = await page.context().newCDPSession(page), { width: W, height: H } = page.viewportSize()
  const touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) })
  const tap = async (x, y) => { await touch('touchStart', [x, y]); await page.waitForTimeout(60); await touch('touchEnd') }
  const button = async (name) => { const b = await page.locator(name).first().boundingBox(); if (!b) throw new Error(`no button ${name}`); await tap(b.x + b.width / 2, b.y + b.height / 2) }
  await page.waitForTimeout(1500)
  await shot(page, `${what}-menu`)
  await button('button.main'); await page.waitForTimeout(700)
  await shot(page, `${what}-brief`)
  await button('button.main'); await page.waitForTimeout(700)
  say('after two taps:', (await state(page)).phase)
  // one finger drags the ground: the point under it stays under it
  const before = await state(page), mark = await page.evaluate(() => { const s = window.__pid.state(), o = window.__pid.origin; return { x: (s.sight.lon - o.lon) * 111320 * Math.cos((o.lat * Math.PI) / 180), y: -0.9, z: -(s.sight.lat - o.lat) * 111320 } })
  await touch('touchStart', [W / 2, H / 2])
  for (let i = 1; i <= 10; i++) { await touch('touchMove', [W / 2 + i * 9, H / 2 - i * 6]); await page.waitForTimeout(30) }
  await page.waitForTimeout(400)
  const now = await place(page, mark); await touch('touchEnd')
  say('drag 90, -60: the ground has moved by', [now.x - W / 2, now.y - H / 2].map((v) => +v.toFixed(1)))
  await touch('touchStart', [W / 2 - 30, H / 2], [W / 2 + 30, H / 2])
  for (let i = 1; i <= 10; i++) { await touch('touchMove', [W / 2 - 30 - i * 6, H / 2], [W / 2 + 30 + i * 6, H / 2]); await page.waitForTimeout(30) }
  await touch('touchEnd'); await page.waitForTimeout(400)
  say('pinch x3: zoom from', before.zoom, 'to', (await state(page)).zoom)
  for (let round = 0; round < 7; round++) {
    let s = await state(page)
    if (s.phase !== 'playing') break
    const man = await seek(page, 1.4)
    if (!man) { say('nobody in sight'); continue }
    await page.waitForTimeout(400)
    const p = await page.evaluate((id) => window.__pid.find('armed').find((q) => q.id === id), man.id), at = await place(page, p)
    await tap(at.x, at.y); await page.waitForTimeout(900)
    s = await state(page)
    if (round === 0) { await shot(page, `${what}-locked`); say('tap at', at, 'lock', s.lock.state) }
    await button('button.fire'); await page.waitForTimeout(1500)
    if (round === 0) {
      s = await state(page); say('flying', s.missiles, s.laser)
      // the phone is turned while the missile flies
      await page.setViewportSize({ width: H, height: W }); await page.waitForTimeout(900)
      const t = await state(page); say('turned: zoom', s.zoom, '->', t.zoom, 'lock', t.lock.state, 'tgo', t.missiles.tgo)
      await shot(page, `${what}-turned`)
      await page.setViewportSize({ width: W, height: H }); await page.waitForTimeout(500)
    }
    await page.evaluate(() => window.__pid.step(9.2)); await page.waitForTimeout(700)
    if (round === 0) await shot(page, `${what}-hit`)
    await page.evaluate(() => window.__pid.step(4))
    s = await state(page); say('round', round, 'armed left', s.armed.left, 'unarmed', s.unarmedKilled, 'missiles', s.missiles.left, s.phase, s.messages.map((m) => m.text))
  }
  await page.waitForTimeout(800)
  const end = await state(page); say('end', end.phase, end.result ?? '')
  await shot(page, `${what}-end`)
}

if (what === 'mouse') {
  const page = await open('desk'), { width: W, height: H } = page.viewportSize()
  await page.waitForTimeout(1200)
  await page.mouse.click(...await page.locator('button.main').first().boundingBox().then((b) => [b.x + b.width / 2, b.y + b.height / 2])); await page.waitForTimeout(600)
  await page.mouse.click(...await page.locator('button.main').first().boundingBox().then((b) => [b.x + b.width / 2, b.y + b.height / 2])); await page.waitForTimeout(900)
  let s = await state(page); say('after two clicks:', s.phase, 'pointer locked', await page.evaluate(() => !!document.pointerLockElement))
  const from = s.sight
  await page.mouse.move(W / 2 + 40, H / 2, { steps: 5 }); await page.waitForTimeout(400)
  s = await state(page); say('mouse 40 px right: cross moved', [(s.sight.lon - from.lon) * 94600, (s.sight.lat - from.lat) * 111320].map((v) => +v.toFixed(1)), 'm; one pixel is', +(2 * s.sight.range * Math.tan((s.fov * Math.PI) / 360) / H).toFixed(2), 'm')
  await page.mouse.wheel(0, -600); await page.waitForTimeout(700); say('wheel: zoom', from && s.zoom, '->', (await state(page)).zoom)
  await page.keyboard.press('2'); await page.waitForTimeout(300); say('key 2:', (await state(page)).mode); await shot(page, 'mouse-thermal'); await page.keyboard.press('1')
  await page.keyboard.down('e'); await page.waitForTimeout(1500); say('key E: speed', (await state(page)).drone.speed); await page.keyboard.up('e')
  await page.keyboard.press('Escape'); await page.waitForTimeout(400); say('escape:', (await state(page)).phase); await shot(page, 'mouse-paused')
  await page.locator('button.main').first().click(); await page.waitForTimeout(500); say('resume:', (await state(page)).phase)
  for (let round = 0; round < 7 && (await state(page)).phase === 'playing'; round++) {
    const man = await seek(page, 1.4)
    if (!man) { say('nobody in sight'); continue }
    await page.waitForTimeout(400)
    if (await page.evaluate(() => !!document.pointerLockElement)) { await page.mouse.down(); await page.mouse.up() } else await page.mouse.click(W / 2, H / 2)
    await page.waitForTimeout(700); const lock = (await state(page)).lock.state
    await page.keyboard.press('Space'); await page.waitForTimeout(500); await page.evaluate(() => window.__pid.step(13)); await page.waitForTimeout(300)
    s = await state(page); say('round', round, lock, 'armed left', s.armed.left, 'unarmed', s.unarmedKilled, 'missiles', s.missiles.left, s.phase)
  }
  await page.evaluate(() => window.__pid.step(1)); await page.waitForTimeout(500); s = await state(page); say('end', s.phase, s.result ?? ''); await shot(page, 'mouse-end')
  await page.evaluate(() => { window.__pid.start(1, 3); window.__pid.step(481) }); await page.waitForTimeout(500); s = await state(page); say('time over:', s.phase, s.lostBecause, s.result?.grade); await shot(page, 'mouse-lost')
}

if (what === 'all') {
  const kind = process.argv[3] ?? 'phone', page = await open(kind)
  for (let n = 1; n <= 6; n++) {
    await page.evaluate((n) => window.__pid.start(n, 11), n); await page.waitForTimeout(2500)
    const wide = await page.evaluate(() => window.__pid.stats()); await shot(page, `m${n}-wide`)
    const man = await seek(page, 2.2)
    await page.waitForTimeout(1200)
    const near = await page.evaluate(() => window.__pid.stats()), s = await state(page); await shot(page, `m${n}-near`)
    say(`mission ${n}`, s.phase, s.mode, 'armed', s.armed.total, 'missiles', s.missiles.total, 'man', !!man, '| wide', wide.drawCalls, 'calls', wide.triangles, 'triangles', wide.fps.toFixed(0), 'fps | near', near.drawCalls, near.triangles, near.fps.toFixed(0), 'fps', near.width, 'x', near.height)
  }
}

console.log(errors.length ? `${errors.length} errors` : 'no errors')
await browser.close()
server.close()
