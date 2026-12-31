"""What is really there: the facts of the survey (tools/survey/facts.json) brought onto this map: roof, floors and height of the houses, and the
place, width and colour of every crown that one sees from above, and what lies on the ground between the houses."""
import functools
import json
import math

import numpy as np
import shapely
from scipy.ndimage import distance_transform_edt, gaussian_filter, zoom
from shapely.geometry import Polygon, box

from geo import HERE, NEAR, polygons

WIDER = 1.4         # the circles of the survey lie inside the crowns; so much wider they cover the green best


@functools.cache
def facts() -> dict:
    return json.loads((HERE.parent / 'survey' / 'facts.json').read_text())


def house(number: int, centre) -> dict:
    """Roof ('flat', 'tiled' or 'mixed'), floors and height of a house, as far as they are known. The numbers are those of city.json."""
    f = facts()['buildings'].get(str(number))
    if f is None:
        roof = facts()['ring']['roofs'].get(str(number))
        return {'roof': roof[0]} if roof else {}
    assert math.dist(f['at'], (centre.x, -centre.y)) < 1, f'house {number}: the survey has counted other houses'
    half = f['roof']['kind'] == 'tiled' and f['roof'].get('tiles', 1) < 0.6
    out = {'roof': 'mixed' if half else f['roof']['kind']}
    if f['sure'] >= 0.6:
        n = f['floors']         # a storey is 3 m high, and the roof has an edge
        out |= {'sure': f['sure'], 'floors': n, 'h': round(min(max(f['h'], 2.95 * n + 0.6), 5.0 * n + 1), 2)}
    return out


def crowns(ring=False) -> list[tuple]:
    """The widest first: x, y (north) of the trunk, width, kind of tree."""
    rows = [(x, z, w, 'round', colour, 1) for x, z, w, colour in facts()['ring']['trees']] if ring else facts()['trees']
    return [(x, -z, min(w * WIDER, 11.0) if kind != 'bush' else w, species(w * WIDER, kind, colour))
            for x, z, w, kind, colour, sure in sorted(rows, key=lambda t: -t[2]) if sure >= (0.7 if kind == 'bush' else 0.6)]


def species(width: float, kind: str, colour: str) -> str:
    """Dark crowns are ficus, small grey ones olives."""
    if kind == 'bush':
        return kind
    if kind == 'palm':
        return 'washington_palm' if width < 5 else 'date_palm'
    r, g, b = (int(colour[i:i + 2], 16) for i in (1, 3, 5))
    light = 0.299 * r + 0.587 * g + 0.114 * b
    return 'olive' if width < 7 and light > 98 and g - (r + b) / 2 < 0.15 * light else 'ficus' if light < 97 else 'broadleaf'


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
