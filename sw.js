/**
 * Keeps the game on the phone, so that a later start needs no download, and works without a line.
 * The page itself is always asked for first: nobody plays an old version while there is a line.
 * tools/pack/pack.mjs writes the name of the build and its files into this line.
 */
const BUILD = '450ee63e', FILES = ["./","packs/first-28da6557.bin","packs/more-b6d7a290.bin","manifest.webmanifest","assets/index-jxHMbe4Y.js","assets/index-q7_2bvHq.css","fonts/B612-Bold.woff2","fonts/B612-Regular.woff2","fonts/B612Mono-Bold.woff2","fonts/B612Mono-Regular.woff2","icons/apple-touch-icon.png","icons/icon-192.png","icons/icon-32.png","icons/icon-512.png","icons/icon-maskable-512.png","icons/icon.svg","still/side.webp","still/up.webp"]
const KEPT = `game-${BUILD}`, PATIENCE = 2500
const HOME = new URL('./', location).href, known = new Set(FILES.map((f) => new URL(f, HOME).href))
/** a name that changes with its content: what is kept under it is never old */
const named = (url) => /-[\w-]{8}\.\w+$/.test(url)

async function keep() {
  const store = await caches.open(KEPT)
  for (const url of known) {
    // what the last build has already brought is not asked for again
    const r = (named(url) && await caches.match(url)) || await fetch(url, named(url) ? {} : { cache: 'no-cache' })
    if (!r.ok) throw new Error(`${url}: ${r.status}`)
    // the page can tell from this that it did not come over the line
    await store.put(url, new Response(r.body, { headers: { 'content-type': r.headers.get('content-type') ?? '', 'x-kept': '1' } }))
  }
}
addEventListener('install', (e) => e.waitUntil(keep().then(() => skipWaiting())))
addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('game-') && name !== KEPT) await caches.delete(name)
  await clients.claim()
})()))

/** The net first; the kept one when there is no line, or when it takes too long. */
async function fresh(request, url) {
  const kept = await caches.match(url), asked = fetch(request, { cache: 'no-cache' })
  if (!kept) return asked
  return Promise.race([asked.then((r) => (r.ok ? r : kept), () => kept), new Promise((done) => { setTimeout(() => done(kept), PATIENCE) })])
}
async function answer(request) {
  const url = request.url.split('#')[0]
  if (request.mode === 'navigate' && url.split('?')[0].replace(/index\.html$/, '') === HOME) return fresh(HOME, HOME)
  if (named(url) || known.has(url)) return (await caches.match(url)) ?? fetch(request)
  const r = await fresh(request, url)
  // everything else is kept as it comes: sounds, and what only some players see
  if (r.status === 200 && !r.headers.has('x-kept')) {
    const copy = r.clone()
    void caches.open(KEPT).then((store) => store.put(url, copy)).catch(() => { /* no room: then it is asked for again */ })
  }
  return r
}
addEventListener('fetch', (e) => {
  if (e.request.method === 'GET' && e.request.url.startsWith(HOME)) e.respondWith(answer(e.request))
})
