// Do people, cars and smoke leave something behind when pictures are added up (calm.ts)? ghost.mjs
// The game is stepped by hand, 30 pictures a second. Then the clock stands, and after 24 more pictures of the same moment the picture is what it should be: what differs is a trail.
import { chromium } from 'playwright-core'
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }
const srv = http.createServer((q, s) => { const p = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); s.end(e ? '' : d) }) }).listen(0, '127.0.0.1')
await new Promise((r) => (srv.listening ? r() : srv.once('listening', r)))
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] })
const p = await b.newPage({ viewport: { width: 402, height: 714 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 })
p.on('pageerror', (e) => console.log('error:', e.message.slice(0, 300)))
await p.goto(`http://127.0.0.1:${srv.address().port}/?debug=1&quick&quality=low`); await p.evaluate(() => window.__pid.ready); await p.waitForTimeout(6000)
await p.evaluate(() => { document.head.insertAdjacentHTML('beforeend', '<style>body>*:not(canvas){display:none!important}</style>'); const g = window.__pid; g.freeze(); g.view.fix(2.05); g.view.without = 'grain' })
const film = async (name, n, moving, mode = 'day') => {
  await p.evaluate(async ([n, moving, mode]) => { const g = window.__pid, v = g.view; g.game.setMode(mode); for (let i = 0; i < n; i++) { if (moving) g.step(1 / 30); v.pace.forget(); await g.picture() } }, [n, moving, mode])
  await p.screenshot({ path: `${process.env.OUT}/${name}.png` })
}
for (const [name, mission, view, mode] of [['walk', 2, 'close', 'day'], ['cars', 2, 'wide', 'day'], ['hot', 4, 'close', 'whot']]) {
  await p.evaluate(([mission, view]) => {
    const g = window.__pid; g.start(mission, 7); g.step(4)
    const sim = g.game.sim, { world } = sim.town, { drone } = sim, far = drone.range, down = 0.77
    if (view === 'wide') return g.look({ x: 0, z: 0, fov: 12 })
    for (const m of g.find('armed')) for (let k = 0; k < 24; k++) { const a = (k / 12) * Math.PI, c = [m.x - Math.sin(a) * Math.cos(down) * far, m.y + Math.sin(down) * far, m.z - Math.cos(a) * Math.cos(down) * far]; if (!world.between(m.x, m.y + 0.3, m.z, ...c, true)) return g.look({ x: m.x, z: m.z, azimuth: a, depression: down, fov: 1.7 }) }
  }, [mission, view])
  await film(`${name}_moving`, 40, true, mode); await film(`${name}_settled`, 24, false, mode)
  await p.evaluate(() => { window.__pid.view.without = 'grain calm' }); await film(`${name}_plain`, 2, false, mode); await p.evaluate(() => { window.__pid.view.without = 'grain' })
  // where a trail would lie: dots along the way of everything that walks or drives, from 14 metres behind it to 14 before it (people a tenth of that)
  const ways = await p.evaluate(() => {
    const g = window.__pid, { traffic, crowd } = g.game.sim, c = g.view.camera, v = c.position.clone(), at = (x, y, z) => { v.set(x, y, z).project(c); return [Math.round((v.x * 0.5 + 0.5) * 1206), Math.round((0.5 - v.y * 0.5) * 2142)] }, out = []
    const way = (kind, o, long) => { const line = []; for (let s = -14; s <= 14; s++) line.push(at(o.x + Math.sin(o.heading) * s * long, o.y + 0.05, o.z + Math.cos(o.heading) * s * long)); const m = line[14]; if (m[0] > 60 && m[0] < 1146 && m[1] > 60 && m[1] < 2082) out.push({ kind, speed: o.speed, line }) }
    for (const t of traffic.cars) if (t.speed > 3) way('car', t, 1)
    for (const m of crowd.list) if (m.visible && m.alive && m.speed > 0.6) way('man', m, 0.1)
    return out
  })
  fs.writeFileSync(`${process.env.OUT}/${name}.json`, JSON.stringify(ways)); console.log(name, ways.length, 'on their way')
}
await b.close(); srv.close()
