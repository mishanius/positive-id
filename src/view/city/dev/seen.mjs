// How well an armed man can be seen on roofs and in yards: seen.mjs '[["roof",x,y,z], ...]'  takes each place with him and without him, by day and by heat.
// Only the heat half can be trusted: since the game starts without a menu, a man who is moved while it is frozen is drawn at his new place by heat, but not by day.
import { chromium } from 'playwright-core'
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }
const srv = http.createServer((q, s) => { const p = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); s.end(e ? '' : d) }) }).listen(0, '127.0.0.1')
await new Promise((r) => (srv.listening ? r() : srv.once('listening', r)))
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] }), p = await (await b.newContext({ viewport: { width: 720, height: 480 } })).newPage(), D = Math.PI / 180
p.on('pageerror', (e) => console.log('error:', e.message.slice(0, 300)))
await p.goto(`http://127.0.0.1:${srv.address().port}/?debug=1&quick`); await p.evaluate(() => window.__pid.ready)
await p.evaluate(() => { const g = window.__pid; g.start(1, 7); g.step(2); g.freeze(); g.view.still = true; document.head.insertAdjacentHTML('beforeend', '<style>body>*:not(canvas){display:none!important}</style>') }); await p.waitForTimeout(5000)
const down = 45 * D, heading = 20 * D
for (const [k, [kind, x, y, z]] of JSON.parse(process.argv[2]).entries()) for (const mode of ['day', 'whot']) for (const there of [1, 0]) {
  const at = await p.evaluate(([x, y, z, there]) => { const { crowd } = window.__pid.game.sim, man = (window.man ??= crowd.list.find((q) => q.armed && q.alive)); for (const q of crowd.list) q.visible = false; Object.assign(man, { x, y, z, visible: !!there }); return [man.x, man.y, man.z, man.doing] }, [x, y, z, there])
  await p.evaluate((q) => window.__pid.look(q), { x: x + (Math.sin(heading) * y) / Math.tan(down), z: z - (Math.cos(heading) * y) / Math.tan(down), range: 1700, azimuth: 180 * D - heading, depression: down, fov: 1.1, timeOfDay: 'noon', mode })
  // by day the picture is smoothed over time: a man who has just been put somewhere appears only bit by bit
  await p.evaluate(async () => { for (let i = 0; i < 45; i++) await window.__pid.picture() })
  await p.screenshot({ path: `${process.env.OUT}/${k}_${mode}_${there}.png` }); if (there && mode === 'day') console.log(k, kind, JSON.stringify(at))
}
await b.close(); srv.close()
