"""Where people walk: along the kerbs, over the crossings, through parks and yards, to the doors."""
import collections
import math

import numpy as np
import shapely
from shapely.geometry import LineString, Point
from shapely.ops import nearest_points

from geo import CLOSE, NEXT_TO, SQUARE, lines, polygons, union, ways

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


def over_the_road(crossings, islands) -> tuple[list, list]:
    """The crossings from pavement to pavement, and the short pieces that join them to the ways on both sides."""
    over, stubs = [], []
    for c in crossings:
        a, b = np.array(c.ends[0]), np.array(c.ends[1])
        n = (b - a) / np.hypot(*(b - a))
        over.append(LineString([a, b]))
        stubs += [LineString([a + n * 0.1, a - n * 1.0]), LineString([b - n * 0.1, b + n * 1.0])]
    # on an island the crossings that end there lead on to each other
    ends = shapely.STRtree([Point(e) for c in crossings for e in c.ends])
    tree = shapely.STRtree(over)
    for isle in polygons(islands):
        near = isle.buffer(0.3)
        for i in ends.query(near, predicate='contains'):
            p, k = Point(crossings[i // 2].ends[i % 2]), i // 2
            rest = [nearest_points(p, over[j])[1] for j in tree.query(near, predicate='intersects') if j != k]
            rest = [q for q in rest if near.covers(LineString([p, q])) and p.distance(q) > 0.05]
            if rest:
                stubs.append(LineString([p, min(rest, key=p.distance)]))
    return over, stubs


def around(belt, inner: list) -> tuple[list, list]:
    """Ways on foot just outside the square, along the kerbs, over the crossings and on the mapped paths, joined with the inner ways.
    Nodes and edges go on after the inner ones."""
    frame = NEXT_TO.union(CLOSE.difference(CLOSE.buffer(-4, join_style='mitre')))
    wide = frame.buffer(40)
    near = lambda s: s.intersection(wide)
    street = near(union([belt.street, belt.strips]))
    walls = near(belt.walls).buffer(WALL, join_style='mitre')
    solid = union([near(belt.walls).buffer(WALL - 0.25, join_style='mitre'), belt.lake.buffer(0.3)])
    shapely.prepare(solid)
    islands = near(belt.islands)
    free = near(union([belt.pavement, belt.plaza, belt.path, belt.drives])).intersection(frame).difference(walls).difference(islands.buffer(0.3))
    kerb = lines(shapely.line_merge(street.buffer(KERB, quad_segs=3).boundary.intersection(free)))
    blocked = union([street.buffer(0.2), walls, belt.water.buffer(3), belt.lake.buffer(0.6)])
    paths = [w.shape for w in ways('highways') if w['highway'] in ('footway', 'path', 'pedestrian', 'steps') and w.shape.intersects(frame)
             and w['footway'] not in ('sidewalk', 'crossing', 'traffic_island') and not (w['tunnel'] or w['bridge'])]
    foot = [part for s in paths for part in lines(s.intersection(frame).difference(blocked))]
    base = [l.simplify(0.25) for l in kerb if l.length > 4] + [l.simplify(0.3) for l in foot if l.length > 4]
    over, stubs = over_the_road([c for c in belt.crossings if frame.contains(c.line)], islands)
    pieces = lines(shapely.union_all(base + over + stubs, grid_size=0.01))
    pieces = Walks.tie_up(pieces, street, solid, 14.0)

    first, at, nodes, edges = len(inner), {}, [], set()

    def node(c) -> int:
        key = (round(c[0], 1), round(c[1], 1))
        if key not in at:
            at[key] = first + len(nodes)
            nodes.append((round(c[0], 2), round(c[1], 2)))
        return at[key]
    for l in pieces:
        c = list(l.simplify(0.15).coords)
        for a, b in zip(c, c[1:]):
            i, j = node(a), node(b)
            if i != j:
                edges.add((min(i, j), max(i, j)))
    place = lambda n: inner[n] if n < first else nodes[n - first]
    edges -= Walks.stubs({n: place(n) for n in range(first, first + len(nodes))}, edges, set())
    # at the line between the two the ways go on from node to node
    rim = [n for n, (x, y) in enumerate(inner) if max(abs(x), abs(y)) > 672]
    tree = shapely.STRtree(shapely.points([inner[n] for n in rim]))
    shapely.prepare(street)
    joints = 0
    for n in sorted({n for e in edges for n in e}):
        x, y = place(n)
        if max(abs(x), abs(y)) < 678.5:
            k = tree.query_nearest(Point(x, y), max_distance=4.0)
            for m in k[:1]:
                if not LineString([(x, y), inner[rim[m]]]).crosses(street):
                    edges.add((rim[m], n))
                    joints += 1
    # only what hangs together with the inner ways
    links = collections.defaultdict(list)
    for a, b in edges:
        links[a].append(b)
        links[b].append(a)
    seen, todo = set(), [n for n in links if n < first]
    while todo:
        n = todo.pop()
        if n not in seen:
            seen.add(n)
            todo += links[n]
    use = sorted(n for n in seen if n >= first)
    new = {n: first + i for i, n in enumerate(use)} | {n: n for n in seen if n < first}
    out = []
    keep = [(a, b) for a, b in edges if a in seen]
    segments = np.array([LineString([place(a), place(b)]) for a, b in keep], dtype=object)
    wet = shapely.length(shapely.intersection(segments, street))
    paved = shapely.contains(belt.pavement, shapely.line_interpolate_point(segments, 0.5, normalized=True))
    for (a, b), w, p, s in zip(keep, wet, paved, segments):
        out.append((*sorted((new[a], new[b])), ZEBRA if w > 0.5 and s.length > 1.6 else PAVEMENT if p else PATH))
    print(f'      ways around the square: {len(use)} nodes, {len(out)} edges, {joints} joints with the inner ones, {len(nodes) - len(use)} nodes left out')
    return [nodes[n - first] for n in use], sorted(out)


class Walks:
    def __init__(self, layout, raised):
        """`raised`: pavements, plazas and paths as they came out of the jigsaw."""
        self.low = union([layout.asphalt, layout.strips, layout.lots])
        shapely.prepare(self.low)
        walls = layout.walls.buffer(WALL, join_style='mitre')
        solid = union([layout.walls.buffer(WALL - 0.25, join_style='mitre'), layout.lake.buffer(0.3), layout.tree_beds.buffer(0.2), layout.seats.buffer(0.3)])
        shapely.prepare(solid)
        street = union([layout.street, layout.strips])
        frame = CLOSE.buffer(-4, join_style='mitre')
        free = raised.intersection(frame).difference(walls).difference(layout.islands.buffer(0.3))
        kerb = lines(shapely.line_merge(street.buffer(KERB, quad_segs=5).boundary.intersection(union([free, layout.drives.intersection(frame)]))))
        blocked = union([street.buffer(0.2), walls, layout.water.buffer(3), layout.lake.buffer(0.6), layout.tree_beds.buffer(0.3)])
        shapes = [f.shape for f in layout.foot + layout.trails] + layout.beach_walk
        shapes += self.links_across(layout) + layout.aisles
        blocked = union([blocked, layout.beds.buffer(0.5), layout.seats.buffer(0.6)])
        foot = [part for s in shapes for part in lines(s.intersection(frame).difference(blocked))]
        base = [l.simplify(0.12) for l in kerb if l.length > 3] + [l.simplify(0.15) for l in foot if l.length > 2.5]

        over, stubs = over_the_road(layout.crossings, layout.islands)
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
