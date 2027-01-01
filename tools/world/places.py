"""What people find their way by: plain words for places, and landmarks that have a model of their own."""
import json
import math

from shapely.affinity import rotate, translate
from shapely.geometry import Polygon
from shapely.ops import nearest_points

from geo import HERE, areas, heading, points, sea

# text, x, z (south), radius in metres. No names of streets, people or firms
NAMES = [
    ('Amphitheatre', -137, -5, 62), ('Lake', -290, 205, 78), ('City park', -150, 235, 190), ('Rock garden', -155, 122, 42), ('Skate park', -55, 343, 50),
    ('Culture hall', -87, 617, 56), ('Town hall square', 72, 662, 62), ('Arts centre', 3, 756, 50), ('Bus station', 170, 850, 95), ('Sail square', -291, 690, 48),
    ('Shopping centre', 245, 476, 88), ('Mall', 155, 668, 66), ('Mall', 225, 900, 62), ('Market', 301, 494, 32), ('High towers', 346, 458, 58), ('Tallest tower', 238, 541, 30),
    ('Marina', -905, 400, 250), ('Seaside towers', -330, 385, 130), ('Hall by the sea', -313, -228, 62),
    ('North beach', -290, -520, 105), ('Beach', -445, -190, 100), ('South beach', -585, 90, 100), ('Dunes', -130, -480, 115),
    ('Promenade', -212, -470, 34), ('Promenade', -262, -350, 34), ('Promenade', -402, -160, 34), ('Promenade', -470, -30, 34),
    ('Villas', 50, -430, 150), ('Villas', 75, -210, 120), ('Old blocks', 420, -260, 170), ('Old blocks', 430, 50, 150),
    ('School', 266, 82, 62), ('School', 477, 225, 42), ('School', 556, 91, 46), ('School', 626, -387, 62), ('Museum', 301, -27, 24),
    ('Tennis courts', 271, -64, 40), ('Football field', 576, -363, 28), ('Football field', 441, 259, 24), ('Small park', 224, -337, 55), ('Small park', 48, 461, 58),
    ('Small park', 574, 441, 46), ('Fishermen square', 87, -680, 26), ('Lifeguards', -462, -160, 24),
]

# models that are in the project; the map names no others
READY = {'amphitheatre', 'culture_hall', 'lake_bridge', 'tower_crown', 'tower_dome', 'boat_sail', 'boat_motor', 'lifeguard', 'steel_sails', 'shade_roof', 'hexagon_shade', 'volleyball_net', 'painted_block',
         'railing', 'railing_bars', 'lattice_mast', 'lattice_mast_box', 'mast_wires_a', 'mast_wires_b', 'mast_wires_c', 'sails_a', 'sails_b', 'sails_c', 'tent_square', 'tent_round',
         'harbour_crane', 'chimney', 'chimney_low', 'round_tank', 'lighthouse', 'cargo_ship', 'arts_pyramid',
         'pool', 'pool_small', 'pool_lanes', 'arcade_arch', 'sails_d', 'pavilion_blue'}
# name of the model, x, z, heading of its front (0 south); then the number of the house on whose roof it stands, or the height of its foot in metres
LANDMARKS = [
    ('culture_hall', -88.0, 614.1, math.radians(7.8)),
    ('amphitheatre', -137.0, -15.0, math.radians(20)),
    ('lake_bridge', -295.5, 191.6, math.atan2(41.3, 16.2)),
    ('tower_dome', 68.0, 572.0, 0.0, 30),
    ('tower_crown', 118.0, 559.0, 0.0, 36),
    ('lifeguard', -462.8, -160.5, math.radians(243)),
    ('steel_sails', -292.0, 684.0, 0.0), ('sails_a', -160.0, 404.0, 0.0), ('sails_b', 111.0, 55.0, 0.0), ('sails_c', -184.0, 379.0, 0.0),
    ('sails_d', -305.0, 581.0, 0.0), ('arts_pyramid', 17.5, 744.0, math.radians(-118), 4.0),
    ('pavilion_blue', -341.5, 480.0, math.radians(-109)), ('pavilion_blue', -345.0, 469.5, math.radians(-117)),
    # the five masts that wires join, and the wires: these are made to measure for just these places
    ('lattice_mast_box', 114.53, -197.87, -2.834), ('lattice_mast', 95.13, -264.69, 3.026), ('lattice_mast_box', 130.43, -307.53, 2.505),
    ('lattice_mast', 497.75, -36.61, 2.666), ('lattice_mast_box', 515.4, -66.93, 2.666),
    ('mast_wires_a', 104.83, -231.28, -2.859), ('mast_wires_b', 112.78, -286.11, 2.4524), ('mast_wires_c', 506.57, -51.77, 2.6144),
]
# houses that such a model draws; in the map they stay as walls
OWN = {16: 'culture_hall', 152: 'amphitheatre', 192: 'lifeguard'}


# cargo ships at anchor off the harbour as on a day in October, x and z: they all look into the same wind
SHIPS = [(-1421, -6183), (-4936, -3756), (-6248, -605), (-3362, -1020), (-4617, -603), (-1643, -3003), (-2046, -5418), (-3295, -5305), (-2253, -4819), (-4855, -2482), (-3734, -2731), (-6829, -2363)]


# swimming pools: name, x, z, length, width, degrees from east towards south in which the long side runs, and the number of the house on whose roof it lies
POOLS = [
    ('pool', -420.9, 538.2, 9.0, 4.5, 62), ('pool', -406.5, 578.5, 9.0, 4.5, 63), ('pool', -386.6, 179.1, 9.0, 4.5, 111, 112),
    ('pool_small', 38.6, -547.8, 6.5, 4.0, -36), ('pool_small', -5.4, -470.8, 6.5, 4.0, -28), ('pool', -27.9, -431.3, 9.0, 4.5, -36),
    ('pool_small', -30.3, -231.5, 6.5, 4.0, 7), ('pool_small', 618.5, -392.0, 6.5, 4.0, -47), ('pool_lanes', 224.0, 584.0, 26.0, 13.0, 112, 27),
]
# the arcade of the shopping centre: white round arches before its wall, x and z, with the wall on the right hand
ARCADE = [[(180.6, 540.4), (181.5, 522.8), (199.7, 494.2)], [(219.4, 460.2), (257.1, 449.9), (246.1, 409.1)]]
ARCH = 4.2


def basins() -> list[Polygon]:
    """The ground that pools cover, with their rims; y north."""
    box = lambda l, w: Polygon([(-l / 2, -w / 2), (l / 2, -w / 2), (l / 2, w / 2), (-l / 2, w / 2)])
    return [translate(rotate(box(l + 1.2, w + 1.2), -turn, origin=(0, 0)), x, -z) for _, x, z, l, w, turn, *roof in POOLS if not roof]


def arches() -> list[list]:
    out = []
    for line in ARCADE:
        for (x0, z0), (x1, z1) in zip(line, line[1:]):
            long = math.dist((x0, z0), (x1, z1))
            n, ux, uz = int(long / ARCH), (x1 - x0) / long, (z1 - z0) / long
            for k in range(n):
                s = long / 2 + (k - (n - 1) / 2) * ARCH
                out.append(['arcade_arch', round(x0 + ux * s, 2), round(z0 + uz * s, 2), math.atan2(uz, -ux)])       # its front looks to the left of the line
    return out


def skyline() -> list[list]:
    """What stands on the horizon in the north: the cranes of the harbour with their front to the water, chimneys, the two tanks on the hill, the lighthouse, ships."""
    water, out = sea(), []
    quay = []
    for p in points():
        x, y = p.shape.x, p.shape.y
        if p['man_made'] == 'crane' and p['crane:type'] == 'gantry_crane' and 1 < p.shape.distance(water) < 60:
            q, back = nearest_points(water, p.shape)[0], 11.0 / p.shape.distance(water)        # the boom has to reach over the water: the middle stands 11 m behind the edge
            quay.append((q.x + (x - q.x) * back, q.y + (y - q.y) * back, heading(q.x - x, q.y - y)))
        elif p['man_made'] == 'lighthouse':
            out.append(['lighthouse', round(x), round(-y), 0.0])
    for x, y, turn in quay:        # at the corner of a quay a crane stands like the others in its row
        row = sorted(t for u, v, t in quay if math.hypot(u - x, v - y) < 60)
        out.append(['harbour_crane', round(x), round(-y), row[len(row) // 2]])
    middle = lambda f: (round(f.shape.centroid.x), round(-f.shape.centroid.y))
    out += [['chimney', *middle(a), 0.0] for a in areas('land') if a['man_made'] == 'chimney']       # the tall ones are drawn as buildings in the open map
    out += [['chimney_low', *middle(p), 0.0] for p in points() if p['man_made'] == 'chimney']
    out += [['round_tank', *middle(a), 0.0] for a in areas('land') if a['man_made'] == 'storage_tank' and a['content'] == 'water' and a.shape.centroid.x < 2000]
    out += [['cargo_ship', x, z, math.radians(250 + 14 * (i % 3)), -0.35] for i, (x, z) in enumerate(SHIPS)]
    return out


def landmarks(houses: list) -> list[list]:
    """Name, x, z, heading and, where it does not stand on the ground, the height of its foot."""
    foot = lambda v: v if isinstance(v, float) else round(houses[v].h, 2)
    fixed = [[*q[:4], *map(foot, q[4:])] for q in LANDMARKS] + [[name, x, z, math.radians(-turn), *map(foot, roof)] for name, x, z, l, w, turn, *roof in POOLS]
    boats = [['boat_sail' if long >= 10 else 'boat_motor', x, z, math.radians(a), -0.35] for x, z, a, long in json.loads((HERE / 'boats.json').read_text())['boats']]
    return [[q[0], q[1], q[2], round(q[3], 3), *q[4:]] for q in fixed + arches() + boats + skyline() if q[0] in READY]
