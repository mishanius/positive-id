// Any places of a level as the phone draws them, without words and buttons: views.mjs LEVEL name=x,z,fov[,azimuth[,mode]] ...   azimuth and the look-down angle in degrees stay as the level begins when left out. name=start: the first view
import { chromium } from 'playwright-core'
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
const srv = http.createServer((q, s) => { const p = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); s.end(e ? '' : d) }) }).listen(0, '127.0.0.1')
await new Promise((r) => (srv.listening ? r() : srv.once('listening', r)))
const [level, ...views] = process.argv.slice(2), b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] })
const p = await b.newPage({ viewport: { width: 402, height: 714 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 })
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('console:', m.text().slice(0, 300)) }); p.on('pageerror', (e) => console.log('error:', e.message.slice(0, 300)))
await p.goto(`http://127.0.0.1:${srv.address().port}/?debug=1&quick&quality=low`); await p.evaluate(() => window.__pid.ready); await p.waitForTimeout(6000)
await p.evaluate(() => { document.head.insertAdjacentHTML('beforeend', '<style>body>*:not(canvas){display:none!important}</style>'); window.__pid.view.fix(2.05) })
await p.evaluate((n) => window.__pid.start(n, 7), +level); await p.waitForTimeout(3500)
for (const v of views) {
  const at = v.indexOf('='), name = at < 0 ? v : v.slice(0, at), [x, z, fov, azimuth, mode] = at < 0 ? [] : v.slice(at + 1).split(',')
  if (at > 0) { await p.evaluate((o) => window.__pid.look(o), { x: +x, z: +z, fov: +fov, ...(azimuth ? { azimuth: (+azimuth * Math.PI) / 180 } : {}), ...(mode ? { mode } : {}) }); await p.waitForTimeout(2200) }
  await p.screenshot({ path: `${process.env.OUT}/${name}.jpg`, type: 'jpeg', quality: 93 })
  console.log(name, await p.evaluate(() => { const l = window.__pid.view.light0(), s = window.__pid.stats(), d = window.__pid.game.sim.drone; return `stops ${l.stops?.toFixed(2)} black ${l.black} ${s.triangles} triangles, at ${d.target.map((q) => q.toFixed(0))}, fov ${d.fov.toFixed(1)}, from ${d.position.map((q) => q.toFixed(0))}` }))
}
await b.close(); srv.close()
