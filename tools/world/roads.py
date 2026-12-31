"""The streets: which ways carry cars, how wide they are, the network of junctions, and the shape of the asphalt."""
import collections
import math

import numpy as np
import shapely
from shapely.geometry import LineString, Point, Polygon, box

from geo import NEAR, polygons, round_corners, union, unit, ways

CARS = {'motorway': 9, 'motorway_link': 8, 'trunk': 9, 'trunk_link': 8, 'primary': 8, 'primary_link': 7, 'secondary': 7,
        'secondary_link': 6, 'tertiary': 5, 'tertiary_link': 4, 'unclassified': 3, 'residential': 3, 'living_street': 2, 'service': 1}


class Road:
    """One way of the map: `ahead` and `back` lanes, and the width of the asphalt."""

    def __init__(self, way):
        t = self.tags = way.tags
        self.id, self.nodes = way.id, list(way.nodes)
        self.line = way.shape
        self.cls = t['highway']
        self.rank = CARS[self.cls]
        self.ring = t.get('junction') in ('roundabout', 'circular')
        self.oneway = self.ring or t.get('oneway') in ('yes', '1', 'true', '-1') or self.cls == 'motorway'
        if t.get('oneway') == '-1':
            self.nodes.reverse()
            self.line = LineString(list(self.line.coords)[::-1])
        self.aisle = t.get('service') == 'parking_aisle'
        self.name = t.get('name', '')
        lanes = float(t['lanes']) if str(t.get('lanes', '')).replace('.', '').isdigit() else None
        big = self.rank >= 5
        if self.oneway:
            self.ahead = max(1, int(lanes)) if lanes else (2 if big and not self.ring and not self.cls.endswith('_link') else 1)
            self.back = 0
        else:
            n = int(lanes) if lanes else (4 if self.rank == 7 else 2)
            self.ahead, self.back = max(1, math.ceil(n / 2)), max(1, n // 2)
        if self.ring:
            self.width = {7: 9.0, 5: 8.4}.get(self.rank, 6.5)
        elif self.oneway:
            lane = 2.95 if self.rank <= 5 else 3.3        # measured from the air: 6.4 m for two lanes, 7.2 m on the boulevards
            self.width = {1: 5.0 if self.rank > 2 else 3.8}.get(self.ahead, 0.5 + lane * self.ahead)
        elif self.rank >= 5:
            self.width = 7.2 if self.ahead + self.back == 2 else 0.6 + 3.3 * (self.ahead + self.back)
        else:
            self.width = {'service': 4.6, 'living_street': 5.5}.get(self.cls, 6.2)
        if self.aisle:
            self.width = 6.0


def load(reach: float) -> list[Road]:
    window = box(-reach, -reach, reach, reach)
    out = []
    for w in ways('highways'):
        t = w.tags
        if t.get('highway') not in CARS or t.get('area') == 'yes' or t.get('tunnel') in ('yes', 'covered') or t.get('layer', '0').startswith('-'):
            continue
        if w.shape.intersects(window):
            out.append(Road(w))
    return out


class Arm:
    """A road between two junctions, seen in the direction from `a` to `b`."""
    __slots__ = ('a', 'b', 'pts', 'line', 'road', 'forward', 'twin', 'lanes', 'id')

    def __init__(self, a, b, pts, road, forward):
        self.a, self.b, self.pts, self.road, self.forward = a, b, np.asarray(pts, float), road, forward
        self.line = LineString(self.pts)
        self.twin = None  # the same road the other way
        self.lanes = 0


class Net:
    """Junctions and arms. Two ways that only continue each other become one arm."""

    def __init__(self, roads: list[Road]):
        self.roads = roads
        self.at: dict[int, tuple[float, float]] = {}
        uses = collections.Counter()
        for r in roads:
            for n, c in zip(r.nodes, r.line.coords):
                self.at[n] = c
            for k, n in enumerate(r.nodes):
                uses[n] += 1 if k in (0, len(r.nodes) - 1) else 2
        pieces = []
        for r in roads:
            start = 0
            for k in range(1, len(r.nodes)):
                if k == len(r.nodes) - 1 or uses[r.nodes[k]] > 2:
                    pieces.append((r, r.nodes[start:k + 1]))
                    start = k
        # join pieces end to end where nothing else meets
        ends = collections.defaultdict(list)
        for i, (r, ns) in enumerate(pieces):
            ends[ns[0]].append(i)
            ends[ns[-1]].append(i)
        gone = set()
        for node, who in list(ends.items()):
            who = [i for i in who if i not in gone]
            if len(who) != 2 or who[0] == who[1]:
                continue
            (r1, n1), (r2, n2) = pieces[who[0]], pieces[who[1]]
            if (r1.oneway, r1.ahead, r1.back, r1.ring, r1.rank) != (r2.oneway, r2.ahead, r2.back, r2.ring, r2.rank) or abs(r1.width - r2.width) > 0.1:
                continue
            if n1[-1] == node and n2[0] == node:
                joined = n1 + n2[1:]
            elif n2[-1] == node and n1[0] == node:
                joined = n2 + n1[1:]
            elif not r1.oneway and n1[-1] == node and n2[-1] == node:
                joined = n1 + n2[::-1][1:]
            elif not r1.oneway and n1[0] == node and n2[0] == node:
                joined = n1[::-1] + n2[1:]
            else:
                continue
            a, b = who
            pieces[a] = (r1, joined)
            gone.add(b)
            far = n2[-1] if n2[0] == node else n2[0]
            ends[far] = [a if i == b else i for i in ends[far]]
        self.pieces = [p for i, p in enumerate(pieces) if i not in gone]
        self.arms: list[Arm] = []
        for r, ns in self.pieces:
            pts = [self.at[n] for n in ns]
            if LineString(pts).length < 0.3:
                continue
            fwd = Arm(ns[0], ns[-1], pts, r, True)
            fwd.lanes = r.ahead
            self.arms.append(fwd)
            if not r.oneway:
                rev = Arm(ns[-1], ns[0], pts[::-1], r, False)
                rev.lanes = r.back
                fwd.twin, rev.twin = rev, fwd
                self.arms.append(rev)
        for i, a in enumerate(self.arms):
            a.id = i
        self.degree = collections.Counter()
        for a in self.arms:
            if a.forward:
                self.degree[a.a] += 1
                self.degree[a.b] += 1

    def junctions(self) -> list[int]:
        return [n for n, d in self.degree.items() if d >= 3]


def strip(road: Road, extra: float = 0.0, fine: int = 6):
    pts = round_corners(np.array(road.line.coords), 9.0 if road.rank > 1 else 5.0)
    return LineString(pts).buffer(road.width / 2 + extra, quad_segs=fine)


def asphalt(net: Net, reach: float, streets: bool, fine: int = 6):
    """The carriageways with rounded corners where they meet: either of the streets or of the drives and car parks."""
    mine = lambda r: (r.rank >= 2) == streets
    parts = [strip(r, 0.0, fine) for r in net.roads if mine(r)]
    around = collections.defaultdict(list)
    for a in net.arms:
        if a.forward and mine(a.road):
            around[a.a].append((a, 0.0))
            around[a.b].append((a, a.line.length))
    for node, legs_here in around.items():
        x, y = net.at[node]
        if len(legs_here) < 3 or max(abs(x), abs(y)) > reach:
            continue
        legs, disc = [], Point(x, y).buffer(26)
        for a, at in legs_here:
            piece = shapely.ops.substring(a.line, max(at - 26, 0), min(at + 26, a.line.length))
            to = piece.interpolate(min(9.0, piece.length) if at == 0 else max(piece.length - 9.0, 0.0))
            legs.append((math.atan2(to.y - y, to.x - x), piece.buffer(a.road.width / 2, quad_segs=fine, cap_style='flat')))
        legs.sort(key=lambda q: q[0])
        full = 7.0 if max(a.road.rank for a, _ in legs_here) >= 5 else 5.5 if streets else 3.0
        middle = Point(x, y).buffer(min(a.road.width for a, _ in legs_here) / 2)
        parts.append(middle)
        # corner by corner: between streets that part at a sharp angle a wide curve would drown the island
        for (u, one), (v, two) in zip(legs, legs[1:] + legs[:1]):
            gap = math.degrees((v - u) % (2 * math.pi))
            if gap > 170:
                continue
            r = full * (1.0 if gap > 72 else 0.6 if gap > 48 else 0.25 if gap > 26 else 0.09)
            both = union([one, two, middle])
            parts.append(both.buffer(r, quad_segs=fine + 2).buffer(-r, quad_segs=fine + 2).intersection(disc))
    # crumbs between carriageways are not islands
    return union([Polygon(p.exterior, [h for h in p.interiors if Polygon(h).area > 3.0 and Polygon(h).buffer(-0.35).area > 0.4])
                  for p in polygons(union(parts))])
