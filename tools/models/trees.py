"""Makes public/trees: every tree of the city, drawn and grown by this program, no foreign models.

    tools/models/.venv/bin/python -I tools/models/trees.py [picture|shapes]        then trees_far.py, which photographs them and writes the files of the shapes

leaves.webp (computers) and leaves.bin (phones, as blocks) hold data, not colours: red = light or dark, green = cover (cut out), blue = young and yellow or
old and dark. The colours of a species are in src/view/objects/trees.ts. One mesh for each <species>_<shape>_<level>. Vertex colours: r shade inside the
crown, g how much the wind moves it, b light or dark leaf, a matter: 1 leaf, 0.75 dry leaf, 0.5 closed mass of leaves, 0.25 bark, 0 palm bark.
The size of the crowns at scale 1 is fixed: the simulation uses the same numbers for what hides a target (CROWNS in src/sim/world.ts).
"""
import math, os, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import uniform_filter

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, '..', '..'); sys.path[:0] = [HERE, os.path.join(HERE, '..', 'pack')]
from blocks import resize, write_blocks
from crowns import SHAPES, plant, unit

OUT = os.path.join(ROOT, 'public', 'trees'); CACHE = os.path.join(HERE, 'cache')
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
    # every leaf counts in the smaller levels as much as it covers
    a = np.asarray(im); small = resize(np.dstack([a, a[..., 1]]), 256, 256, False); write_blocks(f'{OUT}/leaves.bin', [small], (5, 5), False, True, last=lambda v, _: np.dstack([v[..., 0], v[..., 3], v[..., 2], np.full_like(v[..., 3], 255)]))
    print('leaves.webp', os.path.getsize(f'{OUT}/leaves.webp') // 1000, 'kB; cover', {k: round(float(page[y:y + h, x:x + w, 1].mean()), 2) for k, (x, y, w, h) in CELL.items()})


# ------------------------------------------------------------------------------------------------ building

class Shape:
    def __init__(s): s.p, s.n, s.uv, s.c, s.t, s.at = [], [], [], [], [], 0
    def add(s, p, n, uv, c, t): k = len(p); s.p.append(np.asarray(p, float)); s.n.append(np.broadcast_to(np.asarray(n, float), (k, 3)).copy()); s.uv.append(np.asarray(uv, float)); s.c.append(np.broadcast_to(np.asarray(c, float), (k, 4)).copy()); s.t.append(np.asarray(t, int) + s.at); s.at += k
    def arrays(s): n = np.concatenate(s.n); return np.concatenate(s.p), n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9), np.concatenate(s.uv), np.clip(np.concatenate(s.c), 0, 1), np.concatenate(s.t)


def cell(k, u, v, edge=3): x, y, w, h = CELL[k]; return np.stack([(x + edge + np.asarray(u) * (w - 2 * edge)) / N, (y + edge + np.asarray(v) * (h - 2 * edge)) / N], -1)


def stem(sh, line, radii, sides, k, colour, turns=1., sway=0.):
    """a round stem along a line of points"""
    line = np.asarray(line, float); d = unit(np.gradient(line, axis=0)); u = unit(np.cross(d, (.31, .05, .95))); v = np.cross(d, u); a = np.linspace(0, 2 * math.pi, sides + 1); m = len(line); length = np.r_[0, np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))]
    ring = np.cos(a)[None, :, None] * u[:, None] + np.sin(a)[None, :, None] * v[:, None]; p = line[:, None] + ring * np.asarray(radii)[:, None, None]; w = np.linspace(0, 1, m)
    # the picture repeats upwards: there and back again, so that no seam shows
    up = np.abs((length * turns) % 2 - 1); uv = cell(k, np.tile(np.linspace(0, 1, sides + 1), (m, 1)), np.tile(up[:, None], (1, sides + 1)), 5); c = np.tile(np.array([*colour])[None, None], (m, sides + 1, 1)).astype(float); c[..., 1] = (w[:, None] * sway)
    t = [[i * (sides + 1) + j, (i + 1) * (sides + 1) + j, (i + 1) * (sides + 1) + j + 1] for i in range(m - 1) for j in range(sides)] + [[i * (sides + 1) + j, (i + 1) * (sides + 1) + j + 1, i * (sides + 1) + j + 1] for i in range(m - 1) for j in range(sides)]
    sh.add(p.reshape(-1, 3), ring.reshape(-1, 3), uv.reshape(-1, 2), c.reshape(-1, 4), t)


def quad(sh, at, across, along, half, n, k, c):
    """a flat piece with a picture of leaves on it, `half` as wide and as long to each side"""
    a, b = across * half, along * half; sh.add([at - a - b, at + a - b, at + a + b, at - a + b], n, cell(k, [0, 1, 1, 0], [0, 0, 1, 1]), c, [[0, 1, 2], [0, 2, 3]])


OCTA = np.array([(1, 0, 0), (0, 1, 0), (-1, 0, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)], float); SIDES = [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4), (1, 0, 5), (2, 1, 5), (3, 2, 5), (0, 3, 5)]
# picture of the leaves, half the size of a card against the clump, cards for a clump of middle size on both levels
LEAVES = {'ficus': (['ficus0', 'ficus1'], .5, 40, 3), 'sycamore': (['ficus0', 'ficus1'], .5, 40, 4), 'broadleaf': (['broad0', 'broad1'], .56, 40, 4), 'eucalyptus': (['olive0', 'olive1'], .54, 40, 4), 'olive': (['olive0', 'olive1'], .56, 40, 4), 'pine': (['cypress0'], .54, 38, 4), 'cypress': (['cypress0'], .72, 16, 3), 'bush': (['bush0'], .66, 14, 2), 'bougainvillea': (['bush0'], .62, 14, 2)}


def crown(p, level):
    """clumps of leaf cards round a dark middle, on the limbs of the plant"""
    k, r = p.k, np.random.default_rng([p.shape, level, len(p.size)]); sh = Shape(); pictures, half, *many = LEAVES[p.kind]; top = p.quads[..., 1].max(); flower = p.kind == 'bougainvillea'
    sway = lambda q: np.clip(.45 * np.hypot(q[..., 0], q[..., 2]) / k['wide'] + .5 * q[..., 1] / top, 0, 1)
    for i in range(1, len(p.nodes)):
        j = p.back[i]; thick = min(p.thick[j], p.thick[i] * 1.4)
        if thick > (.03 if level == 0 else .1 * k['thick'] / .3): stem(sh, [p.nodes[j], p.nodes[i]], [thick, p.thick[i]], (6 if i < 3 else 4 if thick > .08 else 3) if level == 0 else 3, 'bark', (.5, 0, .5, BARK), .7)
    corners, faces, jobs = [], [], []; share = (p.size / p.size.mean()) ** 1.5; bare = len(np.concatenate(sh.t)) if sh.t else 0; many = np.maximum(2 - level, np.round(share * min(many[level], ((2600, 400)[level] - bare - 8 * len(share)) / 2 / share.sum()))).astype(int)      # no more than so many triangles
    for i in range(len(p.size)):
        q = p.at[i] + OCTA * p.axes[i] * (.5 if level == 0 else .74); n = unit(OCTA + (0, .3, 0)); jobs.append(('core', i, len(corners), q)); corners += list(q); faces += list(n)
        for c in range(many[i]):
            d = unit(r.normal(size=3) + .55 * unit(p.at[i] - (0, k['y'] - .3 * k['high'], 0)) + (0, .35, 0)); loose = level == 0 and r.random() < .3; at = p.at[i] + d * p.axes[i] * (r.uniform(1, 1.4) if loose else r.uniform(.6, .95) if level == 0 else .66); n = unit(.8 * d + (0, .3, 0) + r.normal(0, .5 if level == 0 else .25, 3)); across = unit(np.cross(n, r.normal(size=3))); jobs.append(('card', i, len(corners), at, across, np.cross(n, across), .68 if loose else 1.)); corners.append(at); faces.append(unit(.8 * d + (0, .25, 0)))
    sky, n = p.light(np.array(corners), np.array(faces)); sky = sky ** .6
    for kind, i, a, q, *turn in jobs:
        if kind == 'core': sh.add(q, n[a:a + 6], cell('mass', OCTA[:, 0] * .4 + .5, OCTA[:, 1] * .3 + OCTA[:, 2] * .15 + .5), np.column_stack([sky[a:a + 6], sway(q), np.full(6, p.pale[i]), np.full(6, MASS)]), SIDES)
        else: old = flower and r.random() < .75; quad(sh, q, turn[0], turn[1], (half if level == 0 else half * 1.95) * p.size[i] ** .7 * r.uniform(.85, 1.2) * turn[2], n[a], pictures[r.integers(len(pictures))], (sky[a], sway(q), np.clip(p.pale[i] + r.normal(0, .08), 0, 1), DRY if old else LEAF))
    return sh


def palm(p, level):
    """the fronds of the plant, each one a strip with a picture of its leaflets, or a folded fan"""
    r = np.random.default_rng([p.shape, level, 5]); sh = Shape(); date = p.kind == 'date_palm'; t = np.linspace(0, 1, 9); steps = np.linspace(0, 1, (7, 4)[level]); stem(sh, np.column_stack([np.interp(steps, t, p.trunk[:, i]) for i in range(3)]), np.interp(steps, t, p.radii), (9, 5)[level], 'ring', (.62, 0, .55, RING if date else BARK), .62 if date else .5, .3)
    fronds = p.fronds if level == 0 else [f for i, f in enumerate(p.fronds) if i % 8 not in (2, 5, 7)]
    for line, side, turn, old in fronds:
        if date:
            m = (6, 4)[level]; u = np.linspace(0, 1, m); pos = np.column_stack([np.interp(u, np.linspace(0, 1, len(line)), line[:, i]) for i in range(3)]); tan = unit(np.gradient(pos, axis=0)); up = unit(np.cross(side, tan)); up *= np.sign(up[:, 1:2] + 1e-6); wide = .5 if level == 0 else .6
            for q, v in ((-1, 0.), (1, 1.)):
                wing = side * q * math.cos(.5 + q * turn) + up * math.sin(.5 + q * turn); z = np.concatenate([pos, pos + wing * wide]); sky, n = p.light(z, np.concatenate([up, unit(up + .35 * wing)]))
                sh.add(z, n, cell('frond', np.r_[u, u] * .985 + .01, np.r_[np.full(m, .5), np.full(m, v)], 2), np.column_stack([sky ** .6, .4 + .6 * np.r_[u, u] ** 1.4, np.full(2 * m, .5 - .12 * old), np.full(2 * m, DRY if old > .92 else LEAF)]), [[j, j + 1, m + j + 1] for j in range(m - 1)] + [[j, m + j + 1, m + j] for j in range(m - 1)])
        else:
            head, at, tip = line; d = unit(tip - at); size = np.linalg.norm(tip - at); dry = old >= 1; drop = np.array([0, -.05 if dry else -.3, 0]); a = at - d * .22; z = np.array([a - side * size * .56 + turn * .06, a, a + side * size * .56 + turn * .06, tip - side * size * .5 + drop * 1.5, tip + drop, tip + side * size * .5 + drop * 1.5]); sky, n = p.light(z, np.tile(unit(turn + .3 * d), (6, 1)))
            sh.add(z, n, cell('fan', [0, .5, 1, 0, .5, 1], [1, 1, 1, .03, .03, .03], 2), np.column_stack([sky ** .6, [.5, .4, .5, 1, .9, 1], np.full(6, .5 - .16 * (old % 1)), np.full(6, DRY if dry else LEAF)]), [[0, 1, 4], [0, 4, 3], [1, 2, 5], [1, 5, 4]])
            if level == 0: b = side * .02; sh.add([head - b, head + b, at + b, at - b], turn, cell('bark', [.4, .5, .5, .4], [0, 0, 1, 1]), (.6, .3, .6, BARK), [[0, 1, 2], [0, 2, 3]])
    if date:
        for i in range((5, 3)[level]): a = i * 2.1 + r.random(); q = p.head + (math.cos(a) * .5, -.55 + r.normal(0, .08), math.sin(a) * .5); quad(sh, q, np.array([-math.sin(a), 0, math.cos(a)]), np.array([0, -1., 0]), .32, unit((math.cos(a), .5, math.sin(a))), 'dates', (.6, .3, .9, DRY))
    return sh


def hedge(p, level):
    """a block of leaves with loose ones all over it"""
    r = np.random.default_rng(level); sh = Shape(); half = np.array(p.k['half']); n, size = (330, 60)[level], (.17, .36)[level]; faces = [((0, 1, 0), half[0] * half[2] * 1.5), ((1, 0, 0), half[1] * half[2]), ((-1, 0, 0), half[1] * half[2]), ((0, 0, 1), half[0] * half[1]), ((0, 0, -1), half[0] * half[1])]; total = sum(a for _, a in faces)
    for d, a in faces:
        d = np.array(d, float); u = np.array([0, 0, 1.]) if abs(d[2]) < .5 else np.array([1., 0, 0]); w = np.cross(d, u); c = np.array([0, .64, 0]) + d * half * .93; hu, hw = (half * np.abs(u)).sum(), (half * np.abs(w)).sum(); z = np.array([c - u * hu * .93 - w * hw * .93, c + u * hu * .93 - w * hw * .93, c + u * hu * .93 + w * hw * .93, c - u * hu * .93 + w * hw * .93]); sky, m = p.light(z, np.tile(d, (4, 1)))
        sh.add(z, m, cell('mass', [0, 1, 1, 0], [0, 0, 1, 1], 2), np.column_stack([sky ** .6 * .8, np.full(4, .2), np.full(4, .5), np.full(4, MASS)]), [[0, 1, 2], [0, 2, 3]] if np.dot(np.cross(z[1] - z[0], z[2] - z[0]), d) > 0 else [[0, 2, 1], [0, 3, 2]])
        for _ in range(int(n * a / total)):
            q = c + u * r.uniform(-1, 1) * hu + w * r.uniform(-1, 1) * hw + d * r.uniform(-.02, .05); q[1] = max(q[1], .12); m = unit(d + r.normal(0, .35, 3)); e = unit(np.cross(m, r.normal(size=3))); sky, m = p.light(q[None], unit(d + (0, .3, 0))[None]); quad(sh, q, e, np.cross(unit(d), e), size * r.uniform(.8, 1.2), m[0], 'bush0', (sky[0] ** .6, .4, np.clip(r.normal(.5, .15), 0, 1), LEAF))
    return sh


def grow():
    """both meshes of every shape, and the plants themselves for the pictures from far"""
    out = {}
    for kind, shape in SHAPES:
        p = plant(kind, shape); build = palm if 'palm' in kind else hedge if kind == 'hedge' else crown; counts = []
        for level in range(2): made = build(p, level).arrays(); counts.append(len(made[4])); assert np.isfinite(made[0]).all() and made[2].min() >= 0 and made[2].max() <= 1, kind; out.update({f'{kind}_{shape}_{level}/{i}': a for i, a in enumerate(made)})
        print(f'{kind} {shape}: {counts[0]} and {counts[1]} triangles, {len(p.quads)} leaves, size', np.round(np.ptp(p.quads.reshape(-1, 3), 0), 1).tolist(), flush=True)
    os.makedirs(CACHE, exist_ok=True); np.savez(f'{CACHE}/trees.npz', **out)


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True); what = sys.argv[1:] or ['picture', 'shapes']
    if 'picture' in what: draw()
    if 'shapes' in what: grow()
