// How many dots the game draws, second by second: in the menu, in the first mission, in the widest view and close by. On a phone that is fast enough it must be the largest size all the time.
import { chromium } from 'playwright-core'
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }
const srv = http.createServer((q, s) => { const p = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); s.end(e ? '' : d) }) }).listen(0, '127.0.0.1')
await new Promise((r) => (srv.listening ? r() : srv.once('listening', r)))
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] })
const p = await b.newPage({ viewport: { width: 402, height: 714 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 })
p.on('console', (m) => { if (m.type() !== 'log') console.log('console:', m.text().slice(0, 300)) }); p.on('pageerror', (e) => console.log('error:', e.message.slice(0, 300)))
await p.goto(`http://127.0.0.1:${srv.address().port}/?debug=1&quick&quality=low`); await p.evaluate(() => window.__pid.ready)
const watch = async (name, act, seconds) => {
  await p.evaluate(act); const list = []
  for (let i = 0; i < seconds; i++) { await p.waitForTimeout(1000); list.push(await p.evaluate(() => { const s = window.__pid.stats(), v = window.__pid.view; return `${s.width} ${Math.round(s.fps)}${v.eased ? ` e${v.eased}` : ''}` })) }
  console.log(name.padEnd(12), 'dots across, pictures a second:', list.join(' | '))
}
await watch('menu', '0', 8)
await watch('mission 1', '__pid.start(1, 7)', 25)
await watch('widest', '__pid.look({ x: 0, z: 0, fov: 40 })', 15)
await watch('close', '{ const m = __pid.find("armed")[0]; __pid.look({ x: m.x, z: m.z, fov: 1.7 }) }', 12)
await b.close(); srv.close()
