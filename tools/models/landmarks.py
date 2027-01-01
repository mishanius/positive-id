"""Makes public/props/landmarks.bin: what everybody from there knows, built by this program after pictures from above and from the street (docs/landmarks.md).

    tools/models/.venv/bin/python -I tools/models/landmarks.py

Same corners and materials as the things in the street (things.py), so they are drawn by the same shader; only the file has a larger measure, 64 m instead
of 16. Front to +z, foot on y = 0: the ground, for boats the waterline, for the tops of towers the roof, for the bridge its deck. Level 0 from near by, level
1 from everywhere else.
"""
import math, os, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '..', '..', 'public', 'props'); sys.path[:0] = [HERE, os.path.join(HERE, '..', 'pack')]
from buffers import write_meshes
from things import OWN, Shape

METRES = 64
PALE, CREAM, SILVER, BLACK = (1.5, 1.46, 1.36), (1.55, 1.42, 1.2), (1.5, 1.6, 1.65), (.045, .045, .05)


def polar(r, a, y): return (r * math.sin(a), y, r * math.cos(a))


def bar(s, a, b, width, matter, tint, sides=4):
    """a straight piece of steel"""
    s.tube([a, b], width * (.707 if sides == 4 else .6), sides, matter, tint, cap=False, shade=1, smooth=False)


def lattice(s, a, b, size, panel, matter, tint, width=.09, across=None):
    """a box girder from a to b: four chords, and a zigzag on each side"""
    a, b = np.array(a, float), np.array(b, float); d = b - a; length = np.linalg.norm(d); d /= length; u = np.cross(d, across if across is not None else ((0, 1, 0) if abs(d[1]) < .9 else (0, 0, 1))); u /= np.linalg.norm(u); v = np.cross(d, u); corners = [u * i * size / 2 + v * j * size / 2 for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    for c in corners: bar(s, a + c, b + c, width, matter, tint)
    n = max(2, round(length / panel))
    for k in range(n):
        for j in range(4): c, e = (corners[j], corners[(j + 1) % 4]) if (k + j) % 2 else (corners[(j + 1) % 4], corners[j]); bar(s, a + d * length * k / n + c, a + d * length * (k + 1) / n + e, width * .6, matter, tint, 3)


# ------------------------------------------------------------------------------------------------ the open-air theatre in the park

def amphitheatre(s, l):
    """A fan of three banks of seats that looks at a stage under a steel frame. The point of the fan is the middle of the model, the stage house stands behind it."""
    edge = math.radians(56); aisles = np.linspace(-edge, edge, 6); seat, step = (.36, .42, .5), (1.35, 1.32, 1.24)
    banks = [(14., 28.6, 16, .15, .35), (30.6, 42.6, 13, .18, 3.25), (44.4, 51.6, 8, .22, 6.1)]; rim = 53.2; top = 7.86
    for (r0, r1, rows, rise, y0), (walk, y_walk) in zip(banks, ((30.6, 2.75), (44.4, 5.6), (rim, top))):
        per = (r1 - r0) / rows
        for a0, a1 in zip(aisles, aisles[1:]):
            n = 3 if l == 0 else 2; cut = np.linspace(a0, a1, n + 1)
            for b0, b1 in zip(cut, cut[1:]):
                g0, g1 = (.75 / r0 if b0 == a0 else 0), (.75 / r0 if b1 == a1 else 0); c0, c1 = b0 + g0 * .8, b1 - g1 * .8
                if l == 0:
                    for k in range(rows):
                        r, y = r0 + per * k, y0 + rise * k; low = y - rise if k else max(y - .5, 0)
                        s.quad(polar(r, c1, low), polar(r, c0, low), polar(r, c0, y), polar(r, c1, y), 'concrete', step, .7); s.quad(polar(r, c1, y), polar(r, c0, y), polar(r + per * .5, c0, y), polar(r + per * .5, c1, y), 'concrete', step, 1)
                        s.quad(polar(r + per * .5, c1, y + .02), polar(r + per * .5, c0, y + .02), polar(r + per, c0, y + .02), polar(r + per, c1, y + .02), 'plastic', seat, .9)
                else:
                    s.quad(polar(r0, b1, max(y0 - .5, 0)), polar(r0, b0, max(y0 - .5, 0)), polar(r0, b0, y0), polar(r0, b1, y0), 'concrete', step, .7); s.quad(polar(r0, b1, y0), polar(r0, b0, y0), polar(r1, b0, y0 + rise * rows), polar(r1, b1, y0 + rise * rows), 'concrete', (.84, .86, .86), 1)
        # the stairs between the blocks, and the walk behind them
        for a in aisles: w0, w1 = .75 / r0, .75 / r1; s.quad(polar(r0, a + w0, y0 - rise + .05), polar(r0, a - w0, y0 - rise + .05), polar(r1, a - w1, y_walk + .05), polar(r1, a + w1, y_walk + .05), 'concrete', PALE, 1)
        ring = np.linspace(-edge, edge, 21 if l == 0 else 11)
        for b0, b1 in zip(ring, ring[1:]): s.quad(polar(r1, b1, y_walk), polar(r1, b0, y_walk), polar(walk, b0, y_walk), polar(walk, b1, y_walk), 'concrete', PALE, 1)
    # the wall round the outside, with a parapet and dark doors under the seats; the two ends of the fan
    ring = np.linspace(-edge, edge, 31 if l == 0 else 11)
    for i, (b0, b1) in enumerate(zip(ring, ring[1:])):
        s.quad(polar(rim, b0, 0), polar(rim, b1, 0), polar(rim, b1, top + 1.1), polar(rim, b0, top + 1.1), 'concrete', PALE)
        if l == 0:
            s.quad(polar(rim - .3, b1, top), polar(rim - .3, b0, top), polar(rim - .3, b0, top + 1.1), polar(rim - .3, b1, top + 1.1), 'concrete', PALE, 1); s.quad(polar(rim - .3, b1, top + 1.1), polar(rim - .3, b0, top + 1.1), polar(rim, b0, top + 1.1), polar(rim, b1, top + 1.1), 'concrete', PALE, 1)
            if i % 5 == 2: q = (b1 - b0) * .2; s.quad(polar(rim + .04, b0 + q, 0), polar(rim + .04, b1 - q, 0), polar(rim + .04, b1 - q, 3.2), polar(rim + .04, b0 + q, 3.2), 'rubber', (1, 1, 1), 1)
    for side in (-1, 1):
        a = edge * side; line = [(14., 0), (14., .35), (28.6, 2.75), (30.6, 2.75), (30.6, 3.25), (42.6, 5.6), (44.4, 5.6), (44.4, 6.1), (51.6, 7.86), (rim, 7.86), (rim, 8.96)]
        for (r0, y0), (r1, y1) in zip(line, line[1:]):
            if r1 > r0: q = [polar(r0, a, 0), polar(r1, a, 0), polar(r1, a, y1 + .9), polar(r0, a, y0 + .9)]; s.quad(*(q if side < 0 else q[::-1]), 'concrete', PALE, both=l == 0)
    # the round floor before the stage
    ring = np.linspace(-1.35, 1.35, 13 if l == 0 else 7)
    for b0, b1 in zip(ring, ring[1:]): s.add([(0, .04, 0), polar(13.9, b0, .04), polar(13.9, b1, .04)], [(0, 1, 0)] * 3, [(0, 0), (1, 1), (0, 1)], 'concrete', PALE, [[0, 1, 2]], 1)
    # stage house: a back building, two wings, the stage between them
    white = (1.62, 1.6, 1.52); s.box((-21.5, 0, -30), (22, 7.6, -15), 'concrete', white, skip='yY'); s.box((-21.5, 0, -15), (-16, 5.2, -1), 'concrete', white, skip='yYz'); s.box((16, 0, -15), (22, 5.2, -1), 'concrete', white, skip='yYz')
    for x0, x1, z0, z1, y in ((-21.5, 22, -30, -15, 7.2), (-21.5, -16, -15, -1, 4.9), (16, 22, -15, -1, 4.9)):
        for a, b in zip(np.linspace(x0, x1, 9 if l == 0 and x1 - x0 > 10 else 2), np.linspace(x0, x1, 9 if l == 0 and x1 - x0 > 10 else 2)[1:]): s.quad((a, y, z1), (b, y, z1), (b, y, z0), (a, y, z0), 'zinc', SILVER if y > 6 else PALE, 1)
    s.box((-16, 0, -15), (16, 1.25, -.6), 'wood', (.35, .32, .3), skip='yzxX', shade=1)
    if l == 0:
        s.quad((-16, 1.25, -14.9), (16, 1.25, -14.9), (16, 7.6, -14.9), (-16, 7.6, -14.9), 'rubber', shade=1)
        for x in (-17.5, -9, 1, 10, 18): s.box((x - 1, .05, -30.06), (x + 1, 2.9, -30), 'rubber', skip='yZ', shade=1)
        for x in (-20, -18, 18.2, 20): s.box((x - .5, 2.6, -1), (x + .5, 3.8, -.94), 'glass', skip='yz', shade=1)
        for x in np.linspace(-14, 14, 5): s.box((x - 1.3, 7.2, -27), (x + 1.3, 8.3, -24.5), 'zinc', (1.1, 1.1, 1.1), skip='y')
    # the roof of the stage: black lattice, silver skin
    high, xs, zs = 10.6, (-13.2, 13.2), (-13.4, -1.6)
    if l == 0:
        for x in xs:
            for z in zs: lattice(s, (x, 0, z), (x, high, z), .8, 1.3, 'paint', BLACK)
            lattice(s, (x, high, zs[0]), (x, high, zs[1]), .9, 1.5, 'paint', BLACK)
        for z in zs: lattice(s, (xs[0], high, z), (xs[1], high, z), .9, 1.65, 'paint', BLACK)
        for z in np.linspace(-10.5, -4.5, 3): bar(s, (xs[0], high, z), (xs[1], high, z), .16, 'paint', BLACK)
        s.box((-7, 2.2, -12.9), (7, 8.6, -12.6), 'glass', (.5, .5, .55), shade=1)
    else:
        for x in xs:
            for z in zs: s.box((x - .35, 0, z - .35), (x + .35, high, z + .35), 'paint', (.1, .1, .11), skip='yY', shade=1)
        s.box((-13.6, high - .4, -13.8), (13.6, high + .4, -1.2), 'paint', (.1, .1, .11), skip='yY', shade=1)
    bend = np.linspace(-1, 1, 7 if l == 0 else 3); rise = lambda q: high + .55 + .9 * (1 - q * q)
    for q0, q1 in zip(bend, bend[1:]):
        p = [(-14.2, rise(q0), -7.5 + 7.2 * q0), (-14.2, rise(q1), -7.5 + 7.2 * q1), (14.2, rise(q1), -7.5 + 7.2 * q1), (14.2, rise(q0), -7.5 + 7.2 * q0)]; s.quad(*p, 'zinc', SILVER, 1, both=True)
    # the white wall behind the house, with small pale blue pyramids on it
    s.box((-30, 0, -31), (30, 3, -30.6), 'concrete', white, skip='y')
    if l == 0:
        for x in np.linspace(-28.5, 28.5, 12):
            b = [(x - .5, 3, -31.3), (x + .5, 3, -31.3), (x + .5, 3, -30.3), (x - .5, 3, -30.3)]; t = (x, 3.95, -30.8)
            for i in range(4): p, q = b[(i + 1) % 4], b[i]; n = np.cross(np.subtract(q, p), np.subtract(t, p)); s.add([p, q, t], [n / np.linalg.norm(n)] * 3, [(0, 1), (1, 1), (.5, 0)], 'paint', (.5, .68, .82), [[0, 1, 2]], 1)


# ------------------------------------------------------------------------------------------------ the culture hall

# its outline at the height of the roof, measured from above (x, z), from the north-west round by the south
HALL = np.array([(-22.4, -24.3), (-13.3, -11.7), (-32.7, 11.8), (-32.7, 29.2), (-26.0, 38.9), (-12.5, 44.0), (3.6, 44.3), (20.0, 43.1), (28.7, 38.3), (32.7, 28.8), (31.1, 15.8), (19.7, -11.2), (25.8, -17.1), (30.1, -23.9), (28.1, -33.5), (21.4, -38.5), (9.9, -43.4), (-6.2, -44.3), (-19.5, -40.0), (-22.5, -33.1)])


def smooth(points, step):
    """a closed line through the points, bent softly, in pieces of about that length"""
    n = len(points); line = []
    for i in range(n):
        a, b, c, d = (points[(i + k) % n] for k in (-1, 0, 1, 2)); m = max(1, round(np.linalg.norm(c - b) / step)); t = (np.arange(m) / m)[:, None]; u, v = (c - a) * .34, (d - b) * .34
        line.append((2 * t ** 3 - 3 * t ** 2 + 1) * b + (t ** 3 - 2 * t ** 2 + t) * u + (-2 * t ** 3 + 3 * t ** 2) * c + (t ** 3 - t ** 2) * v)
    return np.concatenate(line)


def culture_hall(s, l):
    """Two wings of light metal that swing up and out from a low waist, like an open book; the walls lean outwards, tall glass between the wings and over the entrance."""
    def high(x, z):
        """the roof: lowest at the waist, rising to both ends, more at one corner of each"""
        u = np.maximum(z + 11, 0) / 55.; v = np.maximum(-11 - z, 0) / 33.; return 12.5 + 8.2 * u ** 1.5 + 6.6 * v ** 1.4 + (x / 33.) ** 2 * (2.2 * u + 1.4 * v) - 1.6 * x / 33. * u + 1.5 * x / 33. * v
    edge = smooth(HALL, 3. if l == 0 else 8.5); n = len(edge); top = np.column_stack([edge[:, 0], high(edge[:, 0], edge[:, 1]), edge[:, 1]]); rows = np.array([0, .14, .3, .48, .66, .83, 1.] if l == 0 else [0, .4, 1.])
    def wall(i, t):
        """a point of the skin: the foot stands well inside the edge of the roof"""
        x, y, z = top[i % n]; k = .24 * (1 - t) ** 1.45; middle = 0.; return np.array([x + (middle - x) * k, y * t, z - (z + 8) * k * .62])
    glass = lambda x, z: (-27 < z < 14 and x < 0) or (-22 < z < 3 and x > 0) or (abs(x) < 11 and z > 40)
    metal = lambda: tuple(np.array(SILVER) * .93 * s.r.uniform(.93, 1.05))
    for i in range(n):
        x, z = (edge[i] + edge[(i + 1) % n]) / 2; clear = glass(x, z)
        for j, (t0, t1) in enumerate(zip(rows, rows[1:])):
            q = [wall(i, t0), wall(i + 1, t0), wall(i + 1, t1), wall(i, t1)]; pane = clear and (1 <= j <= 4 if l == 0 else j == 0)
            if clear and z > 40 and j == 0: pane = True
            s.quad(*q, 'glass' if pane else 'zinc', (1.1, 1.15, 1.25) if pane else metal(), .55 + .45 * min(1, t0 * 3 + .2))
        # blades of metal stand out between the panes
        if clear and l == 0 and i % 2 == 0:
            for t0, t1 in ((.02, .45), (.45, .9)): a, b = wall(i, t0), wall(i, t1); out = np.array([a[0], 0, (a[2] + 8) * .6]); out /= np.linalg.norm(out); s.quad(a, a + out * .9, b + out * .9, b, 'zinc', SILVER, 1, both=True)
    # a bright edge runs round the roof, a little higher than the sheets inside it
    inner = [(top[i] - (top[i] - (0, 0, top[i][2] * .8 - 2)) * (.045, 0, .03)) for i in range(n)]
    for i in range(n):
        a, b, c, d = top[i], top[(i + 1) % n], inner[(i + 1) % n], inner[i]; up = np.array([0, .45, 0]); s.quad(a + up, b + up, c + up, d + up, 'paint', (1.02, 1.05, 1.06), 1)
        s.quad(a, b, b + up, a + up, 'paint', (.9, .93, .95), 1)
        if l == 0: s.quad(c, d, d + up, c + up, 'zinc', SILVER, .9)
    # the roof in strips from side to side
    lo, hi = edge[:, 1].min() + .4, edge[:, 1].max() - .4; zs = np.linspace(lo, hi, 27 if l == 0 else 9); m = 10 if l == 0 else 3; ring = np.array([(p[0], p[2]) for p in inner])
    def span(z):
        a, b = ring, np.roll(ring, -1, 0); k = (a[:, 1] - z) * (b[:, 1] - z) <= 0; f = (z - a[k, 1]) / np.where(np.abs(b[k, 1] - a[k, 1]) < 1e-6, 1e-6, b[k, 1] - a[k, 1]); x = a[k, 0] + (b[k, 0] - a[k, 0]) * f; return (x.min(), x.max()) if len(x) > 1 else (0, 0)
    for z0, z1 in zip(zs, zs[1:]):
        (a0, a1), (b0, b1) = span(z0), span(z1)
        for k in range(m):
            f0, f1 = k / m, (k + 1) / m; q = [(a0 + (a1 - a0) * f0, z0), (b0 + (b1 - b0) * f0, z1), (b0 + (b1 - b0) * f1, z1), (a0 + (a1 - a0) * f1, z0)]; s.quad(*[(x, high(x, z) + .12, z) for x, z in q], 'zinc', tuple(np.array(metal()) * .8), 1)
    # a roof over the entrance, steps, a low base of stone
    s.box((-12, 4.6, 39), (12, 5.0, 47.5), 'paint', (1, 1.03, 1.05), shade=1); s.box((-13, 0, 38), (13, .32, 49), 'concrete', PALE, skip='y', shade=1)
    if l == 0:
        for x in (-10.5, -3.5, 3.5, 10.5): s.tube([(x, .3, 46.6), (x, 4.6, 46.6)], .22, 6, 'paint', (.95, .97, 1), cap=False, shade=1)


# ------------------------------------------------------------------------------------------------ boats, zero at the waterline, bow to +z

def hull(s, length, beam, height, l, stripe):
    """sides, deck and stern; returns the half width and the height of the edge at a place along it (-1 stern .. 1 bow)"""
    wide = lambda t: beam / 2 * (1 - .16 * max(-t, 0) ** 2) * math.sqrt(max(1 - max(t + .15, 0) ** 2.2 / 1.15 ** 2.2, 0)); edge = lambda t: height * (1 + .28 * max(t, 0) ** 2); white = (1.16, 1.16, 1.13)
    ts = np.linspace(-1, 1, 9 if l == 0 else 4)
    for a, b in zip(ts, ts[1:]):
        for q in (1, -1):
            p = [(q * wide(a) * .8, -.15, a * length / 2), (q * wide(b) * .74, -.15, b * length / 2 * .97), (q * wide(b), edge(b), b * length / 2), (q * wide(a), edge(a), a * length / 2)]; s.quad(*(p[::-1] if q > 0 else p), 'paint', white, .95)
            if l == 0: m = [(q * (wide(t) * k + .012), y, t * length / 2) for t, k, y in ((a, .93, edge(a) * .62), (b, .92, edge(b) * .62), (b, .965, edge(b) * .78), (a, .965, edge(a) * .78))]; s.quad(*(m[::-1] if q > 0 else m), 'paint', stripe, 1)
        s.quad((-wide(a) * .97, edge(a) - .04, a * length / 2), (-wide(b) * .97, edge(b) - .04, b * length / 2), (wide(b) * .97, edge(b) - .04, b * length / 2), (wide(a) * .97, edge(a) - .04, a * length / 2), 'plastic', (1.14, 1.12, 1.04), 1)
    s.quad((wide(-1) * .8, -.15, -length / 2), (-wide(-1) * .8, -.15, -length / 2), (-wide(-1), height, -length / 2), (wide(-1), height, -length / 2), 'paint', white, .9); return wide, edge


def boat_motor(s, l):
    wide, edge = hull(s, 7.5, 2.7, .95, l, OWN); y = .93; white = (1.16, 1.16, 1.14)
    # cabin in front of the middle, glass all round its upper half
    lo, hi = [(-.95, y, -.5), (.95, y, -.5), (.62, y + .12, 1.9), (-.62, y + .12, 1.9)], [(-.8, y + .85, -.35), (.8, y + .85, -.35), (.5, y + .62, 1.1), (-.5, y + .62, 1.1)]
    for i in range(4): a, b = (i + 1) % 4, i; s.quad(lo[a], lo[b], hi[b], hi[a], 'glass' if i != 0 or l else 'paint', (1.2, 1.3, 1.5) if i != 0 or l else white, 1)
    s.quad(hi[0], hi[3], hi[2], hi[1], 'paint', white, 1)
    if l == 0:
        s.quad((-1.0, y + .02, -3.3), (-1.0, y + .02, -.55), (1.0, y + .02, -.55), (1.0, y + .02, -3.3), 'wood', (1.3, 1.25, 1.15), .7); s.box((-.95, y, -3.35), (.95, y + .42, -2.9), 'plastic', (1.1, 1.08, 1.02), skip='y', shade=1); s.box((-.3, y, -1.5), (.3, y + .9, -1.2), 'plastic', (1.1, 1.1, 1.08), skip='y', shade=1)
        # a cloth roof over the back on four thin tubes, two engines, a rail round the bow
        s.quad((-1.05, 2.55, -2.9), (-1.0, 2.68, -.5), (1.0, 2.68, -.5), (1.05, 2.55, -2.9), 'cloth', OWN, 1, both=True)
        for x in (-1, 1):
            for z in (-2.8, -.6): s.tube([(x, y, z), (x, 2.58, z)], .02, 3, 'zinc', (1.5, 1.5, 1.5), cap=False, shade=1)
            s.box((x * .42 - .17, .35, -4.25), (x * .42 + .17, 1.25, -3.75), 'paint', BLACK, shade=1)
            s.tube([(x * .95, y + .5, 1.4), (x * .72, y + .62, 2.5), (x * .05, y + .78, 3.5)], .018, 3, 'zinc', (1.6, 1.6, 1.6), cap=False, shade=1)
    else: s.quad((-1.05, 2.55, -2.9), (-1.0, 2.68, -.5), (1.0, 2.68, -.5), (1.05, 2.55, -2.9), 'cloth', OWN, 1, both=True)


def boat_sail(s, l):
    wide, edge = hull(s, 11.5, 3.5, 1.15, l, (.05, .09, .22)); y = 1.12; white = (1.16, 1.16, 1.14); steel = (1.5, 1.52, 1.55)
    lo, hi = [(-1.15, y, -1.4), (1.15, y, -1.4), (.55, y + .1, 3.2), (-.55, y + .1, 3.2)], [(-1.0, y + .55, -1.3), (1.0, y + .55, -1.3), (.42, y + .38, 2.7), (-.42, y + .38, 2.7)]
    for i in range(4): a, b = (i + 1) % 4, i; s.quad(lo[a], lo[b], hi[b], hi[a], 'glass' if i in (1, 3) else 'paint', (1, 1, 1.1) if i in (1, 3) else white, 1)
    s.quad(hi[0], hi[3], hi[2], hi[1], 'paint', white, 1); s.tube([(0, y + .4, .9), (0, 14.6, .8)], .1 if l == 0 else .12, 5 if l == 0 else 3, 'zinc', steel, cap=False, shade=1)
    s.tube([(0, 2.55, .7), (0, 2.7, -2.0), (0, 2.5, -4.2)], (.13, .24, .1), 6 if l == 0 else 3, 'cloth', OWN, cap=False, shade=1)
    if l == 0:
        s.quad((-.9, y + .02, -5.2), (-.9, y + .02, -1.45), (.9, y + .02, -1.45), (.9, y + .02, -5.2), 'wood', (1.3, 1.2, 1.05), .7); s.box((-1.1, y, -5.3), (1.1, y + .35, -4.9), 'plastic', white, skip='y', shade=1)
        for h in (6.2, 10.4): bar(s, (-1.0, h, .85), (1.0, h, .85), .05, 'zinc', steel, 3)
        for a, b in (((0, 14.5, .8), (0, 1.5, 5.6)), ((0, 14.5, .8), (0, 1.2, -5.6)), ((0, 14.3, .8), (1.0, 10.4, .85)), ((1.0, 10.4, .85), (1.65, 1.1, .6)), ((0, 14.3, .8), (-1.0, 10.4, .85)), ((-1.0, 10.4, .85), (-1.65, 1.1, .6))): s.tube([a, b], .012, 3, 'zinc', steel, cap=False, shade=1)
        for q in (-1, 1): s.tube([(q * wide(t) * .96, edge(t) + .6, t * 5.75) for t in np.linspace(-.98, .96, 7)], .014, 3, 'zinc', steel, cap=False, shade=1)
        for q in (-1, 1):
            for t in np.linspace(-.9, .8, 5): s.tube([(q * wide(t) * .96, edge(t) - .05, t * 5.75), (q * wide(t) * .96, edge(t) + .6, t * 5.75)], .014, 3, 'zinc', steel, cap=False, shade=1)


# ------------------------------------------------------------------------------------------------ the purple bridge over the waist of the lake, zero on its deck

def lake_bridge(s, l):
    """Two trusses, 44 m long and 2.5 m high with the chord under the deck, and rails of tube on top; posts stand in the water."""
    violet, half, x = (.26, .1, .42), 22.0, 1.68; n = 16; zs = np.linspace(-half, half, n + 1); low, top = -.35, 1.45
    for q in (-1, 1):
        a = q * x
        if l: s.quad((a, low, -half * q), (a, low, half * q), (a, top, half * q), (a, top, -half * q), 'mesh', (.9, .36, 1.45), .85, both=True); continue
        for y, w in ((low, .22), (top, .16)): s.box((a - w / 2, y - w / 2, -half), (a + w / 2, y + w / 2, half), 'paint', violet, skip='', shade=1)
        for i, z in enumerate(zs): bar(s, (a, low, z), (a, top, z), .13, 'paint', violet)
        for i, (z0, z1) in enumerate(zip(zs, zs[1:])): bar(s, (a, low if i % 2 else top, z0), (a, top if i % 2 else low, z1), .1, 'paint', violet)
        for y in (.45, .95): s.tube([(a - q * .1, y, -half), (a - q * .1, y, half)], .03, 4, 'paint', violet, cap=False, shade=1)
    for z in (-14.6, 0, 14.6):
        for q in (-1, 1): s.tube([(q * 1.45, -2.2, z), (q * 1.45, low, z)], .16, 6 if l == 0 else 3, 'paint', violet, cap=False, shade=.8)
        if l == 0: bar(s, (-1.5, low - .1, z), (1.5, low - .1, z), .18, 'paint', violet)


# ------------------------------------------------------------------------------------------------ the tops of the two towers by the hall, zero on their roof, in the axes of the map

CROWN = [(-7.7, 3.69), (-5.24, 16.12), (9.0, 13.33), (7.12, 3.84), (17.01, 1.9), (14.65, -9.98), (-.95, -6.92), (-11.53, -14.06), (-18.46, -3.09)]
DOME = [(-7.23, 3.1), (-4.77, 15.53), (9.48, 12.72), (7.61, 3.24), (17.48, 1.3), (15.13, -10.58), (-.47, -7.52), (-11.03, -14.21), (-17.99, -3.69)]
STONE = (1.62, 1.5, 1.27)


def wall_round(s, ring, height, thick, l, teeth=0.):
    """a parapet on the edge of a roof, with battlements if `teeth` is their height"""
    for (x0, z0), (x1, z1) in zip(ring, ring[1:] + ring[:1]):
        d = np.array([x1 - x0, 0, z1 - z0]); w = np.linalg.norm(d); d /= w; out = np.array([-d[2], 0, d[0]]); a, b = np.array([x0, 0, z0]) + out * .12, np.array([x1, 0, z1]) + out * .12; up = np.array([0, height, 0]); back = -out * thick
        s.quad(a, b, b + up, a + up, 'concrete', STONE, 1); s.quad(b + back, a + back, a + back + up, b + back + up, 'concrete', STONE, .9); s.quad(a + up, b + up, b + back + up, a + back + up, 'concrete', STONE, 1)
        if teeth and l == 0:
            n = max(1, int(w / 2.4))
            for k in range(n): m = a + d * (w * (k + .5) / n); q = [m - d * .6, m + d * .6]; t = np.array([0, teeth, 0]); s.quad(q[0] + up, q[1] + up, q[1] + up + t, q[0] + up + t, 'concrete', STONE, 1); s.quad(q[1] + back + up, q[0] + back + up, q[0] + back + up + t, q[1] + back + up + t, 'concrete', STONE, 1); s.quad(q[0] + up + t, q[1] + up + t, q[1] + back + up + t, q[0] + back + up + t, 'concrete', STONE, 1); s.quad(q[1] + up, q[1] + back + up, q[1] + back + up + t, q[1] + up + t, 'concrete', STONE, 1); s.quad(q[0] + back + up, q[0] + up, q[0] + up + t, q[0] + back + up + t, 'concrete', STONE, 1)


def machines(s, l, places):
    for x, z in places: s.box((x - 1.1, 0, z - .7), (x + 1.1, 1.5, z + .7), 'paint', (.82, .82, .8), skip='y'); s.box((x - 1.02, 1.5, z - .62), (x + 1.02, 1.54, z + .62), 'fan', skip='y', shade=1) if l == 0 else None


def tower_crown(s, l):
    """like the head of a fortress: battlements, square turrets on the outer corners, and a smaller storey with battlements of its own in the middle"""
    wall_round(s, CROWN, 1.6, .5, l, .9); inner = [(-4.6, 1.5), (-3.4, 8.2), (4.6, 6.7), (3.4, .2), (8.6, -.9), (7.4, -6.2), (-3.2, -4.2)]
    for (x0, z0), (x1, z1) in zip(inner, inner[1:] + inner[:1]): s.quad((x0, 0, z0), (x1, 0, z1), (x1, 5.2, z1), (x0, 5.2, z0), 'concrete', STONE)
    s.add([(x, 5.2, z) for x, z in inner], [(0, 1, 0)] * 7, [(x * .06, z * .06) for x, z in inner], 'concrete', (1.3, 1.25, 1.1), [[0, 1, 2], [0, 2, 3], [0, 3, 6], [3, 4, 5], [3, 5, 6]], 1)
    if l == 0: sub = len(s.p); wall_round(s, inner, 1.3, .4, l, .7); s.p[sub:] = [p + (0, 5.2, 0) for p in s.p[sub:]]
    for x, z in (CROWN[1], CROWN[2], CROWN[4], CROWN[5], CROWN[7], CROWN[8]):
        x, z = x * .9, z * .9; s.box((x - 1.6, 0, z - 1.6), (x + 1.6, 4.4, z + 1.6), 'concrete', STONE, skip='y', shade=1)
        if l == 0:
            for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1)): s.box((x + i * 1.15 - .45, 4.4, z + j * 1.15 - .45), (x + i * 1.15 + .45, 5.3, z + j * 1.15 + .45), 'concrete', STONE, skip='y', shade=1)
    machines(s, l, [(11.5, -4.5), (-11, -6.5), (2.5, 10.5)])


def tower_dome(s, l):
    """a round pavilion with a dome on the corner that looks at the square, a low wall round the rest"""
    wall_round(s, DOME, 1.3, .4, l); x, z = 1.8, 9.2; turn = lambda profile, matter, tint: s.turned(profile, 20 if l == 0 else 8, matter, tint, (x, 0, z), shade=1)
    turn([(4.9, 0), (4.9, .6)], 'concrete', STONE); turn([(3.7, .6), (3.7, 4.4)], 'glass', (1, 1.05, 1.15)); turn([(5.1, 4.4), (5.1, 5.2), (4.7, 5.4)], 'concrete', STONE)
    for i in range(10 if l == 0 else 0): a = i * math.pi / 5; s.tube([(x + 4.5 * math.cos(a), .6, z + 4.5 * math.sin(a)), (x + 4.5 * math.cos(a), 4.5, z + 4.5 * math.sin(a))], .28, 6, 'concrete', STONE, cap=False, shade=1)
    arc = np.linspace(0, math.pi / 2, 7 if l == 0 else 4); turn([(4.7 * math.cos(t) + .02, 5.4 + 3.9 * math.sin(t)) for t in arc], 'zinc', (.95, 1.2, 1.15)); turn([(.55, 9.2), (.55, 10.2), (.02, 11.1)], 'concrete', STONE)
    s.box((-9, 0, -7), (1, 4.2, -.5), 'concrete', STONE, skip='y'); machines(s, l, [(11.5, -4.5), (-12.5, -5), (7, -2)])


# ------------------------------------------------------------------------------------------------ on the beach

def shade_roof(s, l):
    """white cloth, 5 x 5 m, stretched flat over four thin poles; it sinks a little in the middle"""
    white = (1.3, 1.3, 1.26); n = 4 if l == 0 else 1; g = np.linspace(-2.5, 2.5, n + 1); h = lambda x, z: 2.52 - .16 * math.cos(x * math.pi / 5) * math.cos(z * math.pi / 5) + .03 * math.sin(x * 2.1 + z)
    for a, b in zip(g, g[1:]):
        for c, d in zip(g, g[1:]): s.quad((a, h(a, d), d), (b, h(b, d), d), (b, h(b, c), c), (a, h(a, c), c), 'cloth', white, 1, both=True)
    for x in (-2.4, 2.4):
        for z in (-2.4, 2.4): s.tube([(x, 0, z), (x, 2.55, z)], .035, 5 if l == 0 else 3, 'paint', (1, 1, .98), cap=False, shade=1)
    if l == 0:
        for x, z, t in ((-1.2, .6, (.05, .2, .5)), (.9, -.9, (.6, .55, .4)), (.4, 1.3, (.5, .08, .08))): s.quad((x - .95, .05, z + .35), (x + .95, .05, z + .45), (x + .95, .05, z - .35), (x - .95, .05, z - .45), 'cloth', t, .8)


def lifeguard(s, l):
    """a house of boards on two floors; above glass all round and a deck to the sea (+z), blue stairs on the land side, a red flag"""
    board, blue = (1.05, .93, .66), (.03, .14, .42); x, z0, z1 = 2.75, -3.7, 3.1
    s.box((-x, 0, z0), (x, 3.4, z1), 'paint', board, skip='yY'); s.box((-x + .05, 3.4, z0 + .05), (x - .05, 4.3, z1 - .05), 'paint', board, skip='yY', shade=1); s.box((-x + .12, 4.3, z0 + .12), (x - .12, 6.2, z1 - .12), 'glass', (1, 1.05, 1.15), skip='yY', shade=1); s.box((-x - .55, 6.2, z0 - .55), (x + .55, 6.55, z1 + .9), 'concrete', (.95, .93, .86), shade=1)
    s.box((-x - .2, 3.25, z1), (x + .2, 3.45, z1 + 2.3), 'wood', (1.5, 1.4, 1.15), shade=1)
    if l == 0:
        for q in np.linspace(-x + .12, x - .12, 4):
            for z in (z0 + .12, z1 - .12): s.box((q - .07, 4.3, z - .07), (q + .07, 6.2, z + .07), 'paint', board, skip='yY', shade=1)
        for z in np.linspace(z0 + 1.7, z1 - 1.7, 3):
            for q in (-x + .12, x - .12): s.box((q - .07, 4.3, z - .07), (q + .07, 6.2, z + .07), 'paint', board, skip='yY', shade=1)
        for y in (3.95, 4.5): s.tube([(-x - .15, y, z1), (-x - .15, y, z1 + 2.25), (x + .15, y, z1 + 2.25), (x + .15, y, z1)], .035, 4, 'paint', blue, cap=False, shade=1)
        for q in (-x - .1, -1.2, 1.2, x + .1): s.tube([(q, 0, z1 + 2.2), (q, 4.5, z1 + 2.2)], .06, 4, 'paint', blue, cap=False, shade=1)
        # the stairs go up along the wall on the land side
        for k in range(12): y = .28 * (k + 1); a = -2.6 + .42 * k; s.box((a, y - .05, z0 - 1.15), (a + .42, y, z0 - .1), 'mesh', (.5, .9, 2.0), skip='', shade=1)
        for z in (z0 - 1.15, z0 - .12): bar(s, (-2.7, .1, z), (2.45, 3.35, z), .12, 'paint', blue); s.tube([(-2.6, 1.2, z), (2.4, 4.4, z)], .03, 4, 'paint', blue, cap=False, shade=1)
        s.box((-.5, .05, z1 + .01), (.5, 2.2, z1 + .05), 'rubber', skip='z', shade=1); s.box((-2.2, .9, z1 + .01), (-1.2, 1.9, z1 + .05), 'glass', skip='z', shade=1)
    s.tube([(1.9, 6.5, -2.6), (1.9, 9.1, -2.6)], .035, 4 if l == 0 else 3, 'paint', (1, 1, 1), cap=False, shade=1); s.quad((1.94, 8.3, -2.6), (3.15, 8.2, -2.45), (3.2, 9.0, -2.5), (1.94, 9.05, -2.6), 'cloth', (.75, .03, .03), 1, both=True)


#            function, pixels a metre from which the near form is drawn
LANDMARKS = {
    'amphitheatre': (amphitheatre, 2.6), 'culture_hall': (culture_hall, 2.2), 'boat_motor': (boat_motor, 7), 'boat_sail': (boat_sail, 5), 'lake_bridge': (lake_bridge, 4.5), 'tower_crown': (tower_crown, 4), 'tower_dome': (tower_dome, 4),
    'shade_roof': (shade_roof, 6), 'lifeguard': (lifeguard, 5),
}


def build():
    meshes, info = {}, {}
    for name, (f, near) in LANDMARKS.items():
        for level in (0, 1):
            s = Shape(3); f(s, level); p, n, uv, c, t, m = meshes[f'{name}/{level}'] = s.arrays(); assert np.isfinite(p).all() and np.isfinite(n).all(), name; g = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]]); wrong = ((g * n[t].sum(1)).sum(1) < -1e-9).mean(); size = p.max(0) - p.min(0)
            if level == 0: middle = float(p[:, 1].max() + p[:, 1].min()) / 2; info[name] = dict(size=np.round(size, 2).tolist(), middle=round(middle, 2), radius=round(float(np.linalg.norm(p - (0, middle, 0), axis=1).max()), 2), roof=False, near=near)
            print(f'{name} {level}: {len(t)} triangles, size {np.round(size, 1).tolist()}, from {np.round(p.min(0), 1).tolist()}' + (f'  {wrong:.0%} INSIDE OUT' if wrong > 0 else ''))
    write_meshes(f'{OUT}/landmarks.bin', meshes, METRES, info)


if __name__ == '__main__': build()
