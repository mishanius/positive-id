"""Trees and street furniture: what the map knows first, the rest where a gardener or the city would have put it.

Headings of props: street_lamp, bus_stop, sign_post, recycling_bin, kiosk_awning and scaffold look at the road or away from
their wall, traffic_light looks at the drivers who wait for it, bench looks where a person sitting on it looks.
"""
import collections
import math

import numpy as np
import shapely
from shapely.geometry import LineString, Point, Polygon

from geo import CLOSE, HALF, NEAR, SQUARE, areas, heading, lines, points, polygons, seed_of, tangent, union, ways

SPECIES = ['date_palm', 'washington_palm', 'ficus', 'broadleaf', 'cypress', 'olive', 'bush', 'hedge']
SPACE = {'date_palm': 6.0, 'washington_palm': 4.5, 'ficus': 6.0, 'broadleaf': 5.5, 'cypress': 2.6, 'olive': 4.6, 'bush': 1.5, 'hedge': 1.6}
WALL = {'date_palm': 2.4, 'washington_palm': 1.6, 'ficus': 2.8, 'broadleaf': 2.6, 'cypress': 1.2, 'olive': 2.2, 'bush': 0.8, 'hedge': 0.6}
FRAME = SQUARE.buffer(78, join_style='mitre')
MOST = 2560         # trees in the square, for the sake of phones


class Places:
    """Keeps things apart from each other."""

    def __init__(self, cell=8.0):
        self.cell, self.box = cell, {}

    def free(self, x, y, r) -> bool:
        i, j = int(x // self.cell), int(y // self.cell)
        for a in range(i - 1, i + 2):
            for b in range(j - 1, j + 2):
                for u, v, s in self.box.get((a, b), ()):
                    if (u - x) ** 2 + (v - y) ** 2 < ((r + s) / 2) ** 2:
                        return False
        return True

    def put(self, x, y, r) -> None:
        self.box.setdefault((int(x // self.cell), int(y // self.cell)), []).append((x, y, r))


def kerb_points(low, step: float, offset: float, start=0.5):
    """Points beside the kerb on the pavement: (x, y, direction to the road, metres along)."""
    for p in polygons(low):
        p = shapely.geometry.polygon.orient(p, 1.0)
        for ring in (p.exterior, *p.interiors):
            line = LineString(ring.coords)
            s = step * start
            while s < line.length:
                q, d = line.interpolate(s), tangent(line, s)
                out = (d[1], -d[0])
                yield q.x + out[0] * offset, q.y + out[1] * offset, (-out[0], -out[1]), s
                s += step


class Things:
    def __init__(self, layout, walks):
        self.l, self.w = layout, walks
        self.trees, self.props = [], []
        self.places = Places()
        self.low = union([layout.asphalt, layout.strips, layout.lots]).difference(layout.tree_beds)
        self.street = union([layout.street, layout.strips])
        nodes = walks.nodes
        self.paths = union([LineString([nodes[a], nodes[b]]) for a, b, _ in walks.edges])
        self.doors = shapely.multipoints([(d[0], d[1]) for d in walks.doors])
        self.hard = union([layout.market, layout.court, layout.playground, layout.track, layout.seats, layout.refuges.buffer(0.4), layout.water.buffer(6), layout.lake.buffer(0.8)])
        self.lawn = union([layout.park, layout.garden, layout.islands]).difference(union([self.low, layout.walls, self.hard]))
        for s in (self.low, self.street, self.paths, self.doors, self.hard, layout.walls, layout.pavement, layout.islands, layout.plaza,
                  layout.path, self.lawn, layout.beach, layout.promenade, layout.park):
            shapely.prepare(s)
        self.tally, self.phase, self.origin = collections.Counter(), '', []
        self.signs_and_lamps()      # what has to stand in one certain place comes first
        self.plant()
        self.furnish()

    # ------------------------------------------------------------------------------------------------ trees

    def tree(self, x, y, kind, scale, path_gap=0.7, road_gap=0.35, spacing=None) -> bool:
        p = Point(x, y)
        r = spacing or SPACE[kind] * max(scale, 0.75)
        if not FRAME.contains(p) or not self.places.free(x, y, r):
            return False
        if (self.low.distance(p) < road_gap or self.l.walls.distance(p) < WALL[kind] or self.paths.distance(p) < path_gap
                or self.doors.distance(p) < 2.6 or self.hard.intersects(p)):
            return False
        self.places.put(x, y, r)
        self.trees.append((x, y, SPECIES.index(kind), round(scale, 2), round(seed_of(x, y, 11) * 2 * math.pi, 2)))
        self.tally[self.phase] += SQUARE.contains(p)
        self.origin.append(self.phase)
        return True

    def plant(self) -> None:
        """About 2,300 in the square: large crowns where people walk and live, open ground left open."""
        l = self.l
        self.phase = 'mapped'
        # ---- mapped ones
        for p in points():
            if p['natural'] == 'tree' and FRAME.contains(p.shape):
                self.tree(p.shape.x, p.shape.y, 'broadleaf', 0.9 + 0.4 * seed_of(p.shape.x, p.shape.y), 0.5)
        for w in ways('land'):
            if w['natural'] == 'tree_row' and w.shape.intersects(FRAME):
                for s in np.arange(2, w.shape.length, 9.0):
                    q = w.shape.interpolate(s)
                    self.tree(q.x, q.y, 'ficus', 1.0 + 0.3 * seed_of(q.x, q.y), 0.5)
        self.phase = 'islands'
        for isle in polygons(l.islands):
            if l.is_green(isle):
                self.plant_island(isle)
            elif isle.area > 40:
                c = isle.representative_point()
                self.tree(c.x, c.y, 'washington_palm', 1.05, 0.7, 1.2)
        self.phase = 'promenade'
        # ---- the walks by the sea: palms in the beds and in a row, one row beside the running track
        for bed in polygons(l.beds):
            c, line = bed.centroid, max(lines(bed.minimum_rotated_rectangle.exterior), key=lambda q: q.length)
            ring = list(line.coords)
            i = max(range(4), key=lambda k: math.dist(ring[k], ring[k + 1]))
            d = np.array(ring[i + 1]) - np.array(ring[i])
            d /= np.hypot(*d)
            for t in (-4.2, 0.0, 4.2):
                self.tree(c.x + d[0] * t, c.y + d[1] * t, 'washington_palm' if t else 'date_palm', 1.0 + 0.2 * seed_of(c.x, t), 0.5, 0.4, 3.6)
            for t in (-2.2, 2.2):
                self.tree(c.x + d[0] * t, c.y + d[1] * t, 'bush', 1.0, 0.5, 0.4, 1.6)
        row = l.beach_walk[1].offset_curve(5.0 if l.beach_walk[1].offset_curve(5).distance(l.water) > l.beach_walk[1].offset_curve(-5).distance(l.water) else -5.0)
        for s in np.arange(4, row.length, 9.5):
            q = row.interpolate(s + 2.6 * seed_of(s, 1, 65))
            if seed_of(q.x, q.y, 66) > 0.14:
                self.tree(q.x, q.y, 'date_palm', 0.85 + 0.4 * seed_of(q.x, q.y), 0.8)
        track = l.track.boundary
        for s in np.arange(3, track.length, 1.5):
            q = track.interpolate(s)
            if l.sport_walk.distance(q) > 5.2:        # the side of the road
                d = tangent(track, s) if track.geom_type == 'LineString' else (0, 1)
                near = shapely.ops.nearest_points(l.street, q)[0]
                gap = q.distance(near)
                if gap > 1.8:
                    self.tree(q.x + (near.x - q.x) / gap * 0.9, q.y + (near.y - q.y) / gap * 0.9, 'washington_palm', 1.0 + 0.2 * seed_of(q.x, q.y), 0.5, 0.4, 8.6)
        self.phase = 'car parks'
        for bed in polygons(l.tree_beds):
            self.tree(bed.centroid.x, bed.centroid.y, 'ficus' if seed_of(bed.centroid.x // 60, bed.centroid.y // 60, 16) < 0.6 else 'broadleaf',
                      0.85 + 0.25 * seed_of(bed.centroid.x, bed.centroid.y), 0.4, 0.3, 5.0)
        self.phase = 'dunes'
        self.scatter(l.scrub, 7.5, lambda x, y: 'bush' if seed_of(x, y, 23) < 0.15 else None, 2.0)
        self.phase = 'streets'
        self.street_rows()
        self.phase = 'gardens'
        self.scatter(l.garden.difference(l.park), 5.4, self.garden_kind, 7.4)
        self.phase = 'park'
        self.scatter(l.park.difference(l.islands), 6.0, self.park_kind, 7.0)
        self.phase = 'school'
        self.scatter(l.school, 9.0, lambda x, y: 'ficus' if seed_of(x, y, 21) < 0.4 else None, 9.0)
        self.phase = 'hedges'
        # ---- some gardens have a hedge along the pavement
        edge = l.pavement.buffer(0.6).boundary.intersection(self.lawn.difference(l.park).difference(l.islands)).intersection(SQUARE)
        for part in lines(edge):
            if part.length < 7 or seed_of(*part.coords[0], 13) > 0.09:
                continue
            for s in np.arange(1.0, min(part.length - 0.6, 26), 1.72):
                q, d = part.interpolate(s), tangent(part, s)
                if self.tree(q.x, q.y, 'hedge', 0.95 + 0.1 * seed_of(q.x, q.y, 3), 0.75, 0.35, 1.5):
                    self.trees[-1] = (*self.trees[-1][:4], round(heading(*d), 2))
        self.thin_out()
        self.scenery()

    def thin_out(self) -> None:
        """Too many: gardens and park lose some, evenly."""
        spare = [i for i, t in enumerate(self.trees) if self.origin[i] in ('gardens', 'park', 'dunes') and SQUARE.contains(Point(t[0], t[1]))]
        spare.sort(key=lambda i: seed_of(self.trees[i][0], self.trees[i][1], 24))
        gone = set(spare[:max(0, sum(self.tally.values()) - MOST)])
        for i in gone:
            self.tally[self.origin[i]] -= 1
        self.trees = [t for i, t in enumerate(self.trees) if i not in gone]

    def street_rows(self) -> None:
        """Trees along the pavements as they stand after thirty years: some streets have none, some are dense; one kind in most of a
        street with a few strangers in it, gaps where some have died, doubles, old ones beside new ones, not all of them in line."""
        l = self.l
        roads = [r for r in l.net.roads if r.rank >= 2]
        near = shapely.STRtree([r.line for r in roads])
        for p in polygons(self.street):
            p = shapely.geometry.polygon.orient(p, 1.0)
            for ring in (p.exterior, *p.interiors):
                line = LineString(ring.coords)
                s, strangers, strange = 2.0 + 6.0 * seed_of(*ring.coords[0], 50), 0, 'broadleaf'
                while s < line.length:
                    q, d = line.interpolate(s), tangent(line, s)
                    r = roads[near.nearest(q)]
                    dice = lambda k: seed_of(q.x * 3.7, q.y * 3.1, 100 + k)
                    street = sum(map(ord, r.name)) or r.id % 9973
                    side = seed_of(street, s // 210, 61)              # this stretch of this side
                    if seed_of(street, r.rank, 62) < 0.16 or side < 0.27:
                        s += 9.0
                        continue
                    step = (5.0 + 3.5 * dice(0)) if side > 0.72 else (6.0 + 8.0 * dice(0))
                    if dice(1) < 0.15:
                        s += step * (1 + int(dice(2) * 4))            # one to four are missing
                        continue
                    h = seed_of(street, r.rank, 6)
                    kind = 'date_palm' if r.rank >= 5 and h > 0.55 else 'ficus' if h < 0.6 else 'broadleaf' if h < 0.85 else 'washington_palm'
                    if strangers:
                        strangers, kind = strangers - 1, strange
                    elif dice(3) < 0.08:
                        strangers = 1 + int(dice(4) * 2)
                        strange = kind = [k for k in ('ficus', 'broadleaf', 'olive', 'washington_palm', 'cypress') if k != kind][int(dice(5) * 4)]
                    age = dice(6)
                    size = 0.5 + 0.25 * dice(7) if age < 0.2 else 0.85 + 0.35 * dice(7) if age < 0.72 else 1.25 + 0.35 * dice(7)
                    # near the kerb, or behind the people who walk there
                    off = 0.45 + 0.6 * dice(8) if dice(9) < 0.8 else 1.95 + 0.75 * dice(8)

                    def put(along, off, size, room=None):
                        c, e = line.interpolate(along), tangent(line, along)
                        x, y = c.x + e[1] * off, c.y - e[0] * off
                        t = Point(x, y)
                        if l.pavement.contains(t) and not l.islands.contains(t) and not self.close_crossings(t):
                            return self.tree(x, y, kind, size, 0.42, 0.3, room or min(4.6, step * 0.8))
                        return False
                    if put(s, off, size) and dice(10) < 0.1:
                        put(s + 2.3 + 1.4 * dice(11), 0.45 + 0.55 * dice(12), 0.55 + 0.5 * dice(13), 0.6)      # a double
                    s += step

    def plant_island(self, isle) -> None:
        """The green strips of the boulevards and the middle of the roundabouts."""
        wide, c = 2 * isle.area / isle.length, isle.centroid
        if wide < 1.1:
            return
        if isle.area / (isle.convex_hull.area + 1e-6) > 0.9 and isle.length ** 2 / isle.area < 15.5:
            r = math.sqrt(isle.area / math.pi)
            kind = 'date_palm' if seed_of(c.x, c.y) < 0.6 else 'washington_palm'
            self.tree(c.x, c.y, 'olive' if r < 6 else kind, 1.2)
            n = int(2 * math.pi * (r - 3.4) / 9.0)
            for k in range(n if r > 7.5 else 0):
                a = 2 * math.pi * k / n
                self.tree(c.x + (r - 3.4) * math.cos(a), c.y + (r - 3.4) * math.sin(a), kind, 0.95 + 0.2 * seed_of(k, r))
            m = int(2 * math.pi * (r - 1.4) / 4.4)
            for k in range(m):
                a = 2 * math.pi * k / m
                self.tree(c.x + (r - 1.4) * math.cos(a), c.y + (r - 1.4) * math.sin(a), 'bush', 0.8 + 0.4 * seed_of(k, c.x), 0.5)
            return
        box = isle.minimum_rotated_rectangle.exterior.coords
        a, b, d = np.array(box[0]), np.array(box[1]), np.array(box[2])
        if np.hypot(*(b - a)) < np.hypot(*(d - b)):
            a, b, d = b, d, np.array(box[3])
        u, v = (b - a) / np.hypot(*(b - a)), (d - b) / np.hypot(*(d - b))
        long, deep = np.hypot(*(b - a)), np.hypot(*(d - b))
        kind = 'washington_palm' if seed_of(c.x // 300, c.y // 300, 2) < 0.4 else 'date_palm'
        step = 10.5 if kind == 'date_palm' else 9.0

        def across(s):
            return [q for q in lines(LineString([a + u * s - v, a + u * s + v * (deep + 1)]).intersection(isle)) if q.length > 1.8]
        s, k = step * (0.3 + 0.7 * seed_of(c.x, c.y, 70)), 0
        while s < long:
            k += 1
            dice = lambda i: seed_of(c.x + k * 7.3, c.y - k * 3.1, 70 + i)
            if dice(1) < 0.12:
                s += step * (1 + int(3 * dice(2)))      # one to three are gone
                continue
            for part in across(s):
                for t in [0.42 + 0.16 * dice(3)] if part.length < 9 else [0.2 + 0.08 * dice(3), 0.74 + 0.08 * dice(4)]:
                    q = part.interpolate(t, normalized=True)
                    if seed_of(q.x, q.y, 64) < 0.08:
                        continue
                    young = seed_of(q.x, q.y, 65) < 0.17
                    self.tree(q.x, q.y, kind, 0.55 + 0.2 * dice(5) if young else 0.88 + 0.4 * seed_of(q.x, q.y, 1), 1.0, 0.5, 3.4)
            here = s
            s += 4.2 if dice(6) < 0.09 else step * (0.68 + 0.75 * dice(7))      # now and then two close together
            for part in across((here + s) / 2):
                if seed_of(here // 40, c.x, 5) < 0.18:
                    q = part.interpolate(0.35 + 0.3 * dice(8), normalized=True)
                    self.tree(q.x, q.y, 'bush', 0.85 + 0.4 * seed_of(q.x, q.y, 2), 0.8)

    def close_crossings(self, p):
        if not hasattr(self, '_crossings'):
            self._crossings = shapely.STRtree([c.line for c in self.l.crossings])
        return len(self._crossings.query(p, predicate='dwithin', distance=4.5)) > 0

    def garden_kind(self, x, y):
        r = seed_of(x, y, 20)
        for kind, share in (('broadleaf', .047), ('ficus', .043), ('olive', .014), ('washington_palm', .012), ('cypress', .010), ('date_palm', .008), ('bush', .008)):
            r -= share
            if r < 0:
                return kind
        return None

    def park_kind(self, x, y):
        # groves with open meadows between them
        grove = math.sin(x / 23.0 + 1.3) + math.sin(y / 19.0 + 0.4) + 0.8 * math.sin((x + y) / 37.0)
        r = seed_of(x, y, 22)
        if grove > 1.38:
            return 'broadleaf' if r < .27 else 'ficus' if r < .41 else 'olive' if r < .50 else 'date_palm' if r < .53 else None
        return 'olive' if r < .012 else 'broadleaf' if r < .03 else 'bush' if r < .04 else None

    def scatter(self, shape, step, kind_at, apart) -> None:
        for part in polygons(shape):
            if not part.intersects(FRAME):
                continue
            x0, y0, x1, y1 = part.intersection(FRAME).bounds
            shapely.prepare(part)
            for i in range(math.floor(x0 / step), math.ceil(x1 / step)):
                for j in range(math.floor(y0 / step), math.ceil(y1 / step)):
                    x, y = (i + 0.1 + 0.8 * seed_of(i, j, 31)) * step, (j + 0.1 + 0.8 * seed_of(i, j, 32)) * step
                    p = Point(x, y)
                    if not part.contains(p) or self.l.pavement.contains(p) or self.l.path.contains(p) or self.l.plaza.contains(p):
                        continue
                    if not SQUARE.contains(p) and seed_of(i // 4, j // 4, 34) < 0.6:   # outside only groups
                        continue
                    kind = kind_at(x, y)
                    if kind:
                        scale = 0.9 + 0.55 * seed_of(x, y, 33)
                        self.tree(x, y, kind, scale, spacing=apart * scale if kind != 'bush' else None)

    def scenery(self) -> None:
        """Groups in the parks and gardens around the square, thinner with the distance."""
        land = areas('land')
        green = union([a.shape for a in land if a['leisure'] in ('park', 'garden') or a['landuse'] in ('orchard', 'forest', 'grass')])
        far = [h for h in self.l.houses if not h.near]
        solid = union([h.p.buffer(3) for h in far] + [r.line.buffer(r.width / 2 + 1.5) for r in self.l.far_roads] + [self.l.water])
        yards = union([h.p.buffer(18) for h in far if h.p.area > 200])
        shapely.prepare(solid)
        home = union([green, yards])
        shapely.prepare(home)
        n = 0
        for i in range(-40, 40):
            for j in range(-40, 40):
                cx, cy = (i + seed_of(i, j, 95)) * 38, (j + seed_of(i, j, 96)) * 38
                r = max(abs(cx), abs(cy))
                if r < NEAR + 6 or seed_of(i, j, 97) > 0.5 - 0.34 * (r - NEAR) / 840 or not home.contains(Point(cx, cy)):
                    continue
                kind = ['ficus', 'broadleaf', 'broadleaf', 'washington_palm', 'olive'][int(seed_of(i, j, 98) * 5)]
                for k in range(2 + int(seed_of(i, j, 99) * 4)):
                    a, q = 2.4 * k + cx, 3.5 + 4.2 * k ** 0.5
                    x, y = cx + q * math.cos(a), cy + q * math.sin(a)
                    if not solid.contains(Point(x, y)) and max(abs(x), abs(y)) > NEAR and self.places.free(x, y, 6):
                        self.places.put(x, y, 6)
                        self.trees.append((x, y, SPECIES.index(kind), round(1.0 + 0.4 * seed_of(x, y, 94), 2), round(seed_of(x, y, 11) * 6.28, 2)))
                        n += 1

    # ------------------------------------------------------------------------------------------------ props

    def prop(self, name, x, y, direction, size=0.6, road_gap=0.25, path_gap=0.5, wall_gap=0.25) -> bool:
        p = Point(x, y)
        if (not FRAME.contains(p) or self.low.distance(p) < road_gap or self.l.walls.distance(p) < wall_gap
                or (path_gap and self.paths.distance(p) < path_gap) or self.doors.distance(p) < 1.3 or not self.places.free(x, y, size)):
            return False
        self.places.put(x, y, size)
        self.props.append((name, round(x, 2), round(y, 2), round(heading(*direction), 3)))
        return True

    def beside_road(self, p: Point, offset: float):
        """The nearest place on the pavement, `offset` behind the kerb, and the direction to the road."""
        edge = self.street.boundary
        s = edge.project(p) if edge.geom_type == 'LineString' else None
        q = shapely.ops.nearest_points(edge, p)[0] if s is None else edge.interpolate(s)
        best = None
        for a in np.linspace(0, 2 * math.pi, 48, endpoint=False):
            t = Point(q.x + math.cos(a) * 0.6, q.y + math.sin(a) * 0.6)
            gap = self.street.distance(t)
            if best is None or gap > best[0]:
                best = (gap, math.cos(a), math.sin(a))
        _, u, v = best
        return q.x + u * offset, q.y + v * offset, (-u, -v)

    def signs_and_lamps(self) -> None:
        l = self.l
        node = lambda key, value: [p.shape for p in points() if p[key] == value and FRAME.contains(p.shape)]
        # ---- bus stops, signals, lamps
        for p in node('highway', 'bus_stop'):
            for offset in (2.3, 2.8, 1.8, 3.4):
                x, y, d = self.beside_road(p, offset)
                if self.prop('bus_stop', x, y, d, 5.6, 1.0, 0.0, 0.8):
                    self.prop('sign_post', x + d[1] * 3.0 + d[0] * (offset - 0.6), y - d[0] * 3.0 + d[1] * (offset - 0.6), d, 0.4, 0.25, 0.2)
                    self.prop('litter_bin', x - d[1] * 2.6, y + d[0] * 2.6, d, 0.5, 0.4, 0.2)
                    break
        signals = union([p.buffer(30) for p in node('highway', 'traffic_signals')])
        done = set()
        for lane in l.lanes:
            if lane.arm is None or lane.arm.b is None or lane.index != lane.arm.lanes - 1 or lane.arm.road.ring or lane.arm.id in done:
                continue
            e, d = lane.pts[-1], lane.pts[-1] - lane.pts[-2]
            d = d / np.hypot(*d)
            if signals.contains(Point(e)):
                done.add(lane.arm.id)
                for right in np.arange(lane.width / 2 + 0.5, 11, 0.3):
                    if self.prop('traffic_light', e[0] + d[1] * right, e[1] - d[0] * right, (-d[0], -d[1]), 0.5, 0.35, 0.2):
                        break
        for p in node('highway', 'street_lamp'):
            x, y, d = self.beside_road(p, 0.6)
            if math.hypot(x - p.x, y - p.y) > 6:
                x, y, d = p.x, p.y, (0, -1)
            self.prop('street_lamp', x, y, d, 1.2, 0.25, 0.3)
        for i, (x, y, d, s) in enumerate(kerb_points(self.street, 2.0, 0.6)):
            p = Point(x, y)
            if l.pavement.contains(p) and not l.islands.contains(p):
                self.lamp(x, y, d, 31.0)
        for f in l.foot:
            if f.shape.intersects(FRAME) and (l.park.intersects(f.shape) or f['highway'] == 'pedestrian'):
                for s in np.arange(6, f.shape.length, 3.0):
                    q, d = f.shape.interpolate(s), tangent(f.shape, s)
                    off = 3.6 if f['highway'] == 'pedestrian' else 1.7
                    self.lamp(q.x + d[1] * off, q.y - d[0] * off, (-d[1], d[0]), 30.0)

    def furnish(self) -> None:
        l = self.l
        for x, y, d in l.stalls:
            self.prop('beach_umbrella', x, y, d, 2.4, 1.0, 1.2, 1.5)
        node = lambda key, value: [p.shape for p in points() if p[key] == value and FRAME.contains(p.shape)]
        # ---- benches and bins
        def bench(x, y):
            p = Point(x, y)
            q = shapely.ops.nearest_points(self.paths, p)[0]
            d = (q.x - x, q.y - y) if 0.3 < p.distance(q) < 12 else (0, -1)
            return self.prop('bench', x, y, d, 1.8, 0.8, 0.75, 0.6)
        for p in node('amenity', 'bench'):
            bench(p.x, p.y) or bench(p.x + 0.9, p.y) or bench(p.x - 0.9, p.y) or bench(p.x, p.y + 0.9)
        for f in l.foot:
            if not f.shape.intersects(FRAME) or not (f['highway'] == 'pedestrian' or l.park.intersects(f.shape)):
                continue
            off = 2.3 if f['highway'] == 'pedestrian' else 1.6
            for s in np.arange(9, f.shape.length, 34.0):
                q, d = f.shape.interpolate(s), tangent(f.shape, s)
                side = 1 if seed_of(q.x, q.y, 41) < 0.5 else -1
                if bench(q.x + d[1] * off * side, q.y - d[0] * off * side) and seed_of(q.x, q.y, 42) < 0.4:
                    self.prop('litter_bin', q.x + d[1] * off * side + d[0] * 1.5, q.y - d[0] * off * side + d[1] * 1.5, (0, -1), 0.5)
        for p in node('amenity', 'waste_basket'):
            self.prop('litter_bin', p.x, p.y, (0, -1), 0.5) or self.prop('litter_bin', p.x + 0.8, p.y + 0.5, (0, -1), 0.5)
        for p in node('amenity', 'recycling') + node('amenity', 'waste_disposal'):
            x, y, d = self.beside_road(p, 1.0)
            if math.hypot(x - p.x, y - p.y) > 12:
                x, y, d = p.x, p.y, (0, -1)
            for k in range(2):
                self.prop('recycling_bin', x - d[1] * 1.7 * k, y + d[0] * 1.7 * k, d, 1.5, 0.3, 0.6)
        for x, y, d, s in kerb_points(self.street, 9.0, 0.95):
            p = Point(x, y)
            if l.pavement.contains(p) and not l.islands.contains(p) and seed_of(x, y, 43) < 0.17 and l.garden.distance(p) < 7 and not self.close_crossings(p):
                for k in range(1 + int(seed_of(x, y, 44) * 2.6)):
                    self.prop('recycling_bin' if k < 2 else 'litter_bin', x - d[1] * 1.7 * k, y + d[0] * 1.7 * k, d, 1.5, 0.3, 0.4)
        # ---- play and shade
        for p in polygons(l.playground.intersection(FRAME)):
            c = p.representative_point()
            rect = p.minimum_rotated_rectangle.exterior.coords
            d = (rect[1][0] - rect[0][0], rect[1][1] - rect[0][1])
            self.props.append(('playground_set', round(c.x, 2), round(c.y, 2), round(heading(*d), 3)))
            self.props.append(('shade_sail', round(c.x, 2), round(c.y, 2), round(heading(*d), 3)))
            self.places.put(c.x, c.y, 8)
        for p in polygons(l.school.intersection(FRAME)):
            for k in range(14):
                x0, y0, x1, y1 = p.bounds
                q = Point(x0 + (x1 - x0) * seed_of(x0, k, 51), y0 + (y1 - y0) * seed_of(y0, k, 52))
                if p.buffer(-5).contains(q) and l.walls.distance(q) > 6 and k % 3 == 0:
                    self.prop('shade_sail', q.x, q.y, (seed_of(k, x0) - .5, seed_of(k, y0) - .5), 11, 5, 0.0, 5)
        # ---- shops: awnings, planters
        for h in l.houses:
            if not h.near or h.kind not in ('commercial', 'kiosk') or not SQUARE.contains(h.centre):
                continue
            c = np.asarray(h.p.exterior.coords)
            for a, b in zip(c, c[1:]):
                d = b - a
                n = float(np.hypot(*d))
                if n < 2.4:
                    continue
                o = (d[1] / n, -d[0] / n)
                for s in np.arange(2.0, n - 1.5, 4.4):
                    q = a + d * s / n
                    if seed_of(q[0], q[1], 61) < (0.35 if h.kind == 'commercial' else 0.8):
                        x, y = q[0] + o[0] * 0.05, q[1] + o[1] * 0.05
                        p = Point(x + o[0] * 1.5, y + o[1] * 1.5)
                        if l.walls.distance(p) > 1.3 and self.low.distance(p) > 0.6 and self.doors.distance(Point(x, y)) > 2.5:
                            self.props.append(('kiosk_awning', round(x, 2), round(y, 2), round(heading(*o), 3)))
                    if seed_of(q[0], q[1], 62) < 0.22:
                        self.prop('planter', q[0] + o[0] * 3.4, q[1] + o[1] * 3.4, o, 1.6, 0.8, 0.7, 1.0)
        for w in areas('highways') + areas('land'):
            if (w['place'] == 'square' or w['highway'] in ('pedestrian',)) and w.shape.intersects(SQUARE):
                x0, y0, x1, y1 = w.shape.bounds
                for k in range(int(min(w.shape.area / 90, 60))):
                    x, y = x0 + (x1 - x0) * seed_of(x0 + k, 1, 63), y0 + (y1 - y0) * seed_of(y0, k, 64)
                    if w.shape.contains(Point(x, y)):
                        self.prop('planter', x, y, (seed_of(k, 1) - .5, seed_of(k, 2) - .5), 5.0, 1.0, 0.8, 1.5)
        # ---- the beach
        beach = l.beach.intersection(SQUARE)
        shapely.prepare(beach)
        dry = beach.difference(l.water.buffer(9)).buffer(-3)
        x0, y0, x1, y1 = dry.bounds
        shapely.prepare(dry)
        for i in range(int((x1 - x0) / 5.2)):
            for j in range(int((y1 - y0) / 5.2)):
                x, y = x0 + (i + 0.7 * seed_of(i, j, 71)) * 5.2, y0 + (j + 0.7 * seed_of(i, j, 72)) * 5.2
                near_water = l.water.distance(Point(x, y))
                crowd = math.sin(y / 31.0) + 0.6 * math.sin(y / 11.0 + 2)
                if near_water < 45 and crowd > 0.35 and seed_of(i, j, 73) < 0.55 and dry.contains(Point(x, y)):
                    self.prop('beach_umbrella', x, y, (1, 0), 3.4, 3.0, 0.9)
        # ---- signs and bollards at the crossings
        for c in l.crossings:
            if not FRAME.contains(c.middle):
                continue
            for end, s in ((c.ends[0], -1), (c.ends[1], 1)):
                n = np.array(c.ends[1]) - np.array(c.ends[0])
                n = n / np.hypot(*n) * s
                a = np.array(c.along) * -s
                e = np.array(end) - n * 0.85
                q = e + a * 2.7
                self.prop('sign_post', q[0], q[1], tuple(a), 0.4, 0.2, 0.3)
                if seed_of(e[0], e[1], 81) < 0.4:
                    for k in (-1, 0, 1):
                        q = e + a * k * 1.35
                        self.prop('bollard', q[0], q[1], (0, -1), 0.5, 0.2, 0.32)
        for p in node('barrier', 'bollard'):
            self.prop('bollard', p.x, p.y, (0, -1), 0.5, 0.2, 0.25)
        # ---- one or two houses being repaired
        homes = [h for h in l.houses if h.near and h.kind == 'slab' and SQUARE.contains(h.centre) and seed_of(h.centre.x, h.centre.y, 91) < 0.02]
        for h in homes:
            c = np.asarray(h.p.exterior.coords)
            a, b = max(zip(c, c[1:]), key=lambda e: math.dist(*e))
            d = (b - a) / math.dist(a, b)
            for s in np.arange(5.8, math.dist(a, b) - 5.4, 11.2):      # one is 11 m wide
                q = a + d * s
                x, y = q[0] + d[1] * 0.7, q[1] - d[0] * 0.7
                if self.doors.distance(Point(x, y)) > 6.5 and self.low.distance(Point(x, y)) > 1:
                    self.props.append(('scaffold', round(x, 2), round(y, 2), round(heading(d[1], -d[0]), 3)))

    def lamp(self, x, y, d, apart) -> None:
        """A lamp unless another one is near: the distance differs from street to street, and here and there one is missing."""
        apart *= 0.86 + 0.36 * seed_of(x // 70, y // 70, 67)
        if seed_of(x // 34, y // 34, 68) < 0.07:
            return
        if not hasattr(self, 'lamps'):
            self.lamps = Places(32.0)
            for name, u, v, _ in self.props:
                if name == 'street_lamp':
                    self.lamps.put(u, v, apart)
        if self.lamps.free(x, y, apart) and self.prop('street_lamp', x, y, d, 1.2, 0.25, 0.3):
            self.lamps.put(x, y, apart)
