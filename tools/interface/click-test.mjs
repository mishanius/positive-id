import { chromium } from 'playwright-core'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.jpg': 'image/jpeg' }
const server = http.createServer((q, s) => { const f = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0])); fs.readFile(f, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' }); s.end(e ? '' : d) }) }).listen(0)
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] })
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
const page = await context.newPage()
await page.goto(`http://127.0.0.1:${server.address().port}/src/ui/dev.html?state=menu&still=dark`); await page.waitForTimeout(600)
await page.evaluate(() => { window.__log = []; for (const t of ['touchstart', 'pointerdown', 'mousedown', 'click']) addEventListener(t, (e) => setTimeout(() => window.__log.push(`${t}${e.defaultPrevented ? ' prevented' : ''}${e.cancelable ? '' : ' not cancelable'}`)), true) })
const cdp = await context.newCDPSession(page), touch = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p.map(([x, y]) => ({ id: 0, x, y })) })
const tapFilm = async (name) => {
  await page.evaluate(() => { window.__log.length = 0 })
  const b = await page.locator('.film button:nth-child(2)').boundingBox()
  await touch('touchStart', [[b.x + 20, b.y + 20]]); await page.waitForTimeout(60); await touch('touchEnd', []); await page.waitForTimeout(500)
  console.log(name, 'full screen', await page.evaluate(() => !!document.fullscreenElement), await page.evaluate(() => innerWidth + ' x ' + innerHeight), (await page.evaluate(() => window.__log)).join(', '))
}
await page.evaluate(() => window.__show('search')); await page.waitForTimeout(300); await tapFilm('without start')
await page.evaluate(() => window.__show('menu')); await page.waitForTimeout(300)
await page.tap('.title .main'); await page.waitForTimeout(300); await page.tap('.brief .main'); await page.waitForTimeout(600)
await tapFilm('after start')
await page.evaluate(() => document.fullscreenElement && document.exitFullscreen()); await page.waitForTimeout(400)
await tapFilm('full screen left')
await browser.close(); server.close()
