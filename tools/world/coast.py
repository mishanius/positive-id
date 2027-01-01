"""The walk by the sea, cut as the survey has measured it: sand up to a low wall, the walk, slabs; in the south behind the walk a lawn with palms, a
second path and a hedge. In the paving lie planted beds."""
import numpy as np
import shapely
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import substring

import survey
from geo import lines, polygons, round_corners, tangent, union

WALK, SECOND = 617932495, 447051264     # footways of the open map: the middle of the walk, and the second path
# From the middle of the walk to the sand where the survey has measured no edge: metres along the walk, metres towards the sea
BETWEEN = [(145, 5.5), (156, 9.0), (164, 9.0), (172, 6.5), (188, 4.3)], [(244, 4.0), (252, 7.0), (262, 7.0), (270, 6.0), (284, 5.0)]
SLABS = 19.0                            # so wide is the paving from the sand on, where no lawn lies behind it
STEPS = Point(-426.0, 137.0)            # broad steps lead down to the sand here


def side(line: LineString, a: float, b: float):
    """The strip from a to b metres on the left of a line: towards the land."""
    whole = line.buffer(b, single_sided=True)
    return whole.difference(line.buffer(a, single_sided=True)) if a else whole


class Coast:
    """`sand` and `inland`: what lies on both sides of the edge; `paved`, `lawn`, `planted`; lines where people walk: `near`, `far`, `second`; `hedge`: a line of plants."""

    def __init__(self, by_id: dict):
        walk, second = by_id[WALK].shape, by_id[SECOND].shape
        north, middle, south = ([(x, -z) for x, z in p['p']] for p in sorted(survey.facts()['promenade'], key=lambda p: ('north', 'middle', 'south').index(p['part'])))

        def towards_sea(rows) -> list:
            out = []
            for s, d in rows:
                q, (dx, dy) = walk.interpolate(s), tangent(walk, s)
                out.append((q.x + dy * d, q.y - dx * d))
            return out
        tail = [(s, 2.6) for s in (*np.arange(562, walk.length - 5, 12), walk.length - 0.6)]
        self.front = front = LineString(round_corners(np.array(north + towards_sea(BETWEEN[0]) + middle + towards_sea(BETWEEN[1]) + south + towards_sea(tail)), 9.0))
        a, b = front.project(Point(south[0])), front.project(Point(south[-1]))
        wide, self.south, tail = substring(front, 0, a), substring(front, a, b), substring(front, b, front.length)
        self.zone = side(self.south, 0, 23.0)
        self.paved = union([side(wide, 0, SLABS), side(self.south, 0, 7.4), side(self.south, 16.2, 20.0), side(tail, 0, 5.8)]).buffer(0.3).buffer(-0.3)
        self.lawn = union([side(self.south, 7.4, 16.2), side(self.south, 20.0, 23.0)])
        up_to = substring(front, 0, b)
        self.sand, self.inland = up_to.buffer(-16.0, single_sided=True), side(up_to, 0, 26.0)
        self.near, self.far = front.offset_curve(4.1), wide.offset_curve(14.0)
        rest = [q for q in second.coords if Point(q).distance(self.zone) > 4 and q[1] < south[-1][1]]
        self.second = LineString([*self.south.offset_curve(18.3).coords, *rest])
        self.hedge = self.south.offset_curve(21.6)
        beds = [Polygon([(x, -z) for x, z in b['p']]).buffer(0).buffer(1.1).buffer(-2.2).buffer(1.1).simplify(0.15) for b in survey.facts()['beach'] if b['what'] == 'planted']
        self.planted = union([p for bed in beds for p in polygons(bed) if p.area > 12 and p.intersection(self.zone).area < 0.3 * p.area])

    def down(self, water, sand) -> list[LineString]:
        """Where people walk on the sand: along the water, where it is firm, and from the walk to there."""
        shore = [l for l in lines(shapely.line_merge(water.buffer(9.0).boundary.intersection(sand.buffer(-2.0)))) if l.length > 60]
        firm, out = union(shore), []
        ends = [self.near.project(p) for p in (STEPS, Point(-508.2, -46.2), Point(-543.6, -120.3))]      # where a path comes across the lawn
        for s in (*np.arange(12.0, self.near.project(Point(self.south.coords[0])), 52.0), *ends):
            q, (dx, dy) = self.near.interpolate(s), tangent(self.near, s)
            hit = LineString([q, (q.x + dy * 150, q.y - dx * 150)]).intersection(firm)
            if not hit.is_empty:
                out.append(LineString([q, min((Point(c) for c in shapely.get_coordinates(hit)), key=q.distance)]))
        return shore + out
