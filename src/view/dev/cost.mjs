// What a larger picture costs the chip: a mission from far and from near, at several sizes, with and without contact shade: cost.mjs [low]
// Milliseconds of the chip for one picture, as Pace measures them; the same can be read in any browser: __pid.view.fix(1.5), some seconds later __pid.view.cost.
import { chromium } from 'playwright-core'
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }
const srv = http.createServer((q, s) => { const p = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); s.end(e ? '' : d) }) }).listen(0, '127.0.0.1')
await new Promise((r) => (srv.listening ? r() : srv.once('listening', r)))
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] })
const p = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 })
p.on('console', (m) => { if (/error|warning/.test(m.type())) console.log(m.type(), m.text().slice(0, 300)) }); p.on('pageerror', (e) => console.log('error:', e.message.slice(0, 300)))
await p.goto(`http://127.0.0.1:${srv.address().port}/?debug=1&quick&quality=${process.argv[2] ?? 'low'}`); await p.evaluate(() => window.__pid.ready); await p.waitForTimeout(12000)
await p.evaluate(() => { window.__pid.start(1, 1); window.__pid.freeze() })
for (const [name, look] of [['wide', { x: 0, z: 0, fov: 17, range: 2000, depression: 0.75, azimuth: 3.6 }], ['street', { x: 4, z: 14, fov: 2, range: 1800, depression: 0.75, azimuth: 3.6 }]]) {
  await p.evaluate((o) => window.__pid.look(o), look)
  for (const without of ['', 'shade']) for (const dots of [1.14, 1.5, 1.79, 2]) {
    await p.evaluate(([w, d]) => { const v = window.__pid.view; v.without = w; v.fix(d); v.pace.cost = null }, [without, dots])
    await p.waitForTimeout(3500)
    console.log(name, without ? 'without contact shade' : 'with contact shade', dots, 'dots a point', JSON.stringify(await p.evaluate(() => ({ ...window.__pid.stats(), ms: +(window.__pid.view.cost ?? 0).toFixed(1) }))))
  }
}
await b.close(); srv.close()
