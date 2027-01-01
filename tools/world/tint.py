"""The colour of the bare ground, spot by spot, as the real place has it: factors for the colours that the drawing uses. Reads the two pictures from above that the
survey keeps at home, and a finished map; writes tint.json beside it. Only the tool that bakes the ground reads that.

    .venv/bin/python tint.py FOLDER [PLAN]

Each number is a factor times 100 in linear light, red, green, blue, row by row from north to south: the real colour divided by the middle colour that the drawing
gives to the kind of ground that lies there. PLAN is a folder with the drawing's own view of the square from above, without light and shade: q0.png to q3.png,
north-west, north-east, south-west, south-east, 700 x 700 m each; without it the middle of the real colours takes its place. Houses with their shadows, crowns
with theirs, and cars are left out; gaps are filled from the neighbours, and where nobody can know it is 100.

`scrub`, only for the square: how many per cent of the open ground are covered by low dark plants that the map does not have as bushes of their own.
"""
import json
import pathlib
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import binary_dilation, gaussian_filter

from geo import HERE
from pack import LAYERS, Triangles, raster
from things import CROWN

SHIFT = (-0.5, 1.8)         # metres: where the ground of the map lies in the pictures, east and south
LEAN = (0.0, -0.305)        # a roof lies so much farther east and south for every metre of its height
SHADE = (-0.52, -0.179)     # and the end of its shadow: the sun stood in the east-south-east, 61 degrees high
LEAST, MOST = 0.55, 1.7     # for a single cell; where a whole stretch is dark, like the scrub behind the beach, it may go down to
DARK = 0.22
SKIP = ('water', 'court', 'playground', 'parking')     # have a colour of their own, or cars stand on them: those are like the ground beside them
LINEAR = np.array([c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in np.arange(256) / 255], np.float32)


def hexed(v) -> str:
    return '#' + ''.join(f'{int(round(255 * min(1, c * 12.92 if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055))):02x}' for c in v)


def shrink(picture: np.ndarray, half: float, size: float, cell: float) -> np.ndarray:
    """Mean light of every map cell, linear; NaN outside the picture. `half`: of the picture, `size`: of the map part, metres."""
    k = len(picture) / (2 * half)           # pixels a metre
    step, n = int(round(k * cell)), int(round(2 * size / cell))
    i0, j0 = (int(round((half - size + s) * k)) for s in (SHIFT[1], SHIFT[0]))
    out = np.full((n, n, 3), np.nan, np.float32)
    rows = [i for i in range(n) if 0 <= i0 + i * step and i0 + (i + 1) * step <= len(picture)]
    cols = [j for j in range(n) if 0 <= j0 + j * step and j0 + (j + 1) * step <= len(picture)]
    a, b = j0 + cols[0] * step, j0 + (cols[-1] + 1) * step
    for i in rows:
        part = LINEAR[np.asarray(picture[i0 + i * step:i0 + (i + 1) * step, a:b])]
        out[i, cols[0]:cols[-1] + 1] = part.reshape(step, len(cols), step, 3).mean((0, 2))
    return out


def covered(city: dict, crowns: list, half: float, cell: float) -> np.ndarray:
    """Where one does not see the ground in the sun: walls and roofs, crowns, and the shadows of both."""
    n = int(round(2 * half / cell))
    img = Image.new('1', (n, n))
    d = ImageDraw.Draw(img)
    for b in city['buildings']:
        p = np.array(b['p']).reshape(-1, 2)
        if np.abs(p).min() > half + 90 or np.abs(p.mean(0)).max() > half + 90:
            continue
        for way in (LEAN, SHADE):
            for t in np.linspace(0, b['h'], max(2, int(b['h'] / 1.2))):
                d.polygon([((x + way[0] * t + half) / cell, (z + way[1] * t + half) / cell) for x, z in p], fill=1)
    for x, z, w in crowns:
        r, high = 0.7 * w + 0.4, 0.9 * w + 1.2
        for t in np.linspace(0, high, 4):
            u, v, q = (x + SHADE[0] * t + half) / cell, (z + SHADE[1] * t + half) / cell, r * (1 if t < high else 0.8) / cell
            d.ellipse((u - q, v - q, u + q, v + q), fill=1)
    return binary_dilation(np.asarray(img), iterations=max(1, int(round(0.8 / cell))))


def measure(light: np.ndarray, kinds: np.ndarray, hidden: np.ndarray, middle: dict, many: int) -> np.ndarray:
    """Factors for cells of `many` x `many` small ones."""
    ratio = np.full(light.shape, np.nan, np.float32)
    for k, name in enumerate(LAYERS):
        if name not in SKIP:
            m = (kinds == k) & ~hidden
            ratio[m] = light[m] / middle[name]
    ratio[(ratio.mean(-1) < 0.3) | (ratio.mean(-1) > 3.5)] = np.nan       # a shadow or a white roof that no map knows
    n = len(ratio) // many
    part = ratio.reshape(n, many, n, many, 3).transpose(0, 2, 1, 3, 4).reshape(n, n, many * many, 3)
    seen = np.isfinite(part[..., 0]).mean(-1)
    with np.errstate(all='ignore'):
        value = np.log(np.nan_to_num(np.nanmedian(part, axis=2), nan=1.0))
    sure = np.clip(seen / 0.2, 0, 1) * (seen > 0.03)
    def spread(s: float) -> tuple[np.ndarray, np.ndarray]:
        w = gaussian_filter(sure, s)
        return np.stack([gaussian_filter(value[..., c] * sure, s) for c in range(3)], -1) / np.maximum(w, 1e-6)[..., None], w
    near, a = spread(0.8)
    wide, b = spread(2.2)
    trust = np.clip(a / 0.35, 0, 1)[..., None]
    out = (near * trust + wide * (1 - trust)) * np.clip(b / 0.05, 0, 1)[..., None]
    return np.clip(np.exp(out), np.clip(0.8 * np.exp(wide), DARK, LEAST), MOST)


def scrub(inner, city: dict, ground: Triangles) -> np.ndarray:
    """Spots on bare earth, sand and grass that are darker than the ground around them, where the map has no crown: per cent for every 8 m; what one cannot see
    is like the cells beside it."""
    light, cell = shrink(inner, 690.0, 692.0, 0.25), 0.25
    kinds = np.repeat(np.repeat(raster(ground, 692.0, 0.5), 2, 0), 2, 1)
    crowns = [(t[0], t[1], t[3] * CROWN.get(city['species'][t[2]], 2.4) / 1.4) for t in city['trees'] if max(abs(t[0]), abs(t[1])) < 720]
    free = (np.isin(kinds, [LAYERS.index(k) for k in ('soil', 'sand', 'grass')]) & ~covered(city, crowns, 692.0, cell) & np.isfinite(light[..., 0])).astype(np.float32)
    grey = np.nan_to_num(light @ np.array([0.2126, 0.7152, 0.0722], np.float32))
    blur = lambda a, metres: gaussian_filter(a, metres / cell, truncate=2.5)
    dark = (blur(grey, 0.3) < 0.72 * blur(grey * free, 5.0) / np.maximum(blur(free, 5.0), 1e-3)) * free
    n = len(light) // 32
    part = lambda a: a.reshape(n, 32, n, 32).mean((1, 3))
    seen, spots = part(free), part(dark)
    return 100 * gaussian_filter(spots, 0.6) / np.maximum(gaussian_filter(seen, 0.6), 0.02)


def drawn(folder: pathlib.Path) -> np.ndarray:
    """The view of the square that the drawing makes, as light, one number for every half metre within 692 m."""
    q = [np.asarray(Image.open(folder / f'q{i}.png').convert('RGB')) for i in range(4)]
    whole = np.vstack([np.hstack(q[:2]), np.hstack(q[2:])])
    k = len(whole) // 1400 // 2             # pixels in half a metre
    light = LINEAR[whole].reshape(len(whole) // k, k, len(whole) // k, k, 3).mean((1, 3))
    return light[16:-16, 16:-16]


def main(folder: pathlib.Path, plan: pathlib.Path | None = None) -> None:
    city = json.loads((folder / 'city.json').read_text())
    facts = json.loads((folder / 'facts.json').read_text())
    ground = Triangles(city, (folder / 'ground.bin').read_bytes())
    cache = HERE.parent / 'survey' / 'cache'
    inner, ring = (np.load(cache / f'{name}.npy', mmap_mode='r') for name in ('inner', 'ring'))
    near_trees = [(t[0], t[1], t[2]) for t in facts['trees'] if t[5] >= 0.3]
    far_trees = [(t[0], t[1], t[2]) for t in facts['ring']['trees']]

    light, kinds = shrink(inner, 690.0, 692.0, 0.5), raster(ground, 692.0, 0.5)
    hidden = covered(city, near_trees, 692.0, 0.5) | ~np.isfinite(light[..., 0])
    middle = {name: np.median(light[(kinds == k) & ~hidden], axis=0) for k, name in enumerate(LAYERS) if name not in SKIP}
    if plan:
        game, size = drawn(plan), {name: int(((kinds == k) & ~hidden).sum()) for k, name in enumerate(LAYERS) if name not in SKIP}
        mine = {name: np.median(game[(kinds == k) & ~hidden], axis=0) for k, name in enumerate(LAYERS) if name not in SKIP}
        # how much brighter the real picture is as a whole says nothing: that is its sun and its camera
        sun = np.exp(sum(size[n] * np.log(middle[n] / mine[n]) for n in middle) / sum(size.values()))
        print('the drawing beside the real place, middle colours in the same light:', {n: f'{hexed(mine[n] * sun)} {hexed(middle[n])} {np.round(middle[n] / mine[n] / sun, 2).tolist()}' for n in middle})
        middle = {n: mine[n] * sun for n in mine}
    near = measure(light, kinds, hidden, middle, 16)

    # the other picture was taken in another light: compare both where they show the same place
    wide, kinds = shrink(ring, 1590.0, 1600.0, 1.0), raster(ground, 1600.0, 1.0)
    same = wide[1600 - 680:1600 + 680, 1600 - 680:1600 + 680]
    both = light[24:-24, 24:-24].reshape(1360, 2, 1360, 2, 3).mean((1, 3))
    gain = np.nanmedian(same / both, axis=(0, 1))
    hidden = covered(city, near_trees + far_trees, 1600.0, 1.0) | ~np.isfinite(wide[..., 0])
    far = measure(wide / gain, kinds, hidden, middle, 16)
    pack_up = lambda f: [int(v) for v in np.rint(f * 100).ravel()]
    low = scrub(inner, city, ground)
    out = {'stamp': city['stamp'], 'near': {'cell': 8, 'x0': -692, 'z0': -692, 'n': len(near), 'rgb': pack_up(near), 'scrub': [int(v) for v in np.rint(low).ravel()]}, 'far': {'cell': 16, 'x0': -1600, 'z0': -1600, 'n': len(far), 'rgb': pack_up(far)}}
    part = folder / 'tint.part'
    part.write_text(json.dumps(out, separators=(',', ':')))
    part.rename(folder / 'tint.json')
    print('the two pictures differ by', gain.round(3))
    for name, f in (('near', near), ('far', far)):
        print(name, f.shape[0], 'cells a side; factors 5%, 50%, 95%:', np.percentile(f, [5, 50, 95], axis=(0, 1)).round(2).tolist())


if __name__ == '__main__':
    main(*map(pathlib.Path, sys.argv[1:3]))
