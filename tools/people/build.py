"""Makes everything in public/people from the cache:  python build.py [id ...]

With names only the pictures of these people are made again (`python build.py -` makes none). people.json is written last.
From nothing (Python 3.11 with bpy 4.5, numpy, pillow):  python fetch.py && python extract.py && python build.py && python check.py
OUT=<folder> writes somewhere else.
"""
import json
import os
import sys

import numpy as np

import clips
import motion
import moves
import packed
import strips
from cast import CAST
from rig import BONES, ID, MEN, WOMEN, Rest
from things import POSES, THINGS

OUT = os.environ.get('OUT') or os.path.abspath(os.path.join(os.path.dirname(__file__), '../../public/people'))
CONTRACT = ['idle', 'idle2', 'walk', 'walk2', 'run', 'talk', 'phone', 'sit', 'walkRifle', 'idleRifle', 'runRifle', 'aimRifle', 'walkShoulder',
            'walkUmbrella', 'standBed', 'leanWindow', 'fall', 'lie', 'idleShift', 'idlePockets', 'idleFolded', 'talkHands', 'listen', 'walkOld',
            'hurry', 'enterCar', 'leaveCar', 'sprint', 'check', 'peekLeft', 'peekRight', 'waitWall']
# the same film backwards; and a name of the game for something that looks different with every thing (movement.ts): this one is the longest
BACK, LIKE = {'leaveCar': 'enterCar'}, {'check': 'openBag'}
# only men carry weapons
MEN_ONLY = ('walkRifle', 'idleRifle', 'runRifle', 'aimRifle', 'standBed', 'leanWindow', 'enterCar', 'sprint', 'sprintRifle', 'walkCoat', 'walkLeg',
            'idleCoat', 'idleLeg', 'openBag', 'peekLeft', 'peekRight')


def movements():
    """people.bin and what the game has to know about it"""
    rests = {'f': Rest(WOMEN), 'm': Rest(MEN)}
    made, height = moves.write(f'{OUT}/people.bin', {g: clips.build(r, g) for g, r in rests.items()}, MEN_ONLY)
    os.replace(f'{OUT}/people.bin.part', f'{OUT}/people.bin')
    made.update({k: dict(made[v], back=True) for k, v in BACK.items()} | {k: made[v] for k, v in LIKE.items()})
    print('people.bin: %d moments, %.2f MB' % (height, height * len(BONES) * 8 / 1e6))
    return dict(
        # `frames` over `fps` is how long a movement lasts; only the pictures in `keys` are stored, for women from row f on, for men from row m
        fps=motion.FPS, bones=len(BONES),
        clips={k: dict(start=min(made[k]['rows'].values()), **made[k]) for k in CONTRACT + [k for k in made if k not in CONTRACT]},
        texture=dict(file='people.bin', width=len(BONES), height=height),
        joints={g: np.round(moves.joints(r), 4).reshape(-1).tolist() for g, r in rests.items()}, box=np.concatenate(moves.PLACE).tolist())


def shapes(only):
    """bodies.bin, with the carried things behind the people, and the pictures; the meshes are always made (it is quick), the
    pictures only for the people named"""
    import gear
    import meshes
    import pictures
    table, levels = strips.Table(), {}
    for c in CAST:
        made, full = meshes.lods(c['source'], Rest(MEN if c['gender'] == 'm' else WOMEN), [getattr(gear, g) for g in c['worn']], not c['look'].get('covered'))
        levels[c['id']] = [table.add(m['index'], strips.skinned(m, n)) for m, n in zip(made, (3, 2, 1))]
        note = ''
        if only is None or c['id'] in only:
            note = {k: round(v, 2) for k, v in pictures.paint(c['source'], full, c['look'], f'{OUT}/{c["id"]}').items()}
        print(c['id'], c['source'], [len(m['index']) // 3 for m in made], levels[c['id']], note, flush=True)
    first = table.n
    packed.pack(OUT, np.concatenate(table.parts), levels)
    loads = {k: table.add(m['index'], strips.painted(m)) for k, m in ((k, f()) for k, f in THINGS.items())}
    return dict(table.write(f'{OUT}/bodies.bin'), things=first), levels, loads


def index(moved, bodies, levels, loads):
    data = dict(
        moved, bodies=bodies,
        avatars=[dict(id=c['id'], gender=c['gender'], file=bodies['file'], levels=levels[c['id']], texture=f'{c["id"]}.webp', mask=f'{c["id"]}_mask.webp', relief=f'{c["id"]}_relief.webp',
                      row=0, armed=c['armed'], rig='rig' in c['worn'], wardrobe=dict(zip(('upper', 'lower', 'hair', 'girth'), c['wardrobe']))) for c in CAST],
        sockets=dict(handR=ID['holdR'], handL=ID['holdL'], back=ID['holdBack'], head=ID['Head']),
        carried={k: dict(file=bodies['file'], strips=loads[k], socket=s, pose=p) for k, (s, p) in POSES.items()})
    with open(f'{OUT}/people.json.part', 'w') as f:
        json.dump(data, f, separators=(',', ':'), allow_nan=False)
    os.replace(f'{OUT}/people.json.part', f'{OUT}/people.json')
    keep = {'people.json', 'people.bin', bodies['file']} | {a[k] for a in data['avatars'] for k in ('texture', 'mask', 'relief')} | {'colour.bin', 'mask.bin', 'relief.bin'}
    for f in set(os.listdir(OUT)) - keep:
        os.remove(f'{OUT}/{f}')


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    made = shapes(None if len(sys.argv) < 2 else set(sys.argv[1:]))
    index(movements(), *made)
    print('%.2f MB' % (sum(os.path.getsize(f'{OUT}/{f}') for f in os.listdir(OUT)) / 1e6))
