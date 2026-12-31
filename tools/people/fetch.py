"""Downloads single files of the Microsoft Rocketbox library (MIT licence) into cache/.

    python fetch.py                               everything that cast.py and clips.py need
    python fetch.py people Male_Adult_01 ...      mesh and pictures of people
    python fetch.py moves m_walk_neutral_02 ...   recorded movements
"""
import concurrent.futures as cf
import json
import os
import re
import sys
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, 'cache')
REPO = 'microsoft/Microsoft-Rocketbox'


def tree():
    path = f'{CACHE}/tree.json'
    if not os.path.exists(path):
        os.makedirs(CACHE, exist_ok=True)
        get(f'https://api.github.com/repos/{REPO}/git/trees/master?recursive=1', path)
    with open(path) as f:
        return [t['path'] for t in json.load(f)['tree']]


def get(url, path):
    if os.path.exists(path):
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with urllib.request.urlopen(url, timeout=120) as r, open(path + '.part', 'wb') as f:
        while chunk := r.read(1 << 20):
            f.write(chunk)
    os.replace(path + '.part', path)
    print(os.path.relpath(path, CACHE), os.path.getsize(path) >> 10, 'KB', flush=True)


def main(kind, names):
    jobs = []
    for p in tree():
        if kind == 'people':
            m = re.match(r'Assets/Avatars/(?:Adults|Professions)/([^/]+)/(?:Export|Textures)/(.+)$', p)
            if not m or m[1] not in names:
                continue
            if m[2] == f'{m[1]}.fbx':
                jobs.append((p, f'{CACHE}/fbx/{m[1]}.fbx'))
            elif re.search(r'_(color|normal)\.tga$', m[2]) and 'opacity_normal' not in m[2]:
                jobs.append((p, f'{CACHE}/pictures/{m[1]}/{re.sub(r"^[a-z]+[0-9]+_", "", m[2])}'))
        else:
            m = re.match(r'Assets/Animations/[^/]+/(.+)\.max\.fbx$', p)
            if m and m[1] in names:
                jobs.append((p, f'{CACHE}/anim/{m[1]}.fbx'))
    with cf.ThreadPoolExecutor(8) as ex:
        list(ex.map(lambda j: get(f'https://raw.githubusercontent.com/{REPO}/master/{urllib.parse.quote(j[0])}', j[1]), jobs))


def needed():
    from cast import CAST
    from clips import SOURCES
    return {c['source'] for c in CAST}, {m for g in SOURCES.values() for m in g.values()}


if __name__ == '__main__':
    if len(sys.argv) > 1:
        main(sys.argv[1], set(sys.argv[2:]))
    else:
        who, moves = needed()
        main('people', who)
        main('moves', moves)
