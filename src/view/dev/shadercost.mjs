// Loads the built game on a phone screen and tells what each shader costs: milliseconds until it is linked, one after the other, and how long its text is.
import { chromium } from 'playwright-core'
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }
const srv = http.createServer((q, s) => { const p = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); s.end(e ? '' : d) }) }).listen(0, '127.0.0.1')
await new Promise((r) => srv.once('listening', r))
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu', '--disable-gpu-shader-disk-cache'] })
const p = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 })
p.on('console', (m) => { if (m.type() !== 'log') console.log('console:', m.text().slice(0, 300)) }); p.on('pageerror', (e) => console.log('error:', e.message.slice(0, 300)))
await p.addInitScript(() => {
  window.cost = []
  const gl = WebGL2RenderingContext.prototype, link = gl.linkProgram
  gl.linkProgram = function (x) {
    const t = performance.now(); link.call(this, x); this.getProgramParameter(x, this.LINK_STATUS)
    const text = this.getAttachedShaders(x).map((s) => this.getShaderSource(s)), name = /SHADER_NAME (.+)/.exec(text.join('\n'))?.[1] ?? '?'
    window.cost.push([name, Math.round(performance.now() - t), Math.round(text.reduce((n, s) => n + s.length, 0) / 1024)])
  }
})
await p.goto(`http://127.0.0.1:${srv.address().port}/?debug=1`); await p.evaluate(() => window.__pid.ready)
const menu = await p.evaluate(() => window.cost.length)
await p.waitForTimeout(15000)
const all = await p.evaluate(() => window.cost)
console.log(`${menu} before the menu, ${all.length} after it; ${all.slice(0, menu).reduce((s, x) => s + x[1], 0)} ms before, ${all.reduce((s, x) => s + x[1], 0)} ms in all`)
for (const [n, ms, kb] of [...all].sort((a, b) => b[1] - a[1])) console.log(String(ms).padStart(5), 'ms', String(kb).padStart(3), 'KB', n)
await b.close(); srv.close()
