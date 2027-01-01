"""What is really there: the facts of the survey (tools/survey/facts.json) brought onto this map: roof, floors and height of the houses, and the
place, width and colour of every crown that one sees from above, and what lies on the ground between the houses."""
import functools
import json
import math

import numpy as np
import shapely
from scipy.ndimage import distance_transform_edt, gaussian_filter, zoom
from shapely.geometry import LineString, Point, Polygon, box

from geo import HERE, NEAR, areas, polygons, seed_of, union

SAIL_SQUARE = (-292.0, -684.0)     # x, y (north): a round lawn with a ring of light path and steel sails in its middle
WIDER = 1.4         # the circles of the survey lie inside the crowns; so much wider they cover the green best


# What people see on the roundabouts: x, y (north) of the middle, the ground, then kinds of plants: how many, how far from the middle (1: the kerb), how large
ROUNDABOUTS = [
    (-21, 115, 'plaza', []),        # a spiral of light paving
    (-235, 60, 'soil', [('bush', 9, 0.55, 0.7)]),
    (121, 192, 'soil', [('bush', 5, 0.7, 0.6)]),
    (481, 568, 'soil', [('bush', 6, 0.7, 0.7)]),
    (164, -516, 'soil', []),
    (-601, -319, 'soil', [('date_palm', 6, 0.6, 1.1), ('bush', 12, 0.84, 0.8)]),
    (-460, -188, 'soil', [('washington_palm', 5, 0.45, 0.45)]),
]


def roundabout(isle) -> tuple | None:
    """What is known of the middle of this roundabout: its ground and its plants."""
    c = isle.centroid
    return next(((ground, plants) for x, y, ground, plants in ROUNDABOUTS if math.hypot(c.x - x, c.y - y) < 14 and isle.area > 40), None)


@functools.cache
def facts() -> dict:
    return json.loads((HERE.parent / 'survey' / 'facts.json').read_text())


# floors and height of the white hall by the sea, as people judge it from the street: the survey was not sure from above
JUDGED = {214: (2, 8.0)}


def house(number: int, centre) -> dict:
    """Roof ('flat', 'tiled' or 'mixed'), floors and height of a house, as far as they are known. The numbers are those of city.json."""
    f = facts()['buildings'].get(str(number))
    if f is None:
        roof = facts()['ring']['roofs'].get(str(number))
        return {'roof': roof[0]} if roof else {}
    assert math.dist(f['at'], (centre.x, -centre.y)) < 1, f'house {number}: the survey has counted other houses'
    half = f['roof']['kind'] == 'tiled' and f['roof'].get('tiles', 1) < 0.6
    out = {'roof': 'mixed' if half else f['roof']['kind']}
    if number in JUDGED:
        out |= dict(zip(('floors', 'h'), JUDGED[number]), sure=0.9)
    elif f['sure'] >= 0.6:
        n = f['floors']         # a storey is 3 m high, and the roof has an edge
        out |= {'sure': f['sure'], 'floors': n, 'h': round(min(max(f['h'], 2.95 * n + 0.6), 5.0 * n + 1), 2)}
    return out


def crowns(ring=False) -> list[tuple]:
    """The widest first: x, y (north) of the trunk, width, kind of tree, and its colour in the sun."""
    if ring:
        rows = [(x, z, w, 'round', colour, 1) for x, z, w, colour in facts()['ring']['trees']]
    else:       # what is dark on sand and bare earth but not green is dry scrub: the survey doubts it, on such ground it is likely
        rows = [(x, z, w, 'bush', colour, 0.7) if kind != 'palm' and 0.35 <= sure < 0.6 and w < 3.6 and wild(x, -z) else (x, z, w, kind, colour, sure)
                for x, z, w, kind, colour, sure in facts()['trees']]
    return [(x, -z, min(w * WIDER, 11.0) if kind == 'round' else w, species(x, -z, w * WIDER, kind, colour), five_bits(colour))
            for x, z, w, kind, colour, sure in sorted(rows, key=lambda t: -t[2]) if sure >= (0.7 if kind == 'bush' else 0.6)]


def bushes() -> list[tuple]:
    """The bushes on the bare plots around the square, like `crowns`, but the nearest first."""
    return [(x, -z, w, 'bush', five_bits(colour)) for x, z, w, colour in sorted(facts()['ring']['bushes'], key=lambda t: math.hypot(t[0], t[1])) if w >= 1.4]


def ground_of(isle) -> str:
    """What one walks on in a green strip or on a roundabout today: 'grass', 'soil', or paving of one kind or another."""
    known = roundabout(isle)
    if known:
        return known[0]
    lines, seen = _strips()[0], {}
    for s in facts().get('flights', {}).get('strips', []):
        if lines[s['strip']].distance(isle) < 3:
            kind = 'grass' if 'lawn' in s['now'] else 'soil' if 'soil' in s['now'] else 'pavement'
            seen[kind] = seen.get(kind, 0) + lines[s['strip']].intersection(isle.buffer(3.0)).length
    return max(seen, key=seen.get) if seen and max(seen.values()) > 4 else 'grass'


def sea_palms(beds) -> list[tuple]:
    """Palms in the lawn and the planted beds by the sea. The survey is not sure of each one from above, but people on the walk see them."""
    return [(x, -z) for x, z, w, kind, colour, sure in facts()['trees'] if kind == 'palm' and 0.4 <= sure < 0.6 and beds.contains(Point(x, -z))]


BEACH = {'shade roof': 'shade_roof', 'volleyball net': 'volleyball_net', 'painted block': 'painted_block', 'hexagon shade': 'hexagon_shade'}


def beach() -> list[tuple]:
    """What stands on the beach: name of its model, x, y (north), heading."""
    return [(BEACH[b['what']], b['x'], -b['z'], round(math.radians(b['heading']), 3)) for b in facts()['beach'] if b['what'] in BEACH]


@functools.cache
def _strips() -> tuple:
    lines = [LineString([(x, -z) for x, z in s['p']]) for s in facts()['strips']]
    return lines, shapely.STRtree(lines)


def strip(isle) -> str | None:
    """What people on the street see in a green strip between two carriageways: palms, trees, mixed, few or only lawn; None where nobody has looked."""
    if isle.contains(Point(SAIL_SQUARE)):
        return 'lawn'
    lines, tree = _strips()
    seen: dict = {}
    for i in tree.query(isle, predicate='dwithin', distance=3.0):
        s = facts()['strips'][i]
        if s['where'] == 'strip' and s.get('grows'):
            seen[s['grows']] = seen.get(s['grows'], 0) + lines[i].intersection(isle.buffer(3.0)).length
    return max(seen, key=seen.get) if seen and max(seen.values()) > 4 else None


@functools.cache
def _sides() -> tuple:
    """Pieces of street where people have looked at the kerbs."""
    lines, _ = _strips()
    own = [(line, s) for line, s in zip(lines, facts()['strips']) if s['where'] == 'street']
    return own, shapely.STRtree([line for line, _ in own])


def parked(p, d, side: int) -> tuple[str, float, tuple, float] | None:
    """How cars stand beside a street at this place of its middle line: 'along', 'slanted', 'across' or 'none', and the share of the kerb that they
    take, a name for this kerb, and its length; None where nobody has looked. `d`: the way the line runs, `side`: 1 on its right, -1 on its left."""
    own, tree = _sides()
    k = tree.query_nearest(p, max_distance=3.0)
    if not len(k):
        return None
    line, s = own[k[0]]
    at = line.project(p)
    a, b = line.interpolate(max(at - 1, 0)), line.interpolate(min(at + 1, line.length))
    same = (b.x - a.x) * d[0] + (b.y - a.y) * d[1] > 0
    way = 'right' if same == (side > 0) else 'left'
    seen = s.get(way + '_parked')
    return (*seen, (int(k[0]), way), line.length) if seen else None


def railings() -> list[tuple]:
    """Railings at the kerb: the line, and the name of the model: tubes bent in loops or level ones in strong colours, or plain straight bars."""
    return [(LineString([(x, -z) for x, z in r['p']]), 'railing_bars' if 'straight' in r['how'] else 'railing') for r in facts().get('railings', [])]


def masts() -> list[tuple]:
    """Lattice masts of the local power line that stand alone: x, y (north), good to three to eight metres. Those that wires join are in places.py."""
    return [(run[0][0], -run[0][1]) for run in facts().get('masts', []) if len(run) == 1]


def palm_rows() -> list[tuple]:
    """Rows of palms beside the streets: the line, on its right side 1 and on its left -1, and how full the row is."""
    lines, _ = _strips()
    return [(line, side, 1.0 if s.get(way) == 'palms' else 0.5) for line, s in zip(lines, facts()['strips']) if s['where'] == 'street'
            for way, side in (('right', 1), ('left', -1)) if s.get(way) in ('palms', 'mixed')]


def buses() -> list[tuple]:
    """Parked buses in rows: x, y (north) and the direction of the front, as (dx, dy). The survey has seen most of them as two boxes of 5.6 m in line."""
    boxes = facts()['buses']
    turn = [math.radians(np.median([b for u, v, b in boxes if math.hypot(u - x, v - z) < 16])) for x, z, _ in boxes]
    lines, out = [], []
    for (x, z, _), a in zip(boxes, turn):
        dx, dy = math.sin(a), -math.cos(a)
        at, off = x * dx - z * dy, -x * dy - z * dx         # along the bus, and across
        home = [q for q in lines if q[0] == a and any(abs(at - u) < 7 and abs(off - v) < 1.3 for u, v in q[1])]
        for q in home:
            lines.remove(q)
        lines.append((a, [(at, off)] + [t for q in home for t in q[1]]))
    for a, line in lines:
        dx, dy = math.sin(a), -math.cos(a)
        first, last, off = min(u for u, _ in line) - 2.8, max(u for u, _ in line) + 2.8, np.mean([v for _, v in line])
        n = max(1, round((last - first) / 12.2))
        for k in range(n):
            u = first + (k + 0.5) * (last - first) / n
            out.append((u * dx - off * dy, u * dy + off * dx, dx, dy))
    return out


def court(x: float, y: float) -> int | None:
    """The colour of the sports ground at this place, 0xRRGGBB, as far as the survey knows it."""
    near = [(math.hypot(c['x'] - x, -c['z'] - y), c['colour']) for c in facts().get('courts', [])]
    return int(min(near)[1][1:], 16) if near and min(near)[0] < 15 else None


def sails() -> list[tuple]:
    """Tents over playgrounds and yards: name of the model, x, y (north) and heading. The three large fields of sails are in places.py, one tent is with the beach."""
    out = []
    for s in facts().get('sails', []):
        if 'tent' in s['what'] and math.hypot(s['x'] + 446, s['z'] + 71) > 5:
            (x0, z0), (x1, z1) = s['panels'][0]['p'][:2]
            out.append(('tent_' + s['what'].split()[0], s['x'], -s['z'], round(math.atan2(x1 - x0, z1 - z0), 3)))
    return out


def tracks():
    """Paths that feet and wheels have worn into open ground. The dark ones are left out: the ground knows no darker path."""
    return shapely.union_all([LineString([(x, -z) for x, z in t['p']]).simplify(0.4).buffer(t['width'] / 2, quad_segs=2) for t in facts()['tracks'] if t['tone'] == 'light'])


def five_bits(colour: str) -> int:
    """0xRRGGBB with 32 steps a channel, as the packed file keeps it."""
    return sum(((v >> 3) << 3 | v >> 5) << 8 * k for k, v in enumerate(reversed(bytes.fromhex(colour[1:]))))


@functools.cache
def _parks():
    shape = union([a.shape for a in areas('land') if a['leisure'] in ('park', 'garden') or a['landuse'] in ('forest', 'recreation_ground', 'cemetery')])
    shapely.prepare(shape)
    return shape


def wild(x: float, y: float) -> bool:
    """In a park, or on dry grass, bare earth and sand."""
    r = facts()['ground' if max(abs(x), abs(y)) < 688 else 'ring']['raster']
    i, j = int((-y - r['z0']) // r['cell']), int((x - r['x0']) // r['cell'])
    return 0 <= i < len(r['rows']) and 0 <= j < len(r['rows'][i]) and r['rows'][i][j] in 'dbDBS' or _parks().contains(Point(x, y))


def species(x: float, y: float, width: float, kind: str, colour: str) -> str:
    """What the colour and the place say; what they do not say goes by the shares that are usual in the city."""
    if kind != 'round':
        return {'palm': 'date_palm'}.get(kind, kind)
    r, g, b = (int(colour[i:i + 2], 16) for i in (1, 3, 5))
    light, dice, open_ground = 0.299 * r + 0.587 * g + 0.114 * b, seed_of(x, y, 28), wild(x, y)
    grey = light > 98 and g - (r + b) / 2 < 0.15 * light
    if width >= 6:
        if light < 97:
            return 'ficus'
        if open_ground:
            return 'eucalyptus' if dice < 0.25 else 'pine' if dice < 0.4 else 'broadleaf'
        return 'sycamore' if width >= 8.5 and dice < 0.15 else 'pine' if width < 9 and dice > 0.88 else 'broadleaf'
    if grey:
        return 'olive'
    if open_ground:
        return 'broadleaf'
    return 'ficus' if light < 97 else 'pine' if dice < 0.1 else 'cypress' if dice < 0.16 else 'broadleaf'


GROUND = {'L': 1, 'D': 1, 'P': 2, 'A': 3, 'B': 4}       # grass, green or dry; paved; asphalt; bare earth. Nobody sees what lies under roofs


def ground(raster: dict, tar=False) -> list:
    """What lies between the houses: where grass grows, what is paved, and with `tar` what is asphalt (else that is paved as well); the rest is bare
    earth. `raster` has a letter for every few metres, small ones for the ground under a tree. What is unknown is like the nearest known place."""
    kinds = np.array([[GROUND.get(c.upper(), 0) for c in row] for row in raster['rows']])
    if not tar:
        kinds[kinds == 3] = 2
    out = np.abs(raster['x0'] + (np.arange(len(kinds)) + 0.5) * raster['cell']) > NEAR + 20
    kinds[(out[:, None] | out) & (np.array([list(row) for row in raster['rows']]) == '.')] = 4      # beyond the picture there are fields and sand
    kinds = kinds[tuple(distance_transform_edt(kinds == 0, return_distances=False, return_indices=True))]
    cell, fine = raster['cell'], 4      # borders run between the cells, not along them
    fields = np.stack([zoom(gaussian_filter((kinds == k).astype(float), 0.55), fine, order=1, grid_mode=True, mode='nearest') for k in (1, 2, 3, 4)])
    best, step, r, least = fields.argmax(0) + 1, cell / fine, 0.24 * cell, 2.8 * cell * cell      # square metres: smaller spots are left out
    x0, z0 = raster['x0'] + 0.06, raster['z0'] + 0.09       # no border runs exactly through the cells of the map of layers
    shapes = []
    for k in (1, 2, 3) if tar else (1, 2):
        rows = []
        for i, row in enumerate(best == k):
            ends = np.flatnonzero(np.diff(np.concatenate([[0], row.view(np.int8), [0]])))
            rows += [box(x0 + a * step, -z0 - (i + 1) * step, x0 + b * step, -z0 - i * step) for a, b in ends.reshape(-1, 2)]
        whole = shapely.union_all(rows).buffer(r, quad_segs=2).buffer(-2 * r, quad_segs=2).buffer(r, quad_segs=2)
        pieces = [Polygon(p.exterior, [h for h in p.interiors if Polygon(h).area > least]) for p in polygons(whole) if p.area > least]
        shapes.append(shapely.union_all(pieces).simplify(0.28 * cell))
    return shapes
