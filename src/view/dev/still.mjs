// Takes the still picture that stands behind the menu until the live one is there: the opening view of the real game, without words and buttons,
// upright and sideways: still.mjs [hour]. The view is the fixed first one of the menu: over the beach towards the sea. Run it again when the opening view, its hour, the houses or the light change. Then tools make up.webp and side.webp of it.
import { chromium } from 'playwright-core'
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }
const srv = http.createServer((q, s) => { const p = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); s.end(e ? '' : d) }) }).listen(0, '127.0.0.1')
await new Promise((r) => srv.once('listening', r))
const hour = process.argv[2] ?? 'morning', look = { x: -330, z: -150, azimuth: -Math.PI / 2, depression: (44 * Math.PI) / 180, range: 2080, timeOfDay: hour, mode: 'day' }
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] })
for (const [name, width, height] of [['up', 390, 844], ['side', 844, 390]]) {
  const p = await b.newPage({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
  p.on('pageerror', (e) => console.log('error:', e.message.slice(0, 300)))
  await p.goto(`http://127.0.0.1:${srv.address().port}/?debug=1`)
  await p.evaluate(([look, tall]) => window.__pid.ready.then(() => { const g = window.__pid; g.freeze(); g.step(0.02); g.look({ ...look, fov: tall ? 17.2 : 8 }); g.view.without = 'grain'; g.view.fullSize(true) }), [look, height > width])
  // the clock stands, the picture is drawn on until the ground, the shaders and the brightness have settled
  await p.waitForTimeout(9000)
  for (let i = 0; i < 6; i++) await p.evaluate(() => window.__pid.picture())
  await p.addStyleTag({ content: 'body > *:not(canvas) { display: none !important } canvas { visibility: visible !important; opacity: 1 !important }' })
  await p.screenshot({ path: `${process.env.OUT}/${name}.png` })
  console.log(name, JSON.stringify(await p.evaluate(() => { const s = window.__pid.state(); return { fov: s.fov, sight: s.sight, drawn: Object.fromEntries(window.__pid.view.drawn ?? []), stats: window.__pid.stats() } })).slice(0, 1500))
  await p.close()
}
await b.close(); srv.close()
