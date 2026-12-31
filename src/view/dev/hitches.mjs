// Plays a minute on a phone screen and tells where the picture stood still: the longest pauses between two pictures at a start, a change of camera and a hit.
import { chromium } from 'playwright-core'
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }
const srv = http.createServer((q, s) => { const p = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); s.end(e ? '' : d) }) }).listen(0, '127.0.0.1')
await new Promise((r) => srv.once('listening', r))
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] })
const p = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 })
p.on('console', (m) => { if (m.type() !== 'log') console.log('console:', m.text().slice(0, 400)) }); p.on('pageerror', (e) => console.log('error:', e.message.slice(0, 400)))
await p.addInitScript(() => {
  let last = performance.now()
  window.gaps = []; window.linked = []
  const f = () => { const n = performance.now(); window.gaps.push([n, n - last]); last = n; requestAnimationFrame(f) }
  requestAnimationFrame(f)
  const link = WebGL2RenderingContext.prototype.linkProgram
  WebGL2RenderingContext.prototype.linkProgram = function (x) { window.linked.push(performance.now()); return link.call(this, x) }
})
const t0 = Date.now()
const quality = process.argv[3] ?? (['low', 'medium', 'high', 'safe'].includes(process.argv[2]) ? process.argv[2] : '')
await p.goto(`http://127.0.0.1:${srv.address().port}/?debug=1${quality ? `&quality=${quality}` : ''}`); await p.evaluate(() => window.__pid.ready)
console.log('ready after', ((Date.now() - t0) / 1000).toFixed(1), 's')
const load = async (what) => console.log(what, JSON.stringify(await p.evaluate(() => {
  const per = {}; for (const t of window.linked) { const k = window.gaps.findIndex(([n]) => n > t); per[k] = (per[k] ?? 0) + 1 }
  return { programs: window.linked.length, 'most between two pictures': Math.max(0, ...Object.values(per)), 'longest pauses (ms, at ms)': window.gaps.map(([t, d]) => [Math.round(d), Math.round(t)]).sort((a, b) => b[0] - a[0]).slice(0, 8) }
})))
await load('loading')
// with `why` as an argument: what the processor did in that time, function by function (build without minify to read the names)
const why = process.argv[2] === 'why', cdp = await p.context().newCDPSession(p)
if (why) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }) }
const spent = ({ profile: { nodes, samples, timeDeltas } }) => {
  const by = new Map(nodes.map((n) => [n.id, n])), sum = new Map()
  samples.forEach((id, i) => { const c = by.get(id).callFrame, k = `${c.functionName || '?'}:${c.lineNumber}`; sum.set(k, (sum.get(k) ?? 0) + timeDeltas[i] / 1000) })
  return [...sum].filter(([k]) => !k.startsWith('(idle)')).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ')
}
const watch = async (name, act, ms) => {
  if (why) await cdp.send('Profiler.start')
  const from = await p.evaluate((act) => { const t = performance.now(); (0, eval)(act); return t }, act)
  await p.waitForTimeout(ms)
  if (why) console.log('  ms spent in', spent(await cdp.send('Profiler.stop')))
  const r = await p.evaluate((from) => { const g = window.gaps.filter(([t]) => t > from), s = window.__pid.stats(); window.gaps = []; return { pictures: g.length, longest: g.map(([t, d]) => [Math.round(d), Math.round(t - from)]).sort((a, b) => b[0] - a[0]).slice(0, 4), size: `${s.width} x ${s.height}`, fps: Math.round(s.fps) } }, from)
  console.log(name.padEnd(14), `${r.pictures} pictures, longest pauses (ms, at ms):`, JSON.stringify(r.longest), r.size, r.fps, 'a second')
}
await p.waitForTimeout(6000)
await load('six seconds of menu')
await p.evaluate(() => { window.gaps = [] })
await watch('menu', '0', 1500)
await watch('start', '__pid.start(1, 7)', 3000)
await watch('close', '{ const m = __pid.find("armed")[0]; __pid.look({ x: m.x, z: m.z, fov: 1.4 }) }', 2000)
await watch('closest', '__pid.look({ fov: 0.5 })', 1500)
await watch('wider again', '__pid.look({ fov: 4 })', 1500)
await watch('close again', '__pid.look({ fov: 1.4 })', 1000)
await watch('white hot', '__pid.look({ mode: "whot" })', 1200)
await watch('black hot', '__pid.look({ mode: "bhot" })', 1200)
await watch('day', '__pid.look({ mode: "day" })', 1200)
await watch('lock, fire', '__pid.lock(); __pid.step(0.4); __pid.fire()', 1500)
await watch('hit', '__pid.step(7)', 5000)
await watch('white hot', '__pid.look({ mode: "whot" })', 1200)
await watch('second hit', '{ const m = __pid.find("armed")[0]; if (m) { __pid.look({ x: m.x, z: m.z, fov: 1.4 }); __pid.step(0.1); __pid.lock(); __pid.step(0.4); __pid.fire(); __pid.step(8.5) } }', 4000)
// the phone is turned while the smoke still hangs in the street
await p.evaluate(() => document.fullscreenElement && document.exitFullscreen()); await p.setViewportSize({ width: 844, height: 390 }); await watch('turned', '0', 1500)
await watch('far and wide', '__pid.look({ fov: 20 })', 1500)
await p.screenshot({ path: `${process.env.OUT}/end.png` })
await b.close(); srv.close()
