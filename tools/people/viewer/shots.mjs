// Takes pictures of the viewer on a machine with a graphics chip: shots.mjs WIDTH HEIGHT name=query ...
// DIST is the built page, OUT the folder for the pictures, CHROME the browser. Prints what the page measured.
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'

const [width, height, ...shots] = process.argv.slice(2), { DIST, OUT, CHROME } = process.env
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp' }
const server = http.createServer((q, s) => {
  const file = path.join(DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'))
  fs.readFile(file, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' }); s.end(e ? '' : d) })
}).listen(0, '127.0.0.1')
await new Promise((r) => server.once('listening', r))
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] })
const page = await browser.newPage({ viewport: { width: +width, height: +height } })
page.on('console', (m) => console.log('console:', m.text().slice(0, 1500)))
page.on('pageerror', (e) => console.log('error:', e.message.slice(0, 1500)))
for (const shot of shots) {
  const at = shot.indexOf('='), name = shot.slice(0, at)
  await page.goto(`http://127.0.0.1:${server.address().port}/?${shot.slice(at + 1)}`)
  const result = await page.waitForFunction(() => window.result, null, { timeout: 60000 }).then(() => page.evaluate(() => window.result)).catch((e) => e.message.split('\n')[0])
  console.log(name, JSON.stringify(result))
  await page.screenshot({ path: `${OUT}/${name}.png` })
}
await browser.close()
server.close()
