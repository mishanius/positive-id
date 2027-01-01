"""Checks the finished files public/world/city.json and ground.bin; knows nothing about how they were made.

    .venv/bin/python check.py [FOLDER]   # prints the counts, exit code 1 when something is wrong
"""
import collections
import json
import math
import pathlib
import random
import sys

import numpy as np
import shapely
from shapely.geometry import LineString, Point, Polygon, box

from geo import HERE

WORLD = HERE.parent.parent / 'public' / 'world'
KINDS = {'tower', 'slab', 'villa', 'public', 'commercial', 'industrial', 'kiosk'}
LAYERS = {'asphalt', 'parking', 'pavement', 'plaza', 'path', 'grass', 'soil', 'sand', 'court', 'playground', 'water'}
PROPS = {'street_lamp', 'traffic_light', 'bench', 'bus_stop', 'recycling_bin', 'litter_bin', 'kiosk_awning', 'shade_sail', 'playground_set',
         'beach_umbrella', 'sign_post', 'bollard', 'planter', 'scaffold', 'railing', 'railing_bars', 'lattice_mast', 'lattice_mast_box', 'shade_roof', 'volleyball_net', 'painted_block', 'hexagon_shade'}
LANDMARKS = {'culture_hall', 'amphitheatre', 'lake_bridge', 'tower_crown', 'tower_dome', 'lifeguard', 'steel_sails', 'boat_sail', 'boat_motor', 'mast_wires_a', 'mast_wires_b', 'mast_wires_c', 'sails_a', 'sails_b', 'sails_c', 'tent_square', 'tent_round',
             'harbour_crane', 'chimney', 'chimney_low', 'round_tank', 'lighthouse', 'cargo_ship', 'tower_crane', 'arts_pyramid',
             'sails_d', 'pool', 'pool_small', 'pool_lanes', 'pavilion_blue', 'arcade_arch'}
AREAS = {'park', 'plaza', 'beach', 'playground', 'court', 'schoolyard', 'parking', 'market'}
bad: list[str] = []


def want(ok, text: str) -> None:
    print(('  ok   ' if ok else '  BAD  ') + text)
    if not ok:
        bad.append(text)


def xy(p) -> np.ndarray:
    """x, y north: the usual sense of rotation."""
    a = np.asarray(p, float).reshape(-1, 2)
    return a * (1, -1)


def main(folder: pathlib.Path = WORLD) -> int:
    raw, blob = (folder / 'city.json').read_bytes(), (folder / 'ground.bin').read_bytes()
    city = json.loads(raw)
    half = city['half']
    inside = lambda x, z, m=0.0: abs(x) <= half + m and abs(z) <= half + m
    print(f'city.json {len(raw) / 1e6:.2f} MB, ground.bin {len(blob) / 1e6:.2f} MB')
    want(len(raw) < 4e6, 'city.json is under 4 MB')
    reach = city['reach']
    want(reach == 1600, 'the camera may look 1,600 m from the middle')
    want(len(blob) < 7e6, 'ground.bin is under 7 MB')
    want(half == 600 and 31.7 < city['origin']['lat'] < 31.9 and 34.5 < city['origin']['lon'] < 34.8, 'origin and half')

    # ------------------------------------------------------------------------------------------------ buildings
    B = city['buildings']
    shapes = np.array([Polygon(xy(b['p'])) for b in B], dtype=object)
    near = np.array([b['near'] for b in B])
    print(f"buildings: {len(B)}, near {near.sum()}, {dict(collections.Counter(b['kind'] for b in B if b['near']))}")
    want(all(s.is_valid and s.exterior.is_ccw for s in shapes), 'every outline is simple and counter-clockwise from above')
    want(all(b['kind'] in KINDS and 0 <= b['colour'] <= 7 and b['roof'] in ('flat', 'tiled') and 0 <= b['seed'] <= 1 for b in B), 'kind, colour, roof, seed')
    want(all(2.5 <= b['h'] <= 160 and b['floors'] >= 1 and b['h'] >= b['floors'] * 2.8 for b in B), 'heights fit the floors')
    tree = shapely.STRtree(shapes)
    a, b = tree.query(shapes, predicate='intersects')
    # the scenery is rounded to decimetres
    both = [(i, j) for i, j in zip(a, b) if i < j and shapes[i].intersection(shapes[j]).area > (0.05 if near[i] or near[j] else 2.5)]
    want(not both, f'no two buildings share ground ({len(both)})')
    c = np.array([s.centroid.coords[0] for s in shapes])
    want(all(near[i] for i in range(len(B)) if max(abs(c[i])) < half + 80), 'all houses up to 680 m are in full detail')
    want(min(s.area for s in shapes) >= 12, 'none under 12 square metres')
    walls = shapely.union_all(shapes[near])
    shapely.prepare(walls)

    # ------------------------------------------------------------------------------------------------ ground
    tris, layer_of, up = [], [], []
    ends = 0
    for g in city['ground']:
        want(g['layer'] in LAYERS and g['vertexByte'] % 4 == 0 and g['indexByte'] % 4 == 0 and g['vertexByte'] == ends, f"{g['layer']}: offsets")
        v = np.frombuffer(blob, np.float32, g['vertices'] * 3, g['vertexByte']).reshape(-1, 3)
        t = np.frombuffer(blob, np.uint32, g['indices'], g['indexByte']).reshape(-1, 3)
        ends = g['indexByte'] + g['indices'] * 4
        want(t.max() < len(v) and np.isfinite(v).all(), f"{g['layer']}: {len(v)} corners, {len(t)} triangles")
        tris.append(v[t].astype(float))
        layer_of += [g['layer']] * len(t)
    want(ends == len(blob), 'the file ends where the table says')
    names = [g['layer'] for g in city['ground']]
    want(len(set(names)) == len(names) - 1 and names.count('water') == 2, 'one mesh for each layer, and lakes in a second one of the water')
    sea = min(np.frombuffer(blob, np.float32, g['vertices'] * 3, g['vertexByte']).reshape(-1, 3)[:, 0].min() for g in [city['ground'][names.index('water')]])
    want(sea < -10000, 'the first water is the sea')
    T, layer_of = np.concatenate(tris), np.array(layer_of)
    e1, e2 = T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]
    n = np.cross(e1, e2)
    area = n[:, 1] / 2
    flat = np.abs(n[:, 1]) > 0.05 * np.linalg.norm(n, axis=1)        # the rest are the small steps, upright
    want(-area[flat & (area < 0)].sum() < 0.05, 'every triangle of the ground looks up')
    world = np.abs(T[:, :, [0, 2]]).max()
    total = (2 * world) ** 2
    want(abs(area[flat].sum() / total - 1) < 1e-6, f'the areas add up to the whole world of {2 * world / 1000:.0f} km: {area[flat].sum() / 1e6:.4f} of {total / 1e6:.4f} square km')
    F, L = T[flat], layer_of[flat]
    ground = shapely.polygons(F[:, :, [0, 2]] * (1, -1))
    look = shapely.STRtree(ground)
    rng = np.random.default_rng(5)
    for name, size, count in (('the square', half + 80, 60000), ('the city around', reach + 100, 60000), ('the scenery', world, 40000)):
        pts = shapely.points(rng.uniform(-size, size, (count, 2)))
        hit = np.bincount(look.query(pts, predicate='within')[0], minlength=count)
        want((hit == 1).mean() > 0.9999 and hit.max() <= 1, f'{count} random points in {name}: {(hit == 1).sum()} lie in exactly one piece, {(hit > 1).sum()} in two')
    close = np.abs(F[:, :, [0, 2]]).max((1, 2)) <= half + 80.001
    lo, hi = np.floor((F[close][:, :, [0, 2]].min(1) + 1e-3) / 100), np.floor((F[close][:, :, [0, 2]].max(1) - 1e-3) / 100)
    want((lo == hi).all(), 'no triangle crosses a line of the 100 m grid')
    heights = {k: (round(float(F[(L == k) & close][:, :, 1].min()), 2), round(float(F[(L == k) & close][:, :, 1].max()), 2)) for k in sorted(set(L[close]))}
    print('  heights', heights)
    want(all(heights[k] == (0, 0) for k in ('asphalt', 'parking')) and heights['pavement'] == (0.14, 0.14) and heights['sand'][0] >= -0.31 and heights['sand'][1] <= 0.51, 'heights of the layers')
    shore = F[(L == 'sand') & close].reshape(-1, 3)
    shore = shore[np.abs(shore[:, [0, 2]]).max(1) > half + 79.99]
    want(len(shore) > 10 and np.abs(shore[:, 1]).max() < 0.011, 'no step in the beach where the city around begins')
    for k in sorted(set(L)):
        print(f'    {k:10s} {area[flat][(L == k) & close].sum():9.0f} m² near')
    middle = np.hypot(*F[:, :, [0, 2]].mean(1).T)
    ring = (middle < reach + 100) & ~close
    for k in sorted(set(L)):
        print(f'    {k:10s} {area[flat][(L == k) & ring].sum() / 1e4:9.1f} hectares around it')
    part = {k: shapely.union_all(ground[(L == k) & (close | (ring if k in ('asphalt', 'parking') else False))]) for k in ('asphalt', 'parking', 'pavement', 'water')}
    road = shapely.union_all([part['asphalt'], part['parking']])
    # around the square the car parks are also the real asphalt yards, where trees and lamps may stand
    street = shapely.union_all([part['asphalt'], part['parking'].intersection(box(-half - 80, -half - 80, half + 80, half + 80))])
    shapely.prepare(road)
    shapely.prepare(street)

    # ------------------------------------------------------------------------------------------------ kerbs and marks
    K = [(LineString(xy(k['p'])), k['c']) for k in city['curbs']]
    metres = collections.Counter()
    wrong = 0.0
    for l, colour in K:
        metres[colour] += l.length
        for s in np.arange(0.4, l.length, 3.0):
            p, q = l.interpolate(s - 0.2), l.interpolate(min(s + 0.2, l.length))
            d = np.array([q.x - p.x, q.y - p.y])
            if np.hypot(*d) < 0.05:
                continue
            d /= np.hypot(*d)
            m = ((p.x + q.x) / 2, (p.y + q.y) / 2)
            left, right = Point(m[0] - d[1] * 0.2, m[1] + d[0] * 0.2), Point(m[0] + d[1] * 0.2, m[1] - d[0] * 0.2)
            wrong += road.contains(left) or not road.contains(right)
    print('kerbs, metres:', {k: round(v) for k, v in metres.items()})
    want(wrong / (sum(metres.values()) / 3) < 0.01, f'kerbs: road on the right, raised ground on the left (wrong at {wrong:.0f} of {sum(metres.values()) / 3:.0f} places)')
    want(metres['redwhite'] > 10000 and metres['grey'] > 10000 and 500 < metres['blackwhite'] < 5000 and not metres['bluewhite'],
         'kerbs are red and white along the main streets, black and white on some strips, grey elsewhere, never blue')
    M = np.array(city['marks'], float)
    print('marks:', {k: int(v) for k, v in sorted(collections.Counter(M[:, 0]).items())})
    on = shapely.contains(road.buffer(0.15), shapely.points(M[:, 1:3] * (1, -1)))
    want(on.mean() > 0.998, f'marks lie on the road ({(~on).sum()} do not)')
    turns = [LineString(xy(l['p'])) for l in city['lanes'] if l['kind'] == 'turn']
    lines = M[(M[:, 0] <= 1) | (M[:, 0] == 4)]
    f = np.column_stack([np.sin(lines[:, 3]), -np.cos(lines[:, 3])]) * (lines[:, 4:5] / 2)
    strokes = shapely.linestrings(np.stack([lines[:, 1:3] * (1, -1) - f, lines[:, 1:3] * (1, -1) + f], 1))
    # a turn may leave its own lane mark behind, but no line may cross the path of a turning car
    cut = [i for i, j in zip(*shapely.STRtree(turns).query(strokes, predicate='crosses'))]
    want(len(set(cut)) <= 0.004 * len(lines), f'no lines inside junctions ({len(set(cut))} strokes cross the way of a turning car)')

    # ------------------------------------------------------------------------------------------------ lanes
    N = city['lanes']
    ways = [xy(l['p']) for l in N]
    lines = [LineString(w) for w in ways]
    print(f"lanes: {len(N)}, {sum(l.length for l in lines) / 1000:.1f} km, {dict(collections.Counter(l['kind'] for l in N))}")
    want(all(0 <= k < len(N) for l in N for k in l['next'] + l.get('yield', [])), 'next and yield point at lanes')
    want(all(l['next'] or not inside(*l['p'][-2:]) for l in N), 'every lane that ends inside the square goes on')
    far = max(math.hypot(x, z) for l in N for x, z in zip(l['p'][::2], l['p'][1::2]))
    want(far < reach + 60, f'lanes reach out to {far:.0f} m')
    want(not [1 for l in lines if l.crosses(walls) or l.within(walls)], 'no lane runs through a house')
    want(min(l.distance(walls) for l in lines) > 0.8, f'houses keep {min(l.distance(walls) for l in lines):.1f} m from the lanes')

    def kink(p):
        d = np.diff(p, axis=0)
        w = np.unwrap(np.arctan2(d[:, 1], d[:, 0]))
        return np.degrees(np.abs(np.diff(w)).max()) if len(w) > 1 else 0.0
    worst = max((kink(w), i) for i, w in enumerate(ways))
    want(worst[0] < 25, f'bends inside a lane are under 25 degrees (worst {worst[0]:.0f}, lane {worst[1]} at {N[worst[1]]["p"][:2]})')
    joint = []
    for i, l in enumerate(N):
        for k in l['next']:
            u, v = ways[i][-1] - ways[i][-2], ways[k][1] - ways[k][0]
            joint.append((abs(math.degrees(math.atan2(u[0] * v[1] - u[1] * v[0], u @ v))), float(np.hypot(*(ways[i][-1] - ways[k][0]))), i, k))
    want(max(j[0] for j in joint) < 25 and max(j[1] for j in joint) < 0.05, f'lanes join smoothly (worst angle {max(j[0] for j in joint):.0f} degrees, widest gap {max(j[1] for j in joint):.2f} m)')
    steps = [np.diff(w, axis=0) for w in ways]
    back = [i for i, d in enumerate(steps) if len(d) > 1 and (d[1:] * d[:-1]).sum(1).min() <= 0]
    want(not back, f'no way doubles back, not even in its last metre ({len(back)} do)')

    want(all(l.is_simple for l in lines), f'no way crosses itself ({sum(not l.is_simple for l in lines)} do)')
    pair = collections.Counter((i, k) for i, l in enumerate(N) for w in l['next'] for k in N[w]['next'] if l['kind'] == 'lane')
    want(max(pair.values()) == 1, 'one way from a lane to the next one, not several')

    # two ways that cross or come too close need an order, unless they belong to one stream of cars
    before = [set() for _ in N]
    for i, l in enumerate(N):
        for k in l['next']:
            before[k].add(i)
    two = [{k for p in before[i] for k in before[p]} for i in range(len(N))]
    stream = lambda i, j: bool(i in before[j] or j in before[i] or before[i] & before[j] or i in two[j] or j in two[i] or before[i] & two[j] or before[j] & two[i])
    ordered = lambda i, j: j in N[i].get('yield', []) or i in N[j].get('yield', [])
    pairs = [(int(i), int(j)) for i, j in zip(*shapely.STRtree(lines).query(lines, predicate='dwithin', distance=2.2)) if i < j]
    loose = [(i, j) for i, j in pairs if not stream(i, j) and not ordered(i, j)]
    want(not loose, f'ways that cross or come within 2.2 m have an order: {len(pairs)} pairs, {len(loose)} without one {loose[:8]}')
    streets = [(i, j) for i, j in pairs if 'lane' in (N[i]['kind'], N[j]['kind']) and not stream(i, j)]
    want(not streets, f'streets meet only in junctions ({len(streets)} lanes are crossed or touched elsewhere) {streets[:8]}')
    off = [1 - l.intersection(road).length / l.length for l in lines]
    want(max(off) < 0.12 and np.mean(off) < 0.003, f'lanes lie on the road (worst {max(off):.0%} beside it, lane {int(np.argmax(off))} at {N[int(np.argmax(off))]["p"][:2]})')
    ring = [i for i, l in enumerate(N) if l['kind'] == 'roundabout']
    around = [np.unwrap(np.arctan2(*np.diff(ways[i], axis=0).T[::-1])) for i in ring]
    want(all(a[-1] - a[0] > -0.05 for a in around), 'roundabouts turn anti-clockwise')
    state = {}

    def circle(i) -> bool:
        stack = [(i, iter(N[i].get('yield', [])))]
        state[i] = 1
        while stack:
            k, rest = stack[-1]
            for j in rest:
                if state.get(j) == 1:
                    return True
                if j not in state:
                    state[j] = 1
                    stack.append((j, iter(N[j].get('yield', []))))
                    break
            else:
                state[k] = 2
                stack.pop()
        return False
    want(not any(circle(i) for i in range(len(N)) if i not in state), 'giving way never goes round in a circle')
    rnd, seen, stuck = random.Random(3), set(), 0
    for _ in range(300):
        i, t = rnd.randrange(len(N)), 0.0
        while t < 3600:
            seen.add(i)
            t += lines[i].length / N[i]['speed']
            if not N[i]['next']:
                stuck += 1
                break
            i = rnd.choice(N[i]['next'])
    want(not stuck, f'300 random drivers for an hour each: {stuck} got stuck, they saw {len(seen) / len(N):.0%} of the lanes')

    # ------------------------------------------------------------------------------------------------ walks and doors
    P = xy(city['walks']['nodes'])
    E = city['walks']['edges']
    parent = list(range(len(P)))

    def top(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    for i, j, _ in E:
        parent[top(i)] = top(j)
    share = collections.Counter(top(i) for i in range(len(P))).most_common(1)[0][1] / len(P)
    S = shapely.linestrings(np.stack([P[[e[0] for e in E]], P[[e[1] for e in E]]], 1))
    kind = np.array([e[2] for e in E])
    print(f'walks: {len(P)} nodes, {len(E)} edges, km by kind {[round(float(shapely.length(S[kind == k]).sum()) / 1000, 1) for k in range(4)]}')
    want(share >= 0.95, f'{share:.1%} of the nodes hang together')
    through = shapely.length(shapely.intersection(S, walls))
    want(through.max() < 0.05, f'no walk leads through a house ({(through > 0.05).sum()})')
    traffic = shapely.STRtree(lines)
    cross = set(traffic.query(S, predicate='intersects')[0])
    want(all(kind[i] == 1 for i in cross), f'only crossings lead over a lane ({sum(kind[i] != 1 for i in cross)} others do)')
    # people cross at the end of every street, but only some of these places have bars
    bars, over = M[M[:, 0] == 3][:, 1:3] * (1, -1), np.where(kind == 1)[0]
    bars = shapely.points(bars[np.abs(bars).max(1) < half + 70])      # farther out not everybody's way is in the map
    alone = shapely.STRtree(S[over]).query_nearest(bars, return_distance=True, all_matches=False)[1]
    want((alone > 1).mean() < 0.08, f'bars are painted where people cross ({(alone > 1).mean():.0%} lie on slip lanes whose island no way reaches)')
    painted = shapely.STRtree(bars).query(S[over], predicate='dwithin', distance=1.0)[0]
    print(f'  {len(set(painted))} of {len(over)} pieces of way over a street have bars')
    want((shapely.length(shapely.intersection(S, part['water'])) < 0.1).all(), 'nobody walks on water')
    D = city['entrances']
    doors = xy([v for d in D for v in d[:2]])
    out = np.array([(math.sin(d[2]), -math.cos(d[2])) for d in D])
    gap = np.array([shapes[d[3]].exterior.distance(Point(q)) for d, q in zip(D, doors)])
    want(gap.max() < 0.12, f'doors: {len(D)}, all in the wall of their house')
    want(all(not walls.contains(Point(q + o * 0.5)) and shapes[d[3]].contains(Point(q - o * 0.3)) for d, q, o in zip(D, doors, out)), 'doors open outwards')
    first = np.array([np.hypot(*(P - (q + o * 0.8)).T).min() for q, o in zip(doors, out)])
    want(first.max() < 1.2, f'a walk begins at every door (farthest {first.max():.1f} m)')
    per = collections.Counter(d[3] for d in D)
    homes = [i for i, b in enumerate(B) if b['near'] and b['kind'] != 'kiosk' and max(abs(c[i])) < half]
    want(max(per.values()) <= 2 and sum(i in per for i in homes) > 0.95 * len(homes), f'one or two doors a house; {sum(i not in per for i in homes)} of {len(homes)} houses in the square have none')

    # ------------------------------------------------------------------------------------------------ the survey of the real place
    used = folder / 'facts.json'        # what the build has seen; the survey itself may know more by now
    facts = json.loads((used if used.exists() else HERE.parent / 'survey' / 'facts.json').read_text())
    pairs = [(B[int(k)], f) for k, f in facts['buildings'].items()]
    clear = [(b, f) for b, f in pairs if f['roof']['kind'] == 'flat' or f['roof']['kind'] == 'tiled' and f['roof'].get('tiles', 1) >= 0.6]
    want(all(b['roof'] == f['roof']['kind'] for b, f in clear) and all(B[int(k)]['roof'] == r[0] for k, r in facts['ring']['roofs'].items() if r[0] != 'mixed'),
         f"every roof is tiled or flat as it really is ({len(clear)} near houses, {len(facts['ring']['roofs'])} around)")
    sure, fair = ([b['floors'] == f['floors'] for b, f in pairs if f['sure'] >= s] for s in (0.8, 0.6))
    want(all(sure) and np.mean(fair) > 0.95, f'{sum(fair)} of {len(fair)} houses that the survey knows have their real floors')
    # the walk by the sea: what lies so many metres on the land side of the edge that the survey has measured
    sort = collections.defaultdict(list)
    wet = part['water']
    for piece in facts['promenade']:
        line = LineString(xy([v for q in piece['p'] for v in q]))
        ends, m = [line.interpolate(line.length / 2 + k) for k in (-1, 1)], line.interpolate(0.5, normalized=True)
        d = np.array([ends[1].x - ends[0].x, ends[1].y - ends[0].y]) / 2
        land = max((1, -1), key=lambda k: Point(m.x - d[1] * 30 * k, m.y + d[0] * 30 * k).distance(wet))
        for s in np.arange(4.0, line.length - 4, 4.0):
            q, a, b = line.interpolate(s), line.interpolate(s - 1), line.interpolate(s + 1)
            o = np.array([a.y - b.y, b.x - a.x]) / math.dist(a.coords[0], b.coords[0]) * land
            for off, want_ in ((-4.0, 'sand'), (4.0, 'plaza'), *(((11.8, 'grass'), (18.2, 'plaza'), (21.6, 'grass')) if piece['part'] == 'south' else ((14.0, 'plaza'),))):
                hit = look.query(Point(q.x + o[0] * off, q.y + o[1] * off), predicate='within')
                sort[piece['part'], off].append(len(hit) and (L[hit[0]] == want_ or want_ != 'sand' and L[hit[0]] == 'path'))
    print('  by the sea, share of places with the right ground:', {f'{k[0]} {k[1]:+.0f} m': round(float(np.mean(v)), 2) for k, v in sort.items()})
    want(min(np.mean(v) for v in sort.values()) > 0.75, 'the walk by the sea lies behind the sand and is cut as the survey measured it')
    G, many = city['trees'], city['centre']['trees']
    for name, trees, crowns in (('the square', G[:many], [t for t in facts['trees'] if t[3] != 'bush']), ('the ring', G[many:], facts['ring']['trees'])):
        leafy = np.array([t[:2] for t in trees if city['species'][t[2]] in ('ficus', 'broadleaf', 'olive', 'eucalyptus', 'sycamore', 'pine', 'cypress')])
        gap = shapely.STRtree(shapely.points([t[:2] for t in crowns])).query_nearest(shapely.points(leafy), return_distance=True, all_matches=False)[1]
        want((gap < 4.2).mean() > 0.985, f'trees in {name} stand where a crown is in reality ({(gap < 4.2).mean():.1%} of {len(leafy)})')

    # ------------------------------------------------------------------------------------------------ bays, trees, props
    Q = city['parking']
    print(f"  {sum(len(q) == 4 for q in Q)} buses stand in bays of their own ({len(facts['buses'])} boxes in the survey, mostly two for a bus)")
    want(all(len(q) == 3 or q[3] == 1 for q in Q) and all(len(q) == 3 for q in Q[:1400]), 'a fourth number only for buses, and they come last')
    mine = [i for i, q in enumerate(Q) if inside(q[0], q[1])]
    print(f'bays: {len(Q)}, in the square {len(mine)}')
    want(1800 <= len(mine) <= 2400, '1,800 to 2,400 bays in the square')
    want(2500 <= len(Q) - len(mine) <= 4000, f'2,500 to 4,000 bays around it ({len(Q) - len(mine)})')

    def car(q):
        long, wide = (12.0, 2.55) if len(q) == 4 else (4.4, 1.8)
        d, m = np.array([math.sin(q[2]), -math.cos(q[2])]), np.array([q[0], -q[1]])
        s = np.array([-d[1], d[0]])
        return Polygon([m + d * a * long / 2 + s * b * wide / 2 for a, b in ((1, 1), (-1, 1), (-1, -1), (1, -1))])
    cars = np.array([car(q) for q in Q], dtype=object)
    a, b = shapely.STRtree(cars).query(cars, predicate='intersects')
    want(sum(i < j for i, j in zip(a, b)) == 0, f'parked cars do not touch each other ({sum(i < j for i, j in zip(a, b))})')
    want(shapely.contains(road.buffer(0.3), cars).mean() > 0.995 and not shapely.intersects(walls, cars).any(), 'parked cars stand on the road or in a car park')
    tight = shapely.STRtree(cars).query(lines, predicate='dwithin', distance=0.95)
    want(len(set(tight[1])) == 0, f'moving cars get past the parked ones ({len(set(tight[1]))} bays too close to a lane)')
    pts = shapely.points([(t[0], -t[1]) for t in G])
    inner = np.array([inside(t[0], t[1]) for t in G])
    print(f"trees: {len(G)}, in the square {inner.sum()}: {dict(collections.Counter(city['species'][t[2]] for t, i in zip(G, inner) if i))}")
    want(1800 <= inner.sum() <= 4000 and len(G) <= 15300, '1,800 to 4,000 plants in the square, at most 15,300 in all')
    want(9000 <= (~inner).sum() <= 12000, f'9,000 to 12,000 trees around it ({(~inner).sum()})')
    houses = shapely.STRtree(shapes)
    want(not len(houses.query(pts, predicate='within')[0]), 'no tree grows through a house')
    want(not shapely.contains(street, pts).any(), 'no tree on the road')
    want(shapely.distance(pts[inner], walls).min() > 0.5, f'no tree in a wall (nearest {shapely.distance(pts[inner], walls).min():.1f} m)')
    want(shapely.distance(pts, shapely.multipoints(doors)).min() > 1.5, 'no tree in front of a door')
    walk = shapely.STRtree(S)
    want(len(walk.query(pts, predicate='dwithin', distance=0.3)[0]) == 0, 'nobody walks into a trunk')
    want(all(0 <= t[2] < len(city['species']) and 0.4 < t[3] < 2 and 0 <= t[5] <= 0xFFFFFF for t in G), 'species, scale and colour')
    print(f"  {sum(t[5] > 0 for t in G)} of {len(G)} trees have their real colour")
    R = city['props']
    print('props:', dict(collections.Counter(r[0] for r in R).most_common()))
    want({r[0] for r in R} <= PROPS | LANDMARKS, 'all props have a known name')
    own = [i for i, b in enumerate(B) if b.get('own')]
    want(all(any(r[0] in LANDMARKS and math.hypot(r[1] - c[i][0], -r[2] - c[i][1]) < 45 for r in R) for i in own), f'a model stands where a house is not drawn ({len(own)})')
    stand = [r for r in R if r[0] not in ('shade_sail', 'kiosk_awning', 'scaffold') and r[0] not in LANDMARKS]
    q = shapely.points([(r[1], -r[2]) for r in stand])
    want(not shapely.contains(street, q).any() and not shapely.contains(walls, q).any(), 'props stand beside the road and outside the houses')
    want(len(walk.query(q, predicate='dwithin', distance=0.18)[0]) == 0, 'nobody walks into a lamp post')
    lamps = np.array([(r[1], -r[2]) for r in R if r[0] == 'street_lamp' and inside(r[1], r[2])])
    d = np.sort(np.hypot(*(lamps[:, None] - lamps[None]).transpose(2, 0, 1)), 1)[:, 1]
    print(f'  distance from lamp to lamp: middle {np.median(d):.0f} m')
    want(all(a['kind'] in AREAS and len(a['p']) >= 6 for a in city['areas']), f"areas {dict(collections.Counter(a['kind'] for a in city['areas']))}")
    print('\nALL GOOD' if not bad else f'\n{len(bad)} WRONG:\n  ' + '\n  '.join(bad))
    return bool(bad)


if __name__ == '__main__':
    sys.exit(main(*map(pathlib.Path, sys.argv[1:2])))
