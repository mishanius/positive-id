"""The pictures of all people as finished blocks for the graphics chips of phones: colour.bin, mask.bin, relief.bin.

The phone never sees more than 512 pixels of a person's picture, and mask and relief are soft: half of that is enough. Where no
triangle of a body looks, every block is the same grey one: it packs to nothing.
"""
import os
import struct
import sys

import numpy as np
from PIL import Image

from cast import CAST
from meshes import ATLAS
from pictures import encoded
from rig import CACHE
from strips import LENGTH, corners_of

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '../pack'))
from blocks import write_blocks  # noqa: E402

BLOCK = 8
LAST = 3  # the game stops at this level of the colour: smaller ones would mix the parts of the picture
# one colour for the whole block, as the format defines it
GREY = b'\xfc\xfd' + b'\xff' * 6 + struct.pack('<4H', 32768, 32768, 32768, 65535)


def half(a, keen=False):
    """half the size; `keen` keeps the edges of folds as sharp as the smaller picture can"""
    h, w = a.shape[:2]
    if not keen:
        return a.reshape(h // 2, 2, w // 2, 2, *a.shape[2:]).mean((1, 3))
    return np.dstack([np.asarray(Image.fromarray(a[..., k].astype(np.float32)).resize((w // 2, h // 2), Image.Resampling.LANCZOS)) for k in range(a.shape[2])])


def seen(uv, size, margin=2):
    """which texels of a picture of this size some triangle reads: uv [triangle, corner, 2]"""
    out = np.zeros((size, size), bool)
    p = uv * size - 0.5
    lo, hi = np.clip(np.floor(p.min(1) - 1), 0, size - 1).astype(int), np.clip(np.ceil(p.max(1) + 1), 0, size - 1).astype(int)
    for (a, b, c), l, h in zip(p, lo, hi):
        x, y = np.meshgrid(np.arange(l[0], h[0] + 1), np.arange(l[1], h[1] + 1))
        inside = np.ones(x.shape, bool)
        turn = np.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) or 1
        for s, e in ((a, b), (b, c), (c, a)):
            d = e - s
            inside &= turn * (d[0] * (y - s[1]) - d[1] * (x - s[0])) >= -0.75 * max(np.hypot(*d), 1e-6)
        out[l[1]:h[1] + 1, l[0]:h[0] + 1] |= inside
    for _ in range(margin):
        g = out.copy()
        g[1:] |= out[:-1]
        g[:-1] |= out[1:]
        g[:, 1:] |= out[:, :-1]
        g[:, :-1] |= out[:, 1:]
        out = g
    return out


def blank(path, needed, last):
    """puts the grey block wherever `needed` says that nobody looks. needed(layer, size) -> texels"""
    a = bytearray(open(path, 'rb').read())
    count, (w, _, layers) = a[7], struct.unpack('<3H', a[8:14])
    at, gone, all_ = 16, 0, 0
    for level in range(count):
        size = max(w >> level, 1)
        n = -(-size // BLOCK)
        for layer in range(layers):
            if level <= last:
                m = np.zeros((n * BLOCK, n * BLOCK), bool)
                m[:size, :size] = needed(layer, size)
                use = m.reshape(n, BLOCK, n, BLOCK).any((1, 3)).reshape(-1)
            else:
                use = np.zeros(n * n, bool)
            for k in np.nonzero(~use)[0]:
                a[at + 16 * k:at + 16 * k + 16] = GREY
            gone, all_ = gone + int((~use).sum()), all_ + n * n
            at += n * n * 16
    assert at == len(a)
    with open(path + '.part', 'wb') as f:
        f.write(a)
    os.replace(path + '.part', path)
    return gone / all_


def pack(out, table, levels):
    """table: the corners of all bodies, levels: for each person first strip and number of strips"""
    uv = []
    for c in CAST:
        t = np.concatenate([table[a * LENGTH:(a + n) * LENGTH] for a, n in levels[c['id']]])
        t = t[corners_of(np.arange(len(t)).reshape(-1, LENGTH))][..., 2]
        uv.append(np.stack([t & 65535, t >> 16], -1) / 65535)
    painted = [np.load(f'{CACHE}/painted/{c["id"]}.npz') for c in CAST]
    byte = lambda v: np.uint8(np.round(np.clip(v, 0, 1) * 255))
    full = lambda a: np.dstack([a, np.ones(a.shape[:2])])
    masks = [half(p['mask'] / 255) for p in painted]
    maps = {
        'colour': ([byte(full(encoded(half(p['rgb'], True)))) for p in painted], True, ()),
        'mask': ([byte(full(half(m))) for m in masks], False, ()),
        # two numbers fit the format best as grey and alpha
        'relief': ([byte(np.dstack([s[..., :1]] * 3 + [s[..., 1:]])) for s in (half(p['slope'], True) * 0.5 + 0.5 for p in painted)], False, ('-ssw', 'ra')),
    }
    x, y, w, h = (np.array(ATLAS['opacity']) / 1024).tolist()
    known = {}

    def needed(layer, size, hair=False):
        if (layer, size) not in known:
            known[layer, size] = seen(uv[layer], size)
        m = known[layer, size]
        if hair:  # under the holes between the hairs nobody sees a colour
            k = masks[layer].shape[0] // size
            hole = (masks[layer][..., 0] * masks[layer][..., 1]).reshape(size, k, size, k).min((1, 3)) if k else None
            if hole is not None:
                m = m.copy()
                box = (slice(int(y * size), int((y + h) * size)), slice(int(x * size), int((x + w) * size)))
                m[box] &= hole[box] < 0.97
        return m

    for name, (pictures, srgb, options) in maps.items():
        path = f'{out}/{name}.bin'
        size = write_blocks(path, pictures, (BLOCK, BLOCK), srgb, options=options)
        share = blank(path, lambda k, s: needed(k, s, name == 'colour'), LAST if name == 'colour' else LAST - 1)
        print('%s.bin: %d pixels, %.0f KB, %.0f%% of the blocks are empty' % (name, pictures[0].shape[0], size / 1024, 100 * share), flush=True)
