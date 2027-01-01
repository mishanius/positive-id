"""Building outlines, kinds and heights."""
import math

import shapely
import shapely.affinity
from shapely.geometry import LineString, Polygon
from shapely.ops import split

import survey
from geo import CLOSE, FAR, RING, areas, polygons, quarter, seed_of, union

FLOOR = 3.05
TALL = {'commercial': 4.2, 'public': 3.7, 'industrial': 5.5, 'kiosk': 3.0}


def shape_of(p: Polygon) -> tuple[float, float, float]:
    """Length, depth and how full the smallest rectangle around it is."""
    c = list(p.minimum_rotated_rectangle.exterior.coords)
    a, b = math.dist(c[0], c[1]), math.dist(c[1], c[2])
    return max(a, b), min(a, b), p.area / max(a * b, 0.01)


def without_yards(p: Polygon) -> list[Polygon]:
    """An outline has no holes in the format: a house around a yard is cut in two through the yard."""
    if not p.interiors:
        return [p]
    hole = max((Polygon(r) for r in p.interiors), key=lambda h: h.area)
    if hole.area < 20:
        return without_yards(Polygon(p.exterior, [r for r in p.interiors if Polygon(r).area >= 20]))
    c, (x0, y0, x1, y1) = hole.centroid, p.bounds
    cut = LineString([(c.x, y0 - 1), (c.x, y1 + 1)]) if x1 - x0 > y1 - y0 else LineString([(x0 - 1, c.y), (x1 + 1, c.y)])
    return [q for part in polygons(split(p, cut)) for q in without_yards(part)]


def clean(p: Polygon, tolerance: float) -> list[Polygon]:
    p = shapely.set_precision(p.simplify(tolerance), 0.01)
    out = []
    for q in polygons(p):
        q = shapely.remove_repeated_points(q, 0.05)
        out += [r for r in without_yards(q) if r.area >= 12 and r.is_valid]
    return out


def number(text) -> float | None:
    try:
        return float(str(text).replace('m', '').strip())
    except (TypeError, ValueError):
        return None


class House:
    def __init__(self, p, tags, near):
        self.tags, self.near = tags, near
        self.seed = round(seed_of(p.centroid.x, p.centroid.y), 4)
        self.tiles = False
        self.stand(p)
        self.kind, self.floors, self.h, self.roof, self.colour, self.known = 'slab', 4, 0.0, 'flat', 0, False
        self.fact = {}      # what the survey knows about it

    def stand(self, p: Polygon) -> None:
        self.p = shapely.geometry.polygon.orient(p, 1.0)
        self.L, self.D, self.fill = shape_of(p)

    @property
    def centre(self):
        return self.p.centroid


def zones() -> dict:
    land = areas('land')
    pick = lambda test: union([a.shape for a in land if test(a)]).buffer(0)
    return {
        'school': pick(lambda a: a['amenity'] in ('school', 'kindergarten', 'university', 'college')),
        'public': pick(lambda a: a['amenity'] in ('place_of_worship', 'community_centre', 'clinic', 'library', 'theatre', 'hospital',
                                                  'townhall', 'arts_centre', 'courthouse', 'police', 'nursing_home', 'mikveh')
                       or a['leisure'] in ('sports_centre',) or a['tourism'] == 'museum'),
        'shop': pick(lambda a: a['shop'] is not None or a['landuse'] == 'retail' or a['amenity'] in ('fuel', 'restaurant')),
        'industry': pick(lambda a: a['landuse'] in ('industrial', 'port', 'container_terminal', 'railway')
                         or a['man_made'] in ('works', 'wastewater_plant')),
    }


# the stage house of the open-air theatre, measured in the picture from above (x, y north)
STAGE = shapely.geometry.polygon.orient(Polygon([(-126.0, 51.0), (-167.0, 36.0), (-158.0, 7.0), (-115.0, 22.0)]), 1.0)
# the open map has the tallest tower and its shopping floor as one outline; where the tower stands on it was read from its walls and its shadow in the picture
TALLEST, ITS_BASE = 33, (27, 35)
TALLEST_FOOT = Polygon([(236.0, -563.0), (260.7, -541.1), (240.8, -518.6), (216.1, -540.5)])
# low white houses with flat roofs that the open map does not have, x and y (north) of their corners, and the height: two beside the seats of the theatre, a
# clubhouse at the courts in the north
HUTS = [([(-124.7, -55.5), (-143.7, -56.5), (-143.3, -64.5), (-124.3, -63.5)], 3.2), ([(-84.3, -27.5), (-97.2, -41.4), (-91.7, -46.5), (-78.8, -32.6)], 3.2),
        ([(202.5, 392.8), (211.0, 402.3), (227.0, 401.3), (226.5, 395.8), (219.0, 388.3), (213.5, 386.8)], 4.0)]
# the quarter of small houses behind the beach: x, y (north) from and to; tiled roofs come in clusters there
VILLAS = (-20.0, -60.0, 205.0, 690.0)
CHOICE = {'tower': [0, 5, 0, 3, 0, 4], 'slab': [1, 2, 1, 4, 3, 1, 6, 2, 0, 4], 'villa': [0, 1, 1, 2, 6], 'public': [1, 0, 2, 3],
          'commercial': [0, 3, 5, 1], 'industrial': [3, 0, 7], 'kiosk': [0, 1, 3]}


def decide(house: House, zone: dict) -> None:
    """Kind and floors: what the survey saw first, then tags, then size, shape and quarter (typical heights were read off the shadows of whole groups)."""
    t, p, area, fact = house.tags, house.p, house.p.area, house.fact
    b, spot, r = t.get('building', 'yes'), p.representative_point(), house.seed
    tag, seen = number(t.get('building:levels')), fact.get('floors')
    slim = house.L / max(house.D, 1)
    c = house.centre
    small_quarter = VILLAS[0] < c.x < VILLAS[2] and VILLAS[1] < c.y < VILLAS[3]

    if area < 60 and b != 'house':
        kind, guess = 'kiosk', 1
    elif b in ('industrial', 'warehouse', 'manufacture', 'farm_auxiliary', 'hangar') or zone['industry'].contains(spot):
        kind, guess = 'industrial', 1 if area < 3000 else 2
    elif b in ('commercial', 'retail', 'supermarket') or zone['shop'].contains(spot):
        kind, guess = 'commercial', 2 if area > 900 else 1
    elif b in ('school', 'kindergarten', 'university', 'sports_hall', 'synagogue', 'public', 'townhall', 'hospital', 'train_station',
               'fire_station', 'sports_centre') or zone['school'].contains(spot) or zone['public'].contains(spot):
        kind, guess = 'public', 1 if area < 300 else 2 + (area > 700 and r > 0.4)
    elif b in ('detached', 'house', 'villa', 'semidetached_house'):
        kind, guess = 'villa', 2
    elif small_quarter and area < 420:
        kind, guess = ('villa', 2 if r < 0.62 else 3) if slim < 1.9 else ('slab', 3)
    elif area > 2100:
        kind, guess = 'public', 3
    elif slim > 1.9:
        kind, guess = 'slab', (4 if r < 0.7 else 5) if area < 420 else 5 + int(r * 2)
    elif area > 900:
        kind, guess = 'slab', 7 + int(r * 3)
    elif area >= 420:
        kind, guess = 'slab', 8 + int(r ** 1.5 * 5)
    elif area >= 170:
        kind, guess = 'slab', 4
    else:
        kind, guess = 'villa', 2
    if not house.near:      # around the square every quarter has its own height and its own roofs
        tiles, lift = quarter(c.x, c.y)[:2]
        house.tiles = kind in ('slab', 'villa') and (fact['roof'] == 'tiled' if 'roof' in fact else area < 450 and seed_of(c.x, c.y, 3) < tiles * 1.05)
        if kind in ('slab', 'villa'):
            guess = max(2, round(guess * lift + 0.25 * (r - 0.5)))
            if house.tiles:
                kind, guess = ('villa', 2 if r < 0.7 else 3) if slim < 2.0 and not tag else ('slab', min(guess, 4))
            elif kind == 'villa' and guess > 3:
                kind = 'slab'
    # now and then the survey has measured the tower behind: against a number from people who live there, or for a jump of ten floors, it has to be very sure
    if seen and fact['sure'] < 0.8 and (tag or abs(seen - guess) > 10):
        seen = None
    house.floors, height = max(1, int(seen or tag or guess)), fact['h'] if seen else number(t.get('height'))
    if kind in ('slab', 'commercial', 'public') and house.floors >= 11:
        kind = 'tower'
    elif kind == 'villa' and house.floors > 4:
        kind = 'slab'
    house.kind, house.known = kind, bool(seen or tag)
    house.h = height if height and height > 2.5 else 0.0
    roof = fact.get('roof', 'tiled' if house.tiles and house.floors < 6 else 'flat')
    house.roof = 'tiled' if roof == 'tiled' or roof == 'mixed' and kind == 'villa' else 'flat'


# a neighbourhood was built in one decade: its houses share a few colours
OLD = ([1, 2, 1, 1, 6, 2], [2, 2, 1, 6, 2, 1], [1, 4, 1, 3, 1, 2], [3, 1, 3, 2, 0, 1])
NEW = ([0, 0, 5, 0, 4, 3], [4, 1, 4, 0, 4, 2], [0, 3, 0, 5, 3, 0], [4, 0, 1, 4, 5, 0])


def palette(x: float, y: float, floors: int) -> list[int]:
    books = NEW if floors >= 8 else OLD
    return books[int(seed_of(x // 330, y // 330, 8) * 997) % len(books)]


def alike(houses: list[House]) -> None:
    """Houses of the same shape in one block are one project: they get the same height and the same colours."""
    group = [h for h in houses if h.kind in ('slab', 'tower', 'villa')]
    tree, seen = shapely.STRtree([h.p for h in group]), set()
    for i, h in enumerate(group):
        if i in seen:
            continue
        family, todo = [i], [i]
        seen.add(i)
        while todo and len(family) < 14:
            a = group[todo.pop()]
            for j in tree.query(a.p.buffer(45), predicate='intersects'):
                b = group[j]
                if j not in seen and abs(b.p.area / h.p.area - 1) < 0.05 and abs(b.L / h.L - 1) < 0.07 and b.near == h.near:
                    seen.add(j)
                    family.append(j)
                    todo.append(j)
        head = next((group[j] for j in family if group[j].known), h)
        book = CHOICE[head.kind] if head.near else palette(head.centre.x, head.centre.y, head.floors)
        colour = book[int(seed_of(head.centre.x, head.centre.y, 7) * 997) % len(book)]
        for j in family:
            b = group[j]
            if not b.known and not b.tiles and not head.tiles:
                b.floors, b.kind = head.floors, head.kind
            b.colour = colour if b.kind != 'villa' else CHOICE['villa'][int(seed_of(b.centre.x, b.centre.y, 7) * 997) % 5]


def on_a_base(p: Polygon) -> tuple[Polygon, list[Polygon]]:
    """A tower mapped together with its shopping floor: a compact tower where it fits best, the rest is the base."""
    ring = p.minimum_rotated_rectangle.exterior.coords
    angle = math.atan2(ring[1][1] - ring[0][1], ring[1][0] - ring[0][0])
    best = None
    x0, y0, x1, y1 = p.bounds
    for i in range(13):
        for j in range(13):
            c = Polygon([(-16, -15), (16, -15), (16, 15), (-16, 15)])
            q = shapely.affinity.translate(shapely.affinity.rotate(c, angle, origin=(0, 0), use_radians=True), x0 + (x1 - x0) * (i + .5) / 13, y0 + (y1 - y0) * (j + .5) / 13)
            score = q.intersection(p).area - 0.02 * q.centroid.distance(p.centroid)
            if best is None or score > best[0]:
                best = (score, q)
    tower = shapely.set_precision(best[1].intersection(p), 0.01)
    tower = max(polygons(tower), key=lambda q: q.area)
    rest = [r for q in polygons(p.difference(tower.buffer(0.02, join_style='mitre'), grid_size=0.01)) for r in without_yards(q) if r.area > 40]
    return tower, rest


def few_corners(p: Polygon, most: int) -> Polygon:
    """The outline with at most this many corners, for houses that are only seen from far away."""
    for tolerance in (0.8, 1.4, 2.2, 3.2, 4.5, 6.5):
        q = p.simplify(tolerance)
        if len(q.exterior.coords) - 1 <= most:
            return q
    return p.minimum_rotated_rectangle


def load() -> list[House]:
    zone = zones()
    for z in zone.values():
        shapely.prepare(z)
    raw = []
    for f in areas('buildings'):
        if 'building' not in f.tags or f['building'] in ('no', 'roof', 'ruins', 'construction') or f['layer'] == '-1':
            continue
        c = f.shape.centroid
        away = math.hypot(c.x, c.y)
        if away > FAR:
            continue
        near = CLOSE.intersects(f.shape)
        if away > RING:
            shapes = [few_corners(q, 8 if q.area < 3000 else 12) for q in polygons(f.shape.simplify(0.6))]
            raw += [(r, f.tags, False) for q in shapes for r in clean(q, 0.6) if r.area > 55]
            continue
        for p in clean(f.shape, 0.3 if near else 0.6):
            if (number(f['building:levels']) or 0) >= 12 and p.area > 1500:
                tower, rest = on_a_base(p)
                raw.append((tower, f.tags, near))
                raw += [(q, {'building': 'commercial', 'building:levels': '3'}, near) for q in rest]
            elif near or p.area > 36:
                raw.append((p, f.tags, near))
    raw.append((STAGE, {'building': 'public', 'building:levels': '2', 'height': '10'}, True))
    # nothing twice: a known tower keeps its ground, then the larger outline
    tall = lambda t: number(t.get('building:levels')) or 0
    raw.sort(key=lambda r: (-(tall(r[1]) if tall(r[1]) >= 8 else 0), -r[0].area))
    tree, out, kept = shapely.STRtree([r[0] for r in raw]), [], [None] * len(raw)
    for i, (p, tags, near) in enumerate(raw):
        rest = p
        for j in sorted(tree.query(p, predicate='intersects')):
            if j < i and kept[j] is not None:
                rest = rest.difference(kept[j].buffer(0.02, join_style='mitre'), grid_size=0.01)
        parts = [p]
        if rest is not p:
            parts = [r for q in polygons(rest) for r in without_yards(q) if r.area >= 12]
            parts = [shapely.remove_repeated_points(q, 0.05) for q in parts if q.area > 0.12 * p.area and q.buffer(-1.2).area > 4]
            if sum(q.area for q in parts) < 0.35 * p.area:
                continue
        kept[i] = union(parts)
        for q in parts:
            out.append(House(q, tags, near))
    # the numbers of the houses in city.json, which the survey and the baked looks use, must never change: the stage house keeps the place in the list
    # that it had when it was still drawn round, in the middle of the theatre
    theatre = next(a.shape.centroid for a in areas('land') if a['amenity'] == 'theatre' and a.shape.area > 4600)
    place = lambda h: theatre if h.p.equals(STAGE) else h.centre
    in_order = sorted(out, key=lambda h: (not h.near, round(place(h).y), place(h).x))
    for i, h in enumerate(in_order):
        h.fact = survey.house(i, place(h))
    whole = union([in_order[i].p for i in (TALLEST, *ITS_BASE)]).buffer(0.06, join_style='mitre').buffer(-0.06, join_style='mitre')
    in_order[TALLEST].stand(TALLEST_FOOT)
    rest = [q for part in polygons(whole.difference(TALLEST_FOOT.buffer(0.02, join_style='mitre'), grid_size=0.01)) for q in polygons(split(part, LineString([(236.0, -700.0), (236.0, -400.0)]))) if q.area > 40]
    for i, q in zip(ITS_BASE, sorted(rest, key=lambda q: -q.area)):
        in_order[i].stand(q)
    # houses that came later stand behind the last near one; the far ones whose numbers they take go to the very end, all others keep theirs
    huts, first = [House(Polygon(p), {'building': 'public', 'building:levels': '1', 'height': str(high)}, True) for p, high in HUTS], sum(h.near for h in in_order)
    in_order = in_order[:first] + huts + in_order[first + len(huts):] + in_order[first:first + len(huts)]
    out += huts
    for h in out:
        decide(h, zone)
    alike(out)
    for h in out:
        if not h.h:
            h.h = round(h.floors * TALL.get(h.kind, FLOOR) + (1.0 if h.kind != 'kiosk' else 0.0), 2)
        if h.kind not in ('slab', 'tower', 'villa'):
            h.colour = CHOICE[h.kind][int(seed_of(h.centre.x, h.centre.y, 7) * 997) % len(CHOICE[h.kind])] if h not in huts else 0
    return in_order
