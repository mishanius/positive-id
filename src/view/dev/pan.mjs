// How restless a picture is when the drone moves on slowly: pan.mjs PAGE-QUERY variants view ...     variants: name,dots,without,more of the query;...   view: name=query as in shots.mjs
// Each view is filmed with each variant: a slow pan of 0.55 dots of the screen from picture to picture, the last four are kept (a piece of 900 x 1200 dots from the middle). compare/shimmer.py reads them.
import { chromium } from 'playwright-core'
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const [load = '', variants = '', ...views] = process.argv.slice(2), STEP = 0.55
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' }
const srv = http.createServer((q, s) => { const p = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); s.end(e ? '' : d) }) }).listen(0, '127.0.0.1')
await new Promise((r) => (srv.listening ? r() : srv.once('listening', r)))
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] })
const p = await b.newPage({ viewport: { width: 402, height: 714 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 })
p.on('console', (m) => { if (/error|warning/.test(m.type())) console.log('console:', m.text().slice(0, 600)) }); p.on('pageerror', (e) => console.log('error:', e.message.slice(0, 600)))
await p.goto(`http://127.0.0.1:${srv.address().port}/index.html?${load}`)
console.log('loaded', JSON.stringify(await p.waitForFunction(() => window.result, null, { timeout: 100000 }).then(() => p.evaluate(() => window.result)).catch((e) => e.message.split('\n')[0])).slice(0, 300))
for (const variant of variants.split(';')) {
  const [name, dots, without = '', more = ''] = variant.split(',')
  for (const view of views) {
    const at = view.indexOf('='), label = view.slice(0, at), t = Date.now()
    const files = await p.evaluate(([q, d, step]) => { window.view.fix(d); return window.pan(q, step, 4) }, [`${view.slice(at + 1)}&without=grain ${without}${more && `&${more}`}`, +dots, (STEP * +dots) / 3])
    files.forEach((f, i) => fs.writeFileSync(`${process.env.OUT}/${name}_${label}_${i}.png`, Buffer.from(f.split(',')[1], 'base64')))
    console.log(name, label, files.length, 'pictures', Date.now() - t, 'ms')
  }
}
await b.close(); srv.close()
