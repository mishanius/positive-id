// How a phone gets from the open page to the first picture, and what each step costs: start.mjs [wait=300] [mbit=100] [air=N] [again] [why] [level=4]
// why: which functions keep the page busy until the start button works, alone and with all they call (build without minify to read the names)
// Runs with the built game and its pack. Prints when the start button works, every pause of the page over 50 ms with what went on in it, and for each shader when the
// chip got it, when it was done, and how long the page stood still for it.
import { chromium } from 'playwright-core'
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'
const args = process.argv.slice(2), opt = (k, d) => args.find((a) => a.startsWith(k + '='))?.slice(k.length + 1) ?? d
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' }, packed = new Map()
const srv = http.createServer((q, s) => {
  const p = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'))
  fs.readFile(p, (e, d) => {
    const zip = !e && !['.webp', '.png', '.mp3', '.woff2'].includes(path.extname(p)) && /gzip/.test(q.headers['accept-encoding'] ?? '')
    if (zip) { if (!packed.has(p)) packed.set(p, zlib.gzipSync(d, { level: 6 })); d = packed.get(p) }
    s.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(p)] || 'application/octet-stream', 'cache-control': 'max-age=600', ...(zip ? { 'content-encoding': 'gzip' } : {}) }); s.end(e ? '' : d)
  })
}).listen(0, '127.0.0.1')
await new Promise((r) => (srv.listening ? r() : srv.once('listening', r)))
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu', '--disable-gpu-shader-disk-cache'] })
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true })
// the game begins with the first level that is not won: level=4 begins at night, with the thermal camera
await ctx.addInitScript((level) => { if (level > 1) localStorage.setItem('pid.levels', JSON.stringify([0, ...Array(level - 1).fill(1)])) }, Number(opt('level', 1)))
await ctx.addInitScript(() => {
  const steps = (window.__steps = []), long = (window.__long = []), set = Storage.prototype.setItem; let last = ''
  Storage.prototype.setItem = function (k, v) { if (k === 'pid.run') { const s = JSON.parse(v).step; if (s !== last) { last = s; steps.push([Math.round(performance.now()), s]) } } return set.call(this, k, v) }
  new PerformanceObserver((l) => { for (const e of l.getEntries()) long.push([Math.round(e.startTime), Math.round(e.duration)]) }).observe({ entryTypes: ['longtask'] })
})
function busy({ nodes, samples, timeDeltas }) {
  const by = new Map(nodes.map((n) => [n.id, n])), up = new Map(), own = new Map(), all = new Map(), name = (n) => `${n.callFrame.functionName || '(no name)'}:${n.callFrame.lineNumber}`
  for (const n of nodes) for (const k of n.children ?? []) up.set(k, n.id)
  samples.forEach((id, i) => {
    const ms = timeDeltas[i] / 1000, seen = new Set(), n = by.get(id); own.set(name(n), (own.get(name(n)) ?? 0) + ms)
    for (let k = id; k !== undefined; k = up.get(k)) { const s = name(by.get(k)); if (!seen.has(s)) { seen.add(s); all.set(s, (all.get(s) ?? 0) + ms) } }
  })
  const top = (m, n) => [...m].filter(([k]) => !/^\((idle|root)\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ')
  console.log('  busy, alone (ms): ' + top(own, 25)); console.log('  busy, with what they call (ms): ' + top(all, 45))
}
async function visit(name) {
  const p = await ctx.newPage(), t0 = Date.now()
  p.on('console', (m) => { if (/error|warning/.test(m.type())) console.log(`  ${Date.now() - t0} ${m.type()}: ${m.text().slice(0, 400)}`) }); p.on('pageerror', (e) => console.log('  PAGE ERROR', e.message.slice(0, 400)))
  const c = await ctx.newCDPSession(p); await c.send('Network.enable'); await c.send('Network.emulateNetworkConditions', { offline: false, latency: +opt('wait', 300), downloadThroughput: +opt('mbit', 100) * 125000, uploadThroughput: 2e6 })
  const why = args.includes('why')
  if (why) { await c.send('Profiler.enable'); await c.send('Profiler.setSamplingInterval', { interval: 500 }); await c.send('Profiler.start') }
  await p.goto(`http://127.0.0.1:${srv.address().port}/?debug=1&quick${args.some((a) => a.startsWith('air=')) ? `&air=${opt('air')}` : ''}`, { waitUntil: 'commit' })
  const ready = await p.waitForFunction(() => window.__pid, null, { timeout: 40000 }).then(() => p.evaluate(() => Promise.race([window.__pid.ready.then(() => Math.round(performance.now())), new Promise((r) => setTimeout(() => r(0), 40000))]))).catch((e) => (console.log(e.message.split('\n')[0]), 0))
  if (why) busy((await c.send('Profiler.stop')).profile)
  const whole = ready ? await p.evaluate(() => Promise.race([new Promise((r) => { const look = () => (window.__pid.view.complete ? r(Math.round(performance.now())) : requestAnimationFrame(look)); look() }), new Promise((r) => setTimeout(() => r(0), 9000))])) : 0
  const at = await p.evaluate(() => { const v = window.__pid?.view; return v ? { ...v.building, log: undefined } : null })
  await p.waitForTimeout(ready ? 9000 : 0)
  const { steps, long, log, left } = await p.evaluate(() => ({ steps: window.__steps, long: window.__long, log: window.__pid?.view?.building.log ?? [], left: window.__pid?.view?.building.left ?? [] })), during = (t) => steps.filter(([s]) => s <= t).pop()?.[1] ?? ''
  console.log(`${name}: ${ready ? `start works after ${(ready / 1000).toFixed(1)} s, the picture is complete after ${(whole / 1000).toFixed(1)} s` : 'NEVER READY'} ${JSON.stringify(at)}, left at the end: ${left.length}`)
  console.log('  pauses: ' + long.filter(([t]) => !ready || t < ready + 9000).map(([t, d]) => `${t}: ${d} (${during(t + d)})`).join(' | '))
  console.log('  steps: ' + steps.map(([t, s]) => `${t} ${s}`).join(' | '))
  console.log('  shaders (name, handed out, done, page stood still):'); for (const l of log) console.log('   ' + l)
  await p.close()
}
await visit('first visit')
if (args.includes('again')) await visit('second visit')
await b.close(); srv.close()
