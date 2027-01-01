"""Packs what the page needs of the finished map: centre.bin (all inside 680 m) and ring.bin (the rest, comes later).

    .venv/bin/python pack.py [FOLDER]        # reads city.json and ground.bin there, writes centre.bin and ring.bin beside them

src/world/read.ts reads them. What gzip likes: whole numbers, differences instead of values, all first bytes, then all second
bytes, and things that lie close together one after the other. The ground itself is not in them: the drawing makes its own files from
the full map at home, and the simulation gets a map of what lies where instead of triangles.
"""
import collections
import gzip
import json
import math
import pathlib
import sys

import numpy as np

from geo import HERE, NEAR

LAYERS = ['asphalt', 'parking', 'pavement', 'plaza', 'path', 'grass', 'soil', 'sand', 'court', 'playground', 'water']
KINDS = ['tower', 'slab', 'villa', 'public', 'commercial', 'industrial', 'kiosk']
ROOFS = ['flat', 'tiled']
WAYS = ['lane', 'turn', 'roundabout']
AREAS = ['park', 'plaza', 'beach', 'playground', 'court', 'schoolyard', 'parking', 'market']
FLOOR = {'commercial': 420, 'public': 370, 'industrial': 550, 'kiosk': 300}
TURN = 2 * math.pi


class Columns:
    """Named rows of whole numbers in one file: a head of JSON, then the bytes."""

    def __init__(self):
        self.head, self.rows, self.data = {}, [], []

    def add(self, name: str, values, order: int = 0) -> None:
        """order: 0 the values, 1 their differences, 2 the differences of the differences."""
        v = np.asarray(values, dtype=np.int64).ravel()
        for _ in range(order):
            v = np.diff(v, prepend=0)
        sign = bool(len(v) and v.min() < 0)
        if sign:
            v = (v << 1) ^ (v >> 63)
        top = int(v.max()) if len(v) else 0
        size = 1 if top < 1 << 8 else 2 if top < 1 << 16 else 3 if top < 1 << 24 else 4
        self.rows.append([name, len(v), size, order, int(sign)])
        self.data += [((v >> (8 * k)) & 255).astype(np.uint8).tobytes() for k in range(size)]

    def best(self, name: str, values, orders=(0, 1, 2)) -> None:
        """The order that packs best."""
        trial = []
        for o in orders:
            c = Columns()
            c.add(name, values, o)
            trial.append((len(gzip.compress(b''.join(c.data), 6)), o))
        self.add(name, values, min(trial)[1])

    def bytes(self) -> bytes:
        head = json.dumps({**self.head, 'columns': self.rows}, separators=(',', ':'), ensure_ascii=True).encode()
        head += b' ' * (-(8 + len(head)) % 4)
        return b'PID2' + len(head).to_bytes(4, 'little') + head + b''.join(self.data)


cm = lambda v: np.rint(np.asarray(v, float) * 100).astype(np.int64)
steps = lambda angle, n: np.rint(np.asarray(angle, float) / TURN * n).astype(np.int64) % n


def curve_order(x, z, cell: float) -> np.ndarray:
    """An order in which neighbours on the ground follow each other (Hilbert's curve)."""
    n = 1 << 12
    a = np.clip(((np.asarray(x) + 20000) / cell).astype(np.int64), 0, None) % n
    b = np.clip(((np.asarray(z) + 20000) / cell).astype(np.int64), 0, None) % n
    d, s = np.zeros(len(a), np.int64), n // 2
    while s:
        rx, ry = ((a & s) > 0).astype(np.int64), ((b & s) > 0).astype(np.int64)
        d += s * s * ((3 * rx) ^ ry)
        flip = ry == 0
        a2, b2 = np.where(flip & (rx == 1), s - 1 - (a & (s - 1)), a & (s - 1)), np.where(flip & (rx == 1), s - 1 - (b & (s - 1)), b & (s - 1))
        a, b = np.where(flip, b2, a2), np.where(flip, a2, b2)
        s //= 2
    return np.argsort(d, kind='stable')


# ------------------------------------------------------------------------------------------------ the city in columns

def lines(c: Columns, name: str, shapes: list, scale: float = 100, order: int = 1) -> None:
    """Many lines or outlines: how many corners each, then all x, all z."""
    c.add(f'{name}.n', [len(p) // 2 for p in shapes])
    flat = np.rint(np.array([v for p in shapes for v in p], float) * scale).astype(np.int64).reshape(-1, 2)
    c.best(f'{name}.x', flat[:, 0], (1, 2))
    c.best(f'{name}.z', flat[:, 1], (1, 2))


def houses(c: Columns, some: list, fine: bool) -> None:
    lines(c, 'house', [b['p'] for b in some], 100 if fine else 10)
    c.add('house.floors', [b['floors'] for b in some])
    c.add('house.kind', [KINDS.index(b['kind']) for b in some])
    usual = [b['floors'] * FLOOR.get(b['kind'], 305) + (0 if b['kind'] == 'kiosk' else 100) for b in some]
    high = np.array([b['h'] for b in some])
    c.add('house.h', cm(high) - usual if fine else np.rint(high * 10).astype(np.int64) - (np.array(usual) + 5) // 10)
    c.add('house.look', [b['colour'] * 2 + ROOFS.index(b['roof']) for b in some])
    c.add('house.seed', np.rint(np.array([b['seed'] for b in some]) * (10000 if fine else 100)).astype(np.int64))


def trees(c: Columns, some: list, fine: bool) -> None:
    t, unit = np.array(some, float), 100 if fine else 10
    assert (np.diff(t[:, 2]) >= 0).all()
    c.add('tree.of', np.bincount(t[:, 2].astype(int), minlength=8))
    c.add('tree.x', np.rint(t[:, 0] * unit), 1)
    c.add('tree.z', np.rint(t[:, 1] * unit), 1)
    c.add('tree.scale', np.rint(t[:, 3] * 40))
    c.add('tree.turn', steps(t[:, 4], 64))
    r, g, b = (t[:, 5].astype(int) >> 8 * k + 3 & 31 for k in (2, 1, 0))       # red and blue as distance from green: small numbers
    c.add('tree.green', g)
    c.add('tree.red', r - g)
    c.add('tree.blue', b - g)


def props(c: Columns, some: list, names: list, fine: bool) -> None:
    t, unit = np.array([(names.index(p[0]), *p[1:4]) for p in some], float), 100 if fine else 10
    assert (np.diff(t[:, 0]) >= 0).all()
    c.add('prop.of', np.bincount(t[:, 0].astype(int), minlength=len(names)))
    c.add('prop.x', np.rint(t[:, 1] * unit), 1)
    c.add('prop.z', np.rint(t[:, 2] * unit), 1)
    c.add('prop.heading', steps(t[:, 3], 1024))
    c.add('prop.high', [i for i, p in enumerate(some) if len(p) > 4], 1)       # the few that do not stand on the ground
    c.add('prop.y', [round(p[4] * 100) for p in some if len(p) > 4])


def bays(c: Columns, some: list, fine: bool) -> None:
    t, unit = np.array(some, float), 100 if fine else 10
    c.best('bay.x', np.rint(t[:, 0] * unit))
    c.best('bay.z', np.rint(t[:, 1] * unit))
    c.best('bay.heading', steps(t[:, 2], 1024))


def sources(all_: list) -> dict[int, int]:
    """Which ways lead through junctions, and from which street: streets and ways through junctions take turns."""
    street, todo = {i: True for i, l in enumerate(all_) if l['kind'] == 'lane'}, [i for i, l in enumerate(all_) if l['kind'] == 'lane']
    source = {}
    while todo:
        i = todo.pop()
        for k in all_[i]['next']:
            if street[i]:
                source[k] = i
            if k not in street:
                street[k] = not street[i]
                todo.append(k)
    return source


def split_lanes(all_: list) -> tuple[list[int], int]:
    """The order of the ways, and how many belong to the centre: every street that touches it, whole, and the ways through junctions between
    those; streets before the ways through junctions, and these by the street they come from."""
    source = sources(all_)
    touches = lambda l: any(max(abs(x), abs(z)) <= NEAR for x, z in zip(l['p'][::2], l['p'][1::2]))
    plain = [i for i in range(len(all_)) if i not in source]
    home = {i for i in plain if touches(all_[i])}
    through = {i for i in source if source[i] in home and all_[i]['next'][0] in home}
    plain = [plain[i] for i in curve_order([all_[i]['p'][0] for i in plain], [all_[i]['p'][1] for i in plain], 25.0)]
    rank = {i: n for n, i in enumerate(plain)}
    by_street = lambda some: sorted(some, key=lambda i: (rank[source[i]], rank[all_[i]['next'][0]]))
    inner = [i for i in plain if i in home] + by_street(through)
    return inner + [i for i in plain if i not in home] + by_street(set(source) - through), len(inner)


def lanes(c: Columns, all_: list, start: int, end: int) -> None:
    source, mine = sources(all_), all_[start:end]
    lines(c, 'lane', [l['p'] for l in mine])
    c.add('lane.kind', [WAYS.index(l['kind']) for l in mine])
    c.add('lane.width', cm([l['width'] for l in mine]), 1)
    c.add('lane.speed', np.rint([l['speed'] * 10 for l in mine]), 1)
    # a way through a junction knows where it comes from (number + 1, 0 for a street) and where it leads
    c.add('lane.from', [source.get(i, -1) + 1 for i in range(start, end)], 1)
    c.add('lane.to', [all_[i]['next'][0] if i in source else 0 for i in range(start, end)], 1)
    p = np.array([(i, k) for i, l in enumerate(all_) for k in l.get('yield', []) if start <= max(i, k) < end], np.int64).reshape(-1, 2)
    c.add('yield.who', p[:, 0], 1)
    c.add('yield.whom', p[:, 1] - p[:, 0], 1)


def walks(c: Columns, nodes: list, edges: list, first: int) -> None:
    """Ways on foot as chains: where an edge goes on from the end of the one before, it needs no words. `first`: the number of nodes[0]."""
    c.best('walk.x', cm([n[0] for n in nodes]))
    c.best('walk.z', cm([n[1] for n in nodes]))
    top, long, words, last = first, [], [], None
    for a, b, _ in edges:
        if a != last:
            long.append(0)
        for n in (b,) if a == last else (a, b):
            # the next new one, or one already known, counted back from there
            words.append(0 if n == top else top - n)
            top += n == top
        long[-1] += 1
        last = b
    assert top == first + len(nodes) and min(words) >= 0
    c.add('walk.n', long)
    c.add('walk.at', words)
    c.add('walk.kind', [k for _, _, k in edges])


# ------------------------------------------------------------------------------------------------ one order for everybody

def row_order(some: list) -> list[int]:
    """Bays: from each to its nearest neighbour, best of all one that stands the same way."""
    t, left, order, at = np.array(some, float), set(range(len(some))), [], 0
    grid = collections.defaultdict(list)
    for i, (x, z, _) in enumerate(t):
        grid[int(x // 7), int(z // 7)].append(i)
    while left:
        order.append(at)
        left.discard(at)
        x, z, h = t[at]
        near = [j for a in (-1, 0, 1) for b in (-1, 0, 1) for j in grid[int(x // 7) + a, int(z // 7) + b] if j in left]
        if near:
            at = min(near, key=lambda j: (math.hypot(t[j, 0] - x, t[j, 1] - z) + 3 * abs(math.sin(t[j, 2] - h)), j))
        elif left:
            rest = np.array(sorted(left))
            at = int(rest[np.argmin(np.hypot(t[rest, 0] - x, t[rest, 1] - z))])
    return order


def chains(count: int, edges: list, first: int = 0) -> tuple[list[int], list]:
    """The nodes from `first` on in the order in which chains of edges meet them, and the edges chain by chain."""
    links = collections.defaultdict(list)
    for e, (a, b, _) in enumerate(edges):
        links[a].append(e)
        links[b].append(e)
    used, order, seen, out = set(), [], set(), []
    for s in sorted(links, key=lambda n: (len(links[n]) == 2, n)):
        for e in links[s]:
            at = s
            while e is not None and e not in used:
                used.add(e)
                a, b, k = edges[e]
                to = b if a == at else a
                out.append((at, to, k))
                for n in (at, to):
                    if n >= first and n not in seen:
                        seen.add(n)
                        order.append(n)
                at = to
                e = next((q for q in links[at] if q not in used), None)
    assert len(order) == count
    return order, out


def arrange(city: dict, around: tuple[list, list] = ([], [])) -> dict:
    """First what belongs to the centre, then the rest, and neighbours one after the other: so house, lane and node numbers are the same
    in the full map and in the packed files, and the packed files are small. `around`: ways on foot outside, numbered after the inner ones."""
    far = lambda x, z: max(abs(x), abs(z)) > NEAR
    c, count = dict(city), {'buildings': sum(b['near'] for b in city['buildings'])}
    names = sorted({p[0] for p in city['props']})
    for key, i, kind in (('trees', 0, lambda t: t[2]), ('props', 1, lambda p: names.index(p[0])), ('parking', 0, None)):
        out = []
        for outside in (False, True):
            some = [q for q in city[key] if far(q[i], q[i + 1]) == outside]
            if kind is None:        # places for cars keep their classes, the most important first; the class itself is not written. Class 10: buses
                parts = [(k, [q[:3] for q in some if q[3] == k]) for k in sorted({q[3] for q in some})]
                some = [part[n] + [1] * (k == 10) for k, part in parts for n in row_order(part)]
            else:
                some = [some[n] for n in curve_order([q[i] for q in some], [q[i + 1] for q in some], 12.0)]
                some.sort(key=kind)
            out += some
            if not outside:
                count[key] = len(some)
        c[key] = out
    order, count['lanes'] = split_lanes(city['lanes'])
    new = {old: n for n, old in enumerate(order)}
    c['lanes'] = [{**l, 'next': sorted(new[k] for k in l['next']), **({'yield': sorted(new[k] for k in l['yield'])} if l.get('yield') else {})}
                  for l in (city['lanes'][i] for i in order)]
    nodes, edges = city['walks']['nodes'], city['walks']['edges']
    order, inner = chains(len(nodes), edges)
    new = {old: n for n, old in enumerate(order)}
    out = [nodes[i] for i in order]
    count['nodes'], count['edges'] = len(nodes), len(edges)
    edges = [[new[a], new[b], k] for a, b, k in inner]
    if around[0]:
        n = len(nodes)
        more = [(new.get(a, a), new.get(b, b), k) for a, b, k in around[1]]
        order, ring = chains(len(around[0]), more, n)
        new = {old: n + i for i, old in enumerate(order)}
        out += [around[0][i - n] for i in order]
        edges += [[new.get(a, a), new.get(b, b), k] for a, b, k in ring]
    c['walks'] = {'nodes': out, 'edges': edges}
    c['centre'] = count
    return c


# ------------------------------------------------------------------------------------------------ sea and lakes, and what lies where

class Triangles:
    """The ground of the full map, layer by layer: (triangle, corner, (x, y, z)) in metres."""

    def __init__(self, city: dict, blob: bytes):
        self.of, self.water = {}, []
        for g in city['ground']:
            v = np.frombuffer(blob, np.float32, g['vertices'] * 3, g['vertexByte']).reshape(-1, 3).astype(float)
            t = np.frombuffer(blob, np.uint32, g['indices'], g['indexByte']).reshape(-1, 3).astype(np.int64)
            self.of.setdefault(g['layer'], []).append(v[t])
            if g['layer'] == 'water':
                self.water.append((v, t))
        self.of = {k: np.concatenate(v) for k, v in self.of.items()}


def surface(c: Columns, name: str, v: np.ndarray, t: np.ndarray) -> None:
    """A small flat mesh: corners in decimetres, triangles by how far back their corners lie."""
    c.add(f'{name}.x', np.rint(v[:, 0] * 10), 1)
    c.add(f'{name}.z', np.rint(v[:, 2] * 10), 1)
    top, words = 0, []  # 0 is a new corner, 1 the newest one again, 2 the one before it
    for i in map(int, t.ravel()):
        words.append(top - i)
        top = max(top, i + 1)
    c.add(f'{name}.back', words)
    c.head[name] = round(float(np.median(v[:, 1])), 3)
    assert top == len(v) and min(words) >= 0


def borders(c: Columns, kinds: np.ndarray) -> None:
    """The borders between two kinds of ground as chains from row to row: where a chain begins, what the number changes by there
    (exclusive or), and how far it moves with every row, -3 to 3 cells. Summed along the rows it gives the map again."""
    n = len(kinds)
    step = kinds ^ np.hstack([np.full((n, 1), 15, np.uint8), kinds[:, :-1]])
    rows, cols = np.nonzero(step)
    what = step[rows, cols]
    first = np.searchsorted(rows, np.arange(n + 1))
    chains, open_ = [], {}
    for r in range(n):
        here = {}
        for i in range(first[r], first[r + 1]):
            x, k = int(cols[i]), int(what[i])
            for d in (0, 1, -1, 2, -2, 3, -3):
                chain = open_.pop((x - d, k), None)
                if chain is not None:
                    chain[3].append(d + 3)
                    break
            else:
                chain = [r, x, k, []]
                chains.append(chain)
            here[x, k] = chain
        open_ = here
    c.add('sheet.row', [q[0] for q in chains], 1)
    c.add('sheet.col', [q[1] for q in chains])
    c.add('sheet.what', [q[2] for q in chains])
    c.add('sheet.long', [len(q[3]) for q in chains])
    c.add('sheet.move', [d for q in chains for d in q[3]])


def raster(ground: Triangles, half: float, cell: float) -> np.ndarray:
    """The map of the layers, one number of LAYERS for each cell, row by row from north to south: a cell belongs to the triangle that holds its middle."""
    n = math.ceil(half * 2 / cell)
    kinds = np.full((n, n), 15, np.uint8)
    for k, name in enumerate(LAYERS):
        t = ground.of[name][:, :, [0, 2]]
        size = (t[:, 1, 0] - t[:, 0, 0]) * (t[:, 2, 1] - t[:, 0, 1]) - (t[:, 1, 1] - t[:, 0, 1]) * (t[:, 2, 0] - t[:, 0, 0])
        t = t[np.abs(size) > 1e-6]
        flip = np.zeros((n, n + 1), np.uint8)
        a, b = t.reshape(-1, 2), t[:, [1, 2, 0]].reshape(-1, 2)
        up = (a[:, 1] > b[:, 1])[:, None]
        lo, hi = np.where(up, b, a), np.where(up, a, b)
        # the rows whose middle lies between the two ends; crossing an edge there turns inside into outside
        r0 = np.clip(np.floor((lo[:, 1] + half) / cell - 0.5).astype(np.int64) + 1, 0, n)
        many = np.clip(np.floor((hi[:, 1] + half) / cell - 0.5).astype(np.int64) + 1, 0, n) - r0
        use = many > 0
        lo, hi, r0, many = lo[use], hi[use], r0[use], many[use]
        e = np.repeat(np.arange(len(lo)), many)
        row = np.arange(len(e)) - np.repeat(np.cumsum(many) - many, many) + r0[e]
        z = (row + 0.5) * cell - half
        x = lo[e, 0] + (hi[e, 0] - lo[e, 0]) * (z - lo[e, 1]) / (hi[e, 1] - lo[e, 1])
        np.bitwise_xor.at(flip, (row, np.clip(np.ceil((x + half) / cell - 0.5).astype(np.int64), 0, n)), 1)
        kinds[np.bitwise_xor.accumulate(flip, axis=1)[:, :n] == 1] = k
    for i, j in np.argwhere(kinds == 15):       # the middle of the cell lies exactly on a corner
        kinds[i, j] = kinds[i, j - 1]
    return kinds


def sheet(c: Columns, ground: Triangles, half: float, cell: float) -> None:
    """The map of the layers as the simulation drew it itself, and the height of the sand."""
    kinds = raster(ground, half, cell)
    n = len(kinds)
    borders(c, kinds)
    # the height of the sand, one number for 4 x 4 cells
    sand, m = LAYERS.index('sand'), math.ceil(n / 4)
    r, q = np.nonzero(kinds == sand)
    has, beach = np.zeros((m, m), bool), np.zeros((m, m))
    has[r // 4, q // 4] = True
    middle = lambda i: (i + 0.5) * 4 * cell - half
    for t in ground.of['sand']:
        i0, i1 = max(0, int((t[:, 2].min() + half) / cell / 4)), min(m - 1, int((t[:, 2].max() + half) / cell / 4))
        j0, j1 = max(0, int((t[:, 0].min() + half) / cell / 4)), min(m - 1, int((t[:, 0].max() + half) / cell / 4))
        d = (t[1, 0] - t[0, 0]) * (t[2, 2] - t[0, 2]) - (t[1, 2] - t[0, 2]) * (t[2, 0] - t[0, 0])
        if abs(d) < 1e-6 or i1 < i0 or j1 < j0:
            continue
        zz, xx = np.meshgrid(middle(np.arange(i0, i1 + 1)), middle(np.arange(j0, j1 + 1)), indexing='ij')
        u = ((xx - t[0, 0]) * (t[2, 2] - t[0, 2]) - (zz - t[0, 2]) * (t[2, 0] - t[0, 0])) / d
        v = ((t[1, 0] - t[0, 0]) * (zz - t[0, 2]) - (t[1, 2] - t[0, 2]) * (xx - t[0, 0])) / d
        y = t[0, 1] + u * (t[1, 1] - t[0, 1]) + v * (t[2, 1] - t[0, 1])
        inside = (u > -0.3) & (v > -0.3) & (u + v < 1.3)
        beach[i0:i1 + 1, j0:j1 + 1] = np.where(inside, np.clip(y, -0.35, 0.55), beach[i0:i1 + 1, j0:j1 + 1])
    c.add('sheet.beach', np.rint(beach[has] * 100), 1)
    # the ground around the centre lies flat at 0, pavements too: each map has its own heights
    reach = lambda name: np.abs(ground.of[name][:, :, [0, 2]].mean(1)).max(1)
    near = lambda name: ground.of[name][(r := reach(name)) < half] if half <= NEAR else ground.of[name][((r := reach(name)) > NEAR) & (r < half)]
    c.head['sheet'] = {'half': half, 'cell': cell, 'n': n,
                       'levels': [round(float(np.median(q[:, :, 1])), 3) if len(q := near(name)) else 0 for name in LAYERS]}


# ------------------------------------------------------------------------------------------------

def pack(city: dict, blob: bytes) -> dict[str, bytes]:
    """The two files, from a map that `arrange` has put in order."""
    ground, count = Triangles(city, blob), city['centre']
    names = sorted({p[0] for p in city['props']})
    centre, ring = Columns(), Columns()
    centre.head = {'origin': city['origin'], 'half': city['half'], 'species': city['species']}
    ring.head = {'reach': city['reach']}
    for c, near in ((centre, True), (ring, False)):
        part = lambda key: city[key][:count[key]] if near else city[key][count[key]:]
        c.head |= {'stamp': city['stamp'], 'props': names, 'unit': 100 if near else 10}
        houses(c, part('buildings'), near)
        trees(c, part('trees'), near)
        props(c, part('props'), names, near)
        bays(c, [q for q in part('parking') if len(q) == 3], near)
        buses = [q for q in part('parking') if len(q) == 4]
        c.add('bus.x', [round(q[0] * 10) for q in buses], 1)
        c.add('bus.z', [round(q[1] * 10) for q in buses], 1)
        c.add('bus.heading', [round(q[2] * 100) for q in buses])
        lanes(c, city['lanes'], *((0, count['lanes']) if near else (count['lanes'], len(city['lanes']))))
        nodes, edges = city['walks']['nodes'], city['walks']['edges']
        if near:
            walks(c, nodes[:count['nodes']], edges[:count['edges']], 0)
        else:
            walks(c, nodes[count['nodes']:], edges[count['edges']:], count['nodes'])
        sheet(c, ground, *((NEAR, 0.5) if near else (1640.0, 2.0)))  # the fine one covers all that is raised
    centre.head['names'] = city['names']
    lines(centre, 'area', [a['p'] for a in city['areas']], 10)
    centre.add('area.kind', [AREAS.index(a['kind']) for a in city['areas']])
    centre.add('area.colour', [a.get('colour', 0) for a in city['areas']])
    d = np.array(city['entrances'], float)
    centre.add('door.x', cm(d[:, 0]), 1)
    centre.add('door.z', cm(d[:, 1]), 1)
    centre.add('door.heading', np.rint(d[:, 2] * 1000))
    centre.add('door.house', d[:, 3], 1)
    for name, (v, t) in zip(('sea', 'lake'), ground.water):
        surface(centre, name, v, t)
    for name, c in (('centre', centre), ('ring', ring)):
        weight, at = collections.Counter(), 0
        for row, _, size, _, _ in c.rows:
            weight[row.split('.')[0]] += len(gzip.compress(b''.join(c.data[at:at + size]), 6))
            at += size
        print(f'      {name}.bin packed {len(gzip.compress(c.bytes(), 6)) / 1e3:.0f} KB:', {k: round(v / 1000, 1) for k, v in weight.most_common()})
    return {'centre.bin': centre.bytes(), 'ring.bin': ring.bytes()}


def main(folder: pathlib.Path) -> None:
    for name, data in pack(json.loads((folder / 'city.json').read_text()), (folder / 'ground.bin').read_bytes()).items():
        part = folder / f'.{name}.part'
        part.write_bytes(data)
        part.rename(folder / name)


if __name__ == '__main__':
    main(pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else HERE.parent.parent / 'public' / 'world')
