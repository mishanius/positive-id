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
        solid = union([layout.walls.buffer(WALL - 0.25, join_style='mitre'), layout.lake.buffer(0.3), layout.tree_beds.buffer(0.2)])
        shapely.prepare(solid)
        street = union([layout.street, layout.strips])
        frame = CLOSE.buffer(-4, join_style='mitre')
        free = raised.intersection(frame).difference(walls).difference(layout.islands.buffer(0.3))
        kerb = lines(shapely.line_merge(street.buffer(KERB, quad_segs=5).boundary.intersection(union([free, layout.drives.intersection(frame)]))))
        blocked = union([street.buffer(0.2), walls, layout.water.buffer(3), layout.lake.buffer(0.6), layout.tree_beds.buffer(0.3)])
        shapes = [f.shape for f in layout.foot + layout.trails] + layout.beach_walk
        shapes += self.links_across(layout) + layout.aisles
        blocked = union([blocked, layout.beds.buffer(0.5)])
        foot = [part for s in shapes for part in lines(s.intersection(frame).difference(blocked))]
        base = [l.simplify(0.12) for l in kerb if l.length > 3] + [l.simplify(0.15) for l in foot if l.length > 2.5]

        # ---- over the road, from pavement to pavement
        over, stubs = [], []
        for c in layout.crossings:
            a, b = np.array(c.ends[0]), np.array(c.ends[1])
            n = (b - a) / np.hypot(*(b - a))
            over.append(LineString([a, b]))
            stubs += [LineString([a + n * 0.1, a - n * 1.0]), LineString([b - n * 0.1, b + n * 1.0])]
        self.over = union(over)
        # ---- on an island the crossings that end there lead on to each other
        inner = []
        for isle in polygons(layout.islands):
            near = isle.buffer(0.3)
            stops = [(Point(e), k) for k, c in enumerate(layout.crossings) for e in c.ends if near.contains(Point(e))]
            for p, k in stops:
                rest = [nearest_points(p, over[j])[1] for j in range(len(over)) if j != k and over[j].intersects(near)]
                rest = [q for q in rest if near.covers(LineString([p, q])) and p.distance(q) > 0.05]
                if rest:
                    inner.append(LineString([p, min(rest, key=p.distance)]))
        stubs += inner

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
            k = link(Point(round(x + dx * 0.8, 1), round(y + dy * 0.8, 1)), 70.0)      # on the raster of the nodes
            if k is not None:
                self.doors.append((x, y, dx, dy, i))
                self.door_paths.append(k)
        everything = lines(shapely.union_all(base + over + stubs + joints + self.door_paths, grid_size=0.01))
        self.graph(self.tie_up(everything, street, solid), layout)
        # a door counts only when its path hangs together with the rest
        there = shapely.STRtree(shapely.points(self.nodes))
        alive = [k for k, p in enumerate(self.door_paths) if len(there.query(Point(p.coords[0]), predicate='dwithin', distance=0.3))]
        self.no_way = len(self.doors) - len(alive)
        self.orphans = [(self.doors[k], self.door_paths[k]) for k in range(len(self.doors)) if k not in set(alive)]
        self.doors, self.door_paths = [self.doors[k] for k in alive], [self.door_paths[k] for k in alive]

    @staticmethod
    def tie_up(pieces, street, solid, far=70.0) -> list:
        """Yards that hang on nothing get the shortest straight way to the rest that needs no street."""
        for _ in range(4):
            at, group = {}, []

            def top(i):
                while group[i] != i:
                    group[i] = group[group[i]]
                    i = group[i]
                return i
            ends = []
            for l in pieces:
                pair = []
                for c in (l.coords[0], l.coords[-1]):
                    key = (round(c[0], 1), round(c[1], 1))
                    if key not in at:
                        at[key] = len(group)
                        group.append(len(group))
                    pair.append(at[key])
                group[top(pair[0])] = top(pair[1])
                ends.append(pair[0])
            size = collections.Counter()
            for l, e in zip(pieces, ends):
                size[top(e)] += l.length
            main = size.most_common(1)[0][0]
            body = [l for l, e in zip(pieces, ends) if top(e) == main]
            tree, links = shapely.STRtree(body), []
            for piece in [g for g in size if g != main and size[g] > 3]:
                mine = [l for l, e in zip(pieces, ends) if top(e) == piece]
                best = None
                for c in {q for l in mine for q in l.coords}:
                    p = Point(c)
                    for j in tree.query(p, predicate='dwithin', distance=best.length if best else far):
                        l = LineString([p, nearest_points(p, body[j])[1]])
                        if 0.02 < l.length < (best.length if best else far) and l.intersection(street).length < 0.3 and not l.intersects(solid):
                            best = l
                if best is not None:
                    links.append(best)
            if not links:
                break
            pieces = lines(shapely.union_all(pieces + links, grid_size=0.01))
        return pieces

    @staticmethod
    def stubs(nodes, edges, keep, longest=9.0) -> set:
        """Loose ends that lead nowhere and are shorter than this up to the next fork."""
        links = collections.defaultdict(list)
        for e in edges:
            links[e[0]].append(e)
            links[e[1]].append(e)
        out = set()
        for start in [k for k, v in links.items() if len(v) == 1 and k not in keep]:
            k, e, chain, total = start, links[start][0], [], 0.0
            while True:
                chain.append(e)
                total += math.dist(nodes[e[0]], nodes[e[1]])
                k = e[1] if e[0] == k else e[0]
                if len(links[k]) != 2 or k in keep or total >= longest:
                    break
                e = next(q for q in links[k] if q is not e)
            if total < longest and len(links[k]) > 2:
                out |= set(chain)
        return out

    @staticmethod
    def links_across(layout) -> list:
        """Short ways between the two lines on the walk by the beach, and from there down to the sand."""
        near, far = layout.beach_walk
        out = []
        for s in np.arange(6, near.length, 38.0):
            a = near.interpolate(s)
            b = far.interpolate(far.project(a))
            out.append(LineString([a, b]))
            if int(s / 38) % 2:
                d = np.array(a.coords[0]) - np.array(b.coords[0])
                d /= np.hypot(*d)
                c = np.array(a.coords[0])
                out.append(LineString([c, c + d * 34]))
        # along the beach itself, where the sand is firm
        shore = near.offset_curve(34 * (1 if near.offset_curve(20).distance(layout.water) < near.offset_curve(-20).distance(layout.water) else -1))
        return out + [shore]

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
        edges -= self.stubs(nodes, edges, door_nodes)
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
        road = shapely.length(shapely.intersection(np.array(segments, dtype=object), union([layout.street, layout.strips])))
        road = (road > 0.5) & (shapely.length(np.array(segments, dtype=object)) > 1.6)      # not the stubs behind the kerb
        kind = np.where(road, ZEBRA, np.where(shapely.contains(layout.promenade, pts), PROMENADE,
                                               np.where(shapely.contains(layout.pavement, pts), PAVEMENT, PATH)))
        self.edges = sorted((new[a], new[b], int(k)) for (a, b), k in zip(edges, kind))
