"""Asserts everything that textures, cars, trees and things promise to the game.   python3 -I tools/models/check.py"""
import array, gzip, json, math, os, re, struct, sys

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, '..', '..'); PUB = os.path.join(ROOT, 'public')
SURFACES = 'asphalt asphalt_worn concrete concrete_rough pavers_grey pavers_red pavers_sand grass grass_dry soil sand sand_ripples plaster stone_cladding roof_bitumen roof_white roof_tiles gravel court metal'.split()
STREET = 'street_lamp traffic_light bench bus_stop recycling_bin litter_bin kiosk_awning shade_sail playground_set beach_umbrella sign_post bollard planter scaffold railing railing_bars umbrella_closed'.split()
ROOF = 'solar_heater solar_heater_double ac_unit ac_unit_big water_tank satellite_dish antenna vent_pipe roof_hatch laundry_line'.split()


def data(name): return open(os.path.join(PUB, name), 'rb').read()
def strict(text, name):
    def bad(x): raise ValueError(f'{name}: {x} is no json')
    return json.loads(text, parse_constant=bad)


def meshes(name):
    """a file of buffers.py: what it says, and for each mesh its triangles; every number is where it should be"""
    b = data(name); assert b[:4] == b'PIDG', name; n = struct.unpack('<I', b[4:8])[0]; j = strict(b[8:8 + n], name); at = lambda k: b[8 + n + j['buffers'][k][0]:][:j['buffers'][k][1]]; numbers = lambda k, kind: array.array(kind, at(k))
    corners = len(at('place')) // 8; total = sum(m[1] for m in j['meshes'].values()); index = numbers('index', 'H' if len(at('index')) == total * 2 else 'I'); assert n % 4 == 0 and all(v[0] % 4 == 0 for v in j['buffers'].values()) and len(index) == total, name
    assert max(index) == corners - 1 and len(at('normal')) == len(at('uv')) == len(at('colour')) == corners * 4, name; normal = numbers('normal', 'b'); assert all(80 < math.hypot(*normal[i:i + 3]) < 150 for i in range(0, len(normal), 4 * 37)), f'{name}: normals'
    for k, (first, count) in j['meshes'].items(): assert count % 3 == 0 and first + count <= total and count > 0, (name, k)
    return j['about'], {k: v[1] // 3 for k, v in j['meshes'].items()}


def blocks(name):
    """a file of blocks.py: width, height, layers; and nothing is missing"""
    b = data(name); assert b[:4] == b'PIDB', name; bw, bh, _, n = b[4:8]; w, h, layers, _ = struct.unpack('<4H', b[8:16]); assert n == max(w, h).bit_length() and len(b) == 16 + sum(-(-max(w >> i, 1) // bw) * -(-max(h >> i, 1) // bh) * 16 * layers for i in range(n)), name
    return w, h, layers


def webp(name):
    b = data(name); assert b[:4] == b'RIFF' and b[8:12] == b'WEBP', name; assert not re.search(rb'EXIF|XMP ', b[12:40]), f'{name} carries notes'
    return struct.unpack('<HH', b[26:30]) if b[12:16] == b'VP8 ' else None


def size(folder): return sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(os.path.join(PUB, folder)) for f in fs) / 1e6
def const(file, pattern): return re.search(pattern, open(f'{ROOT}/{file}').read()).group(1)


# ---- textures
t = strict(data('textures/textures.json'), 'textures.json')
for n in SURFACES:
    assert webp(f'textures/{n}_c.webp') == webp(f'textures/{n}_n.webp') == webp(f'textures/{n}_r.webp') == (512, 512), n; assert .5 < t[n]['size'] < 40 and len(t[n]['mean']) == 3 and all(0 < v < 1 for v in t[n]['mean']), n
webp('textures/water_n.webp'); sky = strict(data('textures/sky/sky.json'), 'sky.json'); assert all(os.path.exists(f'{PUB}/textures/{s["file"]}') for s in sky.values())

# ---- cars: what the simulation reads and what is drawn are the same
kinds = strict(data('vehicles/vehicles.json'), 'vehicles.json')['kinds']; assert list(kinds) == const('src/contracts.ts', r"VEHICLES = \[(.*?)\]").replace("'", '').split(', ')
true = dict(hatchback=(3.5, 4.4), sedan=(4.4, 4.9), suv=(4.3, 4.9), van=(4.6, 6), pickup=(5, 5.5), taxi=(4.4, 4.9), bus=(11, 12.5), truck=(6, 8), scooter=(1.7, 2.1))
about, box = meshes('vehicles/cars_far.bin'); _, far = meshes('vehicles/cars.bin'); _, near = meshes('vehicles/cars_near.bin'); models = about['models']; w, h, layers = blocks('vehicles/pictures.bin'); assert layers == 1 + max(m['layer'] for m in models) and len(models) == int(const('src/view/objects/vehicles.ts', r'MODELS = (\d+)')) and {m['kind'] for m in models} == set(kinds)
for k, v in kinds.items():
    for m in [v] + v.get('variants', []):
        drawn = next(d for d in models if d['kind'] == k and d['picture'] == m['picture']); assert drawn['size'][:3] == [m['width'], m['height'], m['length']] and [x[:3] for x in drawn['wheels']] == [[x['x'], x['y'], x['z']] for x in m['wheels']] and [x[3] < 0 for x in drawn['wheels']] == [x['steer'] for x in m['wheels']], (k, m['picture'])
        assert webp(m['picture']) == (1024, 1024) and os.path.exists(f'{PUB}/{m["file"]}'); assert true[k][0] <= m['length'] <= true[k][1], (k, m['length']); assert len(m['wheels']) == (2 if k == 'scooter' else 4) and any(x['steer'] for x in m['wheels']) and not all(x['steer'] for x in m['wheels']); assert all(abs(x['y'] - x['radius']) < .03 for x in m['wheels']), 'wheels on the ground'
        assert all(abs(p['x']) < m['width'] / 2 + .1 and abs(p['z']) < m['length'] / 2 and 0 <= p['y'] < m['height'] for p in m['places']), k
for m in models: n = m['name']; assert near[f'{n}/0'] <= 7000 and far[f'{n}/1'] <= 1850 and far[f'{n}/2'] <= 450 and far[f'{n}/3'] <= 110, n
hinges = meshes('vehicles/cars.bin')[0]['hinges']; assert set(hinges) == {'sedan', 'pickup'} and all(1800 < far[f'{n}/open'] < 2700 and .7 < x < .95 and .8 < z < 1.4 for n, (x, z) in hinges.items()), hinges     # the cars of the chase have a door
assert box == {'boxes': 20} and len([p for p in kinds['pickup']['places'] if p['kind'] == 'bed']) == 2 and all(any(p['kind'] == 'window' for p in kinds[k]['places']) for k in ('sedan', 'suv'))

# ---- trees: the program that took the pictures and the one that shows them agree, and so does the simulation
far, (_, g) = strict(data('trees/far.json'), 'far.json'), meshes('trees/trees.bin'); code, photos = 'src/view/objects/trees.ts', 'tools/models/trees_far.py'; page = tuple(far['page'])
assert blocks('trees/far.bin') == (*page, 1) and webp('trees/far.webp') == page and blocks('trees/leaves.bin')[2] == 1 and webp('trees/leaves.webp') == (1024, 1024)
views = int(const(photos, r'AZ, EL, EDGE, FINE = (\d+)')); assert views == int(const(code, r'VIEWS = (\d+)')) and const(photos, r'EL, EDGE, FINE = \d+, \((.*?)\)') == const(code, r'HEIGHTS = \[(.*?)\]') and len(far['shapes']) <= int(const(code, r'SHAPES = (\d+)')) and const(photos, r'\nLIGHT = ([\d.]+)') == const(code, r'LIGHT = ([\d.]+)')
species = re.findall(r"'(\w+)'", const('tools/models/crowns.py', r'SPECIES = \[(.*?)\]')); drawn = re.findall(r'^  (\w+): \{ tint', open(f'{ROOT}/{code}').read(), re.M); assert set(species) == set(drawn) == {n.rsplit('_', 1)[0] for n in far['shapes']} == set(re.findall(r'^  (\w+): \[', open(f'{ROOT}/src/sim/world.ts').read(), re.M)), 'every kind is known everywhere'
assert set(json.loads(data('world/city.json'))['species']) <= set(species), 'a kind of the map has no picture'
for s, strips in far['shapes'].items():
    assert g[f'{s}_0'] <= 3000 and g[f'{s}_1'] <= 520 and len(strips) == 3, s
    for i, (half, low, high, x, y, w, h) in enumerate(strips): assert half > .5 and high > 1 and low < 0 and 0 <= x and x + (views if i < 2 else 1) * w <= page[0] and 0 <= y and y + h <= page[1] / 2, s

# ---- things
info, g = meshes('props/things.bin'); assert set(info) == set(STREET + ROOF) and all(info[n]['roof'] == (n in ROOF) for n in info) and webp('props/atlas.webp') and blocks('props/atlas.bin')[2] == 16
for n in info: assert g[f'{n}/0'] <= 900 and g[f'{n}/1'] <= 110, (n, g[f'{n}/0'], g[f'{n}/1'])

marks, far = meshes('props/landmarks.bin'); assert len(info) + len(marks) <= int(const('src/view/objects/props.ts', r'THINGS = (\d+)')) and all(far[f'{n}/0'] <= 7000 and far[f'{n}/1'] <= 700 for n in marks), marks.keys()

# ---- what a phone has to fetch
start = ['vehicles/vehicles.json', 'vehicles/cars_far.bin', 'trees/far.json', 'trees/far.bin']; later = ['vehicles/cars.bin', 'vehicles/pictures.bin', 'trees/trees.bin', 'trees/leaves.bin', 'props/things.bin', 'props/landmarks.bin', 'props/atlas.bin']; packed = lambda names: sum(len(gzip.compress(data(n), 6)) for n in names) / 1e6
assert packed(start) < 1.3 and packed(later) < 3.4, 'too much for a phone'; assert size('textures') < 9 and size('vehicles') + size('trees') + size('props') < 13, 'too much to download'
left = [f for d, _, fs in os.walk(PUB) for f in fs if (f.endswith('.tmp') or f.endswith('.glb')) and any(k in d for k in ('textures', 'vehicles', 'trees', 'props'))]; assert not left or '--old' in sys.argv, left
print('all good:', ', '.join(f'{k} {size(k):.2f} MB' for k in ('textures', 'vehicles', 'trees', 'props')), f'; a phone fetches {packed(start):.2f} MB of cars, trees and things before the start and {packed(later):.2f} MB later')
