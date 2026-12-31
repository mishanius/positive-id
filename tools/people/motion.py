"""Tools for movements: load, cut into loops, change the speed, reach with arms and legs, grip things."""
import numpy as np

from rig import BODY, CACHE, HOLD, ID, PARENT, SOURCE, about, basis, below, unit

# pictures a second while the movements are made; moves.py keeps only the moments that are needed
FPS = 60


def quat(r):
    """rotation matrices -> quaternions x, y, z, w"""
    m = np.asarray(r)
    t = np.stack([1 + m[..., 0, 0] - m[..., 1, 1] - m[..., 2, 2], 1 - m[..., 0, 0] + m[..., 1, 1] - m[..., 2, 2],
                  1 - m[..., 0, 0] - m[..., 1, 1] + m[..., 2, 2], 1 + m[..., 0, 0] + m[..., 1, 1] + m[..., 2, 2]], -1)
    k = t.argmax(-1)
    a, b, c = m[..., 2, 1] - m[..., 1, 2], m[..., 0, 2] - m[..., 2, 0], m[..., 1, 0] - m[..., 0, 1]
    d, e, f = m[..., 0, 1] + m[..., 1, 0], m[..., 0, 2] + m[..., 2, 0], m[..., 1, 2] + m[..., 2, 1]
    c4 = np.stack([np.stack([t[..., 0], d, e, a], -1), np.stack([d, t[..., 1], f, b], -1),
                   np.stack([e, f, t[..., 2], c], -1), np.stack([a, b, c, t[..., 3]], -1)], -2)
    return unit(np.take_along_axis(c4, k[..., None, None], -2)[..., 0, :])


def matrix(q):
    x, y, z, w = np.moveaxis(unit(q), -1, 0)
    return np.stack([np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], -1),
                     np.stack([2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], -1),
                     np.stack([2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)], -1)], -2)


def mix(a, b, w):
    """between two sets of rotations, the short way"""
    p, q = quat(a), quat(b)
    q = np.where((p * q).sum(-1, keepdims=True) < 0, -q, q)
    w = np.asarray(w, float).reshape(np.shape(w) + (1,) * (p.ndim - np.ndim(w)))
    return matrix(p * (1 - w) + q * w)


def smooth(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


class Seq:
    """A movement: rotation of every bone, place of the pelvis, and the foot of the spine inside the pelvis."""

    def __init__(self, rest, r, root, spine, speed=0.0):
        self.rest, self.r, self.root, self.spine, self.speed = rest, np.array(r, float), np.array(root, float), np.array(spine, float), speed
        self.hold = {}

    def __len__(self):
        return len(self.r)

    def copy(self):
        s = Seq(self.rest, self.r, self.root, self.spine, self.speed)
        s.hold = {k: (a.copy(), b.copy()) for k, (a, b) in self.hold.items()}
        return s

    def places(self):
        p = np.empty((len(self), len(BODY), 3))
        for i, b in enumerate(BODY):
            if b == 'Pelvis':
                p[:, i] = self.root
            else:
                j = ID[PARENT[b]]
                off = self.spine if b == 'Spine' else self.rest.offset[i]
                p[:, i] = p[:, j] + np.einsum('tij,...j->ti', self.r[:, j], off) if np.ndim(off) == 1 else p[:, j] + np.einsum('tij,tj->ti', self.r[:, j], off)
        return p

    def turn(self, bone, q):
        """turns a bone and everything on it by a world rotation"""
        for b in below(bone):
            self.r[:, ID[b]] = q @ self.r[:, ID[b]]

    def since_rest(self, bone):
        """how the bone has turned since the rest pose"""
        return self.r[:, ID[bone]] @ self.rest.R[ID[bone]].T

    def point(self, bone, at):
        """where a point of the rest pose is when it moves with this bone"""
        i = ID[bone]
        return self.places()[:, i] + np.einsum('tij,j->ti', self.since_rest(bone), np.asarray(at, float) - self.rest.P[i])


def load(rest, name):
    d = np.load(f'{CACHE}/npz/{name}.npz')
    names = [str(b) for b in d['bones']]
    at = [names.index(SOURCE[b]) for b in BODY]
    r, p = d['r'][:, at].astype(float), d['p'][:, at].astype(float)
    spine = np.einsum('tji,tj->ti', r[:, 0], p[:, 1] - p[:, 0])
    s = Seq(rest, r, p[:, 0], spine)
    s.fps = float(d['fps'])
    return s


def sample(s, at, wrap):
    """the movement at fractional pictures"""
    n = len(s)
    a = np.floor(at).astype(int)
    w = at - a
    b = a + 1
    a, b = (a % n, b % n) if wrap else (np.clip(a, 0, n - 1), np.clip(b, 0, n - 1))
    out = Seq(s.rest, mix(s.r[a], s.r[b], w), s.root[a] * (1 - w[:, None]) + s.root[b] * w[:, None],
              s.spine[a] * (1 - w[:, None]) + s.spine[b] * w[:, None], s.speed)
    for k, (r, p) in s.hold.items():
        out.hold[k] = (mix(r[a], r[b], w), p[a] * (1 - w[:, None]) + p[b] * w[:, None])
    return out


def gait(rest, name, seconds, speed):
    """One full cycle on the spot, exactly so many seconds long. The steps are stretched so that a foot on the ground
    moves back at exactly `speed`: then the feet of a person who moves at that speed stand still."""
    frames = round(seconds * FPS)
    s = load(rest, name)
    n = len(s) - 1
    way = (s.root[-1] - s.root[0]) * [1, 0, 1]
    s.root = s.root - way * (np.arange(n + 1) / n)[:, None]
    s.root[:, [0, 2]] -= s.root[:n, [0, 2]].mean(0)
    s.r, s.root, s.spine = s.r[:n], s.root[:n], s.spine[:n]
    s = sample(s, np.arange(frames) * n / frames, True)
    s.speed = speed
    k = speed * frames / FPS / np.linalg.norm(way)
    p = s.places()
    for side in 'LR':
        a = p[:, ID[f'{side} Foot']].copy()
        a[:, 2] *= k
        reach(s, side, 'leg', a)
    s.stretch = k
    # the leg does not reach every corrected place at once: the second round takes the rest
    return stand_still(stand_still(s))


def loop(rest, name, seconds, start=None, blend=0.9):
    """The piece of a long recording whose end fits its beginning best, closed without a jump."""
    frames, blend = round(seconds * FPS), round(blend * FPS)
    s = load(rest, name)
    long = int(round(frames * s.fps / FPS))
    b = int(round(blend * s.fps / FPS))
    p = s.places()
    if start is None:
        best = 1e9
        for i in range(b, len(s) - long - 1, 2):
            e = np.abs(p[i] - p[i + long]).max() + 3 * np.abs((p[i + 1] - p[i]) - (p[i + long + 1] - p[i + long])).max()
            if e < best:
                best, start = e, i
    t = np.arange(frames) * s.fps / FPS
    a = sample(s, start + t, False)
    c = sample(s, start + t - long, False)
    w = smooth((np.arange(frames) - (frames - blend)) / blend)
    a.r = mix(a.r, c.r, w)
    a.root = a.root * (1 - w[:, None]) + c.root * w[:, None]
    a.spine = a.spine * (1 - w[:, None]) + c.spine * w[:, None]
    a.root[:, [0, 2]] -= a.root[:, [0, 2]].mean(0)
    return a


def stand_still(s, near=0.012, off=0.036):
    """Locks the feet of a gait: while a part of the sole carries weight, it keeps its place on the ground (as seen in the
    world, where the body moves at s.speed) and lies on it. In the air the correction melts away."""
    n = len(s)
    p = s.places()
    ahead = np.outer(np.arange(n + 1) * s.speed / FPS, [0, 0, 1])
    for side in 'LR':
        fo, to = ID[f'{side} Foot'], ID[f'{side} Toe']
        ankle, joint = s.rest.P[fo], s.rest.P[to]
        # four points of the sole: back edge of the heel, heel, ball, tip
        points = []
        for bone, at, z in ((fo, ankle, -0.072), (fo, ankle, -0.035), (to, joint, 0.0), (to, joint, 0.07)):
            q = np.array([at[0], 0.0, at[2] + z])
            points.append(p[:, bone] + np.einsum('tij,j->ti', s.r[:, bone] @ s.rest.R[bone].T, q - at))
        points = np.stack(points, 1)
        points = np.concatenate([points, points[:1]]) + ahead[:, None]
        high = points[..., 1] - points[..., 1].min()
        speed = np.linalg.norm(np.diff(points[..., [0, 2]], axis=0), axis=2) * FPS
        # low and slow is loaded; a toe that swings through just over the ground is not
        load = smooth((off - high) / (off - near))
        both = np.minimum(load[:-1], load[1:]) * smooth((0.9 - speed) / 0.5)
        total = both.sum(1)
        step = ((points[1:] - points[:-1]) * both[..., None]).sum(1) / np.maximum(total, 1e-6)[:, None] * smooth(total / 0.25)[:, None]
        step[:, 1] = 0
        weight = np.maximum(both.max(1), np.roll(both.max(1), 1))
        # begin in the middle of the air, where nothing is loaded
        air = int(np.argmin(np.convolve(np.tile(weight, 3), np.ones(FPS // 4 | 1), 'same')[n:2 * n]))
        order = (air + np.arange(n)) % n
        path = -np.concatenate([np.zeros((1, 3)), np.cumsum(step[order], 0)])[:n]
        w = weight[order]
        path -= (path * w[:, None]).sum(0) / w.sum()
        path[:, 1] = -points[:-1, :, 1].min(1)[order]
        held = np.nonzero(w > 0.4)[0]
        first, last, t = held[0], held[-1], np.arange(n)
        path[:first] = path[first] * smooth((t[:first] + 1) / (first + 1))[:, None]
        path[last + 1:] = path[last] * smooth((n - t[last + 1:]) / (n - last))[:, None]
        # and in the air the shoe clears the ground by a finger's breadth, as in real walking
        path[:, 1] = np.maximum(path[:, 1], np.where(w > 0.4, 0, 0.017) - points[:-1, :, 1].min(1)[order])
        shift = np.empty_like(path)
        shift[order] = path
        reach(s, side, 'leg', p[:, fo] + shift)
    return s


CHAIN = {'leg': ('Thigh', 'Calf', 'Foot'), 'arm': ('UpperArm', 'Forearm', 'Hand')}


def reach(s, side, limb, target, pole=None):
    """Two-bone reach: moves ankle or wrist to `target` [t, 3]. The end keeps its own rotation. `pole` is the
    direction the knee or elbow points to; without it the limb stays in the plane it is in.
    Knees and elbows of the library are hinges about the bone's own z, and the bone lies along its own x."""
    a, b, c = (ID[f'{side} {x}'] for x in CHAIN[limb])
    A = s.places()[:, a]
    d = np.asarray(target, float) - A
    l1, l2 = np.linalg.norm(s.rest.offset[b]), np.linalg.norm(s.rest.offset[c])
    far = np.linalg.norm(d, axis=1)
    s.short = max(getattr(s, 'short', 0), float((far - (l1 + l2) * 0.9995).max()))
    dist = np.clip(far, abs(l1 - l2) * 1.01, (l1 + l2) * 0.9995)
    x = d / far[:, None]
    if pole is None:
        n = -s.r[:, a, :, 2]
        n = unit(n - (n * x).sum(1, keepdims=True) * x)
        y = np.cross(x, n)
    else:
        y = np.broadcast_to(np.asarray(pole, float), A.shape)
        y = unit(y - (y * x).sum(1, keepdims=True) * x)
        n = np.cross(y, x)
    along = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist)
    out = np.sqrt(np.maximum(l1 * l1 - along * along, 0))
    elbow = x * along[:, None] + y * out[:, None]
    for i, way in ((a, elbow), (b, x * dist[:, None] - elbow)):
        s.r[:, i] = basis(way, -n, 'xz')


def lean_in(s, side, target, most=20.0):
    """the shoulder comes towards a place that the arm alone does not reach"""
    p = s.places()
    a, b = p[:, ID[f'{side} Clavicle']], p[:, ID[f'{side} UpperArm']]
    arm = sum(np.linalg.norm(s.rest.offset[ID[f'{side} {x}']]) for x in ('Forearm', 'Hand'))
    far = np.linalg.norm(target - b, axis=1)
    angle = np.radians(most) * smooth((far - 0.93 * arm) / (0.12 * arm))
    axis = np.cross(b - a, target - a)
    s.turn(f'{side} Clavicle', about(axis, angle))


def grip(s, side, at, f, k, pole, close=78, give=0.55):
    """Closes the hand round a bar through `at`. f: from the wrist to the knuckles, k: along the bar, from the little
    finger to the index finger."""
    n = len(s)
    h = s.rest.hand[side]
    f, k, at = (np.broadcast_to(np.asarray(v, float), (n, 3)) for v in (f, k, at))
    m = basis(k, f, 'yx')  # columns f, k, and f x k
    if side == 'R':
        m = m * np.array([1, 1, -1.0])
    own = h['frame']
    hand = m @ own.T @ s.rest.R[ID[f'{side} Hand']]
    wrist = at - np.einsum('tij,j->ti', m, h['fist'])
    lean_in(s, side, wrist)
    reach(s, side, 'arm', wrist, pole)
    # the lower arm takes over a part of the turn of the hand, as the two bones in it do
    fo, ha = ID[f'{side} Forearm'], ID[f'{side} Hand']
    free = s.r[:, fo] @ s.rest.R[fo].T @ s.rest.R[ha]
    axis = unit(np.einsum('tij,j->ti', s.r[:, fo], s.rest.offset[ha]))
    q = quat(hand @ np.swapaxes(free, 1, 2))
    twist = 2 * np.arctan2((q[:, :3] * axis).sum(1), q[:, 3])
    twist = (twist + np.pi) % (2 * np.pi) - np.pi
    s.r[:, fo] = about(axis, twist * give) @ s.r[:, fo]
    s.r[:, ha] = hand
    fingers(s, side, close)


def fingers(s, side, close):
    fi, ha = ID[f'{side} Fingers'], ID[f'{side} Hand']
    r0 = s.rest.R[ha].T @ about(s.rest.flex_axis(side), np.radians(float(close))) @ s.rest.R[fi]
    s.r[:, fi] = s.r[:, ha] @ r0


def fist(s, side):
    """middle of the closed hand"""
    h = s.rest.hand[side]
    i = ID[f'{side} Hand']
    return s.places()[:, i] + np.einsum('tij,j->ti', s.r[:, i] @ h['local'], h['fist'])


def skin_of(s):
    """the matrices of the body alone, before anything is in the hands"""
    p = s.places()
    out = np.zeros((len(s), len(BODY) + len(HOLD), 3, 4))
    for i in range(len(BODY)):
        q = s.r[:, i] @ s.rest.R[i].T
        out[:, i, :, :3] = q
        out[:, i, :, 3] = p[:, i] - q @ s.rest.P[i]
    return out


def skin(s):
    """what the game reads: for every picture and bone the top three rows of the matrix from rest pose to posed body"""
    out = skin_of(s)
    for i, b in enumerate(HOLD):
        out[:, len(BODY) + i, :, :3], out[:, len(BODY) + i, :, 3] = s.hold[b]
    return out
