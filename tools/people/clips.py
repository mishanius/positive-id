"""All movements of the game for one gender. Recorded movements where the library has them; everything with a weapon,
an umbrella or a load is built over the recorded legs by reaching for the thing that is carried.

The bones holdR, holdL and holdBack are the frames of carried things:
    default   middle of the fist, +y up, +z ahead, swinging gently with the arm: bags hang from it, long things lie along z
    rifle     the grip of the weapon, +z to the muzzle, +y to the sights
    shoulder  the fist, +z along the thing that lies on the shoulder, to its front end
    umbrella  the fist, +y along the shaft to the canopy
"""
import numpy as np

import motion as mo
from motion import Seq, fingers, fist, gait, grip, loop, mix, reach, smooth
from rig import BODY, ID, PARENT, about, basis, unit

X, Y, Z = np.eye(3)
RIFLE_FORE = 0.285  # from the grip to where the left hand holds
WALK, STROLL, RUN, OLD = (1.15, 1.32), (1.3, 0.965), (0.75, 2.82), (1.4, 0.7)  # seconds of one cycle and speed over ground, for both genders
HURRY, SPRINT = (0.9, 2.0), (0.56, 5.6)

SOURCES = {
    'm': dict(walk='m_walk_neutral_02', walk2='m_walk_neutral_01', run='m_run_neutral_01', idle='m_idle_neutral_02', idle2='m_idle_waiting_02',
              talk='m_gestic_talk_self_assured_01', phone='m_cell_phone_talk_01', sit='m_sit_chair_idle_neutral_01', shift='m_idle_neutral_06',
              pockets='m_idle_neutral_07', folded='m_idle_waiting_01', hands='m_gestic_talk_excited_01', listen='m_gestic_listen_neutral_01',
              thinking='m_gestic_thoughtful_01', old='m_walk_slow_01', hurry='m_walk_fast_02', sprint='m_run_fast_01', sitdown='m_sit_down_chair_right'),
    'f': dict(walk='f_walk_neutral', walk2='f_walk_slow_02', run='f_run_neutral_01', idle='f_idle_neutral_02', idle2='f_idle_waiting_01',
              talk='f_gestic_talk_self-assured_02', phone='f_cell_phone_talk_01', sit='f_sit_chair_idle_neutral_01', shift='f_idle_neutral_06',
              pockets='f_idle_neutral_05', folded='f_idle_waiting_02', hands='f_gestic_talk_excited_01', listen='f_gestic_listen_neutral_01',
              thinking='f_gestic_thoughtful_01', old='f_walk_slow_01', hurry='f_walk_fast_02'),
}
# where the piece of a recording begins in which the hands speak, but stay in front of the body; and the one in which a hand is at the chin
FROM = {'m': dict(talk=305, hands=499, thinking=(105, 255)), 'f': dict(talk=465, hands=241, thinking=(120, 170))}


def deg(a):
    return np.radians(np.asarray(a, float))


def wave(n, cycles=1, shift=0.0):
    """a sine that closes with the loop"""
    return np.sin(2 * np.pi * (np.arange(n) * cycles / n + shift))


def calm(s, bones, keep):
    """keeps only a part of the movement of these joints"""
    local = {b: np.swapaxes(s.r[:, ID[PARENT[b]]], 1, 2) @ s.r[:, ID[b]] for b in BODY if b in PARENT}
    for b in bones:
        q = mo.quat(local[b])
        q = np.where((q * q[:1]).sum(-1, keepdims=True) < 0, -q, q)
        mean = mo.matrix(np.broadcast_to(q.mean(0), q.shape))
        local[b] = mix(mean, local[b], np.full(len(s), keep))
    for b in BODY:
        if b in PARENT:
            s.r[:, ID[b]] = s.r[:, ID[PARENT[b]]] @ local[b]


def look(s, yaw, pitch=0.0):
    """turns neck and head by degrees"""
    yaw, pitch = np.broadcast_to(deg(yaw), len(s)), np.broadcast_to(deg(pitch), len(s))
    for bone, part in (('Neck', 0.4), ('Head', 0.6)):
        s.turn(bone, about(Y, yaw * part) @ about(X, pitch * part))


def face(s, yaw, down=8.0):
    """points the face exactly there, whatever the recorded head was doing: degrees to the left and down"""
    yaw, down = np.broadcast_to(np.asarray(yaw, float), len(s)), np.broadcast_to(np.asarray(down, float), len(s))
    for axis in 'yx':
        h = s.since_rest('Head') @ Z
        if axis == 'y':
            q = np.radians(yaw) - np.arctan2(h[:, 0], h[:, 2])
            q, a = (q + np.pi) % (2 * np.pi) - np.pi, np.broadcast_to(Y, h.shape)
        else:
            q, a = np.radians(down) - np.arcsin(-h[:, 1]), np.stack([np.cos(np.radians(yaw)), 0 * yaw, -np.sin(np.radians(yaw))], 1)
        for bone, part in (('Neck', 0.4), ('Head', 0.6)):
            s.turn(bone, about(a, q * part))


def bend(s, lean=0.0, yaw=0.0, side=0.0):
    """bends the trunk over the pelvis by degrees: forward, to the left, sideways to the left"""
    for bone in ('Spine', 'Spine1', 'Spine2'):
        s.turn(bone, about(Y, np.broadcast_to(deg(yaw) / 3, len(s))) @ about(X, np.broadcast_to(deg(lean) / 3, len(s)))
               @ about(Z, np.broadcast_to(-deg(side) / 3, len(s))))


def chest(s, at):
    """a point given in the rest pose, moving with the chest"""
    return s.point('Spine2', at)


def scale(s):
    """women are smaller: places given for men are scaled about the ground"""
    return s.rest.P[ID['R UpperArm']][1] / 1.428


def carry_frames(s, swing=0.3):
    """the default frames for things in the hands and on the back"""
    p = s.places()
    for side in 'LR':
        f = fist(s, side)
        d = f - p[:, ID[f'{side} UpperArm']]
        a = np.arctan2(d[:, 2], -d[:, 1])
        s.hold[f'hold{side}'] = (about(X, -swing * (a - a.mean())), f)
    back(s)
    return s


def back(s):
    man = scale(s) > 0.98
    s.hold['holdBack'] = (s.since_rest('Spine2'), chest(s, (0, 1.32 if man else 1.27, -0.135 if man else -0.125)))


# ------------------------------------------------------------------------------------------------ how people stand
# The library lets everybody stand with parallel feet and hanging arms. Real people stand on one leg more than on the other, and their
# hands are somewhere. Trunk and head stay as they were recorded.


def stance(s, w, left, right, sink=0.014):
    """w: the leg that carries, -1 right to 1 left. The pelvis lies over it and is higher there, the shoulder lower, the other knee bends.
    Feet: metres to the side and ahead, degrees turned out."""
    w, k = np.broadcast_to(np.asarray(w, float), len(s)), scale(s)
    s.root += np.stack([0.05 * w, np.full(len(s), -sink), 0 * w], 1)
    s.turn('Pelvis', about(Z, deg(5.5 * w)))
    bend(s, side=8.5 * w)
    for side, m, (x, z, out) in (('L', 1, left), ('R', -1, right)):
        plant(s, side, m * x * k, z, m * out)
    return s


RIGHT_LEG = dict(w=-1, left=(0.15, 0.09, 30), right=(0.10, -0.03, 13))
LEFT_LEG = dict(w=1, left=(0.09, -0.02, 12), right=(0.15, 0.10, 32))
BOTH = dict(left=(0.13, 0.05, 24), right=(0.13, -0.03, 20))


def rest_hand(s, side, bone, at, f, k, pole, close):
    """A hand lies at a place of the body and moves with it. All is given in the rest pose for the left hand; the right one is its mirror image.
    f: from the wrist to the knuckles, k: from the little finger to the index finger, pole: where the elbow points."""
    m, q = np.array([1 if side == 'L' else -1, 1, 1.0]), s.since_rest(bone)
    grip(s, side, s.point(bone, m * at), q @ (m * f), q @ (m * k), q @ (m * pole), close)


def hips(s):
    return s.rest.P[ID['Pelvis']]


def pocket(s, side):
    """the hand is gone in the cloth, over all bodies"""
    rest_hand(s, side, 'Pelvis', hips(s) + [0.11, -0.033, 0.05 if scale(s) > 0.98 else 0.027], (-0.22, -0.945, 0.24), (0, 0.1, 1), (1, 0, -0.25), 25)


def on_hip(s, side):
    at, f = ((0.157, 0.152, 0.097), (-0.24, -0.63, 0.74)) if scale(s) > 0.98 else ((0.137, 0.09, 0.079), (-0.23, -0.68, 0.7))
    rest_hand(s, side, 'Pelvis', hips(s) + at, f, (0, 1, 0.3), (0.9, 0, -0.45), 42)


def front(s):
    """how far the belly reaches ahead"""
    return 0.15 if scale(s) > 0.98 else 0.112


def clasped(s):
    """in front of the body one hand holds the other"""
    z = front(s) + 0.035
    rest_hand(s, 'L', 'Pelvis', hips(s) + [0.015, 0.045, z], (-0.62, -0.72, 0.2), (0.1, 0.25, 1), (1, 0.1, -0.5), 40)
    rest_hand(s, 'R', 'Pelvis', hips(s) + [0.005, 0.07, z + 0.035], (-0.72, -0.6, 0.1), (0.1, 0.3, 1), (1, 0.1, -0.5), 55)
    return s


def folded(s):
    """the right forearm over the left one, each hand at the other arm"""
    k, z = scale(s), front(s)
    rest_hand(s, 'L', 'Spine2', np.array([-0.115 * k, 1.14 * k, z + 0.012]), (-0.95, 0.06, -0.25), (0, 1, 0), (0.6, -1, 0), 25)
    rest_hand(s, 'R', 'Spine2', np.array([-0.15 * k, 1.205 * k, z + 0.035]), (-0.93, 0.12, -0.3), (0, 1, 0), (0.6, -1, 0), 50)
    return s


def borrow_arms(s, other, first, last):
    """the arms of another recording, back and forth between two of its pictures"""
    o = mo.load(s.rest, other)
    at = first + (last - first) * (0.5 - 0.5 * np.cos(2 * np.pi * np.arange(len(s)) / len(s)))
    o = mo.sample(o, at, False)
    for side in 'LR':
        for b in ('Clavicle', 'UpperArm', 'Forearm', 'Hand', 'Fingers'):
            i = ID[f'{side} {b}']
            s.r[:, i] = s.r[:, ID['Spine2']] @ np.swapaxes(o.r[:, ID['Spine2']], 1, 2) @ o.r[:, i]
    return s


def nod(s, *pulses):
    """(second, degrees): the head goes down and up again"""
    t = np.arange(len(s)) / mo.FPS
    look(s, 0, sum(a * np.exp(-((t - at) / 0.14) ** 2) for at, a in pulses))


# ------------------------------------------------------------------------------------------------ weapons


def weapon(s, at, yaw, pitch, roll, right=(-0.75, -0.55, -0.35), left=(0.55, -0.8, -0.1), chest_part=1.0):
    """Both hands on a rifle. `at`: the grip, in the rest pose of the chest. yaw to the left, pitch up, roll: the
    magazine swings away from the body. The rifle moves with the chest."""
    n = len(s)
    k = scale(s)
    yaw, pitch, roll = (np.broadcast_to(deg(v), n) for v in (yaw, pitch, roll))
    c = mix(np.broadcast_to(np.eye(3), (n, 3, 3)), s.since_rest('Spine2'), np.full(n, chest_part))
    r = c @ about(Y, yaw) @ about(X, -pitch) @ about(Z, roll)
    g = chest(s, np.multiply(at, k))
    hold_weapon(s, r, g, right, left)


def hold_weapon(s, r, g, right=(-0.75, -0.55, -0.35), left=(0.55, -0.8, -0.1), fingers_to=(-0.9, 0.25, 0.25), fore=RIFLE_FORE):
    ax = lambda v: r @ np.asarray(v, float)
    # right hand round the pistol grip, which leans back a little; the fist lies under the receiver
    grip(s, 'R', g + ax((0.0, -0.045, -0.012)), ax((0.12, -0.12, 1.0)), ax((0, 1.0, 0.25)), right)
    # left hand under the wooden handguard, palm up
    grip(s, 'L', g + ax((0.0, 0.012, fore)), ax(fingers_to), ax((0.1, 0.1, 1.0)), left, close=62)
    s.hold['holdR'] = (r, g)
    s.hold['holdL'] = (r.copy(), fist(s, 'L'))
    back(s)


def low_ready(s, pitch=-10, high=1.285):
    """Across the front of the chest, the muzzle a hand's breadth past the left arm. So high and so far to the side it shows
    over the shoulders too, when the drone looks from behind and above."""
    weapon(s, (-0.055, high, 0.285), 72, pitch, -32)
    return s


# A man who hides his rifle walks and stands like everybody else; only one arm does not swing. The rifle is real and hangs in the frame holdR.


def along_leg(s, out=0.0):
    """the right arm hangs, the rifle under it points to the ground, close behind the leg"""
    n = len(s)
    calm(s, ('R UpperArm', 'R Forearm', 'R Hand'), 0.12)
    down = np.array([0.02, -1.0, 0.05])
    r = np.broadcast_to(basis(down, Z, 'zy'), (n, 3, 3))
    # it goes a little with the leg, or the knee would come through it
    leg = s.since_rest('R Thigh') @ np.array([0, -1.0, 0])
    r = about(X, -0.35 * np.arctan2(leg[:, 2], -leg[:, 1])) @ r
    g = s.point('Pelvis', hips(s) + np.array([-0.215, -0.075, -0.035]))
    grip(s, 'R', g + r @ np.array([0.0, -0.045, -0.012]), r @ np.array([0.1, -0.1, 1.0]), r @ np.array([0, 1.0, 0.2]), (-0.3, 0, -1), close=70)
    carry_frames(s)
    s.hold['holdR'] = (r, g)
    return s


def under_coat(s):
    """a short rifle upright under the right arm, inside the jacket; the hand holds the jacket together in front of it"""
    n = len(s)
    calm(s, ('R Clavicle',), 0.4)
    rest_hand(s, 'R', 'Spine1', hips(s) + [0.118, 0.19, front(s) + 0.018], (-0.86, -0.1, 0.05), (0.1, 1, 0.1), (1, -0.5, -0.5), 48)
    r = s.since_rest('Spine1') @ basis(np.array([0.04, -1.0, 0.06]), Z, 'zy')
    carry_frames(s)
    s.hold['holdR'] = (r, s.point('Spine1', hips(s) + np.array([-0.105, 0.17, 0.0])))
    return s


def trail(s):
    """Running with the rifle in one hand: level at the hip, the muzzle ahead and a little down"""
    n = len(s)
    calm(s, ('R UpperArm', 'R Forearm', 'R Hand'), 0.3)
    r = s.since_rest('Pelvis') @ (about(Y, deg(7)) @ about(X, deg(16)))
    g = s.point('Spine1', hips(s) + np.array([-0.30, 0.015, 0.06]))
    grip(s, 'R', g + r @ np.array([0.0, -0.045, -0.012]), r @ np.array([0.12, -0.35, 1.0]), r @ np.array([0, 1.0, 0.3]), (-0.35, 0.1, -1), close=70)
    carry_frames(s)
    s.hold['holdR'] = (r, g)
    return s


def turns(t, *points):
    """smoothly through given rotations at given seconds"""
    at = [p[0] for p in points]
    out = np.broadcast_to(points[0][1], (len(t), 3, 3)).copy()
    for i in range(len(at) - 1):
        now = t >= at[i]
        a, b = (np.broadcast_to(points[k][1], (len(t), 3, 3)) for k in (i, i + 1))
        out[now] = mix(a, b, smooth((t - at[i]) / (at[i + 1] - at[i])))[now]
    return out


def open_bag(s):
    """4 seconds: swings the long bag from the back to the front, opens it, lifts the rifle out of it and looks at it, puts it back, shuts the bag and swings it back.
    The frame holdBack is the bag, holdL its lid, holdR the rifle. The opening looks up and ahead: the camera sees into it."""
    from things import HINGE, IN_BAG, SLUNG
    n = len(s)
    t = np.arange(n) / mo.FPS
    k = scale(s)
    back(s)
    r0, p0 = s.hold['holdBack']
    slung = mo.matrix(np.array(SLUNG[3:]))
    worn, at = r0 @ slung, p0 + np.einsum('tij,j->ti', r0, np.array(SLUNG[:3]))
    lying = np.stack([np.array([0, -0.57, 0.82]), np.array([-1.0, 0, 0]), np.array([0, -0.82, -0.57])], 1)
    beside = basis(np.array([1.0, 0.1, 0.1]), np.array([0.1, 0.6, 0.8]), 'zy')
    bag = turns(t, (0.1, worn), (0.55, beside), (0.95, lying), (3.1, lying), (3.5, beside), (3.9, worn))
    path = keys(t, (0, (0, 0, 0)), (0.1, (0, 0, 0)), (0.55, (1, 0, 0)), (0.95, (0, 1, 0)), (1.0, (0, 1, 0)), (3.05, (0, 1, 0)), (3.1, (0, 1, 0)), (3.5, (1, 0, 0)), (3.9, (0, 0, 0)), (4.0, (0, 0, 0)))
    share = np.clip(path, 0, 1)
    p = at * (1 - share[:, :1] - share[:, 1:2]).clip(0) + np.array([-0.38, 1.12 * k, 0.05]) * share[:, :1] + chest(s, (0.02, 1.0 * k, front(s) + 0.13)) * share[:, 1:2]
    lid = deg(-125 * (smooth((t - 1.0) / 0.25) - smooth((t - 2.8) / 0.25)))
    y = np.array([0, 1.0, 0])
    lr = bag @ about(y, lid)
    lp = p + np.einsum('tij,j->ti', bag, HINGE) - np.einsum('tij,j->ti', lr, HINGE)
    on = lambda m, o, q: o + np.einsum('tij,j->ti', m, np.asarray(q, float))
    look(s, 0, 34 * (smooth((t - 0.7) / 0.35) - smooth((t - 3.0) / 0.35)))
    bend(s, lean=7 * (smooth((t - 0.7) / 0.35) - smooth((t - 3.0) / 0.35)))
    loose = {b: fist(s, b) for b in 'LR'}
    # the rifle comes out, a hand's breadth above the bag and turned a little towards him
    lift = smooth((t - 1.35) / 0.3) - smooth((t - 2.45) / 0.3)
    gr = about(Y, deg(-14 * lift)) @ about(X, deg(-24 * lift)) @ bag @ IN_BAG[0]
    gp = on(bag, p, IN_BAG[1]) + np.outer(lift, (-0.03, 0.15, 0.05))
    # the right hand brings the bag, opens the lid, takes the rifle, shuts the lid and swings the bag back; the left one carries it
    edge, gun, strap_ = on(lr, lp, (-0.12, -0.06, -0.09)), on(gr, gp, (0.0, -0.05, -0.01)), on(bag, p, (-0.02, 0.1, -0.16))
    w = lambda a, b: smooth((t - a) / (b - a))
    steps = [(w(0.05, 0.25) - w(0.85, 1.0), strap_), (w(0.85, 1.0) - w(1.25, 1.45), edge), (w(1.25, 1.45) - w(2.6, 2.8), gun), (w(2.6, 2.8) - w(3.02, 3.15), edge), (w(3.02, 3.15) - w(3.75, 3.95), strap_)]
    goal = loose['R'] * (1 - sum(a for a, _ in steps))[:, None] + sum(a[:, None] * q for a, q in steps)
    held = (w(0.6, 0.95) - w(3.1, 3.5))[:, None]
    for b, goal_, m in (('R', goal, sum(a for a, _ in steps)[:, None]), ('L', loose['L'] * (1 - held) + on(bag, p, (0.03, -0.36, 0.02)) * held, held)):
        own = s.r[:, ID[f'{b} Hand']] @ s.rest.hand[b]['local']
        to = unit(goal_ - s.places()[:, ID[f'{b} UpperArm']])
        grip(s, b, goal_, unit(own[:, :, 0] * (1 - m) + to * m), unit(own[:, :, 1] * (1 - m) + np.array([0.0, 0.4, 1]) * m), (0.6 if b == 'L' else -0.6, -1, -0.3), close=48)
    carry_frames(s, 0.0)
    s.hold['holdBack'], s.hold['holdL'], s.hold['holdR'] = (bag, p), (lr, lp), (gr, gp)
    return s


# ------------------------------------------------------------------------------------------------ at a wall


def around_corner(rest, source, side):
    """4.5 seconds: the wall is beside him, 0.3 m away (side 1: on his left, -1: right), and ends 0.35 m ahead. He leans out and looks round it from 1.4 to 2.8 s.
    The right arm hangs, as if the rifle under it were not there."""
    s = loop(rest, source, 4.5)
    t = np.arange(len(s)) / mo.FPS
    out = smooth((t - 0.95) / 0.5) - smooth((t - 2.75) / 0.5)
    s.root += np.stack([side * (-0.03 + 0.07 * out), -0.03 - 0.03 * out, -0.09 + 0.2 * out], 1)
    bend(s, lean=3 + 19 * out, side=side * 15 * out, yaw=side * 8 * out)
    plant(s, 'LR'[side < 0], side * 0.07, 0.17, side * 12)
    plant(s, 'RL'[side < 0], side * -0.12, -0.24, side * -28)
    face(s, side * (8 + 62 * out), 6)
    if side > 0:
        # the hand lies on the wall and goes to its edge
        grip(s, 'L', np.array([0.27, 1.24, 0.17]) + np.outer(out, (0.0, -0.02, 0.17)), (0.15, 0.55, 0.85), (-0.15, 0.85, -0.5), (0.5, -1, -0.3), close=12)
    else:
        rest_hand(s, 'L', 'Spine1', hips(s) + [0.1, 0.16, front(s) + 0.02], (-0.86, -0.1, 0.05), (0.1, 1, 0.1), (1, -0.5, -0.5), 40)
    return along_leg(s)


def at_wall(rest, source, seconds=6):
    """Leans with the back against a wall 0.28 m behind him, one foot on it"""
    s = loop(rest, source, seconds)
    n, k = len(s), scale(s)
    calm(s, TRUNK, 0.5)
    s.root[:] = s.root * [0.3, 0, 0.3] + [0.02, hips(s)[1] - 0.045, -0.095]
    bend(s, lean=-5)
    plant(s, 'L', 0.09, 0.14, 14)
    q = about(Y, deg(-14)) @ about(X, deg(78))
    for b in ('Foot', 'Toe'):
        s.r[:, ID[f'R {b}']] = q @ rest.R[ID[f'R {b}']]
    reach(s, 'R', 'leg', np.broadcast_to((-0.13, 0.37 * k, -0.175), (n, 3)), (-0.15, 0, 1))
    pocket(s, 'L')
    return along_leg(s)


# ------------------------------------------------------------------------------------------------ other loads and places

TRUNK = ('Spine', 'Spine1', 'Spine2', 'L Clavicle', 'R Clavicle')
LEFT_ARM, RIGHT_ARM = (tuple(f'{side} {b}' for b in ('UpperArm', 'Forearm', 'Hand')) for side in 'LR')
ARMS = LEFT_ARM + RIGHT_ARM


def on_shoulder(s):
    """something long lies on the right shoulder; the hand holds it in front, its front end is lower"""
    k = scale(s)
    at, top = chest(s, np.multiply((-0.185, 1.40, 0.27), k)), chest(s, np.multiply((-0.165, 1.545, -0.04), k))
    d = unit(at - top)
    grip(s, 'R', at, (0, 1, 0.12), -d, (-0.5, -1.0, 0.1), close=60)
    carry_frames(s)
    s.hold['holdR'] = (basis(d, np.broadcast_to(Y, d.shape), 'zy'), at)
    return s


def under_umbrella(s):
    at = chest(s, np.multiply((-0.165, 1.21, 0.235), scale(s)))
    shaft = np.broadcast_to(unit((0.13, 1.0, -0.17)), at.shape)
    grip(s, 'R', at, (0.25, 0.25, 1.0), shaft, (-0.45, -1.0, -0.5), close=80)
    carry_frames(s)
    s.hold['holdR'] = (basis(shaft, np.broadcast_to(Z, at.shape), 'yz'), at)
    return s


def loaded(s, free=0.22):
    """bags or something bulky in the hands: the arms hang a little away from the body and hardly swing. free: how much of its swing the left one keeps"""
    calm(s, RIGHT_ARM, 0.22)
    calm(s, LEFT_ARM, free)
    for side, out in (('L', 6), ('R', -6)):
        s.turn(f'{side} UpperArm', about(Z, deg(out)))
        fingers(s, side, 78)
    return carry_frames(s, 0.12)


def plant(s, side, x, z, yaw=0.0):
    """a flat foot at x, z, turned by yaw degrees; the leg follows"""
    q = about(Y, np.broadcast_to(deg(yaw), len(s)))
    for b in ('Foot', 'Toe'):
        s.r[:, ID[f'{side} {b}']] = q @ s.rest.R[ID[f'{side} {b}']]
    high = s.rest.P[ID[f'{side} Foot']][1]
    reach(s, side, 'leg', np.broadcast_to((x, high, z), (len(s), 3)), q @ np.array([0, 0.05, 1.0]))


def at_shoulder(s, d):
    """the butt in the right shoulder, the muzzle towards d"""
    d = unit(np.broadcast_to(d, (len(s), 3)))
    r = basis(d, np.broadcast_to(Y, d.shape), 'zy')
    g = chest(s, np.multiply((-0.17, 1.405, 0.095), scale(s))) + d * 0.318 + r[:, :, 1] * 0.02
    hold_weapon(s, r, g, right=(-0.8, -0.75, -0.2), left=(0.3, -1.0, 0.1), fingers_to=(-0.75, 0.3, 0.75))
    return s


def aim(rest, source):
    s = loop(rest, source, 3)
    n = len(s)
    calm(s, TRUNK, 0.3)
    s.turn('Pelvis', about(Y, deg(-44)))
    s.root += [0, -0.045, 0.03]
    plant(s, 'L', 0.11, 0.26, 4)
    plant(s, 'R', -0.12, -0.21, -52)
    bend(s, lean=8, yaw=-4)
    face(s, 2, 6)
    s.turn('Head', about(Z, deg(9)))
    return at_shoulder(s, np.stack([0.02 * wave(n), -0.03 + 0.012 * wave(n, 2, 0.2), np.ones(n)], 1))


def in_bed(rest, source):
    """on the bed of a pickup, legs apart, the weapon forward at the hip"""
    s = loop(rest, source, 4)
    n = len(s)
    calm(s, TRUNK, 0.3)
    s.root += np.stack([0.02 * wave(n), -0.05 + 0.008 * wave(n, 3, 0.1), 0.012 * wave(n, 2, 0.3)], 1)
    plant(s, 'L', 0.2, 0.07, 14)
    plant(s, 'R', -0.2, -0.09, -22)
    scan = 26 * wave(n, 1, 0.15)
    bend(s, lean=5, yaw=0.35 * scan)
    face(s, scan, 9)
    weapon(s, (-0.075, 1.285, 0.285), 60, 3, -28)
    return s


def at_window(rest, source):
    """Out of the window of a car: the origin is the middle of the sill, +z is outside. Kneeling on the seat, chest over the sill."""
    s = loop(rest, source, 4)
    n = len(s)
    calm(s, TRUNK + ARMS, 0.3)
    k = scale(s)
    s.root = np.stack([0.012 * wave(n), np.full(n, -0.12 * k) + 0.006 * wave(n, 3, 0.2), np.full(n, -0.30 * k) + 0.008 * wave(n, 2)], 1)
    s.turn('Pelvis', about(X, deg(24)))
    for side, x in (('L', 0.13), ('R', -0.13)):
        for b in ('Foot', 'Toe'):
            s.r[:, ID[f'{side} {b}']] = about(X, deg(72)) @ s.rest.R[ID[f'{side} {b}']]
        reach(s, side, 'leg', np.broadcast_to(np.multiply((x, -0.54, -0.76), k), (n, 3)), (0, -1, 0.4))
    # chest turned to the right: the left shoulder goes out first
    bend(s, lean=22, yaw=-42)
    scan = 13 * wave(n, 1, 0.1)
    face(s, scan, 7)
    return at_shoulder(s, np.stack([np.sin(deg(scan)), np.full(n, -0.05), np.cos(deg(scan))], 1))


def keys(t, *points):
    """a smooth way through given values at given seconds, at rest at both ends"""
    at = np.array([p[0] for p in points], float)
    v = np.array([np.atleast_1d(p[1]) for p in points], float)
    m = np.zeros_like(v)
    m[1:-1] = (v[2:] - v[:-2]) / (at[2:] - at[:-2])[:, None]
    i = np.clip(np.searchsorted(at, t, 'right') - 1, 0, len(at) - 2)
    h = (at[i + 1] - at[i])[:, None]
    u = np.clip((t - at[i])[:, None] / h, 0, 1)
    out = ((2 * u ** 3 - 3 * u ** 2 + 1) * v[i] + (u ** 3 - 2 * u ** 2 + u) * h * m[i] + (3 * u ** 2 - 2 * u ** 3) * v[i + 1] + (u ** 3 - u ** 2) * h * m[i + 1])
    return out[:, 0] if np.ndim(points[0][1]) == 0 else out


def lowest(s, bones):
    """height of the lowest point of these parts in every picture, over all people of this gender"""
    from cast import CAST
    from rig import CACHE, fold
    at = [ID[b] for b in bones]
    out = np.full(len(s), np.inf)
    m = mo.skin_of(s)
    for c in CAST:
        d = np.load(f'{CACHE}/npz/{c["source"]}.npz')
        if [str(b) for b in d['bones']] != s.rest.names or abs(d['rest_p'] - s.rest.P80).max() > 1e-3:
            continue
        w = np.zeros((len(d['pos']), len(BODY)))
        for i, b in enumerate(d['bones']):
            w[:, ID[fold(str(b))]] += d['weights'][:, i]
        keep = w[:, at].sum(1) > 0.8
        q = np.concatenate([d['pos'][keep], np.ones((keep.sum(), 1))], 1)
        for f in range(len(s)):
            out[f] = min(out[f], np.einsum('vb,bj,vj->v', w[keep], m[f, :len(BODY), 1], q).min())
    return out


def fall(rest, source):
    """1.2 seconds: struck from the front, the knees give way, onto the back. What was in the hand lies beside it."""
    n = round(1.2 * mo.FPS) + 1
    t = np.arange(n) / (n - 1) * 1.2
    still = loop(rest, source, 5)
    s = Seq(rest, np.repeat(still.r[:1], n, 0), np.repeat(still.root[:1], n, 0), np.repeat(still.spine[:1], n, 0))
    k = scale(s)
    first = s.places()[0]
    high = first[0, 1]
    s.root = keys(t, (0, (0, high, 0)), (0.22, (0, high - 0.065, -0.07)), (0.45, (0.01, 0.60 * k, -0.27)), (0.65, (0.02, 0.31 * k, -0.47)),
                  (0.8, (0.03, 0.145, -0.56)), (0.92, (0.03, 0.155, -0.585)), (1.05, (0.03, 0.132, -0.60)), (1.2, (0.03, 0.13, -0.60)))
    back_way = keys(t, (0, 0), (0.22, 8), (0.45, 28), (0.65, 52), (0.8, 72), (0.95, 87), (1.2, 90))
    s.turn('Pelvis', about(X, deg(-back_way)) @ about(Y, deg(keys(t, (0, 0), (0.6, 9), (1.2, 6)))))
    bend(s, lean=keys(t, (0, 0), (0.2, -16), (0.45, 4), (0.65, 20), (0.82, 16), (0.97, 0), (1.2, 0)))
    look(s, keys(t, (0, 0), (0.9, 0), (1.2, 24)), keys(t, (0, 0), (0.2, -12), (0.6, 28), (0.85, 30), (0.98, -5), (1.2, 0)))
    s.root[:, 1] += np.maximum(-lowest(s, TRUNK + ('Pelvis', 'Neck', 'Head')), 0)
    up = np.stack([np.zeros(n), np.sin(deg(back_way)), np.cos(deg(back_way))], 1)
    toes = keys(t, (0, 0), (0.35, 0), (0.7, 45), (1.0, 70), (1.2, 62))
    low = rest.P[ID['L Foot']][1]
    legs = {'L': (keys(t, (0, first[ID['L Foot']]), (0.3, (0.12, low, 0.03)), (0.55, (0.14, 0.13, 0.10)), (0.75, (0.17, 0.22, 0.17)), (0.92, (0.2, 0.12, 0.2)),
                       (1.05, (0.21, 0.108, 0.17)), (1.2, (0.21, 0.105, 0.16))), 0.15, -26),
            'R': (keys(t, (0, first[ID['R Foot']]), (0.3, (-0.12, low, 0.01)), (0.55, (-0.15, 0.12, 0.02)), (0.75, (-0.18, 0.14, 0.04)), (0.95, (-0.2, 0.09, 0.03)),
                       (1.2, (-0.2, 0.098, 0.02))), -0.9, 42)}
    w = smooth(t / 1.0)
    for side, (path, out, splay) in legs.items():
        q = about(Z, deg(splay) * w) @ about(X, deg(-toes))
        for b in ('Foot', 'Toe'):
            s.r[:, ID[f'{side} {b}']] = q @ rest.R[ID[f'{side} {b}']]
        reach(s, side, 'leg', path, up + np.outer(w, (out, 0, 0)))
    hands = {'L': (keys(t, (0, first[ID['L Hand']]), (0.2, (0.42, 1.12 * k, 0.22)), (0.45, (0.55, 0.98 * k, 0.05)), (0.65, (0.60, 0.66 * k, -0.30)),
                        (0.85, (0.62, 0.25, -0.78)), (0.97, (0.60, 0.065, -0.95)), (1.2, (0.60, 0.055, -0.96))), (0.5, -0.2, -1), (0.4, 0, -1)),
             'R': (keys(t, (0, first[ID['R Hand']]), (0.2, (-0.40, 1.2 * k, 0.24)), (0.45, (-0.55, 1.06 * k, 0.02)), (0.65, (-0.60, 0.75 * k, -0.45)),
                        (0.85, (-0.58, 0.3, -1.1)), (0.97, (-0.52, 0.065, -1.38)), (1.2, (-0.5, 0.055, -1.40))), (-0.5, -0.2, -1), (-0.4, 0, 1))}
    for side, (path, before, after) in hands.items():
        reach(s, side, 'arm', path, np.outer(1 - w, before) + np.outer(w, after))
        loose = s.r[:, ID[f'{side} Forearm']] @ rest.R[ID[f'{side} Forearm']].T @ rest.R[ID[f'{side} Hand']]
        # in the end the back of the hand lies flat on the ground
        p = s.places()
        f = unit((p[:, ID[f'{side} Hand']] - p[:, ID[f'{side} Forearm']]) * [1, 0.15, 1])
        h = rest.hand[side]['frame']
        flat = np.stack([f, np.cross(f, Y) if side == 'R' else np.cross(Y, f), np.broadcast_to(Y, f.shape)], -1)
        flat[:, :, 1] = unit(flat[:, :, 1])
        flat[:, :, 2] = np.cross(flat[:, :, 1], f) if side == 'R' else np.cross(f, flat[:, :, 1])
        s.r[:, ID[f'{side} Hand']] = mix(loose, flat @ h.T @ rest.R[ID[f'{side} Hand']], smooth((t - 0.6) / 0.35))
        fingers(s, side, 14)
    carry_frames(s, 0.0)
    # the thing in the hand flies a little and comes to rest flat on the ground: its x axis points up
    ready = about(Y, deg(72)) @ about(X, deg(10)) @ about(Z, deg(-32))
    flat = basis(np.array([-0.5, 0, -0.86]), Y, 'zx')
    s.hold['holdR'] = (mix(np.broadcast_to(ready, (n, 3, 3)), np.broadcast_to(flat, (n, 3, 3)), smooth(t / 0.85)),
                       keys(t, (0, np.multiply((-0.055, 1.285, 0.285), k)), (0.2, (-0.2, 1.2 * k, 0.28)), (0.45, (-0.42, 0.95 * k, 0.1)), (0.7, (-0.66, 0.42, -0.35)),
                            (0.85, (-0.76, 0.06, -0.62)), (0.95, (-0.78, 0.09, -0.69)), (1.05, (-0.78, 0.035, -0.72)), (1.2, (-0.78, 0.035, -0.72))))
    return s


# ------------------------------------------------------------------------------------------------ into the car

# the left front door of the sedan, seen from where he stands: to the left (the front of the car) and ahead (into it). That of the pickup differs by two centimetres
DOOR = dict(hinge=(1.385, 0.575), handle=1.055, high=0.90, open=(0.40, 0.85), shut=(2.20, 2.60), angle=65)


def door(t):
    """where the handle is at every second, and how far the door is open"""
    a = np.radians(DOOR['angle'] * (smooth((t - DOOR['open'][0]) / (DOOR['open'][1] - DOOR['open'][0])) - smooth((t - DOOR['shut'][0]) / (DOOR['shut'][1] - DOOR['shut'][0]))))
    (x, z), r = DOOR['hinge'], DOOR['handle']
    return np.stack([x - r * np.cos(a), np.full(len(t), DOOR['high']), z - 0.04 - r * np.sin(a)], 1), a


def enter_car(rest, source):
    """2.8 seconds: pulls the door open, steps in with the right foot, ducks, sits down, pulls the left foot in and the door shut.
    He stands at the handle and faces the car, whose side is half a metre ahead; the front of the car is on his left."""
    n = round(2.8 * mo.FPS) + 1
    t = np.arange(n) / mo.FPS
    o = mo.load(rest, source)
    # trunk and hips turn and bend as somebody really did who sat down on a chair beside him, only quicker
    s = mo.sample(o, np.clip(keys(t, (0, 0.5), (0.85, 0.9), (1.2, 1.45), (1.45, 1.85), (1.75, 2.3), (2.0, 2.9), (2.4, 3.6), (2.8, 3.9)) * o.fps, 0, len(o) - 1), False)
    high, sole, floor = rest.P[0][1], rest.P[ID['L Foot']][1], 0.25 + rest.P[ID['L Foot']][1]
    s.root = keys(t, (0, (0, high, 0)), (0.32, (0.05, high - 0.02, 0.11)), (0.72, (-0.08, high - 0.02, -0.05)), (0.9, (0, high - 0.03, 0)), (1.12, (0.2, high - 0.13, 0.16)), (1.3, (0.36, 0.64, 0.4)),
                  (1.5, (0.43, 0.54, 0.74)), (1.72, (0.42, 0.5, 0.98)), (1.95, (0.40, 0.49, 1.03)), (2.1, (0.40, 0.49, 1.03)), (2.8, (0.41, 0.49, 1.03)))
    side = s.since_rest('Pelvis') @ X
    side = unit(side * [1, 0, 1])
    lean = keys(t, (0, 0), (0.3, 15), (0.72, 0), (0.95, 14), (1.2, 58), (1.46, 50), (1.74, 18), (2.05, -6), (2.3, -10), (2.8, -20))
    for bone, part in (('Spine', 0.3), ('Spine1', 0.3), ('Spine2', 0.25), ('Neck', 0.25)):
        s.turn(bone, about(side, deg(lean * part)))
    # he leans out to the door that he pulls shut
    out = keys(t, (0, 0), (1.9, 0), (2.25, 15), (2.48, 7), (2.65, 0), (2.8, 0))
    for bone in ('Spine', 'Spine1', 'Spine2'):
        s.turn(bone, about(X, deg(-out / 3)))
    way = {'R': keys(t, (0, (-0.12, sole, 0.02)), (0.8, (-0.12, sole, 0.02)), (0.86, (-0.12, sole, 0.02)), (1.02, (0.06, 0.34, 0.12)), (1.2, (0.42, 0.52, 0.48)),
                     (1.38, (0.74, floor + 0.06, 0.86)), (1.52, (0.82, floor, 0.98)), (1.6, (0.82, floor, 0.98)), (2.8, (0.84, floor, 1.0))),
           'L': keys(t, (0, (0.1, sole, 0)), (0.5, (0.1, sole, 0)), (0.86, (0.1, sole, 0)), (0.92, (0.1, sole, 0)), (1.06, (0.32, sole + 0.07, 0.18)), (1.2, (0.5, sole, 0.33)), (1.26, (0.5, sole, 0.33)),
                     (1.86, (0.5, sole, 0.33)), (1.92, (0.5, sole, 0.33)), (2.06, (0.57, 0.44, 0.46)), (2.2, (0.76, 0.44, 0.74)), (2.34, (0.84, floor, 0.86)), (2.42, (0.84, floor, 0.86)), (2.8, (0.84, floor, 0.86)))}
    turned = {'R': keys(t, (0, -8), (0.86, -8), (1.2, 40), (1.5, 82), (2.8, 84)), 'L': keys(t, (0, 8), (0.92, 8), (1.2, 50), (1.9, 52), (2.25, 84), (2.8, 84))}
    for b, path in way.items():
        q = about(Y, deg(turned[b]))
        for bone in ('Foot', 'Toe'):
            s.r[:, ID[f'{b} {bone}']] = q @ rest.R[ID[f'{b} {bone}']]
        ahead = unit((s.since_rest('Pelvis') @ Z) * [1, 0, 1])
        reach(s, b, 'leg', path, ahead + np.outer(smooth((t - 1.0) / 0.3), (0, 0.9, 0)))
    # the left hand opens the door and lets go of it half way; from the seat it pulls the door shut. The right one goes to the wheel
    handle, a = door(t)
    x, z = DOOR['hinge']
    pull = np.stack([x - 0.62 * np.cos(a) + 0.06 * np.sin(a), np.full(n, 0.84), z - 0.62 * np.sin(a) + 0.06 * np.cos(a)], 1)
    wheel = np.broadcast_to((0.82, 0.94, 1.04), (n, 3))
    loose = {b: fist(s, b) for b in 'LR'}
    for b, w, at, v in (('L', smooth((t - 0.04) / 0.26) * (1 - smooth((t - 0.58) / 0.16)), handle, smooth((t - 2.06) / 0.28) * (1 - smooth((t - 2.56) / 0.2))), ('R', smooth((t - 0.98) / 0.36), wheel, 0 * t)):
        m = np.maximum(w, v)[:, None]
        goal = loose[b] * (1 - m) + np.where(v[:, None] > w[:, None], pull, at) * m
        own = s.r[:, ID[f'{b} Hand']] @ rest.hand[b]['local']
        to = unit(goal - s.places()[:, ID[f'{b} UpperArm']])
        grip(s, b, goal, unit(own[:, :, 0] * (1 - m) + to * m), unit(own[:, :, 1] * (1 - m) + np.array([0.0, 1, 0]) * m), unit(np.array([0.5 if b == 'L' else -0.5, -1, -0.2])), close=55)
        s.off = {**getattr(s, 'off', {}), b: np.linalg.norm(fist(s, b) - goal, axis=1)}
    return carry_frames(s, 0.0)


# ------------------------------------------------------------------------------------------------ the clips


def build(rest, gender):
    src, at = SOURCES[gender], FROM[gender]
    walk = gait(rest, src['walk'], *WALK)
    run = gait(rest, src['run'], *RUN)
    stand = stance(loop(rest, src['idle'], 5), **RIGHT_LEG)
    waits = stance(loop(rest, src['idle2'], 6), **LEFT_LEG)
    pocket(waits, 'L')
    talk, phone = stance(loop(rest, src['talk'], 7, at['talk']), **LEFT_LEG), stance(loop(rest, src['phone'], 5), **RIGHT_LEG)
    pocket(phone, 'L')
    out = {
        'idle': carry_frames(clasped(stand.copy())),
        'idle2': carry_frames(waits),
        'walk': carry_frames(walk.copy()),
        'walk2': carry_frames(gait(rest, src['walk2'], *STROLL)),
        'run': carry_frames(run.copy()),
        'talk': carry_frames(talk),
        'phone': carry_frames(phone),
        'sit': carry_frames(loop(rest, src['sit'], 5)),
    }

    # the weight goes from one leg to the other and back
    s = loop(rest, src['shift'], 10)
    t = np.arange(len(s)) / mo.FPS
    stance(s, 2 * (smooth((t - 3.9) / 1.1) - smooth((t - 8.9) / 1.1)) - 1, **BOTH)
    on_hip(s, 'L')
    out['idleShift'] = carry_frames(s)

    s = stance(loop(rest, src['pockets'], 7), **dict(BOTH, w=-0.6))
    for side in 'LR':
        pocket(s, side)
    out['idlePockets'] = carry_frames(s)

    out['idleFolded'] = carry_frames(folded(stance(loop(rest, src['folded'], 6), **LEFT_LEG)))
    out['talkHands'] = carry_frames(stance(loop(rest, src['hands'], 7, at['hands']), **RIGHT_LEG))

    s = borrow_arms(stance(loop(rest, src['listen'], 7), **LEFT_LEG), src['thinking'], *at['thinking'])
    nod(s, (1.2, 12), (1.65, 8), (4.6, 11))
    out['listen'] = carry_frames(s)

    # the upper back is round, the eyes are on the ground
    s = gait(rest, src['old'], *OLD)
    calm(s, ARMS, 0.6)
    for bone, angle in (('Spine1', 3), ('Spine2', 9 if gender == 'm' else 5), ('Neck', 5), ('Head', -4)):
        s.turn(bone, about(X, deg(angle)))
    out['walkOld'] = carry_frames(s)

    s = gait(rest, src['hurry'], *HURRY)
    bend(s, lean=5)
    out['hurry'] = carry_frames(s)
    if gender == 'm':
        sprint = gait(rest, src['sprint'], *SPRINT)
        out['sprint'] = carry_frames(sprint.copy())
        out['sprintRifle'] = trail(sprint)
        out['walkCoat'], out['walkLeg'] = under_coat(walk.copy()), along_leg(walk.copy())
        out['enterCar'] = enter_car(rest, src['sitdown'])

    s = walk.copy()
    calm(s, TRUNK, 0.45)
    bend(s, lean=4)
    out['walkRifle'] = low_ready(s)

    s = run.copy()
    calm(s, TRUNK, 0.4)
    bend(s, lean=5)
    out['runRifle'] = low_ready(s, pitch=-5, high=1.27)

    s = stance(loop(rest, src['idle'], 6), **dict(BOTH, w=-0.5))
    calm(s, ('L Clavicle', 'R Clavicle'), 0.3)
    if gender == 'm':
        hidden = s.copy()
        pocket(hidden, 'L')
        out['idleCoat'], out['idleLeg'] = under_coat(hidden.copy()), along_leg(hidden)
        out['openBag'] = open_bag(mo.sample(s, np.arange(4 * mo.FPS + 1.0), True))
        out['peekLeft'], out['peekRight'] = around_corner(rest, src['idle'], 1), around_corner(rest, src['idle'], -1)
    scan = 34 * wave(len(s)) + 14 * wave(len(s), 2, 0.2)
    bend(s, lean=2, yaw=0.22 * scan)
    face(s, scan, 9)
    out['idleRifle'] = low_ready(s, pitch=-14, high=1.275)

    out['aimRifle'] = aim(rest, src['idle'])
    out['standBed'] = in_bed(rest, src['idle'])
    out['leanWindow'] = at_window(rest, src['idle'])
    out['fall'] = fall(rest, src['idle'])
    out['lie'] = motion_end(out['fall'])

    out['waitWall'] = at_wall(rest, src['idle2'])

    for name, base in (('walkShoulder', walk), ('idleShoulder', stand)):
        s = base.copy()
        calm(s, TRUNK, 0.6)
        out[name] = on_shoulder(s)
    for name, base in (('walkUmbrella', walk), ('idleUmbrella', stand)):
        s = base.copy()
        calm(s, TRUNK, 0.7)
        out[name] = under_umbrella(s)
    out['carry'] = loaded(walk.copy(), 0.7)
    out['idleCarry'] = loaded(stand.copy())
    return out


def motion_end(s):
    return mo.sample(s, np.array([len(s) - 1.0]), False)
