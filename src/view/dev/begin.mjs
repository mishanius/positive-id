// Does a level begin as bright as it settles? begin.mjs [levels=1,4,5,13,17], each reached from the one before, the last one also from itself.
// First with the clock running, then with it standing still, as the still pictures are made. For every moment: brightness of the middle of the picture (0..255), and what the camera has settled on.
// Ends with an error when a level whose clock stands still begins more than a tenth off. With the clock running the camera comes closer by itself, and what it sees then may be brighter or darker. Run it after every change of the cameras, of calm.ts or of the ground.
import { chromium } from 'playwright-core'
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const levels = (process.argv[2] || '1,4,5,13,17').split(',').map(Number)
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }
const srv = http.createServer((q, s) => { const p = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); s.end(e ? '' : d) }) }).listen(0, '127.0.0.1')
await new Promise((r) => (srv.listening ? r() : srv.once('listening', r)))
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] })
const p = await b.newPage({ viewport: { width: 402, height: 714 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 })
p.on('pageerror', (e) => console.log('error:', e.message.slice(0, 300)))
await p.goto(`http://127.0.0.1:${srv.address().port}/?debug=1&quick&quality=low`); await p.evaluate(() => window.__pid.ready)
await p.waitForFunction(() => window.__pid.view.complete, null, { timeout: 60000 }); await p.waitForTimeout(4000)
// with its own size the picture never gets simpler, however slow this machine is
await p.evaluate(() => {
  window.__pid.view.fix(2); const small = Object.assign(document.createElement('canvas'), { width: 48, height: 84 }), g = small.getContext('2d', { willReadFrequently: true })
  // only in the same moment in which a picture was drawn is it still there to be read
  window.middle = () => {
    const { view } = window.__pid, l = view.light0(); g.drawImage(view.renderer.domElement, 0, 0, 48, 84); const d = g.getImageData(12, 21, 24, 42).data; let sum = 0
    for (let i = 0; i < d.length; i += 4) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
    return [sum / (d.length / 4), window.__pid.state().mode === 'day' ? `${l.stops.toFixed(2)} stops` : `${l.heat.map((t) => t.toFixed(1)).join(' to ')} degrees`]
  }
})
let bad = 0
const say = (name, list) => { const off = list[0][1] / list.at(-1)[1] - 1, far = /still/.test(name) && Math.abs(off) > 0.1; if (far) bad++; console.log(name.padEnd(28), list.map(([t, light, by]) => `${t}: ${light.toFixed(0)} (${by})`).join(', '), ` the first is ${(100 * off).toFixed(0)} percent off the last${far ? ', TOO MUCH' : ''}`) }
for (const level of [...levels, levels.at(-1)]) {
  say(`level ${level}, running`, await p.evaluate((level) => new Promise((end) => {
    const g = window.__pid, { view } = g, times = [0, 0.5, 1.5, 3.5, 7], list = []; let n = view.frame, from = 0; g.start(level, level)
    const look = (now) => {
      if (view.frame !== n) { n = view.frame; from ||= now; if (now - from >= times[0] * 1000) list.push([`${times.shift()} s`, ...window.middle()]) }
      times.length ? requestAnimationFrame(look) : end(list)
    }
    requestAnimationFrame(look)
  }), level))
}
await p.evaluate(() => window.__pid.freeze())
for (const level of [...levels, levels.at(-1)]) {
  say(`level ${level}, standing still`, await p.evaluate(async (level) => {
    const g = window.__pid, list = []; g.start(level, level)
    for (let i = 1; i <= 30; i++) { await g.picture(); if ([1, 2, 5, 15, 30].includes(i)) list.push([`picture ${i}`, ...window.middle()]) }
    return list
  }, level))
}
await b.close(); srv.close(); process.exit(bad ? 1 : 0)
