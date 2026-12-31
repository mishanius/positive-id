"""Turns a person of the library into three light meshes on the small skeleton.

What nobody can see from outside (mouth, skin under cloth) is thrown away first, so the triangles that are left go
where they count. Hair cards keep their own part of the picture; there alpha 0 is a hole.
"""
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from rig import BODY, CACHE, ID, fold

# triangles of each level: head, hair cards, both hands, everything else at most
# close by a person is 330 pixels tall: a triangle of these is still only a few pixels large
LODS = (dict(head=760, opacity=320, hands=600, body=2700), dict(head=120, opacity=40, hands=72, body=420), dict(head=30, opacity=8, hands=12, body=116))
# where the pictures of the library lie in ours: left, top, width, height, of 1024
ATLAS = {'body': (0, 0, 1024, 672), 'head': (0, 672, 352, 352), 'opacity': (352, 672, 352, 352), 'extra': (704, 672, 320, 352)}


def read(name, rest):
    d = np.load(f'{CACHE}/npz/{name}.npz')
    pos, tri, mat, uv, nor = d['pos'].astype(float), d['tri'], d['mat'], d['uv'].astype(float), d['nor'].astype(float)
    w80 = d['weights'].astype(float)
    m = np.einsum('vb,bij->vij', w80, rest.curl())
    pos = np.einsum('vij,vj->vi', m[:, :3, :3], pos) + m[:, :3, 3]
    nor = np.einsum('tcij,tcj->tci', m[:, :3, :3][tri], nor)
    w = np.zeros((len(pos), len(BODY)))
    for i, b in enumerate(d['bones']):
        w[:, ID[fold(str(b))]] += w80[:, i]
    names = [str(x) for x in d['materials']]
    part = np.array([names[i] if names[i] in ATLAS else 'extra' for i in mat])
    return dict(pos=pos, tri=tri, part=part, uv=uv, nor=nor, w=w)


def place(uv, part):
    """from the uv of the library (v up) to our picture (v down, 0..1)"""
    x, y, w, h = ATLAS[part]
    u, v = np.mod(uv[..., 0], 1.0), np.mod(-uv[..., 1], 1.0)
    # half a texel away from the border, or the neighbour shines in
    return np.stack([(x + 1 + u * (w - 2)) / 1024, (y + 1 + v * (h - 2)) / 1024], -1)


def rays(n=160):
    i = np.arange(n) + 0.5
    y = 1 - 2 * i / n
    a = np.pi * (1 + 5 ** 0.5) * i
    r = np.sqrt(1 - y * y)
    return np.stack([np.cos(a) * r, y, np.sin(a) * r], -1)


def visible(m):
    """a triangle stays when one ray from it gets away"""
    solid = m['part'] != 'opacity'
    tree = BVHTree.FromPolygons([tuple(p) for p in m['pos']], [tuple(map(int, t)) for t in m['tri'][solid]])
    p = m['pos'][m['tri']]
    n = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    keep = ~solid
    ds = rays()
    for i in np.nonzero(solid)[0]:
        o = p[i].mean(0) + n[i] * 0.0015
        for d in ds[ds @ n[i] > 0.12]:
            if tree.ray_cast(Vector(o), Vector(d), 3.0)[0] is None:
                keep[i] = True
                break
    return keep


def subset(m, keep):
    used = np.unique(m['tri'][keep])
    to = np.full(len(m['pos']), -1)
    to[used] = np.arange(len(used))
    out = dict(pos=m['pos'][used], w=m['w'][used], tri=to[m['tri'][keep]], uv=m['uv'][keep], nor=m['nor'][keep], part=m['part'][keep])
    if 'seam' in m:
        out['seam'] = m['seam'][used]
    return out


def object_of(m):
    """the mesh in Blender; the group `seam` holds the points where another part goes on"""
    me = bpy.data.meshes.new('m')
    me.from_pydata([tuple(p) for p in m['pos']], [], [tuple(map(int, t)) for t in m['tri']])
    me.uv_layers.new(name='uv').data.foreach_set('uv', m['uv'].reshape(-1))
    ob = bpy.data.objects.new('o', me)
    bpy.context.scene.collection.objects.link(ob)
    for b in range(m['w'].shape[1]):
        g = ob.vertex_groups.new(name=str(b))
        for i in np.nonzero(m['w'][:, b] > 1e-4)[0]:
            g.add([int(i)], float(m['w'][i, b]), 'REPLACE')
    ob.vertex_groups.new(name='seam').add([int(i) for i in np.nonzero(m['seam'])[0]], 1.0, 'REPLACE')
    return ob


def reduce(m, count, hold=False):
    """collapse to about `count` triangles; uv and weights follow. `hold` keeps the seams to other parts as they are."""
    if len(m['tri']) <= count or count == 0:
        return m if count else subset(m, np.zeros(len(m['tri']), bool))
    ob = object_of(m)
    mod = ob.modifiers.new('d', 'DECIMATE')
    mod.use_collapse_triangulate = True
    if hold:
        mod.vertex_group, mod.invert_vertex_group = 'seam', True  # weight 0 is never collapsed
    ratio = count / len(m['tri'])
    for _ in range(4):
        mod.ratio = ratio
        ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
        me = ev.to_mesh()
        me.calc_loop_triangles()
        t = len(me.loop_triangles)
        if abs(t - count) <= max(4, count * 0.02):
            break
        ratio *= count / t
        ev.to_mesh_clear()
    me = ev.to_mesh()
    me.calc_loop_triangles()
    pos = np.array([v.co for v in me.vertices])
    w = np.zeros((len(pos), m['w'].shape[1]))
    for v in me.vertices:
        for g in v.groups:
            if g.group < w.shape[1]:
                w[v.index, g.group] = g.weight
    tri = np.array([t.vertices for t in me.loop_triangles])
    loops = np.array([t.loops for t in me.loop_triangles])
    uv = np.empty(len(me.loops) * 2)
    me.uv_layers[0].data.foreach_get('uv', uv)
    ev.to_mesh_clear()
    bpy.data.objects.remove(ob)
    w /= np.maximum(w.sum(1, keepdims=True), 1e-9)
    return dict(pos=pos, w=w, tri=tri, uv=uv.reshape(-1, 2)[loops], nor=np.zeros((len(tri), 3, 3)), part=np.repeat(m['part'][:1], len(tri)))


def shade_like(low, high):
    """vertex normals of a reduced mesh, read from the full one: folds keep their light"""
    p, t, n = high['pos'], high['tri'], high['nor']
    tree = BVHTree.FromPolygons([tuple(x) for x in p], [tuple(map(int, x)) for x in t])
    c = low['pos'][low['tri']]
    face = np.cross(c[:, 1] - c[:, 0], c[:, 2] - c[:, 0])
    own = np.zeros_like(low['pos'])
    for k in range(3):
        np.add.at(own, low['tri'][:, k], face)
    own /= np.maximum(np.linalg.norm(own, axis=1, keepdims=True), 1e-12)
    out = own.copy()
    for i, q in enumerate(low['pos']):
        hit = tree.find_nearest(Vector(q))
        if hit[2] is None:
            continue
        a, b, d = p[t[hit[2]]]
        v0, v1, v2 = b - a, d - a, np.array(hit[0]) - a
        d00, d01, d11, d20, d21 = v0 @ v0, v0 @ v1, v1 @ v1, v2 @ v0, v2 @ v1
        den = d00 * d11 - d01 * d01
        if abs(den) < 1e-18:
            continue
        v, w = (d11 * d20 - d01 * d21) / den, (d00 * d21 - d01 * d20) / den
        m = n[hit[2]].T @ np.array([1 - v - w, v, w])
        m /= max(np.linalg.norm(m), 1e-9)
        if m @ own[i] > 0.2:
            out[i] = m
    return out


def join(parts):
    parts = [p for p in parts if len(p['tri'])]
    base = np.cumsum([0] + [len(p['pos']) for p in parts])
    return dict(pos=np.concatenate([p['pos'] for p in parts]), w=np.concatenate([p['w'] for p in parts]),
                normal=np.concatenate([p['normal'] for p in parts]), tri=np.concatenate([p['tri'] + b for p, b in zip(parts, base)]),
                uv=np.concatenate([p['uv'] for p in parts]))


def corners(m):
    """one vertex for every pair of point and uv, at most four bones each, in an order that is kind to the graphics chip"""
    key = np.concatenate([m['tri'].reshape(-1, 1), np.round(m['uv'].reshape(-1, 2) * 8192)], 1).astype(np.int64)
    _, first, back = np.unique(key, axis=0, return_index=True, return_inverse=True)
    v = m['tri'].reshape(-1)[first]
    w = m['w'][v]
    j = np.argsort(-w, axis=1)[:, :4]
    ww = np.take_along_axis(w, j, 1)
    ww[ww < 0.02] = 0
    ww /= ww.sum(1, keepdims=True)
    q = np.floor(ww * 255 + 0.5).astype(int)
    q[:, 0] += 255 - q.sum(1)
    j[q == 0] = 0
    return dict(pos=m['pos'][v], normal=m['normal'][v], uv=m['uv'].reshape(-1, 2)[first], joints=j.astype(np.uint8), weights=q.astype(np.uint8),
                index=back.reshape(-1).astype(np.uint16))


def lods(name, rest, worn=(), cards=True):
    """three meshes of a person; `worn`: functions of gear.py"""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    full = read(name, rest)
    for p in np.unique(full['part']):
        at = full['part'] == p
        full['uv'][at] = place(full['uv'][at], p)
    if not cards:
        full = subset(full, full['part'] != 'opacity')
    full = subset(full, visible(full))
    # hands are parts of their own, or a coarse mesh would turn the fingers into a mitten
    hand = [ID[f'{s} {b}'] for s in 'LR' for b in ('Hand', 'Fingers')]
    part = np.where((full['part'] == 'body') & np.isin(full['w'][full['tri']].sum(1).argmax(1), hand), 'hands', full['part'])
    uses = np.stack([np.bincount(full['tri'][part == p].reshape(-1), minlength=len(full['pos'])) > 0 for p in np.unique(part)])
    full['seam'] = uses.sum(0) > 1
    pieces = {p: subset(full, part == p) for p in np.unique(part)}
    out = []
    for level, share in enumerate(LODS):
        parts = [p for gear in worn for p in gear(full, level)]
        for p, m in pieces.items():
            low = reduce(m, min(share.get(p, share['head']), len(m['tri'])), hold=level == 0)
            if len(low['tri']):
                low['normal'] = shade_like(low, m)
                parts.append(low)
        out.append(corners(join(parts)))
    return out, full
