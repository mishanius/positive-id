"""All photographed surfaces of the city as one file of finished blocks: public/city/skins.bin, for phones.

    python3 tools/city/skins.py        (after a change of the pictures in public/textures; needs numpy and Pillow)

Each surface is divided by its mean (0.5 = the mean): the shader decides how bright and what colour something is, the photograph only says how it
varies. Slow changes are taken out, they are what gives a repeated picture away. rgb: colour, alpha: height. src/view/city/textures.ts does the same
in the page for computers that cannot read such blocks.
"""
import json, os, re, subprocess, sys
import numpy as np
from PIL import Image

ROOT = os.path.abspath(f'{os.path.dirname(os.path.abspath(__file__))}/../..')
sys.path.insert(0, f'{ROOT}/tools/pack')
from blocks import from_light, to_light, write_blocks  # noqa: E402

SIDE, BLOCK, FIELDS = 512, (8, 8), 8
PICTURES, OUT = f'{ROOT}/public/textures', f'{ROOT}/public/city'
LAYERS = re.findall(r"'(\w+)'", re.search(r'LAYERS = \[(.*?)\]', open(f'{ROOT}/src/view/city/textures.ts').read(), re.S).group(1))


def light(name):
    """the picture as linear light, in the size of the file"""
    a = to_light(np.asarray(Image.open(name).convert('RGB')).astype(np.float64) / 255); k = a.shape[0] // SIDE
    return a.reshape(SIDE, k, SIDE, k, 3).mean((1, 3)) if a.shape[0] == a.shape[1] == k * SIDE else np.dstack([np.asarray(Image.fromarray(a[..., i].astype(np.float32)).resize((SIDE, SIDE), Image.LANCZOS)) for i in range(3)])


def surface(name, metres):
    a = light(f'{PICTURES}/{name}_c.webp'); cell = SIDE // FIELDS
    fields = a.reshape(FIELDS, cell, FIELDS, cell, 3).mean((1, 3)); mean = fields.mean((0, 1))
    # the mean of the surroundings, smoothly from field to field and across the edge
    g = np.arange(SIDE) / cell - .5; i = np.floor(g).astype(int); f = (g - i)[:, None]; i, j = i % FIELDS, (i + 1) % FIELDS
    rows = fields[i] * (1 - f[..., None]) + fields[j] * f[..., None]; near = rows[:, i] * (1 - f[None]) + rows[:, j] * f[None]
    # the pictures taken from the air cover 20 m: their slow changes are real stains and stay
    even = .15 if metres > 8 else .7
    v = from_light(np.clip(a / np.maximum(1e-4, (1 - even) * mean + even * near) / 2, 0, 1))
    rest = f'{PICTURES}/{name}_r.webp'
    high = np.asarray(Image.open(rest).convert('RGB').resize((SIDE, SIDE), Image.BOX))[..., 2] / 255 if os.path.exists(rest) else np.clip((v ** 2.2).sum(-1) / 3, 0, 1)
    return (np.dstack([v, high]) * 255 + .5).astype(np.uint8)


if __name__ == '__main__':
    info = json.load(open(f'{PICTURES}/textures.json')); os.makedirs(OUT, exist_ok=True)
    size = write_blocks(f'{OUT}/skins.bin', [surface(n, info.get(n, {}).get('size', 2)) for n in LAYERS], BLOCK, True)
    subprocess.run(['node', '--experimental-strip-types', '--no-warnings', f'{ROOT}/tools/city/inputs.ts', 'skins'], check=True)
    print(f'skins.bin: {len(LAYERS)} surfaces of {SIDE} x {SIDE}, {size / 1e6:.2f} MB')
