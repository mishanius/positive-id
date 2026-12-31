"""Pictures as ASTC blocks with all smaller levels, ready for the graphics chip: nothing is unpacked in the browser.

    python3 tools/pack/blocks.py OUT.bin [--block 6x6] [--srgb] [--cover] IN1 IN2 ...        (needs numpy and Pillow)
    from blocks import write_blocks                                                          (with tools/pack on sys.path)

File: 16 bytes head = "PIDB", block width, block height, srgb (0/1), number of levels, then width, height, layers, 0 (16 bit, little-endian);
then the levels from large to small, in each level all layers one after the other. The first row of a picture is v = 0, as in glTF.
src/load/blocks.ts reads it. The encoder is ARM's astcenc (Apache 2.0); it is fetched once into cache/.
"""
import argparse, hashlib, io, math, os, platform, struct, subprocess, sys, tempfile, urllib.request, zipfile
from concurrent.futures import ThreadPoolExecutor
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
VERSION = '5.7.1'
FILES = {'Darwin': ('macos-universal', 'cb2dd75e33fcc12ebaae9e2230649e30da10c152b029a6d2f3440f6d45ed5c45'), 'Linux': ('linux-x64', 'f1d576f0801e7701548da78d782f4bf70dfde3673a238d1a2ac0ebd3511b2f37')}


def encoder():
    folder = f'{HERE}/cache/astcenc'; path = f'{folder}/bin/astcenc'
    if not os.path.exists(path):
        name, wanted = FILES[platform.system()]; data = urllib.request.urlopen(f'https://github.com/ARM-software/astc-encoder/releases/download/{VERSION}/astcenc-{VERSION}-{name}.zip', timeout=120).read()
        assert hashlib.sha256(data).hexdigest() == wanted, 'the encoder is not the official file'
        os.makedirs(folder, exist_ok=True); zipfile.ZipFile(io.BytesIO(data)).extractall(folder)
        if not os.path.exists(path): os.rename(next(f'{folder}/bin/{f}' for f in sorted(os.listdir(f'{folder}/bin')) if f.startswith('astcenc')), path)
        os.chmod(path, 0o755)
    return path


def to_light(v): return np.where(v <= .04045, v / 12.92, ((v + .055) / 1.055) ** 2.4)
def from_light(v): return np.where(v <= .0031308, v * 12.92, 1.055 * np.maximum(v, 1e-9) ** (1 / 2.4) - .055)


def shares(n, m):
    """which share of n old points each of m new ones takes: exact for odd sizes too"""
    edge = np.arange(m + 1) * n / m; low, high = edge[:-1, None], edge[1:, None]; k = np.arange(n)[None]
    return np.clip(np.minimum(high, k + 1) - np.maximum(low, k), 0, None) * m / n


def resize(picture, w, h, srgb):
    """a smaller picture of any size, H x W or H x W x n (uint8), averaged as light where it is a colour; no filter that rings"""
    a = picture.astype(np.float64) / 255; a = to_light(a) if srgb else a; Y, X = shares(a.shape[0], h), shares(a.shape[1], w); a = np.tensordot(Y, a, (1, 0)); a = np.moveaxis(np.tensordot(X, a, (1, 1)), 0, 1)
    return (np.clip(from_light(a) if srgb else a, 0, 1) * 255 + .5).astype(np.uint8)


def levels(picture, srgb, cover):
    """the picture and all smaller ones down to 1 x 1 (uint8). Colours are averaged as light; with `cover` each point counts as much as it covers"""
    h, w = picture.shape[:2]; a = picture.astype(np.float64) / 255; light = np.dstack([to_light(a[..., :3]) if srgb else a[..., :3], a[..., 3:]]); out = [picture]
    while max(w, h) > 1:
        w, h = max(w // 2, 1), max(h // 2, 1); X, Y = shares(picture.shape[1], w), shares(picture.shape[0], h); mean = lambda v: np.einsum('yj,jik,xi->yxk', Y, v, X, optimize=True); plain = mean(light)
        if cover: alpha = plain[..., 3:]; plain[..., :3] = np.where(alpha > 1e-4, mean(light[..., :3] * light[..., 3:]) / np.maximum(alpha, 1e-4), plain[..., :3])
        if srgb: plain[..., :3] = from_light(plain[..., :3])
        out.append((np.clip(plain, 0, 1) * 255 + .5).astype(np.uint8))
    return out


def encode(picture, block, srgb, options, folder, name):
    h, w = picture.shape[:2]; src, dst = f'{folder}/{name}.tga', f'{folder}/{name}.astc'
    with open(src, 'wb') as f: f.write(struct.pack('<BBBHHBHHHHBB', 0, 0, 2, 0, 0, 0, 0, 0, w, h, 32, 0x28)); f.write(picture[..., [2, 1, 0, 3]].tobytes())
    done = subprocess.run([encoder(), '-cs' if srgb else '-cl', src, dst, f'{block[0]}x{block[1]}', '-thorough', '-silent', '-j', '2', *options], capture_output=True, text=True)
    assert done.returncode == 0, done.stdout + done.stderr
    data = open(dst, 'rb').read(); count = math.ceil(w / block[0]) * math.ceil(h / block[1])
    assert data[:4] == b'\x13\xab\xa1\x5c' and tuple(data[4:6]) == tuple(block) and len(data) == 16 + 16 * count, name
    return data[16:]


def write_blocks(path, layers, block=(6, 6), srgb=True, cover=False, options=(), last=None):
    """layers: arrays H x W x 4 (uint8), all of one size. `cover`: alpha is a cut-out. `options`: more words for the encoder, e.g. ('-cw', '1', '2', '1', '1').
    `last`: (level, number of the layer) -> level, just before it is encoded: for data that wants its cover in another channel"""
    layers = [np.ascontiguousarray(v) for v in layers]; h, w = layers[0].shape[:2]
    assert all(v.shape == (h, w, 4) and v.dtype == np.uint8 for v in layers), 'every layer: height x width x 4, uint8, one size'; assert max(w, h) < 65536 and len(layers) < 65536
    encoder(); pyramid = [[last(p, k) if last else p for p in levels(v, srgb, cover)] for k, v in enumerate(layers)]; n = len(pyramid[0])
    with tempfile.TemporaryDirectory() as folder, ThreadPoolExecutor(max(2, (os.cpu_count() or 4) // 2)) as pool:
        jobs = [[pool.submit(encode, pyramid[k][level], block, srgb, options, folder, f'{level}_{k}') for k in range(len(layers))] for level in range(n)]
        body = b''.join(j.result() for level in jobs for j in level)
    data = b'PIDB' + bytes([block[0], block[1], int(srgb), n]) + struct.pack('<4H', w, h, len(layers), 0) + body
    with open(path + '.tmp', 'wb') as f: f.write(data)
    os.replace(path + '.tmp', path)
    return len(data)


def read_picture(path):
    from PIL import Image
    return np.asarray(Image.open(path).convert('RGBA'))


if __name__ == '__main__':
    p = argparse.ArgumentParser(description='pictures as ASTC blocks'); p.add_argument('out'); p.add_argument('pictures', nargs='+'); p.add_argument('--block', default='6x6'); p.add_argument('--srgb', action='store_true'); p.add_argument('--cover', action='store_true'); a = p.parse_args()
    size = write_blocks(a.out, [read_picture(f) for f in a.pictures], tuple(int(v) for v in a.block.split('x')), a.srgb, a.cover); print(a.out, f'{size / 1000:.0f} kB')
