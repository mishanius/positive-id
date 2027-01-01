"""The city around the playing area, out to 1.7 km: the same streets, yards and parks with fewer corners, and what stands on them."""
import math

import numpy as np
import shapely
from scipy.ndimage import distance_transform_edt
from shapely.geometry import LineString, Point

import crossings
import parking
import roads
import survey
from geo import BELT, CLOSE, NEAR, NEXT_TO, RING, ROUND, Raster, areas, polygons, seed_of, union, ways
from layout import FOOT, Layout, width_of_pavement
from things import SPACE, SPECIES, WALL, Places, Things, kerb_points

FINE = 3            # corners in a quarter circle
MOST_TREES = 11200
MOST_CARS = 3000


class Belt(Layout):
    def __init__(self, layout: Layout, houses: list):
        self.net = net = layout.wide
        self.water, self.lake, self.piers = layout.water, layout.lake, layout.piers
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
        self.strips = union([b.ground.buffer(0.02, join_style='mitre') for b in self.bays]).difference(self.street)
        self.low = union([self.street, self.strips])
        behind = union([roads.strip(r, width_of_pavement(r), FINE) for r in streets] + [b.ground.buffer(2.4, quad_segs=2) for b in self.bays])
        self.pavement = behind.buffer(3, quad_segs=2).buffer(-3, quad_segs=2).difference(union([self.low, self.islands]))
        self.drives = union([p for p in polygons(roads.asphalt(net, edge, False, 2).difference(union([off_walls, self.low, self.pavement]))) if p.area > 12])
        self.asphalt = union([self.street, self.drives])
        self.lots = pick(lambda a: a['amenity'] == 'parking' and a['parking'] not in ('underground', 'multi-storey')
                         ).difference(union([off_walls, self.asphalt, self.pavement, self.strips]))

        self.sand = pick(lambda a: a['natural'] in ('beach', 'sand', 'scrub') and a.shape.distance(self.water) < 500).difference(self.water)
        self.court = pick(lambda a: a['leisure'] == 'pitch' and a.shape.area < 2500)
        self.playground = pick(lambda a: a['leisure'] == 'playground')
        wide = [w for w in ways('highways') if w['highway'] in FOOT and w.shape.intersects(BELT) and w.shape.length > 15 and w['footway'] not in ('sidewalk', 'crossing')]
        self.path = union([w.shape.simplify(0.5).buffer(FOOT[w['highway']] / 2 + 0.2, quad_segs=1) for w in wide])
        squares = [w.shape for w in areas('highways') if w['highway'] in ('pedestrian', 'footway')] + [a.shape for a in land if a['place'] == 'square']
        self.plaza = union(squares + [h.p.buffer(6, join_style='mitre') for h in mine if h.kind == 'commercial'])
        self.fresh, self.paved, self.tar = survey.ground(survey.facts()['ring']['raster'], tar=True)
        self.tracks = survey.tracks()
        # the asphalt yards that the map does not know are car parks as well
        taken = union([self.asphalt, self.pavement, self.strips, self.lots, self.islands, self.path, self.plaza, self.walls.buffer(1.5, quad_segs=1), self.court,
                       self.playground, self.sand, self.water, self.lake])
        yards = [p for p in polygons(self.tar.difference(taken).intersection(BELT).buffer(-4, quad_segs=2).buffer(4, quad_segs=2)) if p.area > 500]
        self.lots = union([self.lots, *yards])
        self.rows, _ = parking.in_lots(net, self.lots, self.low, self.walls, self.pavement, BELT)
        self.lots = union([self.lots] + [b.rect for b in self.rows]).difference(union([self.asphalt, self.pavement]))

    def keep_clear(self, nodes: list, edges: list) -> None:
        """Where people walk nothing may stand."""
        self.ways = shapely.STRtree([LineString([nodes[a], nodes[b]]) for a, b, _ in edges])

    def in_the_way(self, p: Point, gap: float) -> bool:
        return len(self.ways.query(p, predicate='dwithin', distance=gap)) > 0

    def layers(self) -> list:
        easy = lambda s, t=0.4: s.simplify(t)
        green = union([m for m in polygons(self.islands) if self.is_green(m)])
        return [
            ('plaza', self.piers),
            ('water', self.water),
            ('asphalt', easy(self.asphalt, 0.25)),
            ('lake', easy(self.lake, 1.0)),
            ('parking', easy(union([self.strips, self.lots]), 0.25)),
            ('path', self.ring_path().intersection(green)),
            ('grass', easy(green)),
            ('pavement', easy(self.islands)),
            ('court', easy(self.court)),
            ('playground', easy(self.playground)),
            ('pavement', easy(self.pavement, 0.35)),
            ('plaza', easy(self.plaza)),
            ('path', easy(self.path, 0.3)),
            ('path', self.tracks),
            ('sand', easy(self.sand, 1.0)),
            ('grass', self.fresh),
            ('plaza', self.paved),
            ('parking', self.tar),
            ('soil', BELT),
        ]

    def cars(self, way, taken) -> list:
        """Places for parked cars, the ones that are filled first at the beginning. `way`: where cars drive, `taken`: where buses stand."""
        ground = union([self.strips, self.lots, self.asphalt]).intersection(ROUND.buffer(-4)).buffer(0.1)
        for s in (ground, self.walls):
            shapely.prepare(s)
        outside = [b for b in self.rows + self.bays if max(abs(b.x), abs(b.y)) > NEAR + 3 and ground.contains(b.rect)]
        return parking.by_importance([b for b in outside if not self.walls.intersects(b.rect) and way.distance(b.rect) > 1.0 and not taken.intersects(b.rect)],
                                     MOST_CARS, NEAR)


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
    """Trees outside the square: palms in the green strips, all others where the survey saw a crown."""

    def __init__(self, belt: Belt):
        self.l, self.places, self.trees, self.count = belt, Places(), [], {}
        self.road = union([belt.asphalt, belt.strips, belt.lots]).buffer(0.5, quad_segs=1)
        shapely.prepare(self.road)
        self.r = r = Raster(RING + 20)
        self.from_wall = distance_transform_edt(~r.mask(belt.walls)).astype(np.float32)
        self.closed = r.mask(union([belt.court, belt.playground, belt.water.intersection(ROUND.buffer(50)), belt.lake]))
        self.plant()

    def tree(self, x, y, kind, scale, path_gap=0.7, road_gap=0.35, spacing=None, colour=0) -> bool:
        away = math.hypot(x, y)
        if away > RING or max(abs(x), abs(y)) < 680.5 or not self.places.free(x, y, spacing or SPACE[kind] * max(scale, 0.75)):
            return False
        i, j = self.r.cell(x, y)
        if self.closed[i, j] or self.from_wall[i, j] < max(1.6, WALL[kind] * 0.75) or self.road.contains(Point(x, y)) or self.l.in_the_way(Point(x, y), min(path_gap, 0.6)):
            return False
        self.places.put(x, y, spacing or SPACE[kind] * max(scale, 0.75))
        self.trees.append((x, y, SPECIES.index(kind), round(scale, 1), round(seed_of(x, y, 11) * 6.2, 1), colour))
        return True

    def plant(self) -> None:
        b = self.l
        for isle in polygons(b.islands):
            grows = survey.strip(isle)
            if b.is_green(isle) and grows not in ('trees', 'few', 'lawn'):
                Things.plant_island(self, isle, 0.5 if grows == 'mixed' else 1.0)
        self.count['islands'] = len(self.trees)
        for t in survey.crowns(ring=True) + survey.bushes():
            if len(self.trees) < MOST_TREES:
                Things.fit(self, *t)
        self.count['crowns'] = len(self.trees) - self.count['islands']
