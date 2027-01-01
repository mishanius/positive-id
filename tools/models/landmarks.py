"""Makes public/props/landmarks.bin: what everybody from there knows, built by this program after pictures from above and from the street (docs/landmarks.md).

    tools/models/.venv/bin/python -I tools/models/landmarks.py

Same corners and materials as the things in the street (things.py), so they are drawn by the same shader; only the file has a larger measure, 64 m instead
of 16. Front to +z, foot on y = 0: the ground, for boats the waterline, for the tops of towers the roof, for the bridge its deck. Level 0 from near by, level
1 from everywhere else.
"""
import json, math, os, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '..', '..', 'public', 'props'); sys.path[:0] = [HERE, os.path.join(HERE, '..', 'pack')]
from buffers import write_meshes
from things import OWN, Shape

METRES = 64
# a tint takes away from the material, it cannot add: what shall be light is paint (0.72), not concrete (0.42) or zinc (0.38)
PALE, BLACK, WHITE = (1, 1, 1), (.045, .045, .05), (1, 1, .98)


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

# seats as they look from the air: what is trodden on between the rows is in these colours already
BLUE, LOWEST = (.024, .145, .5), (.056, .056, .155)


def amphitheatre(s, l):
    """Three rings of blue seats in six wedges look at a stage under a silver roof of lattice. The point of the fan is the middle of the model, the stage stands behind it, in the north (-z)."""
    edge = math.radians(56); aisles = np.linspace(-edge, edge, 7); rim, top = 53.6, 6.9
    banks = [(20.5, 31.3, 12, .15, .35, LOWEST), (33.3, 43.6, 11, .18, 2.75, BLUE), (45.4, 52., 8, .22, 5.2, BLUE)]; walks = ((33.3, 2.3), (45.4, 4.85), (rim, top))
    for (r0, r1, rows, rise, y0, seat), (walk, y_walk) in zip(banks, walks):
        per = (r1 - r0) / rows; tread = (.5, .55, .62)
        for a0, a1 in zip(aisles, aisles[1:]):
            g = .75 / r0; cut = np.linspace(a0 + g, a1 - g, 3)
            for b0, b1 in zip(cut, cut[1:]):
                if l: y1 = y0 + rise * rows; s.quad(polar(r0, b1, max(y0 - .5, 0)), polar(r0, b0, max(y0 - .5, 0)), polar(r0, b0, y0), polar(r0, b1, y0), 'concrete', PALE, .7); s.quad(polar(r0, b1, y0), polar(r0, b0, y0), polar(r1, b0, y1), polar(r1, b1, y1), 'paint', tuple(.78 * np.array(seat) + .06), 1); continue
                for k in range(rows):
                    r, y = r0 + per * k, y0 + rise * k; q, e, h = r + per * .22, r + per, y + .4
                    s.quad(polar(r, b1, y), polar(r, b0, y), polar(q, b0, y), polar(q, b1, y), 'concrete', tread, .9); s.quad(polar(q, b1, y), polar(q, b0, y), polar(q, b0, h), polar(q, b1, h), 'plastic', seat, .8)
                    s.quad(polar(q, b1, h), polar(q, b0, h), polar(e, b0, h), polar(e, b1, h), 'plastic', seat, 1); s.quad(polar(e, b0, y + rise), polar(e, b1, y + rise), polar(e, b1, h), polar(e, b0, h), 'plastic', seat, .8)
        # the stairs between the wedges, and the walk behind them
        for a in aisles: w0, w1 = .78 / r0, .78 / r1; s.quad(polar(r0, a + w0, y0 - rise + .05), polar(r0, a - w0, y0 - rise + .05), polar(r1, a - w1, y_walk + .05), polar(r1, a + w1, y_walk + .05), 'concrete', PALE, 1)
        ring = np.linspace(-edge, edge, 19 if l == 0 else 11)
        for b0, b1 in zip(ring, ring[1:]): s.quad(polar(r1, b1, y_walk), polar(r1, b0, y_walk), polar(walk, b0, y_walk), polar(walk, b1, y_walk), 'concrete', PALE, 1)
    # the wall round the outside with its parapet; the two ends of the fan
    ring = np.linspace(-edge, edge, 25 if l == 0 else 11)
    for b0, b1 in zip(ring, ring[1:]):
        s.quad(polar(rim, b0, 0), polar(rim, b1, 0), polar(rim, b1, top + 1.1), polar(rim, b0, top + 1.1), 'concrete', PALE)
        if l == 0: s.quad(polar(rim - .3, b1, top), polar(rim - .3, b0, top), polar(rim - .3, b0, top + 1.1), polar(rim - .3, b1, top + 1.1), 'concrete', PALE, 1); s.quad(polar(rim - .3, b1, top + 1.1), polar(rim - .3, b0, top + 1.1), polar(rim, b0, top + 1.1), polar(rim, b1, top + 1.1), 'concrete', PALE, 1)
    for side in (-1, 1):
        a = edge * side; line = [(20.5, .35), (31.3, 2.3), (33.3, 2.3), (33.3, 2.75), (43.6, 4.85), (45.4, 4.85), (45.4, 5.2), (52., top), (rim, top)]
        for (r0, y0), (r1, y1) in zip(line, line[1:]):
            if r1 > r0: q = [polar(r0, a, 0), polar(r1, a, 0), polar(r1, a, y1 + .8), polar(r0, a, y0 + .8)]; s.quad(*(q if side < 0 else q[::-1]), 'concrete', PALE, both=l == 0)
    # the light half-round floor, the dark stage
    ring = np.linspace(-1.4, 1.4, 15 if l == 0 else 7)
    for b0, b1 in zip(ring, ring[1:]): s.add([(0, .06, -.6), polar(20.3, b0, .06), polar(20.3, b1, .06)], [(0, 1, 0)] * 3, [(0, 0), (1, 1), (0, 1)], 'concrete', PALE, [[0, 1, 2]], 1)
    s.quad((-22, .05, -.6), (22.6, .05, -.6), (22.6, .05, -30), (-22, .05, -30), 'concrete', (.9, .9, .88), 1); s.box((-16, 0, -16), (16, 1.25, -.6), 'wood', (.3, .27, .25), skip='yz', shade=1)
    # its back wall, cream with a light edge, and behind that the stepped pyramids along the car park
    cream = (.84, .79, .62); s.box((-16.5, 0, -17.2), (16.5, 11.3, -16), 'paint', cream, skip='y'); s.box((-16.8, 11.3, -17.5), (16.8, 11.75, -15.7), 'paint', WHITE, skip='' if l == 0 else 'y', shade=1)
    for x, size, high in ((-18.6, 5.6, 5.4), (-11.4, 6.6, 7), (-3.6, 5.8, 5.8), (4.2, 6.8, 6.8), (12, 5.6, 5.2), (18.8, 5.4, 6.2)):
        steps = 4 if l == 0 else 2
        for k in range(steps): h = size / 2 * (1 - k / steps); s.box((x - h, high * k / steps, -24 - h), (x + h, high * (k + 1) / steps, -24 + h), 'concrete', PALE, skip='y', shade=1)
    s.box((-29, 0, -31.3), (29, 2.3, -30.9), 'paint', (.84, .84, .8), skip='y')
    # two dark shells that stand round the sides of the stage
    n = 7 if l == 0 else 3
    for side in (-1, 1):
        a = np.linspace(-.5, 1.9, n + 1); p = [(side * (13.2 + 6.2 * math.cos(q)), -7.2 + 6.2 * math.sin(q)) for q in a]
        for k, ((x0, z0), (x1, z1)) in enumerate(zip(p, p[1:])): h0, h1 = 8.6 - 3.4 * k / n, 8.6 - 3.4 * (k + 1) / n; s.quad((x0, 0, z0), (x1, 0, z1), (x1, h1, z1), (x0, h0, z0), 'paint', (.07, .075, .09), 1, both=True)
    # the roof: six thick girders of silver lattice side by side from north to south, two across, on two columns; open in between
    silver, high, xs = (.72, .73, .74), 14.3, np.linspace(-19.9, 19.9, 6)
    if l == 0:
        for x in xs: lattice(s, (x, high, -30), (x, high, .4), 2.1, 2.55, 'paint', silver, .2)
        for z in (-29, -15, -.8): lattice(s, (xs[0], high + .5, z), (xs[-1], high + .5, z), 1.1, 3.98, 'paint', silver, .16)
        for x in (-21.5, 21.5): lattice(s, (x, 0, -14), (x, high - 1, -14), 1.8, 1.9, 'paint', silver, .18)
        # stairs in zigzag at the west end
        for k in range(5): a, b = (-20.5, -16.5) if k % 2 else (-16.5, -20.5); s.quad((-23.7, 2.6 * k, a), (-23.7, 2.6 * (k + 1), b), (-22.7, 2.6 * (k + 1), b), (-22.7, 2.6 * k, a), 'paint', (.5, .5, .5), 1, both=True)
        for x in (-23.8, -22.6):
            for z in (-20.8, -16.2): bar(s, (x, 0, z), (x, 13.4, z), .14, 'paint', silver)
        for side in (-1, 1): x, _, z = polar(57, side * .86, 0); s.tube([(x, 0, z), (x, 12, z)], (.17, .1), 6, 'zinc', PALE, cap=False, shade=1); s.box((x - 1.1, 11.6, z - .25), (x + 1.1, 12.9, z + .05), 'paint', (.4, .41, .42), shade=1)
    else:
        thin = tuple(.62 * np.array(silver))
        for x in xs: s.box((x - 1.05, high - 1.05, -30), (x + 1.05, high + 1.05, .4), 'paint', thin, skip='y', shade=1)
        for z in (-29, -15, -.8): s.box((xs[0], high, z - .55), (xs[-1], high + 1, z + .55), 'paint', thin, skip='yxX', shade=1)
        for x in (-21.5, 21.5): s.box((x - .7, 0, -14.7), (x + .7, high - 1, -13.3), 'paint', thin, skip='yY', shade=1)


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
    """Two white shells like a ray that swims: low at the waist, rising to both ends, gently domed, each with a sharp edge that turns up and hangs over. Under it a band of dark glass all
    round, then pale walls that lean out a little; between the shells the glass reaches the ground."""
    def rim(x, z): u = np.maximum(z + 11, 0) / 55.; v = np.maximum(-11 - z, 0) / 33.; return 12.6 + 7.6 * u ** 1.4 + 6.2 * v ** 1.3 + (x / 33.) ** 2 * (1.6 * u + 1.2 * v) - 1.6 * x / 33. * u + 1.5 * x / 33. * v
    edge = smooth(HALL, 3. if l == 0 else 8.5); n = len(edge); tip = np.column_stack([edge[:, 0], rim(edge[:, 0], edge[:, 1]) + .5, edge[:, 1]])
    def inside(i, k, y): x, _, z = tip[i % n]; return np.array([x * (1 - k), y, z - (z + 8) * k * .62])
    wall = lambda i, t: inside(i, .05 + .11 * (1 - t) ** 1.3, (tip[i % n][1] - .8) * t); low = lambda i: tip[i % n] - (0, .35, 0); ring = np.array([inside(i, .07, tip[i][1] - .75) for i in range(n)]); glass = .74
    rows = np.array([0, .12, .25, .37, .5, .62, glass, .96] if l == 0 else [0, glass, .96])
    for i in range(n):
        x, z = (edge[i] + edge[(i + 1) % n]) / 2; waist = abs(z + 10) < 8.5 or x < -9 and z > 27
        for j, (t0, t1) in enumerate(zip(rows, rows[1:])):
            # level ribs: every second course a little darker
            pane = t0 >= glass - .01 or waist and (j > 0 or l); s.quad(wall(i, t0), wall(i + 1, t0), wall(i + 1, t1), wall(i, t1), 'glass' if pane else 'paint', (1, 1, 1) if pane else tuple(np.array((.66, .67, .68)) * (.86 if j % 2 else 1)), .6 + .4 * min(1, t0 * 3 + .2))
        if waist and l == 0 and i % 2 == 0: a, b = wall(i, .02), wall(i, .93); out = np.array([a[0], 0, 0]) / max(abs(a[0]), 1e-6); s.quad(a, a + out * .8, b + out * .8, b, 'paint', (.8, .82, .84), 1, both=True)
        s.quad(wall(i, .96), wall(i + 1, .96), low(i + 1), low(i), 'paint', (.86, .88, .9), .7); s.quad(low(i), low(i + 1), tip[(i + 1) % n], tip[i], 'paint', WHITE, 1); s.quad(tip[i], tip[(i + 1) % n], ring[(i + 1) % n], ring[i], 'paint', WHITE, 1)
    # the shells, in strips from side to side
    plan, lo, hi = ring[:, [0, 2]], ring[:, 2].min() + .03, ring[:, 2].max() - .03; zs = np.unique(np.r_[np.linspace(lo, hi, 27 if l == 0 else 9), -11.]); m = 10 if l == 0 else 4
    def span(z):
        a, b = ring, np.roll(ring, -1, 0); k = (a[:, 2] - z) * (b[:, 2] - z) <= 0; f = ((z - a[k, 2]) / np.where(np.abs(b[k, 2] - a[k, 2]) < 1e-6, 1e-6, b[k, 2] - a[k, 2]))[:, None]; p = a[k] + (b[k] - a[k]) * f; return p[p[:, 0].argmin()], p[p[:, 0].argmax()]
    def skin(z, f): a, b = span(z); w = (z - lo) / (-11 - lo) if z < -11 else (z + 11) / (hi + 11); return a + (b - a) * f + (0, (2.1 if z > -11 else 1.7) * 4 * f * (1 - f) * max(math.sin(math.pi * min(max(w, 0), 1)), 0) ** .6, 0)
    for k0, (z0, z1) in enumerate(zip(zs, zs[1:])):
        for k in range(m): f0, f1 = k / m, (k + 1) / m; s.quad(skin(z1, f0), skin(z1, f1), skin(z0, f1), skin(z0, f0), 'paint', tuple(np.array(WHITE) * (.96 if k0 % 2 and l == 0 else 1)), 1)
    # a low curved roof over the entrance at the south-west corner, on thin dark columns
    near, away, y = [(-30.5, 24), (-28, 32.5), (-20.5, 38.8), (-9, 41.5)], [(-38, 26), (-35.5, 37.5), (-25.5, 46.8), (-10, 50.5)], 5.4; up = lambda q, h: (q[0], h, q[1])
    for a, b, c, d in zip(away, away[1:], near[1:], near): s.quad(up(a, y), up(b, y), up(c, y), up(d, y), 'paint', WHITE, 1); s.quad(up(a, y - .6), up(b, y - .6), up(b, y), up(a, y), 'paint', WHITE, .95); s.quad(up(d, y - .6), up(c, y - .6), up(b, y - .6), up(a, y - .6), 'paint', (.8, .82, .84), .6)
    for a, b in (zip(away, near) if l == 0 else ()): x, z = (.88 * np.array(a) + .12 * np.array(b)); s.tube([(x, 0, z), (x, y - .1, z)], .2, 6, 'paint', (.1, .1, .11), cap=False, shade=1)


# ------------------------------------------------------------------------------------------------ boats, zero at the waterline, bow to +z

def hull(s, length, beam, height, l, stripe):
    """sides, deck and stern; returns the half width and the height of the edge at a place along it (-1 stern .. 1 bow)"""
    wide = lambda t: beam / 2 * (1 - .16 * max(-t, 0) ** 2) * math.sqrt(max(1 - max(t + .15, 0) ** 2.2 / 1.15 ** 2.2, 0)); edge = lambda t: height * (1 + .28 * max(t, 0) ** 2); white = WHITE
    ts = np.linspace(-1, 1, 9 if l == 0 else 4)
    for a, b in zip(ts, ts[1:]):
        for q in (1, -1):
            p = [(q * wide(a) * .8, -.15, a * length / 2), (q * wide(b) * .74, -.15, b * length / 2 * .97), (q * wide(b), edge(b), b * length / 2), (q * wide(a), edge(a), a * length / 2)]; s.quad(*(p[::-1] if q > 0 else p), 'paint', white, .95)
            if l == 0: m = [(q * (wide(t) * k + .012), y, t * length / 2) for t, k, y in ((a, .93, edge(a) * .62), (b, .92, edge(b) * .62), (b, .965, edge(b) * .78), (a, .965, edge(a) * .78))]; s.quad(*(m[::-1] if q > 0 else m), 'paint', stripe, 1)
        s.quad((-wide(a) * .97, edge(a) - .04, a * length / 2), (-wide(b) * .97, edge(b) - .04, b * length / 2), (wide(b) * .97, edge(b) - .04, b * length / 2), (wide(a) * .97, edge(a) - .04, a * length / 2), 'plastic', (1, .99, .93), 1)
    s.quad((wide(-1) * .8, -.15, -length / 2), (-wide(-1) * .8, -.15, -length / 2), (-wide(-1), height, -length / 2), (wide(-1), height, -length / 2), 'paint', white, .9); return wide, edge


def boat_motor(s, l):
    wide, edge = hull(s, 7.5, 2.7, .95, l, OWN); y = .93; white = WHITE
    # cabin in front of the middle, glass all round its upper half
    lo, hi = [(-.95, y, -.5), (.95, y, -.5), (.62, y + .12, 1.9), (-.62, y + .12, 1.9)], [(-.8, y + .85, -.35), (.8, y + .85, -.35), (.5, y + .62, 1.1), (-.5, y + .62, 1.1)]
    for i in range(4): a, b = (i + 1) % 4, i; s.quad(lo[a], lo[b], hi[b], hi[a], 'glass' if i != 0 or l else 'paint', (1, 1, 1) if i != 0 or l else white, 1)
    s.quad(hi[0], hi[3], hi[2], hi[1], 'paint', white, 1)
    if l == 0:
        s.quad((-1.0, y + .02, -3.3), (-1.0, y + .02, -.55), (1.0, y + .02, -.55), (1.0, y + .02, -3.3), 'wood', (1, 1, 1), .8); s.box((-.95, y, -3.35), (.95, y + .42, -2.9), 'plastic', (1, .98, .93), skip='y', shade=1); s.box((-.3, y, -1.5), (.3, y + .9, -1.2), 'plastic', (1, 1, .98), skip='y', shade=1)
        # a cloth roof over the back on four thin tubes, two engines, a rail round the bow
        s.quad((-1.05, 2.55, -2.9), (-1.0, 2.68, -.5), (1.0, 2.68, -.5), (1.05, 2.55, -2.9), 'cloth', OWN, 1, both=True)
        for x in (-1, 1):
            for z in (-2.8, -.6): s.tube([(x, y, z), (x, 2.58, z)], .02, 3, 'zinc', (1, 1, 1), cap=False, shade=1)
            s.box((x * .42 - .17, .35, -4.25), (x * .42 + .17, 1.25, -3.75), 'paint', BLACK, shade=1)
            s.tube([(x * .95, y + .5, 1.4), (x * .72, y + .62, 2.5), (x * .05, y + .78, 3.5)], .018, 3, 'zinc', (1, 1, 1), cap=False, shade=1)
    else: s.quad((-1.05, 2.55, -2.9), (-1.0, 2.68, -.5), (1.0, 2.68, -.5), (1.05, 2.55, -2.9), 'cloth', OWN, 1, both=True)


def boat_sail(s, l):
    wide, edge = hull(s, 11.5, 3.5, 1.15, l, (.05, .09, .22)); y = 1.12; white = WHITE; steel = (1, 1, 1)
    lo, hi = [(-1.15, y, -1.4), (1.15, y, -1.4), (.55, y + .1, 3.2), (-.55, y + .1, 3.2)], [(-1.0, y + .55, -1.3), (1.0, y + .55, -1.3), (.42, y + .38, 2.7), (-.42, y + .38, 2.7)]
    for i in range(4): a, b = (i + 1) % 4, i; s.quad(lo[a], lo[b], hi[b], hi[a], 'glass' if i in (1, 3) else 'paint', (1, 1, 1) if i in (1, 3) else white, 1)
    s.quad(hi[0], hi[3], hi[2], hi[1], 'paint', white, 1); s.tube([(0, y + .4, .9), (0, 14.6, .8)], .1 if l == 0 else .12, 5 if l == 0 else 3, 'zinc', steel, cap=False, shade=1)
    s.tube([(0, 2.55, .7), (0, 2.7, -2.0), (0, 2.5, -4.2)], (.13, .24, .1), 6 if l == 0 else 3, 'cloth', OWN, cap=False, shade=1)
    if l == 0:
        s.quad((-.9, y + .02, -5.2), (-.9, y + .02, -1.45), (.9, y + .02, -1.45), (.9, y + .02, -5.2), 'wood', (1, .97, .9), .8); s.box((-1.1, y, -5.3), (1.1, y + .35, -4.9), 'plastic', white, skip='y', shade=1)
        for h in (6.2, 10.4): bar(s, (-1.0, h, .85), (1.0, h, .85), .05, 'zinc', steel, 3)
        for a, b in (((0, 14.5, .8), (0, 1.5, 5.6)), ((0, 14.5, .8), (0, 1.2, -5.6)), ((0, 14.3, .8), (1.0, 10.4, .85)), ((1.0, 10.4, .85), (1.65, 1.1, .6)), ((0, 14.3, .8), (-1.0, 10.4, .85)), ((-1.0, 10.4, .85), (-1.65, 1.1, .6))): s.tube([a, b], .012, 3, 'zinc', steel, cap=False, shade=1)
        for q in (-1, 1): s.tube([(q * wide(t) * .96, edge(t) + .6, t * 5.75) for t in np.linspace(-.98, .96, 7)], .014, 3, 'zinc', steel, cap=False, shade=1)
        for q in (-1, 1):
            for t in np.linspace(-.9, .8, 5): s.tube([(q * wide(t) * .96, edge(t) - .05, t * 5.75), (q * wide(t) * .96, edge(t) + .6, t * 5.75)], .014, 3, 'zinc', steel, cap=False, shade=1)


# ------------------------------------------------------------------------------------------------ the bridge of lights over the waist of the lake, zero on its deck

def lake_bridge(s, l):
    """Two trusses, 44 m long and 2.5 m high with the chord under the deck, and rails of tube on top; posts stand in the water."""
    pale, half, x = (.66, .94, .98), 22.0, 1.68; n = 16; zs = np.linspace(-half, half, n + 1); low, top = -.35, 1.45
    for q in (-1, 1):
        a = q * x
        if l: s.quad((a, low, -half * q), (a, low, half * q), (a, top, half * q), (a, top, -half * q), 'paint', (.6, .84, .88), .8, both=True); continue
        for y, w in ((low, .22), (top, .16)): s.box((a - w / 2, y - w / 2, -half), (a + w / 2, y + w / 2, half), 'paint', pale, skip='', shade=1)
        for i, z in enumerate(zs): bar(s, (a, low, z), (a, top, z), .13, 'paint', pale)
        for i, (z0, z1) in enumerate(zip(zs, zs[1:])): bar(s, (a, low if i % 2 else top, z0), (a, top if i % 2 else low, z1), .1, 'paint', pale)
        for y in (.45, .95): s.tube([(a - q * .1, y, -half), (a - q * .1, y, half)], .03, 4, 'paint', pale, cap=False, shade=1)
    for z in (-14.6, 0, 14.6):
        for q in (-1, 1): s.tube([(q * 1.45, -2.2, z), (q * 1.45, low, z)], .16, 6 if l == 0 else 3, 'paint', pale, cap=False, shade=.8)
        if l == 0: bar(s, (-1.5, low - .1, z), (1.5, low - .1, z), .18, 'paint', pale)


# ------------------------------------------------------------------------------------------------ the tops of the two towers by the hall, zero on their roof, in the axes of the map

DOME = [(-7.7, 3.69), (-5.24, 16.12), (9.0, 13.33), (7.12, 3.84), (17.01, 1.9), (14.65, -9.98), (-.95, -6.92), (-11.53, -14.06), (-18.46, -3.09)]
CROWN = [(-7.23, 3.1), (-4.77, 15.53), (9.48, 12.72), (7.61, 3.24), (17.48, 1.3), (15.13, -10.58), (-.47, -7.52), (-11.03, -14.21), (-17.99, -3.69)]
STONE = (.84, .77, .6)


def arch(s, l, a, b):
    """What stands over the end of a wing: a round arch with a fan window in it, and two steps down on each side. From a to b along the edge of the roof, seen from outside."""
    a, b = (np.array([q[0], 0, q[1]], float) for q in (a, b)); d = b - a; w = np.linalg.norm(d); d /= w; out = np.array([-d[2], 0, d[0]]); mid = (a + b) / 2
    at = lambda u, y, o: mid + d * u + out * o + (0, y, 0)
    def face(q, look, matter='paint', tint=STONE, shade=1.):
        """the corners turned so that the face looks that way"""
        q = [np.asarray(v, float) for v in q]; s.quad(*(q if np.dot(np.cross(q[1] - q[0], q[3] - q[0]), look) > 0 else q[::-1]), matter, tint, shade)
    def block(u0, u1, y0, y1, o0, o1):
        up = np.array([0, 1, 0]); face([at(u0, y0, o1), at(u1, y0, o1), at(u1, y1, o1), at(u0, y1, o1)], out); face([at(u0, y0, o0), at(u1, y0, o0), at(u1, y1, o0), at(u0, y1, o0)], -out); face([at(u0, y1, o0), at(u1, y1, o0), at(u1, y1, o1), at(u0, y1, o1)], up)
        face([at(u0, y0, o0), at(u0, y0, o1), at(u0, y1, o1), at(u0, y1, o0)], -d); face([at(u1, y0, o0), at(u1, y0, o1), at(u1, y1, o1), at(u1, y1, o0)], d)
    big = .35 * w; small, base, front, back, pale = big - .95, .5, .42, -.75, (1, .97, .86); angles = np.linspace(0, math.pi, 13 if l == 0 else 7); on = lambda q, r, o: at(r * math.cos(q), base + r * math.sin(q), o)
    for q0, q1 in zip(angles, angles[1:]):
        away = on((q0 + q1) / 2, 1, 0) - at(0, base, 0); face([on(q0, small, front), on(q0, big, front), on(q1, big, front), on(q1, small, front)], out); face([on(q0, big, back), on(q0, big, front), on(q1, big, front), on(q1, big, back)], away); face([on(q0, .01, back), on(q0, big, back), on(q1, big, back), on(q1, .01, back)], -out)
        face([on(q0, .01, .05), on(q0, small, .05), on(q1, small, .05), on(q1, .01, .05)], out, 'glass', (1, 1, 1))
        if l == 0: face([on(q0, small, .05), on(q0, small, front), on(q1, small, front), on(q1, small, .05)], -away, shade=.7); face([on(q0, small * .3, .14), on(q0, small * .38, .14), on(q1, small * .38, .14), on(q1, small * .3, .14)], out, tint=pale)
    if l == 0:
        for q in np.linspace(0, math.pi, 9)[1:-1]: side = d * -math.sin(q) * .07 + np.array([0, math.cos(q) * .07, 0]); face([on(q, small * .35, .15) - side, on(q, small, .15) - side, on(q, small, .15) + side, on(q, small * .35, .15) + side], out, tint=pale)
    block(-big, big, base - .6, base, back, front)
    # posts run down over the topmost floor, steps beside them
    for e in (-1, 1):
        step = (w / 2 - big) / 2
        for u0, u1, y0, y1 in ((small, big, -3.3, base), (big, big + step, -3.3, big * .62), (big + step, w / 2, 0, big * .32)): lo, hi = sorted((e * u0, e * u1)); block(lo, hi, y0, y1, back if y0 == 0 else .05, front if u0 == small else front - .12); (block(lo, hi, 0, y1, back, .05) if u0 == big else None)


def tower_top(s, l, ring):
    """a low wall round the roof, and an arch over the end of each of the three wings"""
    for (x0, z0), (x1, z1) in zip(ring, ring[1:] + ring[:1]):
        d = np.array([x1 - x0, 0, z1 - z0]); d /= np.linalg.norm(d); out = np.array([-d[2], 0, d[0]]); a, b = np.array([x0, 0, z0]) + out * .12, np.array([x1, 0, z1]) + out * .12; up = np.array([0, 1.15, 0]); back = -out * .4
        s.quad(a, b, b + up, a + up, 'paint', STONE, 1); s.quad(b + back, a + back, a + back + up, b + back + up, 'paint', STONE, .9); s.quad(a + up, b + up, b + back + up, a + back + up, 'paint', STONE, 1)
    for i in (1, 4, 7): arch(s, l, ring[i], ring[i + 1])


def tower_crown(s, l): tower_top(s, l, CROWN)
def tower_dome(s, l): tower_top(s, l, DOME)


# ------------------------------------------------------------------------------------------------ on the beach

def sheet(s, a, b, c, d, tint):
    """cloth that lies flat in the sun: its lower side is a little under the upper one, or it would throw a shadow on itself"""
    low = lambda p: (p[0], p[1] - .06, p[2]); s.quad(a, b, c, d, 'cloth', tint, 1); s.quad(low(b), low(a), low(d), low(c), 'cloth', tint, .8)


def shade_roof(s, l):
    """white cloth, 5 x 5 m, stretched flat over four thin poles; it sinks a little in the middle"""
    white = (1, 1, .97); n = 4 if l == 0 else 1; g = np.linspace(-2.5, 2.5, n + 1); h = lambda x, z: 2.52 - .16 * math.cos(x * math.pi / 5) * math.cos(z * math.pi / 5) + .03 * math.sin(x * 2.1 + z)
    for a, b in zip(g, g[1:]):
        for c, d in zip(g, g[1:]): sheet(s, (a, h(a, d), d), (b, h(b, d), d), (b, h(b, c), c), (a, h(a, c), c), white)
    for x in (-2.4, 2.4):
        for z in (-2.4, 2.4): s.tube([(x, 0, z), (x, 2.55, z)], .035, 5 if l == 0 else 3, 'paint', (1, 1, .98), cap=False, shade=1)
    if l == 0:
        for x, z, t in ((-1.2, .6, (.05, .2, .5)), (.9, -.9, (.6, .55, .4)), (.4, 1.3, (.5, .08, .08))): s.quad((x - .95, .05, z + .35), (x + .95, .05, z + .45), (x + .95, .05, z - .35), (x - .95, .05, z - .45), 'cloth', t, .8)


def lifeguard(s, l):
    """a house of boards on two floors; above glass all round and a deck to the sea (+z), blue stairs on the land side, a red flag"""
    board, blue = (.88, .77, .47), (.03, .14, .42); x, z0, z1 = 2.75, -3.7, 3.1
    s.box((-x, 0, z0), (x, 3.4, z1), 'paint', board, skip='yY'); s.box((-x + .05, 3.4, z0 + .05), (x - .05, 4.3, z1 - .05), 'paint', board, skip='yY', shade=1); s.box((-x + .12, 4.3, z0 + .12), (x - .12, 6.2, z1 - .12), 'glass', (1, 1, 1), skip='yY', shade=1); s.box((-x - .55, 6.2, z0 - .55), (x + .55, 6.55, z1 + .9), 'concrete', (1, .96, .9), shade=1)
    s.box((-x - .2, 3.25, z1), (x + .2, 3.45, z1 + 2.3), 'wood', (1, 1, 1), shade=1)
    if l == 0:
        for q in np.linspace(-x + .12, x - .12, 4):
            for z in (z0 + .12, z1 - .12): s.box((q - .07, 4.3, z - .07), (q + .07, 6.2, z + .07), 'paint', board, skip='yY', shade=1)
        for z in np.linspace(z0 + 1.7, z1 - 1.7, 3):
            for q in (-x + .12, x - .12): s.box((q - .07, 4.3, z - .07), (q + .07, 6.2, z + .07), 'paint', board, skip='yY', shade=1)
        for y in (3.95, 4.5): s.tube([(-x - .15, y, z1), (-x - .15, y, z1 + 2.25), (x + .15, y, z1 + 2.25), (x + .15, y, z1)], .035, 4, 'paint', blue, cap=False, shade=1)
        for q in (-x - .1, -1.2, 1.2, x + .1): s.tube([(q, 0, z1 + 2.2), (q, 4.5, z1 + 2.2)], .06, 4, 'paint', blue, cap=False, shade=1)
        # the stairs go up along the wall on the land side
        for k in range(12): y = .28 * (k + 1); a = -2.6 + .42 * k; s.box((a + .05, y - .04, z0 - 1.08), (a + .34, y, z0 - .18), 'zinc', shade=1)
        for z in (z0 - 1.15, z0 - .12): bar(s, (-2.7, .1, z), (2.45, 3.35, z), .12, 'paint', blue); s.tube([(-2.6, 1.2, z), (2.4, 4.4, z)], .03, 4, 'paint', blue, cap=False, shade=1)
        s.box((-.5, .05, z1 + .01), (.5, 2.2, z1 + .05), 'rubber', skip='z', shade=1); s.box((-2.2, .9, z1 + .01), (-1.2, 1.9, z1 + .05), 'glass', skip='z', shade=1)
    s.tube([(1.9, 6.5, -2.6), (1.9, 9.1, -2.6)], .035, 4 if l == 0 else 3, 'paint', (1, 1, 1), cap=False, shade=1); s.quad((1.94, 8.3, -2.6), (3.15, 8.2, -2.45), (3.2, 9.0, -2.5), (1.94, 9.05, -2.6), 'cloth', (.75, .03, .03), 1, both=True)


# ------------------------------------------------------------------------------------------------ the round square in the south: five bent sails of steel

def steel_sails(s, l):
    """blades of pierced steel, silver to bronze, 11 to 14 m high, that lean round one middle and open to all sides"""
    tints = [(1, 1, 1), (1, .88, .72), (.95, .72, .48), (.9, .6, .34), (1, .95, .88)]; cols, rows = (6, 9) if l == 0 else (2, 4)
    for i, tint in enumerate(tints):
        turn, high = i * 2 * math.pi / 5 + .3, (14, 11.6, 12.8, 11, 13.2)[i]; u, v = np.meshgrid(np.linspace(0, 1, cols + 1), np.linspace(0, 1, rows + 1))
        # u: from the upright edge, which leans out at the top, to the free one; v: up. The free edge is round, the sheet hollow
        wide = 4.7 * (1 - v ** 1.9) * (1 + .5 * v) + .06; out = .8 + 1.5 * v ** 2 + u * wide; side = 1.5 * np.sin(u * math.pi * .8) * np.sin(.35 + v * 2.4) + 1.6 * v ** 2 - .6 * u
        p = np.stack([math.sin(turn) * out + math.cos(turn) * side, high * v + .3 + .5 * u * (1 - v), math.cos(turn) * out - math.sin(turn) * side], 2)
        for a in range(rows):
            for b in range(cols):
                q = [p[a, b], p[a, b + 1], p[a + 1, b + 1], p[a + 1, b]]; n = np.cross(q[1] - q[0], q[3] - q[0]); n *= .05 / max(np.linalg.norm(n), 1e-6); t = tuple(np.array(tint) * s.r.uniform(.9, 1)); k = .75 + .25 * min(1, a / 3)
                s.quad(*q, 'zinc', t, k); s.quad(*[c - n for c in q[::-1]], 'zinc', t, k)
    s.turned([(6.3, 0), (6.3, .34), (6.1, .36)], 24 if l == 0 else 10, 'concrete', PALE); s.turned([(6.1, .36), (.01, .36)], 24 if l == 0 else 10, 'concrete', (.9, .88, .84), shade=1)


# ------------------------------------------------------------------------------------------------ the power line of the old quarter

def lattice_mast(s, l):
    """A square mast of steel, 16 m, three arms along x for two wires each."""
    steel, half, high = (.92, .95, .98), lambda y: .6 - .3 * y / 16, 16.
    if l: s.tube([(0, 0, 0), (0, high, 0)], (.34, .17), 4, 'zinc', steel, cap=False, shade=1, smooth=False)
    else:
        ys = np.cumsum(np.r_[0, np.linspace(2.5, 1.35, 8)]); ys = ys * high / ys[-1]; at = lambda q, y: (q[0] * half(y), y, q[1] * half(y)); corners = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
        for q in corners: bar(s, at(q, 0), at(q, high), .12, 'zinc', steel)
        for i, (a, b) in enumerate(zip(ys, ys[1:])):
            for j in range(4): q, r = (corners[j], corners[(j + 1) % 4]) if (i + j) % 2 else (corners[(j + 1) % 4], corners[j]); bar(s, at(q, a), at(r, b), .06, 'zinc', steel, 3)
        s.box((-.75, 0, -.75), (.75, .3, .75), 'concrete', PALE, skip='y')
    for k, y in enumerate((12.1, 13.8, 15.5)):
        w = (1.7, 1.45, 1.2)[k]; bar(s, (-w, y, 0), (w, y, 0), .14, 'zinc', steel, 4 if l == 0 else 3)
        for q in (-1, 1):
            if l == 0: bar(s, (q * half(y), y + .75, 0), (q * w, y, 0), .06, 'zinc', steel, 3); s.tube([(q * w, y - .02, 0), (q * w, y - .42, 0)], .07, 5, 'plastic', (.5, .3, .2), cap=False, shade=1)


def lattice_mast_box(s, l):
    """one with the transformer that feeds the street, on its front"""
    lattice_mast(s, l); s.box((-.62, 5.1, .42), (.62, 6.5, 1.25), 'paint', (.5, .53, .52), shade=1)
    if l == 0:
        for x in (-.4, 0, .4): s.tube([(x, 6.5, .85), (x, 6.95, .85)], .06, 5, 'plastic', (.5, .3, .2), cap=False, shade=1)
        s.box((-.85, 4.95, -.4), (.85, 5.1, 1.35), 'zinc', shade=1)


def mast_wires(span, turn0, turn1):
    """six wires from one mast to the next: how far, and how the arms of both are turned against the line between them"""
    def draw(s, l):
        for k, y in enumerate((12.1, 13.8, 15.5)):
            w = (1.7, 1.45, 1.2)[k]
            for q in (-1, 1):
                a, b = (np.array([q * abs(math.cos(t)) * w, y - .42, e * span / 2 - q * math.copysign(1, math.cos(t)) * math.sin(t) * w]) for t, e in ((turn0, -1), (turn1, 1))); t = np.linspace(0, 1, 9 if l == 0 else 3)[:, None]
                s.tube(a + (b - a) * t - np.array([0, 4 * (span / 60) ** 2, 0]) * t * (1 - t) * 1.2, .022, 3, 'rubber', PALE, cap=False, shade=1)
    return draw


# ------------------------------------------------------------------------------------------------ once or twice on the beach

def hexagon_shade(s, l):
    """a sail with six corners over the playground, 11 m wide, hollow edges, a mast in the middle"""
    tint = (.27, .34, .46); rim, n = 5.5, 4 if l == 0 else 2; post = [(rim * math.sin(i * math.pi / 3), rim * math.cos(i * math.pi / 3)) for i in range(6)]
    def at(i, f, r):
        """f: from corner i to the next one, r: from the mast to the edge; the edge swings in between two corners"""
        (x0, z0), (x1, z1) = post[i], post[(i + 1) % 6]; k = r * (1 - .5 * f * (1 - f)); return ((x0 + (x1 - x0) * f) * k, 4.5 - 1.5 * r ** .8 - .35 * r * 4 * f * (1 - f) * .6, (z0 + (z1 - z0) * f) * k)
    for i in range(6):
        for a in range(n):
            for b in range(n): f0, f1, r0, r1 = a / n, (a + 1) / n, b / n, (b + 1) / n; sheet(s, at(i, f0, r1), at(i, f1, r1), at(i, f1, r0), at(i, f0, r0), tint)
        x, z = post[i]; s.tube([(x * 1.04, 0, z * 1.04), (x, 3.05, z)], .08, 6 if l == 0 else 3, 'paint', (.5, .52, .54), cap=False, shade=1)
    s.tube([(0, 0, 0), (0, 4.6, 0)], .1, 6 if l == 0 else 3, 'paint', (.5, .52, .54), cap=False, shade=1)


def sails(index, things='sails'):
    """a group of sails as the survey has measured them from above: each panel with its corners and its colour (tools/survey/facts.json, `sails`)"""
    group = json.load(open(os.path.join(HERE, '..', 'survey', 'facts.json')))[things]; group = group[index] if things == 'sails' else next(q for q in group['things'] if 'sails' in q['what'] and q.get('panels'))
    def draw(s, l):
        posts = set()
        for k, panel in enumerate(group['panels']):
            p = np.array(panel['p'], float) - (group['x'], group['z']); p = p if sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(p, np.roll(p, -1, 0))) < 0 else p[::-1]
            tint = tuple(min(1, 1.05 * (int(panel['colour'][i:i + 2], 16) / 255) ** 2.2) for i in (1, 3, 5))
            # every second corner is tied down lower, so the cloth is bent like a saddle; a sail with three corners hangs from one
            high = [group.get('h', 4.5) + (.5 if (i + k) % 2 else -1.1) + .25 * math.sin(k * 2.4 + i) for i in range(len(p))]; c = np.column_stack([p[:, 0], high, p[:, 1]]); c = c if len(c) == 4 else np.vstack([c, c[:1] * .001 + c[2:] * .999]); n = 4 if l == 0 else 1
            # edges swing in, the more the longer they are
            def at(u, v): q = (1 - v) * ((1 - u) * c[0] + u * c[1]) + v * ((1 - u) * c[3] + u * c[2]); mid = c.mean(0); return q + (mid - q) * .28 * (4 * u * (1 - u) * (2 * v - 1) ** 2 + 4 * v * (1 - v) * (2 * u - 1) ** 2)
            for i in range(n):
                for j in range(n): u0, u1, v0, v1 = i / n, (i + 1) / n, j / n, (j + 1) / n; sheet(s, at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1), tint)
            for x, y, z in c[:len(p)]:
                spot = (round(x / 2.5), round(z / 2.5))
                if spot not in posts: posts.add(spot); s.tube([(x * 1.01, 0, z * 1.01), (x, y + .1, z)], .07, 6 if l == 0 else 3, 'paint', (.75, .75, .73), cap=False, shade=1)
    return draw


def tent(corners, across, tint):
    """a tent over a playground: posts round the edge, and one point in the middle"""
    def draw(s, l):
        rim = [(across / 2 * (math.sqrt(2) if corners == 4 else 1) * math.sin(a), across / 2 * (math.sqrt(2) if corners == 4 else 1) * math.cos(a)) for a in (np.arange(corners) + .5) * 2 * math.pi / corners]; n = 4 if l == 0 else 2
        def at(i, f, r): (x0, z0), (x1, z1) = rim[i], rim[(i + 1) % corners]; k = r * (1 - .32 * f * (1 - f)); return ((x0 + (x1 - x0) * f) * k, 4.9 - 2.1 * r ** .7, (z0 + (z1 - z0) * f) * k)
        for i in range(corners):
            for a in range(n):
                for b in range(n): f0, f1, r0, r1 = a / n, (a + 1) / n, b / n, (b + 1) / n; sheet(s, at(i, f0, r1), at(i, f1, r1), at(i, f1, r0), at(i, f0, r0), tint)
            x, z = rim[i]; s.tube([(x * 1.03, 0, z * 1.03), (x, 2.85, z)], .07, 6 if l == 0 else 3, 'paint', (.6, .61, .6), cap=False, shade=1)
    return draw


def volleyball_net(s, l):
    for x in (-4.75, 4.75): s.tube([(x, 0, 0), (x, 2.5, 0)], .05, 6 if l == 0 else 3, 'paint', (.55, .55, .52), cap=l == 0, shade=1)
    for y, w, tint in ((2.38, .07, WHITE), (1.45, .05, WHITE)): s.quad((-4.7, y - w / 2, 0), (4.7, y - w / 2, 0), (4.7, y + w / 2, 0), (-4.7, y + w / 2, 0), 'cloth', tint, 1, both=True)
    for y in np.linspace(1.6, 2.25, 4 if l == 0 else 2): bar(s, (-4.7, y, 0), (4.7, y, 0), .012 if l == 0 else .03, 'rubber', PALE, 3)
    for x in np.linspace(-4.6, 4.6, 24 if l == 0 else 6): bar(s, (x, 1.45, 0), (x, 2.38, 0), .012 if l == 0 else .03, 'rubber', PALE, 3)


def painted_block(s, l):
    """a block that was left over from the breakwater; somebody has painted sea and sky on it, by hand"""
    n = 5 if l == 0 else 2; size = np.array([1.25, .8, .8]); sea, sky, white = (.06, .22, .48), (.3, .55, .78), (.95, .95, .9); knock = {}
    def point(q):
        key = tuple(np.round(q, 3)); edge = np.sort(np.abs(q))[1]
        if key not in knock: knock[key] = q * size * (1 - .05 * max(edge - .6, 0) / .4 * s.r.uniform(.6, 1.6)) + (0, .8, 0) + s.r.normal(0, .012, 3)
        return knock[key]
    for axis in range(3):
        for sign in (-1, 1):
            if axis == 1 and sign < 0: continue
            u, v = (axis + 1) % 3, (axis + 2) % 3
            for a in range(n):
                for b in range(n):
                    q = []
                    for i, j in ((a, b), (a + 1, b), (a + 1, b + 1), (a, b + 1)): c = np.zeros(3); c[axis], c[u], c[v] = sign, i / n * 2 - 1, j / n * 2 - 1; q.append(point(c))
                    m = np.mean(q, 0); wave = m[1] + .16 * math.sin(m[0] * 5 + m[2] * 4); s.quad(*(q if sign > 0 else q[::-1]), 'concrete' if wave < .25 else 'paint', PALE if wave < .25 else sea if wave < .72 else white if wave < .95 else sky, .6 + .4 * min(m[1], 1))


def pool(length, width, lanes=0):
    """a basin: a pale rim, and water a hand's breadth lower; x along it. With lanes: dark lines on the floor, floats between them"""
    def draw(s, l):
        x, z, rim, top, low = length / 2, width / 2, .5, .1, .05; water = (.1, .52, .6)
        for (x0, z0), (x1, z1) in (((-x - rim, z), (x + rim, z + rim)), ((-x - rim, -z - rim), (x + rim, -z)), ((-x - rim, -z), (-x, z)), ((x, -z), (x + rim, z))): s.box((x0, 0, z0), (x1, top, z1), 'concrete', PALE, skip='y', shade=1)
        n = (8 if lanes else 4) if l == 0 else 1; g = np.linspace(-x, x, n + 1)
        # the floor falls away to one end, so the water is deeper in colour there
        for a, b in zip(g, g[1:]): k = .78 + .22 * (a + x) / length; s.quad((a, low, z), (b, low, z), (b, low, -z), (a, low, -z), 'paint', tuple(k * np.array(water)), 1)
        for i in range(1, lanes):
            q = -z + width * i / lanes; s.quad((-x, low + .02, q + .05), (x, low + .02, q + .05), (x, low + .02, q - .05), (-x, low + .02, q - .05), 'plastic', (.75, .12, .08) if i % 2 else WHITE, 1)
        for i in range(lanes if l == 0 else 0): q = -z + width * (i + .5) / lanes; s.quad((-x + 1.5, low + .01, q + .12), (x - 1.5, low + .01, q + .12), (x - 1.5, low + .01, q - .12), (-x + 1.5, low + .01, q - .12), 'paint', (.02, .1, .25), 1)
    return draw


# ------------------------------------------------------------------------------------------------ what stands on the horizon: few corners, strong outlines

RED, ORANGE = (.62, .1, .05), (.82, .22, .03)


def harbour_crane(s, l):
    """A gantry for containers: two frames of legs on rails along x, the long boom over the water to +z, held by rods from a mast 60 m high."""
    steel = lambda a, b, w: bar(s, a, b, w, 'paint', RED, 4 if l == 0 else 3); x = 9
    for q in (-x, x):
        for z in (-11, 11): steel((q, 0, z), (q * .9, 40, z * .9), 1.7)
        steel((q, 13, -11), (q, 13, 11), 1.5); steel((q * .9, 39, -24), (q * .5, 39, 11), 2.1); steel((q * .5, 39, 11), (q * .4, 39.5, 58), 1.9); steel((q * .9, 40, 9), (q * .2, 60, 6), 1.3); steel((q * .9, 40, -9.5), (q * .2, 60, 6), 1.1)
        for z in (34, 56) if l == 0 else (50,): steel((q * .2, 60, 6), (q * .42, 40, z), .45)
        steel((q * .2, 60, 6), (q * .8, 40, -23), .5); steel((q, 2, -11), (q * .95, 26, 11), .8) if l == 0 else None
    for z in (-11, 11): steel((-x, 38, z * .9), (x, 38, z * .9), 1.8); steel((-x, 3, z), (x, 3, z), 1.6)
    for z in (25, 40, 57) if l == 0 else (57,): steel((-3.8, 39.3, z), (3.8, 39.3, z), 1)
    s.box((-5, 40.5, -22), (5, 46, -10), 'paint', (.7, .7, .68), skip='y'); s.box((-1.4, 33.5, 17), (1.4, 36.5, 20.5), 'paint', WHITE, shade=1)


def stack(high, foot, head):
    """a chimney of pale concrete, red and white bands on its upper third"""
    def draw(s, l):
        k = 14 if l == 0 else 7; wide = lambda y: foot + (head - foot) * (y / high) ** .8; red = (.62, .07, .05); cuts = [0, .34, .7, .76, .82, .88, .94, 1]
        for i, (a, b) in enumerate(zip(cuts, cuts[1:])): matter, tint = ('concrete', (1, .97, .92)) if i < 2 else ('paint', WHITE if i % 2 else red); s.turned([(wide(a * high), a * high), (wide(b * high), b * high)], k, matter, tint, shade=1)
        s.turned([(head, high), (.01, high - 1)], k, 'rubber', shade=1)
        for y in (high * .69, high * .93) if l == 0 else (): s.turned([(wide(y) + 1.3, y - .5), (wide(y) + 1.3, y + .6)], k, 'zinc', shade=1); s.turned([(wide(y) + 1.3, y + .6), (wide(y), y + .6)], k, 'zinc', shade=1)
    return draw


def round_tank(s, l):
    k = 24 if l == 0 else 12; white = (.95, .95, .92); s.turned([(15.5, 0), (15.5, 13)], k, 'paint', white, shade=.95); s.turned([(15.7, 12.6), (15.7, 13.1)], k, 'paint', (.7, .7, .68), shade=1); s.turned([(15.7, 13.1), (.01, 14.4)], k, 'paint', white, shade=1)
    if l == 0:
        t = np.linspace(.2, 1.9, 9)
        for a, b in zip(t, t[1:]): p = [(r * math.sin(q), 13 * (q - .2) / 1.7 + h, r * math.cos(q)) for q, r, h in ((a, 15.55, 0), (a, 16.5, 0), (b, 16.5, 0), (b, 15.55, 0))]; s.quad(*p, 'zinc', shade=1, both=True)


def lighthouse(s, l):
    k = 14 if l == 0 else 8; wide = lambda y: 2.7 - .8 * y / 15.
    for y0, y1, tint in ((0, 4, WHITE), (4, 7.5, (.05, .05, .055)), (7.5, 11, WHITE), (11, 14.5, (.05, .05, .055)), (14.5, 15.5, WHITE)): s.turned([(wide(y0), y0), (wide(y1), y1)], k, 'paint', tint, shade=1)
    s.turned([(1.9, 15.5), (3, 15.9), (3, 16.2)], k, 'paint', WHITE, shade=1); s.turned([(3, 16.2), (.01, 16.2)], k, 'paint', (.7, .7, .68), shade=1); s.turned([(1.35, 16.2), (1.35, 18.6)], k, 'glass', shade=1); s.turned([(1.75, 18.6), (1.2, 19.4), (.01, 20)], k, 'paint', (.62, .07, .05), shade=1)
    if l == 0: s.turned([(2.95, 17.15), (2.95, 17.25)], k, 'zinc', shade=1)


def cargo_ship(s, l):
    """160 m, bow to +z; blocks of containers of all colours before the bridge, which stands at the stern"""
    wide = lambda z: 13 * min(1, max(.02, (80 - z) / 26)) ** .55 * (1 if z > -66 else .9); deck = lambda z: 9 + 3.5 * max(0, (z - 48) / 32); zs = (-80, -66, 40, 60, 72, 80) if l == 0 else (-80, 48, 70, 80)
    for a, b in zip(zs, zs[1:]):
        for q in (1, -1):
            for y0, y1, tint in ((-.3, 1.4, (.35, .06, .04)), (1.4, None, (.03, .045, .09))): f = .82 if y0 < 0 else .88; g = .88 if y0 < 0 else 1; p = [(q * wide(a) * f, y0, a), (q * wide(b) * f, y0, b), (q * wide(b) * g, y1 or deck(b), b), (q * wide(a) * g, y1 or deck(a), a)]; s.quad(*(p[::-1] if q > 0 else p), 'paint', tint, 1)
        s.quad((-wide(a), deck(a) - .1, a), (-wide(b), deck(b) - .1, b), (wide(b), deck(b) - .1, b), (wide(a), deck(a) - .1, a), 'paint', (.3, .13, .1), .8)
    s.quad((wide(-80), -.3, -80), (-wide(-80), -.3, -80), (-wide(-80), 9, -80), (wide(-80), 9, -80), 'paint', (.03, .045, .09), 1)
    boxes = [(.45, .07, .05), (.04, .14, .36), (.6, .6, .56), (.05, .24, .14), (.62, .25, .04), (.28, .29, .3)]; r = np.random.default_rng(4)
    for k, z in enumerate(np.linspace(-48, 48, 7 if l == 0 else 4)):
        w, d = min(11.6, wide(z + 7) - .6), 6.3 if l == 0 else 11.5
        for q in range(4 if l == 0 else 2): n = 4 if l == 0 else 2; x0, x1 = -w + 2 * w * q / n, -w + 2 * w * (q + 1) / n; s.box((x0, 9, z - d), (x1, 9 + 2.6 * r.integers(3, 6), z + d), 'paint', boxes[r.integers(6)], skip='y', shade=1)
    s.box((-10, 9, -73), (10, 29, -63), 'paint', WHITE, skip='y', shade=1); s.box((-13, 26, -68), (13, 29.5, -62.6), 'paint', WHITE, shade=1); s.box((-9.6, 27, -62.7), (9.6, 28.6, -62.5), 'glass', shade=1); s.box((-2.5, 29, -76), (2.5, 35, -71), 'paint', (.04, .14, .36), skip='y', shade=1)


def arts_pyramid(s, l):
    """grey-green glass in white bars, 25 x 21 m; its tip stands askew, over one corner of the base (measured from the air)"""
    n = 7 if l == 0 else 2; tip = np.array([-6.77, 14, 6.43]); base = [np.array(q, float) for q in ((-12.5, 0, 10.5), (12.5, 0, 10.5), (12.5, 0, -10.5), (-12.5, 0, -10.5))]
    for side in range(4):
        a, b = base[side], base[(side + 1) % 4]; out = np.cross(b - a, tip - a); out /= np.linalg.norm(out); at = lambda u, v, o=0.: (a + (b - a) * u) * (1 - v) + tip * v + out * o
        for k in range(n):
            v0, v1 = k / n, (k + 1) / n; m = n - k if l == 0 else 1
            for j in range(m): u0, u1 = j / m, (j + 1) / m; pane = l == 0 and s.r.random() < .5; s.quad(at(u0, v0), at(u1, v0), at(u1, v1 * .999), at(u0, v1 * .999), 'glass' if pane else 'paint', PALE if pane else tuple(np.array((.13, .195, .2)) * s.r.uniform(.7, 1.15)), 1)
            if l == 0: s.quad(at(0, v0, .08), at(1, v0, .08), at(1, v0 + .012, .08), at(0, v0 + .012, .08), 'paint', WHITE, 1)
        for u in (0, .25, .5, .75) if l == 0 else (0,): s.quad(at(u - .007, 0, .08), at(u + .007, 0, .08), at(u + .007, .995, .08), at(u - .007, .995, .08), 'paint', WHITE, 1)


def arcade_arch(s, l):
    """one bay of a white arcade, 4.2 m wide and 7 m high: a round arch, dark behind it; its back stands against a wall at z = 0"""
    white = (.92, .9, .85); k = 10 if l == 0 else 4; r, y0, f = 1.4, 2.6, .5; a = np.linspace(math.pi, 0, k + 1)
    for x0, x1 in ((-2.1, -r), (r, 2.1)): s.quad((x0, 0, f), (x1, 0, f), (x1, 7, f), (x0, 7, f), 'paint', white, .95)
    for q0, q1 in zip(a, a[1:]):
        (x0, h0), (x1, h1) = ((r * math.cos(q), y0 + r * math.sin(q)) for q in (q0, q1)); s.quad((x0, h0, f), (x1, h1, f), (x1, 7, f), (x0, 7, f), 'paint', white, 1)
        if l == 0: s.quad((x0, h0, .05), (x1, h1, .05), (x1, h1, f), (x0, h0, f), 'paint', white, .6)
    s.quad((-2.1, 7, f), (2.1, 7, f), (2.1, 7, 0), (-2.1, 7, 0), 'paint', white, 1); s.quad((2.1, 0, f), (2.1, 0, 0), (2.1, 7, 0), (2.1, 7, f), 'paint', white, .95); s.quad((-2.1, 0, 0), (-2.1, 0, f), (-2.1, 7, f), (-2.1, 7, 0), 'paint', white, .95)
    s.quad((-r, 0, .06), (r, 0, .06), (r, y0 + r, .06), (-r, y0 + r, .06), 'glass', (.9, .9, .9), 1)
    if l == 0: s.quad((r, 0, .05), (r, 0, f), (r, y0, f), (r, y0, .05), 'paint', white, .6, both=True); s.quad((-r, 0, f), (-r, 0, .05), (-r, y0, .05), (-r, y0, f), 'paint', white, .6, both=True); s.box((-2.1, 6.5, f), (2.1, 6.7, f + .12), 'paint', white, skip='z', shade=1)


def pavilion_blue(s, l):
    """a garden pavilion: a blue roof with four sides on four posts"""
    blue = (.17, .33, .5); e = [np.array(q, float) for q in ((-3, 2.35, 3), (3, 2.35, 3), (3, 2.35, -3), (-3, 2.35, -3))]; tip = np.array([0, 3.25, 0])
    for a, b in zip(e, e[1:] + e[:1]):
        n = np.cross(b - a, tip - a); n /= np.linalg.norm(n); s.add([a, b, tip], [n] * 3, [(0, 3), (6, 3), (3, 0)], 'paint', blue, [[0, 1, 2]], 1); s.quad(a - (0, .16, 0), b - (0, .16, 0), b, a, 'paint', WHITE, .9)
        if l == 0: s.add([b - (0, .1, 0), a - (0, .1, 0), tip - (0, .12, 0)], [-n] * 3, [(0, 3), (6, 3), (3, 0)], 'wood', PALE, [[0, 1, 2]], .7)
    for x in (-2.7, 2.7):
        for z in (-2.7, 2.7): s.box((x - .09, 0, z - .09), (x + .09, 2.4, z + .09), 'paint', WHITE, skip='yY', shade=1)
    if l == 0: s.box((-2.2, .38, -2.5), (2.2, .46, -2.05), 'wood', PALE, shade=1); s.box((-.7, .68, -.5), (.7, .74, .5), 'wood', PALE, shade=1); s.box((-.5, 0, -.3), (.5, .68, .3), 'wood', (.5, .5, .5), skip='yY', shade=.8)


#            function, pixels a metre from which the near form is drawn, and from which anything is
LANDMARKS = {
    'amphitheatre': (amphitheatre, 2.6), 'culture_hall': (culture_hall, 2.2), 'boat_motor': (boat_motor, 7), 'boat_sail': (boat_sail, 5), 'lake_bridge': (lake_bridge, 2), 'tower_crown': (tower_crown, 2.5), 'tower_dome': (tower_dome, 2.5),
    'shade_roof': (shade_roof, 5), 'lifeguard': (lifeguard, 3), 'steel_sails': (steel_sails, 2.5), 'lattice_mast': (lattice_mast, 5), 'lattice_mast_box': (lattice_mast_box, 5), 'hexagon_shade': (hexagon_shade, 4), 'volleyball_net': (volleyball_net, 10, 2), 'painted_block': (painted_block, 8, 1.5),
    'sails_a': (sails(0), 4), 'sails_b': (sails(2), 4), 'sails_c': (sails(1), 4), 'tent_square': (tent(4, 12, (.23, .32, .5)), 4), 'tent_round': (tent(8, 15, (.46, .48, .64)), 4),
    'harbour_crane': (harbour_crane, 1.6), 'chimney': (stack(150, 7, 3.9), 1.2), 'chimney_low': (stack(80, 2.8, 1.7), 1.6), 'round_tank': (round_tank, 2), 'lighthouse': (lighthouse, 4), 'cargo_ship': (cargo_ship, 1.6), 'arts_pyramid': (arts_pyramid, 3),
    'pool': (pool(9, 4.5), 6, .8), 'pool_small': (pool(6.5, 4), 6, 1), 'pool_lanes': (pool(26, 13, 6), 4, .4), 'arcade_arch': (arcade_arch, 6), 'pavilion_blue': (pavilion_blue, 6, .5), 'sails_d': (sails(0, 'flights'), 4),
    'mast_wires_a': (mast_wires(69.579, .025, -.398), 5, 4.9), 'mast_wires_b': (mast_wires(55.51, .5736, .0526), 5, 4.9), 'mast_wires_c': (mast_wires(35.083, .0516, .0516), 5, 4.9),
}


def build():
    meshes, info = {}, {}
    for name, (f, near, *least) in LANDMARKS.items():
        for level in (0, 1):
            s = Shape(3); f(s, level); p, n, uv, c, t, m = meshes[f'{name}/{level}'] = s.arrays(); assert np.isfinite(p).all() and np.isfinite(n).all(), name; g = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]]); wrong = ((g * n[t].sum(1)).sum(1) < -1e-9).mean(); size = p.max(0) - p.min(0)
            if level == 0: times = max(1, math.ceil(np.abs(p).max() / METRES))
            meshes[f'{name}/{level}'] = (p / times, n, uv, c, t, m)
            if level == 0: middle = float(p[:, 1].max() + p[:, 1].min()) / 2; info[name] = dict(size=np.round(size, 2).tolist(), middle=round(middle, 2), radius=round(float(np.linalg.norm(p - (0, middle, 0), axis=1).max()), 2), roof=False, near=near, least=least[0] if least else 0, times=times)
            print(f'{name} {level}: {len(t)} triangles, size {np.round(size, 1).tolist()}, from {np.round(p.min(0), 1).tolist()}' + (f'  {wrong:.0%} INSIDE OUT' if wrong > 0 else ''))
    write_meshes(f'{OUT}/landmarks.bin', meshes, METRES, info)


if __name__ == '__main__': build()
