"""Where people walk: along the kerbs, over the crossings, through parks and yards, to the doors."""
import collections
import math

import numpy as np
import shapely
from shapely.geometry import LineString, Point
from shapely.ops import nearest_points

from geo import CLOSE, SQUARE, lines, polygons, union

PAVEMENT, ZEBRA, PATH, PROMENADE = 0, 1, 2, 3
KERB = 1.5          # people keep this far from the kerb
WALL = 0.7          # and from walls


def doors(layout, targets) -> list[tuple]:
    """(x, y, outward dx, dy, house index): in the long walls that look at the nearest street or path."""
    out = []
    shapely.prepare(targets)
    shapely.prepare(layout.walls)
    for i, h in enumerate(layout.houses):
        if not h.near or h.kind == 'kiosk' or not SQUARE.buffer(40).contains(h.centre):
            continue
        best = []
        c = np.asarray(h.p.exterior.coords)
        for a, b in zip(c, c[1:]):
            d = b - a
            length = float(np.hypot(*d))
            if length < 3:
                continue
            m, o = (a + b) / 2, (d[1] / length, -d[0] / length)
            step = Point(m[0] + o[0] * 1.6, m[1] + o[1] * 1.6)
            if layout.walls.distance(step) < 1.2 or layout.low.distance(step) < 0.3:
                continue
            best.append((step.distance(targets) - min(length, 14) * 0.5, m, o))
        best.sort(key=lambda q: q[0])
        chosen = best[:1]
        if h.L > 38:  # a long house has a second door, well away from the first
            chosen += [q for q in best[1:] if math.dist(q[1], best[0][1]) > 14][:1]
        out += [(round(float(m[0]), 2), round(float(m[1]), 2), o[0], o[1], i) for _, m, o in chosen]
    return out


class Walks:
    def __init__(self, layout, raised):
        """`raised`: pavements, plazas and paths as they came out of the jigsaw."""
        self.low = union([layout.asphalt, layout.strips, layout.lots])
        shapely.prepare(self.low)
        walls = layout.walls.buffer(WALL, join_style='mitre')
        solid = layout.walls.buffer(WALL - 0.25, join_style='mitre')
        shapely.prepare(solid)
        street = union([layout.street, layout.strips])
        free = raised.difference(walls).difference(layout.islands.buffer(0.3))
        kerb = lines(shapely.line_merge(street.buffer(KERB, quad_segs=5).boundary.intersection(union([free, layout.drives]))))
        blocked = union([street.buffer(0.2), walls, layout.water.buffer(3)])
        foot = [part for f in layout.foot + layout.trails for part in lines(f.shape.intersection(CLOSE).difference(blocked))]
        base = [l.simplify(0.12) for l in kerb if l.length > 3] + [l.simplify(0.15) for l in foot if l.length > 2.5]

        # ---- over the road, from pavement to pavement
        over, stubs = [], []
        for c in layout.crossings:
            a, b = np.array(c.ends[0]), np.array(c.ends[1])
            n = (b - a) / np.hypot(*(b - a))
            over.append(LineString([a, b]))
            stubs += [LineString([a + n * 0.1, a - n * 1.0]), LineString([b - n * 0.1, b + n * 1.0])]
        self.over = union(over)

        # ---- loose ends and doors reach for the nearest line
        pieces = lines(shapely.union_all(base + over + stubs, grid_size=0.01))
        tree = shapely.STRtree(pieces)

        def link(p: Point, far: float, own=None):
            best = None
            for j in tree.query(p.buffer(far), predicate='intersects'):
                if j == own:
                    continue
                q = nearest_points(p, pieces[j])[1]
                l = LineString([p, q])
                if 0.02 < l.length and (best is None or l.length < best.length) and l.intersection(street).length < 0.3 and not l.intersects(solid):
                    best = l
            return best

        joints = []
        for j, l in enumerate(pieces):
            for end in (Point(l.coords[0]), Point(l.coords[-1])):
                if tree.query(end.buffer(0.02), predicate='intersects').size <= 1:
                    k = link(end, 9.0, j)
                    if k is not None:
                        joints.append(k)
        self.doors, self.door_paths = [], []
        for x, y, dx, dy, i in doors(layout, union(pieces)):
            k = link(Point(x + dx * 0.8, y + dy * 0.8), 70.0)
            if k is not None:
                self.doors.append((x, y, dx, dy, i))
                self.door_paths.append(k)
        self.graph(lines(shapely.union_all(base + over + stubs + joints + self.door_paths, grid_size=0.01)), layout)

    def graph(self, pieces, layout) -> None:
        at, nodes, edges = {}, [], set()

        def node(c):
            key = (round(c[0], 1), round(c[1], 1))
            if key not in at:
                at[key] = len(nodes)
                nodes.append((round(c[0], 2), round(c[1], 2)))
            return at[key]
        for l in pieces:
            c = list(l.simplify(0.1).coords)
            for a, b in zip(c, c[1:]):
                i, j = node(a), node(b)
                if i != j:
                    edges.add((min(i, j), max(i, j)))
        door_nodes = {node(p.coords[0]) for p in self.door_paths}
        while True:  # loose ends that lead nowhere
            use = collections.Counter(k for e in edges for k in e)
            loose = {e for e in edges if any(use[k] == 1 and k not in door_nodes for k in e) and math.dist(nodes[e[0]], nodes[e[1]]) < 9}
            if not loose:
                break
            edges -= loose
        parent = list(range(len(nodes)))

        def top(i):
            while parent[i] != i:
                parent[i] = parent[parent[i]]
                i = parent[i]
            return i
        for a, b in edges:
            parent[top(a)] = top(b)
        size = collections.Counter(top(k) for k in {k for e in edges for k in e})
        main = size.most_common(1)[0][0]
        self.share = size[main] / sum(size.values())
        self.lost = [(size[k], nodes[k]) for k in size if k != main and size[k] > 5]
        edges = [e for e in edges if top(e[0]) == main]
        used = sorted({k for e in edges for k in e})
        new = {k: i for i, k in enumerate(used)}
        self.nodes = [nodes[k] for k in used]
        for s in (layout.promenade, layout.pavement):
            shapely.prepare(s)
        segments = [LineString([nodes[a], nodes[b]]) for a, b in edges]
        pts = shapely.points([(s.coords[0][0] / 2 + s.coords[1][0] / 2, s.coords[0][1] / 2 + s.coords[1][1] / 2) for s in segments])
        road = shapely.length(shapely.intersection(np.array(segments, dtype=object), union([layout.street, layout.strips]))) > 0.5
        kind = np.where(road, ZEBRA, np.where(shapely.contains(layout.promenade, pts), PROMENADE,
                                               np.where(shapely.contains(layout.pavement, pts), PAVEMENT, PATH)))
        self.edges = sorted((new[a], new[b], int(k)) for (a, b), k in zip(edges, kind))
