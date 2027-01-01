"""Parking bays: parallel ones cut into the pavement along quiet streets, rows across in the car parks."""
import collections
import math

import numpy as np
import shapely
from shapely.geometry import LineString, Point, Polygon

import survey
from geo import CLOSE, points, polygons, seed_of, tangent, union
from places import LANDMARKS

ALONG, DEEP = 5.6, 2.2       # parallel
WIDE, LONG = 2.5, 5.0        # in rows
SLANT = math.sin(math.radians(60)), math.cos(math.radians(60))      # slanted places stand like this to the street


class Bay:
    __slots__ = ('x', 'y', 'dx', 'dy', 'rect', 'street', 'long', 'share', 'ground', 'kerb')

    def __init__(self, x, y, dx, dy, length, width, street, share=None):
        """(dx, dy): where the front of the car points. `share`: how many of the places on this kerb are taken."""
        self.x, self.y, self.dx, self.dy, self.street, self.long, self.share, self.kerb = x, y, dx, dy, street, length, share, None
        a, s = np.array([dx, dy]) * length / 2, np.array([-dy, dx]) * width / 2
        c = np.array([x, y])
        self.rect = self.ground = Polygon([c - a - s, c + a - s, c + a + s, c - a + s])        # where the car stands, and what is cut out of the pavement


def by_importance(bays: list[Bay], most: int, near=None) -> list[tuple[int, Bay]]:
    """The places that hold a car first. In the square: in every street as many as in reality, then whole rows in the car parks; around it (`near`) whole rows and
    stretches of street, those closest to the square first. At the end come free places, for cars that look for one. With each the class it is in, 0 to 9:
    inside a class the map keeps neighbours together."""
    rows: dict[tuple, list] = {}
    for b in bays:
        size = 42.0 if b.street else 30.0
        rows.setdefault((b.x // size * size, b.y // size * size, round(math.atan2(b.dy, b.dx) * 2) if b.street else 9), []).append(b)

    def rank(row: tuple) -> float:
        x, y, way = row
        return (max(0.0, math.hypot(x, y) - near) / 700.0 if near else 0.0) + (0.9 if way == 9 else 0.75) * seed_of(x + way, y - way, 12)
    best = [b for row in sorted(rows, key=rank) for b in rows[row]]

    def free(b: Bay) -> bool:
        """Along a street always two together: a car needs the place in front to get in."""
        if not b.street:
            return seed_of(b.x, b.y, 13) < 0.12
        f = 1 if (b.dx, b.dy) > (0, 0) else -1
        k = math.floor((b.x * b.dx + b.y * b.dy) * f / (2 * ALONG)) if b.long == ALONG else 0
        return (seed_of(b.x // 40 * 3 + k * 7, b.y // 40 * 5 - k * 3, 13) if b.long == ALONG else seed_of(b.x, b.y, 13)) > b.share
    first, rest = [b for b in best if not free(b)], [b for b in best if free(b)]
    if not near:
        first.sort(key=lambda b: not b.street)
    first = first[:int(0.8 * most)]
    rest = rest[:most - len(first)]
    return [(9 * i // len(first), b) for i, b in enumerate(first)] + [(9, b) for b in rest]


def for_buses(places: list[tuple], ground, way, walls) -> list[Bay]:
    """Bays of 12 m where a bus stands in reality: only on asphalt, off the lanes, and none on another."""
    for s in (ground, walls):
        shapely.prepare(s)
    out: list[Bay] = []
    for x, y, dx, dy in places:
        b = Bay(x, y, dx, dy, 12.1, 2.65, False)
        if (b.rect.intersection(ground).area > 0.8 * b.rect.area and way.distance(b.rect) > 1.2 and not walls.intersects(b.rect)
                and not any(b.rect.intersects(o.rect) for o in out)):
            out.append(b)
    return out


def on_streets(net, street, drives_line, walls, crossings, islands) -> list[Bay]:
    stops = [p.shape for p in points() if p['highway'] == 'bus_stop' and CLOSE.contains(p.shape)]
    forbidden = union([c.line.buffer(9 if c.paint else 3) for c in crossings] + [s.buffer(13) for s in stops] + [islands.buffer(0.3)]
                      + [Point(x, -z).buffer(1.6) for name, x, z, *_ in LANDMARKS if name.startswith('lattice')])
    for s in (street, forbidden, drives_line, walls):
        shapely.prepare(s)
    out: list[Bay] = []
    taken, cars = [], {}        # for every kerb: how many cars stand there in reality
    for a in net.arms:
        r = a.road
        if not a.forward or r.ring or r.rank not in (2, 3, 5, 7) or a.line.length < 24:
            continue
        half = r.rank >= 5 and r.oneway     # one half of a wide street: cars stand on its right side, on the left is the green strip
        for side in (1, -1):                # 1: on the right
            # where nobody has looked it is like elsewhere: no car on more than half of all sides, on the others a third of the kerb
            guess = 'along' if r.rank <= 5 and (side == 1 or not half) and seed_of(*a.pts[0], side + 5) > 0.55 else 'none'
            row = 0
            limit = 3 + int(seed_of(*a.pts[-1], side + 9) * 2)
            s = 6.0
            while s < a.line.length - 6.0:
                kind, share, kerb, length = survey.parked(a.line.interpolate(s + ALONG / 2), tangent(a.line, s + ALONG / 2), side) or (guess, 0.33, (a.id, side), a.line.length)
                if row >= limit * (1 if kind == 'along' else 2) or kind == 'none':
                    row, s = 0, s + 2.0      # room for a tree
                    continue
                for how in (kind,) if kind == 'along' else (kind, 'along'):
                    step = ALONG if how == 'along' else WIDE if how == 'across' else WIDE / SLANT[0]
                    q, d = a.line.interpolate(s + step / 2), tangent(a.line, s + step / 2)
                    n = (d[1] * side, -d[0] * side)
                    f = 1 if side == 1 or r.oneway else -1          # the way the cars on this side drive
                    deep = DEEP if how == 'along' else LONG if how == 'across' else LONG * SLANT[0] + WIDE * SLANT[1]
                    off = r.width / 2 + deep / 2
                    x, y = q.x + n[0] * off, q.y + n[1] * off
                    if how == 'along':
                        bay = Bay(x, y, d[0] * f, d[1] * f, ALONG, DEEP, True, share)
                    elif how == 'across':
                        out_ = 1 if seed_of(x, y, 3) < 0.8 else -1      # most drive in forwards
                        bay = Bay(x, y, n[0] * out_, n[1] * out_, LONG, WIDE, True, share)
                    else:
                        bay = Bay(x, y, n[0] * SLANT[0] + d[0] * f * SLANT[1], n[1] * SLANT[0] + d[1] * f * SLANT[1], LONG, WIDE, True, share)
                        bay.ground = Bay(x, y, d[0], d[1], step, deep, True).rect
                    inner = bay.ground.buffer(-0.15)
                    bent = abs(np.cross((*d, 0), (*tangent(a.line, s), 0))[2]) > 0.1
                    if not (bent or inner.intersects(street) or bay.ground.intersects(forbidden) or bay.ground.distance(drives_line) < 3.4
                            or bay.ground.distance(walls) < 1.9):
                        bay.kerb = kerb
                        cars[kerb] = share * max(length - 12, 6) / step
                        out.append(bay)
                        taken.append(bay.ground)
                        row += 1
                        s += step
                        break
                else:
                    s += 1.4
                    row = 0
    # no bay twice where two streets run close together
    tree, keep = shapely.STRtree(taken), []
    dead = set()
    for i, bay in enumerate(out):
        if any(j < i and j not in dead and taken[i].intersection(taken[j]).area > 0.2 for j in tree.query(taken[i])):
            dead.add(i)
        else:
            keep.append(bay)
    # crossings, stops and ways in leave room for fewer places than there are metres: so more of these are taken
    size = collections.Counter(b.kerb for b in keep)
    for b in keep:
        b.share = min(0.95, cars[b.kerb] / size[b.kerb])
    return keep


def in_lots(net, lots, street, walls, pavement, frame=CLOSE) -> tuple[list[Bay], list[Bay]]:
    """Rows on both sides of the mapped aisles, and rows of our own where no aisle is mapped. Every twelfth place is a bed with a tree."""
    out: list[Bay] = []
    beds: list[Bay] = []
    solid = union([street, pavement, walls.buffer(0.7)])
    shapely.prepare(solid)
    drives = union([LineString(r.line.coords).buffer(r.width / 2 - 0.1, cap_style='flat') for r in net.roads if r.rank == 1])
    shapely.prepare(drives)
    cells: dict[tuple, list] = {}

    def add(bay: Bay, home, bed=False) -> bool:
        if bay.rect.intersects(solid) or bay.rect.intersection(drives).area > 0.3 or (home is not None and bay.rect.difference(home).area > 0.8):
            return False
        key = (int(bay.x // 6), int(bay.y // 6))
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                for other in cells.get((key[0] + i, key[1] + j), ()):
                    if bay.rect.intersection(other).area > 0.15:
                        return False
        cells.setdefault(key, []).append(bay.rect)
        (beds if bed else out).append(bay)
        return True

    roomy = lots.buffer(1.2)
    aisles = [r for r in net.roads if r.aisle]
    for r in aisles:
        line = r.line.simplify(0.6)
        c = list(line.coords)
        for a, b in zip(c, c[1:]):
            length = math.dist(a, b)
            if length < 7:
                continue
            d = ((b[0] - a[0]) / length, (b[1] - a[1]) / length)
            for side in (1, -1):
                n = (d[1] * side, -d[0] * side)
                for k in range(int((length - 2) / WIDE)):
                    s = 1.0 + (k + 0.5) * WIDE
                    off = r.width / 2 + LONG / 2
                    x, y = a[0] + d[0] * s + n[0] * off, a[1] + d[1] * s + n[1] * off
                    if not frame.contains(Point(x, y)):
                        continue
                    f = 1 if seed_of(x, y, 3) < 0.8 else -1    # most drive in forwards
                    add(Bay(x, y, n[0] * f, n[1] * f, LONG, WIDE, False), roomy if lots.distance(Point(x, y)) < 8 else None, k % 12 == 5)
    ways_in = union([r.line for r in aisles])
    for lot in polygons(lots):
        if lot.area < 180 or ways_in.distance(lot.representative_point()) < 14 and ways_in.intersection(lot).length > 15:
            continue
        rect = list(lot.minimum_rotated_rectangle.exterior.coords)
        a, b, c = np.array(rect[0]), np.array(rect[1]), np.array(rect[2])
        if np.hypot(*(b - a)) < np.hypot(*(c - b)):
            a, b, c = b, c, np.array(rect[3])
        u, v = (b - a) / np.hypot(*(b - a)), (c - b) / np.hypot(*(c - b))
        long, deep = np.hypot(*(b - a)), np.hypot(*(c - b))
        rows, at = [], 0.0
        while at + LONG <= deep:            # bays, aisle, bays, bays, aisle, bays …
            k = len(rows) % 2
            rows.append((at + LONG / 2, -1 if k == 0 else 1))
            at += LONG + (6.0 if k == 0 else 0.0)
        for off, f in rows:
            for i in range(int((long - 1.0) / WIDE)):
                q = a + u * (0.5 + (i + 0.5) * WIDE) + v * off
                add(Bay(q[0], q[1], v[0] * f, v[1] * f, LONG, WIDE, False), lot.buffer(0.4), i % 12 == 5)
    return out, beds
