"""What people find their way by: plain words for places, and landmarks that have a model of their own."""
import json
import math

from geo import HERE

# text, x, z (south), radius in metres. No names of streets, people or firms
NAMES = [
    ('Amphitheatre', -137, -5, 62), ('Lake', -290, 205, 78), ('City park', -150, 235, 190), ('Rock garden', -155, 122, 42), ('Skate park', -55, 343, 50),
    ('Culture hall', -87, 617, 56), ('Town hall square', 72, 662, 62), ('Arts centre', 3, 756, 50), ('Bus station', 170, 850, 95), ('Sail square', -291, 690, 48),
    ('Shopping centre', 245, 476, 88), ('Mall', 155, 668, 66), ('Mall', 225, 900, 62), ('Market', 301, 494, 32), ('High towers', 346, 458, 58),
    ('Marina', -905, 400, 250), ('Seaside towers', -330, 385, 130), ('Hall by the sea', -313, -228, 62),
    ('North beach', -290, -520, 105), ('Beach', -445, -190, 100), ('South beach', -585, 90, 100), ('Dunes', -130, -480, 115),
    ('Promenade', -212, -470, 34), ('Promenade', -262, -350, 34), ('Promenade', -402, -160, 34), ('Promenade', -470, -30, 34),
    ('Villas', 50, -430, 150), ('Villas', 75, -210, 120), ('Old blocks', 420, -260, 170), ('Old blocks', 430, 50, 150),
    ('School', 266, 82, 62), ('School', 477, 225, 42), ('School', 556, 91, 46), ('School', 626, -387, 62), ('Museum', 301, -27, 24),
    ('Tennis courts', 271, -64, 40), ('Football field', 576, -363, 28), ('Football field', 441, 259, 24), ('Small park', 224, -337, 55), ('Small park', 48, 461, 58),
    ('Small park', 574, 441, 46), ('Fishermen square', 87, -680, 26),
]

# models that are in the project; the map names no others
READY = {'amphitheatre'}
# name of the model, x, z, heading of its front (0 south), and the height of its foot where it does not stand on the ground
LANDMARKS = [
    ('culture_hall', -88.0, 614.1, math.radians(7.8)),
    ('amphitheatre', -137.0, -15.0, math.radians(20)),
    ('lake_bridge', -295.5, 191.6, math.atan2(41.3, 16.2)),
    ('tower_crown', 68.0, 572.0, 0.0, 61.0),
    ('tower_dome', 118.0, 559.0, 0.0, 61.0),
    ('lifeguard', -462.8, -160.5, math.radians(243)),
    ('steel_sails', -292.0, 684.0, 0.0),
]
# houses that such a model draws; in the map they stay as walls
OWN = {16: 'culture_hall', 152: 'amphitheatre', 192: 'lifeguard'}


def landmarks() -> list[list]:
    boats = [['boat_sail' if long >= 10 else 'boat_motor', x, z, math.radians(a), -0.35] for x, z, a, long in json.loads((HERE / 'boats.json').read_text())['boats']]
    return [[q[0], q[1], q[2], round(q[3], 3), *q[4:]] for q in LANDMARKS + boats if q[0] in READY]
