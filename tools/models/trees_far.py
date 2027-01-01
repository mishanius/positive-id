"""Draws every tree leaf by leaf for the far level, and writes all files of the shapes (run trees.py first).

    tools/models/.venv/bin/python -I tools/models/trees_far.py [photos|files]

Every shape is seen from AZ directions round it at two heights of the camera, and once from straight above: strips of pictures, all trees at the same number
of dots a metre. Two pages without light, one above the other in one flat picture, as blocks for phones (far.bin) and as far.webp for computers:
above  red, green = root of how light a leaf is (its tone, and what finds its way between the others), blue = matter: 0.06 wood, 0.3 dry leaf or flower,
       0.5 to 1 leaf from old to young
below  red, blue = direction from which it is lit, in the picture (right, up), green = cover
far.json says where each strip lies and how large it is, and how light a shape is in the sun, seen from above; trees.bin holds the two meshes for near by.
"""
import json, math, os, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter, uniform_filter

HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '..', '..', 'public', 'trees'); CACHE = os.path.join(HERE, 'cache'); sys.path[:0] = [HERE, os.path.join(HERE, '..', 'pack')]
from blocks import write_blocks
from buffers import write_meshes
from crowns import SHAPES, plant, unit

AZ, EL, EDGE, FINE = 9, (36, 57), 3, 4
# dots a metre: the largest at which the pictures are shown (FROM in src/view/objects/trees.ts), low things from nearer by
DOTS, DOTS_LOW = 6.7, 11
# the power that turns the numbers of the picture into light again (LIGHT in trees.ts)
LIGHT = 1.15


def strict(path, data):
    """json that every browser reads (no NaN), beside its place and then moved"""
    text = json.dumps(data, separators=(',', ':'), allow_nan=False); open(path + '.tmp', 'w').write(text); os.replace(path + '.tmp', path)


def views():
    """object space: right, up and towards the camera, for every picture of a shape; from above, up in the picture is -z"""
    for e in EL:
        for k in range(AZ): a, h = 2 * math.pi * k / AZ, math.radians(e); to = np.array([math.sin(a) * math.cos(h), math.sin(h), math.cos(a) * math.cos(h)]); right = unit(np.cross((0, 1, 0), to)); yield np.array([right, np.cross(to, right), to])
    yield np.array([[1., 0, 0], [0, 0, -1], [0, 1, 0]])


def draw(job):
    """all pictures of one shape: strips (height, width, 5) of brightness, matter, direction x and y, cover; and their sizes in metres"""
    kind, shape = job; p = plant(kind, shape); sky, n = p.light(p.middle, p.face); value = np.column_stack([p.bright(p.tone, sky), p.matter]); dots = DOTS_LOW if kind in ('bush', 'hedge', 'bougainvillea') else DOTS; V = list(views()); out = []
    for some in (V[:AZ], V[AZ:2 * AZ], V[2 * AZ:]):
        q = [p.quads @ R.T for R in some]; half = max(np.abs(v[..., 0]).max() for v in q); low, high = min(v[..., 1].min() for v in q), max(v[..., 1].max() for v in q)
        if len(some) == 1: half = np.hypot(p.quads[..., 0], p.quads[..., 2]).max(); low, high = -half, half      # it is turned in its own plane
        # whole blocks of eight dots for each picture, so that no block holds two trees
        w, h = (math.ceil((size * dots + 2 * EDGE) / 8) * 8 for size in (2 * half, high - low)); strip = []
        for R, v in zip(some, q):
            x = ((v[..., 0] / half * .5 + .5) * (w - 2 * EDGE) + EDGE) * FINE; y = ((high - v[..., 1]) / (high - low) * (h - 2 * EDGE) + EDGE) * FINE; im = Image.new('I', (w * FINE, h * FINE)); d = ImageDraw.Draw(im); corners = np.stack([x, y], 2).reshape(len(v), 8).tolist()
            for i in np.argsort(v[..., 2].mean(1)): d.polygon(corners[i], fill=int(i) + 1)
            i = np.asarray(im); hit = i > 0; box = lambda a: a.reshape(h, FINE, w, FINE, -1).mean((1, 3)); cover = box(hit[..., None].astype(float)); every = np.column_stack([value, (n @ R.T)[:, :2] * .5 + .5]); full = box(np.where(hit[..., None], every[np.maximum(i - 1, 0)], 0)); full[..., 0] = gaussian_filter(full[..., 0], .6) / np.maximum(gaussian_filter(cover[..., 0], .6), 1e-6) * cover[..., 0]      # a photograph shows no single leaves from there
            strip.append(np.dstack([full / np.maximum(cover, 1e-6), cover]))
        out.append((np.hstack(strip), [round(float(v), 3) for v in (half, low, high)]))
    return out


def light_of(mesh, leaves, R, dots=10):
    """how light a mesh of cards looks from a direction: the same number as for the picture from far, over the dots that it covers"""
    p, n, uv, c, t = mesh; q = p @ R.T; xy = (q[:, :2] - q[:, :2].min(0)) * dots + 1; w, h = (xy.max(0) + 2).astype(int); deep, out = np.full((h, w), -1e9), np.zeros((h, w)); m = n @ R.T
    for a, b, d in t:
        x0, y0 = np.floor(np.minimum(np.minimum(xy[a], xy[b]), xy[d])).astype(int); x1, y1 = np.ceil(np.maximum(np.maximum(xy[a], xy[b]), xy[d])).astype(int) + 1; X, Y = np.meshgrid(np.arange(x0, x1) + .5, np.arange(y0, y1) + .5); u, v = xy[b] - xy[a], xy[d] - xy[a]; area = u[0] * v[1] - u[1] * v[0]
        if abs(area) < 1e-6: continue
        r, s = ((X - xy[a, 0]) * v[1] - (Y - xy[a, 1]) * v[0]) / area, ((Y - xy[a, 1]) * u[0] - (X - xy[a, 0]) * u[1]) / area; k = np.stack([1 - r - s, r, s], 2); at = k @ uv[[a, b, d]]; i = (np.clip(at, 0, .999) * leaves.shape[0]).astype(int); leaf = leaves[i[..., 1], i[..., 0]] / 255; z = k @ q[[a, b, d], 2]; piece = (slice(y0, y1), slice(x0, x1)); hit = (k >= 0).all(2) & (z > deep[piece]) & ((c[a, 3] < .6) | (leaf[..., 1] > .42)); deep[piece] = np.where(hit, z, deep[piece])
        out[piece] = np.where(hit, 1.5 * (np.sqrt(.3 + .733 * np.clip(leaf[..., 0] + (c[a, 2] - .5) * .6, 0, 1.1)) * (k @ c[[a, b, d], 0])) ** LIGHT * np.clip(k @ m[[a, b, d], 2], .2, 1), out[piece])
    return out[deep > -1e8].mean()


def shelves(sizes, wide):
    """strips (width, height) on a page of that width, the high ones first: height of the page, and the corner of each strip"""
    left, at, y = sorted(range(len(sizes)), key=lambda i: (-sizes[i][1], -sizes[i][0])), {}, 0
    while left:
        x, high = 0, sizes[left[0]][1]
        for i in list(left):
            if x + sizes[i][0] <= wide: at[i] = (x, y); x += sizes[i][0]; left.remove(i)
        y += high
    return y, at


def photos():
    with ProcessPoolExecutor(4) as pool: drawn = [strip for shape in pool.map(draw, SHAPES) for strip in shape]
    sizes = [strip.shape[1::-1] for strip, _ in drawn]; W = min(range(max(w for w, _ in sizes), 2049, 8), key=lambda w: w * shelves(sizes, w)[0]); H, places = shelves(sizes, W); page = np.zeros((H, W, 5)); names = [f'{kind}_{shape}' for kind, shape in SHAPES]; info = {'page': [W, 2 * H], 'edge': EDGE, 'shapes': {n: [] for n in names}}
    for i, (strip, size) in enumerate(drawn): (x, y), (w, h) = places[i], sizes[i]; page[y:y + h, x:x + w] = strip; info['shapes'][names[i // 3]].append([*size, x, y, w // (AZ if i % 3 < 2 else 1), h])
    cover = page[..., 4].copy(); full = page[..., :4]; c = cover.copy()
    for r in (1, 2, 4, 8): # what lies beside a tree takes its colour, so that no edge gets dark
        w = uniform_filter(np.where(c > .02, c, 0), 2 * r + 1)[..., None]; v = uniform_filter(np.where(c[..., None] > .02, full * c[..., None], 0), (2 * r + 1, 2 * r + 1, 1)); gap = (c <= .02)[..., None] & (w > 1e-3); full = np.where(gap, v / np.maximum(w, 1e-3), full); c = np.where((c <= .02) & (w[..., 0] > 1e-3), .0201, c)
    # where there is no tree at all, one quiet tone: it packs away
    hit = cover > .5; full = np.where((c <= .02)[..., None], [*full[hit, :2].mean(0), .5, .5], full); np.savez(f'{CACHE}/far.npz', page=(np.dstack([full, cover]) * 255 + .5).astype(np.uint8), info=np.array(json.dumps(info)))
    print(W, 'x', H, 'filled', round(sum(a * b for a, b in sizes) / W / H, 2), 'cover', round(float(cover.mean()), 3), 'brightness', round(float((full[hit, 0] ** 2).mean() * 1.5), 3))


def files():
    raw = np.load(f'{CACHE}/far.npz'); page, info = raw['page'], json.loads(str(raw['info'])); bright, matter, x, y, cover = (page[..., i] for i in range(5)); full = np.vstack([np.dstack([bright, bright, matter]), np.dstack([x, cover, y])]); f = f'{OUT}/far.webp'; Image.fromarray(full).save(f + '.tmp', 'WEBP', quality=82, method=6, use_sharp_yuv=True); os.replace(f + '.tmp', f); print('far.webp', os.path.getsize(f) // 1000, 'kB')
    # a dense crown is dark because of its shade, but the colour that the map knows has that in it already: so every shape says how light it is
    info['light'] = {}
    for name, (*_, (half, _, _, x0, y0, w, h)) in info['shapes'].items(): p = page[y0:y0 + h, x0:x0 + w].astype(float) / 255; n = p[..., 2:4] * 2 - 1; info['light'][name] = round(float((p[..., 4] * p[..., 0] ** LIGHT * 1.5 * np.sqrt(np.maximum(1 - (n ** 2).sum(2), .04))).sum() / p[..., 4].sum()), 4)
    print('light', info['light'])
    # in the smaller levels every dot counts as much as it covers; after that the cover goes to its channel, in the lower half
    lower = lambda v: np.arange(len(v))[:, None] >= len(v) / 2; size = write_blocks(f'{OUT}/far.bin', [np.dstack([full, np.vstack([cover, cover])])], (8, 8), False, True, last=lambda v, _: np.dstack([v[..., 0], np.where(lower(v), v[..., 3], v[..., 1]), v[..., 2], np.full_like(v[..., 3], 255)])); print('far.bin', size // 1000, 'kB'); strict(f'{OUT}/far.json', info)
    # cards are not leaves: each mesh is made as light as the picture from far, or the tree would flash up or go dark when one turns into the other
    raw = np.load(f'{CACHE}/trees.npz'); leaves = np.asarray(Image.open(f'{OUT}/leaves.webp').convert('RGB')).astype(float); above = list(views())[-1]; ready, gains = {}, []
    for k, s in SHAPES:
        for level in (1, 0):
            mesh = [raw[f'{k}_{s}_{level}/{i}'] for i in range(5)]; gain = (info['light'][f'{k}_{s}'] / light_of(mesh, leaves, above)) ** (1 / LIGHT); gains.append(gain); mesh[3] = np.column_stack([np.clip(mesh[3][:, 0] * gain / 1.6, 0, 1), mesh[3][:, 1:]]); ready[f'{k}_{s}_{level}'] = (*mesh, None)
    print('meshes made lighter by', np.round(np.percentile(gains, [0, 25, 50, 75, 100]), 2)); write_meshes(f'{OUT}/trees.bin', ready, 16, grain=32, turns=15, shades=31)


if __name__ == '__main__':
    what = sys.argv[1:] or ['photos', 'files']
    if 'photos' in what: photos()
    if 'files' in what: files()
