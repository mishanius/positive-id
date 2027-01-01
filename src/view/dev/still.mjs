/**
 * The still pictures that stand on the page until the living one is there: the first view of every level exactly as it begins, people included,
 * without words and buttons, upright and sideways. All of them in one run:
 *   DIST=<page made by npm run build> OUT=public/still CHROME=<browser> node still.mjs [light,rush]
 * Run it again before every release in which a level, the houses, the ground or the light have changed, and build once more after it.
 * It ends with an error when a level has no picture. tests/still.test.ts watches over their number and their weight.
 */
import { chromium } from 'playwright-core'
import fs from 'node:fs'; import http from 'node:http'; import path from 'node:path'
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp' }
/** bytes of a picture at most; and the shapes: a little longer than the screen of any phone, so that only its ends are cut off and the scale is always that of the living picture; at this weight more dots only bring more loss */
const LIMIT = 128 * 1024, SHAPES = [['up', 390, 900], ['side', 1040, 390]], DOTS = 1.5
const { DIST, OUT, CHROME } = process.env, only = process.argv[2] ? process.argv[2].split(',') : null
const server = http.createServer((q, s) => { const p = path.join(DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(p)] ?? 'application/octet-stream' }); s.end(e ? '' : d) }) }).listen(0, '127.0.0.1')
await new Promise((r) => server.once('listening', r))
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] })
const context = await browser.newContext({ viewport: { width: SHAPES[0][1], height: SHAPES[0][2] }, hasTouch: true, isMobile: true, deviceScaleFactor: DOTS }), page = await context.newPage(), desk = await context.newPage()
page.on('pageerror', (e) => console.log('error:', e.message.slice(0, 300)))
await page.bringToFront()
await page.goto(`http://127.0.0.1:${server.address().port}/?debug=1`)
await page.evaluate(() => window.__pid.ready)
// the whole city, its ground and all shaders: only once for all levels
await page.waitForFunction(() => window.__pid.view.complete, null, { timeout: 60000 }); await page.waitForTimeout(8000)
await page.addStyleTag({ content: 'body > *:not(canvas) { display: none !important } canvas { visibility: visible !important; opacity: 1 !important }' })
// the names of the levels stand in the page since the build
const levels = await page.evaluate((dots) => { const g = window.__pid; g.view.without = 'grain'; g.view.fix(dots); g.game.pause(); return window.LEVELS.length === g.state().levels.length ? window.LEVELS : null }, DOTS)
if (!levels) { console.log('\n!!! THE PAGE DOES NOT KNOW ITS LEVELS: make it with npm run build !!!'); process.exit(1) }

/** The smallest loss that fits: the picture as WebP, or nothing when it is one plain colour. */
const squeeze = (png) => desk.evaluate(async ([data, limit]) => {
  const image = new Image(); image.src = `data:image/png;base64,${data}`; await image.decode()
  const c = document.createElement('canvas'); c.width = image.width; c.height = image.height
  const g = c.getContext('2d'); g.drawImage(image, 0, 0)
  const small = document.createElement('canvas'); small.width = small.height = 24; const s = small.getContext('2d'); s.drawImage(image, 0, 0, 24, 24)
  const d = s.getImageData(0, 0, 24, 24).data, bright = Array.from({ length: 576 }, (_, i) => d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]), mean = bright.reduce((a, b) => a + b) / 576
  if (Math.sqrt(bright.reduce((a, b) => a + (b - mean) ** 2, 0) / 576) < 6) return null
  let best = null
  for (let low = 0.1, high = 0.95, i = 0; i < 7; i++) { const q = (low + high) / 2, b = await new Promise((done) => { c.toBlob(done, 'image/webp', q) }); if (b.size <= limit) { best = { b, q }; low = q } else high = q }
  if (!best) return null
  return { quality: best.q, data: await new Promise((done) => { const r = new FileReader(); r.onload = () => done(r.result.split(',')[1]); r.readAsDataURL(best.b) }) }
}, [png.toString('base64'), LIMIT])

const missing = []
for (const [way, width, height] of SHAPES) {
  await page.setViewportSize({ width, height }); await page.waitForTimeout(1000)
  for (const [i, id] of levels.entries()) {
    if (only && !only.includes(id)) continue
    // the same start as the page makes: the number of the level is its seed, and the clock stands at nought
    await page.evaluate((level) => { const g = window.__pid; g.freeze(); g.start(level, level) }, i + 1)
    let png = null, same = 0
    // the light, the heat and the nearest walls come over some pictures: until two in a row are alike, but for the dots that always sparkle (about one percent of the file)
    for (let k = 0; k < 14 && same < 2; k++) {
      await page.waitForTimeout(500); await page.evaluate(() => window.__pid.picture())
      const next = await page.screenshot(); same = png && Math.abs(next.length - png.length) < png.length * 0.013 ? same + 1 : 0; png = next
    }
    const made = await squeeze(png)
    if (!made) { missing.push(`${way}-${id}`); console.log(`LEVEL ${id} HAS NO PICTURE ${way}`); continue }
    const body = Buffer.from(made.data, 'base64')
    fs.writeFileSync(`${OUT}/${way}-${id}.webp`, body)
    console.log(`${way}-${id}.webp: ${(body.length / 1024).toFixed(0)} KB, quality ${made.quality.toFixed(2)}${same < 2 ? ', NOT SETTLED' : ''}`, JSON.stringify(await page.evaluate(() => { const s = window.__pid.state(); return { zoom: +s.zoom.toFixed(2), x: Math.round(s.footprint[0]), z: Math.round(s.footprint[1]), mode: s.mode } })))
  }
}
await browser.close(); server.close()
console.log(missing.length ? `\n!!! ${missing.length} PICTURES ARE MISSING: ${missing.join(', ')} !!!` : `all ${only?.length ?? levels.length} levels have their pictures`)
process.exit(missing.length ? 1 : 0)
