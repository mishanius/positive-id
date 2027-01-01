"""Grown plants, leaf by leaf: an uneven space, clumps of twigs in it, limbs that reach them, leaves on the twigs, and the light that finds its way in.

Every form of a tree comes from the same plant: the pictures from far (trees_far.py draws every single leaf) and the two meshes for near by (trees.py), so
one turns into the other without a jump. y is up, metres, the trunk stands on 0. Compared with air photographs: contrast and size of the light and dark
spots in the crowns are those of real street trees.
"""
import math
import numpy as np
from scipy.ndimage import gaussian_filter

# seed: the chance that gives an outline as uneven as that of real crowns from above (radius varies by 0.18 to 0.33, a quarter to two thirds longer than wide);
# y, wide, high: middle, half width and half height of the crown (CROWNS in src/sim/world.ts has the same); fork: where the trunk divides, thick: its radius;
# clump: radius of a clump of twigs, flat: its height against its width; sep: how far apart clumps stand (in radii); gap: share of the clumps that is missing;
# low: how far down clumps sit (-1 to the lowest edge); limbs: big limbs with a mass of leaves of their own; leaf: length, width; area: leaves over the ground they
# shade (m2 for one m2); hang: how far leaves droop; young: share of light leaves at the tips. A list: one entry for each shape of the kind
KINDS = {
    'ficus': [dict(seed=0, y=5.35, wide=3.6, high=2.95, fork=2.0, thick=.3, clump=1.15, flat=.74, sep=1.08, gap=.1, low=-.62, limbs=5, leaf=(.19, .11), area=5.2, hang=.1, young=.25), dict(seed=11, clump=1.0, sep=1.05, high=2.7), dict(seed=31, clump=1.3, gap=.18, limbs=6)],
    'broadleaf': [dict(seed=34, y=5.3, wide=3.1, high=2.6, fork=2.3, thick=.2, clump=.95, flat=.62, sep=1.08, gap=.2, low=-.42, limbs=6, leaf=(.18, .09), area=3.5, hang=.15, young=.45), dict(seed=26, y=5.9, high=1.9, low=-.18, flat=.5, clump=.9, gap=.14, limbs=7), dict(seed=33, clump=1.1, gap=.26, limbs=5), dict(seed=53, clump=.8, gap=.16, y=5.1, high=2.75, low=-.5, limbs=6)],
    'sycamore': [dict(seed=24, y=5.2, wide=4.5, high=2.9, fork=1.5, thick=.42, clump=1.3, flat=.66, sep=1.08, gap=.22, low=-.5, limbs=6, leaf=(.21, .15), area=4.2, hang=.1, young=.35), dict(seed=36, clump=1.1, gap=.28)],
    'eucalyptus': [dict(seed=48, y=7.6, wide=3.5, high=4.3, fork=3.6, thick=.28, clump=1.05, flat=1.05, sep=1.06, gap=.18, low=-.72, limbs=8, leaf=(.25, .06), area=3.2, hang=.75, young=.2), dict(seed=48, clump=.92, gap=.24, high=4.5, limbs=7)],
    'olive': [dict(seed=48, y=3.2, wide=2.3, high=1.85, fork=1.0, thick=.2, clump=.66, flat=.8, sep=1.04, gap=.18, low=-.55, limbs=5, leaf=(.13, .05), area=3.2, hang=.15, young=.3), dict(seed=4, clump=.56, gap=.24, limbs=6)],
    'pine': [dict(seed=25, y=6.5, wide=3.0, high=2.9, fork=3.4, thick=.2, clump=1.0, flat=.46, sep=1.06, gap=.14, low=-.5, limbs=7, leaf=(.15, .05), area=3.8, hang=-.2, young=.15), dict(seed=23, clump=.8, high=2.3, y=7.0, low=-.25, limbs=8)],
    'cypress': [dict(seed=52, y=5.6, wide=1.2, high=4.9, fork=1.0, thick=.14, clump=.55, flat=1.4, sep=.7, gap=.05, low=-1., limbs=3, leaf=(.13, .06), area=7.0, hang=-.7, young=.1)],
    'bush': [dict(seed=39, y=.72, wide=.92, high=.62, fork=.12, thick=.05, clump=.36, flat=.8, sep=.95, gap=.14, low=-.75, limbs=5, leaf=(.09, .05), area=4.0, hang=0., young=.35), dict(seed=57, clump=.3, gap=.2, limbs=6)],
    'bougainvillea': [dict(seed=12, y=1.05, wide=1.3, high=.92, fork=.2, thick=.06, clump=.44, flat=.75, sep=1., gap=.24, low=-.8, limbs=6, leaf=(.09, .065), area=4.0, hang=.2, young=.3)],
    'date_palm': [dict(trunk=8.0, thick=.24, fronds=44, length=3.75), dict(trunk=8.5, thick=.25, fronds=38, length=3.55)],
    'washington_palm': [dict(trunk=11.6, thick=.2, fronds=40, length=1.06), dict(trunk=12.3, thick=.19, fronds=34, length=1.0)],
    'hedge': [dict(half=(.42, .62, .92), leaf=(.08, .045), area=11.)],
}
SPECIES = ['date_palm', 'washington_palm', 'ficus', 'broadleaf', 'cypress', 'olive', 'bush', 'hedge', 'eucalyptus', 'sycamore', 'pine', 'bougainvillea']      # as in the map
SHAPES = [(kind, i) for kind in SPECIES for i in range(len(KINDS[kind]))]
WOOD, DRY, LEAF = .06, .3, .5              # what a point is made of; from LEAF to 1 a leaf from old to young
VOXEL = .2


def unit(v): v = np.asarray(v, float); return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def sphere(n):
    """directions evenly all round"""
    i = np.arange(n) + .5; y = 1 - 2 * i / n; a = i * 2.399963; r = np.sqrt(1 - y * y); return np.column_stack([r * np.cos(a), y, r * np.sin(a)])


class Plant:
    """`quads`: every leaf and every piece of bark, n x 4 x 3, with the direction it faces, how light it is (0..1) and what it is made of"""
    def __init__(s, kind, shape=0):
        s.kind, s.shape = kind, shape; s.k = {**KINDS[kind][0], **(KINDS[kind][shape] if shape else {})}; s.r = np.random.default_rng([SPECIES.index(kind), shape, s.k.get('seed', 7)]); s.parts = []; s.build()
        s.quads, s.face, s.tone, s.matter = (np.concatenate(v) for v in zip(*s.parts)); s.middle = s.quads.mean(1); s.field()

    def add(s, quads, face, tone, matter): n = len(quads); s.parts.append((np.asarray(quads, float), np.broadcast_to(face, (n, 3)), np.broadcast_to(tone, n), np.broadcast_to(matter, n)))

    def wood(s, line, radii, sides=6, tone=.5, matter=WOOD):
        """a stem along a line, as pieces of bark"""
        line, radii = np.asarray(line, float), np.asarray(radii, float); d = unit(np.gradient(line, axis=0)); u = unit(np.cross(d, (.31, .05, .95))); v = np.cross(d, u); a = np.linspace(0, 2 * math.pi, sides + 1); ring = np.cos(a)[None, :, None] * u[:, None] + np.sin(a)[None, :, None] * v[:, None]; p = line[:, None] + ring * radii[:, None, None]
        q = np.stack([p[:-1, :-1], p[:-1, 1:], p[1:, 1:], p[1:, :-1]], 2).reshape(-1, 4, 3); s.add(q, (ring[:-1, :-1] + ring[1:, 1:]).reshape(-1, 3) / 2, np.clip(tone + s.r.normal(0, .1, len(q)), 0, 1), matter)

    def field(s):
        """how dense the leaves are, in a grid"""
        a, b = s.quads[:, 2] - s.quads[:, 0], s.quads[:, 3] - s.quads[:, 1]; area = np.linalg.norm(np.cross(a, b), axis=1) / 2; lo = s.middle.min(0) - .6; n = np.ceil((s.middle.max(0) + .6 - lo) / VOXEL).astype(int); g = np.zeros(n); np.add.at(g, tuple(((s.middle - lo) / VOXEL).astype(int).T), area * .5 / VOXEL ** 3)
        # twigs and leaves that nobody counts fill the space between the clumps and keep it dark
        s.grid, s.corner = gaussian_filter(g, .8) + s.k.get('dim', 2.) * gaussian_filter(g, .55 * s.k.get('clump', .6) / VOXEL + 1), lo

    def through(s, p, d, start=.22):
        """share of the light that comes through from direction d to the places p"""
        n = np.array(s.grid.shape); steps = int(np.linalg.norm(n) * VOXEL / .25) + 1; deep = np.zeros(len(p)); q = (p + d * start - s.corner) / VOXEL; step = d * .25 / VOXEL
        for _ in range(steps):
            i = np.floor(q).astype(int); ok = ((i >= 0) & (i < n)).all(1); deep[ok] += s.grid[tuple(i[ok].T)]; q = q + step
        return np.exp(-deep * .25)

    def light(s, p, face, many=96):
        """for each place: the share of the sky it sees (0..1), and the direction from which it is lit: that of the leaves, bent to where the crown is open"""
        d = sphere(many); T = np.stack([s.through(p, e) for e in d], 1); up = d[:, 1] > 0
        # from below comes only what the ground gives back
        return T[:, up].mean(1), unit(.65 * face + .5 * unit(T * np.where(up, 1., .3) @ d + (0, 1e-3, 0)))

    @staticmethod
    def bright(tone, sky):
        """how light a leaf looks in the end: its own tone, and what finds its way to it. The root of it goes into the pictures, so that the dark half has more steps"""
        return np.sqrt(np.clip((.45 + 1.1 * tone) * sky ** 1.2 / 1.5, 0, 1))


class Crown(Plant):
    def build(s): s.clumps(); s.limbs(); s.leaves()

    def clumps(s):
        # every big limb carries a mass of its own: the crown is as uneven as they are, with valleys between them
        k, r = s.k, s.r; n = k['limbs']; a = 2 * math.pi * (np.arange(n) + r.uniform(-.32, .32, n)) / n + r.uniform(0, 6.3); up = np.radians(r.uniform(-14, 34, n)); far = r.uniform(.34, .86, n); masses = np.vstack([np.column_stack([np.cos(a) * np.cos(up), np.sin(up), np.sin(a) * np.cos(up)]) * far[:, None], [[r.normal(0, .12), r.uniform(.2, .42), r.normal(0, .12)]]]); radii = np.append(r.uniform(.28, .58, n), r.uniform(.42, .6))
        p = unit(r.normal(size=(16000, 3))) * (r.random((16000, 1)) ** (1 / 3)) * 1.25; e = (np.linalg.norm(p[:, None] - masses, axis=2) / radii).min(1); keep = (e < 1) & (p[:, 1] > k['low']); p, e = p[keep], e[keep]; weight = np.clip((e - .3) / .5, .02, 1) * np.clip((p[:, 1] - k['low']) / .5 + .15, .15, 1); at = p * (k['wide'], k['high'], k['wide']); size = k['clump'] * np.exp(r.normal(0, .3, len(p)))
        C, R = np.zeros((0, 3)), np.zeros(0); squash = np.array([1, 1 / k['flat'], 1])
        for i in np.argsort(-r.random(len(p)) ** (1 / weight)):
            if len(R) and (np.linalg.norm((C - at[i]) * squash, axis=1) < k['sep'] * (R + size[i])).any(): continue
            C = np.vstack([C, at[i]]); R = np.append(R, size[i])
        # what is missing is missing together: a hole, not a sieve
        wave = sum(np.cos(C @ (unit(r.normal(size=3)) * r.uniform(1.4, 2.6) / k['clump'] ** .5) + r.uniform(0, 6.3)) for _ in range(4)); keep = np.argsort(np.argsort(wave)) >= k['gap'] * len(C); C, R = C[keep], R[keep]
        # as wide and high as the map says, whatever the chance has made of it
        ring = np.linspace(0, 2 * math.pi, 25)[:-1]; e = np.column_stack([np.cos(ring), 0 * ring, np.sin(ring)]); reach = (C @ e.T + R[:, None]).max(0); f = k['wide'] / reach.mean(); top, low = (C[:, 1] + R * k['flat']).max(), (C[:, 1] - R * k['flat']).min()
        C = C * (f, 2 * k['high'] / (top - low), f); C[:, 1] += k['y'] + k['high'] - (C[:, 1] + R * k['flat']).max(); s.at, s.size = C, R; s.axes = R[:, None] * (1, k['flat'], 1); s.pale = np.clip(r.normal(.5, .19, len(R)), .05, .95)

    def limbs(s):
        """from the fork every clump is reached over what has grown already, on the shortest way that is not too crooked"""
        k, r = s.k, s.r; lean = r.normal(0, .12, 2) * k['fork']; fork = np.array([lean[0], k['fork'], lean[1]]); nodes, back, path, ends = [np.array([0, -.1, 0]), np.array([lean[0] * .4, k['fork'] * .55, lean[1] * .4]), fork], [-1, 0, 1], [0, 0, 0], []
        order = np.argsort(np.linalg.norm(s.at - fork, axis=1))
        for i in order:
            goal = s.at[i] - (0, .35 * s.axes[i, 1], 0); q = np.array(nodes[2:]); cost = np.linalg.norm(q - goal, axis=1) + .42 * np.array(path[2:]) + 2. * np.maximum(q[:, 1] - goal[1] - .2, 0); j = int(cost.argmin()) + 2; a = nodes[j]; far = np.linalg.norm(goal - a); steps = max(1, int(far / (.9 * k['clump'] + .25))); bow = np.array([0, .16 * far, 0]) + r.normal(0, .06, 3) * far
            for n in range(1, steps + 1): t = n / steps; nodes.append(a + (goal - a) * t + bow * math.sin(math.pi * t) * .6); back.append(j if n == 1 else len(nodes) - 2); path.append(path[j] + far * t)
            ends.append(len(nodes) - 1)
        flow = np.zeros(len(nodes))
        for e, size in zip(ends, s.size[order]):
            while e >= 0: flow[e] += size ** 2; e = back[e]
        s.nodes, s.back = np.array(nodes), np.array(back); s.thick = np.maximum(k['thick'] * (flow / flow[0]) ** .46, .012); s.thick[0] *= 1.25
        for i in range(1, len(nodes)): j = back[i]; s.wood([s.nodes[j], s.nodes[i]], [min(s.thick[j], s.thick[i] * 1.4), s.thick[i]], 8 if i < 3 else 5)

    def leaves(s):
        """twigs end all over a clump, more of them outside and above, and some reach out of it, so that no clump is a ball; every twig carries a handful of leaves"""
        k, r = s.k, s.r; length, width = k['leaf']; each = .5 * length * width; many = k['area'] * math.pi * k['wide'] ** 2 / each; grow = max(1., math.sqrt(many / 26000)); length, width, many = length * grow, width * grow, int(many / grow ** 2)
        middle = np.array([0, k['y'] - .3 * k['high'], 0]); share = s.size ** 2.2; per = 11; twigs = np.repeat(np.arange(len(s.size)), np.maximum(4, np.round(share / share.sum() * many / per)).astype(int)); n = len(twigs)
        q = unit(r.normal(size=(n, 3)) + .55 * unit(s.at[twigs] - middle) + (0, .35, 0)); out = np.where(r.random(n) < .8, 1 - .42 * r.random(n) ** 2.2, r.uniform(1, 1.45, n)); tip = s.at[twigs] + q * s.axes[twigs] * out[:, None]; tone = np.clip(s.pale[twigs] + r.normal(0, .06, n), 0, 1)
        i = np.repeat(np.arange(n), per); m = len(i); p = tip[i] + r.normal(size=(m, 3)) * .11 * k['clump'] ** .5 * (1, .8, 1); p[:, 1] = np.maximum(p[:, 1], .05)
        up = unit(.8 * q[i] + (0, .25, 0) + r.normal(0, .42, (m, 3))); along = unit(np.cross(up, r.normal(size=(m, 3)))); along = unit(along + np.array([0, -k['hang'] * 1.6, 0])); side = unit(np.cross(along, up)); ln, wd = length * r.uniform(.75, 1.25, m)[:, None] / 2, width * r.uniform(.8, 1.2, m)[:, None] / 2
        # light young leaves at the outer tips; a bougainvillea is mostly flowers there
        young = np.clip(r.normal(.3, .15, m) + k['young'] * np.clip(out[i] - .75, 0, .25) * 4 * (r.random(m) < .7), 0, 1); matter = LEAF + .5 * young
        if s.kind == 'bougainvillea': matter = np.where(r.random(m) < np.clip(1.15 * out[i] - .3, 0, .85), DRY, matter)
        s.add(np.stack([p - along * ln, p - side * wd, p + along * ln, p + side * wd], 1), unit(.8 * q[i] + (0, .25, 0) + r.normal(0, .12, (m, 3))), np.clip(tone[i] + r.normal(0, .08, m), 0, 1), matter)


class Palm(Plant):
    """`fronds`: for each leaf the line of its stalk, the direction across it, how it is turned, and how old it is (0 young and upright .. 1 old and hanging, over 1 dead)"""
    def build(s):
        k, r = s.k, s.r; date = s.kind == 'date_palm'; lean = r.normal(0, .25 if date else .35, 2); t = np.linspace(0, 1, 9); s.trunk = np.column_stack([lean[0] * t * t, k['trunk'] * t, lean[1] * t * t]); s.trunk[0, 1] = -.1; s.radii = k['thick'] * (np.linspace(1.15, .95, 9) if date else np.linspace(1.5, .75, 9)); s.head = s.trunk[-1] + (0, .12, 0); s.fronds = []
        rings = np.linspace(0, 1, int(k['trunk'] / .16)); line = np.column_stack([np.interp(rings, t, s.trunk[:, i]) for i in range(3)]); s.wood(line, np.interp(rings, t, s.radii) * (1 + .12 * (np.arange(len(rings)) % 2)), 9, .55)
        (s.feathers if date else s.fans)()

    def feathers(s):
        k, r = s.k, s.r; n = k['fronds']
        for i in range(n):
            g = i / n; a = i * 2.399963 + r.normal(0, .12); el = math.radians(82 - 104 * g ** .82 + r.normal(0, 5)); length = k['length'] * r.uniform(.88, 1.05) * (.78 + .3 * math.sin(math.pi * min(1, g + .2))); t = np.linspace(0, 1, 13); out = np.array([math.cos(a), 0, math.sin(a)])
            # a frond rises, bends over and hangs: the angle falls along its length
            e = el - (1.05 + .35 * (1 - g)) * ((t[1:] + t[:-1]) / 2) ** 1.5; base = s.head + out * .12; pos = np.vstack([base, base + np.cumsum(length / 12 * (out * np.cos(e)[:, None] + np.array([0, 1, 0]) * np.sin(e)[:, None]), 0)]); side = np.cross(out, (0, 1, 0)); roll = r.normal(0, .22); s.fronds.append((pos, side, roll, g))
            m = 46; u = np.repeat(.06 + .93 * (np.arange(m) + r.random(m) * .7) / m, 2); q = np.tile([-1., 1.], m); along = lambda v: np.column_stack([np.interp(u, t, v[:, j]) for j in range(3)]); at, tan = along(pos), unit(along(np.gradient(pos, axis=0))); up = unit(np.cross(side, tan)); up *= np.sign(up[:, 1:2] + 1e-6)
            wing = side * q[:, None] * np.cos(.5 + q * roll)[:, None] + up * np.sin(.5 + q * roll)[:, None]; ln = .56 * np.sin(math.pi * np.clip(.16 + .8 * u ** .8, 0, 1)) ** .6 * r.uniform(.85, 1.05, 2 * m); d = unit(wing + tan * (.55 + .5 * u)[:, None] + r.normal(0, .07, (2 * m, 3))); tip = at + d * ln[:, None] - np.array([0, .1, 0]) * (ln ** 2)[:, None]; w = tan * .024; half = at * .4 + tip * .6
            s.add(np.stack([at - w, half - w * 1.2, tip, half + w * 1.2], 1), unit(up + .35 * wing), np.clip(.5 - .12 * g + r.normal(0, .09, 2 * m) + r.normal(0, .06), 0, 1), DRY if g > .92 else LEAF + .5 * np.clip(r.normal(.45, .1, 2 * m), 0, 1))
        for i in range(5): a = i * 2.1 + r.random(); q = s.head + (math.cos(a) * .5, -.55, math.sin(a) * .5) + r.normal(size=(60, 3)) * (.13, .24, .13); s.add(q[:, None] + np.array([[-.03, -.03, 0], [.03, -.03, 0], [.03, .03, 0], [-.03, .03, 0]]), (0, 1, 0), .6, DRY)

    def fans(s):
        k, r = s.k, s.r; n, dead = k['fronds'], 16
        for i in range(n + dead):
            dry = i >= n; g = (i - n) / dead if dry else i / n; a = i * 2.399963 + r.normal(0, .15); el = math.radians(-60 - 18 * g if dry else 84 - 118 * g ** .9 + r.normal(0, 6)); out = np.array([math.cos(a), 0, math.sin(a)]); d = out * math.cos(el) + np.array([0, math.sin(el), 0]); stalk = .85 * r.uniform(.85, 1.1) * (.6 if dry else 1); size = k['length'] * r.uniform(.9, 1.1); side = np.cross(out, (0, 1, 0)); up = np.cross(side, d); up *= np.sign(up[1] + 1e-6); at = s.head + d * stalk; s.fronds.append((np.array([s.head, at, at + d * size]), side, up, 1. + g if dry else g))
            s.wood([s.head, at], [.02, .016], 3, .5, LEAF); m = 24; b = np.linspace(-2.0, 2.0, m) + r.normal(0, .02, m); ray = d * np.cos(b)[:, None] + side * np.sin(b)[:, None]; ln = size * (.62 + .38 * np.cos(b * .42)) * r.uniform(.9, 1., m); fold = up * (.036 * np.where(np.arange(m) % 2, 1, -1))[:, None]; w = np.cross(ray, up) * .052 * size
            tip = at + (ray + fold) * ln[:, None] - np.array([0, 1, 0]) * (.34 * ln ** 2 * (.3 if dry else 1))[:, None]; half = at + (ray + fold) * (ln * .58)[:, None]; s.add(np.stack([np.broadcast_to(at, (m, 3)), half - w, tip, half + w], 1), unit(up + .3 * ray), np.clip(.52 - .16 * g + r.normal(0, .08, m), 0, 1), DRY if dry else LEAF + .5 * np.clip(r.normal(.42, .1, m), 0, 1))


class Hedge(Plant):
    """cut flat: a block of leaves, 1.8 m long, not quite even"""
    def build(s):
        k, r = s.k, s.r; half = np.array(k['half']); length, width = k['leaf']; n = 9000; q = r.uniform(-1, 1, (n, 3)); j = r.choice(3, n, p=[.34, .42, .24]); i = np.arange(n); q[i, j] = np.sign(q[i, j]) * r.uniform(.82, 1.02, n); face = np.zeros((n, 3)); face[i, j] = np.sign(q[i, j]); wave = lambda f: sum(np.sin(q * half @ (r.normal(size=3) * f) + r.uniform(0, 6.3)) for _ in range(3))
        p = q * half * (1 + .035 * wave(4.)[:, None]) + (0, .64, 0); p[:, 1] = np.maximum(p[:, 1], .04); up = unit(face + r.normal(0, .5, (n, 3))); along = unit(np.cross(up, r.normal(size=(n, 3)))); side = np.cross(along, up)
        s.add(np.stack([p - along * length / 2, p - side * width / 2, p + along * length / 2, p + side * width / 2], 1), unit(face + (0, .3, 0) + r.normal(0, .2, (n, 3))), np.clip(.5 + .09 * wave(7.) + r.normal(0, .1, n), 0, 1), LEAF + .5 * np.clip(r.normal(.4, .16, n), 0, 1))


def plant(kind, shape): return (Palm if 'palm' in kind else Hedge if kind == 'hedge' else Crown)(kind, shape)
