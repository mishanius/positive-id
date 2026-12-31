"""Makes public/vehicles from freely licensed models (sources and licences: CREDITS-models.md).

    tools/models/.venv/bin/python -I tools/models/cars.py [name ...]        without names: all

For every car: take one vehicle out of its source file, turn it to +z, give it its true size, put simple seats inside, keep only what can be seen
from above, lay out one new picture, bake colour, contact shade and the look through the windows into it, make four levels, take the wheels
off, write vertex colours, pack. Vertex colours: r paint, g glass, b engine (0.62 bonnet .. 1 exhaust), a 1 = nothing, 0.5 headlamp, 0.25 tail lamp.
"""
import io, json, math, os, re, struct, subprocess, sys, urllib.request
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from PIL import Image
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, '..', '..'); OUT = os.path.join(ROOT, 'public', 'vehicles'); CACHE = os.path.join(HERE, 'cache')
SIZE = 1024
PACK, TOWN, TRUCK, SCOOTER = '20f9af9b8a404d5cb022ac6fe87f21f5', '8ff2a13f30914932a70c7950cfa58465', '3be03b6a43aa41898c9ca806b8787052', '77a6c9b31b644a089decc7c7cbe61eb8'
BODY, GLASS, LAMP, WHEEL, PLATE, PIPE, SIGN = range(7)

# name: source, which objects, true length; `size` stretches to width and height too (without mirrors); the first name of a kind is what the simulation knows
CARS = {
    'hatchback': dict(kind='hatchback', src=PACK, part='Hatchback', length=4.05),
    'compact':   dict(kind='hatchback', src=PACK, part='Compact', length=3.65),
    'sedan':     dict(kind='sedan', src=PACK, part='Sedan', length=4.62),
    'wagon':     dict(kind='sedan', src=PACK, part='Wagon', length=4.66),
    'suv':       dict(kind='suv', src=PACK, part='SUV', length=4.62, grey=True),
    'offroad':   dict(kind='suv', src=PACK, part='Offroad', length=4.42),
    'van':       dict(kind='van', src=TOWN, part='postvan', length=5.4, skip='decal'),
    'minivan':   dict(kind='van', src=PACK, part='minivan', length=4.75),
    'pickup':    dict(kind='pickup', src=PACK, part='Pickup', length=5.3),
    'taxi':      dict(kind='taxi', src=PACK, part='Sedan', length=4.7, sign=True),
    'bus':       dict(kind='bus', src=TOWN, part='citybus', length=11.6, skip='decal', fixed=True, rear_engine=True),
    'truck':     dict(kind='truck', src=TRUCK, part='', length=6.9),
    'scooter':   dict(kind='scooter', src=SCOOTER, part='Object_[23]', length=1.9),
}
LEVELS = (7000, 1800, 380, 90)


# ------------------------------------------------------------------------------------------------ reading a source

def strict(path, data):
    """json that every browser reads (no NaN), beside its place and then moved"""
    text = json.dumps(data, indent=1, allow_nan=False); open(path + '.tmp', 'w').write(text); os.replace(path + '.tmp', path)


def fetch(i):
    p = f'{CACHE}/objaverse/glb/{i}.glb'
    if not os.path.exists(p):
        table = json.load(open(f'{CACHE}/objaverse/vehicles_all.json')); path = next(r['path'] for r in table if r['id'] == i)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        open(p, 'wb').write(urllib.request.urlopen('https://huggingface.co/datasets/allenai/objaverse/resolve/main/' + path, timeout=120).read())
    return p


def lin(s): return np.where(s <= .04045, s / 12.92, ((np.maximum(s, 0) + .055) / 1.055) ** 2.4)
def srgb(l): return np.where(l <= .0031308, l * 12.92, 1.055 * np.maximum(l, 1e-9) ** (1 / 2.4) - .055)


def materials(path):
    """name -> (linear colour picture, metal and roughness picture or None) straight from the file"""
    b = open(path, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); data = b[28 + n:]; out = {}
    def picture(t):
        if t is None: return None
        v = j['bufferViews'][j['images'][j['textures'][t['index']]['source']]['bufferView']]; o = v.get('byteOffset', 0)
        return np.asarray(Image.open(io.BytesIO(data[o:o + v['byteLength']])).convert('RGB'), np.float32) / 255
    for m in j['materials']:
        p = m.get('pbrMetallicRoughness', {}); c = picture(p.get('baseColorTexture')); f = np.array(p.get('baseColorFactor', [1, 1, 1, 1])[:3], np.float32)
        out[m['name']] = ((lin(c) if c is not None else np.ones((4, 4, 3), np.float32)) * f, picture(p.get('metallicRoughnessTexture')))
    return out


class Soup:
    """triangles with everything at their corners: place, normal, uv, material name, class"""
    def __init__(s): s.p, s.n, s.uv, s.mat, s.cls, s.names = [], [], [], [], [], []
    def add(s, p, n, uv, name, cls):
        if name not in s.names: s.names.append(name)
        k = len(p); s.p.append(p); s.n.append(n); s.uv.append(uv); s.mat.append(np.full(k, s.names.index(name))); s.cls.append(np.full(k, cls))
    def done(s):
        s.p, s.n, s.uv, s.mat, s.cls = (np.concatenate(a) for a in (s.p, s.n, s.uv, s.mat, s.cls)); return s


def read(c):
    """one vehicle: body triangles and wheels, in game axes (x left, y up, z ahead), true size, on the ground, centred"""
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=fetch(c['src'])); bpy.context.view_layer.update()
    objects = [o for o in bpy.context.scene.objects if o.type == 'MESH' and len(o.data.polygons)]
    mine = [o for o in objects if re.match(c['part'], o.name, re.I) and not re.search(c.get('skip', '$^'), o.name, re.I)]
    body = max(mine, key=lambda o: len(o.data.polygons)); inv = body.matrix_world.inverted()
    up = np.array((body.matrix_world.to_3x3().inverted() @ Vector((0, 0, 1))).normalized()); iu = int(np.abs(up).argmax())
    y = np.eye(3)[iu] * np.sign(up[iu])
    def corners(o):
        me = o.data; me.calc_loop_triangles(); t = np.zeros(len(me.loop_triangles) * 3, np.int64); me.loop_triangles.foreach_get('loops', t)
        vi = np.zeros(len(me.loops), np.int64); me.loops.foreach_get('vertex_index', vi); co = np.zeros(len(me.vertices) * 3); me.vertices.foreach_get('co', co)
        nn = np.zeros(len(me.loops) * 3, np.float32); me.corner_normals.foreach_get('vector', nn)
        uv = np.zeros(len(me.loops) * 2, np.float32)
        if me.uv_layers: me.uv_layers[0].data.foreach_get('uv', uv)
        m = np.array(inv @ o.matrix_world); r = m[:3, :3]
        mi = np.zeros(len(me.loop_triangles), np.int64); me.loop_triangles.foreach_get('material_index', mi)
        nt = nn.reshape(-1, 3)[t] @ np.linalg.inv(r)
        return (co.reshape(-1, 3)[vi[t]] @ r.T + m[:3, 3]).reshape(-1, 3, 3), (nt / np.maximum(np.linalg.norm(nt, axis=1, keepdims=True), 1e-9)).reshape(-1, 3, 3), uv.reshape(-1, 2)[t].reshape(-1, 3, 2), mi, [re.sub(r'\.\d+$', '', m.name) if m else '' for m in me.materials]
    parts = {o: corners(o) for o in mine}; pts = np.concatenate([p[0].reshape(-1, 3) for p in parts.values()]); lo, hi = pts.min(0), pts.max(0)
    iz = max((k for k in range(3) if k != iu), key=lambda k: hi[k] - lo[k]); z = np.eye(3)[iz]
    # wheels: other objects called so inside the box of the body
    for o in objects:
        if o in parts or not re.search('whee[lk]|tire|rim', o.name, re.I): continue
        m = np.array(inv @ o.matrix_world); q = np.array([m[:3, :3] @ np.array(b) + m[:3, 3] for b in o.bound_box]).mean(0)
        if (q > lo - .02 * (hi - lo)).all() and (q < hi + .02 * (hi - lo)).all(): parts[o] = corners(o)
    mats = materials(fetch(c['src']))
    # red lamps are at the back
    red = 0.
    for o, (p, _, uv, mi, names) in parts.items():
        if not re.search('optic|light', o.name, re.I): continue
        for k, name in enumerate(names):
            pic = mats[name][0]; s = mi == k; u = uv[s].mean(1); h, w = pic.shape[:2]
            col = pic[np.clip(((1 - u[:, 1] % 1) * h).astype(int), 0, h - 1), np.clip((u[:, 0] % 1 * w).astype(int), 0, w - 1)]
            area = np.linalg.norm(np.cross(p[s][:, 1] - p[s][:, 0], p[s][:, 2] - p[s][:, 0]), axis=1)
            red += (np.clip(col[:, 0] - 1.6 * col[:, 1], 0, 1) * area * np.sign(p[s].mean(1)[:, iz] - (lo[iz] + hi[iz]) / 2)).sum()
    if red > 0 or c.get('flip'): z = -z
    x = np.cross(y, z); R = np.stack([x, y, z]); scale = c['length'] / (hi[iz] - lo[iz]); mid = (lo + hi) / 2
    soup, wheels = Soup(), Soup()
    for o, (p, n, uv, mi, names) in parts.items():
        q, m = (p - mid) @ R.T * scale, n @ R.T
        for k, name in enumerate(names):
            s = mi == k
            if not s.any(): continue
            wheel = o not in mine or re.search('whee[lk]|tire|rim', o.name + name, re.I) is not None
            cls = WHEEL if wheel else GLASS if re.search('glass(?!_LIGHT)', name, re.I) and not re.search('light', name, re.I) else LAMP if re.search('optic|light', name, re.I) else BODY
            (wheels if wheel else soup).add(q[s], m[s], uv[s], name, cls)
    soup.done()
    if wheels.p: wheels.done()
    else: soup, wheels = find_wheels(soup, c)
    low = min(soup.p[..., 1].min(), wheels.p[..., 1].min() if len(wheels.p) else 9)
    soup.p[..., 1] -= low
    if len(wheels.p): wheels.p[..., 1] -= low
    return soup, wheels, mats


def find_wheels(soup, c):
    """where the wheels are part of the body: loose pieces that are round from the side and stand on the ground, and all that lies inside them"""
    _, inv = np.unique(np.round(soup.p.reshape(-1, 3), 3), axis=0, return_inverse=True); t = inv.reshape(-1, 3); n = t.max() + 1
    _, piece = connected_components(coo_matrix((np.ones(len(t) * 2), (np.r_[t[:, 0], t[:, 1]], np.r_[t[:, 1], t[:, 2]])), (n, n)), directed=False); piece = piece[t[:, 0]]
    ids = np.unique(piece); lo = np.array([soup.p[piece == i].min((0, 1)) for i in ids]); hi = np.array([soup.p[piece == i].max((0, 1)) for i in ids]); d = hi - lo; ground = soup.p[..., 1].min(); small, big = (.35, .7) if c['kind'] == 'scooter' else (.5, 1.15)
    r = (np.abs(d[:, 1] - d[:, 2]) < .12 * d[:, 1]) & (d[:, 1] > small) & (d[:, 1] < big) & (lo[:, 1] < ground + .06); assert r.any(), 'no wheels found'
    print('   round pieces', [(np.round((lo[i] + hi[i]) / 2, 2).tolist(), round(float(d[i, 1]), 2)) for i in np.flatnonzero(r)])
    mark = np.zeros(len(ids), bool)
    for i in np.flatnonzero(r): mark |= ((lo > lo[i] - [.09, .02, .02]) & (hi < hi[i] + [.09, .02, .02])).all(1)
    m = np.isin(piece, ids[mark]); w, b = sub(soup, m), sub(soup, ~m); w.cls[:] = WHEEL; return b, w


# ------------------------------------------------------------------------------------------------ paint

def paint_of(name, pic, mr, c):
    """where the picture shows paint (0..1), and the colour of that paint"""
    if c['src'] == TRUCK: return (np.ones(pic.shape[:2]), np.array([.73, .73, .73])) if name == 'BODY' else (None, None)
    if c['src'] == SCOOTER:
        sat = (pic.max(2) - pic.min(2)) / np.maximum(pic.max(2), 1e-4); m = (sat > .6) & (pic[..., 0] > .12) & (pic[..., 0] > 3 * pic[..., 2]); return m.astype(float), np.median(pic[m], 0)
    if c.get('fixed') or not re.search('body|postvan', name, re.I) or mr is None: return None, None
    lum = pic.mean(2); gloss = (mr[..., 1] < .25) & (mr[..., 2] < .2); sat = (pic.max(2) - pic.min(2)) / np.maximum(pic.max(2), 1e-4)
    if c.get('grey'):
        ref = np.array([.0116, .0116, .0116]); return ((lum > .0068) & gloss).astype(float), ref
    if c['part'] == 'postvan':                                    # blue with yellow stripes: both are paint
        m = sat > .45; blue = m & (pic[..., 2] > pic[..., 0]); ref = np.median(pic[blue], 0); return m.astype(float), ref
    pick = gloss & (sat > .5) & (lum > np.percentile(lum[gloss & (sat > .5)], 70)); ref = np.median(pic[pick], 0)
    d = pic / np.maximum(np.linalg.norm(pic, axis=2, keepdims=True), 1e-5) @ (ref / np.linalg.norm(ref))
    return ((d > .93) & (sat > .4)).astype(float), ref


def prepare(mats, used, c):
    """for every material: the colour to bake (paint as a grey shade: 1 is clean paint) and the mask of the paint"""
    out = {}
    for name in used:
        pic, mr = mats.get(name, (np.ones((4, 4, 3), np.float32) * .5, None)); mask, ref = paint_of(name, pic, mr if mr is not None and mr.shape == pic.shape else None, c)
        if c.get('fixed') and pic.shape[0] > 8:                   # the bus: blue stripes become green, white stays
            blue = (pic[..., 2] > 1.7 * pic[..., 0]) & (pic[..., 2] > .03); l = pic.mean(2, keepdims=True) * 3
            pic = np.where(blue[..., None], l * np.array([.12, .5, .22]), pic); white = (pic.min(2) > .3); pic = np.where(white[..., None], np.minimum(pic * 1.45, .86), pic)
        if mask is None: mask = np.zeros(pic.shape[:2])
        else:
            shade = np.clip(pic.max(2) / ref.max(), 0, 1.1) if c['part'] == 'postvan' else np.clip(pic.mean(2) / ref.mean(), 0, 1.15)
            if c['part'] == 'postvan': shade = np.where(pic[..., 0] > pic[..., 2], .97, np.clip(pic[..., 2] / ref[2], 0, 1.05))
            pic = np.where(mask[..., None] > .5, np.minimum(shade, 1)[..., None], pic)
        out[name] = (pic.astype(np.float32), mask.astype(np.float32))
    return out


# ------------------------------------------------------------------------------------------------ small things added to the models

def box(lo, hi, turn=0.):
    lo, hi = np.array(lo, float), np.array(hi, float); q = np.array([[(x, y, z) for x in (0, 1) for y in (0, 1)] for z in (0, 1)], float).reshape(-1, 3)
    f = [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)]; v = lo + q * (hi - lo)
    if turn: m = (lo + hi) / 2; s, k = math.sin(turn), math.cos(turn); d = v - m; v = m + np.stack([d[:, 0], k * d[:, 1] - s * d[:, 2], s * d[:, 1] + k * d[:, 2]], 1)
    t = np.array([[a, b, d, a, d, e] for a, b, d, e in f]).reshape(-1, 3); p = v[t]; c = p.mean((0, 1))
    n = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]); flip = ((p.mean(1) - c) * n).sum(1) < 0; p[flip] = p[flip][:, ::-1]; n[flip] *= -1
    return p, np.repeat((n / np.linalg.norm(n, axis=1, keepdims=True))[:, None], 3, 1)


def tube(a, b, r, n=8):
    a, b = np.array(a, float), np.array(b, float); d = (b - a) / np.linalg.norm(b - a); u = np.cross(d, (0, 1, 0) if abs(d[1]) < .9 else (1, 0, 0)); u /= np.linalg.norm(u); v = np.cross(d, u)
    ring = [math.cos(t) * u + math.sin(t) * v for t in np.linspace(0, 2 * math.pi, n + 1)]; p, m = [], []
    for i in range(n):
        q = [a + r * ring[i], a + r * ring[i + 1], b + r * ring[i + 1], b + r * ring[i]]; w = [ring[i], ring[i + 1], ring[i + 1], ring[i]]
        for t in ((0, 1, 2), (0, 2, 3)): p.append([q[k] for k in t]); m.append([w[k] for k in t])
        p.append([b + r * ring[i], b + r * ring[i + 1], b]); m.append([d, d, d])
    p, m = np.array(p), np.array(m); g = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]); f = (g * m.sum(1)).sum(1) < 0; p[f] = p[f][:, ::-1]; m[f] = m[f][:, ::-1]
    return p, m


def inside(soup, c):
    """what is seen through the windows: dashboard, wheel, seats with headrests; only for the picture, not in the model"""
    g = soup.p[soup.cls == GLASS].reshape(-1, 3); s = Soup(); w = np.abs(g[:, 0]).max(); belt = np.percentile(g[:, 1], 8); top = g[:, 1].max(); front, back = g[:, 2].max(), g[:, 2].min()
    def add(shape, name): s.add(shape[0], shape[1], np.zeros(shape[0].shape[:2] + (2,)), name, BODY)
    if c['kind'] == 'bus':
        for z in np.arange(back + 1.0, front - 2.2, .82):
            for x in (-.78, .78): add(box((x - .43, .9, z - .25), (x + .43, 1.35, z + .2)), 'seat'); add(box((x - .43, 1.2, z - .28), (x + .43, 1.95, z - .16)), 'seat')
        add(box((-w + .05, .6, back + .1), (w - .05, .75, front - .1)), 'floor'); add(box((-w + .1, 1.0, front - .9), (w - .1, 1.3, front - .35)), 'dash'); return s.done()
    seat = belt - .42; steer = front - .62 * (1.0 if c['kind'] not in ('van', 'truck') else .7); z1 = steer - .62
    add(box((-w + .08, belt - .22, front - .75), (w - .08, belt - .03, front - .1)), 'dash')
    ring = [(.37 + .18 * math.cos(t), belt + .02 + .17 * math.sin(t) * .8, steer + .17 * math.sin(t) * .55) for t in np.linspace(0, 2 * math.pi, 13)]
    for a, b in zip(ring, ring[1:]): add(tube(a, b, .018, 5), 'dash')
    rows = [z1] + ([z1 - .86] if back < z1 - .75 else []) + ([z1 - 1.7] if back < z1 - 1.65 and c['kind'] == 'van' else [])
    for i, z in enumerate(rows):
        for x in ((-.37, .37) if i == 0 else (-.44, 0, .44)):
            h = .25 if i == 0 else .215
            add(box((x - h, seat, z - .1), (x + h, seat + .16, z + .42)), 'seat'); add(box((x - h, seat + .1, z - .26), (x + h, min(seat + .68, top - .16), z - .1), .16), 'seat')
            add(box((x - .12, min(seat + .7, top - .2), z - .34), (x + .12, min(seat + .88, top - .05), z - .24)), 'rest')
    if back < rows[-1] - .5: add(box((-w + .1, belt - .12, back + .08), (w - .1, belt - .06, rows[-1] - .38)), 'dash')
    add(box((-w + .05, .22, back), (w - .05, .3, front)), 'floor')
    return s.done()


def look_through(colour, fine, seats, plain):
    """what somebody who looks down through a window sees: for every point of the picture that is glass one line into the car, onto the seats"""
    tree = BVHTree.FromPolygons(seats.p.reshape(-1, 3).tolist(), np.arange(len(seats.p) * 3).reshape(-1, 3).tolist()); g = np.cross(seats.p[:, 1] - seats.p[:, 0], seats.p[:, 2] - seats.p[:, 0]); g /= np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9); tint = np.array([plain[n] for n in seats.names])[seats.mat]; top = fine.p[fine.cls == GLASS][..., 1].max()
    for i in np.flatnonzero(fine.cls == GLASS):
        q = fine.uv[i] * (SIZE, -SIZE) + (0, SIZE); lo, hi = np.floor(q.min(0)).astype(int) - 3, np.ceil(q.max(0)).astype(int) + 3; x, y = np.meshgrid(np.arange(max(lo[0], 0), min(hi[0], SIZE)), np.arange(max(lo[1], 0), min(hi[1], SIZE))); T = np.array([q[1] - q[0], q[2] - q[0]]).T
        if abs(np.linalg.det(T)) < 1e-6: continue
        w = np.linalg.solve(T, np.stack([x.ravel() + .5 - q[0, 0], y.ravel() + .5 - q[0, 1]])); ok = (w[0] > -.12) & (w[1] > -.12) & (w.sum(0) < 1.12); w = np.stack([1 - w.sum(0), w[0], w[1]], 1)[ok]; P, N = w @ fine.p[i], w @ fine.n[i]
        for px, py, o, n in zip(x.ravel()[ok], y.ravel()[ok], P, N):
            d = -n / max(np.linalg.norm(n), 1e-6) * .75 + (0, -.55, 0); d /= np.linalg.norm(d); hit = tree.ray_cast(Vector(o + d * .02), Vector(d)); light = .012
            if hit[0] is None: colour[py, px] = light; continue
            m = g[hit[2]]; m = m * -np.sign(m @ d); deep = top - hit[0].y; colour[py, px] = .008 + tint[hit[2]] * (.3 + .7 * max(m[1], 0)) * math.exp(-1.6 * max(deep - .25, 0)) * .75


def surface(tree, tri, x, y, front):
    """where a line along z at x, y meets the body from outside"""
    o = Vector((x, -(9 if front else -9), y)); hit = tree.ray_cast(o, Vector((0, 1 if front else -1, 0))); return None if hit[0] is None else -hit[0].y


# ------------------------------------------------------------------------------------------------ Blender side

def to_blender(p): return np.stack([p[..., 0], -p[..., 2], p[..., 1]], -1)


def mesh_of(name, soup, keep=None, atlas=None):
    """a Blender mesh with welded places; normals, picture coordinates and classes stay at the corners"""
    k = np.arange(len(soup.p)) if keep is None else np.flatnonzero(keep); p = to_blender(soup.p[k]).reshape(-1, 3)
    _, first, inv = np.unique(np.round(p, 4), axis=0, return_index=True, return_inverse=True); inv = inv.reshape(-1); t = inv.reshape(-1, 3)
    ok = (t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2]); _, once = np.unique(np.sort(t, 1), axis=0, return_index=True); m = np.zeros(len(t), bool); m[once] = True; ok &= m
    k, t = k[ok], t[ok]; me = bpy.data.meshes.new(name); me.vertices.add(len(first)); me.vertices.foreach_set('co', p[first].reshape(-1)); me.loops.add(len(t) * 3); me.loops.foreach_set('vertex_index', t.reshape(-1))
    me.polygons.add(len(t)); me.polygons.foreach_set('loop_start', np.arange(len(t)) * 3); me.polygons.foreach_set('material_index', soup.mat[k]); me.update()
    for layer, data in (('source', soup.uv[k]),) + ((('atlas', atlas[k]),) if atlas is not None else ()):
        me.uv_layers.new(name=layer).data.foreach_set('uv', data.reshape(-1).astype(np.float32))
    me.attributes.new('nrm', 'FLOAT_VECTOR', 'CORNER').data.foreach_set('vector', soup.n[k].reshape(-1).astype(np.float32))
    me.attributes.new('cls', 'INT', 'FACE').data.foreach_set('value', soup.cls[k].astype(np.int32)); o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); return o


def soup_of(o, names):
    """back again: triangles from a Blender object after modifiers"""
    me = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); me.calc_loop_triangles(); n = len(me.loop_triangles); t = np.zeros(n * 3, np.int64); me.loop_triangles.foreach_get('loops', t)
    poly = np.zeros(n, np.int64); me.loop_triangles.foreach_get('polygon_index', poly); vi = np.zeros(len(me.loops), np.int64); me.loops.foreach_get('vertex_index', vi); co = np.zeros(len(me.vertices) * 3); me.vertices.foreach_get('co', co)
    s = Soup(); p = co.reshape(-1, 3)[vi[t]].reshape(-1, 3, 3); s.p = np.stack([p[..., 0], p[..., 2], -p[..., 1]], -1)
    a = np.zeros(len(me.loops) * 3, np.float32); me.attributes['nrm'].data.foreach_get('vector', a); s.n = a.reshape(-1, 3)[t].reshape(-1, 3, 3)
    u = np.zeros(len(me.loops) * 2, np.float32); me.uv_layers['atlas'].data.foreach_get('uv', u); s.uv = u.reshape(-1, 2)[t].reshape(-1, 3, 2)
    c = np.zeros(len(me.polygons), np.int32); me.attributes['cls'].data.foreach_get('value', c); s.cls = c[poly]; m = np.zeros(len(me.polygons), np.int32); me.polygons.foreach_get('material_index', m); s.mat = m[poly]; s.names = names; o.to_mesh_clear(); return s


def visible(soup, tree):
    """which triangles can be seen from anywhere above the ground"""
    rng = np.random.default_rng(3); k = np.arange(72) + .5; el = np.arcsin(np.linspace(-.02, .995, 72)); az = k * 2.399963; dirs = [Vector((math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e))) for a, e in zip(az, el)]
    p = to_blender(soup.p); g = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]); g /= np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-12); out = np.zeros(len(p), bool); w = np.array([[1, 1, 1], [6, 1, 1], [1, 6, 1], [1, 1, 6]], float); w /= w.sum(1, keepdims=True)
    for i in range(len(p)):
        n = Vector(g[i]); d = [v for v in dirs if v.dot(n) > .05]
        for q in w @ p[i]:
            o = Vector(q) + n * .004
            if any(tree.ray_cast(o, v)[0] is None for v in d): out[i] = True; break
    return out


def bake(o, pictures, kind, image):
    """one bake of object `o` into `image`; `pictures`: material -> linear picture for an emission bake"""
    for i, m in enumerate(o.data.materials):
        m.use_nodes = True; t = m.node_tree; t.nodes.clear(); out = t.nodes.new('ShaderNodeOutputMaterial')
        if kind == 'EMIT': sh = t.nodes.new('ShaderNodeEmission'); n = t.nodes.new('ShaderNodeTexImage'); n.image = pictures[i]; uv = t.nodes.new('ShaderNodeUVMap'); uv.uv_map = 'source'; t.links.new(uv.outputs[0], n.inputs[0]); t.links.new(n.outputs[0], sh.inputs[0])
        else: sh = t.nodes.new('ShaderNodeBsdfDiffuse')
        t.links.new(sh.outputs[0], out.inputs[0]); n = t.nodes.new('ShaderNodeTexImage'); n.image = image; t.nodes.active = n
    for x in bpy.context.selected_objects: x.select_set(False)
    o.select_set(True); bpy.context.view_layer.objects.active = o; o.data.uv_layers.active = o.data.uv_layers['atlas']
    bpy.context.scene.cycles.samples = dict(EMIT=1, AO=40)[kind]; bpy.ops.object.bake(type=kind, margin=5, use_clear=True)
    a = np.zeros(SIZE * SIZE * 4, np.float32); image.pixels.foreach_get(a); return a.reshape(SIZE, SIZE, 4)[::-1, :, :3].copy()


def picture(name, a):
    a = np.atleast_3d(a); a = np.repeat(a, 3, 2) if a.shape[2] == 1 else a; i = bpy.data.images.new(name, a.shape[1], a.shape[0], float_buffer=True, is_data=True)
    i.pixels.foreach_set(np.dstack([a, np.ones(a.shape[:2])])[::-1].reshape(-1).astype(np.float32)); i.pack(); return i


def reduce(o, faces):
    n = len(o.data.polygons)
    if faces < n: m = o.modifiers.new('d', 'DECIMATE'); m.ratio = faces / n; m.use_collapse_triangulate = True


# ------------------------------------------------------------------------------------------------ putting it together

def wheel_groups(w):
    c = w.p.mean(1); z0 = np.median(c[:, 2]); out = []
    # along z: groups with a gap of over half a metre between them
    order = np.sort(c[:, 2]); cuts = [(a + b) / 2 for a, b in zip(order, order[1:]) if b - a > .5]; axle = np.digitize(c[:, 2], cuts)
    for a in range(len(cuts) + 1):
        middle = np.abs(np.median(c[axle == a][:, 0])) < .08 and np.ptp(c[axle == a][:, 0]) < .5
        for side in ((1,) if middle else (-1, 1)):
            s = (axle == a) & (middle | (np.sign(c[:, 0]) == side))
            if s.sum() < 20: continue
            q = w.p[s].reshape(-1, 3); lo, hi = q.min(0), q.max(0); out.append(dict(pick=s, side=side, at=(lo + hi) / 2, radius=float((hi - lo)[1] / 2), width=float((hi - lo)[0])))
    return out


def nearest(low, high, classes=True):
    """normals and picture coordinates of a simpler level from the finest one"""
    tree = BVHTree.FromPolygons(high.p.reshape(-1, 3).tolist(), np.arange(len(high.p) * 3).reshape(-1, 3).tolist()); g = np.cross(high.p[:, 1] - high.p[:, 0], high.p[:, 2] - high.p[:, 0]); g /= np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-12)
    f = np.cross(low.p[:, 1] - low.p[:, 0], low.p[:, 2] - low.p[:, 0]); f /= np.maximum(np.linalg.norm(f, axis=1, keepdims=True), 1e-12); n = low.n.copy()
    for i in range(len(low.p)):
        for k in range(3):
            best, v = 9., None
            for co, _, j, d in tree.find_nearest_range(Vector(low.p[i, k]), .12)[:40]:
                s = d + .15 * (1 - float(g[j] @ f[i]))
                if s < best: best, v = s, (np.array(co), j)
            if v is None: n[i, k] = f[i]; continue
            q, j = v; a, b, c = high.p[j]; T = np.array([b - a, c - a]).T; w = np.linalg.lstsq(T, q - a, rcond=None)[0]; w = np.array([1 - w.sum(), w[0], w[1]]).clip(0, 1); m = w @ high.n[j]; n[i, k] = m / max(np.linalg.norm(m), 1e-6)
    low.n = n; return low


def disc(radius, width, side, sides=10):
    """the wheel of the far levels: tread and outer face"""
    out = side * width / 2; p, n = [], []; ring = [(math.sin(t) * radius, math.cos(t) * radius) for t in np.linspace(0, 2 * math.pi, sides + 1)]
    for (y0, z0), (y1, z1) in zip(ring, ring[1:]):
        p += [[(out, y0, z0), (out, y1, z1), (-out, y1, z1)], [(out, y0, z0), (-out, y1, z1), (-out, y0, z0)]]; a, b = (0, y0 / radius, z0 / radius), (0, y1 / radius, z1 / radius); n += [[a, b, b], [a, b, a]]
    for i in range(1, sides - 1): p.append([(out, *ring[0]), (out, *ring[i]), (out, *ring[i + 1])]); n.append([(side, 0, 0)] * 3)
    p, n = np.array(p, float), np.array(n, float); g = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]); f = (g * n.sum(1)).sum(1) < 0; p[f] = p[f][:, ::-1]; n[f] = n[f][:, ::-1]; return p, n


def colours(s, mask, c, hood, box_at=None):
    """vertex colours, see the top of the file"""
    out = np.zeros(s.p.shape[:2] + (4,), np.float32); out[..., 3] = 1; u = s.uv.mean(1); k = (np.clip((1 - u[:, 1]) * SIZE, 0, SIZE - 1).astype(int), np.clip(u[:, 0] * SIZE, 0, SIZE - 1).astype(int))
    paint = (s.cls == BODY) & (mask[k] > .4)
    if box_at is not None: paint &= s.p[..., 2].mean(1) > box_at      # the load box of a truck stays white
    out[paint, :, 0] = 1; out[s.cls == GLASS, :, 1] = 1; lamp = s.cls == LAMP; ahead = s.p[..., 2].mean(1) > 0; out[lamp & ahead, :, 3] = .5; out[lamp & ~ahead, :, 3] = .25; out[s.cls == PIPE, :, 2] = 1
    if hood:
        z0, z1, w, y0 = hood; z, x = s.p[..., 2], s.p[..., 0]; b = np.clip((z - z0) / .25, 0, 1) * np.clip((z1 - z) / .3, 0, 1) * np.clip((w - np.abs(x)) / .3, 0, 1) * (s.p[..., 1] > y0) * np.clip(s.n[..., 1] * 1.6, .35, 1); out[..., 2] = np.maximum(out[..., 2], .62 * b * (s.cls == BODY)[:, None])
    return out


def write(name, meshes):
    """raw file for pack.mjs"""
    head, data, at = {'meshes': []}, [], 0
    for m, (p, n, uv, col) in meshes.items():
        uv = uv * (1, -1) + (0, 1)                                # glTF counts from the top
        rows = np.concatenate([p.reshape(-1, 3), n.reshape(-1, 3), uv.reshape(-1, 2), col.reshape(-1, 4)], 1).astype(np.float32); key = np.round(rows * np.array([4e3] * 3 + [40] * 3 + [8e3] * 2 + [50] * 4)).astype(np.int64)
        _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); v = rows[first]; a = {}
        for k, (i, j) in dict(POSITION=(0, 3), NORMAL=(3, 6), TEXCOORD_0=(6, 8), COLOR_0=(8, 12)).items(): b = v[:, i:j].tobytes(); a[k] = [at, j - i]; data.append(b); at += len(b)
        b = inv.reshape(-1).astype(np.uint32).tobytes(); head['meshes'].append(dict(name=m, vertices=len(v), triangles=len(p), attributes=a, index=at)); data.append(b); at += len(b)
    raw = f'{CACHE}/raw'; os.makedirs(raw, exist_ok=True); json.dump(head, open(f'{raw}/{name}.json', 'w')); open(f'{raw}/{name}.bin', 'wb').write(b''.join(data))
    print(subprocess.run(['node', f'{HERE}/pack.mjs', f'{raw}/{name}.json', f'{OUT}/{name}.glb'], capture_output=True, text=True, check=True, cwd=ROOT).stdout.strip())


def make(name, c):
    soup, wheels, mats = read(c); groups = wheel_groups(wheels) if len(wheels.p) else []; assert len(groups) >= 2, f'{name}: {len(groups)} wheels'
    dims = [float(np.ptp(soup.p[..., k])) for k in range(3)]; glass = soup.p[soup.cls == GLASS].reshape(-1, 3); print(name, 'size', np.round(dims, 2), 'triangles', len(soup.p), '+', len(wheels.p), 'wheels', [(np.round(g['at'], 2).tolist(), round(g['radius'], 3)) for g in groups])
    if name != 'scooter':
        body = BVHTree.FromPolygons(to_blender(soup.p).reshape(-1, 3).tolist(), np.arange(len(soup.p) * 3).reshape(-1, 3).tolist())
        for front, y in ((True, .46), (False, .52 if c['kind'] in ('van', 'truck', 'bus', 'pickup') else .78)):
            z = [surface(body, None, x, h, front) for x in (-.2, 0, .2) for h in (y - .05, y + .05)]; z = [v for v in z if v is not None]
            if z: e = 1 if front else -1; z = max(z, key=lambda v: v * e) + e * .012; p, n = box((-.26, y - .056, z - .008), (.26, y + .056, z + .008)); soup_add(soup, p, n, 'plate', PLATE)
        back = soup.p[..., 2].min(); p, n = tube((-.48, .27, back + .3), (-.48, .26, back - .015), .032); soup_add(soup, p, n, 'pipe', PIPE)
    roof = None
    if name not in ('scooter', 'bus'):
        body = BVHTree.FromPolygons(to_blender(soup.p).reshape(-1, 3).tolist(), np.arange(len(soup.p) * 3).reshape(-1, 3).tolist())
        down = lambda x, z: (lambda h: None if h[0] is None else np.array([h[0].x, h[0].z, -h[0].y]))(body.ray_cast(Vector((x, -z, 6)), Vector((0, 0, -1))))
        pane = soup.p[(soup.cls == GLASS) & (soup.n[..., 2].mean(1) > .25)].reshape(-1, 3); foot, head = pane[:, 2].max(), pane[pane[:, 1] >= np.percentile(pane[:, 1], 97)][:, 2].mean()
        for x0, x1 in ((.62, .1), (-.02, -.54)):                  # lying on the foot of the windscreen
            line = [down(x0 + (x1 - x0) * t, foot - (.05 + .13 * t) * (1 if c['kind'] not in ('van', 'truck') else .5)) for t in np.linspace(0, 1, 5)]
            for a, b in zip(line, line[1:]):
                if a is not None and b is not None and abs(a[1] - b[1]) < .12: p, n = tube(a + (0, .014, .004), b + (0, .014, .004), .011, 4); soup_add(soup, p, n, 'wiper', PIPE + 2)
        rear = soup.p[(soup.cls == GLASS) & (soup.n[..., 2].mean(1) < -.2)].reshape(-1, 3); top = soup.p[np.abs(soup.p[..., 0]).max(1) < .3][..., 1].max()
        if c['kind'] in ('hatchback', 'sedan', 'suv', 'taxi') and len(rear): back = rear[rear[:, 1] >= np.percentile(rear[:, 1], 95)][:, 2].mean(); roof = [round(float(back) + .22, 2), round(float(head) - .12, 2), .46, round(float(top) - .16, 2)]
        if roof and roof[1] - roof[0] < .5: roof = None
        if c['kind'] in ('hatchback', 'sedan', 'suv') and roof:
            q = down(0, roof[0] - .1)
            if q is not None: z = q[2]; y = q[1]; f = np.array([[(-.022, y - .01, z + .09), (.022, y - .01, z + .09), (0, y + .062, z - .07)], [(.022, y - .01, z + .09), (.018, y - .01, z - .085), (0, y + .062, z - .07)], [(-.018, y - .01, z - .085), (-.022, y - .01, z + .09), (0, y + .062, z - .07)], [(.018, y - .01, z - .085), (-.018, y - .01, z - .085), (0, y + .062, z - .07)]]); g = np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]); g /= np.linalg.norm(g, axis=1, keepdims=True); soup_add(soup, f, np.repeat(g[:, None], 3, 1), 'fin', PIPE + 2)
    if c.get('sign'):
        top = soup.p[np.abs(soup.p[..., 0]).max(1) < .3][..., 1].max(); z = -.2; p, n = box((-.2, top - .03, z - .06), (.2, top + .02, z + .06)); soup_add(soup, p, n, 'fin', PIPE + 2)
        for y0, y1, w0, w1, d0, d1 in ((.02, .13, .27, .25, .085, .06), (.13, .15, .25, .2, .06, .03)):     # narrower upwards, rounded on top
            p, n = box((-1, 0, -1), (1, 1, 1)); v = p[..., 1:2]; p = np.concatenate([p[..., :1] * (w0 + (w1 - w0) * v), top + y0 + (y1 - y0) * v, z + p[..., 2:] * (d0 + (d1 - d0) * v)], 2); soup_add(soup, p, n, 'sign', SIGN)
    # one wheel of every axle goes into the picture, standing in its place so that it gets its shade
    axles = {}
    for g in groups: axles.setdefault(round(g['at'][2], 1), g) if g['side'] > 0 else None
    models = list(axles.values()); same = len(models) == 2 and abs(models[0]['radius'] - models[1]['radius']) < .02 and abs(models[0]['width'] - models[1]['width']) < .04
    if same: models = models[-1:]
    every = Soup(); every.names = soup.names + [n for n in wheels.names if n not in soup.names]; take = np.zeros(len(wheels.p), bool)
    for i, g in enumerate(models): take |= g['pick']
    wm = np.array([every.names.index(n) for n in wheels.names])[wheels.mat]; every.p, every.n, every.uv, every.mat, every.cls = (np.concatenate(a) for a in ((soup.p, wheels.p), (soup.n, wheels.n), (soup.uv, wheels.uv), (soup.mat, wm), (soup.cls, wheels.cls)))
    solid = BVHTree.FromPolygons(to_blender(every.p).reshape(-1, 3).tolist(), np.arange(len(every.p) * 3).reshape(-1, 3).tolist()); n = len(soup.p); keep = np.zeros(len(every.p), bool); keep[:n] = visible(soup, solid)
    # wheels turn: keep their whole outer half, wherever it stands now
    for g in models:
        q = Soup(); q.p, q.n = wheels.p[g['pick']], wheels.n[g['pick']]; tree = BVHTree.FromPolygons(to_blender(q.p).reshape(-1, 3).tolist(), np.arange(len(q.p) * 3).reshape(-1, 3).tolist()); f = np.cross(q.p[:, 1] - q.p[:, 0], q.p[:, 2] - q.p[:, 0]); f /= np.maximum(np.linalg.norm(f, axis=1, keepdims=True), 1e-12); ok = np.zeros(len(q.p), bool)
        for i in range(len(q.p)):
            m = q.p[i].mean(0) + f[i] * .003
            for a in np.linspace(0, 2 * math.pi, 13)[:-1]:
                for o in (.35, 1.2, 4.):
                    d = np.array([o * g['side'], math.sin(a), math.cos(a)]); d /= np.linalg.norm(d)
                    if d @ f[i] > .05 and tree.ray_cast(Vector(to_blender(m)), Vector(to_blender(d)))[0] is None: ok[i] = True
        keep[n + np.flatnonzero(g['pick'])[ok]] = True
    # ---- the picture
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.use_denoising = False; sc.world = bpy.data.worlds.new('w'); sc.world.use_nodes = True; sc.world.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1); sc.world.light_settings.distance = .8
    o = mesh_of('car', every, keep); 
    for m in every.names: o.data.materials.append(bpy.data.materials.new(m))
    o.data.uv_layers.new(name='atlas'); o.data.uv_layers.active = o.data.uv_layers['atlas']; o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=.0025, correct_aspect=False, scale_to_bounds=False); bpy.ops.uv.average_islands_scale(); bpy.ops.uv.pack_islands(rotate=True, margin=.0025, shape_method='CONCAVE'); bpy.ops.object.mode_set(mode='OBJECT')
    fine = soup_of(o, every.names)
    plain = {'plate': (.78, .55, .03), 'pipe': (.12, .11, .1), 'sign': (.85, .62, .03), 'seat': (.22, .21, .19), 'rest': (.17, .165, .15), 'dash': (.045, .045, .048), 'floor': (.03, .03, .03), 'wiper': (.012, .012, .012), 'fin': (.03, .03, .032)}
    ready = prepare(mats, [m for m in every.names if m not in plain], c); ready.update({k: (np.ones((4, 4, 3), np.float32) * np.array(v, np.float32), np.zeros((4, 4), np.float32)) for k, v in plain.items()})
    target = bpy.data.images.new('t', SIZE, SIZE, float_buffer=True, is_data=True); pics = {m: picture(m, ready[m][0]) for m in ready}; masks = {m: picture(m + ' mask', ready[m][1]) for m in ready}
    colour = bake(o, [pics[m] for m in every.names], 'EMIT', target); mask = bake(o, [masks[m] for m in every.names], 'EMIT', target)[..., 0]
    is_glass = [1. if any((every.cls == GLASS) & (every.mat == i)) else 0. for i in range(len(every.names))]; ones = [picture(f'g{i}', np.full((2, 2, 3), v)) for i, v in enumerate(is_glass)]; window = bake(o, ones, 'EMIT', target)[..., :1]
    rest = mesh_of('rest', every, ~keep); rest.data.materials.append(bpy.data.materials.new('r')); rest.data.polygons.foreach_set('material_index', np.zeros(len(rest.data.polygons), np.int32)); bpy.ops.mesh.primitive_plane_add(size=60); ground = bpy.context.object
    shade = bake(o, None, 'AO', target).mean(2, keepdims=True)
    if any(is_glass) and name != 'scooter': look_through(colour, fine, inside(soup, c), plain)
    final = colour * np.where(window > .5, 1, .22 + .78 * shade); Image.fromarray((np.clip(srgb(final), 0, 1) * 255 + .5).astype(np.uint8)).save(f'{OUT}/{name}.webp.tmp', 'WEBP', quality=80, method=6); os.replace(f'{OUT}/{name}.webp.tmp', f'{OUT}/{name}.webp')
    # ---- levels
    names = every.names; is_wheel = fine.cls == WHEEL; hood = None
    if name not in ('scooter', 'bus') and c['kind'] != 'truck': g = glass[glass[:, 2] > glass[:, 2].max() - .5]; hood = (g[:, 2].max() - .05, soup.p[..., 2].max(), .8, .5)
    if c.get('rear_engine'): hood = (soup.p[..., 2].min() - .3, soup.p[..., 2].min() + 1.6, 1.3, .4)
    if c['kind'] == 'truck': hood = (glass[:, 2].max() - .3, soup.p[..., 2].max() + .4, 1.0, .3)
    box_at = float(glass[:, 2].min()) - .25 if c['kind'] == 'truck' else None
    meshes, wheel_tris = {}, [int(is_wheel.sum() / len(models)), 90, 28, 0]; count = len(groups); extra = [min(w, 360) for w in wheel_tris]
    for level, limit in enumerate(LEVELS):
        b = mesh_of(f'b{level}', fine, ~is_wheel, fine.uv); reduce(b, max(60, limit - count * extra[level])); s = soup_of(b, names)
        if level: s = nearest(s, sub(fine, ~is_wheel))
        meshes[f'lod{level}'] = (s.p, s.n, s.uv, colours(s, mask, c, hood, box_at)); bpy.data.objects.remove(b)
    listed = []
    for i, g in enumerate(models):
        near = is_wheel & (np.abs(fine.p.mean(1) - g['at'])[:, 2] < g['radius'] * 1.2); label = 'wheel' if i == 0 else f'wheel_{i}'; w = sub(fine, near); w.p = w.p - g['at']
        for level in range(3):
            if level < 2: b = mesh_of('w', w, None, w.uv); reduce(b, extra[level]); s = soup_of(b, names); bpy.data.objects.remove(b); s = nearest(s, w) if level else s
            else:
                p, n = disc(g['radius'], g['width'], g['side']); s = Soup(); s.p, s.n = p, n; s.cls = np.full(len(p), WHEEL); s.uv = coordinates(p, w)
            meshes[label + ('' if level == 0 else str(level))] = (s.p, s.n, s.uv, np.tile(np.array([0, 0, 0, 1.]), s.p.shape[:2] + (1,)))
        g['mesh'] = label
    for g in groups: m = models[0] if same or len(models) == 1 else min(models, key=lambda m: abs(m['at'][2] - g['at'][2])); front = g['at'][2] > 0; listed.append(dict(mesh=m['mesh'], x=round(float(g['at'][0]), 3), y=round(float(g['at'][1]), 3), z=round(float(g['at'][2]), 3), radius=round(g['radius'], 3), steer=bool(front)))
    write(name, meshes)
    wide = np.percentile(np.abs(soup.p[(soup.cls == BODY) & (soup.p[..., 1].mean(1) < .75)][..., 0]), 99.5) * 2 if name != 'scooter' else dims[0]
    return dict(kind=c['kind'], file=f'vehicles/{name}.glb', picture=f'vehicles/{name}.webp', length=round(dims[2], 3), width=round(float(wide), 3), height=round(float(soup.p[..., 1].max()), 3), wheels=listed, places=places(c, soup, glass), **({'roof': roof} if roof else {}), triangles=[len(meshes[f'lod{i}'][0]) + count * [extra[0], extra[1], 28, 0][i] for i in range(4)])


def soup_add(s, p, n, name, cls):
    if name not in s.names: s.names.append(name)
    s.p, s.n = np.concatenate([s.p, p]), np.concatenate([s.n, n]); s.uv = np.concatenate([s.uv, np.zeros(p.shape[:2] + (2,))]); s.mat = np.concatenate([s.mat, np.full(len(p), s.names.index(name))]); s.cls = np.concatenate([s.cls, np.full(len(p), cls)])


def sub(s, keep): o = Soup(); o.p, o.n, o.uv, o.mat, o.cls, o.names = s.p[keep], s.n[keep], s.uv[keep], s.mat[keep], s.cls[keep], s.names; return o


def coordinates(p, high):
    """picture coordinates for new corners: those of the nearest place on the finest level, all three of a triangle from the same island"""
    tree = BVHTree.FromPolygons(high.p.reshape(-1, 3).tolist(), np.arange(len(high.p) * 3).reshape(-1, 3).tolist()); out = np.zeros(p.shape[:2] + (2,))
    for i in range(len(p)):
        _, _, j, _ = tree.find_nearest(Vector(p[i].mean(0))); a, b, c = high.p[j]; T = np.array([b - a, c - a]).T
        for k in range(3): w = np.linalg.lstsq(T, p[i, k] - a, rcond=None)[0]; out[i, k] = np.clip(np.array([1 - w.sum(), w[0], w[1]]) @ high.uv[j], 0, 1)
    return out


def places(c, soup, glass):
    """seats, the bed, and windows to lean out of: the origin of a window is the middle of its sill, heading outwards"""
    if c['kind'] == 'scooter': return [dict(kind='seat', x=0, y=.35, z=-.2, heading=0)]
    front = glass[:, 2].max(); belt = float(np.percentile(glass[:, 1], 8)); z = front - 1.15; out = [dict(kind='seat', x=x, y=round(belt - .55, 2), z=round(float(z), 2), heading=0) for x in (.37, -.37)]
    if c['kind'] in ('sedan', 'suv', 'taxi', 'hatchback', 'pickup'): out += [dict(kind='seat', x=x, y=round(belt - .55, 2), z=round(float(z - .86), 2), heading=0) for x in (.4, -.4)]
    if c['kind'] in ('sedan', 'suv'):
        side = soup.p[(soup.cls == GLASS) & (np.abs(soup.n[..., 0]).mean(1) > .6)].reshape(-1, 3); side = side[(side[:, 2] < z - .3) & (side[:, 2] > z - 1.35)]
        y, zz = float(np.percentile(side[:, 1], 5)), float((side[:, 2].min() + side[:, 2].max()) / 2); x = float(np.abs(side[side[:, 1] < y + .08][:, 0]).max()); out += [dict(kind='window', x=round(s * x, 2), y=round(y, 2), z=round(zz, 2), heading=round(s * math.pi / 2, 4)) for s in (-1, 1)]
    if c['kind'] == 'pickup':
        flat = soup.p[(soup.n[..., 1].mean(1) > .9) & (soup.p[..., 2].mean(1) < glass[:, 2].min() - .3) & (np.abs(soup.p[..., 0]).mean(1) < .5)]; floor = float(np.median(flat[..., 1])) if len(flat) else .75; a, b = float(glass[:, 2].min()) - .15, float(soup.p[..., 2].min()) + .1
        out += [dict(kind='bed', x=-.38, y=round(floor, 2), z=round(a + (b - a) * .3, 2), heading=-.5), dict(kind='bed', x=.38, y=round(floor, 2), z=round(a + (b - a) * .68, 2), heading=.6)]
    return out


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True); args = sys.argv[1:]
    if len(args) != 1:                                            # each in its own process: Blender does not give memory back
        jobs, names = [], args or list(CARS)
        while names or jobs:
            while names and len(jobs) < 4: jobs.append((names[0], subprocess.Popen([sys.executable, '-I', __file__, names[0]], stdout=open(f'{CACHE}/car_{names.pop(0)}.log', 'w'), stderr=subprocess.STDOUT)))
            n, p = jobs.pop(0); code = p.wait(); log = open(f'{CACHE}/car_{n}.log').read(); print(n, 'ok' if code == 0 else 'FAILED\n' + log[-1500:], *[l for l in log.splitlines() if l.startswith(n)], sep='\n  ', flush=True)
        kinds = {}
        for n, c in CARS.items():
            f = f'{CACHE}/car_{n}.json'
            if not os.path.exists(f): continue
            d = json.load(open(f)); k = d.pop('kind')
            if k in kinds: kinds[k].setdefault('variants', []).append(d)
            else: kinds[k] = d
        strict(f'{OUT}/vehicles.json', {'kinds': kinds}); print('vehicles.json', list(kinds), round(sum(os.path.getsize(f'{OUT}/{f}') for f in os.listdir(OUT)) / 1e6, 2), 'MB')
    else: strict(f'{CACHE}/car_{args[0]}.json', make(args[0], CARS[args[0]]))
