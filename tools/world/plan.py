"""Draws the finished files as a plan, to look at.

    .venv/bin/python plan.py [out.png] [x z half-width pixels]      # default: the whole square, 4000 pixels
"""
import json
import math
import sys

import numpy as np
from PIL import Image, ImageDraw

from geo import CACHE, HERE

WORLD = HERE.parent.parent / 'public' / 'world'
LAYER = {'asphalt': (88, 88, 92), 'parking': (122, 120, 124), 'pavement': (205, 196, 184), 'plaza': (224, 210, 186), 'path': (232, 222, 200),
         'grass': (122, 152, 84), 'soil': (178, 156, 118), 'sand': (236, 214, 158), 'court': (70, 120, 170), 'playground': (214, 110, 90),
         'water': (72, 126, 160)}
KIND = {'tower': (90, 60, 120), 'slab': (214, 120, 60), 'villa': (240, 190, 90), 'public': (60, 130, 130), 'commercial': (200, 60, 100),
        'industrial': (110, 110, 110), 'kiosk': (250, 240, 60)}
CURB = {'grey': (150, 150, 150), 'redwhite': (230, 20, 20), 'bluewhite': (30, 60, 230)}
WALK = {0: (0, 90, 200), 1: (220, 0, 160), 2: (0, 120, 60), 3: (0, 190, 190)}


def load(folder=WORLD):
    city = json.loads((folder / 'city.json').read_text())
    return city, (folder / 'ground.bin').read_bytes()


def mesh(blob: bytes, entry: dict):
    v = np.frombuffer(blob, np.float32, entry['vertices'] * 3, entry['vertexByte']).reshape(-1, 3)
    t = np.frombuffer(blob, np.uint32, entry['indices'], entry['indexByte']).reshape(-1, 3)
    return v, t


def draw(city, blob, cx=0.0, cz=0.0, half=None, size=4000, show=('buildings', 'kerbs', 'marks', 'lanes', 'walks', 'parking', 'trees', 'props', 'doors')):
    half = half or city['half'] + 80
    k = size / (2 * half)
    X = lambda x: (x - cx + half) * k
    Z = lambda z: (z - cz + half) * k
    img = Image.new('RGB', (size, size), (255, 0, 255))      # magenta: a hole in the ground
    d = ImageDraw.Draw(img)
    flat = lambda p: [(X(p[i]), Z(p[i + 1])) for i in range(0, len(p), 2)]
    for e in city['ground']:
        v, t = mesh(blob, e)
        a = v[t]
        inside = (a[:, :, 0].max(1) > cx - half) & (a[:, :, 0].min(1) < cx + half) & (a[:, :, 2].max(1) > cz - half) & (a[:, :, 2].min(1) < cz + half)
        for tri in a[inside]:
            d.polygon([(X(q[0]), Z(q[2])) for q in tri], fill=LAYER[e['layer']])
    line = max(1, round(0.12 * k))
    if 'parking' in show:
        for x, z, h, *_ in city['parking']:
            f, s = (math.sin(h), math.cos(h)), (math.cos(h), -math.sin(h))
            d.polygon([(X(x + f[0] * a + s[0] * b), Z(z + f[1] * a + s[1] * b)) for a, b in ((2.1, 0), (1.2, .85), (-2.1, .85), (-2.1, -.85), (1.2, -.85))], fill=(170, 176, 190))
    if 'marks' in show:
        for kind, x, z, h, length, width in city['marks']:
            f, s = (math.sin(h), math.cos(h)), (math.cos(h), -math.sin(h))
            a, b = length / 2, max(width / 2, 0.5 / k)
            colour = (255, 255, 255) if kind != 6 else (255, 230, 90)
            d.polygon([(X(x + f[0] * i + s[0] * j), Z(z + f[1] * i + s[1] * j)) for i, j in ((a, b), (a, -b), (-a, -b), (-a, b))], fill=colour)
    if 'kerbs' in show:
        for c in city['curbs']:
            d.line(flat(c['p']), fill=CURB[c['c']], width=max(1, round(0.25 * k)))
    if 'trees' in show:
        crown = {'date_palm': 3, 'washington_palm': 2, 'ficus': 3.2, 'broadleaf': 3, 'cypress': 1, 'olive': 2.2, 'bush': 0.9, 'hedge': 0.9}
        for x, z, s, scale, _ in city['trees']:
            r = crown[city['species'][s]] * scale * k
            if 0 < X(x) < size and 0 < Z(z) < size:
                d.ellipse([X(x) - r, Z(z) - r, X(x) + r, Z(z) + r], fill=(30, 100 + 12 * s, 40), outline=(20, 60, 20) if k > 1 else None)
    if 'buildings' in show:
        for b in city['buildings']:
            p = flat(b['p'])
            if min(q[0] for q in p) < size and max(q[0] for q in p) > 0 and min(q[1] for q in p) < size and max(q[1] for q in p) > 0:
                d.polygon(p, fill=KIND[b['kind']], outline=(40, 30, 30))
                if k > 2 and b['near']:
                    d.text((sum(q[0] for q in p) / len(p) - 6, sum(q[1] for q in p) / len(p) - 5), str(b['floors']), fill=(255, 255, 255))
    if 'lanes' in show:
        for l in city['lanes']:
            d.line(flat(l['p']), fill={'lane': (255, 200, 0), 'turn': (255, 130, 0), 'roundabout': (0, 255, 120)}[l['kind']], width=max(1, line // 2))
    if 'walks' in show:
        n = city['walks']['nodes']
        for a, b, kind in city['walks']['edges']:
            d.line([(X(n[a][0]), Z(n[a][1])), (X(n[b][0]), Z(n[b][1]))], fill=WALK[kind], width=max(1, line // 2))
    if 'doors' in show:
        for x, z, h, _ in city['entrances']:
            d.ellipse([X(x) - 3, Z(z) - 3, X(x) + 3, Z(z) + 3], fill=(255, 0, 0))
            d.line([X(x), Z(z), X(x + 2 * math.sin(h)), Z(z + 2 * math.cos(h))], fill=(255, 0, 0), width=2)
    if 'props' in show:
        for name, x, z, h in city['props']:
            d.rectangle([X(x) - 2, Z(z) - 2, X(x) + 2, Z(z) + 2], fill=(0, 0, 0))
    h = city['half']
    d.rectangle([X(-h), Z(-h), X(h), Z(h)], outline=(255, 0, 0), width=2)
    return img


if __name__ == '__main__':
    city, blob = load()
    args = sys.argv[1:]
    out = args[0] if args else str(CACHE / 'plan.png')
    if len(args) > 3:
        x, z, half = map(float, args[1:4])
        img = draw(city, blob, x, z, half, int(args[4]) if len(args) > 4 else 1400)
    else:
        img = draw(city, blob)
    img.save(out)
    holes = np.asarray(img).reshape(-1, 3)
    print(out, img.size, 'hole pixels:', int((holes == (255, 0, 255)).all(1).sum()))
