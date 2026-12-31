"""All bodies in one table, cut into triangle strips of one fixed length.

Every strip has the same pattern of corners, so one instanced call can draw any mixture of people and levels: an instance is a
strip number and a person. One corner is four whole numbers of 32 bits:
    x  place x, y            y  place z, direction of the surface (8 + 8 bits)
    z  uv                    w  three bones (5 bits each) and the first two weights (8 bits each)
Carried things follow the bodies in the same table; there z is colour and tint, w is roughness, metal and the hand.
"""
import numpy as np

LENGTH = 64
SPAN = 2.5  # metres that the 16 bits of a place cover; they begin at -1.25, for the height of a body at -0.25


def strip(index):
    """one long strip of corners for a mesh; jumps are made of triangles without area"""
    tri = np.asarray(index).reshape(-1, 3).tolist()
    edge = {}
    for t, (a, b, c) in enumerate(tri):
        edge.setdefault((a, b), []).append((t, c))
        edge.setdefault((b, c), []).append((t, a))
        edge.setdefault((c, a), []).append((t, b))
    used = [False] * len(tri)

    def across(p, q, odd, taken):
        for t, r in edge.get((q, p) if odd else (p, q), ()):
            if not used[t] and t not in taken:
                return t, r
        return None

    def run(t, turn):
        a, b, c = (tri[t] * 2)[turn:turn + 3]
        s, taken = [a, b, c], {t}
        while True:
            i = len(s) - 2
            n = across(s[i], s[i + 1], i & 1, taken)
            if n is None:
                return s, taken
            t, r = n
            taken.add(t)
            if across(s[i + 1], r, (i + 1) & 1, taken) is None and across(s[i], r, i & 1, taken) is not None:
                s.append(s[i])  # turn the corner the other way round
            s.append(r)

    def free(t):
        a, b, c = tri[t]
        return sum(1 for e in ((b, a), (c, b), (a, c)) for n, _ in edge.get(e, ()) if not used[n])

    out = []
    left = list(range(len(tri)))
    last = ()
    while left:
        # go on beside the end of the last strip if there is something, or else at a triangle with few neighbours
        near = [t for t in last if not used[t]]
        s, taken = max((run(min(near or left[:400], key=free), k) for k in range(3)), key=lambda r: len(r[1]) - 0.2 * len(r[0]))
        for n in taken:
            used[n] = True
        left = [t for t in left if not used[t]]
        if out:
            out += [out[-1], s[0]]
            if len(out) & 1:
                out.append(s[0])
        out += s
        last = [n for e in ((s[-1], s[-2]), (s[-2], s[-1])) for n, _ in edge.get(e, ())]
    return np.array(out)


def pieces(order):
    """cut into strips of LENGTH corners; each begins with the last two of the one before"""
    step = LENGTH - 2
    n = max(int(np.ceil((len(order) - 2) / step)), 1)
    order = np.concatenate([order, np.repeat(order[-1:], n * step + 2 - len(order))])
    return np.stack([order[i * step:i * step + LENGTH] for i in range(n)])


def corners_of(pieces_):
    """the triangles of the strips again, with their right way round: for the check"""
    a, b, c = pieces_[:, :-2], pieces_[:, 1:-1], pieces_[:, 2:]
    odd = np.arange(LENGTH - 2) % 2 == 1
    t = np.stack([np.where(odd, b, a), np.where(odd, a, b), c], -1).reshape(-1, 3)
    return t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]


def coarse(v, bits, full):
    """whole numbers of `full` bits that use only the upper `bits`: nobody sees the rest, and zeros pack to nothing"""
    s = 1 << (full - bits)
    return np.minimum(np.round(np.asarray(v, float) / s), (1 << bits) - 1).astype(np.uint32) * s


def octahedral(n):
    n = np.where(np.abs(n).sum(1, keepdims=True) > 1e-6, n, [0.0, 1.0, 0.0])
    n = n / np.abs(n).sum(1, keepdims=True)
    flip = (1 - np.abs(n[:, [1, 0]])) * np.where(n[:, :2] >= 0, 1, -1)
    e = np.where(n[:, 2:] < 0, flip, n[:, :2])
    return np.round((e * 0.5 + 0.5) * 255).astype(np.uint32)


def table(pos, normal, z, w, floor):
    q = np.round((pos - [-1.25, floor, -1.25]) / SPAN * 65535)
    assert q.min() >= 0 and q.max() <= 65535, 'larger than the table allows'
    q, e = coarse(q, 12, 16), coarse(octahedral(normal), 6, 8)  # 0.6 mm, 3 degrees
    return np.stack([q[:, 0] | q[:, 1] << 16, q[:, 2] | e[:, 0] << 16 | e[:, 1] << 24, z.astype(np.uint32), w.astype(np.uint32)], 1)


def skinned(m, bones):
    """a level of a person; far away one or two bones are enough"""
    j, w = m['joints'].astype(np.uint32)[:, :3], m['weights'].astype(float)[:, :3]
    w[:, bones:] = 0
    w /= w.sum(1, keepdims=True)
    # shares of 31 that add up exactly: a body whose shares do not would swell
    n = np.floor(w * 31 + 1e-9)
    order = np.argsort(-(w * 31 - n), axis=1)
    for k in range(3):
        n[np.arange(len(n)), order[:, k]] += k < 31 - np.floor(w * 31 + 1e-9).sum(1)
    assert (n.sum(1) == 31).all()
    q = np.round(n * 255 / 31).astype(np.uint32)
    uv = coarse(np.clip(m['uv'], 0, 1) * 65535, 12, 16)
    return table(m['pos'], m['normal'], uv[:, 0] | uv[:, 1] << 16, j[:, 0] | j[:, 1] << 5 | j[:, 2] << 10 | q[:, 0] << 15 | q[:, 1] << 23, -0.25)


def painted(m):
    """a carried thing: colour as its square root (dark tones keep their steps), then how much of it takes the person's colour"""
    c = m['colour']
    q = np.round(np.concatenate([np.sqrt(np.clip(c[:, :3], 0, 1)), c[:, 3:4]], 1) * 255).astype(np.uint32)
    r = np.round(np.clip(m['matter'], 0, 1) * 255).astype(np.uint32)
    return table(m['pos'], m['normal'], q[:, 0] | q[:, 1] << 8 | q[:, 2] << 16 | q[:, 3] << 24, r[:, 0] | r[:, 1] << 8 | m['hand'].astype(np.uint32) << 16, -1.25)


class Table:
    """collects meshes; `add` says where the strips of a mesh begin and how many there are"""

    def __init__(self):
        self.parts, self.n, self.real = [], 0, 0

    def add(self, index, corner):
        p = pieces(strip(index))
        want, got = np.sort(np.sort(np.asarray(index).reshape(-1, 3), 1), 0), np.sort(np.sort(corners_of(p), 1), 0)
        assert np.array_equal(want, got), 'the strips do not hold the same triangles as the mesh'
        self.parts.append(corner[p.reshape(-1)])
        at = self.n
        self.n += len(p)
        self.real += len(want)
        return [at, len(p)]

    def write(self, path):
        a = np.concatenate(self.parts)
        a = np.concatenate([a, np.zeros((-len(a) % 1024, 4), np.uint32)])
        with open(path, 'wb') as f:
            f.write(a.astype('<u4').tobytes())
        print('%s: %d strips, %.2f corners a triangle, %.2f MB' % (path.split('/')[-1], self.n, self.n * LENGTH / self.real, a.nbytes / 1e6))
        return dict(file=path.split('/')[-1], strip=LENGTH, width=1024, height=len(a) // 1024)
