"""The things people carry, in true size (metres). The origin of each is where it is held, see clips.py for the axes.

From 1.5 km only the outline and the change from light to dark count, so shapes come first: a rifle is a dark line with
a curved magazine under it and warm wood at both ends; an umbrella is a dome; a broom is a thin pale stick with a wide end.
"""
import numpy as np

from shapes import assemble, blob, box, left, move, of, part, plate, ring_faces, srgb, strap, sweep
from rig import about, unit

STEEL, STEEL_LIGHT = srgb(36, 37, 40), srgb(58, 59, 63)
WOOD, WOOD_DARK = srgb(106, 62, 38), srgb(58, 34, 24)
BLACK, RUBBER = srgb(28, 28, 30), srgb(38, 38, 38)
OLIVE, ALUMINIUM = srgb(82, 88, 58), srgb(176, 180, 184)
X, Y, Z = np.eye(3)


def turn(axis, degrees):
    return about(axis, np.radians(float(degrees)))


def arc_plate(start, radius, sweep_angle, half_width, shrink, thick, colour, n=8):
    """a curved magazine: a strip bent forward along a circle, seen from the side"""
    a = np.linspace(0, 1, n)
    ang = a * sweep_angle
    z, y = start[0] + radius * (1 - np.cos(ang)), start[1] - radius * np.sin(ang)
    nz, ny, w = np.cos(ang), np.sin(ang), half_width - shrink * a
    return plate(np.concatenate([np.stack([z + nz * w, y + ny * w], 1), np.stack([z - nz * w, y - ny * w], 1)[::-1]]), thick, colour, bevel=0.003)


def rifle_parts():
    """0.88 m from butt to muzzle; the origin is the top of the pistol grip"""
    return [
        of(plate([(-0.062, 0.05), (-0.062, 0.006), (-0.13, -0.014), (-0.315, -0.088), (-0.32, 0.034), (-0.2, 0.038)], 0.0195, WOOD, bevel=0.007), 0.5),
        of(plate([(-0.313, -0.09), (-0.318, 0.036), (-0.33, 0.034), (-0.326, -0.088)], 0.0185, STEEL), 0.45),
        of(plate([(-0.07, 0.008), (0.2, 0.0), (0.205, 0.044), (-0.055, 0.048), (-0.072, 0.044)], 0.017, STEEL, bevel=0.003), 0.45),
        of(plate([(-0.066, 0.046), (0.196, 0.043), (0.192, 0.062), (0.17, 0.071), (-0.045, 0.071), (-0.064, 0.062)], 0.0165, STEEL_LIGHT, bevel=0.007), 0.4),
        of(plate([(-0.02, 0.004), (0.021, 0.004), (0.003, -0.05), (-0.008, -0.104), (-0.047, -0.096), (-0.036, -0.05)], 0.0155, WOOD_DARK, bevel=0.005), 0.55),
        of(plate([(0.018, 0.0), (0.022, -0.03), (0.066, -0.034), (0.067, 0.0), (0.061, 0.0), (0.06, -0.028), (0.027, -0.025), (0.024, 0.0)], 0.004, STEEL), 0.5),
        of(arc_plate((0.098, 0.006), 0.34, 0.68, 0.032, 0.003, 0.0135, STEEL_LIGHT), 0.45),
        of(plate([(0.2, -0.002), (0.203, 0.042), (0.365, 0.042), (0.372, 0.014), (0.36, 0.0), (0.27, -0.011), (0.22, -0.009)], 0.0235, WOOD, bevel=0.008), 0.5),
        of(sweep([(0, 0.062, 0.2), (0, 0.063, 0.212), (0, 0.063, 0.345), (0, 0.062, 0.352)], [0.012, 0.0178, 0.0178, 0.012], 9, WOOD), 0.5),
        of(sweep([(0, 0.063, 0.345), (0, 0.063, 0.425)], 0.0105, 7, STEEL), 0.45),
        of(sweep([(0, 0.028, 0.36), (0, 0.028, 0.56)], 0.0092, 8, STEEL), 0.4),
        of(sweep([(0, 0.028, 0.53), (0, 0.028, 0.566)], 0.0125, 8, STEEL_LIGHT), 0.4),
        of(sweep([(0, 0.008, 0.37), (0, 0.008, 0.53)], 0.004, 5, STEEL_LIGHT), 0.4),
        of(plate([(0.402, 0.016), (0.432, 0.016), (0.428, 0.076), (0.41, 0.076)], 0.012, STEEL), 0.45),
        of(plate([(0.505, 0.018), (0.535, 0.018), (0.528, 0.1), (0.516, 0.1)], 0.0085, STEEL), 0.45),
        of(plate([(0.178, 0.06), (0.235, 0.06), (0.188, 0.09), (0.176, 0.087)], 0.0095, STEEL), 0.45),
        of(sweep([(-0.016, 0.047, 0.1), (-0.05, 0.05, 0.1)], 0.0055, 5, STEEL_LIGHT), 0.4),
    ]


def rifle():
    return assemble(rifle_parts())


def launcher():
    """a shoulder launcher, 1.05 m: bell at the back, wooden sleeve, two grips, a sight, and the green cone in front"""
    tube = [(-0.47, 0.043), (-0.40, 0.027), (-0.33, 0.021), (0.36, 0.021)]
    cone = [(0.36, 0.019), (0.385, 0.034), (0.43, 0.0465), (0.47, 0.044), (0.56, 0.014), (0.585, 0.008)]
    lathe = lambda prof, sides, colour: sweep([(0, 0.05, z) for z, _ in prof], [r for _, r in prof], sides, colour)
    grip_shape = [(-0.018, 0.034), (0.018, 0.034), (0.002, -0.095), (-0.036, -0.09)]
    return assemble([
        of(lathe(tube, 12, OLIVE * 0.75), 0.55), of(lathe([(-0.475, 0.038), (-0.44, 0.03)], 12, BLACK), 0.8),
        of(lathe([(-0.24, 0.022), (-0.22, 0.031), (0.06, 0.031), (0.08, 0.022)], 12, WOOD), 0.55),
        of(lathe(cone, 14, OLIVE), 0.5), of(lathe([(0.41, 0.0475), (0.425, 0.0482), (0.437, 0.0475)], 14, srgb(196, 170, 60)), 0.6),
        of(plate(grip_shape, 0.014, WOOD_DARK, bevel=0.004), 0.55), of(move(plate(grip_shape, 0.013, WOOD_DARK, bevel=0.004), at=(0, 0, -0.17)), 0.55),
        of(box((-0.009, 0.066, 0.1), (0.009, 0.1, 0.112), STEEL), 0.5), of(box((-0.009, 0.066, 0.29), (0.009, 0.105, 0.3), STEEL), 0.5),
        of(box((0.022, 0.06, -0.02), (0.052, 0.105, 0.07), STEEL), 0.5), of(sweep([(0.037, 0.095, -0.05), (0.037, 0.095, 0.09)], 0.014, 7, STEEL_LIGHT), 0.45),
    ])


def machinegun():
    """1.2 m, belt box under it, bipod folded forward along the barrel"""
    leg = lambda x: sweep([(x * 0.3, 0.02, 0.56), (x, -0.045, 0.36), (x * 1.05, -0.05, 0.33)], 0.0065, 5, STEEL_LIGHT)
    return assemble([
        of(plate([(-0.12, 0.05), (-0.12, 0.0), (-0.2, -0.03), (-0.355, -0.095), (-0.365, 0.045), (-0.25, 0.05)], 0.021, WOOD, bevel=0.007), 0.5),
        of(plate([(-0.13, 0.0), (0.27, -0.006), (0.275, 0.06), (0.25, 0.082), (-0.11, 0.082), (-0.132, 0.055)], 0.024, STEEL, bevel=0.005), 0.45),
        of(plate([(-0.018, 0.004), (0.02, 0.004), (-0.006, -0.1), (-0.046, -0.092)], 0.0155, WOOD_DARK, bevel=0.004), 0.55),
        of(plate([(0.018, 0.0), (0.022, -0.03), (0.066, -0.034), (0.067, 0.0), (0.061, 0.0), (0.06, -0.028), (0.027, -0.025), (0.024, 0.0)], 0.004, STEEL), 0.5),
        of(box((-0.045, -0.155, 0.075), (0.045, -0.012, 0.225), OLIVE * 0.8), 0.6),
        of(box((-0.052, 0.012, 0.11), (-0.02, 0.05, 0.19), STEEL_LIGHT), 0.45),
        of(sweep([(0, 0.035, 0.27), (0, 0.035, 0.76)], 0.0115, 8, STEEL), 0.4), of(sweep([(0, 0.0, 0.27), (0, 0.0, 0.6)], 0.0085, 6, STEEL), 0.45),
        of(sweep([(0, 0.035, 0.76), (0, 0.035, 0.775), (0, 0.035, 0.835)], [0.0115, 0.0175, 0.0145], 8, STEEL_LIGHT), 0.45),
        of(plate([(0.24, 0.07), (0.255, 0.115), (0.36, 0.125), (0.36, 0.113), (0.265, 0.104), (0.25, 0.07)], 0.009, WOOD_DARK), 0.55),
        of(plate([(0.7, 0.03), (0.725, 0.03), (0.72, 0.105), (0.708, 0.105)], 0.008, STEEL), 0.45), of(leg(0.032), 0.45), of(leg(-0.032), 0.45),
    ])


def umbrella_open(ribs=8, radius=0.54):
    """shaft along +y, held at the origin; the cloth takes a colour of its own from the person"""
    n, m = ribs * 2, 5
    p, rings = [], np.linspace(0, 1, m + 1)[1:]
    top, drop = 0.86, 0.24
    p.append((0, top, 0))
    for q in rings:
        for i in range(n):
            t = 2 * np.pi * i / n
            rib = i % 2 == 0
            r = radius * q * (1.0 if rib else 0.955)
            y = top - drop * q ** 1.9 + (0 if rib else 0.026 * q - 0.012 * (1 - q))
            p.append((np.cos(t) * r, y, np.sin(t) * r))
    f = [(0, 1 + (i + 1) % n, 1 + i) for i in range(n)]
    f += [tuple(1 + v for v in t) for t in ring_faces(m, n)]
    p = np.array(p)
    cloth = part(p, f, srgb(186, 186, 186), 1.0)
    # the panels are a little darker near the rim and in the folds
    cloth[2][:, :3] *= np.concatenate([[1.0], np.repeat(1 - 0.18 * rings ** 2, n) * np.tile([0.86, 1.06], len(rings) * ribs)])[:, None]
    under = part(p - [0, 0.006, 0], [t[::-1] for t in f], srgb(120, 120, 120), 1.0)
    hook = [(0, -0.05, 0), (0, -0.1, 0), (0, -0.14, 0.012), (0, -0.155, 0.04), (0, -0.14, 0.068)]
    return assemble([cloth, of(sweep([(0, -0.05, 0), (0, top + 0.05, 0)], [0.0065, 0.004], 5, STEEL_LIGHT), 0.4), of(sweep(hook, 0.012, 6, WOOD_DARK), 0.5)]
                    + [under], crease=9)


def umbrella_closed():
    """hangs from the fist by its crook, 0.88 m; the shaft runs down -y"""
    hook = [(0, -0.12, 0), (0, -0.02, 0), (0, 0.015, 0.008), (0, 0.032, 0.035), (0, 0.02, 0.065), (0, -0.012, 0.072)]
    n, prof = 12, [(-0.13, 0.014), (-0.17, 0.026), (-0.3, 0.036), (-0.5, 0.034), (-0.7, 0.02), (-0.74, 0.008)]
    p = [(np.cos(a) * r * (1.0 if i % 2 else 0.72), y, np.sin(a) * r * (1.0 if i % 2 else 0.72)) for y, r in prof for i, a in enumerate(2 * np.pi * np.arange(n) / n)]
    return assemble([part(p, ring_faces(len(prof), n), srgb(180, 180, 180), 1.0), of(sweep(hook, 0.012, 7, WOOD), 0.45),
                     of(sweep([(0, -0.72, 0), (0, -0.82, 0)], [0.006, 0.004], 5, STEEL_LIGHT), 0.4), sweep([(0, -0.24, 0), (0, -0.262, 0)], 0.039, 10, BLACK)], crease=60)


def guitar_case():
    """soft case on the back, 1.04 m: the wide body at the hips, the neck over one shoulder; z = 0 touches the back"""
    side = [(0.0, -0.56), (0.12, -0.55), (0.185, -0.48), (0.195, -0.39), (0.165, -0.29), (0.135, -0.22), (0.145, -0.14), (0.15, -0.08), (0.12, -0.02), (0.07, 0.03), (0.058, 0.1),
            (0.056, 0.32), (0.07, 0.36), (0.066, 0.46), (0.03, 0.48)]
    outline = side + [(-x, y) for x, y in side[::-1][:-1]]
    # `plate` cuts along x; here the board faces z
    r = np.array([[0, 0, 1], [0, 1, 0], [-1, 0, 0]], float)
    case = move(plate([(x, y) for x, y in outline], 0.055, BLACK * 1.5, bevel=0.018), r, (0, 0, -0.075))
    pocket = move(plate([(-0.1, -0.5), (0.1, -0.5), (0.13, -0.42), (0.1, -0.3), (-0.1, -0.3), (-0.13, -0.42)], 0.014, BLACK * 2.2, bevel=0.006), r, (0, 0, -0.142))
    rim = [(0.13, 0.05, -0.02), (0.1, 0.17, 0.03), (0.09, 0.22, 0.1), (0.1, 0.12, 0.235), (0.12, -0.1, 0.25), (0.15, -0.3, 0.2)]
    return assemble([of(case, 0.8), of(pocket, 0.8)] + [move(of(strap([(x * s, y, z) for x, y, z in rim[:3]], 0.045, BLACK * 1.5), 0.8)) for s in (1, -1)])


BAG = [(-0.095, -0.58), (0.095, -0.58), (0.128, -0.545), (0.13, 0.42), (0.11, 0.475), (0.07, 0.5), (-0.07, 0.5), (-0.11, 0.475), (-0.13, 0.42), (-0.128, -0.545)]
HINGE = np.array([0.13, 0.0, -0.075])
COLD, WARM = 1.0, 0.3  # for a part that has another temperature than the thing it belongs to


def bag_half(z, half, colour, tint, bevel, shrink=1.0):
    """one half of a long bag: a board of this outline, its middle at z"""
    r = np.array([[0, 0, 1], [0, 1, 0], [-1, 0, 0]], float)
    return of(move(plate([(x * shrink, y * shrink) for x, y in BAG], half, colour, tint, bevel=bevel), r, (0, 0, z)), 0.8)


def long_bag():
    """a soft bag for something long, 1.08 m, on the back; z = 0 touches the back, the lid is the outer half"""
    grey = srgb(170, 170, 170)
    rim = [of(strap([(x, y, -0.0755) for x, y in BAG + BAG[:1]], 0.014, grey * 1.35, across=(0, 0, 1), tint=1.0), 0.6)]
    r = np.array([[0, 0, 1], [0, 1, 0], [-1, 0, 0]], float)
    pocket = of(move(plate([(-0.085, -0.5), (0.085, -0.5), (0.09, -0.12), (-0.09, -0.12)], 0.012, grey * 0.72, 1.0, bevel=0.006), r, (0, 0, -0.152)), 0.8)
    return [bag_half(-0.0375, 0.0375, grey, 1.0, 0.02)], [bag_half(-0.111, 0.036, grey * 0.92, 1.0, 0.026), pocket] + rim


def bag_closed():
    body, lid = long_bag()
    rim = [(0.1, 0.24, -0.02), (0.085, 0.27, 0.05), (0.07, 0.22, 0.13), (-0.04, 0.02, 0.215), (-0.15, -0.2, 0.17), (-0.17, -0.3, 0.02)]
    return assemble(body + lid + [of(strap(rim, 0.045, BLACK * 1.6), 0.8)])


def bag_open():
    """The same bag with a rifle in it, lying on pale foam, which is warm from his back. Three frames (`open_bag` in clips.py): holdR the rifle, holdL the lid, holdBack the bag"""
    body, lid = long_bag()
    foam = [of(bag_half(z, 0.002, srgb(*c), 0.0, 0.0, 0.94), 0.9, WARM) for z, c in ((-0.0755, (216, 208, 190)), (-0.0745, (196, 188, 170)))]
    # without its magazine, or it would be wider than the bag
    gun = [of(g, 0.5, COLD) for g in rifle_parts() if g[0][:, 1].min() > -0.15]
    return assemble(gun + [left(p, 2) for p in body + foam[:1]] + [left(p) for p in lid + foam[1:]])


# where the rifle lies in the frame of the bag
IN_BAG = np.array([[0, -1, 0], [0, 0, 1], [-1, 0, 0]], float), np.array([0, -0.16, -0.1])


def broom():
    """1.45 m, on the shoulder: the hand is near the lower end, the fan of straw stands up behind"""
    straw, dark = srgb(206, 168, 92), srgb(150, 112, 56)
    rows = ((-0.90, 0.022, 0.022, dark), (-0.95, 0.05, 0.03, straw), (-1.06, 0.105, 0.036, straw), (-1.23, 0.185, 0.03, straw * 0.72))
    n = 10
    p = [(np.cos(a) * w, np.sin(a) * h * (1 + 0.25 * (i % 2)), z) for z, w, h, _ in rows for i, a in enumerate(2 * np.pi * np.arange(n) / n)] + [(0, 0, -1.22)]
    fan = part(p, ring_faces(len(rows), n) + [(3 * n + i, 3 * n + (i + 1) % n, 4 * n) for i in range(n)], straw)
    fan[2][:, :3] = np.concatenate([np.repeat([c for *_, c in rows], n, axis=0), [straw * 0.5]])
    band = lambda z, w: move(plate([(-0.008, -0.036), (0.008, -0.036), (0.008, 0.036), (-0.008, 0.036)], w, srgb(150, 38, 34), bevel=0.004), None, (0, 0, z))
    return assemble([of(sweep([(0, 0, 0.22), (0, 0, -0.93)], 0.013, 8, srgb(222, 190, 134)), 0.6), of(fan, 0.95), band(-0.985, 0.076), band(-1.03, 0.098)])


def surfboard():
    """1.85 m under the right arm: the fist holds the lower edge, the board stands on it, its flat side to the body"""
    half = [(0.93, 0.0), (0.86, 0.075), (0.7, 0.155), (0.45, 0.22), (0.1, 0.25), (-0.3, 0.235), (-0.65, 0.18), (-0.85, 0.115), (-0.92, 0.07)]
    z, y = np.array(half).T
    width = lambda at: float(np.interp(-at, -z, y)) * 0.985
    band = lambda a, b, colour: plate([(a, width(a)), (b, width(b)), (b, -width(b)), (a, -width(a))], 0.0292, colour)
    parts = [plate(half + [(a, -b) for a, b in half[::-1][:-1]], 0.028, srgb(236, 234, 226), bevel=0.012), band(0.62, 0.5, srgb(36, 96, 168)),
             band(0.46, 0.41, srgb(226, 120, 40)), band(-0.6, -0.7, srgb(36, 96, 168))]
    return assemble([move(of(p, 0.3), turn(Z, 6), (0.075, 0.235, 0.05)) for p in parts])


def tube():
    """a pale grey plastic pipe, 1.5 m long and 11 cm thick, on the shoulder; its ends are dark and open"""
    n, r = 16, 0.055
    ring = lambda z, q: [(np.cos(a) * q, np.sin(a) * q, z) for a in 2 * np.pi * np.arange(n) / n]
    wall = part(ring(-1.06, r) + ring(0.44, r), ring_faces(2, n), srgb(206, 208, 208))
    edge = part(ring(0.44, r) + ring(0.44, r * 0.88) + ring(-1.06, r) + ring(-1.06, r * 0.88), ring_faces(2, n) + [tuple(v + 2 * n for v in f) for f in ring_faces(2, n)], srgb(226, 228, 228))
    hole = part(ring(0.432, r * 0.89) + [(0, 0, 0.432)] + ring(-1.052, r * 0.89) + [(0, 0, -1.052)],
                [(i, (i + 1) % n, n) for i in range(n)] + [(n + 1 + (i + 1) % n, n + 1 + i, 2 * n + 1) for i in range(n)], srgb(22, 22, 24))
    return assemble([of(wall, 0.55), of(edge, 0.6), of(hole, 0.9)])


def beach_chair():
    """folded flat, 0.78 x 0.5 m, carried by the frame at the hip: shining tubes, cloth striped along its length, white armrests"""
    def frame(x, long, high, drop):
        c = [(-long + 0.06, 0), (long - 0.06, 0), (long, -0.06), (long, -high + 0.06), (long - 0.06, -high), (-long + 0.06, -high), (-long, -high + 0.06), (-long, -0.06), (-long + 0.06, 0)]
        return of(sweep([(x, y - drop, z) for z, y in c], 0.0125, 6, ALUMINIUM), 0.35)
    blue, white, green = srgb(28, 104, 168), srgb(238, 236, 228), srgb(60, 158, 140)
    edge = np.linspace(-0.035, -0.465, 8)
    cloth = [box((-0.016, low, -0.35), (0.016, top, 0.35), (blue, white, green, white, blue, white, green)[i]) for i, (top, low) in enumerate(zip(edge[:-1], edge[1:]))]
    legs = [of(sweep([(s * 0.03, -0.07, z0), (s * 0.05, -0.27, 0.0), (s * 0.03, -0.45, z1)], 0.01, 6, ALUMINIUM), 0.35) for s, z0, z1 in ((1, -0.3, 0.3), (1, 0.3, -0.3), (-1, -0.3, 0.3), (-1, 0.3, -0.3))]
    arms = [of(box((s * 0.05 - 0.013, -0.15, -0.16), (s * 0.05 + 0.013, -0.115, 0.17), white), 0.4) for s in (1, -1)]
    return assemble([frame(-0.026, 0.39, 0.5, 0.012), frame(0.026, 0.37, 0.48, 0.02)] + cloth + legs + arms)


def shopping_bags():
    """a full plastic bag in each hand; the thin handles meet in the fist"""
    def bag(colour, wide, high, deep, tint=0.0):
        b = blob((deep, high, wide), colour, tint, edge=0.55, around=12, up=8)
        p = b[0]
        # narrower at the top, heavy at the bottom
        k = np.interp(p[:, 1], [-high / 2, -high * 0.2, high / 2], [1.0, 1.06, 0.55])
        p[:, 0] *= k
        p[:, 2] *= k * (1 + 0.06 * np.sin(p[:, 1] * 40))
        handles = [strap([(0, 0.0, z * 0.15), (0, -0.05, z * 0.6), (0, -0.12, z)], 0.03, colour, across=(1, 0, 0.3)) for z in (-wide * 0.22, wide * 0.22)]
        return [of(move(b, at=(0, -0.1 - high / 2, 0)), 0.45)] + [of(h, 0.45) for h in handles]
    white, blue = srgb(232, 234, 236), srgb(64, 128, 190)
    return assemble(bag(white, 0.30, 0.34, 0.17) + bag(srgb(222, 120, 52), 0.22, 0.27, 0.13)[:1] + [left(p) for p in bag(blue, 0.29, 0.33, 0.17)], crease=70)


def backpack():
    """0.46 m high; z = 0 touches the back"""
    grey = srgb(170, 170, 170)
    straps = [strap([(s * 0.1, 0.12, -0.03), (s * 0.105, 0.2, 0.03), (s * 0.11, 0.215, 0.1), (s * 0.125, 0.12, 0.225), (s * 0.15, -0.1, 0.245), (s * 0.175, -0.22, 0.12)], 0.05, BLACK * 1.6) for s in (1, -1)]
    return assemble([of(move(blob((0.32, 0.46, 0.17), grey, 1.0, edge=0.42, around=14, up=9), at=(0, -0.06, -0.1)), 0.75),
                     of(move(blob((0.25, 0.22, 0.09), grey * 0.72, 1.0, edge=0.4, around=12, up=7), at=(0, -0.15, -0.19)), 0.75),
                     of(strap([(0.03, 0.16, -0.08), (0.03, 0.205, -0.09), (-0.03, 0.205, -0.09), (-0.03, 0.16, -0.08)], 0.02, BLACK, across=(0, 0, 1)), 0.8)]
                    + [of(s, 0.8) for s in straps], crease=60)


def phone():
    """at the ear; x is towards the cheek"""
    return assemble([of(box((-0.005, -0.077, -0.037), (0.004, 0.077, 0.037), BLACK * 0.6), 0.25), of(box((0.004, -0.072, -0.033), (0.0055, 0.072, 0.033), srgb(20, 22, 28)), 0.1)])


THINGS = {'rifle': rifle, 'launcher': launcher, 'machinegun': machinegun, 'umbrella': umbrella_open, 'umbrellaClosed': umbrella_closed, 'guitarCase': guitar_case,
          'broom': broom, 'surfboard': surfboard, 'tube': tube, 'beachChair': beach_chair, 'shoppingBags': shopping_bags, 'backpack': backpack, 'phone': phone,
          'longBag': bag_closed, 'longBagOpen': bag_open}

HELD = [0, 0, 0, 0, 0, 0, 1]


def tilt(axis, degrees, at=(0, 0, 0)):
    a = np.radians(degrees) / 2
    return [*map(float, at), *(np.sin(a) * unit(axis)).tolist(), float(np.cos(a))]


SLUNG = tilt(Z, 22, (0.02, 0.05, 0))

# the frame it hangs on, and its place (x, y, z) and turn (quaternion) in that frame for each movement
POSES = {
    'rifle': ('handR', {'*': HELD}),
    # when he aims it lies on the shoulder, not against it
    'launcher': ('handR', {'*': HELD, 'aimRifle': [-0.01, 0.07, -0.02, 0, 0, 0, 1], 'leanWindow': [-0.01, 0.07, -0.02, 0, 0, 0, 1]}),
    'machinegun': ('handR', {'*': HELD}),
    # on the ground it lies on the rim of its canopy
    'umbrella': ('handR', {'*': HELD, 'fall': [0.42, 0, 0, 0, 0, 0, 1], 'lie': [0.42, 0, 0, 0, 0, 0, 1]}),
    # like a stick, the point a little ahead
    'umbrellaClosed': ('handR', {'*': tilt(X, -30), 'fall': HELD, 'lie': HELD}),
    'guitarCase': ('back', {'*': tilt(Z, 24, (0.02, 0.05, 0))}),
    'broom': ('handR', {'*': HELD}),
    'surfboard': ('handR', {'*': HELD}),
    'tube': ('handR', {'*': HELD}),
    'beachChair': ('handR', {'*': HELD}),
    'shoppingBags': ('handR', {'*': HELD}),
    'backpack': ('back', {'*': HELD}),
    'longBag': ('back', {'*': SLUNG}),
    'longBagOpen': ('handR', {'*': HELD}),
    # not in the contract: whoever phones with empty hands has one
    'phone': ('handR', {'*': tilt(X, -28, (0.014, 0.012, 0.004))}),
}

if __name__ == '__main__':
    for k, f in THINGS.items():
        m = f()
        p = m['pos']
        print('%-15s %4d triangles %4d points  size x %.2f y %.2f z %.2f' % (k, len(m['index']) // 3, len(p), *np.ptp(p, axis=0)))
