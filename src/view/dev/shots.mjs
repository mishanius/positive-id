// Takes pictures of a test page: shots.mjs PAGE WIDTH HEIGHT PAGE-QUERY name=query ...   With `phone` in the page query: a touch screen with 1.5 dots a point, or screen=3.
// The page loads once and offers window.shoot(query); after a picture with an explosion it is loaded anew. A page without shoot() is just photographed.
import { chromium } from 'playwright-core'
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const [page = 'index.html', w = '1280', h = '720', load = '', ...shots] = process.argv.slice(2)
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' }
const srv = http.createServer((q, s) => { const p = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); s.end(e ? '' : d) }) }).listen(0, '127.0.0.1')
await new Promise((r) => srv.once('listening', r))
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] })
const phone = /(^|&)phone/.test(load), dots = Number(/(?:^|&)screen=([\d.]+)/.exec(load)?.[1] ?? 1.5), p = await b.newPage({ viewport: { width: +w, height: +h }, ...(phone ? { hasTouch: true, isMobile: true, deviceScaleFactor: dots } : {}) })
p.on('console', (m) => console.log('console:', m.text().slice(0, 1200))); p.on('pageerror', (e) => console.log('error:', e.message.slice(0, 1200)))
const open = async () => {
  await p.goto(`http://127.0.0.1:${srv.address().port}/${page}?${load}`)
  console.log('loaded', JSON.stringify(await p.waitForFunction(() => window.result, null, { timeout: 100000 }).then(() => p.evaluate(() => window.result)).catch((e) => e.message.split('\n')[0])).slice(0, 1500))
}
await open()
for (const shot of shots.length ? shots : ['page=']) {
  const at = shot.indexOf('='), name = shot.slice(0, at), query = shot.slice(at + 1)
  const r = await p.evaluate((q) => (window.shoot ? window.shoot(q) : null), query).catch((e) => e.message.slice(0, 400))
  await p.screenshot({ path: `${process.env.OUT}/${name}.png` })
  console.log(name, JSON.stringify(r).slice(0, 1500))
  if (/hit=|fire=/.test(query) && shot !== shots.at(-1)) await open()
}
if (/(^|&)warm/.test(load)) for (const hour of ['morning', 'noon', 'afternoon', 'dusk', 'dust']) {
  const url = await p.evaluate((h) => window.warm(h), hour); fs.writeFileSync(`${process.env.OUT}/${hour}.png`, Buffer.from(url.split(',')[1], 'base64')); console.log('warm', hour, url.length)
}
if (/(^|&)sky/.test(load)) for (const hour of ['morning', 'noon', 'afternoon', 'dusk', 'night', 'dust']) { const b = Buffer.from(await p.evaluate((h) => window.sky(h), hour), 'base64'); fs.writeFileSync(`${process.env.OUT}/${hour}.bin`, b); console.log('sky', hour, b.length) }
if (/(^|&)memory/.test(load)) console.log('memory', JSON.stringify(await p.evaluate(() => window.memory()), null, 1))
await b.close(); srv.close()
