"""Reads the finished files back, the way the game does, and measures what a player would notice:  python check.py

feet     a foot on the ground must not slide more than 2 cm a step, seen in the world
ground   nobody sinks in or hovers; loops close without a jump
hands    both hands of an armed man are on the weapon, and the weapon is not inside his body
size     all of public/people under 8 MB, at most 4,096 rows of movement
"""
import json
import os
import sys

import bpy  # noqa: F401  brings mathutils
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from clips import RIFLE_FORE
from rig import BONES, ID
from strips import LENGTH, SPAN, corners_of

OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../public/people'))
D = json.load(open(f'{OUT}/people.json'))
MOVE = np.fromfile(f'{OUT}/{D["texture"]["file"]}', np.float16).reshape(D['texture']['height'], D['bones'], 3, 4).astype(float)
bad = []


def need(ok, text):
    if not ok:
        bad.append(text)


def corners(table, strips, floor):
    a = np.fromfile(f'{OUT}/{table["file"]}', '<u4').reshape(-1, 4)[strips[0] * LENGTH:(strips[0] + strips[1]) * LENGTH]
    p = np.stack([a[:, 0] & 65535, a[:, 0] >> 16, a[:, 1] & 65535], 1) * SPAN / 65535 + [-1.25, floor, -1.25]
    return a, p, corners_of(np.arange(len(a)).reshape(-1, LENGTH))


def body(avatar, level=0):
    a, p, t = corners(D['bodies'], avatar['levels'][level], -0.25)
    b = np.stack([a[:, 3] >> s & 31 for s in (0, 5, 10)], 1)
    w = np.stack([a[:, 3] >> 15 & 255, a[:, 3] >> 23 & 255], 1) / 255
    return p, b, np.concatenate([w, 1 - w.sum(1, keepdims=True)], 1), t


def posed(p, b, w, frame):
    m = (MOVE[frame][b] * w[..., None, None]).sum(1)
    return np.einsum('vij,vj->vi', m[:, :, :3], p) + m[:, :, 3]


def feet(avatar, name):
    """How far the part of the sole that carries the weight moves over the ground while it stands, in cm for each step"""
    c = D['clips'][name]
    p, b, w, _ = body(avatar)
    slides, high = [], []
    for side in 'LR':
        sole = (p[:, 1] < 0.035) & np.isin(b[:, 0], [ID[f'{side} Foot'], ID[f'{side} Toe']])
        q = np.array([posed(p[sole], b[sole], w[sole], avatar['row'] + c['start'] + f) for f in range(c['frames'])])
        q = np.concatenate([q, q, q[:1]])
        q[..., 2] += (np.arange(len(q)) * c['speed'] / D['fps'])[:, None]
        low = q[..., 1].min(1)
        ground = low.min()
        down = low < ground + 0.014
        high.append(ground)
        step = np.zeros(len(q) - 1)
        for f in range(len(q) - 1):
            if down[f] and down[f + 1]:
                near = np.minimum(q[f, :, 1] - low[f], q[f + 1, :, 1] - low[f + 1]) < 0.006
                near &= np.maximum(q[f, :, 1], q[f + 1, :, 1]) < ground + 0.022
                if near.any():
                    step[f] = np.linalg.norm((q[f + 1, near] - q[f, near])[:, [0, 2]].mean(0))
                    step[f] *= np.sign((q[f + 1, near] - q[f, near])[:, 2].mean() or 1)
        # whole steps only: from one lifting to the next. A foot that passes low over the ground at more than walking pace is
        # in the air: a standing one never moves 5 cm between two pictures
        runs, now = [], []
        for f in range(len(step)):
            if down[f] and down[f + 1] and abs(step[f]) < 0.05:
                now.append(step[f])
            elif now:
                runs.append(abs(sum(now)))
                now = []
        slides += runs[1:] or runs
    return 100 * max(slides), 100 * min(high)


def main():
    print('clip            pictures  speed   slide cm (women, men)   lowest point cm        join')
    for name, c in D['clips'].items():
        line = '%-15s %5d   %5.2f' % (name, c['frames'], c['speed'])
        a, b = '', ''
        for g in 'fm':
            v = next(x for x in D['avatars'] if x['gender'] == g)
            rows = MOVE[v['row'] + c['start']:v['row'] + c['start'] + c['frames']]
            if c['speed'] > 0:
                s, _ = feet(v, name)
                a += '%7.1f' % s
                need(s < 2, f'{name} {g}: foot slides {s:.1f} cm')
            p, bb, w, _ = body(v)
            low = [100 * posed(p, bb, w, v['row'] + c['start'] + f)[:, 1].min() for f in range(0, c['frames'], max(1, c['frames'] // 12))]
            b += '%7.1f..%4.1f' % (min(low), max(low))
            if name != 'leanWindow':
                need(min(low) > -2.0, f'{name} {g}: sinks {min(low):.1f} cm into the ground')
                need(name in ('run', 'runRifle') or min(low) < 1.5, f'{name} {g}: hovers {min(low):.1f} cm')
        if c['loop'] and c['frames'] > 2:
            steps = np.abs(np.diff(rows, axis=0)).max((1, 2, 3))
            j = np.abs(rows[0] - rows[-1]).max() / max(steps.max(), 1e-3)
            need(j < 1.6, f'{name}: jump of {j:.1f} steps where the loop closes')
            b += '   %.2f' % j
        print(line, '%-22s' % a, b)

    a, rifle, faces = corners(D['things'], D['carried']['rifle']['strips'], -1.25)
    print('\nweapon in both hands: distance of the fists from the grips (cm), points of the rifle inside the trunk')
    for name in ('walkRifle', 'idleRifle', 'runRifle', 'aimRifle', 'standBed', 'leanWindow'):
        c = D['clips'][name]
        worst, inside, total = 0, 0, 0
        for v in [x for x in D['avatars'] if x['armed']]:
            p, b, w, t = body(v)
            trunk = np.isin(b[t][:, :, 0], [ID[x] for x in ('Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head')]).all(1)
            for f in range(0, c['frames'], max(1, c['frames'] // 6)):
                row = v['row'] + c['start'] + f
                q, m = posed(p, b, w, row), MOVE[row]
                hold, left = m[ID['holdR']], m[ID['holdL']]
                fore = hold[:, :3] @ [0, 0.012, RIFLE_FORE] + hold[:, 3]
                worst = max(worst, 100 * np.linalg.norm(fore - left[:, 3]))
                tree = BVHTree.FromPolygons([tuple(x) for x in q], [tuple(map(int, x)) for x in t[trunk]])
                for x in (rifle @ hold[:, :3].T + hold[:, 3])[::9]:
                    hit = tree.find_nearest(Vector(x))
                    total += 1
                    inside += (Vector(x) - hit[0]).dot(hit[1]) < -0.004 and hit[3] < 0.12
        print('  %-11s left hand %.1f cm off   inside %.1f%%' % (name, worst, 100 * inside / total))
        need(worst < 4, f'{name}: left hand {worst:.1f} cm off the weapon')
        need(inside / total < 0.03, f'{name}: {100 * inside / total:.0f}% of the rifle is inside the body')

    size = sum(os.path.getsize(f'{OUT}/{f}') for f in os.listdir(OUT)) / 1e6
    need(size < 8, f'{size:.1f} MB')
    need(D['texture']['height'] <= 4096 and D['bones'] == len(BONES) <= 30, 'too many rows or bones')
    print('\n%d people, %.2f MB, %d rows, %d bones' % (len(D['avatars']), size, D['texture']['height'], D['bones']))
    print('\n'.join(['NOT YET:'] + bad) if bad else 'all good')
    sys.exit(bool(bad))


if __name__ == '__main__':
    main()
