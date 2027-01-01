// Pictures of the test page on the box: shots.mjs WIDTH HEIGHT SCALE QUERY name=key:value,key:value ...
import { chromium } from 'playwright-core'
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const [w, h, scale, query, ...shots] = process.argv.slice(2)
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' }
const srv = http.createServer((q, s) => {
  // pictures that the page sends itself
  if (q.method === 'POST') { const parts = []; q.on('data', (d) => parts.push(d)).on('end', () => { fs.writeFileSync(`${process.env.OUT}/${path.basename(q.url)}.png`, Buffer.concat(parts)); s.end() }); return }
  const p = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); s.end(e ? '' : d) }) }).listen(0)
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] })
const p = await (await b.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: +scale })).newPage()
p.on('console', (m) => console.log('console:', m.text().slice(0, 1500))); p.on('pageerror', (e) => console.log('error:', e.message.slice(0, 1500)))
// ?mem: a counter of the chip's memory, if one lies beside the page
if (query.includes('mem')) await p.addInitScript({ path: path.join(process.env.DIST, 'gpumem.js') }).catch(() => {})
const t = Date.now()
await p.goto(`http://127.0.0.1:${srv.address().port}/?${query}`)
console.log('loaded', ((await p.waitForFunction(() => window.result, null, { timeout: 100000 }), Date.now() - t) / 1000).toFixed(1), JSON.stringify(await p.evaluate(() => window.result)))
for (const s of shots) {
  if (s === 'builds') { console.log('BUILDS', JSON.stringify(await p.evaluate(() => window.builds()), null, 1)); continue }
  // the small picture of the ground (tools/city/over.py)
  if (s === 'over') { await p.evaluate(() => window.shot({ fov: 20 })); fs.writeFileSync(`${process.env.OUT}/over.rgba`, Buffer.from(await p.evaluate(() => window.over(1024)), 'base64')); continue }
  const at = s.indexOf('='), name = s.slice(0, at), o = Object.fromEntries(s.slice(at + 1).split(',').filter(Boolean).map((k) => { const [a, v] = k.split(':'); return [a, isNaN(+v) ? v : +v] }))
  // ground from straight above: name=plan:1,x:..,z:..,half:..,px:..
  if (o.plan) { await p.evaluate(() => window.shot({ fov: 20 })); console.log(name, 'plan', await p.evaluate(([o, to]) => window.plan(o.x, o.z, o.half, o.px ?? 1000, to), [o, `/${name}`])); continue }
  const r = await p.evaluate((o) => { return (o.bench ? window.bench(o) : o.heavy ? window.heavy(o) : window.shot(o)).catch((e) => String(e.stack)) }, o)
  console.log(name, JSON.stringify(r).slice(0, 6000))
  if (query.includes('mem')) console.log('   memory', JSON.stringify(await p.evaluate(() => ({ chip: window.__gpu?.total(), peak: Math.round((window.__gpu?.peak ?? 0) / 1e5) / 10, script: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1e6), largest: window.__gpu?.top(14) }))))
  await p.screenshot({ path: `${process.env.OUT}/${name}.png` })
}
await b.close(); srv.close()
