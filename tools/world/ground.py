"""Turns overlapping shapes into one flat jigsaw: every square metre belongs to exactly one layer.

All outlines are cut at each other (snapped to centimetres), the pieces get the first layer in the list that covers
them, and pieces of one layer in one block of 100 m are joined. Shared edges are then simplified together, so
neighbours keep the same corner points and there are no cracks.
"""
import collections
import math

import mapbox_earcut
import numpy as np
import shapely
from shapely.geometry import LineString, Point, Polygon, box

from geo import CLOSE, GRID, NEAR, lines, polygons

# 'lake' is written as a second mesh of the layer 'water', after the sea: whoever looks for the shore takes the first one
LAYERS = ['asphalt', 'parking', 'pavement', 'plaza', 'path', 'grass', 'soil', 'sand', 'court', 'playground', 'water', 'lake']
# everything beside the road lies at one height: a step of two centimetres would only cost corners and let light through
HEIGHT = {'asphalt': 0.0, 'parking': 0.0, 'pavement': 0.14, 'plaza': 0.14, 'path': 0.14, 'grass': 0.14, 'soil': 0.14, 'sand': 0.14,
          'court': 0.14, 'playground': 0.14, 'water': -0.35, 'lake': -0.35}
TOLERANCE = (0.28, 0.9, 3.4)     # roots of the small triangles that may be cut off: about 5 cm in the square, 30 cm around it, 2 m far away
FLAT = {k: 0.0 if v >= 0 else v for k, v in HEIGHT.items()}      # around the square everything lies at one height: no kerb can be seen from there
ROAD = ('asphalt', 'parking')
BLOCK = 100.0
CELL = 10.0         # sand is not flat: it needs points inside


def grid_lines(shape, step: float) -> list[LineString]:
    if shape.is_empty:
        return []
    x0, y0, x1, y1 = shape.bounds
    xs = np.arange(math.ceil(x0 / step) * step, x1, step)
    ys = np.arange(math.ceil(y0 / step) * step, y1, step)
    raw = [LineString([(x, y0), (x, y1)]) for x in xs] + [LineString([(x0, y), (x1, y)]) for y in ys]
    shapely.prepare(shape)
    return [part for l in raw for part in lines(l.intersection(shape))]


class Ground:
    """faces, their layer, and who touches whom."""

    def __init__(self, zones: list):
        """zones: (frame, layers, tolerance, block) from the middle outwards. The layers of a zone go from the most to the least
        important, and the last one has to cover the whole frame."""
        self.zones = zones
        edges, sand = [], []
        for k, (frame, layers, _, block) in enumerate(zones):
            edges += [LineString(r.coords) for p in polygons(frame) for r in (p.exterior, *p.interiors)]
            for layer, shape in layers:
                shape = shapely.set_precision(shape.intersection(frame), GRID)
                if not shape.is_empty:
                    edges += [LineString(r.coords) for p in polygons(shape) for r in (p.exterior, *p.interiors)]
                    if layer == 'sand' and k == 0:
                        sand.append(shape)
            edges += grid_lines(frame, block)
        edges += grid_lines(shapely.union_all(sand), CELL)
        noded = shapely.union_all(edges, grid_size=GRID)
        self.faces = np.array(shapely.get_parts(shapely.polygonize([noded])), dtype=object)
        spots = shapely.point_on_surface(self.faces)
        self.layer = np.full(len(self.faces), -1)
        self.zone = np.full(len(self.faces), -1)
        tree = shapely.STRtree(spots)
        for k, (frame, layers, _, _) in enumerate(zones):
            for part in polygons(frame):
                self.zone[tree.query(part, predicate='contains')] = k
        free = np.ones(len(self.faces), bool)
        for k, (frame, layers, _, _) in enumerate(zones):
            for layer, shape in layers:
                for part in polygons(shape):
                    shapely.prepare(part)
                    hit = tree.query(part, predicate='intersects')
                    hit = hit[free[hit] & (self.zone[hit] == k)]
                    self.layer[hit] = LAYERS.index(layer)
                    free[hit] = False
        close = self.zone == 0
        self.spots, self.close = spots, close
        if (self.layer < 0).any():
            lost = self.faces[self.layer < 0]
            raise AssertionError(f'{len(lost)} pieces without a layer, {shapely.area(lost).sum():.1f} m², e.g. at {lost[0].centroid}')
        self.crumbs()
        self.join()
        self.touch()

    def join(self) -> None:
        """Pieces of the same layer in the same block become one, and shared edges lose their needless corners."""
        spot = shapely.get_coordinates(self.spots)
        groups = collections.defaultdict(list)
        for i, (x, y) in enumerate(spot):
            k = int(self.zone[i])
            size = CELL if k == 0 and LAYERS[self.layer[i]] == 'sand' else self.zones[k][3]
            groups[k, int(self.layer[i]), size, math.floor(x / size), math.floor(y / size)].append(i)
        parts, layer, zone = [], [], []
        for z, (_, _, tolerance, _) in enumerate(self.zones):
            keys = sorted(k for k in groups if k[0] == z)
            shapes = [shapely.coverage_union_all(self.faces[groups[k]]) for k in keys]
            shapes = shapely.coverage_simplify(np.array(shapes, dtype=object), tolerance, simplify_boundary=False)
            for k, shape in zip(keys, shapes):
                for p in polygons(shape):
                    parts.append(p)
                    layer.append(k[1])
                    zone.append(z)
        self.faces, self.layer, self.zone = np.array(parts, dtype=object), np.array(layer), np.array(zone)
        self.close = self.zone == 0
        self.spots = shapely.point_on_surface(self.faces)

    def crumbs(self) -> None:
        """Slivers take the layer of the neighbour they share the longest edge with."""
        small = np.where(shapely.area(self.faces) < np.array([0.12, 1.2, 4.0])[self.zone])[0]
        if not len(small):
            return
        tree = shapely.STRtree(self.faces)
        for i in small:
            best = (0.0, None)
            for j in tree.query(self.faces[i], predicate='intersects'):
                if j != i and self.zone[j] == self.zone[i]:
                    shared = self.faces[i].intersection(self.faces[j]).length
                    if shared > best[0]:
                        best = (shared, j)
            if best[1] is not None:
                self.layer[i] = self.layer[best[1]]

    def touch(self) -> None:
        """edge (two corner points) → the faces left of it, in both directions."""
        self.left = {}
        for i, f in enumerate(self.faces):
            f = shapely.geometry.polygon.orient(f, 1.0)
            for ring in (f.exterior, *f.interiors):
                c = [tuple(q) for q in np.round(np.asarray(ring.coords), 2).tolist()]
                for a, b in zip(c, c[1:]):
                    if a != b:
                        self.left[a, b] = i

    def shape(self, *names: str):
        """Everything of these layers inside the detailed part, as one shape."""
        want = [LAYERS.index(n) for n in names]
        return shapely.union_all(self.faces[np.isin(self.layer, want) & self.close])

    def kerb_edges(self) -> list[LineString]:
        """Between road and raised ground, directed so that the raised side is on the left."""
        road = {LAYERS.index(n) for n in ROAD}
        low = road | {LAYERS.index('water'), LAYERS.index('lake')}
        out = []
        for (a, b), i in self.left.items():
            j = self.left.get((b, a))
            if j is not None and self.close[i] and self.close[j] and self.layer[i] not in low and self.layer[j] in road:
                out.append(LineString([a, b]))
        return lines(shapely.line_merge(shapely.geometry.MultiLineString(out), directed=True)) if out else []

    # -------------------------------------------------------------------------------------------- triangles

    def mesh(self, height) -> dict[str, tuple[np.ndarray, np.ndarray]]:
        """layer → (x, up, z) and triangles, block after block. `height(layer, xy)` gives metres above the street.
        The step down to the road has no wall here: the kerb stones stand there."""
        size = np.array([z[3] for z in self.zones])[self.zone]
        block = np.floor(shapely.get_coordinates(self.spots) / size[:, None]).astype(int)
        out = {}
        skirts = collections.defaultdict(list)
        for (a, b), i in self.left.items():
            j = self.left.get((b, a))
            if j is None or (self.layer[i] == self.layer[j] and self.zone[i] == self.zone[j]) or (LAYERS[self.layer[j]] in ROAD and self.close[i]):
                continue
            up = height(LAYERS[self.layer[i]], np.array([a, b]), self.close[i])
            down = height(LAYERS[self.layer[j]], np.array([a, b]), self.close[j])
            if (up - down).max() > 0.012:
                skirts[self.layer[i]].append((a, b, up, np.minimum(down, up) - 0.02))
        for k, name in enumerate(LAYERS):
            pts, tris, count = [], [], 0
            mine = np.where(self.layer == k)[0]
            for i in sorted(mine, key=lambda i: (self.zone[i], *block[i])):
                p = self.faces[i]
                rings = [np.asarray(r.coords)[:-1] for r in (p.exterior, *p.interiors)]
                xy = np.vstack(rings)
                t = mapbox_earcut.triangulate_float64(xy, np.cumsum([len(r) for r in rings]).astype(np.uint32)).reshape(-1, 3).astype(np.int64)
                a, b, c = xy[t[:, 0]], xy[t[:, 1]], xy[t[:, 2]]
                size = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
                t[size < 0] = t[size < 0][:, ::-1]
                t = t[np.abs(size) > 1e-7]
                pts.append(np.column_stack([xy[:, 0], height(name, xy, self.close[i]), -xy[:, 1]]))
                tris.append(t + count)
                count += len(xy)
            for a, b, up, down in skirts.get(k, []):
                pts.append(np.array([[a[0], up[0], -a[1]], [b[0], up[1], -b[1]], [b[0], down[1], -b[1]], [a[0], down[0], -a[1]]]))
                tris.append(np.array([[0, 3, 2], [0, 2, 1]]) + count)
                count += 4
            if not pts:
                continue
            v, t = np.vstack(pts).astype(np.float32), np.vstack(tris)
            v, back = np.unique(v, axis=0, return_inverse=True)
            t = back.reshape(-1)[t]
            t = t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 2] != t[:, 0])]
            # numbered in the order of use: neighbours in space stay neighbours in memory
            order = np.full(len(v), -1)
            flat = t.reshape(-1)
            first = np.unique(flat, return_index=True)
            seq = first[0][np.argsort(first[1])]
            order[seq] = np.arange(len(seq))
            out[name] = (v[seq], order[t].astype(np.uint32))
        return out


def sand_height(sand, water):
    """From the edge of the paved ground up to a low crest and down to under the water; at the edge of the square down to the flat sand around it."""
    dry = sand.boundary.difference(water.buffer(0.6)) if not water.is_empty else sand.boundary
    shapely.prepare(dry)

    def f(xy: np.ndarray) -> np.ndarray:
        pts = shapely.points(xy)
        inland = np.asarray(shapely.distance(pts, dry))
        wet = np.asarray(shapely.distance(pts, water)) if not water.is_empty else np.full(len(xy), 1e3)
        s = np.clip(inland / 14.0, 0, 1)
        up = 0.14 + 0.36 * s * s * (3 - 2 * s) * (0.75 + 0.25 * np.sin(xy[:, 0] / 9.0) * np.cos(xy[:, 1] / 11.0))
        w = np.clip(wet / 30.0, 0, 1)
        e = np.clip((NEAR - np.abs(xy).max(1)) / 60.0, 0, 1)
        return np.round((-0.30 + (up + 0.30) * w * (2 - w)) * e * e * (3 - 2 * e), 3)
    return f
