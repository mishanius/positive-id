"""A car whose left front door can open (cars.py puts it into cars.bin as <name>/open): the body cut along the gaps of the door, the door as a part that turns
about its hinge, and what one sees behind it. Parts: 80 the door from outside, 81 its inner side, 82 seats, dashboard and the dark inside of the car, which do not move.
"""
import math
import numpy as np

# in metres, x left, y up, z ahead. gap: the outline of the door seen from the left (z, y), counter-clockwise, measured on the picture of the car; hinge (x, z);
# seat: the driver's, as in vehicles.json; floor: height of the inside; mirror: what lies further out than this at the door is its mirror;
# belt: the lower edge of the window
DOORS = {
    'sedan': dict(gap=[(-.24, .33), (.90, .33), (.90, .90), (.76, 1.0), (.04, 1.33), (-.24, 1.33)], hinge=(.82, .90), seat=(.37, .41, -.08), floor=.27, mirror=.875, belt=.92),
    'pickup': dict(gap=[(.06, .44), (1.235, .44), (1.235, 1.12), (1.13, 1.2), (.50, 1.63), (.06, 1.63)], hinge=(.82, 1.235), seat=(.37, .69, .24), floor=.5, mirror=.9, belt=1.17),
}
# how thick a door is, below the window and beside it
THICK, FRAME = .15, .05


def split(poly, z, y, nz, ny):
    """a polygon with everything at its corners, cut by a line seen from the left: what lies on its inner side, and the rest"""
    d = (poly[:, 2] - z) * nz + (poly[:, 1] - y) * ny; a, b = [], []
    for i in range(len(poly)):
        j = (i + 1) % len(poly); (a if d[i] >= 0 else b).append(poly[i])
        if (d[i] >= 0) != (d[j] >= 0): m = poly[i] + (poly[j] - poly[i]) * (d[i] / (d[i] - d[j])); a.append(m); b.append(m)
    return np.array(a), np.array(b)


def fan(poly): return [poly[[0, i, i + 1]] for i in range(1, len(poly) - 1)] if len(poly) > 2 else []


def box(lo, hi, grey, warm=.02, lean=0., skip=''):
    """a box of cloth or plastic: brightness, warmth; `lean`: how far its top lies further back"""
    (x0, y0, z0), (x1, y1, z1) = lo, hi; b = lean; out = []
    for k, q in dict(X=((x1, y0, z1), (x1, y0, z0), (x1, y1, z0 - b), (x1, y1, z1 - b)), x=((x0, y0, z0), (x0, y0, z1), (x0, y1, z1 - b), (x0, y1, z0 - b)), Y=((x0, y1, z1 - b), (x1, y1, z1 - b), (x1, y1, z0 - b), (x0, y1, z0 - b)), Z=((x0, y0, z1), (x1, y0, z1), (x1, y1, z1 - b), (x0, y1, z1 - b)), z=((x1, y0, z0), (x0, y0, z0), (x0, y1, z0 - b), (x1, y1, z0 - b))).items():
        if k not in skip: out.append(face(q, grey, warm))
    return [t for q in out for t in q]


def face(q, grey, warm=.02):
    q = np.array(q, float); n = np.cross(q[1] - q[0], q[3] - q[0]); n /= np.linalg.norm(n); rows = np.column_stack([q, np.tile(n, (4, 1)), np.zeros((4, 2)), np.tile((grey, 0, warm, 1), (4, 1))]); return [rows[[0, 1, 2]], rows[[0, 2, 3]]]


def open_car(mesh, spec):
    """mesh: places, normals, uv, colours, triangles, parts of a closed car; the same of one that can be opened"""
    p, n, uv, c, t, part = mesh; row = np.column_stack([p, n, uv, c]).astype(float); gap = spec['gap']; lines = []
    for (z0, y0), (z1, y1) in zip(gap, gap[1:] + gap[:1]): d = math.hypot(z1 - z0, y1 - y0); lines.append((z0, y0, -(y1 - y0) / d, (z1 - z0) / d))
    gz, gy = np.array(gap).T; body, door, along, rest = [], [], [], []
    for tri in t:
        q = row[tri]; g = np.cross(q[1, :3] - q[0, :3], q[2, :3] - q[0, :3]); m = q[:, :3].mean(0); near = gz.min() - .05 < m[2] < gz.max() + .1 and gy.min() < m[1] < gy.max()
        if part[tri].max() > 0: rest.append((q, part[tri])); continue
        # the mirror hangs on the door
        if near and q[:, 0].max() > spec['mirror'] and m[1] > gy.min() + .45 and m[2] > gz.mean(): along.append(q); continue
        if m[0] < .45: body.append(q); continue
        cut, left = q, []
        for z, y, nz, ny in lines:
            cut, out = split(cut, z, y, nz, ny) if len(cut) else (cut, cut); left += fan(out)
        body += left if len(cut) > 2 else [q]
        # what does not look to the left is not the skin of the door but goes along: handle, foot of the mirror, ledge below the window
        (door if g[0] > .2 * np.linalg.norm(g) else along).extend(fan(cut))
    door = np.array(door); inner = door[:, ::-1].copy(); inner[..., 0] -= np.where(inner[..., 1].mean(1) < spec['belt'], THICK, FRAME)[:, None]; inner[..., 3:6] *= -1; inner[..., 8:12] = np.where(inner[..., 9:10] > .5, (.03, 0, 0, 1), (.09, 0, .02, 1)); rim, jamb = [], []
    # its outline: edges on the gap that only one triangle has (handle and window have such edges too). Between both skins runs the painted edge of the door,
    # and on the body the painted frame, turned the other way
    edges = {}
    for q in door:
        for i in range(3): a, b = q[i], q[(i + 1) % 3]; k = tuple(np.round(a[1:3], 3)), tuple(np.round(b[1:3], 3)); edges.pop(k[::-1], None) if k[::-1] in edges else edges.__setitem__(k, (a, b))
    for a, b in edges.values():
        away = np.cross(b[:3] - a[:3], (1, 0, 0)); long_ = np.linalg.norm(away)
        if long_ < .004 or min(max(abs((v[2] - z) * nz + (v[1] - y) * ny) for v in (a, b)) for z, y, nz, ny in lines) > .005: continue
        deep = np.array([THICK if max(a[1], b[1]) < spec['belt'] + .02 else FRAME, *[0] * 11]); q = np.array([b, a, a - deep, b - deep]); q[:, 8:12] = (a[8] > .5, 0, 0, 1); q[:, 3:6] = away / long_; w = q[::-1].copy(); w[:, 3:6] *= -1; w[:, 0] -= (0, 0, .02, .02)
        rim += [q[[0, 1, 2]], q[[0, 2, 3]]]; jamb += [w[[0, 1, 2]], w[[0, 2, 3]]]
    skin = float(np.median(door[..., 0][np.abs(door[..., 1] - spec['belt']) < .06])); z0, z1, h = gz.min() + .015, gz.max() - .1, spec['belt']
    ledge = [t for q in (face(((skin - THICK, h, z1), (skin - FRAME, h, z1), (skin - FRAME, h, z0), (skin - THICK, h, z0)), .13), box((skin - THICK - .07, h - .3, z0 + .2), (skin - THICK, h - .22, z1 - .25), .2, skip='X')) for t in q]
    x, y, z = spec['seat']; f = spec['floor']; back, front, side = gz.min() - .12, gz.max() - .02, .74; cloth, dark = .36, .035; inside = []
    for q, grey in ((((-side, f, front), (side, f, front), (side, f, back), (-side, f, back)), .03), (((-side, f, back), (side, f, back), (side, gy.max(), back), (-side, gy.max(), back)), .03), (((side, f, front), (-side, f, front), (-side, y + .5, front), (side, y + .5, front)), .03), (((-side, f, front), (-side, f, back), (-side, y + .55, back), (-side, y + .55, front)), .06)): inside += face(q, grey)
    for s in (x, -x):
        inside += box((s - .24, f, z - .12), (s + .24, y + .03, z + .42), cloth, .1 if s > 0 else .03, skip='y'); inside += box((s - .23, y + .03, z - .2), (s + .23, y + .66, z - .07), cloth, .1 if s > 0 else .03, .14, skip='y'); inside += box((s - .12, y + .68, z - .33), (s + .12, y + .86, z - .23), cloth * .8, .04, .03)
    inside += box((-.1, f, z - .1), (.1, y + .08, z + .5), dark); inside += box((-side, y + .12, z + .6), (side, y + .5, front), dark, skip='Zx')
    # the wheel: a flat ring before the driver, its top leans away from him
    at, r = np.array([x, y + .44, z + .47]), .185; u, v = np.array([1., 0, 0]), np.array([0, math.cos(.45), math.sin(.45)]); ring = [at + r * (math.cos(a) * u + math.sin(a) * v) for a in np.linspace(0, 2 * math.pi, 13)]
    for a, b in zip(ring, ring[1:]): inside += face((a, b, at + (b - at) * .8, at + (a - at) * .8), .05); inside += face((b, a, at + (a - at) * .8, at + (b - at) * .8), .05)
    parts = [(np.array(body + jamb), 0), (np.concatenate([door, along, rim]), 80), (np.concatenate([inner, ledge]), 81), (np.array(inside), 82)]; rows = np.concatenate([q.reshape(-1, 12) for q, _ in parts] + [np.concatenate([q for q, _ in rest])]); number = np.concatenate([np.full(len(q) * 3, k) for q, k in parts] + [np.concatenate([k for _, k in rest])])
    assert .9 < np.ptp(door[..., 2]) < 1.5 and door[..., 0].min() > .4, 'the door is not where it should be'
    mid = np.array(body + jamb)[..., :3].mean(1); deep = np.min([(mid[:, 2] - z) * nz + (mid[:, 1] - y) * ny for z, y, nz, ny in lines], 0); assert not ((deep > .02) & (mid[:, 0] > .45)).any(), 'something of the body hangs in the opening'
    return rows[:, :3], rows[:, 3:6] / np.maximum(np.linalg.norm(rows[:, 3:6], axis=1, keepdims=True), 1e-9), np.clip(rows[:, 6:8], 0, 1), np.clip(rows[:, 8:12], 0, 1), np.arange(len(rows)).reshape(-1, 3), number
