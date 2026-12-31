"""Three made-up aerial pictures to work on the interface with: a bright day, a night, a grey thermal one.

Usage: .venv/bin/python stills.py        writes ../../src/ui/dev/{bright,dark,thermal}.jpg

A small town of boxes in an oblique parallel projection, the way a long lens shows it. It only has to be busy,
bright, dark or grey in the right places: white sand on one side, black water on the other.
"""
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = Path(__file__).resolve().parents[2] / 'src/ui/dev'
W, H, S = 1920, 1080, 2  # drawn at twice the size
TURN, DOWN = math.radians(28), math.radians(48)
PX = 9.0 * S  # pixels a metre
rng = np.random.default_rng(7)


def project(x, z, y=0.0):
    u = x * math.cos(TURN) - z * math.sin(TURN)
    v = x * math.sin(TURN) + z * math.cos(TURN)
    return W * S / 2 + u * PX, H * S / 2 + v * PX * math.sin(DOWN) - y * PX * math.cos(DOWN)


def shade(c, k):
    return tuple(int(max(0, min(255, v * k))) for v in c)


LOOKS = {
    # ground, road, pavement, roofs, lit wall factor, shaded wall factor, shadow, tree, sand, sea, cars, glass
    'bright': dict(ground=(206, 192, 160), road=(150, 148, 144), walk=(214, 206, 190), roofs=[(244, 242, 236), (232, 228, 218), (222, 214, 198), (250, 250, 248)],
                   lit=.93, dim=.62, shadow=(70, 74, 88, 150), tree=(84, 104, 58), sand=(250, 240, 214), sea=(120, 168, 178),
                   cars=[(250, 250, 250), (214, 216, 220), (150, 152, 156), (60, 62, 68), (170, 60, 50)], glass=(96, 108, 120), person=(60, 50, 60)),
    'dark': dict(ground=(18, 20, 22), road=(12, 13, 16), walk=(24, 25, 27), roofs=[(34, 35, 38), (28, 29, 32), (24, 25, 28), (40, 41, 44)],
                 lit=.8, dim=.5, shadow=(0, 0, 0, 140), tree=(10, 14, 11), sand=(38, 36, 32), sea=(3, 5, 9),
                 cars=[(46, 46, 48), (38, 39, 42), (28, 28, 30), (12, 12, 14), (34, 16, 14)], glass=(200, 160, 90), person=(50, 46, 44)),
    'thermal': dict(ground=(118,) * 3, road=(158,) * 3, walk=(140,) * 3, roofs=[(168,) * 3, (150,) * 3, (134,) * 3, (176,) * 3],
                    lit=.98, dim=.7, shadow=(60, 60, 60, 70), tree=(74,) * 3, sand=(150,) * 3, sea=(44,) * 3,
                    cars=[(110,) * 3, (126,) * 3, (96,) * 3, (150,) * 3, (210,) * 3], glass=(60,) * 3, person=(250,) * 3),
}


def town():
    """Blocks between streets; the same town in all three pictures."""
    things = {'houses': [], 'trees': [], 'cars': [], 'people': []}
    for bx in range(-4, 5):
        for bz in range(-4, 5):
            x0, z0 = bx * 46, bz * 38
            for i in range(2):
                w, d = rng.uniform(12, 17), rng.uniform(20, 26)
                things['houses'].append((x0 - 16 + i * 19 + rng.uniform(-1, 1), z0 - 12, w, d, rng.uniform(9, 25), int(rng.integers(4)), rng.random()))
            for _ in range(9):
                things['trees'].append((x0 + rng.uniform(-19, 19), z0 + rng.choice([-16.5, 16.5]) + rng.uniform(-.6, .6), rng.uniform(1.2, 2.6)))
            for k in range(8):
                if rng.random() < .7:
                    things['cars'].append((x0 - 17 + k * 5.4, z0 + 19 - 2.6, 4.4, 1.8, int(rng.integers(5)), rng.random() < .15))
            for _ in range(5):
                things['people'].append((x0 + rng.uniform(-22, 22), z0 + rng.choice([-15.2, 15.2]) + rng.uniform(-.8, .8), rng.uniform(0, 6.28)))
    return things


def picture(look, things):
    c = LOOKS[look]
    im = Image.new('RGB', (W * S, H * S), c['ground'])
    d = ImageDraw.Draw(im, 'RGBA')
    quad = lambda x, z, w, l, y=0.0: [project(x, z, y), project(x + w, z, y), project(x + w, z + l, y), project(x, z + l, y)]
    for i in range(-6, 7):  # streets with their pavements
        for q in (quad(i * 46 + 19, -400, 8, 800), quad(-400, i * 38 + 15, 800, 8)):
            d.polygon(q, fill=c['walk'])
        for q in (quad(i * 46 + 20.6, -400, 4.8, 800), quad(-400, i * 38 + 16.6, 800, 5)):
            d.polygon(q, fill=c['road'])
    d.polygon(quad(-400, -400, 318, 800), fill=c['sand'])  # the beach on the left
    d.polygon(quad(-500, -400, 392, 800), fill=c['sea'])
    sun = (0.9, 0.55)
    for x, z, w, l, h, *_ in things['houses']:  # shadows on the ground
        sx, sz = sun[0] * h * .8, sun[1] * h * .8
        if x > -78:
            d.polygon([project(x, z + l), project(x + sx, z + l + sz), project(x + w + sx, z + l + sz), project(x + w + sx, z + sz), project(x + w, z)], fill=c['shadow'])
    items = [('house', t) for t in things['houses']] + [('tree', t) for t in things['trees']] + [('car', t) for t in things['cars']] + [('person', t) for t in things['people']]
    depth = lambda t: t[1][0] * math.sin(TURN) + t[1][1] * math.cos(TURN)
    for kind, t in sorted(items, key=depth):
        if t[0] < -80:
            continue
        if kind == 'house':
            x, z, w, l, h, r, seed = t
            roof = c['roofs'][r]
            front, side = shade(roof, c['dim']), shade(roof, c['lit'])
            d.polygon([project(x, z + l), project(x + w, z + l), project(x + w, z + l, h), project(x, z + l, h)], fill=front)
            d.polygon([project(x + w, z), project(x + w, z + l), project(x + w, z + l, h), project(x + w, z, h)], fill=side)
            for f in range(int(h // 3)):  # windows
                for k in range(int(l // 3.2)):
                    if look != 'dark' or rng.random() < .12:
                        z1 = z + 1 + k * 3.2
                        d.polygon([project(x + w, z1, f * 3 + 1), project(x + w, z1 + 1.6, f * 3 + 1), project(x + w, z1 + 1.6, f * 3 + 2.3), project(x + w, z1, f * 3 + 2.3)], fill=c['glass'])
            d.polygon(quad(x, z, w, l, h), fill=roof)
            d.line(quad(x, z, w, l, h) + [project(x, z, h)], fill=shade(roof, .8), width=2 * S)
            for k in range(6):  # tanks and panels on the roof
                rx, rz = x + 1.5 + (k % 3) * w / 3.4, z + 2 + (k // 3) * l / 2.2
                d.polygon(quad(rx, rz, 1.9, 1.1, h + .3), fill=shade(roof, .35))
                d.polygon(quad(rx, rz - 1, 1.6, .7, h + .8), fill=shade(roof, 1.12))
        elif kind == 'tree':
            x, z, r = t
            px, py = project(x, z, r * 1.6)
            for _ in range(26):
                a, q = rng.uniform(0, 6.28), r * PX * math.sqrt(rng.random()) * .8
                b = rng.uniform(.18, .4) * r * PX
                cx, cy = px + math.cos(a) * q, py + math.sin(a) * q * .85
                d.ellipse([cx - b, cy - b, cx + b, cy + b], fill=shade(c['tree'], rng.uniform(.7, 1.35)))
        elif kind == 'car':
            x, z, l, w, k, hot = t
            body = c['cars'][4 if hot else k]
            d.polygon(quad(x + .3, z + .3, l, w), fill=c['shadow'])
            d.polygon(quad(x, z, l, w, .9), fill=body)
            d.polygon(quad(x + 1.1, z + .15, 2.1, w - .3, 1.4), fill=shade(body, .8) if look != 'thermal' else shade(body, .6))
        else:
            x, z, a = t
            fx, fy = project(x, z)
            hx, hy = project(x, z, 1.7)
            sx, sy = project(x + sun[0] * 1.5, z + sun[1] * 1.5)
            d.line([(fx, fy), (sx, sy)], fill=c['shadow'], width=int(.4 * PX))
            d.line([(fx, fy), (hx, hy)], fill=c['person'], width=int(.45 * PX))
    im = im.filter(ImageFilter.GaussianBlur(1.1 if look != 'thermal' else 3.2)).resize((W, H), Image.LANCZOS)
    a = np.asarray(im).astype(float)
    grain = rng.normal(0, {'bright': 3, 'dark': 2.2, 'thermal': 5}[look], (H, W, 1))
    if look == 'thermal':
        grain = grain + rng.normal(0, 2.2, (1, W, 1))
    return Image.fromarray(np.clip(a + grain, 0, 255).astype(np.uint8))


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    things = town()
    for look in LOOKS:
        im = picture(look, things)
        im.save(OUT / f'{look}.jpg', quality=82, optimize=True)
        a = np.asarray(im.convert('L'))
        print(look, (OUT / f'{look}.jpg').stat().st_size // 1024, 'KB  mean', round(a.mean(), 1), ' 5% / 95%', np.percentile(a, [5, 95]))
