"""Makes public/world/city.json and ground.bin from the cached map data. The same data gives the same files.

    uv venv --python 3.12 .venv
    uv pip install --python .venv/bin/python --index-url https://pypi.org/simple shapely numpy scipy pyproj mapbox_earcut pillow
    .venv/bin/python fetch.py            # once: OpenStreetMap data into cache/
    .venv/bin/python build.py            # about a minute; build.py FOLDER writes there instead
    .venv/bin/python check.py            # asserts everything, reads only the finished files
    .venv/bin/python plan.py             # draws them as a plan: cache/plan.png
"""
import hashlib
import json
import pathlib
import sys
import time

import numpy as np
import shapely
from shapely.geometry import LineString, Point

import buildings
import ground
import layout
import marks
import outer
import pack
import parking
import roads
import survey
import things
import walks
from geo import BELT, CLOSE, HALF, HERE, NEAR, ORIGIN, REACH, RING, ROUND, heading, polygons, union
from places import NAMES, OWN, READY, landmarks

MOST_CARS = 2300     # places for parked cars in the square, 1,800 of them taken at the start; more stand around it
OUT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else HERE.parent.parent / 'public' / 'world'


def flat(pts, digits=2) -> list[float]:
    """x0, z0, x1, z1 … from points with y north."""
    return [round(float(v), digits) + 0.0 for x, y in pts for v in (x, -y)]


def write(path: pathlib.Path, data: bytes) -> None:
    part = path.with_suffix('.part')
    part.write_bytes(data)
    part.rename(path)


def main() -> None:
    start = time.time()
    say = lambda text: print(f'{time.time() - start:5.1f} s  {text}', flush=True)
    houses = buildings.load()
    plan = layout.Layout(roads.Net(roads.load(NEAR + 60)), roads.Net(roads.load(RING + 80)), houses)
    cars = plan.lanes
    say(f'{len(houses)} houses, {len(cars)} lanes, {len(plan.crossings)} crossings, {len(plan.bays)} + {len(plan.rows)} bays')
    people = walks.Walks(plan, union([plan.pavement, plan.plaza, plan.path]))
    # every way through a yard or a park is a path, not only those on the map
    ways = [LineString([people.nodes[a], people.nodes[b]]) for a, b, kind in people.edges if kind == walks.PATH]
    plan.door_paths = union([p.buffer(0.95, cap_style='square') for p in people.door_paths] + [w.buffer(0.7, quad_segs=2) for w in ways]).difference(plan.beach)     # none on the sand
    say(f'{len(people.nodes)} walk nodes, {len(people.edges)} edges, {people.share:.1%} of all in one piece, {len(people.doors)} doors, {people.no_way} without a way')
    green = things.Things(plan, people)
    say(f'{len(green.trees)} trees (in the square: {dict(green.tally)}), {len(green.props)} props')
    belt = outer.Belt(plan, houses)
    around = walks.around(belt, people.nodes)
    belt.keep_clear(people.nodes + around[0], around[1])
    # what stands on the line between the two may not block a way of the ring
    green.props = [q for q in green.props if not belt.in_the_way(Point(q[1], q[2]), 0.25)]
    green.trees = [t for t in green.trees if not belt.in_the_way(Point(t[0], t[1]), 0.4)]
    wood = outer.Planter(belt)
    say(f'around it: {len(wood.trees)} trees {wood.count}, {len(belt.bays)} + {len(belt.rows)} bays')
    jigsaw = ground.Ground([(CLOSE, plan.near(), ground.TOLERANCE[0], 100.0), (BELT, belt.layers(), ground.TOLERANCE[1], 200.0),
                            (layout.WORLD.difference(ROUND), plan.scenery(), ground.TOLERANCE[2], 1000.0)])
    say(f'{len(jigsaw.faces)} pieces of ground')

    sand = ground.sand_height(union([jigsaw.shape('sand'), plan.beach.difference(CLOSE)]), plan.water)
    height = lambda layer, xy, inside: np.full(len(xy), ground.FLAT[layer]) if not inside else sand(xy) if layer == 'sand' else np.full(len(xy), ground.HEIGHT[layer])
    meshes = jigsaw.mesh(height)
    blob, table = bytearray(), []
    for name, (v, t) in meshes.items():
        entry = {'layer': 'water' if name == 'lake' else name, 'vertices': len(v), 'vertexByte': len(blob), 'indices': int(t.size), 'indexByte': len(blob) + v.nbytes}
        blob += v.tobytes() + t.tobytes()
        table.append(entry)
    say(f'{sum(len(t) for _, t in meshes.values())} triangles')

    curbs = [{'p': flat(l.simplify(0.03).coords), 'c': c} for l, c in marks.kerbs(plan, jigsaw.kerb_edges())]
    painted = [[k, round(x, 2), round(-y, 2), round(h, 3), round(a, 2), round(b, 2)] for k, x, y, h, a, b in marks.paint(plan)]
    painted += [[k, round(x, 1), round(-y, 1), round(h, 2), round(a, 1), round(b, 2)] for k, x, y, h, a, b in marks.paint_outside(plan, belt)]
    # bays that may hold a car, the ones that are filled first at the beginning
    way = union([l.line for l in cars])
    shapely.prepare(way)
    buses = parking.for_buses(survey.buses(), union([plan.lots, plan.asphalt, plan.strips, belt.lots, belt.asphalt, belt.strips]), way, union([plan.walls, belt.walls]))
    taken = union([b.rect.buffer(0.3) for b in buses])
    bays = [b for b in plan.bays + plan.rows if not taken.intersects(b.rect) and abs(b.x) < HALF + 30 and abs(b.y) < HALF + 30 and way.distance(b.rect) > 0.9]
    areas = []
    for kind, shape in (('park', plan.park), ('plaza', plan.plaza), ('beach', plan.beach), ('playground', plan.playground),
                        ('court', plan.court), ('schoolyard', plan.school), ('parking', plan.lots), ('market', plan.market)):
        for p in polygons(shape.intersection(CLOSE)):
            if p.area > 30:
                colour = survey.court(p.centroid.x, p.centroid.y) if kind == 'court' else None
                areas.append({'kind': kind, 'p': flat(p.exterior.simplify(0.4).coords[:-1], 1), **({'colour': colour} if colour else {})})
    city = {
        'origin': {'lat': ORIGIN[0], 'lon': ORIGIN[1]},
        'half': HALF, 'reach': REACH,
        'buildings': [{'p': flat(list(h.p.exterior.coords)[:-1], 2 if h.near else 1), 'h': round(h.h, 2 if h.near else 1), 'floors': h.floors, 'kind': h.kind,
                       'colour': h.colour, 'roof': h.roof, 'seed': round(h.seed, 4 if h.near else 2), 'near': bool(h.near), **({'own': True} if OWN.get(i) in READY else {})} for i, h in enumerate(houses)],
        'trees': [[round(x, 2), round(-y, 2), *more] for x, y, *more in green.trees]
        + [[round(x, 1), round(-y, 1), *more] for x, y, *more in wood.trees], 'species': things.SPECIES,
        'props': [[n, x, round(-y, 2), h] for n, x, y, h in green.props]
        + [['street_lamp', round(x, 1), round(-y, 1), round(heading(*d), 2)] for x, y, d in outer.lamps(belt)] + landmarks(houses),
        'parking': [[round(b.x, 2), round(-b.y, 2), round(heading(b.dx, b.dy), 3), k] for k, b in parking.by_importance(bays, MOST_CARS)]
        + [[round(b.x, 1), round(-b.y, 1), round(heading(b.dx, b.dy), 2), k] for k, b in belt.cars(way, taken)]
        + [[round(b.x, 1), round(-b.y, 1), round(heading(b.dx, b.dy), 2), 10] for b in buses],
        'lanes': [{'p': flat(l.pts), 'width': l.width, 'speed': round(l.speed, 1), 'next': [n.id for n in l.next], 'kind': l.kind,
                   **({'yield': [g.id for g in l.gives]} if l.gives else {})} for l in cars],
        'walks': {'nodes': [[round(x, 2), round(-y, 2)] for x, y in people.nodes], 'edges': [list(e) for e in people.edges]},
        'areas': areas, 'names': [list(n) for n in NAMES],
        'entrances': [[x, round(-y, 2), round(heading(dx, dy), 3), i] for x, y, dx, dy, i in people.doors],
        'curbs': curbs, 'marks': painted, 'ground': table,
    }
    city = pack.arrange(city, ([[round(x, 2), round(-y, 2)] for x, y in around[0]], [list(e) for e in around[1]]))
    city['stamp'] = hashlib.sha1(json.dumps(city, separators=(',', ':'), sort_keys=True).encode() + blob).hexdigest()[:12]
    text = json.dumps(city, separators=(',', ':')).encode()
    OUT.mkdir(parents=True, exist_ok=True)
    # the survey goes on while this runs: check.py compares with the facts that were used here
    for name, data in {'ground.bin': bytes(blob), 'city.json': text, 'facts.json': json.dumps(survey.facts()).encode(), **pack.pack(city, bytes(blob))}.items():
        write(OUT / name, data)
    say(f'city.json {len(text) / 1e6:.2f} MB, ground.bin {len(blob) / 1e6:.2f} MB')


if __name__ == '__main__':
    main()
