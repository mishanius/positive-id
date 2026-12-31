// Paints the small picture of all the ground on a graphics chip; over.sh runs it. Needs DIST (the built test page), OUT and CHROME.
import { chromium } from 'playwright-core'
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const px = +(process.argv[2] ?? 1024), types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' }
const srv = http.createServer((q, s) => { const p = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); s.end(e ? '' : d) }) }).listen(0)
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] }), p = await b.newPage({ viewport: { width: 320, height: 320 } })
p.on('console', (m) => console.log('page:', m.text().slice(0, 500))); p.on('pageerror', (e) => { console.log('page:', e.message.slice(0, 500)); process.exitCode = 1 })
await p.goto(`http://127.0.0.1:${srv.address().port}/?phone&quality=low&dry`)
const { failed } = await (await p.waitForFunction(() => window.result, null, { timeout: 100000 })).jsonValue()
if (failed) throw new Error(failed)
// one picture after the other until everything has arrived, then the painter works with the real surfaces
await p.evaluate(() => window.shot({ fov: 20 }))
fs.writeFileSync(`${process.env.OUT}/over.rgba`, Buffer.from(await p.evaluate((n) => window.over(n), px), 'base64'))
await b.close(); srv.close()
