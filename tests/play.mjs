// Plays the built game in a real browser: DIST=<built folder> OUT=<folder for the pictures> CHROME=<browser> node play.mjs [what]
import { chromium } from 'playwright-core'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.svg': 'image/svg+xml' }
const server = http.createServer((q, s) => {
  const p = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'))
  fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(p)] ?? 'application/octet-stream', ...(d ? { 'content-length': d.length } : {}) }); s.end(e ? '' : d) })
}).listen(0, '127.0.0.1')
await new Promise((r) => server.once('listening', r))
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
  for (const n of [1, 3]) console.log(`mission ${n}: one second of model time costs`, await page.evaluate((n) => { window.__pid.start(n, 7); window.__pid.step(5); const t = performance.now(); window.__pid.step(20); return +((performance.now() - t) / 20).toFixed(1) }, n), 'ms on this machine')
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
  // the game may be in full screen, where a window cannot be made smaller: the screen itself is turned
  const turn = (width, height) => cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true })
  const tap = async (x, y) => { await touch('touchStart', [x, y]); await page.waitForTimeout(60); await touch('touchEnd') }
  const button = async (name) => { const b = await page.locator(name).first().boundingBox(); if (!b) throw new Error(`no button ${name}`); await tap(b.x + b.width / 2, b.y + b.height / 2) }
  await page.waitForTimeout(1500)
  await shot(page, `${what}-menu`)
  await button('button.main'); await page.waitForTimeout(700)
  await shot(page, `${what}-brief`)
  await button('button.main'); await page.waitForTimeout(700)
  say('after two taps:', (await state(page)).phase)
  // one finger drags the ground: the point under it stays under it
  const before = await state(page), mark = await page.evaluate(() => { const s = window.__pid.state(), o = window.__pid.origin; return { x: (s.sight.lon - o.lon) * 111320 * Math.cos((o.lat * Math.PI) / 180), y: window.__pid.game.sim.drone.target[1] - 0.9, z: -(s.sight.lat - o.lat) * 111320 } })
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
      await turn(H, W); await page.waitForTimeout(900)
      const t = await state(page); say('turned: zoom', s.zoom, '->', t.zoom, 'lock', t.lock.state, 'tgo', t.missiles.tgo)
      await shot(page, `${what}-turned`)
      await turn(W, H); await page.waitForTimeout(500)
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
  // a browser without a screen gives no movement to a locked pointer: the same events by hand
  await page.evaluate(() => { for (let i = 0; i < 4; i++) dispatchEvent(new MouseEvent('mousemove', { movementX: 10, movementY: 0 })) }); await page.waitForTimeout(400)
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
  await page.evaluate(() => { window.__pid.start(1, 3); window.__pid.step(window.__pid.state().mission.timeLeft + 1) }); await page.waitForTimeout(500); s = await state(page); say('time over:', s.phase, s.lostBecause, s.result?.grade); await shot(page, 'mouse-lost')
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

if (what === 'close') {
  // still pictures through the narrow lens: people and cars as the player sees them when he wants to be sure
  const page = await open('desk')
  await page.evaluate(() => { window.__pid.start(2, 21); window.__pid.freeze(); window.__pid.step(20) })
  const take = async (name, find, k, fov) => {
    const p = await page.evaluate(([find, k, fov]) => { const l = window.__pid.find(find), p = l[k % l.length]; if (p) window.__pid.look({ x: p.x, z: p.z, fov, depression: 0.72 }); return p }, [find, k, fov])
    if (!p) { say(name, 'nobody'); return }
    for (let i = 0; i < 4; i++) await page.evaluate(() => window.__pid.picture())
    await shot(page, `close-${name}`); say(name, p)
  }
  await take('armed', 'armed', 0, 0.6); await take('armed2', 'armed', 1, 0.6); await take('pickup', 'armedVehicle', 0, 0.8)
  await take('walker', 'unarmed', 3, 0.6); await take('street', 'vehicle', 5, 2.2); await take('parked', 'parked', 40, 1.6)
}

if (what === 'poses') {
  // people in every special pose, seen steeply from the side where nothing hides them
  const page = await open('desk')
  const take = async (name, mission, find, fov = 0.5) => {
    const p = await page.evaluate(([mission, find, fov]) => {
      const pid = window.__pid, test = new Function('p', 'sim', `return ${find}`)
      if (mission) { pid.start(mission, 31); pid.freeze(); pid.step(12) }
      for (let i = 0; i < 60; i++) {
        const { sim } = pid.game, l = sim.crowd.list.filter((p) => p.visible && test(p, sim))
        for (const p of l) for (let a = 0; a < 6.2; a += 0.5) {
          const d = 0.75, from = [p.x - Math.sin(a) * Math.cos(d) * 400, 400 * Math.sin(d), p.z - Math.cos(a) * Math.cos(d) * 400]
          if (sim.town.world.between(p.x, p.y + 0.6, p.z, ...from, true)) continue
          pid.look({ x: p.x, z: p.z, fov, azimuth: a, depression: d, range: 1950 })
          return { id: p.id, clip: p.clip, prop: p.prop, x: +p.x.toFixed(1), z: +p.z.toFixed(1), heading: +p.heading.toFixed(2), azimuth: a }
        }
        pid.step(1)
      }
      return null
    }, [mission, find, fov])
    if (!p) { say(name, 'not found'); return }
    for (let i = 0; i < 4; i++) await page.evaluate(() => window.__pid.picture())
    await shot(page, `pose-${name}`); say(name, p)
  }
  await take('bed', 2, 'p.armed && p.car >= 0', 0.45)
  await take('sit', 0, "p.doing === 'sit'", 0.45)
  await take('scooter', 0, "p.car >= 0 && sim.traffic.cars[p.car].kind === 8", 0.45)
  await take('talk', 0, "p.doing === 'talk' && p.speed === 0", 0.45)
  await take('window', 4, "p.armed && p.car >= 0", 0.5)
  await take('armed-stands', 3, "p.armed && p.car < 0 && p.speed === 0", 0.45)
  await take('umbrella', 0, 'p.prop === 4 && p.speed > 0.5', 0.45)
  await page.evaluate(() => { const { sim } = window.__pid.game, p = sim.armed.men.find((q) => q.alive && q.visible); window.__pid.look({ x: p.x, z: p.z, fov: 1.2 }); sim.blast(p.x + 1, 0, p.z); window.__pid.step(3) })
  for (let i = 0; i < 4; i++) await page.evaluate(() => window.__pid.picture())
  await shot(page, 'pose-dead')
}

if (what === 'first') {
  // what a phone shows while it loads, and every step that the record names
  const context = await browser.newContext(shape.phone), page = await context.newPage(), t = Date.now(), site = url.replace('?debug=1', process.argv[3] === 'safe' ? '' : '')
  page.on('pageerror', (e) => { errors.push(e.message); console.log('page error', e.message) }); page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') { errors.push(m.text()); console.log('console', m.type(), m.text().slice(0, 300)) } })
  await page.addInitScript(() => { const set = Storage.prototype.setItem; window.steps = []; Storage.prototype.setItem = function (k, v) { if (k === 'pid.run') { const s = JSON.parse(v).step; if (window.steps.at(-1)?.[1] !== s) window.steps.push([Math.round(performance.now()), s]) } return set.call(this, k, v) } })
  if (process.argv[3] === 'safe') { await page.goto(site); await page.evaluate(() => { window.guard.fell('decode textures/roof_white_c.webp') }) }
  await page.goto(site)
  await page.waitForFunction(() => document.querySelector('.title button.main')); say('menu on the screen after', Date.now() - t, 'ms'); await page.waitForTimeout(300); await shot(page, 'first-menu')
  const button = () => page.evaluate(() => document.querySelector('.title button.main')?.textContent)
  say('button:', await button()); await page.waitForTimeout(2500); say('button:', await button()); await shot(page, 'first-half')
  if (process.argv[3] !== 'safe') { const b = await page.locator('.title button.main').boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await page.waitForTimeout(300); say('tapped early:', await button()) }
  await page.waitForFunction(() => /^(menu|mission)/.test(JSON.parse(localStorage.getItem('pid.run')).step), null, { timeout: 60000 }).catch(async () => say("STUCK at", await page.evaluate(() => window.steps.slice(-4)))); await page.waitForTimeout(1500)
  const steps = await page.evaluate(() => window.steps); say('ready after', steps.at(-1)[0], 'ms,', steps.length, 'steps'); await shot(page, 'first-ready')
  let gap = 0, at = ''; for (let i = 1; i < steps.length; i++) if (steps[i][0] - steps[i - 1][0] > gap) { gap = steps[i][0] - steps[i - 1][0]; at = steps[i - 1][1] }
  say('longest step', gap, 'ms:', at); say(steps.map(([ms, s]) => `${ms} ${s}`).join(' | '))
}

if (what === 'fall') {
  // a page that is closed in the middle starts light the next time; a lost picture waits for a tap and starts light too
  const context = await browser.newContext(shape.phone), page = await context.newPage(), site = url.replace('?debug=1', '')
  page.on('pageerror', (e) => console.log('page error', e.message))
  const record = () => page.evaluate(() => JSON.parse(localStorage.getItem('pid.run')))
  const quiet = () => page.evaluate(() => { const q = document.querySelector('#quiet'); return q.hidden ? '' : q.textContent })
  const menu = () => page.waitForFunction(() => /^menu/.test(JSON.parse(localStorage.getItem('pid.run')).step), null, { timeout: 90000 })
  await page.goto(site); await menu(); await page.waitForTimeout(800)
  let r = await record(); say('first start:', r.step, r.quality, 'falls', r.falls, 'build', r.build, 'errors', r.errors, '| line:', await quiet())
  // as if the phone had closed it in the middle of the shaders: the record stays unfinished
  const kill = (step) => page.evaluate((step) => { const r = { ...window.guard.run, step, clean: false, time: Date.now() }; window.guard.fell(step); localStorage.setItem('pid.run', JSON.stringify(r)) }, step)
  await kill('shaders 12'); await page.goto('about:blank'); await page.goto(site); await menu(); await page.waitForTimeout(800)
  r = await record(); say('after a fall:', r.step, r.quality, 'falls', r.falls, '| line:', await quiet()); await shot(page, 'fall-line')
  await kill('mission 1 + 20 s'); await page.goto('about:blank'); await page.goto(site); await menu(); await page.waitForTimeout(500)
  r = await record(); say('after the second:', r.quality, 'falls', r.falls)
  await page.goto('about:blank'); await page.goto(site); await menu(); await page.waitForTimeout(500)
  r = await record(); say('a clean end after two falls:', r.quality, 'falls', r.falls, '| line:', await quiet())
  await page.evaluate(() => { const c = document.querySelector('#picture'), gl = c.getContext('webgl2'); gl.getExtension('WEBGL_lose_context').loseContext() }); await page.waitForTimeout(700)
  say('picture lost:', await page.evaluate(() => !document.querySelector('#lost').hidden && document.querySelector('#lost').textContent), (await record()).step); await shot(page, 'fall-lost')
  await page.locator('#lost').tap(); await page.waitForTimeout(1500); await menu(); await page.waitForTimeout(500)
  r = await record(); say('after the tap:', r.step, r.quality, '| line:', await quiet())
  await page.goto(url); await page.evaluate(() => window.__pid.ready); await page.evaluate(() => { setTimeout(() => { throw new Error('a test error') }); void Promise.reject(new Error('a test promise')); console.error('a test shader log') }); await page.waitForTimeout(700)
  say('record on the screen:', await page.evaluate(() => document.querySelector('#record')?.textContent)); await shot(page, 'fall-record')
}

if (what === 'heap') {
  // who holds the memory of the page: the largest things in it, and the way that leads to them
  const page = await open(process.argv[3] ?? 'phone'), cdp = await page.context().newCDPSession(page)
  await page.waitForTimeout(3000)
  const used = async () => { await cdp.send('HeapProfiler.collectGarbage'); const { usedSize, backingStorageSize } = await cdp.send('Runtime.getHeapUsage'); return `${(usedSize / 1e6).toFixed(0)} MB script heap, ${((backingStorageSize ?? 0) / 1e6).toFixed(0)} MB array buffers` }
  say('menu:', await used())
  let text = []
  cdp.on('HeapProfiler.addHeapSnapshotChunk', (e) => text.push(e.chunk))
  await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false })
  const s = JSON.parse(text.join('')); text = []
  const F = s.snapshot.meta.node_fields, E = s.snapshot.meta.edge_fields, n = s.nodes, e = s.edges, N = F.length, M = E.length, types = s.snapshot.meta.node_types[0], etypes = s.snapshot.meta.edge_types[0], count = n.length / N
  const [T, NM, SZ, EC] = ['type', 'name', 'self_size', 'edge_count'].map((k) => F.indexOf(k)), [ET, EN, TO] = ['type', 'name_or_index', 'to_node'].map((k) => E.indexOf(k))
  const parent = new Int32Array(count).fill(-1), by = new Int32Array(count), first = new Uint32Array(count + 1)
  for (let i = 0; i < count; i++) first[i + 1] = first[i] + n[i * N + EC]
  // the shortest way from the root to everything
  const queue = [0]; parent[0] = 0
  for (let q = 0; q < queue.length; q++) { const i = queue[q]; for (let k = first[i]; k < first[i + 1]; k++) { if (etypes[e[k * M + ET]] === 'weak') continue; const to = e[k * M + TO] / N; if (parent[to] < 0) { parent[to] = i; by[to] = k; queue.push(to) } } }
  const name = (i) => String(s.strings[n[i * N + NM]]).slice(0, 40), step = (i) => { const k = by[i], t = etypes[e[k * M + ET]]; return t === 'element' || t === 'hidden' ? `[${t === 'element' ? '' : '~'}]` : String(s.strings[e[k * M + EN]]).slice(0, 30) }
  const kinds = {}, ways = {}
  for (let i = 0; i < count; i++) {
    const size = n[i * N + SZ], kind = `${types[n[i * N + T]]} ${['object', 'native', 'hidden', 'array'].includes(types[n[i * N + T]]) ? name(i) : ''}`
    kinds[kind] = (kinds[kind] ?? 0) + size
    if (parent[i] < 0) continue
    const way = []; for (let k = i; k && way.length < 14; k = parent[k]) way.push(step(k)); way.reverse()
    const key = way.filter((w) => w !== '[]' && w !== '[~]').slice(0, 7).join('.')
    ways[key] = (ways[key] ?? 0) + size
  }
  const top = (o, k) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, k).map(([a, b]) => `${(b / 1e6).toFixed(1).padStart(7)} MB  ${a}`).join('\n')
  say(`${count} things`); console.log(top(kinds, 16)); console.log('--- held by'); console.log(top(ways, 45))
}

if (what === 'switch') {
  // another quality in the middle of the game, from near and from far: nothing may be missing afterwards
  const page = await open('phone')
  await page.evaluate(() => window.__pid.start(2, 5))
  for (const q of ['low', 'high', 'medium']) for (const fov of [30, 6, 1]) {
    await page.evaluate(([q, fov]) => { window.__pid.view.setQuality(q); window.__pid.look({ x: -30, z: -120, fov }) }, [q, fov]); await page.waitForTimeout(1600)
    const s = await page.evaluate(() => window.__pid.stats())
    await shot(page, `switch-${q}-${fov}`); say(q, fov, 'degrees:', s.drawCalls, 'calls', s.triangles, 'triangles', s.width, 'x', s.height)
  }
}

if (what === 'outside') {
  // the city around the square: the cross goes there, people and cars are there, and it costs little
  const page = await open(process.argv[3] ?? 'phone')
  await page.waitForFunction(() => window.__pid.game.town.world.reach > 1000); say('the city around the centre is there after', await page.evaluate(() => Math.round(performance.now())), 'ms')
  await page.evaluate(() => { window.__pid.start(2, 5) }); await page.waitForTimeout(1500)
  for (const [x, z] of [[760, 0], [0, 850], [1200, -300]]) {
    const r = await page.evaluate(([x, z]) => {
      window.__pid.look({ x, z, fov: innerHeight > innerWidth ? 14 : 8 }); window.__pid.step(0.1)
      const { sim } = window.__pid.game, near = (p) => Math.hypot(p.x - x, p.z - z) < 160
      return { people: sim.crowd.list.filter((p) => p.visible && p.car < 0 && near(p)).length, driving: sim.traffic.cars.filter((c) => c.mode === 'drive' && near(c)).length, parked: sim.traffic.cars.filter((c) => c.mode === 'parked' && near(c)).length }
    }, [x, z])
    await page.waitForTimeout(2500)
    const s = await page.evaluate(() => window.__pid.stats()); await shot(page, `outside-${x}-${z}`)
    say(`at ${x}, ${z}:`, r, s.drawCalls, 'calls', s.triangles, 'triangles', s.fps.toFixed(0), 'fps')
  }
  // a finger pulls the ground to the edge: it ends softly
  const cdp = await page.context().newCDPSession(page), { width: W, height: H } = page.viewportSize(), touch = (type, ...p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p.map(([x, y], id) => ({ x, y, id })) })
  await page.evaluate(() => window.__pid.look({ x: 1450, z: 0, fov: 14, azimuth: Math.PI / 2 }))
  for (let k = 0; k < 6; k++) { await touch('touchStart', [W / 2, H * 0.2]); for (let i = 1; i <= 8; i++) { await touch('touchMove', [W / 2, H * (0.2 + i * 0.07)]); await page.waitForTimeout(25) } await touch('touchEnd'); await page.waitForTimeout(120); say('pulled', k + 1, 'times: the cross is at', await page.evaluate(() => Math.round(window.__pid.game.sim.drone.target[0]))) }
  say('one second of model time costs', await page.evaluate(() => { const t = performance.now(); window.__pid.step(20); return +((performance.now() - t) / 20).toFixed(1) }), 'ms on this machine')
}

if (what === 'pairs') {
  // two taps on a man, quick and slow, exact and a little beside: he stays locked and comes closer
  const page = await open('phone'), cdp = await page.context().newCDPSession(page), touch = (type, ...p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p.map(([x, y], id) => ({ x, y, id })) })
  await page.evaluate(() => window.__pid.start(1, 3)); await page.waitForTimeout(800); let kept = 0, all = 0
  for (const wait of [30, 90, 180, 280, 380]) for (const beside of [0, 14, -22]) {
    const at = await page.evaluate(() => { const g = window.__pid.game, d = g.sim.drone, p = g.sim.armed.men.find((q) => !g.sim.town.world.between(...d.position, q.x, q.y + 1.2, q.z, true)) ?? g.sim.armed.men[0], o = [0, 0, 0]; d.drop(); d.pose({ x: p.x + 8, z: p.z + 8, short: 3 }); g.step(); d.project(p.x, p.y + 0.9, p.z, o); return { x: innerWidth / 2 + o[0] * innerHeight, y: innerHeight / 2 + o[1] * innerHeight } })
    await touch('touchStart', [at.x, at.y]); await page.waitForTimeout(40); await touch('touchEnd'); await page.waitForTimeout(wait)
    const first = await page.evaluate(() => window.__pid.game.sim.drone.mark?.id ?? (window.__pid.step(0.02), window.__pid.game.sim.drone.mark?.id))
    await touch('touchStart', [at.x + beside, at.y]); await page.waitForTimeout(40); await touch('touchEnd'); await page.waitForTimeout(700)
    const s = await page.evaluate(() => ({ id: window.__pid.game.sim.drone.mark?.id, zoom: window.__pid.state().zoom })), ok = first !== undefined && s.id === first && s.zoom > 30
    all++; if (ok) kept++; else say('lost', wait, 'ms,', beside, 'px beside:', first, s)
  }
  say('the lock stayed in', kept, 'of', all, 'pairs of taps')
}

console.log(errors.length ? `${errors.length} errors` : 'no errors')
await browser.close()
server.close()
