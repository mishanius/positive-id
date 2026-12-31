"""Makes public/textures from CC0 scans of ambientCG and Poly Haven.

    tools/models/.venv/bin/python -I tools/models/textures.py [name ...]

For every surface: <name>_c.webp colour, <name>_n.webp normal (OpenGL, green up), <name>_r.webp red = ambient shade,
green = roughness, blue = height. textures.json: "size" = metres one tile covers, "mean" = average colour, linear 0..1, exactly
what a shader gets on average from the sRGB picture, so `texel / mean * wanted` recolours a surface; "srgb" = the same for people.
"""
import io, json, math, os, subprocess, sys, urllib.request, zipfile
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, 'cache')
OUT = os.path.join(HERE, '..', '..', 'public', 'textures')
N = 1024
# what is written. The ground is drawn from 512 (384 on a phone), and at the narrowest view a pixel is 8 mm: more would only be download
WRITE = 512

# name: source, metres a tile covers, wanted average (sRGB), how much of the large blotches to take out (they show the tiling), contrast
T = {
    'asphalt':        dict(src='Asphalt023L', size=2.5, mean=(122, 120, 117), flat=.8),
    'asphalt_worn':   dict(src='Asphalt027C', size=2.6, mean=(112, 110, 107), flat=.75),
    'concrete':       dict(src='concrete_floor_worn_001', size=3.0, contrast=1.8, mean=(178, 173, 163), flat=.6),
    'concrete_rough': dict(src='Concrete040', size=1.4, mean=(158, 152, 142), flat=.6),
    'pavers_grey':    dict(src='concrete_pavers_02', size=2.0, mean=(156, 152, 145), flat=.6),
    'pavers_red':     dict(src='PavingStones135', size=1.9, mean=(158, 108, 93), flat=.6),
    'pavers_sand':    dict(src='concrete_pavers_03', size=2.0, mean=(184, 164, 134), flat=.6),
    'grass':          dict(src='Grass004', size=1.4, mean=(88, 104, 48), flat=.8),
    'grass_dry':      dict(src='Ground037', size=2.1, mean=(150, 138, 92), flat=.6),
    'soil':           dict(src='dirt_floor', size=2.07, mean=(158, 128, 96), flat=.7),
    'sand':           dict(src='Ground054', size=3.5, mean=(206, 184, 144), flat=.8),
    'sand_ripples':   dict(src='aerial_beach_02', size=20, mean=(200, 178, 139), flat=.5),
    'plaster':        dict(src='white_stucco', size=2.0, mean=(214, 209, 200), flat=.6),
    'stone_cladding': dict(src='sandstone_blocks_08', size=3.0, mean=(204, 188, 158), flat=.5),
    'roof_bitumen':   dict(src='bitumen', size=20, mean=(128, 126, 123), flat=.3),
    'roof_white':     dict(src='Concrete036', size=2.4, mean=(212, 209, 202), flat=.5),
    'roof_tiles':     dict(src='clay_roof_tiles_02', size=2.5, mean=(172, 98, 66), flat=.5),
    'gravel':         dict(src='Gravel022', size=1.5, mean=(168, 161, 148), flat=.7),
    'court':          dict(src='Asphalt029A', size=2.0, mean=(150, 150, 150), flat=.8, grey=True),
    'metal':          dict(src='box_profile_metal_sheet', size=2.0, mean=(176, 180, 182), flat=.5, grey=True),
}
SKIES = {'clear': 'kloofendal_43d_clear_puresky', 'partly_cloudy': 'kloofendal_48d_partly_cloudy_puresky'}
BUDGET = {'c': 90_000, 'n': 90_000, 'r': 45_000}
BEST = {'c': 86, 'n': 88, 'r': 84}


def strict(path, data):
    """json that every browser reads (no NaN), beside its place and then moved"""
    text = json.dumps(data, indent=1, allow_nan=False); open(path + '.tmp', 'w').write(text); os.replace(path + '.tmp', path)


def get(url):
    for i in range(5):
        try: return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'texture-fetch/1.0'}), timeout=40).read()
        except OSError as e: print('again', url, e)
    raise SystemExit('cannot fetch ' + url)


def maps(src):
    """colour, normal, ambient shade, roughness, height of one scan as float arrays 0..1, from the cache or the source"""
    d = os.path.join(CACHE, 'src', src)
    if not os.path.isdir(d):
        os.makedirs(d + '.tmp', exist_ok=True)
        if src[0].isupper():
            z = zipfile.ZipFile(io.BytesIO(get(f'https://ambientcg.com/get?file={src}_1K-JPG.zip')))
            for n in z.namelist():
                for key, tag in dict(c='_Color.jpg', n='_NormalGL.jpg', a='_AmbientOcclusion.jpg', r='_Roughness.jpg', h='_Displacement.jpg').items():
                    if n.endswith(tag): open(f'{d}.tmp/{key}.jpg', 'wb').write(z.read(n))
        else:
            f = json.loads(get('https://api.polyhaven.com/files/' + src))
            for key, tag in dict(c='Diffuse', n='nor_gl', a='AO', r='Rough', h='Displacement').items():
                if tag in f: open(f'{d}.tmp/{key}.jpg', 'wb').write(get(f[tag]['1k']['jpg']['url']))
        os.rename(d + '.tmp', d)
    def load(k, mode, default):
        p = f'{d}/{k}.jpg'
        if not os.path.exists(p): return np.full((N, N) + ((3,) if mode == 'RGB' else ()), default, np.float32)
        im = Image.open(p)
        if im.size != (N, N): im = im.convert(mode).resize((N, N), Image.LANCZOS)
        return np.asarray(im.convert(mode), np.float32) / 255
    return load('c', 'RGB', .5), load('n', 'RGB', .5), load('a', 'L', 1), load('r', 'L', .9), load('h', 'L', .5)


def lin(s): return np.where(s <= .04045, s / 12.92, ((s + .055) / 1.055) ** 2.4)
def srgb(l): return np.where(l <= .0031308, l * 12.92, 1.055 * np.clip(l, 1e-9, None) ** (1 / 2.4) - .055)


def save(a, path, kind):
    """the best WebP under the budget; written beside the target and moved, so nobody ever reads half a file"""
    k = N // WRITE; light = (lambda v: v) if kind != 'c' else lin; dark = (lambda v: v) if kind != 'c' else srgb
    a = dark(light(a.astype(np.float64)).reshape(WRITE, k, WRITE, k, 3).mean((1, 3)))                       # averaged as light, not as numbers
    im = Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8), 'RGB')
    for q in range(BEST[kind], 20, -4):
        b = io.BytesIO(); im.save(b, 'WEBP', quality=q, method=5, use_sharp_yuv=True)
        if b.tell() <= BUDGET[kind]: break
    open(path + '.tmp', 'wb').write(b.getvalue()); os.replace(path + '.tmp', path)
    return b.tell(), q


def make(name, t):
    c, n, a, r, h = maps(t['src'])
    l = lin(c)
    if t.get('grey'): l = np.repeat(l.mean(2, keepdims=True), 3, 2)
    mean = l.reshape(-1, 3).mean(0)
    # large blotches out: divide by the picture blurred over an eighth of the tile (periodic, so the tile stays seamless)
    lum = l.mean(2)
    big = gaussian_filter(lum, N / 8, mode='wrap') / lum.mean()
    l = l / (1 + t['flat'] * (big - 1))[..., None]
    l = l / l.reshape(-1, 3).mean(0)
    k = t.get('contrast', 1)
    if k != 1: l = l ** k; l /= l.reshape(-1, 3).mean(0)
    want = lin(np.array(t['mean'], np.float32) / 255)
    l = l * want
    # what clips at white would shift the average: soft shoulder over 0.8
    over = l > .8; l[over] = .8 + .2 * np.tanh((l[over] - .8) / .2)
    l *= want / l.reshape(-1, 3).mean(0)
    v = n * 2 - 1; v[..., 2] = np.clip(v[..., 2], .05, 1); v /= np.linalg.norm(v, axis=2, keepdims=True)
    v[..., :2] -= v[..., :2].reshape(-1, 2).mean(0)            # a tilted scan would catch the sun like a slope
    v /= np.linalg.norm(v, axis=2, keepdims=True)
    h = (h - np.percentile(h, .5)) / max(1e-3, np.percentile(h, 99.5) - np.percentile(h, .5))
    sizes = [save(srgb(l), f'{OUT}/{name}_c.webp', 'c'), save(v * .5 + .5, f'{OUT}/{name}_n.webp', 'n'),
             save(np.dstack([a, r, h]), f'{OUT}/{name}_r.webp', 'r')]
    back = lin(np.asarray(Image.open(f'{OUT}/{name}_c.webp').convert('RGB'), np.float32) / 255).reshape(-1, 3).mean(0)
    print(f'{name:15s} {t["src"]:26s} {t["size"]:5.1f} m  scan mean {np.round(srgb(mean) * 255).astype(int)}  rough {r.mean():.2f}  '
          f'ao {a.mean():.2f}  slope {np.degrees(np.arccos(v[..., 2])).mean():4.1f}  ' + ' '.join(f'{b // 1000} kB q{q}' for b, q in sizes))
    return {'size': t['size'], 'mean': [round(float(x), 4) for x in back], 'srgb': [int(round(float(x) * 255)) for x in srgb(back)]}


def water():
    """a patch of sea of 12 m, periodic: many small waves around one wind direction, with sharper crests than troughs"""
    rng = np.random.default_rng(7); size = 12.0
    k = np.fft.fftfreq(N, size / N) * 2 * math.pi; kx, ky = np.meshgrid(k, k); kk = np.hypot(kx, ky); kk[0, 0] = 1
    wind = math.radians(25); cosd = (kx * math.cos(wind) + ky * math.sin(wind)) / kk
    amp = kk ** -1.95 * np.exp(-(1.4 / kk) ** 2) * np.exp(-(kk / 150) ** 2) * (.22 + .78 * np.abs(cosd) ** 3); amp[0, 0] = 0
    z = np.fft.ifft2(amp * (rng.normal(size=(N, N)) + 1j * rng.normal(size=(N, N)))).real; z /= z.std()
    z = z + .16 * z * z; Z = np.fft.fft2(z)
    gx, gy = np.fft.ifft2(1j * kx * Z).real, np.fft.ifft2(1j * ky * Z).real
    s = .17 / math.sqrt((gx ** 2 + gy ** 2).mean()); gx *= s; gy *= s
    v = np.dstack([-gx, gy, np.ones_like(gx)]); v /= np.linalg.norm(v, axis=2, keepdims=True)
    print('water_n', save(v * .5 + .5, f'{OUT}/water_n.webp', 'n'))
    return {'size': size, 'mean': [.012, .035, .045], 'srgb': [28, 52, 59]}


def skies():
    info = {}
    for name, src in SKIES.items():
        p = f'{OUT}/sky/{name}.hdr'
        raw = f'{CACHE}/src/{src}.hdr'
        if not os.path.exists(raw):
            f = json.loads(get('https://api.polyhaven.com/files/' + src)); open(raw, 'wb').write(get(f['hdri']['1k']['hdr']['url']))
        f = read_hdr(raw); f = (f[::2, ::2] + f[1::2, ::2] + f[::2, 1::2] + f[1::2, 1::2]) / 4   # half size is enough for reflections
        write_hdr(p + '.tmp', f); os.replace(p + '.tmp', p); assert np.abs(read_hdr(p) - f).max() <= f.max() / 128
        info[name] = {'file': f'sky/{name}.hdr', **sun(f)}
        print('sky', name, os.path.getsize(p) // 1000, 'kB', info[name])
    strict(f'{OUT}/sky/sky.json', info)


def read_hdr(path):
    """Radiance .hdr with run-length coding, channel by channel -> float h, w, 3"""
    b = open(path, 'rb').read(); i = b.index(b'\n\n') + 2; j = b.index(b'\n', i); _, h, _, w = b[i:j].split(); h, w = int(h), int(w)
    d = np.frombuffer(b, np.uint8, offset=j + 1); px = np.zeros((h, w, 4), np.uint8); p = 0
    for y in range(h):
        assert d[p] == 2 and d[p + 1] == 2; p += 4
        for ch in range(4):
            x = 0
            while x < w:
                c = int(d[p]); p += 1
                if c > 128: px[y, x:x + c - 128, ch] = d[p]; p += 1; x += c - 128
                else: px[y, x:x + c, ch] = d[p:p + c]; p += c; x += c
    return px[..., :3] * np.ldexp(1., px[..., 3].astype(int) - 136)[..., None]


def write_hdr(path, f):
    h, w, _ = f.shape; m = f.max(2); e = np.where(m > 1e-32, np.floor(np.log2(np.maximum(m, 1e-32))).astype(int) + 1, -128)
    px = np.dstack([np.clip(f * np.ldexp(256., -e)[..., None], 0, 255).astype(np.uint8), (e + 128).astype(np.uint8)])
    out = bytearray(f'#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y {h} +X {w}\n'.encode())
    for y in range(h):
        out += bytes([2, 2, w >> 8, w & 255])
        for ch in range(4):
            row = px[y, :, ch]; x = 0
            while x < w:
                n = 1
                while x + n < w and n < 127 and row[x + n] == row[x]: n += 1
                if n > 3: out += bytes([128 + n, int(row[x])]); x += n; continue
                k = x + 1                                        # a stretch without a run of four
                while k < w and k - x < 128 and not (k + 3 < w and row[k] == row[k + 1] == row[k + 2] == row[k + 3]): k += 1
                out += bytes([k - x]) + row[x:k].tobytes(); x = k
    open(path, 'wb').write(out)


def sun(f):
    """where the sun stands in the picture: u 0..1 from the left edge, height in degrees; and the brightness without it"""
    h, w, _ = f.shape; lum = f @ (.2126, .7152, .0722); y, x = np.unravel_index(lum.argmax(), lum.shape)
    return {'sunU': round((x + .5) / w, 4), 'sunElevation': round(90 - 180 * (y + .5) / h, 1), 'sunPeak': round(float(lum.max())),
            'skyMedian': [round(float(v), 3) for v in np.median(f[:h // 2].reshape(-1, 3), 0)]}


if __name__ == '__main__':
    os.makedirs(OUT + '/sky', exist_ok=True)
    path = f'{OUT}/textures.json'; table = json.load(open(path)) if os.path.exists(path) else {}
    names = sys.argv[1:] or [*T, 'water_n', 'sky']
    with ProcessPoolExecutor(5) as ex:
        jobs = {n: ex.submit(skies) if n == 'sky' else ex.submit(water) if n == 'water_n' else ex.submit(make, n, T[n]) for n in names}
        for n, j in jobs.items():
            if j.result(): table[n] = j.result()
    strict(path, {k: table[k] for k in [*T, 'water_n'] if k in table})
    total = sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(OUT) for f in fs)
    print('total', round(total / 1e6, 2), 'MB'); assert total < 9e6, 'textures over 9 MB'
