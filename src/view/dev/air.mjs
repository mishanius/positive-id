// The game seen from a point in the air, all round, as a real picture from there would show it: air.mjs X Z HEIGHT HOUR phone|computer[+] heading:tilt ...
// Heading in degrees from north over east, tilt 90 is level. Exposure and black level settle for every look (view.still): with a frozen clock they would stay those of the first one.
import { chromium } from 'playwright-core'
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }
const srv = http.createServer((q, s) => { const p = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); s.end(e ? '' : d) }) }).listen(0, '127.0.0.1')
await new Promise((r) => (srv.listening ? r() : srv.once('listening', r)))
const [X, Z, H, hour, kind, ...looks] = process.argv.slice(2), old = kind.endsWith('!')
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] })
const p = await (await b.newContext({ viewport: { width: 1440, height: 960 }, ...(kind.startsWith('phone') ? { hasTouch: true, isMobile: true } : {}) })).newPage()
p.on('pageerror', (e) => console.log('error:', e.message.slice(0, 300))); p.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text().slice(0, 300)) })
await p.goto(`http://127.0.0.1:${srv.address().port}/?debug=1&quick`); await p.evaluate(() => window.__pid.ready)
await p.evaluate((old) => { const g = window.__pid; g.start(1, 7); g.step(2); g.freeze(); if (!old) g.view.still = true; document.head.insertAdjacentHTML('beforeend', '<style>body>*:not(canvas){display:none!important}</style>') }, old)
await p.waitForTimeout(6000); await p.evaluate((t) => window.__pid.look({ timeOfDay: t, mode: 'day' }), hour); for (let i = 0; i < 3; i++) { await p.evaluate(() => window.__pid.picture()); await p.waitForTimeout(700) }
const D = Math.PI / 180
for (const [k, a] of looks.entries()) {
  const [h, t] = a.split(':').map(Number), dep = Math.max(3, 90 - t), far = +H / Math.tan(dep * D)
  await p.evaluate((q) => window.__pid.look(q), { x: +X + far * Math.sin(h * D), z: +Z - far * Math.cos(h * D), range: +H / Math.sin(dep * D), azimuth: (180 - h) * D, depression: dep * D, fov: 36, timeOfDay: hour, mode: 'day' })
  for (let i = 0; i < 2; i++) { await p.evaluate(() => window.__pid.picture()); await p.waitForTimeout(120) }
  await p.screenshot({ path: `${process.env.OUT}/air_${k}.png` })
  // once more with the same exposure and no shadows at all: where the two differ there is shade
  if (process.env.SUNNY || kind.includes('+')) { await p.evaluate(() => { const v = window.__pid.view; v.still = false; v.without = 'shadow' }); await p.evaluate(() => window.__pid.picture()); await p.screenshot({ path: `${process.env.OUT}/sunny_${k}.png` }); await p.evaluate(() => { const v = window.__pid.view; v.still = true; v.without = '' }) }
  console.log(k, a, JSON.stringify(await p.evaluate(() => { const g = window.__pid, c = g.view.camera; return { eye: c.position.toArray().map((v) => +v.toFixed(1)), fov: +c.fov.toFixed(2), ahead: [-c.matrixWorld.elements[8], -c.matrixWorld.elements[9], -c.matrixWorld.elements[10]].map((v) => +v.toFixed(3)), ...g.stats(), ...g.view.light0() } })).slice(0, 500))
}
await b.close(); srv.close()
