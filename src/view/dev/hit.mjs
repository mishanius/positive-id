// The first seconds of a hit in the running game on a phone page: hit.mjs [fov=3.3] [quality=low] [dots=2.05] [without=calm]. With `dots` so many for a point, however slow the machine is. Locks on an armed man, fires, and keeps the real pictures at the moments
// below. Prints at which moments after the impact a picture was drawn at all: so it shows whether flash and ring were seen or lost in a pause.
import { chromium } from 'playwright-core'
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const opt = (k, d) => process.argv.slice(2).find((a) => a.startsWith(k + '='))?.slice(k.length + 1) ?? d, WANTED = [0, 0.03, 0.08, 0.18, 0.35, 0.6, 1, 1.6, 2.6, 4, 7]
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }
const srv = http.createServer((q, s) => { const p = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); s.end(e ? '' : d) }) }).listen(0, '127.0.0.1')
await new Promise((r) => (srv.listening ? r() : srv.once('listening', r)))
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] })
const p = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 })
p.on('console', (m) => { if (/error|warning/.test(m.type())) console.log(m.type(), m.text().slice(0, 300)) }); p.on('pageerror', (e) => console.log('error:', e.message.slice(0, 300)))
await p.goto(`http://127.0.0.1:${srv.address().port}/?debug=1&quick&quality=${opt('quality', 'low')}`); await p.evaluate(() => window.__pid.ready); await p.waitForTimeout(12000)
await p.evaluate(([fov, wanted, dots, without]) => {
  const g = window.__pid, v = g.view, draw = v.draw.bind(v), canvas = document.querySelector('canvas')
  if (+dots) v.fix(+dots); v.without = without
  g.start(1, 1); window.kept = []; window.drawn = []; let next = 0
  // in the same breath as the drawing, or the picture is gone from the canvas
  v.draw = (...a) => { const t = performance.now(); draw(...a); const s = v.effects.since; if (s < 20) { window.drawn.push([+s.toFixed(3), Math.round(performance.now() - t)]); if (next < wanted.length && s >= wanted[next]) { window.kept.push([s, canvas.toDataURL('image/png')]); while (next < wanted.length && s >= wanted[next]) next++ } } }
  for (let az = 0; az < 360; az += 30) { const t = g.find('armed')[0]; g.look({ x: t.x, z: t.z, azimuth: (az * Math.PI) / 180, depression: 0.8, fov: +fov }); g.lock(); g.step(0.4); if (g.state().lock.state === 'locked') break }
  g.fire()
}, [opt('fov', '3.3'), WANTED, opt('dots', '0'), opt('without', '')])
await p.waitForFunction((n) => window.kept.length >= n, WANTED.length - 3, { timeout: 60000 }).catch(() => console.log('no hit seen', ''))
await p.waitForTimeout(6000)
const { kept, drawn, state } = await p.evaluate(() => ({ kept: window.kept, drawn: window.drawn, state: window.__pid.state().armed }))
kept.forEach(([s, url]) => fs.writeFileSync(`${process.env.OUT}/t${s.toFixed(2)}.png`, Buffer.from(url.split(',')[1], 'base64')))
console.log('pictures after the impact (second, milliseconds of work):', drawn.slice(0, 30).map(([s, ms]) => `${s} ${ms}`).join(' | ')); console.log('kept:', kept.map(([s]) => s.toFixed(2)).join(' '), 'armed', JSON.stringify(state))
await b.close(); srv.close()
