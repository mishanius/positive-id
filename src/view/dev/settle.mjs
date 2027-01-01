// How long the picture takes to find its exposure when a mission begins, begins again, or the camera is put somewhere else at once: settle.mjs [pictures]
// For every case: the stops and the black level picture by picture, and after how many milliseconds they stay within a tenth of a stop of where they end.
import { chromium } from 'playwright-core'
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }
const srv = http.createServer((q, s) => { const p = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); s.end(e ? '' : d) }) }).listen(0, '127.0.0.1')
await new Promise((r) => (srv.listening ? r() : srv.once('listening', r)))
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] })
const p = await b.newPage({ viewport: { width: 402, height: 714 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 })
p.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text().slice(0, 300)) }); p.on('pageerror', (e) => console.log('error:', e.message.slice(0, 300)))
await p.goto(`http://127.0.0.1:${srv.address().port}/?debug=1&quick&quality=low`); await p.evaluate(() => window.__pid.ready); await p.waitForTimeout(6000)
await p.evaluate(() => { document.head.insertAdjacentHTML('beforeend', '<style>body>*:not(canvas){display:none!important}</style>') })
const run = async (name, act, shots = []) => {
  const began = Date.now(), done = p.evaluate((act) => new Promise((end) => {
    const from = performance.now(), list = []; let n = 0; (0, eval)(act)
    const look = () => { const v = window.__pid.view, t = performance.now() - from; if (v.frame !== n) { n = v.frame; const l = v.light0(); list.push([Math.round(t), l.stops, l.black, ...l.heat]) } if (t < 4500) requestAnimationFrame(look); else end(list) }
    requestAnimationFrame(look)
  }), act)
  for (const ms of shots) { await p.waitForTimeout(Math.max(0, ms - (Date.now() - began))); await p.screenshot({ path: `${process.env.OUT}/${name.replace(/\W+/g, '_')}_${ms}.jpg`, type: 'jpeg', quality: 90 }) }
  const list = await done, k = /thermal/.test(name) ? 4 : 1, end = list.at(-1)[k], close = k === 4 ? 0.7 : 0.1; let at = 0
  for (const l of list) if (l[k] === null || Math.abs(l[k] - end) > close) at = l[0]
  console.log(name.padEnd(34), `settled after ${String(at).padStart(4)} ms, ends at ${end.toFixed(2)}:`, list.filter((_, i) => i < 6 || i % 6 === 0).slice(0, 16).map((l) => `${l[0]}: ${l[k] === null ? '-' : l[k].toFixed(2)}${k === 1 && l[2] ? ` (${l[2]})` : ''}`).join(', '))
}
const pictures = process.argv.includes('pictures') ? [100, 300, 600, 2500] : []
await run('mission 1 from the menu', '__pid.start(1, 7)', pictures)
await run('mission 1 again', '__pid.start(1, 9)')
await run('far and wide, at once', '__pid.look({ x: 0, z: 0, fov: 30 })')
await run('close, at once', '{ const m = __pid.find("armed")[0]; __pid.look({ x: m.x, z: m.z, fov: 3 }) }')
await run('mission 2 from there', '__pid.start(2, 7)', pictures)
await run('mission 2, close at once', '__pid.start(2, 8); { const m = __pid.find("armed")[0]; __pid.look({ x: m.x, z: m.z, fov: 3 }) }')
await run('mission 3', '__pid.start(3, 7)', pictures)
await run('mission 5, dust', '__pid.start(5, 7)', pictures)
await run('menu', '__pid.game.menu()')
await run('mission 6 from the menu, dusk both', '__pid.start(6, 7)', pictures)
await run('mission 4, thermal', '__pid.start(4, 7)', pictures)
await run('mission 4 again, thermal', '__pid.start(4, 9)')
await run('far and wide, thermal', '__pid.look({ x: 0, z: 0, fov: 30 })')
await run('close, thermal', '{ const m = __pid.find("armed")[0]; __pid.look({ x: m.x, z: m.z, fov: 3 }) }')
await b.close(); srv.close()
