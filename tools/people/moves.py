"""From the movements to people.bin, as small as they can be without anybody seeing it.

One bone in one moment is 64 bits:
    x  the turn since the rest pose, as a quaternion: which of the four numbers is the largest (2 bits), the other three (10 bits each)
    y  the place of the joint: x (10 bits), y and z (11 bits each), in the box PLACE
The game reads two moments and goes from one to the other in a straight line. So a slow movement needs few of them and a fast one
many: `keys` keeps only the moments without which some point of a body would be further off than it may be.
"""
import numpy as np

import motion as mo
from rig import BODY, CACHE, HOLD, ID, fold

# metres a point may be off: a still one hardly, a fast one more. A foot in full swing crosses 13 cm from one shown picture to the
# next; a foot on the ground has no speed over the ground, so it stays exact
STILL, PER_SPEED = 0.0025, 0.0035
LONGEST = 0.8  # seconds between two moments
# who stands has slow feet and soft movements: a little further off is still only a pixel at the closest zoom. In a fast step it would show
SOFT = {'idle2': 1.7, 'phone': 1.7, 'talk': 1.4, 'talkHands': 1.15, 'listen': 1.6, 'idleShift': 1.7, 'idlePockets': 1.7, 'idleFolded': 1.7, 'enterCar': 1.6, 'openBag': 1.7, 'peekLeft': 1.5, 'peekRight': 1.5, 'waitWall': 1.5, 'hurry': 0.8, 'walk': 0.9, 'run': 0.7}
# movements over the same recorded legs keep the same moments: then the legs are stored once when the file is packed
GROUPS = [['walk', 'carry', 'walkShoulder', 'walkUmbrella', 'walkRifle', 'walkCoat', 'walkLeg'], ['run', 'runRifle'], ['sprint', 'sprintRifle'],
          ['idle', 'idleCarry', 'idleShoulder', 'idleUmbrella'], ['idleRifle', 'idleCoat', 'idleLeg']]
PLACE = np.array([[-0.9, -0.9, -1.75], [2.1, 3.0, 3.15]])  # lowest corner and size of the box, metres
STEPS = np.array([1023, 2047, 2047])
ONCE = ('fall', 'enterCar', 'openBag')  # these have an end


def joints(rest):
    """the points about which the bones turn, in the rest pose; carried things have their own origin"""
    return np.concatenate([rest.P, np.zeros((len(HOLD), 3))])


def moments(s):
    """turn since the rest pose and place of every joint, for every picture"""
    r = np.stack([s.r[:, i] @ s.rest.R[i].T for i in range(len(BODY))] + [s.hold[b][0] for b in HOLD], 1)
    p = np.concatenate([s.places(), np.stack([s.hold[b][1] for b in HOLD], 1)], 1)
    return mo.quat(r), p


def feelers(rest, people):
    """for every bone the outermost points of all bodies on it, measured from its joint: there an error is largest"""
    j = joints(rest)
    ways = np.array([(x, y, z) for x in (-1, 0, 1) for y in (-1, 0, 1) for z in (-1, 0, 1) if x or y or z], float)
    out = np.zeros((len(j), len(ways), 3))
    for name in people:
        d = np.load(f'{CACHE}/npz/{name}.npz')
        w = np.zeros((len(d['pos']), len(BODY)))
        for i, b in enumerate(d['bones']):
            w[:, ID[fold(str(b))]] += d['weights'][:, i]
        for b in range(len(BODY)):
            q = d['pos'][w[:, b] > 0.5] - j[b]
            if len(q):
                far = q[(q @ ways.T).argmax(0)]
                better = (far * ways).sum(1) > (out[b] * ways).sum(1)
                out[b][better] = far[better]
    # a rifle reaches 57 cm ahead of its grip and 33 behind it, an umbrella 90 up
    out[len(BODY):] = ways * [0.12, 0.45, 0.55]
    out[ID['holdBack']] = ways * [0.2, 0.5, 0.15]
    return out


def between(q, p, i, j, u):
    """what the game makes of the moments i and j at the shares u of the way"""
    a, b = q[i], q[j]
    b = np.where((a * b).sum(-1, keepdims=True) < 0, -b, b)
    u = np.asarray(u)[:, None, None]
    m = a * (1 - u) + b * u
    return m / np.linalg.norm(m, axis=-1, keepdims=True), p[i] * (1 - u) + p[j] * u


def points(q, p, feel):
    """where the feelers are: [moment, bone, feeler, 3]"""
    v, w = q[..., None, :3], q[..., None, 3:]
    return feel + 2 * np.cross(v, np.cross(v, feel) + w * feel) + p[..., None, :]


def allowed(q, p, feel, speed, loop):
    """metres each feeler may be off in each picture"""
    t = points(q, p, feel)
    v = (np.roll(t, -1, 0) - np.roll(t, 1, 0)) * mo.FPS / 2 if loop else np.gradient(t, axis=0) * mo.FPS
    if len(t) > 1:
        v = v + [0, 0, speed]
    return STILL + PER_SPEED * np.linalg.norm(v, axis=-1)


def keys(takes, loop, soft=1.0):
    """takes: (turns, places, feelers, speed) of every movement that shares its moments. The kept pictures, the first is 0."""
    n = len(takes[0][0])
    if n == 1:
        return [0]
    end = n if loop else n - 1
    longest = round(LONGEST * mo.FPS)
    truth = [points(q, p, f) for q, p, f, _ in takes]
    may = [allowed(*t, loop) * soft for t in takes]

    def fits(i, j):
        u = np.arange(1, j - i) / (j - i)
        for (q, p, f, _), t, m in zip(takes, truth, may):
            got = points(*between(q, p, i, j % n, u), f)
            if (np.linalg.norm(got - t[i + 1:j], axis=-1) > m[i + 1:j]).any():
                return False
        return True

    out = [0]
    while out[-1] < end:
        i = out[-1]
        good, bad = i + 1, min(i + longest, end) + 1
        step = 2
        while i + step < bad and fits(i, i + step):
            good, step = i + step, step * 2
        bad = min(bad, i + step)
        while bad - good > 1:
            m = (good + bad) // 2
            good, bad = (m, bad) if fits(i, m) else (good, m)
        out.append(good)
    return out[:-1] if loop else out


def pack(q, p):
    """[moment, bone] -> two whole numbers of 32 bits each"""
    big = np.abs(q).argmax(-1)
    q = q * np.sign(np.take_along_axis(q, big[..., None], -1))
    rest = np.stack([q[..., k] for k in range(4)], -1)
    three = np.array([[1, 2, 3], [0, 2, 3], [0, 1, 3], [0, 1, 2]])[big]
    c = np.round((np.take_along_axis(rest, three, -1) * np.sqrt(0.5) + 0.5) * 1023).astype(np.uint32)
    e = np.round((p - PLACE[0]) / PLACE[1] * STEPS)
    assert e.min() >= 0 and (e <= STEPS).all(), 'a joint leaves the box'
    e = e.astype(np.uint32)
    return np.stack([big.astype(np.uint32) << 30 | c[..., 0] << 20 | c[..., 1] << 10 | c[..., 2], e[..., 0] << 22 | e[..., 1] << 11 | e[..., 2]], -1)


def unpack(a):
    """the same back, as the game does it"""
    x, y = a[..., 0].astype(np.int64), a[..., 1].astype(np.int64)
    c = (np.stack([x >> 20 & 1023, x >> 10 & 1023, x & 1023], -1) / 1023 - 0.5) * np.sqrt(2)
    d = np.sqrt(np.maximum(1 - (c * c).sum(-1), 0))
    big, q = x >> 30, np.empty(c.shape[:-1] + (4,))
    three = np.array([[1, 2, 3], [0, 2, 3], [0, 1, 3], [0, 1, 2]])[big]
    np.put_along_axis(q, three, c, -1)
    np.put_along_axis(q, big[..., None], d[..., None], -1)
    return q, np.stack([y >> 22, y >> 11 & 2047, y & 2047], -1) / STEPS * PLACE[1] + PLACE[0]


def cast(gender):
    from cast import CAST
    return [c for c in CAST if c['gender'] == gender]


def write(path, takes, men_only):
    """takes: gender -> name -> Seq. Movements in `men_only` are left out for women, who never play them. Returns what the game has to
    know about each: for women and for men the first row and the kept pictures, and how long it is."""
    names, index, rows, at = list(takes['m']), {}, [], 0
    feel = {g: feelers(next(iter(made.values())).rest, [c['source'] for c in cast(g)]) for g, made in takes.items()}
    for group in GROUPS + [[k] for k in names if not any(k in g for g in GROUPS)]:
        loop = group[0] not in ONCE
        for k in group:
            s = takes['m'][k]
            index[k] = dict(frames=len(s) - (0 if loop else 1), loop=loop, speed=s.speed, keys={}, rows={})
        for g, made in takes.items():
            played = [k for k in group if g == 'm' or k not in men_only]
            truth = {k: moments(made[k]) for k in played}
            kept = keys([(*truth[k], feel[g], made[k].speed) for k in played], loop, SOFT.get(group[0], 1.0)) if played else []
            for k in played:
                q, p = truth[k]
                index[k]['keys'][g], index[k]['rows'][g] = kept, at
                rows.append(pack(q[kept], p[kept]))
                at += len(kept)
    a = np.concatenate(rows).astype('<u4')
    assert len(a) <= 4096, 'too many rows for a texture'
    with open(path + '.part', 'wb') as f:
        f.write(a.tobytes())
    return index, len(a)
