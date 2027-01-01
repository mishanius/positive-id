// Is a man who can be seen after the rules of the game also seen in the picture? seen.mjs [missions] [seed] [mode=day]
// Every armed man of every mission, from a side from which the game says that nothing stands before him: one picture with people and one without, both of the same moment.
import { chromium } from 'playwright-core'
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
const srv = http.createServer((q, s) => { const p = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); s.end(e ? '' : d) }) }).listen(0, '127.0.0.1')
await new Promise((r) => (srv.listening ? r() : srv.once('listening', r)))
const numbers = (process.argv[2] || '1,2,3,4,5,6').split(',').map(Number), seed = Number(process.argv[3] || 7), mode = process.argv[4] || 'day'
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] })
const p = await b.newPage({ viewport: { width: 402, height: 714 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 })
p.on('pageerror', (e) => console.log('error:', e.message.slice(0, 300)))
await p.goto(`http://127.0.0.1:${srv.address().port}/?debug=1&quick&quality=low`); await p.evaluate(() => window.__pid.ready)
await p.evaluate(() => { document.head.insertAdjacentHTML('beforeend', '<style>body>*:not(canvas){display:none!important}</style>'); window.__pid.view.fix(2.05) }); await p.waitForTimeout(5000)
await p.evaluate(() => window.__pid.freeze())
const pictures = async (n) => { for (let i = 0; i < n; i++) await p.evaluate(() => window.__pid.picture()) }
for (const n of numbers) {
  const ids = await p.evaluate(([n, seed]) => { const g = window.__pid; g.start(n, seed); g.step(4); return g.find('armed').map((m) => m.id) }, [n, seed])
  for (const id of ids) {
    const at = await p.evaluate(([id, mode]) => {
      const g = window.__pid, sim = g.game.sim, { world } = sim.town, { drone } = sim, far = 2000, down = 0.77, m = g.find('armed').find((q) => q.id === id); if (!m) return null
      const sides = []
      for (let k = 0; k < 36; k++) { const a = (k / 36) * 2 * Math.PI, c = [m.x - Math.sin(a) * Math.cos(down) * far, m.y + Math.sin(down) * far, m.z - Math.cos(a) * Math.cos(down) * far]; if (!world.between(m.x, m.y + 1, m.z, ...c, true) && !world.between(m.x, m.y + 0.3, m.z, ...c, true)) sides.push(k) }
      if (!sides.length) return { x: m.x, z: m.z, free: 0 }
      const k = sides[Math.floor(sides.length / 2)]; g.look({ x: m.x, z: m.z, azimuth: (k / 36) * 2 * Math.PI, depression: down, range: far, fov: 1.69, mode })
      return { x: +m.x.toFixed(1), y: +m.y.toFixed(2), z: +m.z.toFixed(1), free: sides.length, side: k * 10 }
    }, [id, mode])
    if (!at?.free) { console.log(n, id, JSON.stringify(at), 'hidden from every side'); continue }
    await pictures(6); const clip = { x: 161, y: 317, width: 80, height: 80 }
    await p.screenshot({ path: `${process.env.OUT}/${n}_${id}_with.png`, clip })
    const meshes = await p.evaluate(() => { let n = 0; window.__pid.view.scene.traverse((o) => { if (o.material?.name === 'people') { o.material.visible = false; n++ } }); return n })
    await pictures(1); await p.screenshot({ path: `${process.env.OUT}/${n}_${id}_without.png`, clip })
    await p.evaluate(() => window.__pid.view.scene.traverse((o) => { if (o.material?.name === 'people') o.material.visible = true }))
    const mid = await p.evaluate((id) => { const g = window.__pid, m = g.find('armed').find((q) => q.id === id), c = g.view.camera, v = c.position.clone().set(m.x, m.y + 0.9, m.z).project(c); return [(v.x * 0.5 + 0.5) * innerWidth, (0.5 - v.y * 0.5) * innerHeight].map((q) => +q.toFixed(1)) }, id)
    console.log(n, id, JSON.stringify(at), 'on the screen', JSON.stringify(mid), 'meshes', meshes)
  }
}
await b.close(); srv.close()
