"""Lanes for cars, driving on the right: offset from the centre lines, joined by arcs at the junctions.

Only streets from which a car can always go on are used: a dead end carries no traffic. Where a street with two
carriageways leaves the square, a turning place through the green strip leads back, so no car ever has to vanish.
"""
import collections
import math

import numpy as np
import shapely
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from shapely.geometry import LineString, Point
from shapely.ops import substring

from geo import HALF, REACH, points, round_corners, tangent
from roads import Arm, Net

EDGE = HALF + 67.0       # where side streets turn back: still on the detailed ground
MAIN = 4                 # streets from this rank on go on through the city around, as far as the camera may look
OUT = Point(0, 0).buffer(REACH + 30, quad_segs=24)
SPEED = {9: 22.0, 8: 18.0, 7: 13.9, 6: 11.0, 5: 12.5, 4: 9.7, 3: 8.6, 2: 5.5, 1: 4.2}
STEP = math.radians(8)
ROOM = 2.2               # two cars need this much between the middle of their ways
SHORT = 7.0              # a piece of street shorter than this holds no waiting car


class Lane:
    __slots__ = ('pts', 'width', 'speed', 'next', 'kind', 'gives', 'arm', 'index', 'rank', 'id', 'node', 'source', 'target', 'uturn', 'full', 'cut')

    def __init__(self, pts, width, speed, kind, arm=None, index=0, rank=0, node=None):
        self.pts, self.width, self.speed, self.kind = np.asarray(pts, float), width, speed, kind
        self.next: list[Lane] = []
        self.gives: list[Lane] = []
        self.arm, self.index, self.rank, self.node = arm, index, rank, node
        self.source = self.target = None
        self.uturn = False
        self.id = -1

    @property
    def line(self):
        return LineString(self.pts)


def beside(pts: np.ndarray, right: float) -> np.ndarray:
    """The line `right` metres to the right of pts."""
    d = np.diff(pts, axis=0)
    d /= np.hypot(d[:, 0], d[:, 1])[:, None]
    n = np.column_stack([d[:, 1], -d[:, 0]])
    first, last = n[:1], n[-1:]
    mid = n[:-1] + n[1:]
    mid /= np.maximum((mid * n[1:]).sum(1), 0.3)[:, None]
    out = pts + np.vstack([first, mid, last]) * right
    # inside of tight bends the line may run backwards: drop those points
    keep = [0]
    for i in range(1, len(out)):
        if (out[i] - out[keep[-1]]) @ (pts[i] - pts[keep[-1]]) > 0:
            keep.append(i)
    return out[keep]


def curve(p0, d0, p1, d1) -> np.ndarray:
    """From p0 in direction d0 to p1 in direction d1: straight, arc, straight; or an S when the lines do not meet."""
    p0, d0, p1, d1 = (np.asarray(v, float) for v in (p0, d0, p1, d1))
    cross = d0[0] * d1[1] - d0[1] * d1[0]
    gap = p1 - p0
    if abs(cross) > 0.09:
        a = (gap[0] * d1[1] - gap[1] * d1[0]) / cross
        b = (gap[0] * d0[1] - gap[1] * d0[0]) / cross
        if a > 0.3 and -b > 0.3:
            b, q = -b, p0 + d0 * a
            m = min(a, b)
            s, e = q - d0 * m, q + d1 * m
            turn = math.atan2(cross, d0 @ d1)
            radius = m / math.tan(abs(turn) / 2)
            side = np.array([-d0[1], d0[0]]) * math.copysign(1, turn)
            c, n = s + side * radius, max(2, math.ceil(abs(turn) / STEP))
            arc = []
            for k in range(n + 1):
                w = turn * k / n
                v = s - c
                arc.append(c + np.array([v[0] * math.cos(w) - v[1] * math.sin(w), v[0] * math.sin(w) + v[1] * math.cos(w)]))
            pts = ([p0] if a - m > 0.05 else []) + arc + ([p1] if b - m > 0.05 else [])
            pts[0], pts[-1] = p0, p1
            return np.array(pts)
    k = 0.5 * np.hypot(*gap)
    if d0 @ d1 < -0.5:
        k *= 1.33
    c0, c1, t = p0 + d0 * k, p1 - d1 * k, np.linspace(0, 1, 15)[:, None]
    return (1 - t) ** 3 * p0 + 3 * t * (1 - t) ** 2 * c0 + 3 * t * t * (1 - t) * c1 + t ** 3 * p1


def uturn(p0, d0, p1, radius=4.3) -> np.ndarray:
    """Back to the left: a half circle, or a drop shape where the two lanes lie too close together for the wheels."""
    p0, d0, p1 = (np.asarray(v, float) for v in (p0, d0, p1))
    ahead = float((p1 - p0) @ d0)
    if abs(ahead) > 0.05:  # one lane ends earlier: a straight piece makes up for it
        a, b = p0 + d0 * max(ahead, 0.0), p1 + d0 * max(-ahead, 0.0)
        arc = uturn(a, d0, b, radius)
        return np.vstack([p0, arc] if ahead > 0 else [arc, p1])
    gap = float(np.hypot(*(p1 - p0)))
    if gap >= 2 * radius:
        c, r, k = (p0 + p1) / 2, (p0 - p1) / 2, np.linspace(0, math.pi, 25)
        ahead = d0 * np.hypot(*r)
        return np.array([c + r * math.cos(w) + ahead * math.sin(w) for w in k])
    left = np.array([-d0[1], d0[0]])
    bend = math.acos((radius + gap / 2) / (2 * radius))
    out, p, h = [p0], p0, 0.0
    for turn in (-bend, math.pi + 2 * bend, -bend):
        n = max(2, math.ceil(abs(turn) / STEP))
        w = turn / n
        for _ in range(n):  # chord by chord along the arc
            h += w / 2
            p = p + (d0 * math.cos(h) + left * math.sin(h)) * 2 * radius * math.sin(abs(w) / 2)
            h += w / 2
            out.append(p)
    out[-1] = p1
    return np.array(out)


def uturn_line(p0, d0, p1) -> LineString:
    return LineString(uturn(p0, d0, p1))


def smooth(pts: np.ndarray, worst=math.radians(17)) -> np.ndarray:
    """Cuts corners until no bend is sharper than this; the ends keep their place and direction."""
    for _ in range(4):
        d = np.diff(pts, axis=0)
        bend = np.abs(np.diff(np.unwrap(np.arctan2(d[:, 1], d[:, 0]))))
        if len(pts) < 4 or bend.max(initial=0) < worst:
            break
        cut = [pts[0], pts[1]] if bend[0] < worst else [pts[0], pts[0] * 0.4 + pts[1] * 0.6]
        for i in range(1, len(pts) - 2):
            cut += [pts[i] * 0.75 + pts[i + 1] * 0.25, pts[i] * 0.25 + pts[i + 1] * 0.75]
        pts = np.array(cut + ([pts[-2], pts[-1]] if bend[-1] < worst else [pts[-1] * 0.4 + pts[-2] * 0.6, pts[-1]]))
        pts = pts[np.r_[True, np.hypot(*np.diff(pts, axis=0).T) > 0.01]]
    return pts


def turn_speed(pts: np.ndarray, top: float) -> float:
    d = np.diff(pts, axis=0)
    a = np.unwrap(np.arctan2(d[:, 1], d[:, 0]))
    seg = np.hypot(d[:, 0], d[:, 1])
    if len(a) < 2:
        return top
    bend = np.abs(np.diff(a)) / np.maximum((seg[1:] + seg[:-1]) / 2, 0.2)
    radius = 1 / max(np.percentile(bend, 85), 1e-4)
    return float(min(top, max(3.2, math.sqrt(2.3 * radius))))


def inside(arm: Arm) -> Arm | None:
    """The part of the arm within the edge; ends that were cut get the node None."""
    window = OUT if arm.road.rank >= MAIN else shapely.box(-EDGE, -EDGE, EDGE, EDGE)
    parts = [arm.line] if window.contains(arm.line) else [g for g in shapely.get_parts(arm.line.intersection(window)) if g.length > 12]
    if not parts:
        return None
    part = max(parts, key=lambda g: g.length)
    if arm.line.project(Point(part.coords[0])) > arm.line.project(Point(part.coords[-1])):
        part = part.reverse()
    first = part.distance(Point(arm.pts[0])) < 0.01
    last = part.distance(Point(arm.pts[-1])) < 0.01
    cut = Arm(arm.a if first else None, arm.b if last else None, part.coords, arm.road, arm.forward)
    cut.lanes, cut.id = arm.lanes, arm.id
    return cut


def shorten(arm: Arm, start: float, end: float) -> None:
    arm.line = substring(arm.line, start, end)
    arm.pts = np.asarray(arm.line.coords)


def build(net: Net, allowed, walls, crossings=()) -> list[Lane]:
    """`allowed(road)`: may traffic use it at all. Lanes stop in front of the crossings at their junctions."""
    arms: list[Arm] = [c for a in net.arms if allowed(a.road) and (c := inside(a)) is not None]
    # beyond its limit a street ends at its first junction; a roundabout out there is left out
    def beyond(node, road) -> bool:
        x, y = net.at[node]
        return math.hypot(x, y) > REACH - 25 if road.rank >= MAIN else max(abs(x), abs(y)) > HALF + 20
    for a in arms:
        a.a = None if a.a is None or beyond(a.a, a.road) else a.a
        a.b = None if a.b is None or beyond(a.b, a.road) else a.b
    arms = [a for a in arms if a.a is not None or a.b is not None]
    out_of = collections.defaultdict(list)
    for a in arms:
        if a.a is not None:
            out_of[a.a].append(a)

    # where cars turn back: at those ends, and in the turning circles of dead ends
    back = {}
    circles = shapely.union_all([p.shape for p in points() if p['highway'] in ('turning_circle', 'turning_loop')])
    room = lambda x, d, y: not uturn_line(x, d, y).buffer(1.6).intersects(walls)
    entries = [a for a in arms if a.a is None]
    ends = set()  # junctions that only serve to turn round
    for a in arms:
        end, d = a.pts[-1], a.pts[-1] - a.pts[-2]
        d = d / np.hypot(*d)
        side = np.array([-d[1], d[0]])
        if a.b is None:
            best = None
            for e in entries:
                v, to = e.pts[1] - e.pts[0], e.pts[0] - end
                if v @ d >= 0 or e.road.rank != a.road.rank:
                    continue
                if e.road is a.road and not a.road.oneway:
                    apart = np.hypot(*to)
                    good = apart < 1
                else:
                    # judged where the two ends will lie side by side: the last metres may bend away
                    at = a.line.project(Point(e.pts[0]))
                    here = np.asarray(a.line.interpolate(at).coords[0])
                    over = (e.pts[0] if a.line.length - at > 4 else np.asarray(e.line.interpolate(e.line.project(Point(end))).coords[0])) - here
                    t = tangent(a.line, at)
                    apart = np.hypot(*over)
                    good = 1 <= apart < 36 and t[0] * over[1] - t[1] * over[0] > 0
                if good and (best is None or apart < best[0]):
                    best = (apart, e)
            if not best:
                continue
            e = best[1]
            if best[0] >= 1:  # the longer carriageway is cut back until both ends lie side by side
                s, t = a.line.project(Point(e.pts[0])), e.line.project(Point(end))
                if a.line.length - s > 4 and s > 20:
                    shorten(a, 0, s)
                elif t > 4 and e.line.length - t > 20:
                    shorten(e, t, e.line.length)
                back[id(a)] = e
            elif room(end, d, end + side * 3):
                back[id(a)] = e
        elif len(out_of[a.b]) == 1:
            only = out_of[a.b][0]
            twin = only.road is a.road and only.forward != a.forward
            if twin and (a.line.length > 60 or circles.distance(Point(end)) < 4) and room(end, d, end + side * 3):
                back[id(a)] = only
                ends.add(a.b)

    def follow(a: Arm) -> list[Arm]:
        if id(a) in back:
            return [back[id(a)]]
        if a.b is None:
            return []
        on = [b for b in out_of[a.b] if not (b.road is a.road and b.forward != a.forward and same(a, b))]
        u = a.pts[-1] - a.pts[-2]
        # not straight back around the tip of an island, unless nothing else is left
        ahead = [b for b in on if u @ (v := b.pts[1] - b.pts[0]) > -0.85 * np.hypot(*u) * np.hypot(*v)]
        return ahead or on

    def same(a: Arm, b: Arm) -> bool:
        return np.hypot(*(a.pts[-1] - b.pts[0])) < 0.05 and np.hypot(*(a.pts[-2] - b.pts[1])) < 0.05

    index = {id(a): i for i, a in enumerate(arms)}
    links = [(index[id(a)], index[id(b)]) for a in arms for b in follow(a)]
    if not links:
        return []
    m = coo_matrix((np.ones(len(links)), tuple(zip(*links))), shape=(len(arms), len(arms)))
    _, group = connected_components(m, directed=True, connection='strong')
    weight = collections.Counter()
    for a, g in zip(arms, group):
        weight[g] += a.line.length
    best = weight.most_common(1)[0][0]
    live = [a for a, g in zip(arms, group) if g == best]
    alive = {id(a) for a in live}

    # how far the lanes stay away from each junction
    around = collections.defaultdict(list)
    for a in live:
        if a.a is not None:
            around[a.a].append((a, a.pts[1] - a.pts[0]))
        if a.b is not None:
            around[a.b].append((a, a.pts[-2] - a.pts[-1]))

    bars = shapely.STRtree([c.line for c in crossings])

    def zebra(arm: Arm, start: bool) -> float:
        """Distance from the end of the arm to just behind the crossing next to it."""
        best = 0.0
        for k in bars.query(arm.line, predicate='intersects'):
            at = arm.line.project(arm.line.intersection(crossings[k].line).centroid)
            at = at if start else arm.line.length - at
            if at < 36 and at < 0.5 * arm.line.length and (not best or at < best):
                best = at
        return best + 3.4 if best else 0.0

    def away(arm: Arm, node, direction, start: bool) -> float:
        if node is None or node in ends:
            return 6.0 if not arm.road.oneway else 0.0
        need, u = 1.5, direction / np.hypot(*direction)
        for other, v in around[node]:
            if other.road is arm.road and abs(other.line.length - arm.line.length) < 1e-6:
                continue
            v = v / np.hypot(*v)
            s = abs(u[0] * v[1] - u[1] * v[0])
            if s > 0.3:
                extra = 2.5 if arm.road.ring or other.road.ring else 4.0
                need = max(need, (other.road.width / 2 + abs(u @ v) * arm.road.width / 2) / s + extra)
            else:
                need = max(need, 3.0)
        return min(max(min(need, 22.0), zebra(arm, start)), 0.42 * arm.line.length)

    plain: list[Lane] = []      # the lanes of the streets; the ways through the junctions are laid between them
    ways: list[Lane] = []
    of: dict[int, list[Lane]] = {}
    for a in live:
        r = a.road
        centre = round_corners(a.pts, 14.0 if r.rank > 2 else 8.0, STEP)
        t0, t1 = away(a, a.a, a.pts[1] - a.pts[0], True), away(a, a.b, a.pts[-2] - a.pts[-1], False)
        n = a.lanes
        w = (r.width - 0.5) / (r.ahead + r.back) if not r.oneway else (r.width - 0.5) / n
        w = min(w, 3.5)
        of[id(a)] = []
        for i in range(n):  # 0 is the lane next to the middle of the road
            right = (i + 0.5) * w if not r.oneway else (i + 0.5 - n / 2) * w
            line = LineString(beside(centre, right))
            top = SPEED[r.rank] if not r.ring else min(8.0, SPEED[r.rank])
            lane = Lane(line.coords, round(w, 2), top, 'roundabout' if r.ring else 'lane', a, i, r.rank + (0.5 if r.ring else 0))
            lane.full, lane.cut = line, (min(t0, 0.45 * line.length), min(t1, 0.45 * line.length))
            of[id(a)].append(lane)
            plain.append(lane)
    more = {id(a): [0.0, 0.0] for a in live}        # what all lanes of an arm lose in addition, at the start and at the end

    def lay() -> None:
        for l in plain:
            size, (c0, c1), (m0, m1) = l.full.length, l.cut, more[id(l.arm)]
            left = size - c0 - c1
            spare = left - min(3.0, left)
            if m0 + m1 > spare:
                m0, m1 = m0 * spare / (m0 + m1), m1 * spare / (m0 + m1)
            l.pts = shapely.get_coordinates(shapely.simplify(substring(l.full, c0 + m0, size - c1 - m1), 0.03))
            l.next = []
            if l.kind == 'roundabout':
                l.speed = turn_speed(l.pts, l.speed)

    def join(x: Lane, y: Lane, node, around_edge=False):
        d0, d1 = x.pts[-1] - x.pts[-2], y.pts[1] - y.pts[0]
        d0, d1 = d0 / np.hypot(*d0), d1 / np.hypot(*d1)
        if around_edge:
            pts = uturn(x.pts[-1], d0, y.pts[0])
            if d0 @ d1 > -0.985:  # the street leaves at an angle: the second half of the turn ends in its direction
                half = pts[:max(3, int(len(pts) * 0.45))]
                v = half[-1] - half[-2]
                pts = np.vstack([half[:-1], curve(half[-1], v / np.hypot(*v), y.pts[0], d1)])
        else:
            pts = curve(x.pts[-1], d0, y.pts[0], d1)
        pts = smooth(pts)
        both_ring = x.kind == 'roundabout' and y.kind == 'roundabout'
        t = Lane(pts, min(x.width, y.width), turn_speed(pts, max(x.speed, y.speed) if both_ring else min(max(x.speed, y.speed), 12.5)),
                 'roundabout' if both_ring else 'turn', None, x.index, x.rank, frozenset() if node is None else frozenset([node]))
        t.source, t.target, t.uturn = x, y, around_edge
        x.next.append(t)
        t.next.append(y)
        ways.append(t)

    def connect() -> None:
        ways.clear()
        for a in live:
            lead_on(a)
        # every lane is reached from somewhere: a lane left out takes cars from where its neighbour gets them
        fed = {id(l.target): l for l in ways}
        for a in live:
            for y in of[id(a)]:
                if id(y) not in fed:
                    sister = min((z for z in of[id(a)] if id(z) in fed), key=lambda z: abs(z.index - y.index), default=None)
                    if sister is not None:
                        t = fed[id(sister)]
                        join(t.source, y, next(iter(t.node), None), t.uturn)
                        fed[id(y)] = ways[-1]

    def lead_on(a: Arm) -> None:
        mine = of[id(a)]
        if id(a) in back:
            other = of[id(back[id(a)])]
            for x in mine:
                join(x, other[min(x.index, len(other) - 1)], a.b, True)
            return
        d = a.pts[-1] - a.pts[-2]
        ways_on = []
        for b in follow(a):
            if id(b) not in alive:
                continue
            v = b.pts[1] - b.pts[0]
            ways_on.append((math.atan2(d[0] * v[1] - d[1] * v[0], d @ v), b))
        ways_on.sort(key=lambda q: q[0])  # from right to left
        middle = min(ways_on, key=lambda q: abs(q[0]) - (0.6 if q[1].road.ring == a.road.ring and q[1].road.rank == a.road.rank else 0))
        for angle, b in ways_on:
            theirs = of[id(b)]
            if b is middle[1]:
                if len(ways_on) > 1 and abs(angle) > 0.9:  # the end of a T: right from the right lane, left from the left one
                    pairs = [(mine[-1], theirs[-1])] if angle < 0 else [(mine[0], theirs[0])]
                elif len(theirs) >= len(mine):
                    pairs = [(x, theirs[x.index + (len(theirs) - len(mine) if x.index == len(mine) - 1 else 0)]) for x in mine]
                    if len(mine) == 1 and len(theirs) == 2:
                        pairs = [(mine[0], theirs[0]), (mine[0], theirs[1])]
                else:
                    pairs = [(x, theirs[min(x.index, len(theirs) - 1)]) for x in mine]
            elif angle < middle[0]:
                pairs = [(mine[-1], theirs[-1])]
            else:
                pairs = [(mine[0], theirs[0])]
            for x, y in pairs:
                join(x, y, a.b)
        for x in mine:  # a lane left over goes where its neighbour goes
            if not x.next:
                near = min((y for y in mine if y.next), key=lambda y: abs(y.index - x.index))
                join(x, near.next[0].target, a.b)
    def melt() -> list[Lane]:
        """A piece of street too short for a waiting car belongs to the junction: the ways into it and out of it become one.
        Returns the lanes that stay."""
        gone = set()
        for l in plain:
            a = l.arm
            if (l.kind != 'lane' or l.line.length >= SHORT or a.a is None or a.b is None or id(a) in back or a.a in ends or a.b in ends
                    or a.twin is not None and id(a.twin) in back):
                continue
            # not round and round inside the junction
            into, on = [w for w in ways if w.target is l and w.source is not l], [w for w in l.next if w.target is not l]
            fresh = []
            for i in into:
                made = []
                for o in on:
                    x, y = i.source, o.target
                    if x is y:
                        continue
                    pts = smooth(np.vstack([i.pts, l.pts[1:], o.pts[1:]]))
                    t = Lane(pts, min(x.width, y.width), turn_speed(pts, min(max(x.speed, y.speed), 12.5)), 'turn', None, x.index, x.rank, i.node | o.node)
                    t.source, t.target = x, y
                    t.next.append(y)
                    u, v = pts[1] - pts[0], pts[-1] - pts[-2]
                    made.append((u @ v > -0.85 * np.hypot(*u) * np.hypot(*v), t))
                good = [t for forward, t in made if forward] or [t for _, t in made]       # turning back only where nothing else is left
                i.source.next = [w for w in i.source.next if w is not i] + good
                fresh += good
            ways[:] = [w for w in ways if w.target is not l and w.source is not l] + fresh
            gone.add(id(l))
        stay = [l for l in plain if id(l) not in gone]
        # four short pieces form a square: of several ways to the same lane the shortest is right, and none goes round the middle
        def circles_round(w: Lane) -> bool:
            d = np.diff(w.pts, axis=0)
            a = np.unwrap(np.arctan2(d[:, 1], d[:, 0]))
            return abs(a[-1] - a[0]) > 3.6 or not w.line.is_simple
        short: dict[tuple[int, int], Lane] = {}
        for w in sorted(ways, key=lambda w: (circles_round(w), w.line.length)):
            short.setdefault((id(w.source), id(w.target)), w)
        good = [w for w in short.values() if not circles_round(w)]
        leads, fed = {id(w.source) for w in good}, {id(w.target) for w in good}
        for w in short.values():        # a lane that would lose its only way keeps it
            if circles_round(w) and (id(w.source) not in leads or id(w.target) not in fed):
                good.append(w)
        ways[:] = [w for w in ways if any(w is g for g in good)]
        for l in stay:
            l.next = [w for w in ways if w.source is l]
        return stay

    def own(l: Lane, w: Lane) -> bool:
        """Ways that may touch: neighbours in one street, and what begins or ends in it."""
        return w.arm is l.arm if w.arm is not None else w.source.arm is l.arm or w.target.arm is l.arm

    def make_room(stay: list[Lane]) -> bool:
        """Lanes that lie in the way of others end farther from the junction. True when one has moved."""
        everything, moved = stay + ways, False
        shapes = [w.line for w in everything]
        tree = shapely.STRtree(shapes)
        want = {}
        for i, l in enumerate(stay):
            if l.kind == 'roundabout':      # the ring stays, the streets make room for it
                continue
            for j in tree.query(shapes[i], predicate='dwithin', distance=ROOM):
                if j == i or own(l, everything[j]):
                    continue
                near = shapes[i].intersection(shapes[j].buffer(ROOM + 0.05))
                s = [shapes[i].project(Point(q)) for q in shapely.get_coordinates(near)]
                size, key = shapes[i].length, id(l.arm)
                if not s:
                    continue
                if (min(s) + max(s)) / 2 < size / 2:
                    want[key, 0] = max(want.get((key, 0), 0.0), max(s) + 0.2)
                else:
                    want[key, 1] = max(want.get((key, 1), 0.0), size - min(s) + 0.2)
        for (key, end), length in want.items():
            if more[key][end] < 60:
                more[key][end] += length
                moved = True
        return moved

    for _ in range(12):
        lay()
        connect()
        stay = melt()
        if not make_room(stay):
            break
    lanes = stay + ways
    give_way(lanes)
    for i, l in enumerate(lanes):
        l.id = i
    return lanes


def give_way(lanes: list[Lane]) -> None:
    """Fills `gives` from one strict order of all ways through junctions, so that nobody ever waits for each other in a circle."""
    def order(l: Lane):
        a, b = l.pts[1] - l.pts[0], l.pts[-1] - l.pts[-2]
        t = math.atan2(a[0] * b[1] - a[1] * b[0], a @ b)
        bent = 0 if abs(t) < 0.5 else 1 if t < 0 else 2  # straight, right, left
        return (-int(l.source.kind == 'roundabout'), -l.source.rank, bent, -l.source.index, round(l.pts[0][0], 1), round(l.pts[0][1], 1))

    ranked = sorted((l for l in lanes if l.source is not None), key=order)
    rings = [l for l in lanes if l.source is None and l.kind == 'roundabout']
    for l in ranked:      # whoever comes in from a street waits for the ring, also for the piece before
        if l.source.kind != 'roundabout':
            line = l.line
            l.gives += [r for r in rings if r is not l.target and r.line.distance(line) < 2.4]
    tree = shapely.STRtree([l.line for l in ranked])
    for i, l in enumerate(ranked):
        for j in sorted(tree.query(l.line, predicate='dwithin', distance=2.4)):
            first = ranked[j]
            if j >= i or first.source is l.source or first.target is l.source or l.target is first.source:
                continue
            if first not in l.gives:
                l.gives.append(first)
            ring = first.source.kind == 'roundabout' and l.source.kind != 'roundabout'
            wider = first.source.rank > l.source.rank and first.kind != 'roundabout' and first.node & l.node
            if (ring or wider) and first.source not in l.gives:
                l.gives.append(first.source)
