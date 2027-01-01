/**
 * Pictures and measurements of the interface bench, taken with Playwright on a machine with a browser.
 *   DIST=<built bench> OUT=<folder> CHROME=<browser> node shots.mjs [size,size|all] [state,state|all] [still,still]
 * Every page is measured too: size of the buttons, space between them, size of the text, what lies under the notch, what is cut off.
 */
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg' }
const server = http.createServer((q, s) => {
  const file = path.join(process.env.DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'))
  fs.readFile(file, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }); s.end(e ? '' : d) })
}).listen(0, '127.0.0.1')
await new Promise((r) => server.once('listening', r))
const url = `http://127.0.0.1:${server.address().port}/src/ui/dev.html`

const SIZES = {
  upright: { w: 390, h: 844, dpr: 2, touch: true, notch: true }, sideways: { w: 844, h: 390, dpr: 2, touch: true, notch: true },
  // pages of Safari upright, between its bars
  safari: { w: 402, h: 714, dpr: 2, touch: true }, short: { w: 375, h: 553, dpr: 2, touch: true }, twelve: { w: 390, h: 664, dpr: 2, touch: true },
  small: { w: 360, h: 740, dpr: 2, touch: true }, bars: { w: 360, h: 640, dpr: 2, touch: true }, large: { w: 932, h: 430, dpr: 2, touch: true, notch: true },
  tablet: { w: 768, h: 1024, dpr: 1, touch: true }, tabletside: { w: 1180, h: 820, dpr: 1, touch: true },
  laptop: { w: 1280, h: 720, dpr: 1 }, desk: { w: 1920, h: 1080, dpr: 1 }, big: { w: 2560, h: 1440, dpr: 1 },
}
const STATES = ['loading', 'card', 'cardlong', 'start', 'search', 'guide', 'sure', 'locked', 'close', 'hides', 'hidescar', 'blocked', 'lost', 'flight', 'steer', 'steered', 'nobody', 'market', 'dust', 'byhand', 'flightblocked', 'hit', 'killed', 'late', 'report', 'empty', 'chasealert', 'chasehere', 'chasedoor', 'chasecar', 'chaseoff', 'chaselost', 'chasecleared', 'chaseflight', 'chaseblind', 'chasestopped', 'chaseaway', 'paused', 'far-levels', 'far-levels-low', 'paused-levels', 'paused-how', 'paused-how-low', 'paused-settings', 'paused-credits', 'won', 'wonchase', 'lostunarmed', 'lostfuel', 'over']
const [sizes = 'upright', states = 'all', stills = 'bright'] = process.argv.slice(2)
// what has to be seen: a state that hides something important is a fault, however tidy it looks
const PLAY = ['.arm', '.pip', '.time', '.armed', '.count', '.killed i', '.film button', '.thumb', '.map', '.fire']
const MUST = {
  card: ['LEVEL 1: FIRST LIGHT', 'Three armed men walk the streets. Find t', '.card .mark', '!PINCH OR TAP TWICE'], cardlong: [],
  start: ['3 ARMED MEN LEFT'], search: ['3 ARMED MEN LEFT'], guide: ['.guide svg', '.guide span'], sure: ['WEAPON CONFIRMED'], locked: ['LOCKED', 'WEAPON CONFIRMED', '.corner', '.reach .line'], hides: ['WAIT: A HOUSE WILL HIDE HIM', 'FIRE', '8 LEFT'], hidescar: ['WAIT: A HOUSE WILL HIDE IT', 'FIRE', '8 LEFT'], close: ['SOMEBODY IS CLOSE', '.reach .line'], byhand: ['KEEP THE CROSS ON HIM.'], steer: ['STEER', 'AWAY', 'UNARMED PERSON WALKS IN', '.reach .line', '!LET GO'], steered: ['LASER MOVED. NOBODY GETS HURT.'], nobody: ['NOBODY? FLY ROUND, OR WAIT', '.turn button'], market: ['HOLD THE CROSS ON HIM: THE RADIO TELLS YOU'], dust: ['DUST: WARM PEOPLE SHINE IN WHITE HOT'], blocked: ['VIEW BLOCKED', '.corner'], lost: ['LOCK LOST'],
  flight: ['THE LASER FOLLOWS HIM. WAIT.', 'SEC', '.ring', '.corner'], flightblocked: ['LASER BLOCKED', 'VIEW BLOCKED', '.ring', '.corner'], hit: ['TARGET HIT'],
  chasealert: ['GO! A WANTED MAN', '.guide svg', '.orders .rest', 'NOT YET', '!PINCH OR TAP TWICE', '!MOUSE'], chasehere: ['GO! A WANTED MAN', 'OUT IN 5 S', '.bracket .line'], chasedoor: ['STAY ON HIM', 'WANTED', '.bracket .line', 'NOT YET'],
  chasecar: ['FOLLOW THE WHITE CAR', 'FOLLOW', '.ring', '.orders .rest', 'NOT YET'], chaseoff: ['FOLLOW THE SILVER PICKUP', 'He leaves town in 8 s.', 'CLOSER TO THE CAR', '.ring'], chaselost: ['FIND THE SILVER PICKUP', 'Going southwest, towards the bus station.', '.guide svg', 'NOT YET'],
  chasecleared: ['CLEARED TO ENGAGE', 'Lock the white car, then fire.', '8 LEFT'], chaseflight: ['MISSILE ON ITS WAY', 'He keeps driving.', 'SEC', '.ring', '.corner'], chaseblind: ['HE IS BEHIND A HOUSE', 'LASER BLOCKED', '.ring'], chasestopped: ['WANTED MAN STOPPED', '.orders .one'], chaseaway: ['HE IS GONE', 'Back to the others.'],
  killed: ['UNARMED PERSON KILLED', '1 / 3'], late: ['1 ARMED MAN LEFT', '3 / 3'], report: ['REPORT: ARMED MAN CLOSE TO YOUR CROSS'], empty: ['MISSED', '0 LEFT'],
}
const PAGES = {
  loading: ['POSITIVE ID'], paused: ['Paused', 'Level 1: First light', 'Start again', 'Levels', 'How to play', 'Settings', 'Credits', 'Go on'],
  'far-levels': ['Levels', 'Match day', 'Back'], 'far-levels-low': ['Without an end', 'Endless watch', 'Back'], 'paused-levels': ['Chapter 1', 'First light', 'Villas', 'Back'], 'paused-how': ['Look for the weapon', 'Back'], 'paused-how-low': ['WANTED', 'FOLLOW', 'TO ENGAGE', 'CONFIRMED', 'Back'], 'paused-settings': ['Back'], 'paused-credits': ['Back'],
  won: ['Level 1 won', 'Won', 'Nobody else hurt', 'In time', '!The chase', 'Next: Rush hour'], wonchase: ['Level 15 won', 'The chase'],
  lostunarmed: ['Level 1 lost', 'Again', '!Won'], lostfuel: ['Level 1 lost', 'The drone ran out of fuel.', 'Again'], over: ['5 waves held', 'Score 14,250', 'Again'],
}
const pick = (text, all) => (text === 'all' ? all : text.split(','))

const measure = ({ notch, touch, must }) => {
  const out = [], plates = [], w = innerWidth, h = innerHeight, portrait = h > w
  const safe = notch ? (portrait ? [59, 0, 34, 0] : [0, 59, 21, 59]) : [0, 0, 0, 0]
  const shown = (e) => { for (let p = e; p; p = p.parentElement) { const c = getComputedStyle(p); if (c.visibility === 'hidden' || c.display === 'none' || +c.opacity < 0.05) return false } return true }
  // what a scrolling list hides is not there
  const visible = (e) => { const r = e.getBoundingClientRect(), s = e.closest('.scroll')?.getBoundingClientRect(); return s ? { left: r.left, right: r.right, width: r.width, top: Math.max(r.top, s.top), bottom: Math.min(r.bottom, s.bottom), get height() { return this.bottom - this.top } } : r }
  const name = (e) => (e.textContent || e.getAttribute('aria-label') || e.className).trim().slice(0, 24)
  const boxes = [...document.querySelectorAll('.hud button, .hud .lens, .hud .map, .hud .choice label')].filter(shown).map((e) => ({ e, n: name(e), r: visible(e) })).filter((b) => b.r.width > 1 && b.r.height > 1)
  if (touch) for (const b of boxes) if (b.r.width < 47.5 || b.e.offsetHeight < 47.5) out.push(`button ${b.n}: ${b.r.width.toFixed(0)} x ${b.r.height.toFixed(0)}`)
  const joined = (a, b) => a.e.parentElement === b.e.parentElement && /film|chapter|list|choice/.test(a.e.parentElement.className)
  if (touch) for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) {
    if (joined(a, b)) continue
    const gap = Math.max(Math.max(a.r.left, b.r.left) - Math.min(a.r.right, b.r.right), Math.max(a.r.top, b.r.top) - Math.min(a.r.bottom, b.r.bottom))
    if (gap < 7.5) out.push(`space ${a.n} / ${b.n}: ${gap.toFixed(0)}`)
  }
  const walk = document.createTreeWalker(document.querySelector('.hud'), NodeFilter.SHOW_TEXT)
  const sizes = new Set(), texts = []
  while (walk.nextNode()) {
    const t = walk.currentNode, e = t.parentElement
    if (!t.textContent.trim() || !shown(e)) continue
    const range = document.createRange(); range.selectNodeContents(t)
    const r = range.getBoundingClientRect(), scroller = e.closest('.scroll')
    if (!r.width || (scroller && (r.bottom > scroller.getBoundingClientRect().bottom + 1 || r.top < scroller.getBoundingClientRect().top - 1))) continue
    const size = parseFloat(getComputedStyle(e).fontSize); sizes.add(+size.toFixed(1))
    texts.push({ text: t.textContent.trim().slice(0, 40), colour: getComputedStyle(e).fill !== 'rgb(0, 0, 0)' && e.namespaceURI.includes('svg') ? getComputedStyle(e).fill : getComputedStyle(e).color, box: [r.left, r.top, r.right, r.bottom] })
    // a word of the picture must not lie on a button
    const on = e.closest('button, .lens, .map, label') ? null : boxes.find((b) => Math.min(r.right, b.r.right) - Math.max(r.left, b.r.left) > 1 && Math.min(r.bottom, b.r.bottom) - Math.max(r.top, b.r.top) > 3)
    if (on) out.push(`on a button: ${t.textContent.trim().slice(0, 24)} / ${on.n}`)
    if (size < 11.95) out.push(`text ${t.textContent.trim().slice(0, 24)}: ${size}`)
    if (r.top < safe[0] - 0.5 || r.right > w - safe[1] + 0.5 || r.bottom > h - safe[2] + 0.5 || r.left < safe[3] - 0.5) out.push(`edge ${t.textContent.trim().slice(0, 24)}: ${[r.left, r.top, r.right, r.bottom].map((v) => v.toFixed(0))}`)
  }
  // in a table the explanation stands beside its word, not under it
  for (const d of document.querySelectorAll('.manual dl div')) { const [a, b] = [...d.children].map((c) => c.getBoundingClientRect()); if (b.top > a.top + 10 || b.left < a.right) out.push(`table: ${d.textContent.slice(0, 24)}`) }
  // a plate keeps six points clear of everything that can be touched, and of the numbers
  for (const e of [...document.querySelectorAll('.card.show')]) {
    const r = e.getBoundingClientRect(), near = [...boxes.map((b) => [b.n, b.r]), ...[...document.querySelectorAll('.top > div')].map((t) => [t.textContent.slice(0, 20), t.getBoundingClientRect()])].find(([, q]) => Math.min(r.right, q.right) - Math.max(r.left, q.left) > -6 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > -6)
    if (near) out.push(`plate on ${near[0]}`)
    plates.push([e.querySelector('b').textContent, r, document.querySelector('.map').getBoundingClientRect()].map((v) => (typeof v === 'string' ? v : [v.left, v.top, v.right, v.bottom].map((n) => +n.toFixed(1)))))
    if (e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1) out.push(`plate too small: ${e.textContent.slice(0, 24)} needs ${e.scrollWidth} x ${e.scrollHeight}, has ${e.clientWidth} x ${e.clientHeight}`)
  }
  for (const m of must) {
    if (m.startsWith('!')) { if (texts.some((t) => t.text === m.slice(1))) out.push(`should not be there: ${m.slice(1)}`); continue }
    if (!touch && m.startsWith('.turn')) continue // a computer has keys for that
    const e = m.startsWith('.') ? document.querySelector(`.play ${m}`) : null
    if (m.startsWith('.') ? !e || !shown(e) || !e.getBoundingClientRect().width : !texts.some((t) => t.text === m.slice(0, 40))) out.push(`missing: ${m}`)
  }
  if (document.documentElement.scrollWidth > w || document.documentElement.scrollHeight > h) out.push(`page scrolls: ${document.documentElement.scrollWidth} x ${document.documentElement.scrollHeight}`)
  return { faults: out, plates, sizes: [...sizes].sort((a, b) => a - b), texts }
}

const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu', '--autoplay-policy=no-user-gesture-required'] })
let bad = 0
for (const size of pick(sizes, Object.keys(SIZES))) {
  const v = SIZES[size]
  const context = await browser.newContext({ viewport: { width: v.w, height: v.h }, deviceScaleFactor: v.dpr, hasTouch: !!v.touch, isMobile: !!v.touch })
  const page = await context.newPage()
  page.on('pageerror', (e) => { bad++; console.log(size, 'ERROR', e.message.slice(0, 300)) })
  page.on('console', (m) => { if (m.type() === 'error') console.log(size, 'console:', m.text().slice(0, 200)) })
  for (const still of stills.split(',')) for (const state of pick(states, STATES)) {
    await page.goto(`${url}?state=${state}&still=${still}${v.notch ? '&notch=1' : ''}${/^(market|dust|nobody)$/.test(state) ? '&played=1' : ''}`)
    await page.evaluate(() => document.fonts.ready)
    if (state.endsWith('-low')) await page.evaluate(() => { const s = document.querySelector('.scroll'), at = document.querySelector('.signs'); s.scrollTop = at ? at.offsetTop - s.offsetTop - 40 : s.scrollHeight })
    await page.waitForTimeout(650)
    const m = await page.evaluate(measure, { notch: !!v.notch, touch: !!v.touch, must: MUST[state] ? [...PLAY, ...MUST[state]] : PAGES[state] ?? [] })
    if (m.faults.length) { bad++; console.log(`${size} ${state} ${still}: ${m.faults.join(' | ')}`) }
    await page.screenshot({ path: `${process.env.OUT}/${size}-${state}-${still}.png` })
    fs.writeFileSync(`${process.env.OUT}/${size}-${state}-${still}.json`, JSON.stringify({ dpr: v.dpr, texts: m.texts, plates: m.plates }))
  }
  await context.close()
}
await browser.close(); server.close()
console.log(bad ? `${bad} pages with faults` : 'no faults')
