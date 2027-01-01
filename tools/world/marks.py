"""Painted marks on the road and the colours of the kerbs. A mark is a rectangle: `length` along its heading, `width` across."""
import collections
import math

import numpy as np
import shapely
from shapely.geometry import LineString, Point
from shapely.ops import substring

from crossings import LENGTH
from geo import BELT, CLOSE, heading, lines, points, polygons, round_corners, tangent, union
from lanes import beside
from parking import LONG

DASH, SOLID, STOP, BAR, ARROW, BAY, GIVE, RED = range(8)       # the last: a field of red-brown paint under the bars of a crossing


def along(line: LineString, kind: int, dash: float, gap: float, width: float) -> list[tuple]:
    """A painted line cut into pieces that follow it."""
    out, s = [], gap / 2
    while s + dash <= line.length:
        a, b = line.interpolate(s), line.interpolate(s + dash)
        out.append((kind, (a.x + b.x) / 2, (a.y + b.y) / 2, heading(b.x - a.x, b.y - a.y), math.dist(a.coords[0], b.coords[0]), width))
        s += dash + gap
    return out


def zebras(crossings) -> list[tuple]:
    out = []
    for c in crossings:
        if not c.paint:
            continue
        dx, dy = c.along
        for a, b in c.parts:
            across = math.dist(a, b)
            n = max(2, int((across - 0.2) // 1.0))
            u = ((b[0] - a[0]) / across, (b[1] - a[1]) / across)
            first = (across - (n - 1) * 1.0) / 2
            if c.paint == 'red':
                out.append((RED, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, heading(dx, dy), LENGTH + 0.6, across - 0.1))
            for k in range(n):
                s = first + k * 1.0
                out.append((BAR, a[0] + u[0] * s, a[1] + u[1] * s, heading(dx, dy), LENGTH, 0.5))
    return out


def paint(layout) -> list[tuple]:
    out = zebras(layout.crossings)

    # ---- lines between lanes: away from junctions and crossings
    painted = [c for c in layout.crossings if c.paint]
    quiet = union([c.line.buffer(LENGTH / 2 + 1.0, cap_style='flat') for c in painted])
    at_arm = collections.defaultdict(list)
    for l in layout.lanes:
        if l.arm is not None:
            at_arm[l.arm.id].append(l)
    for a in layout.wide.arms:
        r = a.road
        if not a.forward or r.rank < 3 or a.line.length < 16 or not a.line.intersects(CLOSE):
            continue
        centre = round_corners(a.pts, 14.0)
        start, end = 9.0, a.line.length - 9.0
        mine = at_arm[a.id] + (at_arm[a.twin.id] if a.twin is not None else [])
        if mine and not r.ring:
            s = [a.line.project(Point(q)) for l in mine for q in (l.pts[0], l.pts[-1])]
            start, end = max(min(s), 3.0), min(max(s), a.line.length - 3.0)
        if end - start < 8:
            continue
        n = r.ahead + r.back
        w = min((r.width - 0.5) / n, 3.5)
        if r.ring:
            continue
        offsets = [(i - n / 2) * w for i in range(1, n)] if r.oneway else [0.0] + [k * w for i in range(1, r.ahead) for k in (i, -i)]
        for off in offsets:
            line = LineString(beside(centre, off)) if off else LineString(centre)
            line = substring(line, start, min(end, line.length)).difference(quiet)
            for part in lines(line):
                if part.length < 4:
                    continue
                middle = off == 0 and not r.oneway
                if middle and r.rank < 5:
                    if part.length > 24:
                        out += along(part, DASH, 2.0, 4.0, 0.11)
                    continue
                # solid in front of the stop line, dashed before
                tail = min(18.0, part.length / 3)
                out += along(substring(part, 0, part.length - tail), DASH, 3.0, 6.0 if not middle else 3.0, 0.13)
                out += along(substring(part, part.length - tail, part.length), SOLID, 2.0, 0.0, 0.13)
        # edges of the wide streets
        if r.rank >= 5 and r.oneway:
            for off in (-r.width / 2 + 0.25, r.width / 2 - 0.25):
                line = LineString(beside(centre, off))
                for part in lines(substring(line, start, min(end, line.length)).difference(quiet)):
                    out += along(part, SOLID, 4.0, 0.0, 0.12)

    # ---- where lanes end: stop line or give-way, and arrows
    for l in layout.lanes:
        if l.arm is None or l.arm.b is None or not l.next or l.arm.road.ring or not CLOSE.contains(Point(l.pts[-1])):
            continue
        turns = [t for t in l.next]
        waits = any(t.gives for t in turns)
        d = l.pts[-1] - l.pts[-2]
        d = d / np.hypot(*d)
        h, e = heading(*d), l.pts[-1]
        to_ring = any(t.target is not None and t.target.kind == 'roundabout' for t in turns)
        bars = min((c.line.distance(Point(e)) for c in painted), default=99) < 6
        if to_ring:
            out.append((GIVE, e[0] - d[0] * 0.3, e[1] - d[1] * 0.3, h, 0.6, l.width - 0.4))
        elif bars or (waits and l.rank >= 3):
            out.append((STOP, e[0] - d[0] * 0.3, e[1] - d[1] * 0.3, h, 0.4, l.width - 0.2))
        if l.rank >= 5 and l.line.length > 30 and len(turns) == 1 and l.arm.lanes > 1 and not to_ring:
            for back in (9.0,):
                q = l.line.interpolate(l.line.length - back)
                v = tangent(l.line, l.line.length - back)
                out.append((ARROW, q.x, q.y, heading(*v), 4.2, 1.0))

    # ---- bays
    seen = set()
    for b in layout.rows + [b for b in layout.bays if b.long == LONG]:
        n = (-b.dy, b.dx)
        for s in (1, -1):
            x, y = b.x + n[0] * s * 1.25, b.y + n[1] * s * 1.25
            key = (round(x * 2), round(y * 2))
            if key not in seen:
                seen.add(key)
                out.append((BAY, x, y, heading(b.dx, b.dy), 4.9, 0.1))
    for b in layout.bays:
        if b.long == LONG:
            continue
        for s in (1, -1):
            x, y = b.x + b.dx * s * 2.8, b.y + b.dy * s * 2.8
            key = (round(x * 2), round(y * 2))
            if key not in seen:
                seen.add(key)
                out.append((BAY, x, y, heading(-b.dy, b.dx), 2.1, 0.1))
    return [m for m in out if abs(m[1]) < 680 and abs(m[2]) < 680]


def paint_outside(layout, belt) -> list[tuple]:
    """The main roads around the square: crossings, lines between the lanes, and stop lines."""
    out = zebras(belt.crossings)
    at_arm = collections.defaultdict(list)
    for l in layout.lanes:
        if l.arm is not None:
            at_arm[l.arm.id].append(l)
    for a in layout.wide.arms:
        r = a.road
        if not a.forward or r.rank < 5 or r.ring or a.line.length < 30 or a.id not in at_arm or not a.line.intersects(BELT):
            continue
        centre = round_corners(a.pts, 14.0)
        s = [a.line.project(Point(q)) for l in at_arm[a.id] for q in (l.pts[0], l.pts[-1])]
        start, end = max(min(s), 4.0), max(s)
        n = r.ahead + r.back
        w = min((r.width - 0.5) / n, 3.5)
        offsets = [(i - n / 2) * w for i in range(1, n)] if r.oneway else [0.0]
        for off in offsets:
            line = LineString(beside(centre, off)) if off else LineString(centre)
            out += along(substring(line, start, min(end, line.length)), DASH, 4.0, 8.0, 0.16)
    for l in layout.lanes:
        if l.arm is not None and l.arm.b is not None and l.rank >= 4 and not l.arm.road.ring and any(t.gives for t in l.next) and BELT.contains(Point(l.pts[-1])):
            d = l.pts[-1] - l.pts[-2]
            d = d / np.hypot(*d)
            to_ring = any(t.target.kind == 'roundabout' for t in l.next)
            out.append((GIVE if to_ring else STOP, *(l.pts[-1] - d * 0.3), heading(*d), 0.6 if to_ring else 0.45, l.width - 0.3))
    return [m for m in out if BELT.contains(Point(m[1], m[2]))]


# where the kerbs of the green strips are black and white: along the whole street at these places, x and y north, and on these roundabouts
BLACK_STREETS, BLACK_RINGS = [(197, 207), (-101, 101)], [(-235, 60), (-460, -188)]


def black_strips(layout):
    """The ground round the edges of these strips and islands."""
    roads = [r for r in layout.net.roads if r.rank >= 2]
    names = {min(roads, key=lambda r: r.line.distance(Point(q))).name for q in BLACK_STREETS}
    along = union([r.line.buffer(r.width / 2 + 2.0) for r in roads if r.name in names])
    return union([p.buffer(0.15) for p in polygons(layout.islands) if p.intersection(along).area > 0.15 * p.area or any(p.centroid.distance(Point(q)) < 12 and p.area > 90 for q in BLACK_RINGS)])


def kerbs(layout, edges: list[LineString]) -> list[tuple[LineString, str]]:
    """Red and white along the main streets and wherever nobody may stop, black and white on some green strips, grey everywhere else, as the survey saw it.
    No blue and white in this part of the city."""
    stops = [p.shape for p in points() if p['highway'] == 'bus_stop' and CLOSE.contains(p.shape)]
    streets = {n for a in layout.net.arms if a.road.rank >= 3 for n in (a.a, a.b)}
    busy = [Point(layout.net.at[n]).buffer(17) for n in layout.net.junctions() if n in streets]
    main = [r.line.buffer(r.width / 2 + 1.0, cap_style='flat') for r in layout.net.roads if r.rank >= 5]
    painted = [c for c in layout.crossings if c.paint]
    grey = union([c.line.buffer(LENGTH / 2 + 0.3, cap_style='square') for c in painted] + [layout.drives.buffer(0.4), layout.lots.buffer(0.4)])
    red = union([c.line.buffer(13) for c in painted] + busy + main + [s.buffer(12) for s in stops]).difference(grey)
    near_street = layout.street.buffer(0.3)
    whole = union(edges)
    black = black_strips(layout).difference(grey)
    out = [(l, 'blackwhite') for l in lines(shapely.line_merge(whole.intersection(black))) if l.length > 1.0]
    part = whole.intersection(red.difference(black).intersection(near_street.buffer(0.2)))
    out += [(l, 'redwhite') for l in lines(shapely.line_merge(part)) if l.length > 1.0]
    rest = whole.difference(union([l.buffer(0.005, cap_style='flat') for l, _ in out]))
    out += [(l, 'grey') for l in lines(shapely.line_merge(rest)) if l.length > 0.3]
    return out
