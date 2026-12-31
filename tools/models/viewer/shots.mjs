// Pictures of the viewer page: shots.mjs WIDTH HEIGHT PAGEQUERY name=query ...   (run it where a graphics chip is; DIST, OUT and CHROME come from outside)
import { chromium } from 'playwright-core'
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const [w = '1280', h = '720', page = '', ...shots] = process.argv.slice(2)
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' }
const srv = http.createServer((q, s) => { const p = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); s.end(e ? '' : d) }) }).listen(0, '127.0.0.1')
await new Promise((r) => srv.once('listening', r))
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] }), p = await b.newPage({ viewport: { width: +w, height: +h }, ...(/\btouch\b/.test(page) ? { hasTouch: true, isMobile: true } : {}) })
p.on('console', (m) => console.log('console:', m.text().slice(0, 1500))); p.on('pageerror', (e) => console.log('error:', e.message.slice(0, 1500)))
await p.goto(`http://127.0.0.1:${srv.address().port}/index.html?${page}`)
console.log('page', JSON.stringify(await p.waitForFunction(() => window.result, null, { timeout: 100000 }).then(() => p.evaluate(() => window.result)).catch((e) => e.message)).slice(0, 1800))
for (const shot of shots) {
  const at = shot.indexOf('='), name = shot.slice(0, at), r = await p.evaluate((q) => window.shoot(q), shot.slice(at + 1)).catch((e) => ({ failed: e.message.slice(0, 900) }))
  console.log(name, JSON.stringify(r).slice(0, 1500)); await p.screenshot({ path: `${process.env.OUT}/${name}.png` })
}
await b.close(); srv.close()
