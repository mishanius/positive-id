// What stands behind the still picture at the start of a level: first.mjs [level=4]. Takes the still picture away as soon as the game is ready and keeps the first seconds; prints what is not built yet.
import { chromium } from 'playwright-core'
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const level = Number((process.argv[2] ?? 'level=4').split('=')[1])
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp' }
const srv = http.createServer((q, s) => { const p = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); s.end(e ? '' : d) }) }).listen(0, '127.0.0.1')
await new Promise((r) => (srv.listening ? r() : srv.once('listening', r)))
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] })
const p = await b.newPage({ viewport: { width: 402, height: 714 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 })
p.on('console', (m) => { if (/error|warning/.test(m.type())) console.log('console:', m.text().slice(0, 300)) }); p.on('pageerror', (e) => console.log('error:', e.message.slice(0, 300)))
await p.addInitScript((n) => { if (n > 1) localStorage.setItem('pid.levels', JSON.stringify([0, ...Array(n - 1).fill(1)])) }, level)
await p.goto(`http://127.0.0.1:${srv.address().port}/?debug=1`); await p.evaluate(() => window.__pid.ready); await p.evaluate(() => document.querySelector('#still')?.remove())
for (const ms of [150, 1200, 5000]) {
  await p.waitForTimeout(ms); await p.screenshot({ path: `${process.env.OUT}/level${level}_${ms}.jpg`, type: 'jpeg', quality: 90 })
  console.log(ms, JSON.stringify(await p.evaluate(() => { const v = window.__pid.view; return { mode: window.__pid.state().mode, built: v.building.built, left: v.building.left.slice(0, 40), heat: v.light0().heat, complete: v.complete, ...v.stats() } })))
}
await b.close(); srv.close()
