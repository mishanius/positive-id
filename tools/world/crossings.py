"""Where people cross the streets: on the zebras that somebody has seen in the street, on those of the open map, and at the ends of all other streets, where the kerbs
run straight. In reality only one in eight of these last ones has bars, so they are painted only at roundabouts and traffic lights."""
import json
import math

import numpy as np
import shapely
from shapely.geometry import LineString, Point

from geo import CLOSE, HERE, lines, points, polygons, tangent

LENGTH = 3.6        # of the bars, along the road
BEHIND = 1.3        # people wait this far from the kerb


class Crossing:
    """`parts`: from kerb to kerb, one for each carriageway; `ends`: where people wait on the two pavements; `paint`: 'white' bars, bars on 'red' ground, or '' for none."""

    def __init__(self, parts, ends, road, at, along, paint=''):
        self.parts, self.ends, self.road, self.at, self.along, self.paint = parts, ends, road, at, along, paint
        self.line = LineString([parts[0][0], parts[-1][1]])
        self.middle = Point((ends[0][0] + ends[1][0]) / 2, (ends[0][1] + ends[1][1]) / 2)


def cast(asphalt, islands, p: Point, n, longest=99.0, alone=False) -> tuple[list[tuple], tuple[float, float]] | None:
    """The road parts under a straight line through p, going on over refuges in the middle while the next part is no longer than
    `longest`. Also how much raised ground follows at the two ends."""
    far = 42.0
    ray = LineString([(p.x - n[0] * far, p.y - n[1] * far), (p.x + n[0] * far, p.y + n[1] * far)])
    pieces = sorted(sorted((ray.project(Point(g.coords[0])), ray.project(Point(g.coords[-1])))) for g in lines(ray.intersection(asphalt)))
    here = next((i for i, (a, b) in enumerate(pieces) if a - 0.01 <= far <= b + 0.01), None)
    if here is None:
        return None
    first = last = here
    size = lambda i: pieces[i][1] - pieces[i][0]
    linked = lambda i: 0.8 < pieces[i + 1][0] - pieces[i][1] < 17 and islands.distance(ray.interpolate((pieces[i + 1][0] + pieces[i][1]) / 2)) < 0.3
    while not alone and first > 0 and linked(first - 1) and size(first - 1) <= longest:
        first -= 1
    while not alone and last < len(pieces) - 1 and linked(last) and size(last + 1) <= longest:
        last += 1
    if pieces[first][0] < 0.5 or pieces[last][1] > 2 * far - 0.5:
        return None
    room = (pieces[first][0] - pieces[first - 1][1] if first else 99.0, pieces[last + 1][0] - pieces[last][1] if last + 1 < len(pieces) else 99.0)
    return [(ray.interpolate(a).coords[0], ray.interpolate(b).coords[0]) for a, b in pieces[first:last + 1]], room


def find(net, asphalt, islands, walls, frame=CLOSE, least=2) -> list[Crossing]:
    """`frame`: where; `least`: only on streets of this rank and above."""
    inner = frame.buffer(-4)
    shapely.prepare(inner)
    shapely.prepare(walls)
    shapely.prepare(asphalt)
    shapely.prepare(islands)
    streets = [r for r in net.roads if r.rank >= least]
    lines_of = shapely.STRtree([r.line for r in streets])
    wanted = []
    seen = {k: [Point(x, -z) for x, z in v] for k, v in json.loads((HERE / 'zebras.json').read_text()).items() if k != 'about'}
    nowhere, red = shapely.multipoints(seen['none']), shapely.multipoints(seen['red'])
    for p in seen['white'] + seen['red']:
        for i in lines_of.query_nearest(p, max_distance=2.0)[:1] if inner.contains(p) else ():
            if not streets[i].ring:
                wanted.append((-1, -streets[i].rank, streets[i], streets[i].line.project(p), streets[i].line, True))
    for p in points():
        if p['highway'] != 'crossing' or p['crossing'] == 'unmarked' or not inner.contains(p.shape):
            continue
        for i in list(lines_of.query(p.shape.buffer(0.6), predicate='intersects'))[:1]:
            r = streets[i]
            if not r.ring:
                wanted.append((0, -r.rank, r, r.line.project(p.shape), r.line, True))
    count = {}
    for a in net.arms:
        if a.forward and a.road.rank >= 2:
            count[a.a] = count.get(a.a, 0) + 1
            count[a.b] = count.get(a.b, 0) + 1
    ring_at = {n: a.road.width / 2 for a in net.arms if a.road.ring for n in (a.a, a.b)}
    lights = shapely.multipoints([p.shape for p in points() if p['highway'] == 'traffic_signals'])
    for a in net.arms:
        r = a.road
        if not a.forward or r.rank < least or r.ring or a.line.length < 14 or not inner.intersects(a.line):
            continue
        for node, flip in ((a.a, False), (a.b, True)):
            if count.get(node, 0) < 3:
                continue
            line = a.line.reverse() if flip else a.line
            half, found = r.width / 2, None
            # behind a roundabout there has to be room for one waiting car
            for s in np.arange(ring_at[node] + 6.0 if node in ring_at else 3.0, min(34.0, 0.55 * line.length), 0.5):
                good = True
                for k in (0.0, LENGTH + 0.6):
                    q, d = line.interpolate(s + k), tangent(line, s + k)
                    c = cast(asphalt, islands, q, (d[1], -d[0]), alone=True)
                    own = c[0][0] if c else None
                    if own is None or abs(math.dist(own[0], own[1]) - 2 * half) > 0.8:
                        good = False
                        break
                if good:
                    found = s + LENGTH / 2 + 0.3
                    break
            if found:
                wanted.append((1, -r.rank, r, found, line, node in ring_at or Point(line.coords[0]).distance(lights) < 35))
        # slip lanes that no straight line has reached
        if r.rank in (4, 6) and a.line.length < 90:
            wanted.append((1.5, -r.rank, r, a.line.length / 2, a.line, a.line.distance(lights) < 35))
        # long blocks get one in the middle
        if a.line.length > 190 and r.rank >= 3:
            wanted.append((2, -r.rank, r, a.line.length / 2, a.line, False))
    wanted.sort(key=lambda w: w[:2])

    out: list[Crossing] = []

    def lay(level, r, at, line, apart=18.0, bars=False) -> Crossing | None:
        """A crossing at this place, if kerbs, houses and the other crossings allow it."""
        q, d = line.interpolate(at), tangent(line, at)
        longest = 15.5 if level < 0 else 1.5 * r.width + 1.5        # what people have seen may be wide and close to another one
        found = cast(asphalt, islands, q, (d[1], -d[0]), longest, r.rank in (4, 6))
        if not found or len(found[0]) > 5:       # up to two carriageways and a slip lane on either side
            return None
        parts, room = found
        sizes = [math.dist(a, b) for a, b in parts]
        if min(sizes) < 2.4 or max(sizes) > min(15.5, longest) or min(room) < 1.0:
            return None
        n = np.array([d[1], -d[0]])
        ends = (tuple(np.array(parts[0][0]) - n * min(BEHIND, room[0] / 2)), tuple(np.array(parts[-1][1]) + n * min(BEHIND, room[1] / 2)))
        whole = LineString(ends)
        if whole.distance(walls) < 0.3 or not inner.contains(whole):
            return None
        for c in out:
            bent = abs(c.along[0] * d[1] - c.along[1] * d[0])
            slip = (r.rank in (4, 6)) + (c.road.rank in (4, 6))       # one crossing for a slip lane, and it may end near the big one
            if c.line.distance(whole) < (1.0 if slip == 1 else 25.0 if slip == 2 and bent < 0.8 else 3.0 if bent > 0.5 else 9.0 if level < 0 else apart) or (level == 2 and c.middle.distance(whole) < 60):
                return None
        return Crossing(parts, ends, r, q, d, '' if not bars or level > 0 and whole.distance(nowhere) < 6 else 'red' if whole.distance(red) < 2 else 'white')

    for level, _, r, at, line, bars in wanted:
        c = lay(level, r, at, line, bars=bars)
        if c:
            out.append(c)
    return tie(net, asphalt, islands, out, lay, frame) if least <= 2 else out


def tie(net, asphalt, islands, out, lay, frame) -> list[Crossing]:
    """Every block that streets close in gets a crossing to its neighbours, until all blocks hang together."""
    blocks = [p for p in polygons(frame.difference(asphalt)) if p.area > 3]
    tree = shapely.STRtree(blocks)
    group = list(range(len(blocks)))

    def top(i):
        while group[i] != i:
            group[i] = group[group[i]]
            i = group[i]
        return i

    def sides(c) -> list[int]:
        """The pieces of raised ground at both ends, and the refuges between."""
        between = [((a[1][0] + b[0][0]) / 2, (a[1][1] + b[0][1]) / 2) for a, b in zip(c.parts, c.parts[1:])]
        return [int(k[0]) for e in (c.ends[0], c.ends[1], *between) if len(k := tree.query(Point(e), predicate='within'))]

    def unite(c) -> None:
        s = sides(c)
        for k in s[1:]:
            group[top(s[0])] = top(k)
    for c in out:
        unite(c)
    arms = sorted((a for a in net.arms if a.forward and a.road.rank >= 2 and not a.road.ring and a.line.length > 12 and frame.intersects(a.line)), key=lambda a: (a.road.rank, -a.line.length))
    for a in arms:
        for share in (0.5, 0.35, 0.65, 0.22, 0.78):
            c = lay(3, a.road, a.line.length * share, a.line, 6.0)
            s = sides(c) if c else []
            if len(s) >= 2 and top(s[0]) != top(s[1]):
                unite(c)
                out.append(c)
                break
    return out
