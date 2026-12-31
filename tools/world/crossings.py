"""Zebra crossings: the mapped ones first, then one on every arm of every junction, where the kerbs run straight."""
import math

import numpy as np
import shapely
from shapely.geometry import LineString, Point

from geo import CLOSE, lines, points, tangent

LENGTH = 3.6        # of the bars, along the road
BEHIND = 1.3        # people wait this far from the kerb


class Crossing:
    """`parts`: from kerb to kerb, one for each carriageway; `ends`: where people wait on the two pavements."""

    def __init__(self, parts, ends, road, at, along):
        self.parts, self.ends, self.road, self.at, self.along = parts, ends, road, at, along
        self.line = LineString([parts[0][0], parts[-1][1]])
        self.middle = Point((ends[0][0] + ends[1][0]) / 2, (ends[0][1] + ends[1][1]) / 2)


def cast(asphalt, islands, p: Point, n) -> list[tuple] | None:
    """The road parts under a straight line through p, going on through refuges in the middle."""
    far = 34.0
    ray = LineString([(p.x - n[0] * far, p.y - n[1] * far), (p.x + n[0] * far, p.y + n[1] * far)])
    pieces = sorted((ray.project(Point(g.coords[0])), ray.project(Point(g.coords[-1]))) for g in lines(ray.intersection(asphalt)))
    pieces = [(min(q), max(q)) for q in pieces]
    here = next((i for i, (a, b) in enumerate(pieces) if a - 0.01 <= far <= b + 0.01), None)
    if here is None:
        return None
    first = last = here
    linked = lambda i: 0.8 < pieces[i + 1][0] - pieces[i][1] < 13 and islands.distance(ray.interpolate((pieces[i + 1][0] + pieces[i][1]) / 2)) < 0.3
    while first > 0 and linked(first - 1):
        first -= 1
    while last < len(pieces) - 1 and linked(last):
        last += 1
    if pieces[first][0] < 0.5 or pieces[last][1] > 2 * far - 0.5:
        return None
    return [(ray.interpolate(a).coords[0], ray.interpolate(b).coords[0]) for a, b in pieces[first:last + 1]]


def find(net, asphalt, islands, walls) -> list[Crossing]:
    shapely.prepare(asphalt)
    shapely.prepare(islands)
    streets = [r for r in net.roads if r.rank >= 2]
    lines_of = shapely.STRtree([r.line for r in streets])
    wanted = []
    for p in points():
        if p['highway'] != 'crossing' or p['crossing'] == 'unmarked' or not CLOSE.contains(p.shape):
            continue
        for i in list(lines_of.query(p.shape.buffer(0.6), predicate='intersects'))[:1]:
            r = streets[i]
            if not r.ring:
                wanted.append((0, -r.rank, r, r.line.project(p.shape), r.line))
    count = {}
    for a in net.arms:
        if a.forward and a.road.rank >= 2:
            count[a.a] = count.get(a.a, 0) + 1
            count[a.b] = count.get(a.b, 0) + 1
    for a in net.arms:
        r = a.road
        if not a.forward or r.rank < 2 or r.ring or a.line.length < 14:
            continue
        for node, flip in ((a.a, False), (a.b, True)):
            if count.get(node, 0) < 3:
                continue
            line = a.line.reverse() if flip else a.line
            half, found = r.width / 2, None
            for s in np.arange(3.0, min(34.0, 0.55 * line.length), 0.5):
                good = True
                for k in (0.0, LENGTH + 0.6):
                    q, d = line.interpolate(s + k), tangent(line, s + k)
                    c = cast(asphalt, islands, q, (d[1], -d[0]))
                    own = next(((u, v) for u, v in c or [] if LineString([u, v]).distance(q) < 0.05), None)
                    if own is None or abs(math.dist(own[0], own[1]) - 2 * half) > 0.8:
                        good = False
                        break
                if good:
                    found = s + LENGTH / 2 + 0.3
                    break
            if found:
                wanted.append((1, -r.rank, r, found, line))
        # long blocks get one in the middle
        if a.line.length > 190 and r.rank >= 3:
            wanted.append((2, -r.rank, r, a.line.length / 2, a.line))
    wanted.sort(key=lambda w: w[:2])

    out: list[Crossing] = []
    for level, _, r, at, line in wanted:
        q, d = line.interpolate(at), tangent(line, at)
        parts = cast(asphalt, islands, q, (d[1], -d[0]))
        if not parts or len(parts) > 3:
            continue
        sizes = [math.dist(a, b) for a, b in parts]
        if min(sizes) < 2.4 or max(sizes) > 15.5 or max(sizes) > 1.5 * r.width + 1.5:
            continue
        n = np.array([d[1], -d[0]])
        ends = (tuple(np.array(parts[0][0]) - n * BEHIND), tuple(np.array(parts[-1][1]) + n * BEHIND))
        whole = LineString(ends)
        if whole.distance(walls) < 0.3:
            continue
        near = False
        for c in out:
            gap = c.line.distance(whole)
            bent = abs(c.along[0] * d[1] - c.along[1] * d[0])
            if gap < (3.0 if bent > 0.5 else 18.0) or (level == 2 and c.middle.distance(whole) < 60):
                near = True
                break
        if not near:
            out.append(Crossing(parts, ends, r, q, d))
    return out
