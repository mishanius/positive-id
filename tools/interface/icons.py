"""Draws the icons of the home screen: the open cross in the four corners of the lock, on dark green-black. Usage: .venv/bin/python icons.py"""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'public/icons'
OWN, WHITE, TOP, LOW = (61, 242, 201), (255, 255, 255), (12, 38, 32), (2, 12, 10)
S = 4  # drawn larger and made small again


def shapes(scale):
    """Rectangles x0, y0, x1, y1 and their colour, in a square of 512 whose middle is 256."""
    out = []
    a, leg, w = 146, 82, 25  # half side of the gate, length and width of its corners
    for sx in (-1, 1):
        for sy in (-1, 1):
            out.append((sx * a, sy * a, sx * (a - leg), sy * (a - w), OWN))
            out.append((sx * a, sy * a, sx * (a - w), sy * (a - leg), OWN))
    gap, arm, t = 30, 62, 8
    for x, y in ((0, -1), (0, 1), (-1, 0), (1, 0)):
        out.append((x * gap - (t if y else 0), y * gap - (t if x else 0), x * (gap + arm) + (t if y else 0), y * (gap + arm) + (t if x else 0), WHITE))
    out.append((-9, -9, 9, 9, OWN))
    return [(*(256 + v * scale for v in r[:4]), r[4]) for r in out]


def icon(size, scale=1.0):
    n = 512 * S
    im = Image.new('RGB', (1, 256))
    for y in range(256):
        im.putpixel((0, y), tuple(round(a + (b - a) * y / 255) for a, b in zip(TOP, LOW)))
    im = im.resize((n, n), Image.BICUBIC)
    d = ImageDraw.Draw(im)
    for x0, y0, x1, y1, c in shapes(scale):
        d.rectangle([min(x0, x1) * S, min(y0, y1) * S, max(x0, x1) * S - 1, max(y0, y1) * S - 1], fill=c)
    return im.resize((size, size), Image.LANCZOS)


def svg():
    rects = ''.join(f'<path d="M{min(x0, x1):g} {min(y0, y1):g}H{max(x0, x1):g}V{max(y0, y1):g}H{min(x0, x1):g}z" fill="#{c[0]:02x}{c[1]:02x}{c[2]:02x}"/>' for x0, y0, x1, y1, c in shapes(1.25))
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="96" fill="#04110e"/>{rects}</svg>\n'


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    # a maskable icon loses its corners to a circle of 80 per cent: everything has to lie inside
    for name, size, scale in (('icon-512', 512, 1.12), ('icon-192', 192, 1.12), ('icon-32', 32, 1.45), ('apple-touch-icon', 180, 1.0), ('icon-maskable-512', 512, .92)):
        icon(size, scale).save(OUT / f'{name}.png', optimize=True)
        print(name, (OUT / f'{name}.png').stat().st_size, 'bytes')
    (OUT / 'icon.svg').write_text(svg())
