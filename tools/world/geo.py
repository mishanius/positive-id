"""The cached OpenStreetMap files as shapely geometry in metres: x east, y NORTH, origin in the middle of the square.

Everything here works with y north (counter-clockwise is positive, as in school); only output.py turns it into z = -y.
"""
import functools
import json
import math
import pathlib

import numpy as np
import shapely
from PIL import Image, ImageDraw
from pyproj import Transformer
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import polygonize, unary_union

HERE = pathlib.Path(__file__).parent
CACHE = HERE / 'cache'

# The square holds the beach and the promenade (north-west), the towers by the marina (south-west), the 40-floor
# towers of the centre (south), a big coastal park, seven roundabouts, two boulevards and ordinary blocks (north-east).
ORIGIN = (31.798737, 34.637186)  # lat, lon
HALF = 600.0      # the playable square
NEAR = 680.0      # full detail
REACH = 1600.0    # the camera may look this far from the middle
RING = 1700.0     # so far out the city is complete, only coarser than inside
FAR = 4000.0      # so far out stand the houses of the scenery
GRID = 0.01       # everything snaps to centimetres, so that neighbours share exact corners

SQUARE = box(-HALF, -HALF, HALF, HALF)
CLOSE = box(-NEAR, -NEAR, NEAR, NEAR)
ROUND = Point(0, 0).buffer(RING, quad_segs=16)
BELT = ROUND.difference(CLOSE)
STROLL = 900.0    # so far out people walk
NEXT_TO = box(-STROLL, -STROLL, STROLL, STROLL).difference(CLOSE)

_project = Transformer.from_crs(
    'EPSG:4326', f'+proj=tmerc +lat_0={ORIGIN[0]} +lon_0={ORIGIN[1]} +k=1 +ellps=WGS84', always_xy=True)


def metres(points: list[dict]) -> np.ndarray:
    lonlat = np.array([(p['lon'], p['lat']) for p in points])
    x, y = _project.transform(lonlat[:, 0], lonlat[:, 1])
    return np.column_stack([x, y])


def polygons(shape) -> list[Polygon]:
    """The polygons in any geometry, without crumbs."""
    if shape is None or shape.is_empty:
        return []
    if shape.geom_type == 'Polygon':
        return [shape]
    if hasattr(shape, 'geoms'):
        return [p for g in shape.geoms for p in polygons(g)]
    return []


def lines(shape) -> list[LineString]:
    if shape is None or shape.is_empty:
        return []
    if shape.geom_type in ('LineString', 'LinearRing'):
        return [LineString(shape.coords)]
    if hasattr(shape, 'geoms'):
        return [p for g in shape.geoms for p in lines(g)]
    return []


def union(shapes):
    return shapely.union_all([s for s in shapes if s is not None and not s.is_empty]) if shapes else Polygon()


class Feature:
    __slots__ = ('shape', 'tags', 'id', 'nodes', 'area')

    def __init__(self, shape, tags, id_, nodes=None, area=False):
        self.shape, self.tags, self.id, self.nodes, self.area = shape, tags, id_, nodes, area

    def __getitem__(self, key):
        return self.tags.get(key)


def _area(element) -> Polygon | None:
    if element['type'] == 'way':
        pts = metres(element['geometry'])
        shape = Polygon(pts) if len(pts) >= 4 else None
    else:
        def rings(inner: bool):
            parts = [LineString(metres(m['geometry'])) for m in element['members']
                     if len(m.get('geometry') or []) > 1 and (m['role'] == 'inner') == inner]
            return unary_union(list(polygonize(unary_union(parts)))) if parts else Polygon()
        shape = rings(False).difference(rings(True))
    if shape is None or shape.is_empty:
        return None
    return shape if shape.is_valid else shapely.make_valid(shape, method='structure', keep_collapsed=False)


@functools.cache
def elements(name: str) -> list[dict]:
    return json.loads((CACHE / f'{name}.json').read_text())['elements']


@functools.cache
def areas(name: str) -> list[Feature]:
    """Closed ways and multipolygons."""
    out = []
    for e in elements(name):
        if e['type'] == 'way' and (len(e.get('geometry', [])) < 4 or e['geometry'][0] != e['geometry'][-1]):
            continue
        if e['type'] == 'node':
            continue
        shape = _area(e)
        if shape is not None and not shape.is_empty:
            out.append(Feature(shape, e.get('tags', {}), e['id'], area=True))
    return out


@functools.cache
def ways(name: str) -> list[Feature]:
    return [Feature(LineString(metres(e['geometry'])), e.get('tags', {}), e['id'], e['nodes'])
            for e in elements(name) if e['type'] == 'way' and len(e.get('geometry', [])) > 1]


@functools.cache
def points() -> list[Feature]:
    return [Feature(Point(*metres([e])[0]), e.get('tags', {}), e['id']) for e in elements('points') if e['type'] == 'node']


@functools.cache
def sea() -> Polygon:
    """Water lies on the right of a coastline way."""
    coast = shapely.line_merge(union([w.shape for w in ways('land') if w['natural'] == 'coastline']))
    long = max(lines(coast), key=lambda l: l.length)
    pts = np.array(long.coords)
    if pts[0, 1] > pts[-1, 1]:  # from south to north
        pts = pts[::-1]
    far = 40000.0
    ring = np.vstack([[pts[0, 0] - 9000, -far], pts, [pts[-1, 0] + 9000, far], [-far, far], [-far, -far]])
    shape = Polygon(ring)
    return shape if shape.is_valid else max(polygons(shape.buffer(0)), key=lambda p: p.area)


@functools.cache
def _quarters() -> dict:
    return json.loads((HERE / 'quarters.json').read_text())


def quarter(x: float, y: float) -> tuple[float, ...]:
    """What the quarter looks like in reality: share of tiled roofs among small houses, height compared with the usual one,
    share of tree crowns between the houses, share of white roofs; of the open ground between the houses: share of paving, of lawn."""
    part = _quarters()['ring' if math.hypot(x, y) < RING else 'outside']
    i, j, q = math.floor(x / part['cell']), math.floor(y / part['cell']), part['q']
    for a, b in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
        if (v := q.get(f'{i + a},{j + b}')) is not None:
            return tuple(v)
    return 0.0, 1.0, 0.18, 0.7, 0.53, 0.09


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


# ------------------------------------------------------------------------------------------------ small geometry

def unit(v):
    n = math.hypot(v[0], v[1])
    return (v[0] / n, v[1] / n) if n else (0.0, 0.0)


def heading(dx: float, dy_north: float) -> float:
    """The contract's heading, atan2(dx, dz), for a direction given with y north."""
    return math.atan2(dx, -dy_north)


def tangent(line: LineString, at: float) -> tuple[float, float]:
    a, b = line.interpolate(max(at - 0.5, 0)), line.interpolate(min(at + 0.5, line.length))
    return unit((b.x - a.x, b.y - a.y))


def round_corners(pts: np.ndarray, radius: float, step: float = math.radians(9)) -> np.ndarray:
    """Replaces every corner by an arc, as wide as the neighbouring pieces allow."""
    pts = np.asarray(pts, float)
    keep = np.ones(len(pts), bool)
    keep[1:] = np.hypot(*np.diff(pts, axis=0).T) > 0.05
    pts = pts[keep]
    if len(pts) < 3:
        return pts
    out = [pts[0]]
    for i in range(1, len(pts) - 1):
        a, b, c = pts[i - 1], pts[i], pts[i + 1]
        la, lc = np.hypot(*(a - b)), np.hypot(*(c - b))
        ua, uc = (a - b) / la, (c - b) / lc
        turn = math.pi - math.acos(float(np.clip(ua @ uc, -1, 1)))
        if turn < step * 0.6:
            out.append(b)
            continue
        cut = min(radius * math.tan(turn / 2), 0.48 * la, 0.48 * lc)
        n = max(2, math.ceil(turn / step))
        p0, p2 = b + ua * cut, b + uc * cut
        # a quadratic curve through the corner is within centimetres of the arc for these angles
        for t in np.linspace(0, 1, n + 1):
            out.append((1 - t) ** 2 * p0 + 2 * t * (1 - t) * b + t * t * p2)
    out.append(pts[-1])
    out = np.array(out)
    keep = np.ones(len(out), bool)
    keep[1:] = np.hypot(*np.diff(out, axis=0).T) > 0.02
    return out[keep]


def seed_of(x: float, y: float, salt: int = 0) -> float:
    """0..1, the same for the same place in every run."""
    h = (int(round(x * 10)) * 73856093) ^ (int(round(y * 10)) * 19349663) ^ (salt * 83492791)
    h = (h ^ (h >> 13)) * 1274126177 & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFFFF) / 0x1000000
