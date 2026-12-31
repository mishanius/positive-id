"""Downloads the OpenStreetMap data of the city once into cache/ (Overpass API, ODbL).

    .venv/bin/python fetch.py            # only what is missing
    .venv/bin/python fetch.py --again    # everything again
"""
import gzip
import json
import pathlib
import sys
import time
import urllib.parse
import urllib.request

HERE = pathlib.Path(__file__).parent
CACHE = HERE / 'cache'
BBOX = '31.755,34.595,31.845,34.700'  # south, west, north, east: more than 3 km around the playable square
SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter',
           'https://overpass.kumi.systems/api/interpreter']

QUERIES = {
    'buildings': 'way["building"]; relation["building"]; way["building:part"]; relation["building:part"];',
    'highways': 'way["highway"]; way["area:highway"]; relation["highway"]["type"="multipolygon"];',
    'land': 'way["landuse"]; relation["landuse"]; way["leisure"]; relation["leisure"]; way["natural"]; relation["natural"];'
            ' way["amenity"]; relation["amenity"]; way["shop"]; way["man_made"]; way["barrier"]; way["tourism"]; relation["tourism"];'
            ' way["waterway"]; way["railway"]; way["power"]; way["historic"]; relation["place"]; way["place"]; way["building"="roof"];',
    'points': 'node["natural"]; node["highway"]; node["amenity"]; node["leisure"]; node["shop"]; node["public_transport"];'
              ' node["barrier"]; node["crossing"]; node["traffic_calming"]; node["man_made"]; node["tourism"]; node["power"];'
              ' node["entrance"]; node["historic"]; node["place"];',
}


def download(query: str) -> bytes:
    body = urllib.parse.urlencode({'data': f'[out:json][timeout:170][bbox:{BBOX}];({query});out body geom;'}).encode()
    for attempt in range(6):
        server = SERVERS[attempt % len(SERVERS)]
        try:
            request = urllib.request.Request(server, body, {'User-Agent': 'city-map-builder/1.0', 'Accept-Encoding': 'gzip'})
            with urllib.request.urlopen(request, timeout=180) as answer:
                data = answer.read()
                if answer.headers.get('Content-Encoding') == 'gzip':
                    data = gzip.decompress(data)
            parsed = json.loads(data)
            if parsed.get('remark', '').startswith('runtime error'):
                raise RuntimeError(parsed['remark'])
            return data
        except Exception as error:  # a busy server: try the next one
            print(f'  {server}: {error}', file=sys.stderr)
            time.sleep(5 + 5 * attempt)
    raise SystemExit('no server answered')


def main() -> None:
    CACHE.mkdir(exist_ok=True)
    for name, query in QUERIES.items():
        target = CACHE / f'{name}.json'
        if target.exists() and '--again' not in sys.argv:
            continue
        data = download(query)
        part = target.with_suffix('.part')
        part.write_bytes(data)
        part.rename(target)
        print(f'{name}: {len(json.loads(data)["elements"])} elements, {len(data) / 1e6:.1f} MB')


if __name__ == '__main__':
    main()
