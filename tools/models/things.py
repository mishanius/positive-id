"""Makes public/props: street and roof things, all built by this program, no foreign models.

    tools/models/.venv/bin/python -I tools/models/things.py [picture|shapes]

Sixteen materials of one square metre: 4 x 4 in atlas.webp (computers), one layer each in atlas.bin (phones, as blocks). What a material does in light and
heat is in src/view/objects/props.ts (same order as MATTER). things.bin (buffers.py): meshes <name>/0 and <name>/1 (under 60 triangles); the part of a corner
is the number of its material, uv lies in that square metre. Vertex colours: rgb tint of the material, magenta = the thing's own changing colour, cyan = its
second colour; alpha = shade. Models look to +z and stand on y = 0. `about`: name -> middle and radius of a ball around it, size, whether it stands on roofs.
"""
import math, os, sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, zoom

HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '..', '..', 'public', 'props'); sys.path[:0] = [HERE, os.path.join(HERE, '..', 'pack')]
from blocks import resize, write_blocks
from buffers import write_meshes

MATTER = ['paint', 'solar', 'zinc', 'fan', 'louvre', 'wood', 'plastic', 'concrete', 'cloth', 'rubber', 'lamp', 'leaves', 'glass', 'poster', 'mesh', 'rust']
S = 256
OWN, SECOND = (1, 0, 1), (0, 1, 1)


# ------------------------------------------------------------------------------------------------ the picture

def noise(rng, f, octaves=4):
    """periodic cloud noise, 0..1"""
    a = np.zeros((S, S)); k = 1.
    for _ in range(octaves):
        g = rng.random((f, f)); a += k * zoom(np.pad(g, 2, mode='wrap'), S / f, order=3)[int(2 * S / f):int(2 * S / f) + S, int(2 * S / f):int(2 * S / f) + S]; k *= .5; f = min(f * 2, S)
    return (a - a.min()) / np.ptp(a)


def draw():
    r = np.random.default_rng(5); y, x = np.mgrid[0:S, 0:S] / S; one = np.ones((S, S)); page = np.zeros((S * 4, S * 4, 3)); c3 = lambda v, *rgb: v[..., None] * np.array(rgb)
    streak = gaussian_filter(r.random((S, S)), (26, 1.1), mode='wrap'); streak = (streak - streak.min()) / np.ptp(streak); grain = r.random((S, S))
    def paint(): d = np.clip(noise(r, 3) * .6 + streak * .7 - .62, 0, 1); a = c3(.82 - .12 * noise(r, 4), 1, 1, .985) * (1 - .55 * d[..., None] * np.array([.6, .8, 1.])); s = noise(r, 24, 2) > .87; a[s] *= (.72, .56, .44); return a
    def solar():
        p = (x * 8) % 1; fin = .5 + .5 * np.cos(2 * math.pi * p); a = c3(.014 + .018 * fin, .8, .95, 1.5); pipe = np.exp(-((p - .5) / .07) ** 2); a += c3(pipe * .02, 1., .8, .6); edge = np.minimum(np.minimum(x, 1 - x), np.minimum(y, 1 - y)); a = np.where((edge < .035)[..., None], c3(.42 + .1 * grain, 1, 1, 1), a); dust = np.clip(noise(r, 3) - .35, 0, 1) * .05 + .05 * (y > .9) * noise(r, 9); return a + c3(dust, 1, .9, .72)
    def zinc(): return c3(.38 + .14 * noise(r, 12, 3) + .08 * (noise(r, 34, 1) > .5) - .1 * streak, 1, 1.01, 1.03)
    def fan():
        q = np.hypot(x - .5, y - .5) * 2; a = np.arctan2(y - .5, x - .5); ring = (np.sin(q * 52) > .25) & (q < .86); blade = np.cos(a * 5 + q * 2.5) > .2; v = np.where(q < .88, np.where(ring, .5, np.where(blade, .085, .02)), .74 - .1 * noise(r, 4)); v = np.where(q < .16, .42, v); v = np.where((q > .86) & (q < .92), .3, v); spokes = (np.abs(np.sin(a * 2)) < .03 / np.maximum(q, .05)) & (q < .86); return c3(np.where(spokes, .5, v), 1, 1, .97)
    def louvre(): p = (y * 22) % 1; return c3(np.where(p < .55, .62 + .16 * p, .09) * (1 - .3 * streak), 1, 1, .98)
    def wood(): b = np.floor(x * 5); g = gaussian_filter(r.random((S, S)), (30, .8), mode='wrap'); g = (g - g.min()) / np.ptp(g); a = c3(.2 + .16 * g + .05 * ((b * 37) % 5) / 5, 1, .68, .42); a[((x * 5) % 1) < .05] *= .25; return a * (1 - .3 * noise(r, 5)[..., None] * np.array([.5, .7, 1.]))
    def plastic(): return c3(.78 - .16 * noise(r, 5) - .22 * np.clip(streak - .55, 0, 1), 1, 1, 1)
    def concrete(): return c3(.42 + .14 * noise(r, 6, 5) - .12 * np.clip(streak - .5, 0, 1) - .16 * (grain > .985), 1, .96, .88)
    def cloth(): w = .5 + .25 * np.sin(x * S * math.pi * .5) + .25 * np.sin(y * S * math.pi * .5); fold = gaussian_filter(r.random((S, S)), (40, 7), mode='wrap'); fold = (fold - fold.min()) / np.ptp(fold); return c3(.62 + .3 * fold + .06 * w, 1, 1, .99)
    def rubber(): return c3(.035 + .02 * noise(r, 9), 1, 1, 1)
    def lamp(): return c3(.7 + .2 * (np.sin(x * 60) * np.sin(y * 60) > 0), 1, .98, .92)
    def leaves():
        a = np.zeros((S, S)); h = np.zeros((S, S))
        for i in range(900): cx, cy, t, l = r.random() * S, r.random() * S, r.random() * 6.3, r.uniform(7, 13); X = (x * S - cx + S / 2) % S - S / 2; Y = (y * S - cy + S / 2) % S - S / 2; u, v = X * math.cos(t) + Y * math.sin(t), -X * math.sin(t) + Y * math.cos(t); m = (u / l) ** 2 + (v / (l * .42)) ** 2 < 1; a[m] = (.12 + .8 * (i / 900) ** 1.3) * r.uniform(.7, 1) * (1.1 if r.random() < .5 else .85); h[m] = r.random()
        return c3(a, .1, .15, .045) + c3(a * h, .06, .04, .0) + .006
    def glass(): return c3(.03 + .02 * noise(r, 3), .9, 1, 1.05)
    def poster():
        a = c3(one * .7, .9, .75, .5)
        for i in range(9): x0, y0, w, h = r.random() * .8, r.random() * .8, r.uniform(.15, .6), r.uniform(.1, .5); a[(x > x0) & (x < x0 + w) & (y > y0) & (y < y0 + h)] = [(.6, .16, .1), (.1, .25, .5), (.75, .6, .2), (.8, .78, .72), (.15, .4, .3), (.08, .08, .1)][i % 6]
        return gaussian_filter(a, (3, 3, 0))
    def mesh(): g = np.minimum(np.abs((x * 24) % 1 - .5), np.abs((y * 24) % 1 - .5)) * 2; return c3(np.where(g < .4, .5, .16) * (1 - .3 * noise(r, 4)), .75, 1, .8)
    def rust(): return c3(.16 + .2 * noise(r, 9, 5), 1, .52, .3)
    for i, m in enumerate(MATTER): page[i // 4 * S:(i // 4 + 1) * S, i % 4 * S:(i % 4 + 1) * S] = locals()[m]()
    v = np.clip(page, 0, 1); v = np.where(v <= .0031308, v * 12.92, 1.055 * v ** (1 / 2.4) - .055); v = (v * 255 + .5).astype(np.uint8); cells = [v[S * (i // 4):S * (i // 4 + 1), S * (i % 4):S * (i % 4 + 1)] for i in range(16)]
    write_blocks(f'{OUT}/atlas.bin', [np.dstack([resize(c, 128, 128, True), np.full((128, 128), 255, np.uint8)]) for c in cells], (8, 8), True)
    Image.fromarray(v).save(f'{OUT}/atlas.webp.tmp', 'WEBP', quality=84, method=6, use_sharp_yuv=True); os.replace(f'{OUT}/atlas.webp.tmp', f'{OUT}/atlas.webp'); print('atlas.webp', os.path.getsize(f'{OUT}/atlas.webp') // 1000, 'kB')


# ------------------------------------------------------------------------------------------------ building

class Shape:
    def __init__(s, seed=1): s.p, s.n, s.uv, s.c, s.t, s.m, s.at = [], [], [], [], [], [], 0; s.r = np.random.default_rng(seed)

    def add(s, p, n, uv, matter, tint, tri, shade=None):
        """uv in metres; it is laid into the square metre of the material"""
        p, n, uv = (np.asarray(v, float) for v in (p, n, uv)); size = np.maximum(np.ptp(uv, 0), 1e-6); k = np.minimum(1, .97 / size); uv = (uv - uv.min(0)) * k; uv = uv + s.r.random(2) * (.97 - np.minimum(size * k, .97)) + .015
        i = MATTER.index(matter); a = np.clip(.62 + p[:, 1] * .9, 0, 1) if shade is None else np.broadcast_to(shade, len(p)); s.p.append(p); s.n.append(n); s.uv.append(np.clip(uv, .012, .988)); s.m.append(np.full(len(p), i)); s.c.append(np.column_stack([np.broadcast_to(tint, (len(p), 3)), a])); s.t.append(np.asarray(tri) + s.at); s.at += len(p)

    def quad(s, a, b, c, d, matter, tint=(1, 1, 1), shade=None, both=False, full=False):
        p = np.array([a, b, c, d], float); n = np.cross(p[1] - p[0], p[3] - p[0]); n /= max(np.linalg.norm(n), 1e-9); w, h = np.linalg.norm(p[1] - p[0]), np.linalg.norm(p[3] - p[0]); uv = [(0, h), (w, h), (w, 0), (0, 0)] if not full else [(0, 1), (1, 1), (1, 0), (0, 0)]
        s.add(p, [n] * 4, uv, matter, tint, [[0, 1, 2], [0, 2, 3]], shade)
        if both: s.add(p[::-1], [-n] * 4, uv[::-1], matter, tint, [[0, 1, 2], [0, 2, 3]], shade)

    def box(s, lo, hi, matter, tint=(1, 1, 1), turn=None, at=(0, 0, 0), skip='', shade=None, faces=None):
        """`turn` = (axis, angle) about `at`; `skip`: faces left out, of -x +x -y +y -z +z as xXyYzZ; `faces`: other materials for single faces"""
        x0, y0, z0 = lo; x1, y1, z1 = hi; f = dict(X=((x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1)), x=((x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0)), Y=((x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0)), y=((x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)), Z=((x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)), z=((x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0)))
        for k, q in f.items():
            if k in skip: continue
            q = np.array(q, float)
            if turn: q = rotate(q - at, *turn) + at
            m = (faces or {}).get(k); s.quad(*q, m or matter, tint if not m else (1, 1, 1), shade, full=bool(m))

    def tube(s, line, radius, sides, matter, tint=(1, 1, 1), cap=True, shade=None, smooth=True):
        line = np.asarray(line, float); rr = np.broadcast_to(radius, len(line)).astype(float); d = np.gradient(line, axis=0); d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9); u = np.cross(d, (.13, .21, .97) if abs(d[0, 2]) < .8 else (0, 1, .1)); u /= np.linalg.norm(u, axis=1, keepdims=True); v = np.cross(d, u)
        a = np.linspace(0, 2 * math.pi, sides + 1); ring = np.cos(a)[None, :, None] * u[:, None] + np.sin(a)[None, :, None] * v[:, None]; p = line[:, None] + ring * rr[:, None, None]; m = len(line); far = np.r_[0, np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))]; uv = np.stack([np.tile(a[None] * max(rr.mean(), .02), (m, 1)), np.tile(far[:, None], (1, sides + 1))], 2)
        w = sides + 1; t = [[i * w + j, i * w + j + 1, (i + 1) * w + j + 1] for i in range(m - 1) for j in range(sides)] + [[i * w + j, (i + 1) * w + j + 1, (i + 1) * w + j] for i in range(m - 1) for j in range(sides)]; s.add(p.reshape(-1, 3), ring.reshape(-1, 3), uv.reshape(-1, 2), matter, tint, t, shade)
        if cap:
            for e, n in ((0, -d[0]), (m - 1, d[-1])):
                if rr[e] < .004: continue
                q = p[e, :sides]; t = [[0, i, i + 1] if e else [0, i + 1, i] for i in range(1, sides - 1)]; s.add(q, [n] * sides, np.column_stack([np.cos(a[:-1]), np.sin(a[:-1])]) * rr[e] + rr[e], matter, tint, t, shade)

    def turned(s, profile, sides, matter, tint=(1, 1, 1), at=(0, 0, 0), shade=None):
        """a lathe about y: (radius, height) from below to above; sharp where the outline bends sharply"""
        q = np.asarray(profile, float); a = np.linspace(0, 2 * math.pi, sides + 1); c, z = np.sin(a), np.cos(a)
        for (r0, y0), (r1, y1) in zip(q, q[1:]):
            n = np.array([y1 - y0, r0 - r1]); n /= max(np.linalg.norm(n), 1e-9); p = np.concatenate([np.stack([r0 * c, np.full_like(c, y0), r0 * z], 1), np.stack([r1 * c, np.full_like(c, y1), r1 * z], 1)]) + at; m = np.tile(np.stack([n[0] * c, np.full_like(c, n[1]), n[0] * z], 1), (2, 1)); l = math.hypot(r1 - r0, y1 - y0); w = sides + 1; r = max(r0, r1)
            uv = np.concatenate([np.column_stack([a * r, np.full(w, l)]), np.column_stack([a * r, np.zeros(w)])]) if abs(n[1]) < .8 else p[:, [0, 2]] - np.array(at)[[0, 2]] + r
            t = [[j, j + 1, w + j + 1] for j in range(sides) if r0 > 1e-6] + [[j, w + j + 1, w + j] for j in range(sides) if r1 > 1e-6]; s.add(p, m, uv, matter, tint, t, shade)

    def arrays(s): n = np.concatenate(s.n); return np.concatenate(s.p), n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9), np.concatenate(s.uv), np.clip(np.concatenate(s.c), 0, 1), np.concatenate(s.t), np.concatenate(s.m)


def rotate(p, axis, a):
    c, s = math.cos(a), math.sin(a); p = np.asarray(p, float); i, j = {'x': (1, 2), 'y': (2, 0), 'z': (0, 1)}[axis]; q = p.copy(); q[..., i] = p[..., i] * c - p[..., j] * s; q[..., j] = p[..., i] * s + p[..., j] * c; return q


STEEL, GREY, WHITE, BLACK, GREEN = (.62, .63, .64), (.42, .43, .44), (.95, .95, .93), (.05, .05, .055), (.035, .2, .075)


def street_lamp(s, l):
    k = 8 if l == 0 else 3; s.tube([(0, 0, 0), (0, 4.5, 0), (0, 9, 0)] if l == 0 else [(0, 0, 0), (0, 9, 0)], [.105, .08, .055] if l == 0 else [.1, .055], k, 'paint', GREY, cap=False)
    if l == 0: s.turned([(.19, 0), (.19, .05), (.13, .3), (.1, .34)], 8, 'paint', GREY)
    for z, y, n in ((1.75, 9.25, .72), (-1.15, 8.2, .55)):
        s.tube([(0, y - .35, 0), (0, y - .06, z * .3), (0, y, z)] if l == 0 else [(0, y - .3, 0), (0, y, z)], .035, 5 if l == 0 else 3, 'paint', GREY, cap=False); e = 1 if z > 0 else -1; a, b = sorted((z - .1 * e, z + n * e)); s.box((-.15, y - .05, a), (.15, y + .055, b), 'paint', STEEL, skip='y'); s.quad((-.12, y - .055, a + .06), (.12, y - .055, a + .06), (.12, y - .055, b - .05), (-.12, y - .055, b - .05), 'lamp', shade=1)


def traffic_light(s, l):
    k = 8 if l == 0 else 3; s.tube([(0, 0, 0), (0, 3.5, 0)], .06, k, 'paint', GREY, cap=False)
    if l == 0: s.turned([(.13, 0), (.13, .06), (.07, .2)], 8, 'paint', GREY)
    for y, w in ((3.25, .3), (1.9, .2)):
        h = w * 3.05; s.box((-w / 2, y - h / 2, .06), (w / 2, y + h / 2, .06 + w * .62), 'plastic', BLACK, shade=1)
        if l == 0 and w > .25: s.box((-w * .75, y - h * .62, .045), (w * .75, y + h * .62, .058), 'paint', (.92, .92, .9), shade=1)
        for i, c in enumerate(((.9, .06, .03), (.85, .5, .03), (.05, .7, .3))):
            cy, cz, r = y + (1 - i) * w * .98, .065 + w * .62, w * .36
            if l == 0: a = np.linspace(0, 2 * math.pi, 9)[:-1]; s.add(np.column_stack([np.cos(a) * r, np.sin(a) * r + cy, np.full(8, cz)]), [(0, 0, 1)] * 8, np.column_stack([np.cos(a), np.sin(a)]) * r + r, 'lamp', c, [[0, j, j + 1] for j in range(1, 7)], 1); s.quad((-r * 1.1, cy + r * 1.1, cz), (-r * 1.1, cy + r * 1.05, cz + w * .7), (r * 1.1, cy + r * 1.05, cz + w * .7), (r * 1.1, cy + r * 1.1, cz), 'plastic', BLACK, 1, True)
            elif w > .25: s.quad((-r, cy - r, cz), (r, cy - r, cz), (r, cy + r, cz), (-r, cy + r, cz), 'lamp', c, 1)


def bench(s, l):
    if l: s.box((-.9, .38, -.22), (.9, .45, .24), 'wood', skip='y'); s.box((-.9, .5, -.3), (.9, .84, -.24), 'wood', skip='y'); s.box((-.85, 0, -.2), (-.77, .4, .2), 'paint', BLACK, skip='yY'); s.box((.77, 0, -.2), (.85, .4, .2), 'paint', BLACK, skip='yY'); return
    for i in range(4): s.box((-.9, .42, -.2 + i * .115), (.9, .455, -.105 + i * .115), 'wood', skip='y')
    for i in range(3): s.box((-.9, .52 + i * .12, -.27 - i * .02), (.9, .615 + i * .12, -.24 - i * .02), 'wood')
    for x in (-.78, 0, .78): s.box((x - .025, 0, -.22), (x + .025, .42, -.17), 'paint', BLACK); s.box((x - .025, 0, .17), (x + .025, .42, .22), 'paint', BLACK); s.box((x - .025, .4, -.24), (x + .025, .86, -.2), 'paint', BLACK, ('x', -.14), (0, .4, -.22)); s.box((x - .025, .39, -.2), (x + .025, .42, .22), 'paint', BLACK, skip='zZ')


def bus_stop(s, l):
    w, d, h = 4.2, 1.6, 2.55; s.box((-w / 2 - .15, h, -d / 2 - .1), (w / 2 + .15, h + .13, d / 2 + .3), 'paint', (.5, .52, .54), faces=None); s.box((-w / 2, h + .13, -d / 2), (w / 2, h + .17, d / 2), 'zinc', (.9, .9, .9), skip='y')
    for x in (-w / 2 + .05, 0, w / 2 - .05): s.box((x - .04, 0, -d / 2), (x + .04, h, -d / 2 + .08), 'paint', GREY, skip='yY')
    s.quad((-w / 2 + .1, .25, -d / 2 + .04), (w / 2 - .1, .25, -d / 2 + .04), (w / 2 - .1, 2.2, -d / 2 + .04), (-w / 2 + .1, 2.2, -d / 2 + .04), 'glass', both=True, shade=1); s.box((w / 2 - .12, .35, -d / 2 + .1), (w / 2, 2.25, d / 2 - .25), 'paint', GREY, faces=dict(x='poster', X='poster')); s.box((-1.6, .42, -d / 2 + .15), (1.3, .48, -d / 2 + .55), 'wood', skip='y' if l == 0 else 'yxXz')
    if l == 0:
        for x in (-1.4, 1.1): s.box((x, 0, -d / 2 + .2), (x + .06, .42, -d / 2 + .5), 'paint', GREY, skip='yY')
        s.tube([(-w / 2 - .7, 0, .5), (-w / 2 - .7, 2.9, .5)], .035, 6, 'paint', GREY); s.box((-w / 2 - .95, 2.25, .53), (-w / 2 - .45, 2.95, .56), 'paint', (.95, .75, .08), shade=1); s.box((-w / 2 - .87, 2.55, .562), (-w / 2 - .53, 2.8, .566), 'paint', (.12, .12, .13), shade=1, skip='xXyYz')


def recycling_bin(s, l):
    w, d = .68, .5; g = OWN; y0, y1 = .2, 1.12
    lo = [(-w * .88, y0, -d * .86), (w * .88, y0, -d * .86), (w * .88, y0, d * .86), (-w * .88, y0, d * .86)]; hi = [(-w, y1, -d), (w, y1, -d), (w, y1, d), (-w, y1, d)]
    for i, j in ((1, 0), (2, 1), (3, 2), (0, 3)): s.quad(lo[i], lo[j], hi[j], hi[i], 'plastic', g)
    a = np.linspace(0, math.pi, 7 if l == 0 else 4); arc = [(-math.cos(t) * (d + .04), y1 + .04 + math.sin(t) * .2) for t in a]
    for (z0, h0), (z1, h1) in zip(arc, arc[1:]): s.quad((-w - .03, h1, z1), (-w - .03, h0, z0), (w + .03, h0, z0), (w + .03, h1, z1), 'plastic', SECOND, 1)
    for x, e in ((-w - .03, -1), (w + .03, 1)):
        p = [(x, y1 - .03, -d - .04)] + [(x, h, z) for z, h in arc] + [(x, y1 - .03, d + .04)]; t = [[0, i, i + 1] if e < 0 else [0, i + 1, i] for i in range(1, len(p) - 1)]; s.add(p, [(e, 0, 0)] * len(p), np.array(p)[:, [2, 1]], 'plastic', SECOND, [q[::-1] for q in t] if e > 0 else [q[::-1] for q in t], 1)
    if l == 0:
        s.box((-w - .05, y1 - .05, -d - .04), (w + .05, y1 + .03, d + .05), 'plastic', SECOND, shade=.85)
        for x in (-.5, .5):
            for z in (-.33, .33): s.tube([(x - .03, .1, z), (x + .03, .1, z)], .1, 8, 'rubber', (1, 1, 1)); s.box((x - .04, .1, z - .05), (x + .04, .22, z + .05), 'zinc')
        for x in (-w - .1, w): s.tube([(x, .95, 0), (x + .1, .95, 0)], .03, 6, 'zinc', shade=1)
        for x in (-.35, 0, .35): s.box((x - .03, .3, d * .9), (x + .03, 1.0, d * .97), 'plastic', g, ('x', -.07), (0, .6, d * .93), skip='z', shade=.75)


def litter_bin(s, l):
    k = 10 if l == 0 else 5; s.turned([(.17, .12), (.2, .8), (.21, .82)], k, 'paint', (.16, .3, .22)); s.turned([(.23, .8), (.23, .88), (.12, .98), (0, 1.0)], k, 'paint', GREY, shade=1); s.box((-.04, 0, -.27), (.04, 1.05, -.2), 'paint', GREY, skip='yY')
    if l == 0: s.turned([(.12, 0), (.12, .12)], 8, 'concrete')


def awning(s, l):
    n = 10 if l == 0 else 4; w, out, y0, y1 = 3.2, 1.35, 3.15, 2.55
    for i in range(n):
        x0, x1 = -w / 2 + w * i / n, -w / 2 + w * (i + 1) / n; c = OWN if i % 2 else (.93, .91, .86); s.quad((x0, y1, out), (x1, y1, out), (x1, y0, .02), (x0, y0, .02), 'cloth', c, 1, l == 0); s.quad((x0, y1 - .22, out + .01), (x1, y1 - .22, out + .01), (x1, y1, out), (x0, y1, out), 'cloth', c, .9)
    for x in (-w / 2, w / 2): s.add([(x, y0, 0), (x, y1, 0), (x, y1, out)], [(math.copysign(1, x), 0, 0)] * 3, [(0, 0), (0, .6), (1, .6)], 'cloth', OWN, [[0, 1, 2], [0, 2, 1]], .85)
    if l == 0:
        for x in (-w / 2 + .1, w / 2 - .1): s.tube([(x, y1 - .5, .02), (x, y1 - .02, out - .05)], .018, 4, 'paint', STEEL, cap=False)


def shade_sail(s, l):
    a, h = 4.6, (4.6, 3.3); posts = [(-a, h[0], -a), (a, h[1], -a), (a, h[0], a), (-a, h[1], a)]
    for x, y, z in posts: s.tube([(x * 1.06, 0, z * 1.06), (x * 1.1, y + .25, z * 1.1)], .08, 8 if l == 0 else 3, 'paint', GREY, cap=False)
    n = 8 if l == 0 else 4; g = np.linspace(0, 1, n + 1); p = np.zeros((n + 1, n + 1, 3)); q = np.array(posts, float)
    for i, u in enumerate(g):
        for j, v in enumerate(g): pull = 1 - .17 * (4 * u * (1 - u) * abs(2 * v - 1) ** 2 * 1. + 4 * v * (1 - v) * abs(2 * u - 1) ** 2); c = (q[0] * (1 - u) + q[1] * u) * (1 - v) + (q[3] * (1 - u) + q[2] * u) * v; p[i, j] = (c[0] * pull, c[1] - .15 * math.sin(math.pi * u) * math.sin(math.pi * v), c[2] * pull)
    e = np.gradient(p, axis=0); f = np.gradient(p, axis=1); m = np.cross(f, e); m /= np.linalg.norm(m, axis=2, keepdims=True); w = n + 1; t = [[i * w + j, i * w + j + 1, (i + 1) * w + j + 1] for i in range(n) for j in range(n)] + [[i * w + j, (i + 1) * w + j + 1, (i + 1) * w + j] for i in range(n) for j in range(n)]
    s.add(p.reshape(-1, 3), m.reshape(-1, 3), p.reshape(-1, 3)[:, [0, 2]], 'cloth', OWN, t, 1)
    if l == 0: s.add(p.reshape(-1, 3) - (0, .015, 0), -m.reshape(-1, 3), p.reshape(-1, 3)[:, [0, 2]], 'cloth', OWN, [q[::-1] for q in t], .8)


def playground(s, l):
    red, yellow, blue, green = (.62, .07, .05), (.8, .5, .04), (.05, .2, .5), (.12, .42, .12); k = 6 if l == 0 else 3
    for cx, cz, y, c in ((-1.1, -.6, 1.5, red), (.7, .5, 1.1, blue)):
        for x in (-.6, .6):
            for z in (-.6, .6):
                if l == 0 or (x * z > 0): s.tube([(cx + x, 0, cz + z), (cx + x, y + 1.5, cz + z)], .06, k, 'paint', yellow, cap=False)
        s.box((cx - .62, y - .08, cz - .62), (cx + .62, y, cz + .62), 'plastic', green if l == 0 else blue, skip='y'); top = (cx, y + 2.15, cz); q = [(cx - .8, y + 1.45, cz - .8), (cx + .8, y + 1.45, cz - .8), (cx + .8, y + 1.45, cz + .8), (cx - .8, y + 1.45, cz + .8)]
        for i in range(4): a, b = np.array(q[i]), np.array(q[(i + 1) % 4]); n = np.cross(np.array(top) - a, b - a); s.add([b, a, top], [n / np.linalg.norm(n)] * 3, [(0, 1), (1, 1), (.5, 0)], 'plastic', c, [[0, 1, 2]], 1)
        if l == 0:
            for z in (-.6, .6): s.box((cx - .56, y + .2, cz + z - .02), (cx + .56, y + .75, cz + z + .02), 'plastic', c if z < 0 else yellow, shade=1)
    # slides, a bridge, steps, swings
    for x0, z0, y0, dx, dz, n in ((.7, 1.1, 1.1, 0, 2.3, 5), (-1.7, -.6, 1.5, -2.7, 0, 6)):
        t = np.linspace(0, 1, (n if l == 0 else 1) + 1); path = [(x0 + dx * v, y0 * (1 - v) ** 1.25 + .16, z0 + dz * v) for v in t]; side = np.array([dz, 0, -dx]) / math.hypot(dx, dz) * .27
        for a, b in zip(path, path[1:]):
            a, b = np.array(a), np.array(b); s.quad(a - side, a + side, b + side, b - side, 'plastic', yellow, 1, True)
            if l == 0:
                for e in (-1, 1): s.quad(a + e * side, b + e * side, b + e * side + (0, .16, 0), a + e * side + (0, .16, 0), 'plastic', red, 1, True)
    s.quad((-.5, 1.42, -.45), (-.5, 1.42, .15), (.1, 1.12, .3), (.1, 1.12, -.1), 'wood', shade=.8, both=True)
    if l == 0:
        for i in range(5): s.box((-1.4, .28 * i + .1, -1.95 + .17 * i), (-.8, .28 * i + .15, -1.7 + .17 * i), 'wood')
        for x in (1.9, 4.3):
            for z in (-.75, .75): s.tube([(x, 0, -1.6 + z), (x, 2.3, -1.6)], .045, 6, 'paint', blue, cap=False)
        s.tube([(1.8, 2.3, -1.6), (4.4, 2.3, -1.6)], .05, 6, 'paint', blue)
        for x in (2.6, 3.6):
            for e in (-.22, .22): s.tube([(x + e, 2.3, -1.6), (x + e, .5, -1.5)], .012, 3, 'zinc', cap=False)
            s.box((x - .25, .46, -1.62), (x + .25, .5, -1.4), 'rubber', shade=1)


def table(s, l):
    """a round table of a café and four chairs, not quite in line"""
    s.turned([(.4, .71), (.4, .75), (.01, .75)], 12 if l == 0 else 6, 'plastic', (.86, .84, .78), shade=1); s.turned([(.24, 0), (.24, .03), (.04, .06)], 8 if l == 0 else 4, 'paint', BLACK, shade=1)
    if l: return
    for k in range(4):
        a = k * math.pi / 2 + s.r.uniform(-.35, .35); r = s.r.uniform(.62, .8); at = np.array([math.sin(a) * r, 0, math.cos(a) * r]); turn = lambda p: rotate(np.asarray(p, float), 'y', a) + at
        def slab(lo, hi, tint, shade):
            x0, y0, z0 = lo; x1, y1, z1 = hi
            for q in (((x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0)), ((x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)), ((x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0)), ((x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1)), ((x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0))): s.quad(*turn(q), 'plastic', tint, shade)
        slab((-.21, .42, -.21), (.21, .46, .21), SECOND, 1); slab((-.21, .46, .18), (.21, .86, .22), SECOND, 1)
        for x in (-.19, .17):
            for z in (-.19, .17): slab((x, 0, z), (x + .025, .42, z + .025), BLACK, .8)


def beach_umbrella(s, l):
    """an umbrella over a table: one colour all round, the cloth sags a little between the ribs"""
    n, top, edge, r = 8, 2.62, 2.16, 1.42; c = [np.array([math.sin(2 * math.pi * i / n) * r, edge, math.cos(2 * math.pi * i / n) * r]) for i in range(n + 1)]; t = np.array([0, top, 0.]); s.tube([(0, 0, 0), (0, top + .1, 0)], .024, 5 if l == 0 else 3, 'wood', (1, .9, .8), cap=False, shade=1)
    for i in range(n):
        a, b = c[i], c[i + 1]; m = (a + b) / 2 * (.96, 1, .96) + (0, .03, 0); shade = (1, .94)[i % 2]
        for p0, p1 in ((a, m), (m, b)) if l == 0 else ((a, b),):
            q = np.cross(p1 - p0, t - p0); q /= np.linalg.norm(q); s.add([p0, p1, t], [q] * 3, [(0, 1.3), (.5, 1.3), (.25, 0)], 'cloth', OWN, [[0, 1, 2]], shade)
            if l == 0: s.add([p0, p1, t], [-q] * 3, [(0, 1.3), (.5, 1.3), (.25, 0)], 'cloth', OWN, [[0, 2, 1]], .75); s.quad(p0 - (0, .17, 0), p1 - (0, .17, 0), p1, p0, 'cloth', OWN, .9, True)
    if l == 0: s.turned([(.34, top - .05), (.01, top + .1)], 8, 'cloth', OWN, shade=.9)
    table(s, l)


def umbrella_closed(s, l):
    k = 8 if l == 0 else 4; s.tube([(0, 0, 0), (0, 2.72, 0)], .024, 5 if l == 0 else 3, 'wood', (1, .9, .8), cap=False, shade=1); s.turned([(.17, 1.25), (.13, 1.7), (.15, 2.1), (.03, 2.66)], k, 'cloth', OWN, shade=.9); table(s, l)


def sign_post(s, l):
    s.tube([(0, 0, 0), (0, 2.75, 0)], .03, 6 if l == 0 else 3, 'zinc', cap=False)
    for y, r, rim, inner in ((2.45, .3, (.65, .04, .03), (.92, .92, .9)), (1.85, .22, (.03, .13, .5), (.03, .13, .5))):
        if l and r < .3: continue
        n = 14 if l == 0 else 7; a = np.linspace(0, 2 * math.pi, n + 1)[:-1]
        for z, q, c, e in ((.045, r, rim, 1), (.05, r * .74, inner, 1), (.035, r, STEEL, -1)):
            p = np.column_stack([np.cos(a) * q, np.sin(a) * q + y, np.full(n, z)]); s.add(p, [(0, 0, e)] * n, np.column_stack([np.cos(a), np.sin(a)]) * q + q, 'paint', c, [[0, i, i + 1] if e > 0 else [0, i + 1, i] for i in range(1, n - 1)], 1)


def bollard(s, l): s.turned([(.055, 0), (.055, .82), (.05, .88), (0, .9)], 10 if l == 0 else 5, 'zinc', (1.1, 1.1, 1.1)); s.turned([(.057, .66), (.057, .74)], 10 if l == 0 else 5, 'paint', (.75, .1, .06), shade=1)


def planter(s, l):
    w, d, h = .75, .36, .52; s.box((-w, 0, -d), (w, h, d), 'concrete', (1.15, 1.12, 1.05), skip='yY')
    for lo, hi in (((-w, h - .001, -d), (w, h, -d + .07)), ((-w, h - .001, d - .07), (w, h, d)), ((-w, h - .001, -d + .07), (-w + .07, h, d - .07)), ((w - .07, h - .001, -d + .07), (w, h, d - .07))): s.box(lo, hi, 'concrete', (1.2, 1.17, 1.1), skip='yxXzZ', shade=1)
    s.quad((-w + .07, h - .07, d - .07), (w - .07, h - .07, d - .07), (w - .07, h - .07, -d + .07), (-w + .07, h - .07, -d + .07), 'rust', (.8, .8, .8), .6)
    for x, y, q in ((-.4, .68, .3), (.02, .78, .36), (.42, .66, .29)): bush(s, (x, y, 0), (q * 1.1, q, q), 2 if l == 0 else 0)


def bush(s, at, half, detail):
    """a small lump of leaves"""
    n, m = ((5, 4), (7, 5), (9, 6))[detail]; rr = np.random.default_rng(int(abs(at[0]) * 1000) + 3); v = np.linspace(-.5, math.pi / 2, m); u = np.linspace(0, 2 * math.pi, n + 1); k = 1 + .22 * (rr.random((m, n + 1)) - .5); k[:, -1] = k[:, 0]; d = np.stack([np.cos(v)[:, None] * np.cos(u)[None], np.tile(np.sin(v)[:, None], (1, n + 1)), np.cos(v)[:, None] * np.sin(u)[None]], 2); p = np.array(at) + d * np.array(half) * k[..., None]
    w = n + 1; t = [[i * w + j, (i + 1) * w + j + 1, i * w + j + 1] for i in range(m - 1) for j in range(n)] + [[i * w + j, (i + 1) * w + j, (i + 1) * w + j + 1] for i in range(m - 1) for j in range(n)]; s.add(p.reshape(-1, 3), d.reshape(-1, 3), np.stack([np.tile(u / 6.3 * .9, (m, 1)), np.tile(np.sin(v)[:, None] * .45 + .3, (1, n + 1))], 2).reshape(-1, 2), 'leaves', (1, 1, 1), t, np.clip(.55 + .5 * d[..., 1], .3, 1).reshape(-1))


def scaffold(s, l):
    n, lift, floors, d = 5, 2.0, 6, 1.0; w = 2.2 * n; k = 4
    if l:
        for f in range(1, floors): s.box((-w / 2, f * lift - .05, .15), (w / 2, f * lift, .15 + d), 'wood', skip='yz' + ('xX' if f % 2 else ''))
        s.quad((-w / 2, .2, .2 + d), (w / 2, .2, .2 + d), (w / 2, floors * lift + .6, .2 + d), (-w / 2, floors * lift + .6, .2 + d), 'mesh', shade=1); return
    for i in range(n + 1):
        for z in (.15, .15 + d): x = -w / 2 + i * 2.2; s.tube([(x, 0, z), (x, floors * lift + .9, z)], .024, k, 'zinc', cap=False)
    for f in range(1, floors + 1):
        y = f * lift
        for z in (.15, .15 + d): s.tube([(-w / 2, y - .08, z), (w / 2, y - .08, z)], .024, k, 'zinc', cap=False)
        s.tube([(-w / 2, y + .95, .15 + d), (w / 2, y + .95, .15 + d)], .024, k, 'zinc', cap=False)
        for i in range(n):
            x = -w / 2 + i * 2.2
            for j in range(3):
                if s.r.random() < .92: s.box((x + .02, y - .05, .2 + j * .31), (x + 2.18, y, .2 + j * .31 + .29), 'wood', (1.25, 1.2, 1.1), skip='yxX')
        if f < floors: i = (f * 2) % n; x = -w / 2 + i * 2.2; s.tube([(x, y - .1, .17 + d), (x + 2.2, y + lift - .1, .17 + d)], .022, k, 'zinc', cap=False)
    for i in (0, 1, 3): x = -w / 2 + i * 2.2; y = 2.0 + 2 * i; s.quad((x, y, .2 + d), (x + 2.2, y, .2 + d), (x + 2.2, y + 3.4, .2 + d), (x, y + 3.4, .2 + d), 'mesh', both=True, shade=1)


# ---- roofs

def heater(s, l, n=1):
    """white lying tank behind and above dark tilted glass; the glass looks to +z"""
    tilt = math.radians(42); w = .95; total = 2 * n * w; low, length = np.array([0, .22, 1.02]), 1.95; up = np.array([0, math.sin(tilt), -math.cos(tilt)]); nrm = np.array([0, math.cos(tilt), math.sin(tilt)])
    for i in range(2 * n):
        x0 = -total / 2 + i * w + .02; x1 = x0 + w - .04; a, b = low, low + up * length; q = [np.array([x0, 0, 0]) + a, np.array([x1, 0, 0]) + a, np.array([x1, 0, 0]) + b, np.array([x0, 0, 0]) + b]; t = nrm * .085
        s.quad(*[v + t for v in q], 'solar', shade=1, full=True)
        for i0, i1 in ((0, 1), (1, 2), (2, 3), (3, 0)):
            if l == 0 or i0 in (0, 1, 3): s.quad(q[i0], q[i1], q[i1] + t, q[i0] + t, 'zinc', (1.2, 1.2, 1.2), 1)
        if l == 0: s.quad(q[1], q[0], q[3], q[2], 'zinc', shade=.6)
    top = low + up * length
    for i in range(n):
        cx = (i - (n - 1) / 2) * 1.95; r, h = .275, .72; y, z = top[1] + .2, top[2] - .22; k = 14 if l == 0 else 6
        prof = [(-h, 0), (-h, r * .72), (-h + .05, r), (h - .05, r), (h, r * .72), (h, 0)] if l == 0 else [(-h, 0), (-h, r), (h, r), (h, 0)]; a = np.linspace(0, 2 * math.pi, k + 1)
        for (x0, r0), (x1, r1) in zip(prof, prof[1:]):
            m = np.array([r0 - r1, x1 - x0]); m = m / max(np.linalg.norm(m), 1e-9); p = np.concatenate([np.stack([np.full(k + 1, x0) + cx, y + r0 * np.cos(a), z + r0 * np.sin(a)], 1), np.stack([np.full(k + 1, x1) + cx, y + r1 * np.cos(a), z + r1 * np.sin(a)], 1)]); nn = np.tile(np.stack([np.full(k + 1, m[0]), m[1] * np.cos(a), m[1] * np.sin(a)], 1), (2, 1)); v = k + 1
            s.add(p, nn, np.concatenate([np.column_stack([np.zeros(v) + x0, a * .28]), np.column_stack([np.zeros(v) + x1, a * .28])]) if abs(m[1]) > .3 else p[:, [1, 2]], 'paint', OWN, [[j, j + 1, v + j + 1] for j in range(k) if r0 > 0] + [[j, v + j + 1, v + j] for j in range(k) if r1 > 0], np.clip(.75 + .35 * nn[:, 1], .5, 1))
        if l == 0:
            for x in (cx - .5, cx + .5): s.box((x - .02, 0, z - .1), (x + .02, y - r + .03, z - .06), 'zinc'); s.box((x - .02, 0, z + .3), (x + .02, y - r * .8, z + .34), 'zinc'); s.box((x - .02, y - r - .02, z - .3), (x + .02, y - r + .02, z + .36), 'zinc'); s.tube([(x, .05, low[2] - .05), (x, top[1] - .02, top[2] + .02)], .02, 4, 'zinc', cap=False)
            s.tube([(cx + .74, y, z), (cx + .84, y - .05, z), (cx + .84, .12, z + .1), (cx + .84, .06, z - .9)], .022, 5, 'rubber', (2.5, 2.5, 2.5), cap=False); s.tube([(cx - .74, y + .1, z), (cx - .9, y - .1, z + .2), tuple(np.array([cx - .9, 0, 0]) + top - (0, .02, 0))], .02, 5, 'zinc', cap=False); s.tube([(cx - .3, y + r - .02, z), (cx - .3, y + r + .08, z)], .03, 6, 'zinc')
    if l == 0:
        for e, x in ((-1, .5), (1, .62)): s.tube([(x * total / 2, top[1] + .1, top[2] - .45), (x * total / 2, .05, top[2] - .62), (x * total / 2 + .15 * e, .04, top[2] - 1.7)], .022, 4, 'rubber', (1, 1, 1), cap=False, shade=1)


def ac_unit(s, l):
    s.box((-.42, .1, -.16), (.42, .72, .16), 'paint', OWN, skip='y', faces=dict(Z='fan', z='louvre'))
    if l == 0: s.box((.42, .3, -.1), (.47, .5, .08), 'plastic', (.8, .8, .78)); s.tube([(.45, .35, 0), (.55, .3, -.05), (.56, .05, -.2), (.56, .03, -.7)], .025, 5, 'plastic', (.9, .9, .86)); [s.box((x, 0, -.2), (x + .05, .1, .2), 'zinc') for x in (-.35, .3)]


def ac_unit_big(s, l):
    s.box((-.6, .14, -.5), (.6, 1.25, .5), 'paint', OWN, skip='y', faces=dict(X='louvre', x='louvre', z='louvre', **({'Y': 'fan'} if l else {})))
    if l: return
    s.turned([(.44, 1.25), (.47, 1.36), (.45, 1.38), (.42, 1.3)], 16, 'plastic', (.3, .3, .3), shade=1); a = np.linspace(0, 2 * math.pi, 17)[:-1]; s.add(np.column_stack([np.sin(a) * .44, np.full(16, 1.335), np.cos(a) * .44]), [(0, 1, 0)] * 16, np.column_stack([np.sin(a), np.cos(a)]) * .5 + .5, 'fan', (1, 1, 1), [[0, i, i + 1] for i in range(1, 15)], 1)
    for x in (-.5, .5): s.box((x - .06, 0, -.52), (x + .06, .14, .52), 'zinc', (.8, .8, .8))
    s.box((-.2, .5, .5), (.35, 1.0, .53), 'plastic', (.75, .75, .73)); s.tube([(.45, .4, .5), (.45, .35, .7), (.45, .06, .8), (.45, .05, 1.5)], .035, 6, 'rubber', (2, 2, 2))


def water_tank(s, l):
    k = 16 if l == 0 else 7; c = SECOND; r = .62; s.turned([(r, .1), (r, 1.35), (r * .8, 1.52), (r * .32, 1.6), (0, 1.6)] if l == 0 else [(r, .1), (r, 1.38), (r * .4, 1.6), (0, 1.6)], k, 'plastic', c)
    if l == 0:
        for y in (.38, .62, .86, 1.1): s.turned([(r, y - .03), (r + .014, y - .012), (r + .014, y + .012), (r, y + .03)], k, 'plastic', c)
        s.turned([(.2, 1.58), (.2, 1.66), (0, 1.69)], 10, 'plastic', (.3, .3, .3), shade=1); s.box((-.6, 0, -.6), (.6, .1, .6), 'concrete', skip='y'); s.tube([(.6, .22, 0), (.8, .22, 0), (.8, .05, 0), (1.3, .05, .1)], .025, 5, 'zinc')
    else: s.box((-.6, 0, -.6), (.6, .1, .6), 'concrete', skip='y')


def dish(s, l):
    n, m = (14, 3) if l == 0 else (7, 1); r = .45; el = math.radians(48); a = np.linspace(0, 2 * math.pi, n + 1); rr = np.linspace(0, r, m + 1); d = .32 * rr ** 2 / r; p = np.stack([rr[:, None] * np.cos(a)[None], rr[:, None] * np.sin(a)[None], np.tile(d[:, None], (1, n + 1))], 2); nn = np.stack([-rr[:, None] * .64 / r * np.cos(a)[None], -rr[:, None] * .64 / r * np.sin(a)[None], np.ones((m + 1, n + 1))], 2); f = lambda v: rotate(v, 'x', -el); c = np.array([0, 1.05, .06]); w = n + 1
    t = [[i * w + j, i * w + j + 1, (i + 1) * w + j + 1] for i in range(1, m) for j in range(n)] + [[i * w + j, (i + 1) * w + j + 1, (i + 1) * w + j] for i in range(m) for j in range(n)]; t = [q[::-1] for q in t]; uv = p.reshape(-1, 3)[:, :2]; s.add(f(p.reshape(-1, 3)) + c, f(nn.reshape(-1, 3)), uv, 'paint', OWN, t, 1); s.add(f(p.reshape(-1, 3) - (0, 0, .012)) + c, -f(nn.reshape(-1, 3)), uv, 'paint', (.6, .6, .6), [q[::-1] for q in t], .8)
    s.tube([(0, 0, 0), (0, 1.02, 0)], .028, 6 if l == 0 else 3, 'zinc', cap=False)
    if l == 0: lnb = f(np.array([[0, -.12, .5]]))[0] + c; s.tube([f(np.array([[0, -r, .3]]))[0] + c - (0, .0, .0), lnb], .012, 4, 'zinc'); s.box(lnb - .035, lnb + .035, 'plastic', (.85, .85, .83)); s.box((-.2, 0, -.2), (.2, .06, .2), 'concrete')


def antenna(s, l):
    s.tube([(0, 0, 0), (0, 3.1, 0)], .022, 5 if l == 0 else 3, 'zinc', cap=False); s.tube([(0, 2.95, -.55), (0, 2.95, .95)], .014, 4 if l == 0 else 3, 'zinc', cap=False)
    for i in range(9 if l == 0 else 4): z = -.5 + i * (.17 if l == 0 else .42); h = .42 - .018 * i * (1 if l == 0 else 2.4); s.box((-h, 2.955, z - .008), (h, 2.971, z + .008), 'zinc', shade=1, skip='xX' + ('' if l == 0 else 'yz'))
    if l == 0: s.box((-.25, 2.75, -.56), (.25, 3.15, -.55), 'mesh', (1.6, 1.3, 1.4), shade=1); s.box((-.16, 0, -.16), (.16, .08, .16), 'concrete'); [s.tube([(0, 2.1, 0), (x, .02, z)], .004, 3, 'zinc', cap=False) for x, z in ((1.1, .5), (-1, .7), (.1, -1.2))]


def vent_pipe(s, l):
    k = 9 if l == 0 else 5; s.turned([(.075, 0), (.075, .72)], k, 'plastic', (.8, .79, .75)); s.turned([(.13, .74), (.13, .8), (.04, .9), (0, .9)], k, 'zinc', shade=1)
    if l == 0: s.turned([(.15, 0), (.12, .06), (.075, .1)], k, 'rubber', (2.2, 2.2, 2.2)); s.turned([(0, .74), (.13, .74)], k, 'zinc', shade=.4)


def roof_hatch(s, l):
    s.box((-.5, 0, -.5), (.5, .32, .5), 'concrete', (1.2, 1.18, 1.1), skip='yY'); s.box((-.56, .3, -.56), (.56, .37, .56), 'zinc', (1.05, 1.05, 1.05), skip='y', shade=1)
    if l == 0: s.box((-.42, .37, -.42), (.42, .4, .42), 'paint', (.75, .74, .7), skip='y', shade=1); s.box((-.08, .4, .3), (.08, .44, .34), 'rust', shade=1); [s.box((x, .28, -.6), (x + .1, .4, -.54), 'rust') for x in (-.35, .25)]


def laundry(s, l):
    w = 1.7
    for x in (-w, w):
        s.tube([(x, 0, 0), (x, 1.8, 0)], .025, 5 if l == 0 else 3, 'paint', STEEL, cap=False); s.box((x - .02, 1.77, -.5), (x + .02, 1.81, .5), 'paint', STEEL, skip='zZ' if l else '')
    tints = [OWN, (.93, .92, .9), SECOND, (.9, .88, .84), (.12, .16, .3), OWN, (.8, .8, .78), (.5, .1, .1), (.93, .92, .88), SECOND]
    for i, z in enumerate((-.45, -.15, .15, .45) if l == 0 else (-.35, .35)):
        if l == 0: s.tube([(-w, 1.8, z), (0, 1.74, z), (w, 1.8, z)], .005, 3, 'plastic', (.9, .9, .9), cap=False)
        x = -w + .15 + .1 * i
        while x < w - .35:
            c = s.r.uniform(.35, .95) if l == 0 else 1.05; h = s.r.uniform(.45, 1.15); q = min(x + c, w - .1); t = tints[s.r.integers(len(tints))]; n = 3 if l == 0 else 1; e = np.linspace(x, q, n + 1); sway = s.r.normal(0, .05, n + 1)
            for j in range(n): s.quad((e[j], 1.77 - h, z + sway[j]), (e[j + 1], 1.77 - h, z + sway[j + 1]), (e[j + 1], 1.77, z), (e[j], 1.77, z), 'cloth', t, 1, True)
            x = q + s.r.uniform(.05, .3)


def railing(s, l):
    """two metres of it: hoops of bent tube along the kerb, blue and white in turns"""
    r = .16; bend = np.linspace(math.pi, 0, 7) if l == 0 else (math.pi * .75, math.pi * .25)
    for x, tint in ((-.5, (.04, .14, .36)), (.5, WHITE)):
        top = [(x + math.copysign(.46 - r, math.cos(a)) + r * math.cos(a), .95 - r + r * math.sin(a), 0) for a in bend]; line = [(x - .46, 0, 0), *top, (x + .46, 0, 0)]
        s.tube(line, .027, 6 if l == 0 else 3, 'paint', tint, cap=False); s.tube([(x - .46, .5, 0), (x + .46, .5, 0)], .022, 5 if l == 0 else 3, 'paint', tint, cap=False)


def railing_bars(s, l):
    """two metres of straight bars between two rails"""
    grey = (.3, .31, .3); n, w = (15, .009) if l == 0 else (6, .022); s.box((-1.03, 0, -.03), (-.97, 1.04, .03), 'paint', grey, skip='y')
    for y in (.14, .97): s.box((-1, y - .02, -.02), (1, y + .02, .02), 'paint', grey, skip='xX' if l == 0 else 'xXy', shade=1)
    for x in (np.arange(n) + .5) * 2 / n - 1: s.box((x - w, .14, -w), (x + w, .97, w), 'paint', grey, skip='yY' if l == 0 else 'yYxX')


#          function, on a roof, height of the middle, radius
THINGS = {
    'street_lamp': (street_lamp, 0), 'traffic_light': (traffic_light, 0), 'bench': (bench, 0), 'bus_stop': (bus_stop, 0), 'recycling_bin': (recycling_bin, 0), 'litter_bin': (litter_bin, 0), 'kiosk_awning': (awning, 0),
    'shade_sail': (shade_sail, 0), 'playground_set': (playground, 0), 'beach_umbrella': (beach_umbrella, 0), 'umbrella_closed': (umbrella_closed, 0), 'sign_post': (sign_post, 0), 'bollard': (bollard, 0), 'planter': (planter, 0), 'scaffold': (scaffold, 0), 'railing': (railing, 0), 'railing_bars': (railing_bars, 0),
    'solar_heater': (heater, 1), 'solar_heater_double': (lambda s, l: heater(s, l, 2), 1), 'ac_unit': (ac_unit, 1), 'ac_unit_big': (ac_unit_big, 1), 'water_tank': (water_tank, 1), 'satellite_dish': (dish, 1), 'antenna': (antenna, 1),
    'vent_pipe': (vent_pipe, 1), 'roof_hatch': (roof_hatch, 1), 'laundry_line': (laundry, 1),
}


def build():
    meshes, info = {}, {}
    for name, (f, roof) in THINGS.items():
        for level in (0, 1):
            s = Shape(3); f(s, level); p, n, uv, c, t, m = meshes[f'{name}/{level}'] = s.arrays(); assert np.isfinite(p).all() and np.isfinite(n).all(), name; g = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]]); wrong = ((g * n[t].sum(1)).sum(1) < -1e-9).mean(); size = p.max(0) - p.min(0)
            if level == 0: middle = float(p[:, 1].max() + p[:, 1].min()) / 2; info[name] = dict(size=np.round(size, 2).tolist(), middle=round(middle, 2), radius=round(float(np.linalg.norm(p - (0, middle, 0), axis=1).max()), 2), roof=bool(roof))
            if level == 0 or wrong > 0 or len(t) > 60: print(f'{name + " " + str(level):24s} {len(t):5d} triangles  size {np.round(size, 2).tolist()}' + (f'  {wrong:.0%} INSIDE OUT' if wrong > 0 else ''))
    write_meshes(f'{OUT}/things.bin', meshes, 16, info)


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True); what = sys.argv[1:] or ['picture', 'shapes']
    if 'picture' in what: draw()
    if 'shapes' in what: build()
