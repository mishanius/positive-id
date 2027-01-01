"""Trees and street furniture: what the map knows first, the rest where a gardener or the city would have put it.

Headings of props: street_lamp, bus_stop, sign_post, recycling_bin, kiosk_awning and scaffold look at the road or away from
their wall, traffic_light looks at the drivers who wait for it, bench looks where a person sitting on it looks.
"""
import collections
import math

import numpy as np
import shapely
from shapely.geometry import LineString, Point

import survey
from geo import SQUARE, areas, heading, lines, points, polygons, seed_of, tangent, union
from places import LANDMARKS, READY, basins

SPECIES = ['date_palm', 'washington_palm', 'ficus', 'broadleaf', 'cypress', 'olive', 'bush', 'hedge', 'eucalyptus', 'sycamore', 'pine', 'bougainvillea']
SPACE = {'date_palm': 6.0, 'washington_palm': 4.5, 'ficus': 6.0, 'broadleaf': 5.5, 'cypress': 2.6, 'olive': 4.6, 'bush': 1.5, 'hedge': 1.6,
         'eucalyptus': 6.0, 'sycamore': 6.0, 'pine': 5.0, 'bougainvillea': 2.4}
WALL = {'date_palm': 2.4, 'washington_palm': 1.6, 'ficus': 2.8, 'broadleaf': 2.6, 'cypress': 1.2, 'olive': 2.2, 'bush': 0.8, 'hedge': 0.6,
        'eucalyptus': 2.6, 'sycamore': 3.0, 'pine': 2.4, 'bougainvillea': 1.0}
FRAME = SQUARE.buffer(78, join_style='mitre')
MOST, LOW = 4580, 800       # plants in the square and its frame, for the sake of phones; so many of them are bushes and hedges
CROWN = {'ficus': 7.2, 'broadleaf': 6.2, 'olive': 4.6, 'date_palm': 7.4, 'washington_palm': 3.5, 'cypress': 2.4, 'bush': 1.84, 'eucalyptus': 7.0, 'sycamore': 9.0, 'pine': 6.0}    # how wide the models are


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
        self.hard = union([layout.market, layout.court, layout.skate, layout.playground, layout.track, layout.seats, layout.refuges.buffer(0.4), layout.water.buffer(6), layout.lake.buffer(0.8), layout.shore.buffer(0.3), *(b.buffer(0.3) for b in basins())])
        self.lawn = union([layout.park, layout.garden, layout.islands]).difference(union([self.low, layout.walls, self.hard]))
        for s in (self.low, self.street, layout.beds, self.paths, self.doors, self.hard, layout.walls, layout.pavement, layout.islands, layout.plaza,
                  layout.path, self.lawn, layout.beach, layout.promenade, layout.park):
            shapely.prepare(s)
        self.tally, self.phase = collections.Counter(), ''
        self.signs_and_lamps()      # what has to stand in one certain place comes first
        self.plant()
        self.furnish()

    # ------------------------------------------------------------------------------------------------ trees

    def tree(self, x, y, kind, scale, path_gap=0.7, road_gap=0.35, spacing=None, colour=0) -> bool:
        p = Point(x, y)
        r = spacing or SPACE[kind] * max(scale, 0.75)
        if not FRAME.contains(p) or not self.places.free(x, y, r):
            return False
        if (self.low.distance(p) < road_gap or self.l.walls.distance(p) < WALL[kind] or self.paths.distance(p) < path_gap
                or self.doors.distance(p) < 2.6 or self.hard.intersects(p)):
            return False
        self.places.put(x, y, r)
        self.trees.append((x, y, SPECIES.index(kind), round(scale, 2), round(seed_of(x, y, 11) * 2 * math.pi, 2), colour))
        self.tally[self.phase] += 1
        return True

    def plant(self) -> None:
        """Palms in the green strips, on the roundabouts and by the sea, as street pictures show them; every other tree where the survey saw a crown."""
        l = self.l
        # seen from above small bushes are as brown as the ground between their leaves; in beds that are watered they are green
        real = [(*t[:4], 0) if t[3] == 'bush' and l.beds.contains(Point(t[0], t[1])) else t for t in survey.crowns()]
        self.phase = 'islands'
        for isle in polygons(l.islands):
            grows = survey.strip(isle)
            if l.is_green(isle) or survey.roundabout(isle):
                if grows not in ('trees', 'few', 'lawn'):
                    self.plant_island(isle, 0.5 if grows == 'mixed' else 1.0)
            elif isle.area > 40:
                c = isle.representative_point()
                self.tree(c.x, c.y, 'washington_palm', 1.05, 0.7, 1.2)
        self.phase = 'promenade'
        # ---- by the sea: low fan palms in the lawn and in the beds, and a hedge behind the second path
        for x, y in survey.sea_palms(l.beds):
            self.tree(x, y, 'washington_palm', 0.4 + 0.22 * seed_of(x, y, 66), 0.5, 0.4, 1.8)
        for s in np.arange(1.0, l.coast.hedge.length, 1.72):
            q, d = l.coast.hedge.interpolate(s), tangent(l.coast.hedge, s)
            if l.beds.contains(q) and self.tree(q.x, q.y, 'hedge', 0.9 + 0.2 * seed_of(q.x, q.y, 3), 0.75, 0.35, 1.5):
                self.trees[-1] = (*self.trees[-1][:4], round(heading(*d), 2), 0)
        # ---- rows of palms beside the streets, one every nine to ten metres
        for line, side, full in survey.palm_rows():
            for s in np.arange(3.0, line.length, 9.5):
                q, d = line.interpolate(s), tangent(line, s)
                if seed_of(q.x, q.y, 67) < full:
                    for off in (6.5, 5.5, 7.5, 8.5):
                        if self.tree(q.x + d[1] * off * side, q.y - d[0] * off * side, 'date_palm', 0.6 + 0.2 * seed_of(q.x, q.y, 68), 0.45, 0.35, 5.0):
                            break
        self.phase = 'crowns'
        for t in real:
            if t[3] != 'bush' and len(self.trees) < MOST - LOW:
                self.fit(*t)
        self.phase = 'hedges'
        # ---- some gardens have a hedge along the pavement
        edge = l.pavement.buffer(0.6).boundary.intersection(self.lawn.difference(l.park).difference(l.islands)).intersection(SQUARE)
        for part in lines(edge):
            if part.length < 7 or seed_of(*part.coords[0], 13) > 0.09:
                continue
            for s in np.arange(1.0, min(part.length - 0.6, 26), 1.72):
                q, d = part.interpolate(s), tangent(part, s)
                if self.tree(q.x, q.y, 'hedge', 0.95 + 0.1 * seed_of(q.x, q.y, 3), 0.75, 0.35, 1.5):
                    self.trees[-1] = (*self.trees[-1][:4], round(heading(*d), 2), 0)
        self.phase = 'flowers'
        # ---- one villa in eight has a bougainvillea at the garden wall
        for h in l.houses:
            if h.near and h.kind == 'villa' and seed_of(h.centre.x, h.centre.y, 29) < 0.125:
                edge = h.p.buffer(4.2, join_style='mitre').exterior
                for k in range(8):
                    q = edge.interpolate(seed_of(h.centre.x + k, h.centre.y, 30), normalized=True)
                    if self.tree(q.x, q.y, 'bougainvillea', 1.2 + 0.7 * seed_of(q.x, q.y, 31)):
                        break
        self.phase = 'bushes'
        for bed in polygons(l.tree_beds):       # between parked cars, where no tree stands
            if seed_of(bed.centroid.x, bed.centroid.y, 16) < 0.4:
                self.tree(bed.centroid.x, bed.centroid.y, 'bush', 1.0, 0.4, 0.3, 1.5)
        # on sand and bare earth they are all that one sees
        first = lambda t: 0 if l.beach.contains(Point(t[0], t[1])) else 1 if survey.wild(t[0], t[1]) else 2
        for t in sorted((t for t in real if t[3] == 'bush'), key=first):
            if len(self.trees) < MOST:
                self.fit(*t)

    def fit(self, x, y, width, kind, colour) -> bool:
        """A tree with a crown as wide as the real one, at its place or up to three metres beside it, where no road, wall or way is."""
        scale = min(max(0.5, width / CROWN[kind]), 1.9)
        for r in (0.0, 0.9, 1.8, 2.8):
            for k in range(8 if r else 1):
                a = k * math.pi / 4 + r
                if self.tree(x + r * math.cos(a), y + r * math.sin(a), kind, scale, spacing=0.36 * width, colour=colour):
                    return True
        return False

    def plant_island(self, isle, full=1.0) -> None:
        """The green strips of the boulevards and the middle of the roundabouts. `full`: the share of places where a palm stands."""
        wide, c = 2 * isle.area / isle.length, isle.centroid
        known = survey.roundabout(isle)
        if known:
            r = math.sqrt(isle.area / math.pi)
            for kind, n, share, size in known[1]:
                for k in range(n):
                    a = 2 * math.pi * (k + 0.35 * seed_of(c.x + k, c.y, 74)) / n
                    self.tree(c.x + r * share * math.cos(a), c.y + r * share * math.sin(a), kind, max(0.42, size * (0.88 + 0.24 * seed_of(k, c.x, 75))), 0.5, 0.4, 1.4 if size < 0.7 else None)
            return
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
        kind, step = 'date_palm', 9.5      # one row in the middle, heads at six to seven metres, about four metres wide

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
                for t in [0.42 + 0.16 * dice(3)] if part.length < 12 else [0.2 + 0.08 * dice(3), 0.74 + 0.08 * dice(4)]:
                    q = part.interpolate(t, normalized=True)
                    if seed_of(q.x, q.y, 64) < 1.06 - full:
                        continue
                    young = seed_of(q.x, q.y, 65) < 0.17
                    self.tree(q.x, q.y, kind, 0.5 if young else 0.62 + 0.2 * seed_of(q.x, q.y, 1), 1.0, 0.5, 3.4)
            here = s
            s += 4.2 if dice(6) < 0.05 else step * (0.88 + 0.24 * dice(7))      # now and then two close together
            for part in across((here + s) / 2):
                if seed_of(here // 40, c.x, 5) < 0.18:
                    q = part.interpolate(0.35 + 0.3 * dice(8), normalized=True)
                    self.tree(q.x, q.y, 'bush', 0.85 + 0.4 * seed_of(q.x, q.y, 2), 0.8)

    def close_crossings(self, p):
        if not hasattr(self, '_crossings'):
            self._crossings = shapely.STRtree([c.line for c in self.l.crossings])
        return len(self._crossings.query(p, predicate='dwithin', distance=4.5)) > 0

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
        # boulevards have their lamps in the green strip, one every 25 m with an arm to each side; none on the pavements beside them
        self.lamps = Places(44.0)
        for name, u, v, _ in self.props:
            if name == 'street_lamp':
                self.lamps.put(u, v, 31.0)
        for isle in polygons(l.islands):
            if not l.is_green(isle) or isle.length ** 2 / isle.area < 45 or isle.length < 60:
                continue
            c = np.array(isle.minimum_rotated_rectangle.exterior.coords)
            u, v = c[1] - c[0], c[2] - c[1]
            if np.hypot(*u) < np.hypot(*v):
                u, v = v, u
            long, u = np.hypot(*u), u / np.hypot(*u)
            for s in np.arange(10.0, long - 6, 25.0):
                cut = lines(LineString([c[:4].mean(0) + u * (s - long / 2) + np.array([-u[1], u[0]]) * k for k in (-60, 60)]).intersection(isle))
                if cut and max(q.length for q in cut) > 1.6:
                    q = max(cut, key=lambda q: q.length).interpolate(0.5, normalized=True)
                    if FRAME.contains(q) and self.prop('street_lamp', q.x, q.y, (-u[1], u[0]), 1.2, 0.5, 0.3):
                        self.props.append(('street_lamp', *self.props[-1][1:3], round(heading(u[1], -u[0]), 3)))
                        self.lamps.put(q.x, q.y, 48.0)
        roads = [r for r in l.net.roads if r.rank >= 2]
        nearest = shapely.STRtree([r.line for r in roads])

        def lit(p: Point) -> bool:
            """Lamps stand on one side of a street, beside one half of a wide street on the outer one."""
            r = roads[nearest.nearest(p)]
            s = r.line.project(p)
            q, d = r.line.interpolate(s), tangent(r.line, s)
            left = d[0] * (p.y - q.y) - d[1] * (p.x - q.x) > 0
            return left == (not r.oneway and seed_of(sum(map(ord, r.name)) or r.id % 9973, 3, 69) < 0.5)
        for i, (x, y, d, s) in enumerate(kerb_points(self.street, 2.0, 0.6)):
            p = Point(x, y)
            if l.pavement.contains(p) and not l.islands.contains(p) and lit(p):
                self.lamp(x, y, d, 31.0)
        self.railings()
        for name, x, z, *_ in LANDMARKS:
            if name.startswith('lattice'):
                self.places.put(x, -z, 1.8)
        for x, y in survey.masts():     # on the pavement, as near to the measured place as it goes
            for k in range(60):
                r, a = 0.14 * k, 2.4 * k
                u, v, d = self.beside_road(Point(x + r * math.cos(a), y + r * math.sin(a)), 0.9)
                if math.hypot(u - x, v - y) < 9 and l.pavement.contains(Point(u, v)) and self.prop('lattice_mast', u, v, (-d[1], d[0]), 1.6, 0.3, 0.3, 1.0):
                    break
        # by the sea: poles with two flood heads in the lawn, slim ones on the walk
        for s in np.arange(3.0, l.coast.south.length, 24.0):
            q, d = l.coast.south.offset_curve(11.0).interpolate(s), tangent(l.coast.south, s)
            if self.prop('street_lamp', q.x, q.y, (-d[1], d[0]), 1.2, 0.25, 0.3):
                self.props.append(('street_lamp', *self.props[-1][1:3], round(heading(d[1], -d[0]), 3)))
                self.lamps.put(q.x, q.y, 24.0)
        for s in np.arange(8.0, l.coast.far.length, 3.0):
            q, d = l.coast.far.interpolate(s), tangent(l.coast.far, s)
            self.lamp(q.x + d[1] * 3.2, q.y - d[0] * 3.2, (d[1], -d[0]), 30.0)
        for f in l.foot:
            if f.shape.intersects(FRAME) and (l.park.intersects(f.shape) or f['highway'] == 'pedestrian'):
                for s in np.arange(6, f.shape.length, 3.0):
                    q, d = f.shape.interpolate(s), tangent(f.shape, s)
                    off = 3.6 if f['highway'] == 'pedestrian' else 1.7
                    self.lamp(q.x + d[1] * off, q.y - d[0] * off, (-d[1], d[0]), 30.0)

    def railings(self, piece=2.0) -> None:
        """Railings at the kerb where the survey saw them, in pieces of two metres: a few tubes bent in loops, all others of straight bars."""
        for line, name in survey.railings():
            n = max(1, round(line.length / piece))
            for k in range(n if name in READY else 0):
                q = line.interpolate((k + 0.5) / n, normalized=True)
                x, y, d = self.beside_road(q, 0.35)
                if math.hypot(x - q.x, y - q.y) < 3.5:
                    self.prop(name, x, y, d, 0.5, 0.2, 0.2)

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
        # big bins on wheels at the kerb in streets of blocks: two to four together, one group every sixty to eighty metres
        blocks = union([h.p.buffer(24) for h in l.houses if h.near and h.kind in ('slab', 'tower')])
        shapely.prepare(blocks)
        groups = Places(80.0)
        for x, y, d, s in kerb_points(self.street, 3.0, 0.95):
            p = Point(x, y)
            apart = 58 + 22 * seed_of(x // 50, y // 50, 43)
            if l.pavement.contains(p) and not l.islands.contains(p) and blocks.contains(p) and groups.free(x, y, apart) and not self.close_crossings(p):
                n = sum(self.prop('recycling_bin', x - d[1] * 1.7 * k, y + d[0] * 1.7 * k, d, 1.5, 0.3, 0.4) for k in range(2 + int(seed_of(x, y, 44) * 2.99)))
                if n:
                    groups.put(x, y, apart)
        # ---- play and shade
        for p in polygons(l.playground.intersection(FRAME)):
            c = p.representative_point()
            rect = p.minimum_rotated_rectangle.exterior.coords
            d = (rect[1][0] - rect[0][0], rect[1][1] - rect[0][1])
            self.props.append(('playground_set', round(c.x, 2), round(c.y, 2), round(heading(*d), 3)))
            self.places.put(c.x, c.y, 8)
        for name, x, y, turn in survey.sails():
            self.props.append((name if name in READY else 'shade_sail', round(x, 2), round(y, 2), turn))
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
        # ---- what stands on the beach: nobody puts up umbrellas there, but roofs of white cloth
        for name, x, y, turn in survey.beach():
            if name in READY:
                self.props.append((name, x, y, turn))
                self.places.put(x, y, 5.0)
        # ---- signs and bollards at the crossings
        for c in l.crossings:
            if not c.paint or not FRAME.contains(c.middle):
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
        if self.lamps.free(x, y, apart) and self.prop('street_lamp', x, y, d, 1.2, 0.25, 0.3):
            self.lamps.put(x, y, apart)
