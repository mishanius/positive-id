// The chase as the phone draws it, stepped by hand, thirty pictures a second: chase.mjs [level=3] [seed=7] [fov=3.3] [mode=day] [hit]
// Follows the man from his door, then his car; keeps a picture when he brakes, when he throws the car round a corner, and every five seconds. With `hit` he is fired at, and the moments of the hit are kept.
import { chromium } from 'playwright-core'
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const args = process.argv.slice(2), opt = (k, d) => args.find((a) => a.startsWith(k + '='))?.slice(k.length + 1) ?? d
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
const srv = http.createServer((q, s) => { const p = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); s.end(e ? '' : d) }) }).listen(0, '127.0.0.1')
await new Promise((r) => (srv.listening ? r() : srv.once('listening', r)))
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] }), fov = +opt('fov', 3.3), mode = opt('mode', 'day')
const p = await b.newPage({ viewport: { width: 402, height: 714 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 })
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('console:', m.text().slice(0, 300)) }); p.on('pageerror', (e) => console.log('error:', e.message.slice(0, 300)))
await p.goto(`http://127.0.0.1:${srv.address().port}/?debug=1&quick&quality=low`); await p.evaluate(() => window.__pid.ready); await p.waitForTimeout(6000)
await p.evaluate(([level, seed, fov, mode]) => {
  document.head.insertAdjacentHTML('beforeend', '<style>body>*:not(canvas){display:none!important}</style>')
  const g = window.__pid; g.view.fix(2.05); g.start(level, seed); g.freeze(); g.look({ mode }); g.game.seconds = Math.max(g.game.seconds, 121); g.step(1)
  /** n pictures with the eye on him */
  window.go = async (n) => { for (let i = 0; i < n; i++) { g.step(1 / 30); const c = g.game.sim.chase; if (c) { const o = c.stage === 'drives' || c.stage === 'over' ? c.car : c.man.visible ? c.man : { x: c.door[0], z: c.door[2] }; g.look({ x: o.x, z: o.z, fov, range: 2100 }) } g.view.pace.forget(); await g.picture() } const c = g.game.sim.chase; return c ? { stage: c.stage, speed: +c.car.speed.toFixed(1), braking: c.car.braking, marks: g.view.tracks.counts()[0], patches: g.view.tracks.counts()[1], phase: g.state().chase?.phase, cleared: c.cleared } : null }
}, [+opt('level', 3), +opt('seed', 7), fov, mode])
const shot = async (name) => { await p.screenshot({ path: `${process.env.OUT}/${name}.jpg`, type: 'jpeg', quality: 93 }) }, go = (n) => p.evaluate((n) => window.go(n), n)
let s = null, marks = 0, kept = 0, t = 0
// until he sits in his car nothing has to be drawn
for (; t < 120 && s?.stage !== 'drives'; t++) { await p.evaluate(() => window.__pid.step(0.5)); s = await go(1) }
console.log('he drives', JSON.stringify(s)); await go(20); await shot('leaves'); await p.evaluate(() => { window.home = [...window.__pid.game.sim.chase.door] })
for (let i = 0; i < 150 && kept < 8; i++) {
  s = await go(6)
  if (s.marks > marks + 6 || (s.braking && i % 20 === 0)) { kept++; await shot(`slip${kept}`); console.log(`slip${kept}`, i / 5, 's', JSON.stringify(s)) } else if (i % 50 === 49) { await shot(`drive${(i + 1) / 50}`); console.log('drives', JSON.stringify(s)) }
  marks = s.marks
}
if (args.includes('hit')) {
  for (let i = 0; i < 60 && !s?.cleared; i++) s = await go(30)
  await p.evaluate(() => { const g = window.__pid; g.lock(); g.step(0.5) }); await go(20); await p.evaluate(() => window.__pid.fire())
  for (let i = 0; i < 900 && !(await p.evaluate(() => window.__pid.view.effects.since < 1)); i++) s = await go(1)
  console.log('hit', JSON.stringify(s))
  let before = 0; for (const at of [1, 3, 6, 12, 20, 36, 60, 110, 200, 330]) { await go(at - before); before = at; await shot(`hit${String(at).padStart(3, '0')}`) }
}
await b.close(); srv.close()
