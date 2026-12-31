"""Things worn on the body that the library does not have: a plain chest rig, a cap, a sun hat.

They are fitted by rays: every point looks for the body under it and stands a little way off. The weights come from the
nearest point of the body, so they move with it. Their picture lies in the part `extra` of the atlas.
"""
import bpy  # noqa: F401  brings mathutils
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from meshes import ATLAS
from rig import BODY, ID, unit
from shapes import ring_faces


class Body:
    def __init__(self, full, bones):
        at = [ID[b] for b in bones]
        keep = full['w'][full['tri']][:, :, at].sum((1, 2)) > 1.5
        self.p, self.w, self.t = full['pos'], full['w'], full['tri'][keep]
        self.tree = BVHTree.FromPolygons([tuple(v) for v in self.p], [tuple(map(int, f)) for f in self.t])

    def under(self, start, way):
        hit = self.tree.ray_cast(Vector(start), Vector(way), 2.0)
        return None if hit[0] is None else np.array(hit[0])

    def weights(self, points):
        out = []
        for q in points:
            f = self.tree.find_nearest(Vector(q))[2]
            d = 1 / (np.linalg.norm(self.p[self.t[f]] - q, axis=1) + 1e-3)
            out.append((self.w[self.t[f]] * (d / d.sum())[:, None]).sum(0))
        return np.array(out)


def finish(body, p, t, u=0.5, v=0.5):
    """to the form of a reduced mesh; u, v: where in the part `extra`, 0..1"""
    p, t = np.asarray(p, float), np.asarray(t, int)
    f = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
    n = np.zeros_like(p)
    for k in range(3):
        np.add.at(n, t[:, k], f)
    x, y, w, h = ATLAS['extra']
    uv = np.broadcast_to([(x + u * w) / 1024, (y + v * h) / 1024], (len(t), 3, 2)).copy()
    return dict(pos=p, tri=t, normal=unit(n), w=body.weights(p), uv=uv)


def around(body, high, angle, off):
    """a point at this height, looked for from outside; angle 0 is the front, 90 the left side"""
    a = np.radians(angle)
    out = np.array([np.sin(a), 0, np.cos(a)])
    axis = np.array([0, high, 0.0])
    hit = body.under(axis + out, -out)
    return (axis + out * 0.14 if hit is None else hit) + out * off


def box_on(body, angle, low, high, wide, thick, slope=0.0):
    """a pouch: its back follows the body, its front is flat with broken edges"""
    a = np.radians(angle)
    out, side = np.array([np.sin(a), 0, np.cos(a)]), np.array([np.cos(a), 0, -np.sin(a)])
    c = around(body, (low + high) / 2, angle, 0.0)
    p = []
    for depth, inset in ((-0.012, 0.0), (thick * 0.7, 0.0), (thick, 0.011)):
        for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            y = (low if sy < 0 else high) - sy * inset
            p.append([*(c + out * (depth - slope * (y - low)) + side * sx * (wide / 2 - inset))])
            p[-1][1] = y
    return np.array(p), ring_faces(3, 4) + [(8, 9, 10), (8, 10, 11)]


def rig(full, level):
    """three magazine pouches on the chest, a band round the body, straps over the shoulders crossing at the back"""
    body = Body(full, ('Pelvis', 'Spine', 'Spine1', 'Spine2', 'L Clavicle', 'R Clavicle', 'Neck'))
    parts = []
    low, high = 1.095, 1.27
    steps = {0: 28, 1: 12, 2: 6}[level]
    angles = np.linspace(0, 360, steps, endpoint=False)
    ring = [around(body, y, a, 0.011) for y in (low + 0.03, high - 0.02) for a in angles]
    parts.append(finish(body, ring, ring_faces(2, steps), 0.25, 0.75))
    for a in ((-33, 0, 33) if level < 2 else (0,)):
        p, t = box_on(body, a, low, high, 0.105 if level < 2 else 0.3, 0.052)
        parts.append(finish(body, p, t, 0.5, 0.25))
        if level == 0:
            p, t = box_on(body, a, high - 0.045, high + 0.006, 0.108, 0.058)
            parts.append(finish(body, p, t, 0.75, 0.25))
    if level == 0:  # a small bag at the side
        p, t = box_on(body, 78, low + 0.01, high - 0.03, 0.1, 0.06)
        parts.append(finish(body, p, t, 0.5, 0.25))
    if level < 2:
        for s in (1, -1):
            path = []
            for q in np.linspace(12, 172, 14 if level == 0 else 7):
                a = np.radians(q)
                way = np.array([0, np.sin(a), np.cos(a)])
                x = s * np.interp(q, [12, 80, 100, 172], [0.095, 0.105, 0.1, 0.03])
                c = np.array([x, 1.27, 0.0])
                hit = body.under(c + way, -way)
                path.append((c + way * 0.18 if hit is None else hit) + way * 0.007)
            path = np.array(path)
            p = np.concatenate([path + [s * 0.024, 0, 0], path - [s * 0.024, 0, 0]])
            n = len(path)
            t = [f for i in range(n - 1) for f in ((i, i + 1, n + i + 1), (i, n + i + 1, n + i))]
            if s < 0:
                t = [f[::-1] for f in t]
            parts.append(finish(body, p, t, 0.25, 0.75))
    return parts


def crown(body, brow, steps, rings, off, high):
    """the part of a hat that sits on the head, from the brow line up; hair is pressed in under it"""
    centre = np.array([0, brow, 0.004])
    p = []
    for r in range(rings):
        e = np.radians(r / rings * 90)
        for a in np.radians(np.linspace(0, 360, steps, endpoint=False)):
            way = np.array([np.sin(a) * np.cos(e), np.sin(e), np.cos(a) * np.cos(e)])
            hit = body.under(centre + way * 0.4, -way)
            far = 0.1 if hit is None else np.linalg.norm(hit - centre)
            p.append(centre + way * (np.clip(far, 0.09, 0.128) + off))
    top = np.mean(p[-steps:], axis=0)
    top[1] = max(q[1] for q in p) + high
    n = len(p)
    return p, p + [top], ring_faces(rings, steps) + [(n - steps + i, n - steps + (i + 1) % steps, n) for i in range(steps)]


def cap(full, level):
    """a plain cap with a peak"""
    body = Body(full, ('Head',))
    steps, rings, m = {0: (18, 5, 9), 1: (10, 3, 5), 2: (6, 2, 3)}[level]
    brow = full['pos'][:, 1].max() - 0.086
    p, all_, t = crown(body, brow, steps, rings, 0.008, 0.01)
    parts = [finish(body, all_, t, 0.5, 0.75)]
    first = np.array(p[:steps])
    inner, outer = [], []
    for a in np.radians(np.linspace(-62, 62, m)):
        way = np.array([np.sin(a), 0, np.cos(a)])
        edge = first[np.argmax(first @ way)] * [0, 1, 0] + way * np.max((first * [1, 0, 1]) @ way)
        inner.append(edge)
        outer.append(edge + [np.sin(a) * 0.01, -0.006 * np.cos(a) - 0.002, 0.068 * np.cos(a) ** 0.5])
    p = np.array(inner + outer)
    parts.append(finish(body, p, [f for i in range(m - 1) for f in ((i, m + i, m + i + 1), (i, m + i + 1, i + 1))], 0.75, 0.75))
    return parts


def sunhat(full, level):
    """a cloth hat with a brim all round"""
    body = Body(full, ('Head',))
    steps, rings = {0: (20, 5), 1: (12, 3), 2: (7, 2)}[level]
    brow = full['pos'][:, 1].max() - 0.086
    p, all_, t = crown(body, brow, steps, rings, 0.012, 0.004)
    first = np.array(p[:steps])
    out = first - [0, 0, 0.004]
    out[:, 1] = 0
    wave = 0.006 * np.sin(np.arange(steps) * 2 * np.pi * 3 / steps)
    brim = first + unit(out) * 0.078 + np.stack([0 * wave, wave - 0.02, 0 * wave], 1)
    return [finish(body, all_, t, 0.5, 0.75), finish(body, np.concatenate([brim, first]), ring_faces(2, steps), 0.75, 0.75)]
