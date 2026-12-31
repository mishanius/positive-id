"""The small skeleton of the game: 24 bones that move the body and 3 that carry things.

A person faces +z, +y is up, the left hand is at +x. All frames are rotation matrices (columns are the bone's axes)
and positions in metres.
"""
import os

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, 'cache')

SIDES = 'LR'
BODY = ['Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head'] + [
    f'{s} {b}' for s in SIDES for b in ('Clavicle', 'UpperArm', 'Forearm', 'Hand', 'Fingers', 'Thigh', 'Calf', 'Foot', 'Toe')]
HOLD = ['holdR', 'holdL', 'holdBack']
BONES = BODY + HOLD
ID = {b: i for i, b in enumerate(BONES)}
# the four fingers move as one, on the bone of the middle finger
SOURCE = {b: 'Bip01 ' + b.replace('Fingers', 'Finger2').replace('Toe', 'Toe0') for b in BODY}
PARENT = {'Spine': 'Pelvis', 'Spine1': 'Spine', 'Spine2': 'Spine1', 'Neck': 'Spine2', 'Head': 'Neck'}
for _s in SIDES:
    PARENT |= {f'{_s} Clavicle': 'Spine2', f'{_s} UpperArm': f'{_s} Clavicle', f'{_s} Forearm': f'{_s} UpperArm',
               f'{_s} Hand': f'{_s} Forearm', f'{_s} Fingers': f'{_s} Hand', f'{_s} Thigh': 'Pelvis',
               f'{_s} Calf': f'{_s} Thigh', f'{_s} Foot': f'{_s} Calf', f'{_s} Toe': f'{_s} Foot'}
CHILDREN = {b: [c for c in BODY if PARENT.get(c) == b] for b in BODY}


def below(bone):
    """the bone and everything that hangs on it"""
    out = [bone]
    for b in out:
        out += CHILDREN[b]
    return out


def fold(name):
    """which of the 24 bones takes over a bone of the library"""
    n = name.replace('Bip01 ', '')
    if n[:2] in ('L ', 'R '):
        part = n[2:]
        if part.startswith('Finger0'):
            return n[:2] + 'Hand'
        if part.startswith('Finger'):
            return n[:2] + 'Fingers'
        return n[:2] + part.replace('Toe0', 'Toe')
    return n if n in BODY else 'Head'


def unit(v):
    v = np.asarray(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def about(axis, angle):
    """rotation about an axis; both may carry leading dimensions"""
    a = unit(axis)
    c, s = np.cos(angle)[..., None, None], np.sin(angle)[..., None, None]
    x, y, z = a[..., 0], a[..., 1], a[..., 2]
    o = np.zeros_like(x)
    k = np.stack([np.stack([o, -z, y], -1), np.stack([z, o, -x], -1), np.stack([-y, x, o], -1)], -2)
    return np.eye(3) + s * k + (1 - c) * (k @ k)


def basis(first, second, order='zy'):
    """right-handed frame: axis order[0] along `first`, axis order[1] as near to `second` as possible"""
    a = unit(first)
    b = unit(np.asarray(second) - (np.asarray(second) * a).sum(-1, keepdims=True) * a)
    i, j = 'xyz'.index(order[0]), 'xyz'.index(order[1])
    k = 3 - i - j
    c = np.cross(a, b) if (i, j) in ((0, 1), (1, 2), (2, 0)) else np.cross(b, a)
    m = [None] * 3
    m[i], m[j], m[k] = a, b, c
    return np.stack(np.broadcast_arrays(*m), -1)


class Rest:
    """Rest pose of one gender, taken from any of its people: the library uses one skeleton for all men and one for all women."""

    def __init__(self, person):
        d = np.load(f'{CACHE}/npz/{person}.npz')
        self.names = [str(b) for b in d['bones']]
        self.R80, self.P80 = d['rest_r'].astype(float), d['rest_p'].astype(float)
        at = [self.names.index(SOURCE[b]) for b in BODY]
        self.R, self.P = self.R80[at], self.P80[at]
        self.offset = np.array([self.R[ID[PARENT[b]]].T @ (self.P[i] - self.P[ID[PARENT[b]]]) if b in PARENT else self.P[i]
                                for i, b in enumerate(BODY)])
        # hand axes in rest: f wrist to knuckles, k little finger to index finger, n out of the palm
        self.hand = {}
        for s in SIDES:
            p = lambda b: self.P80[self.names.index(f'Bip01 {s} {b}')]
            f = unit(p('Finger2') - p('Hand'))
            k = unit(p('Finger1') - p('Finger4'))
            k = unit(k - f * (k @ f))
            n = np.cross(f, k) if s == 'L' else np.cross(k, f)
            m = np.stack([f, k, n], -1)
            # the middle of a closed fist, seen from the wrist, in (f, k, n)
            self.hand[s] = dict(frame=m, local=self.R[ID[f'{s} Hand']].T @ m, fist=np.array([0.082, 0.004, 0.026]))

    def curl(self, first=38, second=30):
        """matrices for the 80 bones that bend the outer finger joints, so a hand looks relaxed and a fist closed"""
        out = np.tile(np.eye(4), (len(self.names), 1, 1))
        for s in SIDES:
            axis = self.flex_axis(s)
            for finger in '1234':
                m = np.eye(4)
                for joint, angle in (('1', first), ('2', second)):
                    i = self.names.index(f'Bip01 {s} Finger{finger}{joint}')
                    r = np.eye(4)
                    r[:3, :3] = about(axis, np.radians(float(angle)))
                    r[:3, 3] = self.P80[i] - r[:3, :3] @ self.P80[i]
                    m = m @ r
                    out[i] = m
        return out

    def flex_axis(self, s):
        """turning about this axis bends the fingers towards the palm"""
        f, k, n = self.hand[s]['frame'].T
        return k if np.cross(k, f) @ n > 0 else -k


MEN, WOMEN = 'Male_Adult_01', 'Female_Adult_01'
