"""One picture, one mask and one relief per person.

Picture: body, head and hair cards together, 1,024 pixels. Only skin keeps its colour. Clothes, hair and shoes are reduced to
folds, strands and shade in grey with a mean of 0.4, because the game gives every person colours of another choice.
Mask, 512 pixels: red 1 = no cloth (skin, hair, shoes), green 1 = lower garment, or a hole between hairs where red is 1 too,
blue 1 = bare skin. It is a file of its own because some browsers lose colour where a picture's alpha is 0.
Relief, 1,024 x 512, grey: the slope of folds to the right in its left half, downwards in its right half.
"""
import os

import numpy as np
from PIL import Image

from meshes import ATLAS
from rig import BODY, CACHE

SIZE = 1024
MEAN = 0.4


def linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def encoded(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def lab(rgb):
    """sRGB 0..1 -> CIE Lab: distances as the eye sees them"""
    x = linear(rgb) @ np.array([[0.4124, 0.2126, 0.0193], [0.3576, 0.7152, 0.1192], [0.1805, 0.0722, 0.9505]]) / np.array([0.9505, 1, 1.089])
    f = np.where(x > 0.008856, np.cbrt(np.maximum(x, 1e-9)), 7.787 * x + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def atlas(source):
    """the pictures of the library in their places; alpha is the density of the hair"""
    out = np.zeros((SIZE, SIZE, 4), np.float32)
    out[..., 3] = 1
    for part, (x, y, w, h) in ATLAS.items():
        path = f'{CACHE}/pictures/{source}/{part}_color.tga'
        if not os.path.exists(path):
            continue
        im = Image.open(path).convert('RGBA')
        a = np.asarray(im.resize((w - 2, h - 2), Image.Resampling.BOX), np.float32) / 255
        out[y:y + h, x:x + w] = np.pad(a, ((1, 1), (1, 1), (0, 0)), 'edge')
    return out


def openness(full, n=72):
    """How much of the sky around a point is free, 0..1: dark in armpits, under the chin, in deep folds and under hems"""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    from meshes import rays
    tree = BVHTree.FromPolygons([tuple(p) for p in full['pos']], [tuple(map(int, t)) for t in full['tri'][full['part'] != 'opacity']])
    normal = np.zeros_like(full['pos'])
    for k in range(3):
        np.add.at(normal, full['tri'][:, k], full['nor'][:, k])
    normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-9)
    ds, out = rays(n), np.ones(len(normal))
    for i, (p, m) in enumerate(zip(full['pos'], normal)):
        c = ds @ m
        some = c > 0.08
        free = [tree.ray_cast(Vector(p + m * 0.004), Vector(d), 0.35)[0] is None for d in ds[some]]
        out[i] = (c[some] * free).sum() / c[some].sum()
    return out


def unwrap(full, per_point):
    """for every texel: which triangle lies there, where on the body, on which bone, and a value given per point"""
    owner = np.full((SIZE, SIZE), -1, np.int32)
    place = np.zeros((SIZE, SIZE, 3), np.float32)
    value = np.ones((SIZE, SIZE), np.float32)
    at = per_point[full['tri']]
    p = full['pos'][full['tri']]
    for t, uv in enumerate(full['uv'] * SIZE - 0.5):
        lo, hi = np.floor(uv.min(0) - 0.8).astype(int), np.ceil(uv.max(0) + 0.8).astype(int)
        lo, hi = np.clip(lo, 0, SIZE - 1), np.clip(hi, 0, SIZE - 1)
        xs, ys = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1))
        a, b, c = uv
        d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(d) < 1e-9:
            continue
        u = ((b[1] - c[1]) * (xs - c[0]) + (c[0] - b[0]) * (ys - c[1])) / d
        v = ((c[1] - a[1]) * (xs - c[0]) + (a[0] - c[0]) * (ys - c[1])) / d
        slack = 0.7 / max(np.sqrt(abs(d)), 0.7)
        inside = (u >= -slack) & (v >= -slack) & (u + v <= 1 + slack)
        yy, xx = ys[inside], xs[inside]
        owner[yy, xx] = t
        inner = np.stack([u[inside], v[inside], 1 - u[inside] - v[inside]], 1)
        place[yy, xx] = inner @ p[t]
        value[yy, xx] = np.clip(inner, 0, 1) @ at[t]
    bone = full['w'][full['tri']].sum(1).argmax(1)
    return owner, place, np.where(owner >= 0, bone[owner], -1), value


def bones(*names):
    return [i for i, b in enumerate(BODY) if any(b.endswith(n) for n in names)]


def blur(a, r=1):
    for axis in (0, 1):
        a = sum(np.roll(a, k, axis) for k in range(-r, r + 1)) / (2 * r + 1)
    return a


def classes(colour, owner, place, bone, look):
    """own colour, lower garment, bare skin: three maps of 0 and 1"""
    c = lab(colour[..., :3])
    y = place[..., 1]
    used = owner >= 0
    x0, y0, w, h = ATLAS['head']
    head = np.zeros_like(used)
    head[y0:y0 + h, x0:x0 + w] = True
    x0, y0, w, h = ATLAS['opacity']
    cards = np.zeros_like(used)
    cards[y0:y0 + h, x0:x0 + w] = True
    body = used & ~head & ~cards
    near = lambda ref: np.sqrt(((c - ref) * [0.45, 1.0, 1.0]) ** 2 @ np.ones(3))
    # the hands tell what colour the skin has
    hand = body & np.isin(bone, bones('Hand', 'Fingers'))
    tone = np.median(c[hand], axis=0)
    bare = np.isin(bone, bones('Hand', 'Fingers', 'Neck', 'Head', 'Clavicle', 'Spine2', *look.get('bare', ())))
    skin = body & bare & (blur(near(tone), 1) < look.get('skin', 13))
    skin |= hand & (near(tone) < 28)
    face = head & used
    cheek = face & (place[..., 2] > np.quantile(place[..., 2][face], 0.8)) & (abs(place[..., 0]) < 0.05)
    tone_face = np.median(c[cheek], axis=0)
    # hair starts above the brow and behind the ears; eyes and lips stay part of the warm face
    p = place - np.array([0, look['brow'], 0])
    scalp = face & ((p[..., 1] > 0.012) | (p[..., 2] < np.quantile(place[..., 2][face], 0.45)))
    hair = scalp & (blur(near(tone_face), 1) > look.get('hair', 11))
    skin |= face & ~hair
    if look.get('covered'):
        # a knitted mask: only a strip over the eyes is open; the rest counts as hair and gets its colour
        eyes = (p[..., 1] > -0.047) & (p[..., 1] < 0.006) & (place[..., 2] > 0.045) & (abs(place[..., 0]) < 0.056)
        skin &= ~face | eyes
        hair = face & ~eyes
    shoe = body & ~skin & np.isin(bone, bones('Foot', 'Toe')) & (y < look.get('shoe', 0.13))
    # shirt or trousers: far from the belt by height, near it by colour, when the colours differ
    top, bottom = look.get('zone', (1.1, 0.8))
    cloth = body & ~skin & ~shoe
    limb = np.isin(bone, bones('UpperArm', 'Forearm', 'Hand', 'Fingers', 'Clavicle'))
    lower = cloth & (y < look.get('waist', 0.97)) & ~limb
    a, b = cloth & ((y > top) | limb), cloth & (y < bottom) & ~limb
    if a.any() and b.any():
        ra, rb = np.median(c[a], axis=0), np.median(c[b], axis=0)
        if np.linalg.norm(ra - rb) > 14:
            mid = cloth & (y <= top) & (y >= bottom) & ~limb
            lower = b | (mid & (blur(near(rb) - near(ra), 2) < 0))
    own = used & (skin | shoe | hair | cards)
    return own, lower & ~own, skin, shoe


def relief(source):
    """In the library green points up (measured: only then the slopes belong to one surface), in our picture v runs down."""
    half = np.zeros((SIZE // 2, SIZE // 2, 2), np.float32)
    for part in ('body', 'head', 'extra'):
        path = f'{CACHE}/pictures/{source}/{part}_normal.tga'
        if os.path.exists(path):
            x, y, w, h = (v // 2 for v in ATLAS[part])
            half[y:y + h, x:x + w] = np.asarray(Image.open(path).convert('RGB').resize((w, h), Image.Resampling.BOX), np.float32)[..., :2] / 127.5 - 1
    return half * [1, -1]


def spread(maps, used):
    """empty texels take the value of the nearest used one, so nothing dark shines in from outside"""
    used = used.copy()
    maps = [m.copy() for m in maps]
    for _ in range(40):
        if used.all():
            break
        n = np.zeros(used.shape, np.float32)
        sums = [np.zeros_like(m) for m in maps]
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            u = np.roll(used, (dy, dx), (0, 1))
            n += u
            for s, m in zip(sums, maps):
                s += np.roll(m, (dy, dx), (0, 1)) * (u[..., None] if m.ndim == 3 else u)
        new = ~used & (n > 0)
        for s, m in zip(sums, maps):
            m[new] = (s[new].T / n[new]).T
        used |= new
    for m in maps:
        m[~used] = m[used].mean(0)
    return maps


def paint(source, full, look, out):
    colour = atlas(source)
    owner, place, bone, free = unwrap(full, openness(full))
    used = owner >= 0
    own, lower, skin, shoe = classes(colour, owner, place, bone, look)
    rgb = linear(colour[..., :3])
    light = rgb @ np.array([0.2126, 0.7152, 0.0722])
    # painted folds are soft: from far away they need more depth to be seen at all
    folds = look.get('folds', 1.35)
    for garment, power in ((used & ~own & ~lower, folds), (used & lower, 1.3), (own & ~skin & ~shoe, 0.6 if look.get('covered') else 1.15), (own & ~skin & shoe, 0.9)):
        if garment.any():
            # a print on the chest is flattened, folds stay
            v = light[garment] / max(np.median(light[garment]), 1e-3)
            rgb[garment] = np.clip(MEAN * v ** power, 0.05, 0.92)[:, None]
    # half of the shade is in the painting already
    rgb *= (1 - 0.42 * (1 - np.clip(blur(free, 2), 0, 1)) ** 1.25)[..., None]
    hole = np.zeros(used.shape, np.float32)
    x, y, w, h = ATLAS['opacity']
    hole[y:y + h, x:x + w] = 1 - colour[y:y + h, x:x + w, 3]
    if hole.any():
        # hair colour runs on under the holes
        solid = used.copy()
        solid[y:y + h, x:x + w] = colour[y:y + h, x:x + w, 3] > 0.5
    else:
        solid = used
    rgb, = spread([rgb.astype(np.float32)], solid)
    own, lower, skin = spread([own.astype(np.float32), lower.astype(np.float32), skin.astype(np.float32)], used)
    lower = np.maximum(lower, hole)
    # worn things (gear.py): a rig takes the colour of the trousers, darker; a hat gets its own from the game
    x, y, w, h = ATLAS['extra']
    at = (slice(y, y + h), slice(x, x + w))
    rgb[at], own[at], lower[at], skin[at] = MEAN * look.get('gear', 1.0), 0, 'gear' in look, 0
    os.makedirs(os.path.dirname(out), exist_ok=True)
    byte = lambda v: np.uint8(np.round(np.clip(v, 0, 1) * 255))
    slope, masks = relief(source), np.stack([own, lower, skin], -1)
    Image.fromarray(byte(encoded(rgb))).save(out + '.webp', quality=80, method=6)
    Image.fromarray(byte(masks)).resize((SIZE // 2, SIZE // 2), Image.Resampling.BOX).save(out + '_mask.webp', lossless=True, method=6)
    Image.fromarray(byte(np.concatenate([slope[..., 0], slope[..., 1]], 1) * 0.5 + 0.5)).save(out + '_relief.webp', quality=76, method=6)
    # the finished pictures are kept: packed.py makes the blocks for phones of them
    os.makedirs(f'{CACHE}/painted', exist_ok=True)
    np.savez_compressed(f'{CACHE}/painted/{os.path.basename(out)}.npz', rgb=rgb.astype(np.float16), mask=byte(masks), slope=slope.astype(np.float16))
    return dict(own=float((own > 0.5)[used].mean()), lower=float((lower > 0.5)[used].mean()), skin=float((skin > 0.5)[used].mean()))
