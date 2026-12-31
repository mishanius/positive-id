"""Makes public/trees: every tree of the city, drawn and grown by this program, no foreign models.

    tools/models/.venv/bin/python -I tools/models/trees.py [picture|shapes]

leaves.webp holds data, not colours: red = light or dark, green = cover (cut out), blue = young and yellow or old and dark. The colours of a species are in
src/view/objects/trees.ts. trees.glb: one mesh for each <species>_<shape>_<level>. Vertex colours: r shade inside the crown, g how much the wind moves it,
b light or dark leaf, a matter: 1 leaf, 0.75 dry leaf, 0.5 closed mass of leaves, 0.25 bark, 0 palm bark.
The size of the crowns at scale 1 is fixed: the simulation uses the same numbers for what hides a target (CROWNS in src/sim/world.ts).
"""
import json, math, os, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import uniform_filter

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, '..', '..'); OUT = os.path.join(ROOT, 'public', 'trees'); CACHE = os.path.join(HERE, 'cache')
N, SS = 1024, 4
# cells of the picture in pixels: x, y, width, height
CELL = {'frond': (0, 0, 1024, 160), 'ficus0': (0, 160, 256, 256), 'ficus1': (256, 160, 256, 256), 'broad0': (512, 160, 256, 256), 'broad1': (768, 160, 256, 256),
        'olive0': (0, 416, 256, 256), 'olive1': (256, 416, 256, 256), 'bush0': (512, 416, 256, 256), 'cypress0': (768, 416, 256, 256),
        'fan': (0, 672, 256, 256), 'mass': (256, 672, 256, 256), 'ring': (512, 672, 256, 256), 'bark': (768, 672, 256, 256), 'dates': (0, 928, 128, 96)}
LEAF, DRY, MASS, BARK, RING = 1., .75, .5, .25, 0.


# ------------------------------------------------------------------------------------------------ the picture

class Sheet:
    def __init__(s, w, h): s.w, s.h = w, h; s.im = Image.new('RGB', (w * SS, h * SS), (0, 0, 0)); s.d = ImageDraw.Draw(s.im)
    def poly(s, pts, tone, hue): s.d.polygon([(x * SS, y * SS) for x, y in pts], fill=(int(np.clip(tone, 0, 1) * 255), 255, int(np.clip(hue, 0, 1) * 255)))
    def done(s):
        """smaller; colours spread under the edges, so that nothing dark bleeds in"""
        a = np.asarray(s.im, np.float32) / 255; k = a[..., 1:2]; box = lambda v: v.reshape(s.h, SS, s.w, SS, -1).mean((1, 3)); cover, body = box(k), box(a[..., [0, 2]] * k); full = body / np.maximum(cover, 1e-6)
        for r in (1, 2, 4, 8, 16):
            f = lambda v: uniform_filter(v, (2 * r + 1, 2 * r + 1, 1), mode='nearest')
            w = f(np.where(cover > .02, cover, 0).astype(np.float32)); c = f((full * cover).astype(np.float32)); full = np.where(cover > .02, full, np.where(w > 1e-4, c / np.maximum(w, 1e-4), full))
        return np.dstack([full[..., 0], cover[..., 0], full[..., 1]])


def leaf(sh, x, y, ang, length, width, tone, hue, curl=0.):
    """one leaf: two halves with different light, and a midrib"""
    c, s = math.cos(ang), math.sin(ang); t = np.linspace(0, 1, 7); prof = np.sin(np.pi * t ** .8) ** .9 * width / 2; bend = curl * length * t ** 2
    at = lambda u, v: (x + c * u - s * v, y + s * u + c * v)
    up = [at(length * a, b + p) for a, p, b in zip(t, prof, bend)]; mid = [at(length * a, b) for a, b in zip(t, bend)]; lo = [at(length * a, b - p) for a, p, b in zip(t, prof, bend)]
    sh.poly(up + mid[::-1], tone * 1.1, hue); sh.poly(lo + mid[::-1], tone * .82, hue)


def cluster(rng, size, leaves, length, width, twigs, droop=0., tones=(.25, .95), spread=1.2, fill=.46, pinnate=0):
    """leaves on twigs from the middle outwards, dark ones below, light ones on top"""
    sh = Sheet(size, size); m = size / 2; items = []
    for t in range(twigs):
        a = 2 * math.pi * (t + rng.uniform(-.25, .25)) / twigs; r = m * fill * 2 * rng.uniform(.78, 1.); k = max(3, leaves // twigs)
        for i in range(k):
            u = (i + rng.random()) / k; px, py = m + math.cos(a) * r * u, m + math.sin(a) * r * u; side = 1 if i % 2 else -1
            if pinnate:                                           # a feathered leaf: small leaflets in pairs
                for j in range(pinnate):
                    v = (j + .5) / pinnate; b = a + side * .9; ln = length * 4 * v; qx, qy = px + math.cos(b) * ln, py + math.sin(b) * ln
                    for q in (-1, 1): items.append((u * .6 + rng.random() * .5, qx, qy, b + q * 1.1, length * rng.uniform(.8, 1.1), width, u))
            else: items.append((u * .55 + rng.random() * .55, px + rng.normal(0, 2), py + rng.normal(0, 2), a + side * rng.uniform(.35, spread), length * rng.uniform(.7, 1.15), width * rng.uniform(.8, 1.15), u))
    items.sort(key=lambda i: i[0]); n = len(items)
    for k, (z, x, y, a, ln, w, u) in enumerate(items):
        if not (ln * .6 < x < size - ln * .6 and ln * .6 < y < size - ln * .6): continue
        tone = tones[0] + (tones[1] - tones[0]) * (k / n) ** 1.1 * rng.uniform(.72, 1.); leaf(sh, x, y, a, ln, w, tone, np.clip(rng.normal(.42 + .2 * k / n, .16), 0, 1), rng.normal(0, .12))
    return sh.done()


def frond(rng):
    """a feathered palm leaf along x: stalk at the left, leaflets forward on both sides"""
    w, h = CELL['frond'][2:]; sh = Sheet(w, h); m = h / 2; n = 118
    for layer in (0, 1):
        for i in range(n):
            u = .05 + .94 * (i + rng.random() * .8) / n; ln = m * 1.42 * math.sin(math.pi * min(1, .16 + .8 * u ** .8)) ** .6 * rng.uniform(.86, 1.02) * (1 if u < .93 else .7)
            for side in (-1, 1):
                a = side * (1.02 - .5 * u + rng.normal(0, .07)); x, y = w * u, m; x2, y2 = x + math.cos(a) * ln, y + math.sin(a) * ln; q = 2.5 * (1 - .3 * u); tone = (.36 if layer == 0 else .6) * rng.uniform(.75, 1.3); hue = np.clip(rng.normal(.45, .12), 0, 1)
                y2 = np.clip(y2, 2, h - 2); sh.poly([(x - q, y), (x + q * .9, y), (x + (x2 - x) * .6 + q * .7, y + (y2 - y) * .6), (min(x2, w - 2), y2), (x + (x2 - x) * .55 - q * .7, y + (y2 - y) * .55)], tone, hue)
    sh.poly([(0, m - 3.6), (w * .97, m - .8), (w * .97, m + .8), (0, m + 3.6)], .8, .8); return sh.done()


def fan(rng):
    """the round leaf of the Washington palm: folded in the middle, split outside"""
    s = 256; sh = Sheet(s, s); cx, cy = 128, 214; n = 46
    for k in range(2):
        for i in range(n):
            a = -math.pi / 2 + (i - (n - 1) / 2) / n * 4.0 + rng.normal(0, .012); r = 192 * (.62 + .38 * math.cos((a + math.pi / 2) * .42)) * rng.uniform(.9, 1.0); w = .052 if k == 0 else .034; split = .56 + rng.uniform(-.05, .08)
            p = lambda q, t: (np.clip(cx + math.cos(a + q) * r * t, 2, s - 2), np.clip(cy + math.sin(a + q) * r * t, 2, s - 2)); tone = (.34 if k == 0 else .64) * rng.uniform(.8, 1.2)
            sh.poly([p(0, 0), p(-w, split), p(-w * .5, .82), p(rng.normal(0, .02), 1), p(w * .4, .82), p(w, split)], tone, np.clip(rng.normal(.5, .1), 0, 1))
    sh.poly([(cx - 3, s - 2), (cx - 2, cy - 30), (cx + 2, cy - 30), (cx + 3, s - 2)], .75, .9); return sh.done()


def mass(rng):
    """leaves without gaps, repeating in both directions"""
    s = 256; sh = Sheet(s, s); sh.d.rectangle((0, 0, s * SS, s * SS), fill=(26, 255, 90)); n = 1500
    for i in range(n):
        x, y, a = rng.random() * s, rng.random() * s, rng.random() * 6.3; tone = .1 + .85 * (i / n) ** 1.4 * rng.uniform(.7, 1.); hue = np.clip(rng.normal(.45, .17), 0, 1); ln, w = rng.uniform(13, 21), rng.uniform(6, 9)
        for ox in (-s, 0, s):
            for oy in (-s, 0, s):
                if -30 < x + ox < s + 30 and -30 < y + oy < s + 30: leaf(sh, x + ox, y + oy, a, ln, w, tone, hue)
    return sh.done()


def barks(rng):
    """trunks: rings of cut palm leaves, and long furrows; both repeat upwards"""
    s = 256; y, x = np.mgrid[0:s, 0:s] / s; n = lambda f, a: sum(math.cos(p) * np.sin(2 * math.pi * (i * x + j * y) + p * 7) for i, j, p in ((rng.integers(-f, f + 1) * a, rng.integers(1, f + 1), rng.random() * 6.3) for _ in range(14))) / 5
    v = (y * 9 + .12 * np.sin(2 * math.pi * 3 * x) + .5 * np.floor(x * 7) % 2 * .5) % 1; ring = np.clip(.62 - .5 * np.exp(-((v - .06) / .1) ** 2) + .2 * v + .09 * n(9, 1), 0, 1)
    f = np.abs((x * 11 + .35 * n(3, 1)) % 1 - .5) * 2; bark = np.clip(.3 + .45 * f + .12 * n(7, 1), 0, 1); one = np.ones_like(x); return np.dstack([ring, one, .5 * one]).astype(np.float32), np.dstack([bark, one, .5 * one]).astype(np.float32)


def draw():
    rng = np.random.default_rng(11); page = np.zeros((N, N, 3), np.float32); put = lambda k, a: page.__setitem__((slice(CELL[k][1], CELL[k][1] + a.shape[0]), slice(CELL[k][0], CELL[k][0] + a.shape[1])), a)
    put('frond', frond(rng)); put('fan', fan(rng)); put('mass', mass(rng)); r, b = barks(rng); put('ring', r); put('bark', b)
    for i in (0, 1):
        put(f'ficus{i}', cluster(rng, 256, 300, 25, 12.5, 11)); put(f'broad{i}', cluster(rng, 256, 66, 11, 5.2, 9, pinnate=7, tones=(.3, 1.))); put(f'olive{i}', cluster(rng, 256, 250, 27, 6.4, 12, spread=.9))
    put('bush0', cluster(rng, 256, 380, 18, 9.5, 12)); put('cypress0', cluster(rng, 256, 520, 17, 3.6, 12, spread=.6))
    sh = Sheet(128, 96)
    for _ in range(170): x, y = rng.normal(64, 22), rng.normal(48, 16); q = rng.uniform(2.5, 4); sh.poly([(x + q * math.cos(t), y + q * math.sin(t)) for t in np.linspace(0, 6.3, 9)[:-1]], rng.uniform(.3, .9), .9)
    put('dates', sh.done()); im = Image.fromarray((np.clip(page, 0, 1) * 255 + .5).astype(np.uint8)); im.save(f'{OUT}/leaves.webp.tmp', 'WEBP', quality=90, method=6, use_sharp_yuv=True); os.replace(f'{OUT}/leaves.webp.tmp', f'{OUT}/leaves.webp')
    print('leaves.webp', os.path.getsize(f'{OUT}/leaves.webp') // 1000, 'kB; cover', {k: round(float(page[y:y + h, x:x + w, 1].mean()), 2) for k, (x, y, w, h) in CELL.items()})


# ------------------------------------------------------------------------------------------------ building

class Shape:
    def __init__(s): s.p, s.n, s.uv, s.c, s.t, s.at = [], [], [], [], [], 0
    def add(s, p, n, uv, c, t): k = len(p); s.p.append(np.asarray(p, float)); s.n.append(np.asarray(n, float)); s.uv.append(np.asarray(uv, float)); s.c.append(np.broadcast_to(np.asarray(c, float), (k, 4)).copy()); s.t.append(np.asarray(t, int) + s.at); s.at += k
    def arrays(s): n = np.concatenate(s.n); return np.concatenate(s.p), n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9), np.concatenate(s.uv), np.clip(np.concatenate(s.c), 0, 1), np.concatenate(s.t)


def unit(v): v = np.asarray(v, float); return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
def cell(k, u, v, edge=3): x, y, w, h = CELL[k]; return np.stack([(x + edge + np.asarray(u) * (w - 2 * edge)) / N, (y + edge + np.asarray(v) * (h - 2 * edge)) / N], -1)


def stem(sh, line, radii, sides, k, colour, turns=1., sway=0.):
    """a round stem along a line of points"""
    line = np.asarray(line, float); d = unit(np.gradient(line, axis=0)); u = unit(np.cross(d, (.31, .05, .95))); v = np.cross(d, u); a = np.linspace(0, 2 * math.pi, sides + 1); m = len(line); length = np.r_[0, np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))]
    ring = np.cos(a)[None, :, None] * u[:, None] + np.sin(a)[None, :, None] * v[:, None]; p = line[:, None] + ring * np.asarray(radii)[:, None, None]; w = np.linspace(0, 1, m)
    # the picture repeats upwards: there and back again, so that no seam shows
    up = np.abs((length * turns) % 2 - 1); uv = cell(k, np.tile(np.linspace(0, 1, sides + 1), (m, 1)), np.tile(up[:, None], (1, sides + 1)), 5); c = np.tile(np.array([*colour])[None, None], (m, sides + 1, 1)).astype(float); c[..., 1] = (w[:, None] * sway)
    t = [[i * (sides + 1) + j, (i + 1) * (sides + 1) + j, (i + 1) * (sides + 1) + j + 1] for i in range(m - 1) for j in range(sides)] + [[i * (sides + 1) + j, (i + 1) * (sides + 1) + j + 1, i * (sides + 1) + j + 1] for i in range(m - 1) for j in range(sides)]
    sh.add(p.reshape(-1, 3), ring.reshape(-1, 3), uv.reshape(-1, 2), c.reshape(-1, 4), t)


class Crown:
    """An even crown is a ball, a real one is a heap of lobes: big and small ones, high and low ones, with gaps between them. Everything is measured
    against that heap: outside, normal, shade. All levels of a tree use the same heap, so nothing jumps when they change."""
    def __init__(s, rng, middle, wide, high, lobes, lobe, flat=0.):
        s.mid = np.array([0, middle, 0]); s.half = np.array([wide * rng.uniform(.9, 1.06), high, wide * rng.uniform(.84, 1.)]); c = []
        for i in range(6000):
            big = len(c) < max(3, lobes // 3); r = lobe * (rng.uniform(.85, 1.2) if big else rng.uniform(.42, .8)); v = unit(rng.normal(size=3) * (1, .8, 1)); v[1] = abs(v[1]) if rng.random() < .75 else v[1] * .6
            out = rng.uniform(.6, 1.) if big else rng.uniform(.95, 1.25); q = v * (s.half - r) * out * (1, 1 - flat * (v[1] < 0), 1)
            # lobes may stand apart: that is where the ground or the dark inside shows
            if all(np.linalg.norm(q - o) > .74 * max(r, e) + .2 * min(r, e) for o, e in c): c.append((q, r))
            if len(c) >= lobes: break
        c.append((np.array([0, -high * .15, 0]), min(wide, high) * .42)); s.c = np.array([q for q, _ in c]); s.r = np.array([r for _, r in c]); s.tone = np.clip(rng.normal(.5, .2, len(c)), .1, .9)
    def lobe(s, p): return (np.linalg.norm(np.asarray(p)[..., None, :] - s.mid - s.c, axis=-1) - s.r).argmin(-1)
    def depth(s, p): return (np.linalg.norm(np.asarray(p)[..., None, :] - s.mid - s.c, axis=-1) - s.r).min(-1)     # over 0: outside
    def normal(s, p, big=.4): q = np.asarray(p) - s.mid; k = s.lobe(p); return unit(unit(q - s.c[k]) * (1 - big) + unit(q / s.half) * big)
    def reach_at(s, y):
        """half the width at height y, for narrow trees"""
        d = y - s.mid[1] - s.c[:, 1]; return float(np.sqrt(np.maximum(s.r ** 2 - d ** 2, 0)).max())
    def reach(s, d):
        """how far the skin is from the middle in direction d"""
        t = np.linspace(.05, 1.5, 180) * s.half.max(); inside = s.depth(s.mid + np.asarray(d)[:, None] * t[None, :, None]) < 0; return t[np.where(inside.any(1), inside.shape[1] - 1 - inside[:, ::-1].argmax(1), 0)]
    def shade(s, p, floor=.12):
        """dark between and under the lobes, light on their tops"""
        q = np.asarray(p); d = np.linalg.norm(q[..., None, :] - s.mid - s.c, axis=-1) - s.r; d.sort(-1); up = (q[..., 1] - s.mid[1]) / s.half[1]; own = np.clip(1 + d[..., 0] / (s.r.mean() * .5), 0, 1); next_ = np.clip(.3 + d[..., 1] / (s.r.mean() * .55), 0, 1)
        return np.clip(floor + (1 - floor) * own * (.35 + .65 * next_) * np.clip(.62 + .42 * up, .2, 1), 0, 1)


def domes(sh, crown, count, sides, rings, shrink=1., dark=1., low=-.35):
    """the lobes themselves as closed caps, for the inside and for the far levels: the largest and highest ones"""
    order = np.argsort(-(crown.r + .35 * crown.c[:, 1] + .1 * np.linalg.norm(crown.c, axis=1)))[:count]
    for k in order:
        rng = np.random.default_rng(int(k) + 5); c, r = crown.mid + crown.c[k], crown.r[k] * shrink; el = np.linspace(low, math.pi / 2, rings + 2)[:-1]; a0 = rng.random() * 6.3; p = []
        for i, e in enumerate(el): t = a0 + i * math.pi / sides + np.arange(sides) * 2 * math.pi / sides; q = r * rng.uniform(.84, 1.14, sides)[:, None]; p.append(c + q * np.column_stack([np.cos(e) * np.cos(t), np.full(sides, np.sin(e)), np.cos(e) * np.sin(t)]))
        p = np.concatenate(p + [[c + (0, r * rng.uniform(.95, 1.1), 0)]]); top = len(p) - 1; t = []
        for i in range(rings):
            for j in range(sides): x, y, u, v = i * sides + j, i * sides + (j + 1) % sides, (i + 1) * sides + j, (i + 1) * sides + (j + 1) % sides; t += [[x, u, y], [y, u, v]]
        t += [[rings * sides + j, top, rings * sides + (j + 1) % sides] for j in range(sides)]; m = unit(unit(p - c) * .8 + unit((p - crown.mid) / crown.half) * .2 + (0, .12, 0)); uv = np.column_stack([np.abs(((p[:, 0] - c[0]) * .42 + rng.random() * 2) % 2 - 1), np.abs(((p[:, 2] - c[2]) * .42 + rng.random() * 2) % 2 - 1)])
        sh.add(p, m, cell('mass', uv[:, 0], uv[:, 1], 2), np.column_stack([crown.shade(c + (p - c) * .97) * dark, np.full(len(p), .5), np.full(len(p), crown.tone[k]), np.full(len(p), MASS)]), t)


def ball(crown, detail, shrink, low=-.75):
    """a closed skin around the crown: the dark inside, and the whole crown from far away"""
    g = (1 + 5 ** .5) / 2; v = unit(np.array([(-1, g, 0), (1, g, 0), (-1, -g, 0), (1, -g, 0), (0, -1, g), (0, 1, g), (0, -1, -g), (0, 1, -g), (g, 0, -1), (g, 0, 1), (-g, 0, -1), (-g, 0, 1)])).tolist()
    f = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    for _ in range(detail):
        half, new = {}, []
        def m(a, b):
            k = (min(a, b), max(a, b))
            if k not in half: half[k] = len(v); v.append(unit(np.add(v[a], v[b])).tolist())
            return half[k]
        for a, b, c in f: x, y, z = m(a, b), m(b, c), m(c, a); new += [(a, x, z), (b, y, x), (c, z, y), (x, y, z)]
        f = new
    v = np.array(v); f = np.array(f); f = f[v[f][..., 1].mean(1) > low]; used, inv = np.unique(f, return_inverse=True); v = v[used]; f = inv.reshape(-1, 3); return crown.mid + v * (crown.reach(v) * shrink)[:, None], v, f


def cards(sh, crown, rng, count, size, kinds, tilt, inset=.0, low=-.55, big=.4, sway=1., lift=.35):
    """leaf cards on the skin, evenly spread, more or less lying on it"""
    k = np.arange(count * 6) + .5; y = 1 - 2 * k / len(k); a = k * 2.399963; d = np.stack([np.cos(a) * np.sqrt(1 - y * y), y, np.sin(a) * np.sqrt(1 - y * y)], 1); d = d[(y > low)]; d = d[rng.permutation(len(d))]; p = crown.mid + d * crown.reach(d)[:, None]
    # points crowd where the skin is near: thin them by distance
    order, keep = rng.permutation(len(p)), []; gap = size * .8
    while len(keep) < count and gap > .02:
        keep = []; tree = np.zeros((0, 3))
        for i in order:
            if not len(tree) or (np.linalg.norm(tree - p[i], axis=1) > gap).all(): keep.append(i); tree = p[keep]
            if len(keep) == count: break
        gap *= .93
    bare = [(d[rng.integers(len(d))], rng.uniform(.18, .34)) for _ in range(4)]
    for i in keep:
        if any(np.linalg.norm(d[i] - v) < w for v, w in bare) and rng.random() < .8: continue
        stray = rng.random() < .2; n = crown.normal(p[i], .25); s = size * (rng.uniform(.8, 1.2) if not stray else rng.uniform(.55, .85)) / 2; p[i] = p[i] + n * (size * rng.uniform(.3, .75) if stray else 0); t = unit(n + rng.normal(0, tilt, 3) + (0, lift, 0)); u = unit(np.cross(t, rng.normal(size=3))); w = np.cross(t, u); c = p[i] - n * (inset + s * .22); q = np.array([c - u * s - w * s, c + u * s - w * s, c + u * s + w * s, c - u * s + w * s]) - t * s * .16; mid = c + t * s * .1
        # four corners bent down a little, so a card is no flat plate; two triangles are enough for that
        m = unit(crown.normal(q, big) * .75 + n * .25 + t * .22); shade = crown.shade(q - n * inset * .5); tone = np.clip(crown.tone[crown.lobe(p[i])] + rng.normal(0, .14), 0, 1); kind = kinds[rng.integers(len(kinds))]
        sh.add(q, m, cell(kind, [0, 1, 1, 0], [0, 0, 1, 1]), np.column_stack([shade, np.full(4, sway * .8), np.full(4, tone), np.full(4, LEAF)]), [[0, 1, 2], [0, 2, 3]])


def skin(sh, crown, detail, shrink, dark, low=-.75):
    p, d, f = ball(crown, detail, shrink, low); a = np.arctan2(d[:, 0], d[:, 2]) / math.pi; uv = np.column_stack([np.abs((a * 2.0) % 2 - 1), np.abs((p[:, 1] * .55) % 2 - 1)]); sh.add(p, crown.normal(p, .6), cell('mass', uv[:, 0], uv[:, 1], 2), np.column_stack([crown.shade(p) * dark, np.full(len(p), .5), np.full(len(p), .5), np.full(len(p), MASS)]), f)


def broad(rng, level, middle, wide, high, trunk, lobes, lobe, kinds, size, counts, tilt=.55, core=.8, limbs=5, bark=BARK, flat=0., open_=False, detail=(2, 1, 1), lean=.0, low=-.55):
    state = np.random.default_rng(rng); crown = Crown(state, middle, wide, high, lobes, lobe, flat); sh = Shape(); base = middle - high; fork = max(base * .85, .35); shift = np.array([state.normal(0, lean), 0, state.normal(0, lean)])
    crown.mid[[0, 2]] += shift[[0, 2]]; top = crown.mid + (0, -high * .25, 0)
    sides, k = ((8, 5), (5, 0), (3, 0), (0, 0))[level]
    if trunk and sides: stem(sh, [(0, -.1, 0), shift * .3 + (0, fork * .55, 0), shift * .7 + (0, fork, 0), top], [trunk * 1.25, trunk, trunk * .9, trunk * .45], sides, 'bark', (.75, 0, .5, bark), .8, .15)
    if k and trunk and limbs:
        for c in crown.c[np.argsort(-crown.r)[1:limbs + 1]]: q = crown.mid + c * .8; stem(sh, [shift * .7 + (0, fork, 0), (shift * .7 + (0, fork, 0) + q) / 2 + (0, -.15, 0), q], [trunk * .6, trunk * .4, trunk * .18], 5, 'bark', (.6, 0, .5, bark), .8, .4)
    if level < 2:
        if not open_: domes(sh, crown, len(crown.r) if level == 0 else 7, *((8, 3) if level == 0 else (5, 1)), core, .6)
        elif level == 1: domes(sh, crown, 5, 5, 1, core * .75, .6)
        cards(sh, crown, state, counts[level], size[level], kinds, tilt, .02 if level == 0 else .06, low=low)
        if level == 0 and open_: small = Crown(np.random.default_rng(rng), middle, wide * .7, high * .7, lobes, lobe * .8, flat); small.mid = crown.mid; cards(sh, small, state, counts[0] // 4, size[0], kinds, tilt, low=low)
    elif level == 2: domes(sh, crown, 6, 5, 1, 1.06)
    else: domes(sh, crown, 4, 5, 0, 1.12, 1., -.2)
    return sh


def date_palm(rng, level, trunk=8.0, count=(46, 30, 15, 9), length=3.75, k='frond', radius=.24):
    r = np.random.default_rng(rng); sh = Shape(); lean = r.normal(0, .25, 2); line = [(lean[0] * t * t, trunk * t, lean[1] * t * t) for t in np.linspace(0, 1, (7, 4, 2, 2)[level])]; line[0] = (0, -.1, 0)
    if level < 3: stem(sh, line, np.linspace(radius * 1.15, radius * .95, len(line)), (9, 5, 3)[level], 'ring', (.9, 0, .5, RING), .62, .25)
    head = np.array(line[-1]) + (0, .1, 0); n = count[level]
    for i in range(n):
        g = i / n; a = i * 2.399963 + r.normal(0, .12); el = math.radians(82 - 104 * g ** .82 + r.normal(0, 5)); ln = length * r.uniform(.88, 1.05) * (.78 + .3 * math.sin(math.pi * min(1, g + .2))); steps = (5, 3, 1, 1)[level]; t = np.linspace(0, 1, steps + 1); out = np.array([math.cos(a), 0, math.sin(a)])
        # a frond rises, bends over and hangs: the angle falls along its length
        ang = el - (1.05 + .35 * (1 - g)) * t ** 1.5; seg = ln / steps; pos = [head + out * .12]
        for j in range(steps): e = (ang[j] + ang[j + 1]) / 2; pos.append(pos[-1] + seg * (out * math.cos(e) + np.array([0, math.sin(e), 0])))
        pos = np.array(pos); side = np.cross(out, (0, 1, 0)); roll = r.normal(0, .22); w = .52 if level < 2 else .4; old = g > .93 and level < 2
        if level > 1:                                             # an arm of two triangles, bent in the middle
            low = i % 3 != 0; el = math.radians((8 if low else 48) + r.normal(0, 5)); a = 2 * math.pi * (i + r.uniform(-.2, .2)) / n; out = np.array([math.cos(a), 0, math.sin(a)]); ln = length * r.uniform(.86, 1.06); side = np.cross(out, (0, 1, 0)); m0 = head + ln * .5 * (out * math.cos(el) + np.array([0, math.sin(el), 0])); tip = m0 + ln * .5 * (out * math.cos(el - .75) + np.array([0, math.sin(el - .75), 0])); wd = (.36, .46)[level - 2]
            p = np.array([head - side * .06, m0 - side * wd + (0, .06, 0), tip, m0 + side * wd + (0, .06, 0)]); sh.add(p, unit(np.array([out * -.1 + (0, 1, 0), -side * .35 + (0, 1, 0), out * .55 + (0, .7, 0), side * .35 + (0, 1, 0)])), cell('mass', [.5, .1, .5, .9], [0, .5, 1, .5]), np.column_stack([[.3, .8, .95, .8], [.1, .5, 1, .5], np.full(4, np.clip(r.normal(.5, .2), 0, 1)), np.full(4, MASS)]), [[0, 1, 2], [0, 2, 3]]); continue
        for q, v in ((-1, 0.), (1, 1.)):
            tan = unit(np.gradient(pos, axis=0)); up = unit(np.cross(side, tan)); up = up * np.sign(up[:, 1:2] + 1e-6); wing = side * q * math.cos(.5 + q * roll) + up * math.sin(.5 + q * roll); wide = w * (1. if level < 2 else np.array([.35, 1.])[:, None][:len(pos)]); edge = pos + wing * wide * (np.ones(len(pos)) if level < 2 else np.array([.5, .55]))[:, None]
            p = np.concatenate([pos, edge]); nn = unit(unit(p - head - (0, -1.4, 0)) * .55 + np.concatenate([up, up]) * .6 + np.concatenate([wing, wing]) * .0); u = np.r_[t, t] * .985 + .01; uv = cell(k, u, np.r_[np.full(len(t), .5), np.full(len(t), v)], 2)
            sh_ = np.clip(.42 + .6 * np.r_[t, t] ** .6 - .25 * (g > .6), .25, 1) * (.75 + .25 * math.sin(el)); c = np.column_stack([sh_, np.r_[t, t] ** 1.4, np.full(len(p), np.clip(r.normal(.5, .16) - .12 * g, 0, 1)), np.full(len(p), DRY if old else LEAF)]); m = len(t)
            tri = [[j, j + 1, m + j + 1] for j in range(m - 1)] + [[j, m + j + 1, m + j] for j in range(m - 1)]; sh.add(p, nn, uv, c, tri)
    if level < 2:
        for i in range(5 if level == 0 else 3): a = i * 2.1 + r.random(); q = head + (math.cos(a) * .55, -.62 + r.normal(0, .08), math.sin(a) * .55); s = .3; u = np.array([-math.sin(a), 0, math.cos(a)]); p = [q - u * s + (0, .35, 0), q + u * s + (0, .35, 0), q + u * s - (0, .35, 0), q - u * s - (0, .35, 0)]; sh.add(p, [(math.cos(a), .5, math.sin(a))] * 4, cell('dates', [0, 1, 1, 0], [0, 0, 1, 1], 1), (.6, .2, .95, DRY), [[0, 1, 2], [0, 2, 3]])
    return sh


def washington_palm(rng, level, trunk=11.6):
    r = np.random.default_rng(rng); sh = Shape(); lean = r.normal(0, .35, 2); line = [(lean[0] * t * t, trunk * t, lean[1] * t * t) for t in np.linspace(0, 1, (7, 4, 2, 2)[level])]; line[0] = (0, -.1, 0)
    if level < 3: stem(sh, line, np.linspace(.3, .15, len(line)), (8, 5, 3)[level], 'ring', (.95, 0, .7, BARK), .5, .4)
    head = np.array(line[-1]) + (0, .15, 0); n = (42, 26, 13, 7)[level]; dead = (14, 8, 0, 0)[level]
    for i in range(n + dead):
        dry = i >= n; g = (i - n) / max(dead, 1) if dry else i / n; a = i * 2.399963 + r.normal(0, .15); el = math.radians(-62 - 14 * g if dry else 84 - 118 * g ** .9 + r.normal(0, 6)); out = np.array([math.cos(a), 0, math.sin(a)]); dirn = out * math.cos(el) + np.array([0, math.sin(el), 0]); stalk = .85 * r.uniform(.85, 1.1) * (.6 if dry else 1); size = 1.06 * r.uniform(.9, 1.1); side = np.cross(out, (0, 1, 0)); up = np.cross(side, dirn); up *= np.sign(up[1] + 1e-6)
        at = head + dirn * stalk; drop = np.array([0, -.3 if not dry else -.05, 0]); fold = .2; ends = [at - dirn * .22, at + dirn * size * .5, at + dirn * size + drop]
        if level < 2:
            p = np.array([ends[0] - side * size * .56 + up * fold * .3, ends[0], ends[0] + side * size * .56 + up * fold * .3, ends[2] - side * size * .5 + drop * .5, ends[2], ends[2] + side * size * .5 + drop * .5]); uv = cell('fan', [0, .5, 1, 0, .5, 1], [1, 1, 1, .03, .03, .03], 2); t = [[0, 1, 4], [0, 4, 3], [1, 2, 5], [1, 5, 4]]; w = np.array([.3, .2, .3, 1, .8, 1])
            if level == 0: b = side * .02; p2 = np.array([head - b, head + b, at + b, at - b]); sh.add(p2, [up] * 4, cell('bark', [.4, .5, .5, .4], [0, 0, 1, 1]), (.7, .2, .6, BARK), [[0, 1, 2], [0, 2, 3]])
        else:
            low = i % 3 != 0; el = math.radians((2 if low else 50) + r.normal(0, 6)); a = 2 * math.pi * (i + r.uniform(-.2, .2)) / n; out = np.array([math.cos(a), 0, math.sin(a)]); dirn = out * math.cos(el) + np.array([0, math.sin(el), 0]); side = np.cross(out, (0, 1, 0)); up = np.cross(side, dirn); up *= np.sign(up[1] + 1e-6); wd = (.44, .56)[level - 2]
            p = np.array([head + dirn * .1, head + dirn * 1.35 - side * wd, head + dirn * 2.05 - (0, .3, 0), head + dirn * 1.35 + side * wd]); uv = cell('mass', [.5, .1, .5, .9], [0, .5, 1, .5]); t = [[0, 1, 2], [0, 2, 3]]; w = np.array([.2, .8, 1, .8])
        m = len(p); shade = np.clip((.55 if not dry else .4) + .45 * np.linspace(0, 1, m) * (1 if not dry else .5) - .2 * (g > .65), .2, 1); sh.add(p, unit(unit(p - head - (0, -.9, 0)) * .6 + up * .55), uv, np.column_stack([shade, w, np.full(m, np.clip(r.normal(.5, .15), 0, 1)), np.full(m, DRY if dry else LEAF if level < 2 else MASS)]), t)
    return sh


def cypress(rng, level):
    """a flame: narrow, full to the ground, with ragged tips"""
    r = np.random.default_rng(rng); sh = Shape(); crown = Crown(r, 5.6, .95, 5.0, 3, .5); y = np.linspace(-4.6, 4.7, 15); w = .95 * np.sin(np.pi * np.clip((y + 5.6) / 11.2, 0, 1)) ** .7 * np.where(y > 2, np.clip((5.6 - y) / 3.6, .16, 1) ** .7, 1)
    crown.c = np.column_stack([r.normal(0, .1, 15), y, r.normal(0, .1, 15)]); crown.r = np.maximum(w * r.uniform(.78, 1.08, 15), .16); crown.tone = np.clip(r.normal(.45, .15, 15), .1, .9); top = 5.6 + 4.9
    if level < 3: stem(sh, [(0, -.1, 0), (0, 1.2, 0)], [.17, .14], (7, 4, 3)[level], 'bark', (.6, 0, .5, BARK))
    ring = (9, 6, 5, 4)[level]; ys = np.linspace(.35, top, (12, 7, 5, 3)[level]); rad = np.array([crown.reach_at(v) for v in ys]) * (.8 if level < 2 else 1.02); rad[-1] = .03; a = np.arange(ring + 1) * 2 * math.pi / ring; k = r.uniform(.8, 1.16, (len(ys), ring + 1)); k[:, -1] = k[:, 0]
    p = np.stack([rad[:, None] * k * np.cos(a), np.tile(ys[:, None], (1, ring + 1)), rad[:, None] * k * np.sin(a)], 2); n = np.stack([np.tile(np.cos(a), (len(ys), 1)), np.tile(.25 + .5 * np.linspace(0, 1, len(ys))[:, None] ** 3, (1, ring + 1)), np.tile(np.sin(a), (len(ys), 1))], 2); v = ring + 1
    shade = np.clip(.3 + .6 * ys / top, 0, 1)[:, None] * r.uniform(.75, 1.1, (len(ys), v)) * (.55 if level < 2 else 1); sh.add(p.reshape(-1, 3), n.reshape(-1, 3), cell('mass', np.tile(np.abs((a / 6.283 * 4) % 2 - 1), (len(ys), 1)).reshape(-1), np.tile(np.abs((ys * .6) % 2 - 1)[:, None], (1, v)).reshape(-1), 2), np.column_stack([shade.reshape(-1), np.tile((ys / top * .8)[:, None], (1, v)).reshape(-1), r.uniform(.25, .75, len(ys) * v), np.full(len(ys) * v, MASS)]), [t for i in range(len(ys) - 1) for j in range(ring) for t in ([i * v + j, (i + 1) * v + j, (i + 1) * v + j + 1], [i * v + j, (i + 1) * v + j + 1, i * v + j + 1])])
    if level < 2:                                                 # tufts that point upwards
        for i in range((760, 110)[level]):
            h = .3 + (top - .3) * (i + r.random()) / (760, 110)[level]; a = i * 2.399963; out = np.array([math.cos(a), 0, math.sin(a)]); q = out * crown.reach_at(h) * r.uniform(.72, 1.0) + (0, h, 0); s = (.5, 1.05)[level] * r.uniform(.75, 1.2) / 2 * (.65 if h > 9 else 1); up = unit(np.array([0, 1., 0]) + out * r.uniform(.1, .55)); e = np.cross(up, out + r.normal(0, .3, 3)); e = unit(e); z = np.array([q - e * s * .8 - up * s, q + e * s * .8 - up * s, q + e * s * .8 + up * s, q - e * s * .8 + up * s])
            sh.add(z, np.tile(unit(out + (0, .35, 0) + r.normal(0, .15, 3)), (4, 1)), cell('cypress0', [0, 1, 1, 0], [0, 0, 1, 1]), np.column_stack([np.clip([.3, .3, .95, .95], 0, 1) * (.6 + .4 * h / top), np.full(4, h / top), np.full(4, np.clip(r.normal(.5, .2), 0, 1)), np.full(4, LEAF)]), [[0, 1, 2], [0, 2, 3]])
    return sh


def bush(rng, level):
    """several stems close together, no trunk"""
    r = np.random.default_rng(rng); sh = Shape(); crown = Crown(r, .62, .9, .66, 8, .4)
    if level < 2: domes(sh, crown, (9, 5)[level], (7, 5)[level], (2, 0)[level], .84, .6, -.6); cards(sh, crown, r, (300, 46)[level], (.34, .62)[level], ['bush0'], .5, low=-.4)
    else: domes(sh, crown, (4, 2)[level - 2], (5, 4)[level - 2], 0, 1.1, 1., -.5)
    return sh


def hedge(rng, level):
    """cut flat: a block of leaves, 1.8 m long"""
    r = np.random.default_rng(rng); sh = Shape(); half = np.array([.42, .62, .92]); n = (330, 60, 0, 0)[level]; size = (.34, .72)[min(level, 1)]
    faces = [((0, 1, 0), half[0] * half[2] * 1.5), ((1, 0, 0), half[1] * half[2]), ((-1, 0, 0), half[1] * half[2]), ((0, 0, 1), half[0] * half[1]), ((0, 0, -1), half[0] * half[1])]; total = sum(a for _, a in faces); k = .93 if level < 2 else 1.
    for d, a in faces:
        d = np.array(d, float); u = np.array([0, 0, 1.]) if abs(d[2]) < .5 else np.array([1., 0, 0]); w = np.cross(d, u); c = np.array([0, .64, 0]) + d * half * k; p = [c - u * (half * np.abs(u)).sum() * k - w * (half * np.abs(w)).sum() * k, c + u * (half * np.abs(u)).sum() * k - w * (half * np.abs(w)).sum() * k, c + u * (half * np.abs(u)).sum() * k + w * (half * np.abs(w)).sum() * k, c - u * (half * np.abs(u)).sum() * k + w * (half * np.abs(w)).sum() * k]
        y = np.array(p)[:, 1]; sh.add(p, unit(np.array(p) - (0, .5, 0)) * .4 + d * .8, cell('mass', [0, 1, 1, 0], [0, 0, 1, 1], 2), np.column_stack([np.clip(.35 + .55 * y / 1.26, 0, 1) * (.6 if level < 2 else 1), np.full(4, .2), np.full(4, .5), np.full(4, MASS)]), [[0, 1, 2], [0, 2, 3]] if np.dot(np.cross(np.subtract(p[1], p[0]), np.subtract(p[2], p[0])), d) > 0 else [[0, 2, 1], [0, 3, 2]])
        for _ in range(int(n * a / total)):
            q = c + u * r.uniform(-1, 1) * (half * np.abs(u)).sum() + w * r.uniform(-1, 1) * (half * np.abs(w)).sum() + d * r.uniform(-.02, .05); q[1] = max(q[1], .12); t = unit(d + r.normal(0, .35, 3)); e = unit(np.cross(t, r.normal(size=3))); f = np.cross(t, e); s = size * r.uniform(.8, 1.2) / 2; z = np.array([q - e * s - f * s, q + e * s - f * s, q + e * s + f * s, q - e * s + f * s])
            sh.add(z, unit(d * .9 + unit(z - (0, .5, 0)) * .4 + t * .2), cell('bush0', [0, 1, 1, 0], [0, 0, 1, 1]), np.column_stack([np.clip(.45 + .5 * z[:, 1] / 1.26, .3, 1), np.full(4, .5), np.full(4, np.clip(r.normal(.5, .2), 0, 1)), np.full(4, LEAF)]), [[0, 1, 2], [0, 2, 3]])
    return sh


SPECIES = {
    'date_palm': lambda s, l: date_palm(100 + s, l, trunk=8.0 + .5 * s, length=3.75 - .15 * s),
    'washington_palm': lambda s, l: washington_palm(200 + s, l, trunk=11.6 + .7 * s),
    'ficus': lambda s, l: broad(300 + s, l, 5.2, 3.75, 2.9, .3, 12, 1.45, ['ficus0', 'ficus1'], (.76, 1.5), (960, 112), tilt=.5, core=.84, lean=.12),
    'broadleaf': lambda s, l: broad(400 + s, l, 5.0, 3.35, 2.7, .2, 10, 1.15, ['broad0', 'broad1'], (.84, 1.5), (780, 108), tilt=.5, core=.8, open_=True, lean=.2),
    'cypress': lambda s, l: cypress(500 + s, l),
    'olive': lambda s, l: broad(600 + s, l, 3.3, 2.4, 1.8, .2, 11, .85, ['olive0', 'olive1'], (.64, 1.2), (720, 100), tilt=.6, core=.8, open_=True, lean=.15),
    'bush': lambda s, l: bush(700 + s, l),
    'hedge': lambda s, l: hedge(800 + s, l),
}


def grow():
    head, data, at, info = {'meshes': []}, [], 0, {}
    for name, f in SPECIES.items():
        for shape in range(2):
            for level in range(4 if shape == 0 else 2):               # far away one shape is enough
                p, n, uv, c, t = f(shape, level).arrays(); assert np.isfinite(p).all() and uv.min() >= 0 and uv.max() <= 1, name; a = {}
                for k, v in dict(POSITION=p, NORMAL=n, TEXCOORD_0=uv, COLOR_0=c).items(): b = v.astype(np.float32).tobytes(); a[k] = [at, v.shape[1]]; data.append(b); at += len(b)
                b = t.astype(np.uint32).tobytes(); head['meshes'].append(dict(name=f'{name}_{shape}_{level}', vertices=len(p), triangles=len(t), attributes=a, index=at)); data.append(b); at += len(b)
                info.setdefault(name, []).append((len(t), np.round(p.max(0) - p.min(0), 1).tolist()))
    os.makedirs(f'{CACHE}/raw', exist_ok=True); json.dump(head, open(f'{CACHE}/raw/trees.json', 'w')); open(f'{CACHE}/raw/trees.bin', 'wb').write(b''.join(data)); subprocess.run(['node', f'{HERE}/pack.mjs', f'{CACHE}/raw/trees.json', f'{OUT}/trees.glb'], check=True, capture_output=True, cwd=ROOT)
    for k, v in info.items(): print(f'{k:16s}', 'triangles', [a for a, _ in v], 'size', v[0][1])
    print('trees.glb', os.path.getsize(f'{OUT}/trees.glb') // 1000, 'kB')


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True); what = sys.argv[1:] or ['picture', 'shapes']
    if 'picture' in what: draw()
    if 'shapes' in what: grow()
