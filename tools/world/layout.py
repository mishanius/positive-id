"""What lies where: the shapes of streets, pavements, paths, lawns and sand, inside the square and in the scenery."""
import math

import numpy as np
import shapely
import shapely.ops
from shapely.geometry import LineString, Point, Polygon, box

import crossings
import lanes
import parking
import roads
from geo import CLOSE, NEAR, RING, ROUND, areas, lines, polygons, quarter, sea, seed_of, union, ways

WORLD = box(-15000, -15000, 15000, 15000)
FOOT = {'footway': 2.4, 'path': 2.0, 'pedestrian': 6.0, 'steps': 3.0, 'cycleway': 2.6, 'corridor': 2.4}
FAR_ROADS = 4100.0
# the walks by the sea are plain footways on the map. The first is the seaward edge of a paved walk this wide:
BEACH_WALK, BEACH_WALK_WIDE = 617932495, 21.0
SPORT_WALK, SPORT_TRACK = 749919266, 749919271      # a walk and a red running track beside it, along the boulevard


def width_of_pavement(road: roads.Road) -> float:
    if road.ring or road.rank >= 5:
        return 3.6
    return {3: 2.8, 2: 2.0}.get(road.rank, 3.0)


class Layout:
    def __init__(self, net: roads.Net, wide: roads.Net, houses: list):
        """`net`: the streets of the square; `wide`: those of the whole city around, for the lanes."""
        self.net, self.wide, self.houses = net, wide, houses
        self.water = sea()
        self.lake = union([a.shape for a in areas('land') if a['natural'] == 'water']).buffer(0).difference(self.water)
        self.far_roads = [r for r in roads.load(FAR_ROADS) if r.rank >= 2 or (r.line.length > 160 and not r.aisle)]
        near = [h for h in houses if h.near]
        self.walls = union([h.p for h in near])
        frame = CLOSE.buffer(60)
        land = [a for a in areas('land') if a.shape.intersects(frame)]
        pick = lambda test: union([a.shape for a in land if test(a)]).buffer(0)
        streets = [r for r in net.roads if r.rank >= 2]
        off_walls = self.walls.buffer(0.3, join_style='mitre')

        # ---- carriageways, the green between them, crossings, lanes
        street = roads.asphalt(net, NEAR + 60, True).difference(off_walls)
        islands = self.find_islands(street)
        self.crossings = crossings.find(net, street, islands, self.walls)
        around = union([h.p for h in houses if h.near or math.hypot(h.centre.x, h.centre.y) < RING + 60])
        self.lanes = lanes.build(wide, lambda r: r.rank >= 2, around, self.crossings)
        # where cars turn there has to be road under all their wheels
        turning = union([l.line.buffer(2.3 if l.uturn else 1.35) for l in self.lanes if l.kind != 'lane']).difference(off_walls)
        self.street = union([street, turning])
        self.islands = islands.difference(turning)
        # a crossing leads through the green strip on pavers
        between = [LineString([a[1], b[0]]) for c in self.crossings for a, b in zip(c.parts, c.parts[1:])]
        self.refuges = union([g.buffer(2.1, cap_style='square') for g in between]).intersection(self.islands)

        # ---- bays, then the pavement behind them
        drive_lines = union([r.line for r in net.roads if r.rank == 1])
        self.bays = parking.on_streets(net, self.street, drive_lines, self.walls, self.crossings, self.islands)
        self.strips = union([b.rect.buffer(0.02, join_style='mitre') for b in self.bays]).difference(self.street)
        self.low = union([self.street, self.strips])
        behind = union([roads.strip(r, width_of_pavement(r)) for r in streets] + [b.rect.buffer(2.4, quad_segs=3) for b in self.bays])
        self.pavement = behind.buffer(4, quad_segs=6).buffer(-4, quad_segs=6).difference(union([self.low, self.islands]))
        self.drives = union([p for p in polygons(roads.asphalt(net, NEAR + 60, False).difference(union([off_walls, self.low, self.pavement])))
                             if p.area > 8])
        self.asphalt = union([self.street, self.drives])
        self.drives = union([self.drives, self.slits(union([self.asphalt, self.strips]))])
        self.asphalt = union([self.street, self.drives])
        self.pavement = self.pavement.difference(self.drives)
        self.lots = pick(lambda a: a['amenity'] == 'parking' and a['parking'] not in ('underground', 'multi-storey')
                         ).difference(union([self.walls.buffer(1.5, join_style='mitre'), self.asphalt, self.pavement, self.strips]))
        self.lots = union([p for p in polygons(self.lots.buffer(-0.5).buffer(0.5)) if p.area > 30])
        self.rows, beds = parking.in_lots(net, self.lots, self.low, self.walls, self.pavement)
        self.tree_beds = union([b.rect.buffer(-0.12, join_style='mitre') for b in beds])
        self.lots = union([self.lots] + [b.rect for b in self.rows]).difference(self.asphalt)
        self.lots = union([self.lots, self.slits(union([self.lots, self.asphalt, self.strips]))])
        self.pavement = self.pavement.difference(self.lots)

        # ---- people's places
        self.scrub = union([p for p in polygons(pick(lambda a: a['natural'] == 'scrub')) if p.distance(self.water) < 420])
        self.beach = union([pick(lambda a: a['natural'] in ('beach', 'sand')), self.scrub]).difference(self.water)
        self.court = pick(lambda a: a['leisure'] == 'pitch' and (a['sport'] or '') not in ('soccer',) and a.shape.area < 2500)
        self.field = pick(lambda a: a['leisure'] == 'pitch' and ((a['sport'] or '') == 'soccer' or a.shape.area >= 2500))
        self.playground = pick(lambda a: a['leisure'] == 'playground')
        foot = [w for w in ways('highways') if w['highway'] in FOOT and w.shape.intersects(frame) and w['area'] != 'yes'
                and w['footway'] not in ('sidewalk', 'crossing', 'traffic_island') and not (w['tunnel'] or w['bridge'])]
        self.foot = [f for f in foot if f['surface'] not in ('sand', 'dirt', 'unpaved', 'ground')]
        self.trails = [f for f in foot if f not in self.foot]
        by_id = {f.id: f for f in self.foot}
        edge = by_id[BEACH_WALK].shape
        inland = max((1, -1), key=lambda side: edge.offset_curve(12 * side).distance(self.water))
        self.beach_walk = [edge.offset_curve(d * inland) for d in (4.5, 13.0)]      # where people stroll
        solid = union([self.low, self.drives, self.lots, self.walls.buffer(1)])
        wide = edge.buffer(BEACH_WALK_WIDE * inland, single_sided=True).buffer(1.5).buffer(-1.5)
        self.sport_walk = by_id[SPORT_WALK].shape
        self.track = by_id[SPORT_TRACK].shape.buffer(2.0).difference(solid)
        self.promenade = union([wide, self.sport_walk.buffer(2.6), self.sport_walk.buffer(4.5).intersection(by_id[SPORT_TRACK].shape.buffer(4.5))]
                               ).difference(union([solid, self.track]))
        self.beds = self.plant_beds(edge, inland, wide.difference(solid))
        self.foot = [f for f in self.foot if f.id not in (BEACH_WALK, SPORT_TRACK)]
        self.path = union([f.shape.buffer(FOOT[f['highway']] / 2, quad_segs=4) for f in self.foot])
        square = [w for w in areas('highways') if w['highway'] in ('pedestrian', 'footway')] + [a for a in land if a['place'] == 'square']
        self.plaza = union([a.shape for a in square] + [self.promenade]
                           + [h.p.buffer(7, join_style='mitre') for h in near if h.kind == 'commercial'])

        # ---- the rest
        self.park = pick(lambda a: a['leisure'] in ('park', 'garden', 'dog_park') or a['landuse'] in ('grass', 'recreation_ground', 'village_green'))
        self.school = pick(lambda a: a['amenity'] in ('school', 'kindergarten'))
        self.apron = union([h.p.buffer(1.6, join_style='mitre') for h in near])
        homes = [h for h in near if h.kind in ('slab', 'tower', 'villa')]
        self.garden = union([h.p.buffer(16) for h in homes]).buffer(8).buffer(-8)
        self.lawns, self.yards = self.plots(homes)
        self.theatre()
        self.door_paths = Polygon()
        self.lay_market(290.0, -487.0)

    def plant_beds(self, edge, inland, walk):
        """Rounded beds with palms in the wide walk by the beach, one every 26 m, turned by turns to the sea and inland."""
        beds = []
        for k, s in enumerate(np.arange(14, edge.length - 10, 26.0)):
            line = edge.offset_curve((8.8 if k % 2 else 17.2) * inland)
            at = line.project(edge.interpolate(s))
            beds.append(shapely.ops.substring(line, at - 5.5, at + 5.5).buffer(1.9))
        return union([b for b in beds if walk.buffer(-0.8).contains(b)])

    def plots(self, homes, frame=CLOSE):
        """Every house has its own piece of ground: a lawn, a paved yard, or trees on bare earth (the rest)."""
        cells = polygons(shapely.voronoi_polygons(shapely.multipoints([h.centre for h in homes]), extend_to=frame))
        tree = shapely.STRtree(cells)
        lawns, yards = [], []
        for h in homes:
            i = tree.query(h.centre, predicate='intersects')
            if not len(i):
                continue
            r = seed_of(h.centre.x, h.centre.y, 15)
            lawn, paved = (0.45, 0.35) if h.kind == 'villa' else (0.42, 0.15)
            if not h.near:      # as it is in this quarter; under trees there is more grass than one sees from above
                facts = quarter(h.centre.x, h.centre.y)
                lawn, paved = min(0.4, 0.1 + facts[5] + 0.3 * facts[2]), 0.8 * facts[4]
            (lawns if r < lawn else yards if r < lawn + paved else []).append(cells[i[0]])
        return union(lawns).intersection(self.garden), union(yards).intersection(self.garden)

    def theatre(self) -> None:
        """The round open-air theatre in the park: a roofed stage in the middle, a coloured ring of seats, a paved rim with paths like spokes."""
        place = next(a.shape for a in areas('land') if a['amenity'] == 'theatre' and a.shape.area > 4600)
        c, r = place.centroid, math.sqrt(place.area / math.pi)
        spokes = union([LineString([(c.x + (r - 26) * math.cos(a), c.y + (r - 26) * math.sin(a)), (c.x + (r + 9) * math.cos(a), c.y + (r + 9) * math.sin(a))]).buffer(1.1)
                        for a in np.arange(0.2, 2 * math.pi, math.pi / 5)])
        self.seats = c.buffer(r - 6, quad_segs=12).difference(spokes)
        self.rim = union([c.buffer(r, quad_segs=12), spokes]).difference(self.low)

    def lay_market(self, x: float, y: float) -> None:
        """The open square between the shops of the centre: aisles to stroll in, and stalls on both sides of them."""
        free = self.plaza.difference(union([self.walls.buffer(4), self.low.buffer(2), self.lots.buffer(2), self.drives.buffer(2)]))
        free = free.intersection(Point(x, y).buffer(36)).buffer(-2).buffer(2)
        self.market = max((p for p in polygons(free) if p.distance(Point(x, y)) < 3), key=lambda p: p.area)
        ring = np.array(self.market.minimum_rotated_rectangle.exterior.coords)
        u, v = ring[1] - ring[0], ring[2] - ring[1]
        if np.hypot(*u) < np.hypot(*v):
            u, v = v, u
        c, u, v = ring[:4].mean(0), u / np.hypot(*u), v / np.hypot(*v)
        inner = self.market.buffer(-1.5)
        cut = lambda off: [g for g in lines(LineString([c - u * 60 + v * off, c + u * 60 + v * off]).intersection(inner)) if g.length > 7]
        self.aisles = [g for off in (-12.4, -6.2, 0.0, 6.2, 12.4) for g in cut(off)]
        self.aisles += [LineString([c + u * k - v * 13, c + u * k + v * 13]).intersection(inner) for k in (-16.0, 0.0, 16.0)]
        self.stalls = []
        for off in (-9.3, -3.1, 3.1, 9.3):
            for g in cut(off):
                for s in np.arange(1.6, g.length - 1.0, 3.1):
                    q = g.interpolate(s + 0.5 * seed_of(s, off, 17))
                    if min(abs((np.array(q.coords[0]) - c) @ u - k) for k in (-16.0, 0.0, 16.0)) > 2.2 and seed_of(q.x, q.y, 18) < 0.86:
                        self.stalls.append((q.x, q.y, tuple(v if off > 0 else -v)))

    def slits(self, road):
        """Raised ground too thin to stand on, between two pieces of road: no kerb would fit round it."""
        filled = road.buffer(0.45, join_style='mitre').buffer(-0.45, join_style='mitre').difference(union([road, self.walls.buffer(0.3)]))
        return union([p for p in polygons(filled) if p.area > 0.02]).buffer(0.01, join_style='mitre')

    def find_islands(self, street):
        """Kerbed ground closed in by carriageways, without a house on it."""
        rings = shapely.get_parts(shapely.polygonize([union([r.line for r in self.net.roads if r.ring])]))
        out = [p for ring in rings if ring.area < 12000 for p in polygons(ring.difference(street)) if p.area > 3]
        for p in polygons(street):
            for ring in p.interiors:
                h = Polygon(ring)
                if h.area < 9000 and not h.intersects(self.walls) and (2 * h.area / h.length < 13 or h.area < 1300):
                    out.append(h)
        return union(out)

    @staticmethod
    def is_green(isle) -> bool:
        """Long strips between carriageways and the middle of a roundabout have a lawn; narrow ones and the triangles at slip lanes are paved."""
        long = isle.length ** 2 / isle.area
        return 2 * isle.area / isle.length >= 1.9 and (long > 45 or isle.area > 700 or isle.area > 60 and long < 14.5)

    def near(self) -> list:
        thin = union([m for m in polygons(self.islands) if not self.is_green(m)])
        return [
            ('pavement', self.walls),
            ('water', self.water),
            ('asphalt', self.asphalt),
            ('lake', self.lake),
            ('parking', union([self.strips, self.lots]).difference(self.tree_beds)),
            ('pavement', union([thin, self.refuges])),
            ('grass', self.islands.difference(thin).buffer(-0.45)),
            ('pavement', self.islands),
            ('court', union([self.court, self.track, self.seats])),
            ('plaza', self.rim),
            ('playground', self.playground),
            ('grass', self.beds),
            ('plaza', self.promenade),
            ('grass', self.tree_beds),
            ('pavement', self.pavement),
            ('plaza', self.plaza),
            ('path', union([self.path, self.door_paths])),
            ('pavement', self.apron),
            ('sand', self.beach),
            ('grass', union([self.park, self.field, self.lawns])),
            ('plaza', union([self.school, self.yards])),
            ('soil', CLOSE),
        ]

    def scenery(self) -> list:
        """Far outside: streets and land use with few corners."""
        easy = lambda s, t=1.5: s.simplify(t)
        far_roads = self.far_roads
        asphalt = easy(union([r.line.simplify(0.8).buffer(r.width / 2 + 0.4, quad_segs=2) for r in far_roads]), 0.7)
        land = areas('land')
        pick = lambda test, t=2.0: easy(union([a.shape for a in land if test(a)]).buffer(0), t)
        homes = union([h.p.minimum_rotated_rectangle.buffer(7, join_style='mitre') for h in self.houses if not ROUND.contains(h.centre) and h.seed < 0.4])
        piers = union([w.shape.buffer(5, cap_style='flat') for w in ways('land') if w['man_made'] in ('pier', 'breakwater')]
                      + [a.shape for a in land if a['man_made'] in ('breakwater', 'pier')])
        return [
            ('plaza', easy(piers, 0.8)),
            ('water', easy(self.water, 1.0)),
            ('lake', easy(self.lake, 1.0)),
            ('asphalt', asphalt),
            ('parking', pick(lambda a: a['amenity'] == 'parking' and a['parking'] not in ('underground', 'multi-storey'))),
            ('grass', pick(lambda a: a['leisure'] in ('park', 'garden', 'pitch') or a['landuse'] in ('grass', 'orchard', 'cemetery', 'forest'))),
            ('sand', pick(lambda a: a['natural'] in ('beach', 'sand'), 4.0)),
            ('pavement', easy(union([a.shape for a in land if a['landuse'] in ('industrial', 'port', 'container_terminal')]), 2.0)),
            ('grass', easy(homes, 2.0)),
            ('grass', pick(lambda a: a['landuse'] in ('farmland', 'meadow'), 4.0)),
            ('soil', WORLD),
        ]
