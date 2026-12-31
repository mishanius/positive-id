"""Makes everything in public/people from the cache:  python build.py [id ...]

With names only the pictures of these people are made again (`python build.py -` makes none). people.json is written last.
From nothing (Python 3.11 with bpy 4.5, numpy, pillow):  python fetch.py && python extract.py && python build.py && python check.py
"""
import json
import os
import sys

import numpy as np

import clips
import motion
import strips
from cast import CAST
from rig import BONES, ID, MEN, WOMEN, Rest
from things import POSES, THINGS

OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../public/people'))
CONTRACT = ['idle', 'idle2', 'walk', 'walk2', 'run', 'talk', 'phone', 'sit', 'walkRifle', 'idleRifle', 'runRifle', 'aimRifle', 'walkShoulder',
            'walkUmbrella', 'standBed', 'leanWindow', 'fall', 'lie']
ONCE = ('fall',)


def moves():
    """people.bin: the frames of all women, then of all men, one row a frame, three half-float texels a bone"""
    rows, table = [], None
    for gender, who in (('f', WOMEN), ('m', MEN)):
        made = clips.build(Rest(who), gender)
        order = CONTRACT + [k for k in made if k not in CONTRACT]
        at, here = 0, {}
        for k in order:
            s = made[k]
            here[k] = dict(start=at, frames=len(s), loop=k not in ONCE, speed=s.speed)
            at += len(s)
            rows.append(motion.skin(s))
        assert table in (None, here), 'men and women must share one table of clips'
        table = here
    a = np.concatenate(rows).reshape(sum(len(r) for r in rows), -1)
    assert a.shape[0] <= 4096 and np.isfinite(a).all()
    half = a.astype(np.float16)
    with open(f'{OUT}/people.bin.part', 'wb') as f:
        f.write(half.tobytes())
    os.replace(f'{OUT}/people.bin.part', f'{OUT}/people.bin')
    print('people.bin', half.shape, '%.2f MB' % (half.nbytes / 1e6), 'largest rounding %.4f' % np.abs(half - a).max())
    return table, half.shape[0], half.shape[1] // 4


def people(only):
    """bodies.bin and the pictures; the meshes are always made (it is quick), the pictures only for the people named"""
    import gear
    import meshes
    import pictures
    bodies, levels = strips.Table(), {}
    for c in CAST:
        made, full = meshes.lods(c['source'], Rest(MEN if c['gender'] == 'm' else WOMEN), [getattr(gear, g) for g in c['worn']], not c['look'].get('covered'))
        levels[c['id']] = [bodies.add(m['index'], strips.skinned(m, n)) for m, n in zip(made, (3, 2, 1))]
        note = ''
        if only is None or c['id'] in only:
            note = {k: round(v, 2) for k, v in pictures.paint(c['source'], full, c['look'], f'{OUT}/{c["id"]}').items()}
        print(c['id'], c['source'], [len(m['index']) // 3 for m in made], levels[c['id']], note, flush=True)
    return bodies.write(f'{OUT}/bodies.bin'), levels


def things():
    t = strips.Table()
    levels = {}
    for k, f in THINGS.items():
        m = f()
        levels[k] = t.add(m['index'], strips.painted(m))
    return t.write(f'{OUT}/things.bin'), levels


def index(table, height, width, bodies, levels, load, loads):
    data = dict(
        fps=motion.FPS, bones=len(BONES), clips=table, bodies=bodies, things=load,
        avatars=[dict(id=c['id'], gender=c['gender'], file=bodies['file'], levels=levels[c['id']], texture=f'{c["id"]}.webp', mask=f'{c["id"]}_mask.webp', relief=f'{c["id"]}_relief.webp',
                      row=0 if c['gender'] == 'f' else height // 2, armed=c['armed'], rig='rig' in c['worn'], wardrobe=dict(zip(('upper', 'lower', 'hair', 'girth'), c['wardrobe']))) for c in CAST],
        texture=dict(file='people.bin', width=width, height=height),
        sockets=dict(handR=ID['holdR'], handL=ID['holdL'], back=ID['holdBack'], head=ID['Head']),
        carried={k: dict(file=load['file'], strips=loads[k], socket=s, pose=p) for k, (s, p) in POSES.items() if k in THINGS})
    with open(f'{OUT}/people.json.part', 'w') as f:
        json.dump(data, f, separators=(',', ':'))
    os.replace(f'{OUT}/people.json.part', f'{OUT}/people.json')
    keep = {'people.json', 'people.bin', bodies['file'], load['file']} | {a[k] for a in data['avatars'] for k in ('texture', 'mask', 'relief')}
    for f in set(os.listdir(OUT)) - keep:
        os.remove(f'{OUT}/{f}')


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    load, loads = things()
    bodies, levels = people(None if len(sys.argv) < 2 else set(sys.argv[1:]))
    index(*moves(), bodies, levels, load, loads)
    print('public/people: %.2f MB' % (sum(os.path.getsize(f'{OUT}/{f}') for f in os.listdir(OUT)) / 1e6))
