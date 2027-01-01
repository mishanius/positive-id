"""Small modelling kit for carried things: every function returns a part (points, triangles, colour per point)."""
import numpy as np

from rig import unit


def srgb(*c):
    """a colour picked by eye, 0..255, as linear light"""
    c = np.array(c, float) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def part(p, t, colour, tint=0.0):
    """colour per point: red, green, blue, how much of it takes the person's own colour, roughness, metal, 1 = in the left hand"""
    p = np.asarray(p, float)
    c = np.zeros((len(p), 7))
    c[:, :3], c[:, 3], c[:, 4] = np.asarray(colour)[:3], tint, 0.75
    return p, np.asarray(t, int).reshape(-1, 3), c


def of(pt, rough, metal=0.0):
    """what a part is made of"""
    pt[2][:, 4:6] = rough, metal
    return pt


def left(pt, frame=1):
    """held by the other hand; 2: hangs on the back, while the rest is in the hands"""
    pt[2][:, 6] = frame
    return pt


def ring_faces(rings, sides, closed=True):
    t = []
    for r in range(rings - 1):
        for i in range(sides if closed else sides - 1):
            a, b = r * sides + i, r * sides + (i + 1) % sides
            t += [(a, b, b + sides), (a, b + sides, a + sides)]
    return t


def sweep(path, radius, sides, colour, tint=0.0, caps=True, squash=(1.0, 1.0), up=(0, 1, 0)):
    """a tube along a path; radius per point; squash makes it oval (across, up)"""
    path = np.asarray(path, float)
    radius = np.broadcast_to(np.asarray(radius, float), len(path))
    d = unit(np.gradient(path, axis=0))
    up = np.asarray(up, float)
    a = 2 * np.pi * np.arange(sides) / sides
    p = []
    for c, r, w in zip(path, radius, d):
        u = up if abs(w @ up) < 0.95 else np.array([0.0, 0, 1])
        x = unit(np.cross(u, w))
        y = np.cross(w, x)
        p.append(c + r * (np.cos(a)[:, None] * x * squash[0] + np.sin(a)[:, None] * y * squash[1]))
    n = len(path)
    p = np.concatenate(p)
    t = ring_faces(n, sides)
    if caps:
        p = np.concatenate([p, path[:1], path[-1:]])
        for i in range(sides):
            j = (i + 1) % sides
            t += [(n * sides, j, i), (n * sides + 1, (n - 1) * sides + i, (n - 1) * sides + j)]
    return part(p, t, colour, tint)


def box(lo, hi, colour, tint=0.0, taper=(1.0, 1.0)):
    """axis-aligned box; taper scales its far end in z across x and y"""
    lo, hi = np.asarray(lo, float), np.asarray(hi, float)
    c = (lo + hi) / 2
    p = []
    for z, s in ((lo[2], (1, 1)), (hi[2], taper)):
        for x, y in ((lo[0], lo[1]), (hi[0], lo[1]), (hi[0], hi[1]), (lo[0], hi[1])):
            p.append((c[0] + (x - c[0]) * s[0], c[1] + (y - c[1]) * s[1], z))
    t = [(0, 2, 1), (0, 3, 2), (4, 5, 6), (4, 6, 7)] + [f for i in range(4) for f in ((i, (i + 1) % 4, 4 + (i + 1) % 4), (i, 4 + (i + 1) % 4, 4 + i))]
    return part(p, t, colour, tint)


def ears(q):
    """triangles of a simple outline, counter-clockwise"""
    q = [np.asarray(v, float) for v in q]
    idx, t = list(range(len(q))), []
    cross = lambda a, b, c: (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    while len(idx) > 3:
        for k in range(len(idx)):
            i, j, l = idx[k - 1], idx[k], idx[(k + 1) % len(idx)]
            if cross(q[i], q[j], q[l]) <= 1e-12:
                continue
            if any(cross(q[i], q[j], q[m]) >= 0 and cross(q[j], q[l], q[m]) >= 0 and cross(q[l], q[i], q[m]) >= 0 for m in idx if m not in (i, j, l)):
                continue
            t.append((i, j, l))
            idx.pop(k)
            break
        else:
            raise ValueError('outline crosses itself')
    return t + [tuple(idx)]


def plate(outline, half, colour, tint=0.0, bevel=0.0):
    """A side view cut out of a board: outline points (z, y), `half` its half thickness in x, edges broken by `bevel`."""
    q = np.asarray(outline, float)
    area = 0.5 * np.sum(q[:, 0] * np.roll(q[:, 1], -1) - np.roll(q[:, 0], -1) * q[:, 1])
    if area < 0:
        q = q[::-1]
    n = len(q)
    half = np.broadcast_to(np.asarray(half, float), n)
    e = unit(np.roll(q, -1, 0) - q)
    out = unit(np.stack([e[:, 1], -e[:, 0]], 1) + np.roll(np.stack([e[:, 1], -e[:, 0]], 1), 1, 0))
    small = q - out * bevel
    layers = [(small, half)] + ([(q, half - bevel), (q, -(half - bevel))] if bevel else []) + [(small, -half)]
    p = np.concatenate([np.stack([np.broadcast_to(h, n), l[:, 1], l[:, 0]], 1) for l, h in layers])
    t = [(b, a, c) for a, b, c in ears(small)]
    last = (len(layers) - 1) * n
    t += [(last + a, last + b, last + c) for a, b, c in ears(small)]
    t += ring_faces(len(layers), n)
    return part(p, t, colour, tint)


def blob(size, colour, tint=0.0, edge=0.45, around=10, up=7):
    """a filled bag: between a ball (edge 1) and a box (edge near 0), centred"""
    a = 2 * np.pi * np.arange(around) / around
    b = np.linspace(-np.pi / 2, np.pi / 2, up)
    bend = lambda v: np.sign(v) * np.abs(v) ** edge
    p = np.array([(bend(np.cos(v)) * bend(np.cos(u)), bend(np.sin(v)), bend(np.cos(v)) * bend(np.sin(u))) for v in b for u in a]) * np.asarray(size, float) / 2
    return part(p, ring_faces(up, around), colour, tint)


def strap(path, width, colour, across=(1, 0, 0), tint=0.0, thick=0.004):
    """a flat band along a path"""
    path = np.asarray(path, float)
    d = unit(np.gradient(path, axis=0))
    x = unit(np.asarray(across, float) - (d @ np.asarray(across, float))[:, None] * d) * width / 2
    n = np.cross(d, x)
    n = unit(n) * thick / 2
    p = np.stack([path - x - n, path + x - n, path + x + n, path - x + n], 1).reshape(-1, 3)
    return part(p, ring_faces(len(path), 4), colour, tint)


def move(pt, r=None, at=(0, 0, 0)):
    p, t, c = pt
    return (p if r is None else p @ np.asarray(r).T) + np.asarray(at, float), t, c


def assemble(parts, crease=42):
    """one mesh; edges sharper than `crease` degrees stay sharp"""
    P, N, C, T = [], [], [], []
    base = 0
    for p, t, c in parts:
        # the outside must be outside, whatever way the part was built
        v = p[t]
        if np.einsum('ti,ti->', v[:, 0] - p.mean(0), np.cross(v[:, 1] - v[:, 0], v[:, 2] - v[:, 0])) < 0:
            t = t[:, ::-1]
        v = p[t]
        f = np.cross(v[:, 1] - v[:, 0], v[:, 2] - v[:, 0])
        good = np.linalg.norm(f, axis=1) > 1e-12
        t, f = t[good], f[good]
        fn = unit(f)
        key = np.unique(np.round(p, 6), axis=0, return_inverse=True)[1].reshape(-1)
        at = {}
        for i, tri in enumerate(t):
            for k in tri:
                at.setdefault(key[k], []).append(i)
        lim = np.cos(np.radians(crease))
        seen, tri_out = {}, np.empty_like(t)
        for i, tri in enumerate(t):
            for j, k in enumerate(tri):
                near = [q for q in at[key[k]] if fn[q] @ fn[i] > lim]
                n = unit(f[near].sum(0))
                s = (k, *np.round(n, 2))
                if s not in seen:
                    seen[s] = base
                    base += 1
                    P.append(p[k]), N.append(n), C.append(c[k])
                tri_out[i, j] = seen[s]
        T.append(tri_out)
    c = np.array(C)
    return dict(pos=np.array(P), normal=np.array(N), colour=c[:, :4], matter=c[:, 4:6], hand=c[:, 6], index=np.concatenate(T).reshape(-1))
