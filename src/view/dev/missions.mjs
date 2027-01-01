// All missions as the player sees them on a phone: missions.mjs [numbers, as 1,4,6] [seed]
// Of each: the start, an armed man from near (and a piece of the picture around him), the widest usual view; at night with all three cameras.
import { chromium } from 'playwright-core'
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
const srv = http.createServer((q, s) => { const p = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); s.end(e ? '' : d) }) }).listen(0, '127.0.0.1')
await new Promise((r) => (srv.listening ? r() : srv.once('listening', r)))
const numbers = (process.argv[2] || '1,2,3,4,5,6').split(',').map(Number), seed = Number(process.argv[3] || 7)
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] })
const p = await b.newPage({ viewport: { width: 402, height: 714 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 })
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('console:', m.text().slice(0, 300)) }); p.on('pageerror', (e) => console.log('error:', e.message.slice(0, 300)))
await p.goto(`http://127.0.0.1:${srv.address().port}/?debug=1&quick&quality=low`); await p.evaluate(() => window.__pid.ready)
// as many dots as a fast phone draws, however slow this machine is
await p.evaluate(() => window.__pid.view.fix(2.05)); await p.waitForTimeout(5000)
const shot = async (name, clip) => { await p.screenshot({ path: `${process.env.OUT}/${name}.jpg`, type: 'jpeg', quality: 92, ...(clip ? { clip } : {}) }) }
/** puts an armed man into the middle who can be seen from there, from the side where he is seen best; where he is on the screen now */
const near = (short, turn) => p.evaluate(([short, turn]) => {
  const g = window.__pid, sim = g.game.sim, { world } = sim.town, { drone } = sim, far = drone.range, down = Math.asin(Math.max(-1, Math.min(1, (drone.position[1] - drone.target[1]) / far))), fov = (2 * Math.atan(Math.tan((short * Math.PI) / 360) * (innerHeight / innerWidth)) * 180) / Math.PI
  const men = g.find('armed'); let best = null
  for (const [i, m] of men.entries()) for (let k = 0; k < 24; k++) {
    const a = ((k + turn) / 24) * 2 * Math.PI, c = [m.x - Math.sin(a) * Math.cos(down) * far, m.y + Math.sin(down) * far, m.z - Math.cos(a) * Math.cos(down) * far]
    if (!world.between(m.x, m.y + 1, m.z, ...c, true) && !world.between(m.x, m.y + 0.3, m.z, ...c, true)) { const score = i * 100 + k; if (!best || score < best.score) best = { score, m, a } }
  }
  if (!best) return null
  g.look({ x: best.m.x, z: best.m.z, azimuth: best.a, fov }); return { id: best.m.id, azimuth: Math.round((best.a * 180) / Math.PI), fov: +fov.toFixed(2), far: Math.round(far), down: Math.round((down * 180) / Math.PI) }
}, [short, turn])
const where = (id) => p.evaluate((id) => { const g = window.__pid, m = g.find('armed').find((q) => q.id === id), c = g.view.camera; if (!m) return null; const v = c.position.clone().set(m.x, m.y + 0.9, m.z).project(c); return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (0.5 - v.y * 0.5) * innerHeight } }, id)
const light = () => p.evaluate(() => { const l = window.__pid.view.light0(), s = window.__pid.stats(); return `stops ${l.stops?.toFixed(2)} black ${l.black} heat ${l.heat.map((h) => h?.toFixed(1))} ${s.triangles} triangles ${s.width} x ${s.height}` })
const mode = async (m) => { await p.evaluate((m) => window.__pid.look({ mode: m }), m); await p.waitForTimeout(900) }
for (const n of numbers) {
  await p.evaluate(([n, seed]) => window.__pid.start(n, seed), [n, seed]); await p.waitForTimeout(3500)
  const cameras = n === 4 ? ['whot', 'bhot', 'day'] : ['day']
  await shot(`${n}_start`); console.log(n, 'start', await light())
  const man = await near(0.95, n * 5)
  await p.waitForTimeout(700)
  for (const c of cameras) {
    await mode(c); await shot(`${n}_near_${c}`)
    const at = man && await where(man.id)
    if (at) await shot(`${n}_man_${c}`, { x: Math.max(0, Math.min(402 - 170, at.x - 85)), y: Math.max(0, Math.min(714 - 170, at.y - 85)), width: 170, height: 170 })
    console.log(n, 'near', c, JSON.stringify(man), JSON.stringify(at), await light())
  }
  await p.evaluate(() => window.__pid.look({ x: 40, z: 20, fov: 14 })); await p.waitForTimeout(1200)
  for (const c of cameras) { await mode(c); await shot(`${n}_far_${c}`); console.log(n, 'far', c, await light()) }
}
await b.close(); srv.close()
