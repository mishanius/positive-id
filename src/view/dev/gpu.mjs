// Milliseconds of the chip for each step of a picture on a phone page, asked from the chip itself: gpu.mjs [level=1] [dots=2.05]
// A wide view, a street and men from near; twelve pictures each, the middle value of every step.
import { chromium } from 'playwright-core'
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const opt = (k, d) => process.argv.slice(2).find((a) => a.startsWith(k + '='))?.slice(k.length + 1) ?? d
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }
const srv = http.createServer((q, s) => { const p = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); s.end(e ? '' : d) }) }).listen(0, '127.0.0.1')
await new Promise((r) => (srv.listening ? r() : srv.once('listening', r)))
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] })
const p = await b.newPage({ viewport: { width: 402, height: 714 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 })
p.on('pageerror', (e) => console.log('error:', e.message.slice(0, 300)))
await p.goto(`http://127.0.0.1:${srv.address().port}/?debug=1&quick&quality=low`); await p.evaluate(() => window.__pid.ready); await p.waitForTimeout(14000)
console.log(await p.evaluate(([level, dots]) => {
  const g = window.__pid, v = g.view, r = v.renderer, gl = r.getContext(), t = gl.getExtension('EXT_disjoint_timer_query_webgl2'), info = gl.getExtension('WEBGL_debug_renderer_info')
  g.start(level, 7); g.freeze(); v.fix(dots)
  const open = [], render = r.render.bind(r); window.times = {}
  r.render = (scene, camera) => {
    const into = r.getRenderTarget(), m = scene.children.length === 1 && scene.children[0].material?.name, name = m || (into?.width === 2048 ? 'shadow map' : 'the city')
    if (!window.measuring || !t) return render(scene, camera)
    const q = gl.createQuery(); gl.beginQuery(t.TIME_ELAPSED_EXT, q); render(scene, camera); r.setRenderTarget(null); r.setRenderTarget(into); gl.endQuery(t.TIME_ELAPSED_EXT); open.push([name, q])
  }
  window.read = async () => { const sum = {}; for (const [n, q] of open.splice(0)) { for (let i = 0; i < 400 && !gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE); i++) await new Promise((done) => setTimeout(done, 5)); sum[n] = (sum[n] ?? 0) + gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; gl.deleteQuery(q) } return sum }
  return `${info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown chip'}, timer ${!!t}`
}, [+opt('level', 1), +opt('dots', 2.05)]))
for (const [name, look] of [['wide', { x: 0, z: 0, fov: 24.6, range: 2000, depression: 0.75, azimuth: 3.6 }], ['street', { x: 4, z: 14, fov: 4, range: 2000, depression: 0.75, azimuth: 3.6 }], ['near', { x: 4, z: 14, fov: 0.9, range: 2000, depression: 0.75, azimuth: 3.6 }]]) {
  await p.evaluate((o) => window.__pid.look(o), look)
  await p.evaluate(async () => { window.measuring = false; for (let i = 0; i < 40; i++) { window.__pid.view.pace.forget(); await window.__pid.picture() } })
  const all = []
  for (let k = 0; k < 12; k++) all.push(await p.evaluate(async () => { window.measuring = true; window.__pid.view.pace.forget(); await window.__pid.picture(); window.measuring = false; return window.read() }))
  const middle = (n) => { const q = all.map((a) => a[n] ?? 0).sort((x, y) => x - y); return q[6] }, names = [...new Set(all.flatMap((a) => Object.keys(a)))].map((n) => [n, middle(n)]).sort((x, y) => y[1] - x[1])
  console.log(name.padEnd(7), 'all', names.reduce((s, [, m]) => s + m, 0).toFixed(1), 'ms:', names.map(([n, m]) => `${n} ${m.toFixed(2)}`).join(', '), JSON.stringify(await p.evaluate(() => { const s = window.__pid.stats(); return [s.width, s.drawCalls, s.triangles] })))
}
await b.close(); srv.close()
