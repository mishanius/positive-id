"""The city around the playing area, out to 1.7 km: the same streets, yards and parks with fewer corners, and what stands on them."""
import math

import numpy as np
import shapely
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt
from shapely.geometry import LineString, Point, Polygon

import crossings
import parking
import roads
from geo import BELT, CLOSE, NEXT_TO, RING, ROUND, areas, polygons, quarter, seed_of, union, ways
from layout import FOOT, Layout, width_of_pavement
from things import SPACE, SPECIES, WALL, Places, Things, kerb_points

FINE = 3            # corners in a quarter circle
MOST_TREES = 12500
MOST_CARS = 3400


class Raster:
    """One value a metre, for questions that are asked ten thousand times."""

    def __init__(self, half: float):
        self.half, self.n = half, int(2 * half)

    def cell(self, x, y):
        return (np.clip((self.half - np.asarray(y)).astype(int), 0, self.n - 1), np.clip((np.asarray(x) + self.half).astype(int), 0, self.n - 1))

    def mask(self, shape) -> np.ndarray:
        img = Image.new('1', (self.n, self.n))
        d = ImageDraw.Draw(img)
        at = lambda ring: [(x + self.half, self.half - y) for x, y in ring.coords]
        for p in sorted(polygons(shape), key=lambda p: -p.area):     # what lies in a hole comes after the hole
            d.polygon(at(p.exterior), fill=1)
            for r in p.interiors:
                d.polygon(at(r), fill=0)
        return np.asarray(img)


class Belt(Layout):
    def __init__(self, layout: Layout, houses: list):
        self.net = net = layout.wide
        self.water, self.lake = layout.water, layout.lake
        mine = [h for h in houses if not h.near and math.hypot(h.centre.x, h.centre.y) < RING + 60]
        self.houses = mine
        # houses on the line belong to the square, but nothing may grow or park in them out here either
        self.walls = union([h.p for h in houses if math.hypot(h.centre.x, h.centre.y) < RING + 60 and not CLOSE.contains(h.p)])
        self.crossings = []         # come later, for the main roads only
        shapely.prepare(self.walls)
        off_walls = self.walls.buffer(0.4, join_style='mitre')
        land = [a for a in areas('land') if a.shape.intersects(BELT)]
        pick = lambda test: union([a.shape for a in land if test(a)]).buffer(0)
        streets = [r for r in net.roads if r.rank >= 2]
        edge = RING + 80

        turning = union([l.line.buffer(2.3 if l.uturn else 1.4, quad_segs=2) for l in layout.lanes if l.kind != 'lane' and not CLOSE.contains(l.line)])
        self.street = union([roads.asphalt(net, edge, True, FINE), turning]).difference(off_walls)
        self.islands = self.find_islands(self.street)
        # where people walk every street has its crossings, farther out only the main roads
        self.crossings = crossings.find(net, self.street, self.islands, self.walls, NEXT_TO)
        self.crossings += crossings.find(net, self.street, self.islands, self.walls, BELT.difference(NEXT_TO.buffer(6)), 5)
        self.bays = [b for b in parking.on_streets(net, self.street, union([r.line for r in net.roads if r.rank == 1]), self.walls, self.crossings, self.islands)
                     if BELT.contains(Point(b.x, b.y))]
        self.strips = union([b.rect.buffer(0.02, join_style='mitre') for b in self.bays]).difference(self.street)
        self.low = union([self.street, self.strips])
        behind = union([roads.strip(r, width_of_pavement(r), FINE) for r in streets] + [b.rect.buffer(2.4, quad_segs=2) for b in self.bays])
        self.pavement = behind.buffer(3, quad_segs=2).buffer(-3, quad_segs=2).difference(union([self.low, self.islands]))
        self.drives = union([p for p in polygons(roads.asphalt(net, edge, False, 2).difference(union([off_walls, self.low, self.pavement]))) if p.area > 12])
        self.asphalt = union([self.street, self.drives])
        self.lots = pick(lambda a: a['amenity'] == 'parking' and a['parking'] not in ('underground', 'multi-storey')
                         ).difference(union([off_walls, self.asphalt, self.pavement, self.strips]))
        self.rows, _ = parking.in_lots(net, self.lots, self.low, self.walls, self.pavement, BELT)
        self.lots = union([self.lots] + [b.rect for b in self.rows]).difference(union([self.asphalt, self.pavement]))

        self.sand = pick(lambda a: a['natural'] in ('beach', 'sand', 'scrub') and a.shape.distance(self.water) < 500).difference(self.water)
        self.court = pick(lambda a: a['leisure'] == 'pitch' and a.shape.area < 2500)
        self.playground = pick(lambda a: a['leisure'] == 'playground')
        self.park = pick(lambda a: a['leisure'] in ('park', 'garden', 'dog_park') or a['leisure'] == 'pitch' and a.shape.area >= 2500
                         or a['landuse'] in ('grass', 'recreation_ground', 'village_green', 'cemetery', 'orchard', 'forest'))
        self.school = pick(lambda a: a['amenity'] in ('school', 'kindergarten', 'university'))
        self.site = pick(lambda a: a['landuse'] in ('construction', 'brownfield'))
        wide = [w for w in ways('highways') if w['highway'] in ('pedestrian', 'footway', 'cycleway') and w.shape.intersects(BELT) and w.shape.length > 60
                and w['footway'] not in ('sidewalk', 'crossing')]
        self.path = union([w.shape.simplify(0.5).buffer(FOOT[w['highway']] / 2 + 0.2, quad_segs=1) for w in wide])
        squares = [w.shape for w in areas('highways') if w['highway'] in ('pedestrian', 'footway')] + [a.shape for a in land if a['place'] == 'square']
        self.plaza = union(squares + [h.p.buffer(6, join_style='mitre') for h in mine if h.kind == 'commercial'])
        homes = [h for h in mine if h.kind in ('slab', 'tower', 'villa')]
        self.garden = union([h.p.buffer(17, quad_segs=2) for h in homes]).buffer(8, quad_segs=2).buffer(-8, quad_segs=2)
        self.lawns, self.yards = self.plots(homes, ROUND)
        # a park where hardly a tree stands is a dry field
        fresh = lambda p: quarter(p.centroid.x, p.centroid.y)[2] * (0.6 + 0.8 * seed_of(p.centroid.x, p.centroid.y, 26)) > 0.2
        self.fresh = union([q for p in polygons(self.park) for q in self.pieces(p) if fresh(q)])

    def pieces(self, park) -> list:
        """A large park is cut along its paths: every part has its own ground."""
        return [q for q in polygons(park.difference(self.path.buffer(0.1))) if q.area > 40] if park.area > 6000 else [park]

    def keep_clear(self, nodes: list, edges: list) -> None:
        """Where people walk nothing may stand."""
        self.ways = shapely.STRtree([LineString([nodes[a], nodes[b]]) for a, b, _ in edges])

    def in_the_way(self, p: Point, gap: float) -> bool:
        return len(self.ways.query(p, predicate='dwithin', distance=gap)) > 0

    def layers(self) -> list:
        easy = lambda s, t=0.4: s.simplify(t)
        green = union([m for m in polygons(self.islands) if self.is_green(m)])
        return [
            ('water', self.water),
            ('asphalt', easy(self.asphalt, 0.25)),
            ('lake', easy(self.lake, 1.0)),
            ('parking', easy(union([self.strips, self.lots]), 0.25)),
            ('grass', easy(green)),
            ('pavement', easy(self.islands)),
            ('court', easy(self.court)),
            ('playground', easy(self.playground)),
            ('pavement', easy(self.pavement, 0.35)),
            ('plaza', easy(self.plaza)),
            ('path', easy(self.path, 0.3)),
            ('sand', easy(self.sand, 1.0)),
            ('soil', easy(self.site, 1.0)),
            ('grass', easy(union([self.fresh, self.lawns.difference(self.park)]), 0.6)),
            ('plaza', easy(union([self.school, self.yards]), 0.6)),
            ('soil', BELT),
        ]

    def cars(self) -> list:
        """Places where a car stands: long rows along the streets with gaps, and the busy corners of the car parks."""
        rows = [b for b in self.rows if seed_of(b.x // 26, b.y // 26, 12) * 0.95 > seed_of(b.x, b.y, 13) + 0.1]
        side = [b for b in self.bays if seed_of(b.x // 60, b.y // 60, 14) * 0.6 + 0.35 > seed_of(b.x, b.y, 13)]
        ground = union([self.strips, self.lots, self.asphalt]).intersection(ROUND.buffer(-4)).buffer(0.1)
        for s in (ground, self.walls):
            shapely.prepare(s)
        every = [b for b in rows + side if ground.contains(b.rect) and not self.walls.intersects(b.rect)]
        return sorted(every, key=lambda b: seed_of(b.x, b.y, 19))[:MOST_CARS]


def lamps(belt: Belt) -> list[tuple]:
    """Street lamps along the main roads: (x, y, direction to the road)."""
    main = union([roads.strip(r, 0.0, FINE) for r in belt.net.roads if r.rank >= 5 and r.line.intersects(BELT)])
    places, out = Places(36.0), []
    road = union([belt.asphalt, belt.strips, belt.lots]).buffer(0.55, quad_segs=1)
    shapely.prepare(road)
    for x, y, to_road, _ in kerb_points(main.intersection(belt.street), 3.0, 1.15):
        apart = 31.0 * (0.9 + 0.4 * seed_of(x // 90, y // 90, 67))
        p = Point(x, y)
        if BELT.contains(p) and places.free(x, y, apart) and seed_of(x // 40, y // 40, 68) > 0.06 and not road.contains(p) and belt.walls.distance(p) > 0.8 and not belt.in_the_way(p, 0.3):
            places.put(x, y, apart)
            out.append((x, y, to_road))
    return out


class Planter:
    """Trees outside the square. It borrows the rows and the middle strips from Things, the rest goes by raster."""

    def __init__(self, belt: Belt):
        self.l, self.street = belt, belt.low
        self.places, self.trees, self.count = Places(), [], {}
        self.road = union([belt.asphalt, belt.strips, belt.lots]).buffer(0.3, quad_segs=1)
        for s in (belt.low, belt.pavement, belt.islands, self.road):
            shapely.prepare(s)
        self.r = r = Raster(RING + 20)
        self.from_wall = distance_transform_edt(~r.mask(belt.walls)).astype(np.float32)
        self.closed = r.mask(union([belt.asphalt, belt.strips, belt.lots, belt.court, belt.playground, belt.water.intersection(ROUND.buffer(50)), belt.lake]))
        self.plant()

    def close_crossings(self, p) -> bool:
        return False

    def tree(self, x, y, kind, scale, path_gap=0.7, road_gap=0.35, spacing=None) -> bool:
        away = math.hypot(x, y)
        if away > RING or max(abs(x), abs(y)) < 680.5 or not self.places.free(x, y, spacing or SPACE[kind] * max(scale, 0.75)):
            return False
        i, j = self.r.cell(x, y)
        if self.from_wall[i, j] < WALL[kind] * 0.75 or self.road.contains(Point(x, y)) or self.l.in_the_way(Point(x, y), min(path_gap, 0.6)):
            return False
        self.places.put(x, y, spacing or SPACE[kind] * max(scale, 0.75))
        self.trees.append((x, y, SPECIES.index(kind), round(scale, 1), round(seed_of(x, y, 11) * 6.2, 1)))
        return True

    def plant(self) -> None:
        b = self.l
        for isle in polygons(b.islands):
            if b.is_green(isle):
                Things.plant_island(self, isle)
        self.count['islands'] = len(self.trees)
        Things.street_rows(self)
        self.count['streets'] = len(self.trees) - sum(self.count.values())
        self.gardens()
        self.count['gardens and parks'] = len(self.trees) - sum(self.count.values())
        self.trees = sorted(self.trees, key=lambda t: seed_of(t[0], t[1], 25))[:MOST_TREES]

    def gardens(self) -> None:
        """A tree in every free corner between the houses, denser where the quarter is greener; groves in the parks."""
        b, r, step = self.l, self.r, 5.6
        n = int(RING / step) + 1
        i, j = np.meshgrid(np.arange(-n, n), np.arange(-n, n), indexing='ij')
        i, j = i.ravel(), j.ravel()
        rng = np.random.default_rng(17)
        x, y = (i + rng.uniform(0.05, 0.95, len(i))) * step, (j + rng.uniform(0.05, 0.95, len(i))) * step
        inside = (np.hypot(x, y) < RING) & (np.maximum(np.abs(x), np.abs(y)) > 681)
        x, y = x[inside], y[inside]
        at = r.cell(x, y)
        ok = ~self.closed[at] & (self.from_wall[at] > 2.0)
        x, y, at = x[ok], y[ok], (at[0][ok], at[1][ok])
        garden, park, sand, paved = (r.mask(s)[at] for s in (b.garden, b.park, b.sand, union([b.pavement, b.plaza, b.path])))
        grove = np.sin(x / 31 + 1.3) + np.sin(y / 27 + 0.4) + 0.8 * np.sin((x + y) / 43)
        share = np.where(sand, 0.03, np.where(park, np.where(grove > 0.3, 0.36, 0.05), np.where(garden, 0.21, 0.03)))
        share = np.where(paved, 0.0, share) * np.clip([quarter(u, v)[2] for u, v in zip(x, y)], 0.07, 0.45) / 0.26
        dice = rng.uniform(0, 1, len(x))
        kinds = rng.choice(['ficus', 'broadleaf', 'olive', 'washington_palm', 'cypress', 'date_palm', 'bush'], len(x), p=[.31, .37, .1, .07, .06, .05, .04])
        size = rng.uniform(0.85, 1.5, len(x))
        for k in np.argsort(rng.uniform(0, 1, len(x))):
            if dice[k] < share[k]:
                kind = 'bush' if sand[k] else str(kinds[k])
                self.tree(float(x[k]), float(y[k]), kind, float(size[k]), spacing=(3.0 if kind in ('bush', 'cypress') else 5.2 * float(size[k])))
