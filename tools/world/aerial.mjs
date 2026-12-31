// Pictures of the real place from the air, only to look at while making the map. They stay in cache/reference.
// usage: aerial.mjs zoom x y nx ny [zoom x y nx ny ...]   (tiles)
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import http from 'node:http'
const page = fs.readFileSync(`${process.env.DIST}/index.html`)
const server = http.createServer((_, answer) => { answer.writeHead(200, { 'content-type': 'text/html' }); answer.end(page) }).listen(0)
const browser = await chromium.launch({ executablePath: process.env.CHROME })
const args = process.argv.slice(2)
for (let i = 0; i + 4 < args.length; i += 5) {
  const [z, x, y, nx, ny] = args.slice(i, i + 5).map(Number)
  const tab = await browser.newPage({ viewport: { width: nx * 256, height: ny * 256 } })
  await tab.goto(`http://127.0.0.1:${server.address().port}/?z=${z}&x=${x}&y=${y}&nx=${nx}&ny=${ny}`)
  await tab.waitForFunction(() => window.done, null, { timeout: 60000 }).catch(() => console.log('not complete'))
  console.log(z, x, y, 'missing', await tab.evaluate(() => window.bad))
  await tab.screenshot({ path: `${process.env.OUT}/aerial-${z}-${x}-${y}.png` })
  await tab.close()
}
await browser.close()
server.close()
