"""Reads the finished files back, the way the game does, and measures what a player would notice:  python check.py

feet     a foot on the ground must not slide more than 2 cm a step, seen in the world
truth    no point of a body is further from the recorded movement than a few millimetres, and hands do not tremble
ground   nobody sinks in or hovers; loops close without a jump
hands    both hands of an armed man are on the weapon, and the weapon is not inside his body
size     what a phone loads: under 2 MB packed, pictures under 4 MB on the chip
OUT=<folder> looks somewhere else.
"""
import gzip
import json
import os
import sys

import bpy  # noqa: F401  brings mathutils
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

import clips
import moves
from build import MEN_ONLY, OUT
from clips import RIFLE_FORE
from rig import BONES, ID, MEN, WOMEN, Rest
from strips import LENGTH, SPAN, corners_of

D = json.load(open(f'{OUT}/people.json'))
TURN, PLACE = moves.unpack(np.fromfile(f'{OUT}/{D["texture"]["file"]}', '<u4').reshape(D['texture']['height'], D['bones'], 2))
JOINT = {g: np.array(v).reshape(-1, 3) for g, v in D['joints'].items()}
TABLE = np.fromfile(f'{OUT}/{D["bodies"]["file"]}', '<u4').reshape(-1, 4)
PHONE = ['people.json', 'people.bin', 'bodies.bin', 'colour.bin', 'mask.bin', 'relief.bin']
bad = []


def need(ok, text):
    if not ok:
        bad.append(text)


def corners(strips, floor):
    a = TABLE[strips[0] * LENGTH:(strips[0] + strips[1]) * LENGTH]
    p = np.stack([a[:, 0] & 65535, a[:, 0] >> 16, a[:, 1] & 65535], 1) * SPAN / 65535 + [-1.25, floor, -1.25]
    return a, p, corners_of(np.arange(len(a)).reshape(-1, LENGTH))


def body(avatar, level=0):
    a, p, t = corners(avatar['levels'][level], -0.25)
    b = np.stack([a[:, 3] >> s & 31 for s in (0, 5, 10)], 1)
    w = np.stack([a[:, 3] >> 15 & 255, a[:, 3] >> 23 & 255], 1) / 255
    return p, b, np.concatenate([w, 1 - w.sum(1, keepdims=True)], 1), t


def pose(gender, name, f):
    """turn and place of every bone at the (broken) picture f of a movement"""
    c = D['clips'][name]
    keys, n, first = c['keys'].get(gender, c['keys']['m']), c['frames'], c['rows'].get(gender, c['rows']['m'])
    f = f % n if c['loop'] else min(max(f, 0), n)
    k = np.searchsorted(keys, f, 'right') - 1
    end = k + 1 == len(keys)
    to = (n if c['loop'] else keys[k]) if end else keys[k + 1]
    a, b = first + k, first + ((0 if c['loop'] else k) if end else k + 1)
    q, p = moves.between(TURN, PLACE, a, b, [(f - keys[k]) / (to - keys[k]) if to > keys[k] else 0])
    return q[0], p[0]


def spin(q, v):
    return v + 2 * np.cross(q[..., :3], np.cross(q[..., :3], v) + q[..., 3:] * v)


def posed(gender, p, b, w, at):
    q, m = at
    return (w[..., None] * (spin(q[b], p[:, None] - JOINT[gender][b]) + m[b])).sum(1)


def feet(avatar, name):
    """How far the part of the sole that carries the weight moves over the ground while it stands, in cm for each step"""
    c, g = D['clips'][name], avatar['gender']
    p, b, w, _ = body(avatar)
    slides = []
    for side in 'LR':
        sole = (p[:, 1] < 0.035) & np.isin(b[:, 0], [ID[f'{side} Foot'], ID[f'{side} Toe']])
        q = np.array([posed(g, p[sole], b[sole], w[sole], pose(g, name, f)) for f in range(c['frames'])])
        q = np.concatenate([q, q, q[:1]])
        q[..., 2] += (np.arange(len(q)) * c['speed'] / D['fps'])[:, None]
        low = q[..., 1].min(1)
        ground = low.min()
        down = low < ground + 0.014
        step = np.zeros(len(q) - 1)
        for f in range(len(q) - 1):
            if down[f] and down[f + 1]:
                near = np.minimum(q[f, :, 1] - low[f], q[f + 1, :, 1] - low[f + 1]) < 0.006
                near &= np.maximum(q[f, :, 1], q[f + 1, :, 1]) < ground + 0.022
                if near.any():
                    d = (q[f + 1, near] - q[f, near])[:, [0, 2]].mean(0)
                    step[f] = np.linalg.norm(d) * np.sign(d[1] or 1)
        # whole steps only: from one lifting to the next. A foot that passes low over the ground at more than 1 m/s is in the air
        runs, now = [], []
        for f in range(len(step)):
            if down[f] and down[f + 1] and abs(step[f]) * D['fps'] < 1:
                now.append(step[f])
            elif now:
                runs.append(abs(sum(now)))
                now = []
        slides += runs[1:] or runs
    return 100 * max(slides)


def against(name, truth):
    """millimetres between the file and the recording: the worst and the usual, and how much that changes from one shown picture (30 a
    second) to the next for trunk, head, arms, hands and what they hold: that would be seen as trembling. Feet have their own check."""
    calm = [i for i, b in enumerate(BONES) if not b.endswith(('Thigh', 'Calf', 'Foot', 'Toe'))]
    worst, usual, shake = 0, [], 0
    for q, p, f in truth:
        n = len(q)
        got = np.array([moves.points(*(v[None] for v in pose('m' if len(truth) == 1 else 'fm'[len(usual)], name, i)), f)[0] for i in range(n)])
        e = got - moves.points(q, p, f)
        worst = max(worst, np.linalg.norm(e, axis=-1).max())
        usual.append(np.linalg.norm(e, axis=-1).mean())
        if n > 2:
            shake = max(shake, np.sqrt(((e[2:, calm] - e[:-2, calm]) ** 2).sum(-1).mean(0)).max())
    return 1000 * worst, 1000 * np.mean(usual), 1000 * shake


def main():
    rests = {'f': Rest(WOMEN), 'm': Rest(MEN)}
    made = {g: clips.build(r, g) for g, r in rests.items()}
    feel = {g: moves.feelers(rests[g], [c['source'] for c in moves.cast(g)]) for g in rests}
    print('movement        moments  speed   slide cm (women, men)   lowest point cm          off the recording mm: worst, usual, trembling')
    for name, c in D['clips'].items():
        # the same pictures under another name
        if name not in made['m']:
            continue
        line, a, b = '%-15s %3d/%3d   %5.2f' % (name, len(c['keys']['m']), c['frames'], c['speed']), '', ''
        for g in 'fm':
            if g == 'f' and name in MEN_ONLY:
                a, b = a + ' ' * 7, b + ' ' * 13
                continue
            v = next(x for x in D['avatars'] if x['gender'] == g)
            if c['speed'] > 0:
                s = feet(v, name)
                a += '%7.1f' % s
                need(s < 2, f'{name} {g}: foot slides {s:.1f} cm')
            p, bb, w, _ = body(v)
            low = [100 * posed(g, p, bb, w, pose(g, name, f))[:, 1].min() for f in range(0, c['frames'], max(1, c['frames'] // 12))]
            b += '%7.1f..%4.1f' % (min(low), max(low))
            if name != 'leanWindow':
                need(min(low) > -2.0, f'{name} {g}: sinks {min(low):.1f} cm into the ground')
                need(name in ('run', 'runRifle', 'sprint', 'sprintRifle') or min(low) < 1.5, f'{name} {g}: hovers {min(low):.1f} cm')
        worst, usual, shake = against(name, [(*moves.moments(made[g][name]), feel[g]) for g in 'fm' if g == 'm' or name not in MEN_ONLY])
        need(worst < (45 if name in moves.ONCE else 25) and (usual < 1.6 or name in moves.ONCE), f'{name}: {worst:.0f} mm off the recording')
        # half a dot of the closest picture; in a sprint everything flies by
        need(shake < (2.65 if c['speed'] < 3 else 6.5) or name in moves.ONCE, f'{name}: trembles by {shake:.1f} mm')
        print(line, '%-22s' % a, '%-26s' % b, '%5.0f %5.1f %5.1f' % (worst, usual, shake))

    a, rifle, faces = corners(D['carried']['rifle']['strips'], -1.25)
    print('\nweapon in both hands: distance of the fists from the grips (cm), points of the rifle inside the trunk')
    for name in ('walkRifle', 'idleRifle', 'runRifle', 'aimRifle', 'standBed', 'leanWindow'):
        c = D['clips'][name]
        off, inside, total = 0, 0, 0
        for v in [x for x in D['avatars'] if x['armed']]:
            p, b, w, t = body(v)
            trunk = np.isin(b[t][:, :, 0], [ID[x] for x in ('Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head')]).all(1)
            for f in range(0, c['frames'], max(1, c['frames'] // 6)):
                at = pose('m', name, f)
                q = posed('m', p, b, w, at)
                hold = lambda x: spin(at[0][ID['holdR']], np.asarray(x, float)) + at[1][ID['holdR']]
                off = max(off, 100 * np.linalg.norm(hold([0, 0.012, RIFLE_FORE]) - at[1][ID['holdL']]))
                tree = BVHTree.FromPolygons([tuple(x) for x in q], [tuple(map(int, x)) for x in t[trunk]])
                for x in hold(rifle)[::9]:
                    hit = tree.find_nearest(Vector(x))
                    total += 1
                    inside += (Vector(x) - hit[0]).dot(hit[1]) < -0.004 and hit[3] < 0.12
        print('  %-11s left hand %.1f cm off   inside %.1f%%' % (name, off, 100 * inside / total))
        need(off < 4, f'{name}: left hand {off:.1f} cm off the weapon')
        need(inside / total < 0.03, f'{name}: {100 * inside / total:.0f}% of the rifle is inside the body')

    size = {f: (os.path.getsize(f'{OUT}/{f}'), len(gzip.compress(open(f'{OUT}/{f}', 'rb').read(), 9))) for f in PHONE}
    print('\nfor a phone: ' + ', '.join('%s %.0f KB' % (f, z / 1024) for f, (_, z) in size.items()))
    total, chip = sum(z for _, z in size.values()) / 1e6, sum(size[f][0] for f in PHONE[3:]) / 1e6
    print('%d people, %.2f MB packed, pictures %.1f MB on the chip, %d moments, %d bones' % (len(D['avatars']), total, chip, D['texture']['height'], D['bones']))
    need(total < 2, f'{total:.1f} MB for a phone')
    need(chip < 4, f'{chip:.1f} MB of pictures')
    need(D['texture']['height'] <= 4096 and D['bones'] == len(BONES) <= 30, 'too many rows or bones')
    print('\n'.join(['NOT YET:'] + bad) if bad else 'all good')
    sys.exit(bool(bad))


if __name__ == '__main__':
    main()
