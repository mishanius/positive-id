"""How well does every text stand out? Usage: .venv/bin/python contrast.py FOLDER [part of the name]

For each picture with its .json from shots.mjs: the colour of the letters against the pixels directly around them (their outline or
what is behind them), as a WCAG contrast ratio. Below 4.5 is a fault. Exit code 1 when there is one.
"""
import json
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import binary_dilation, maximum_filter, minimum_filter

NEED = 4.5


def light(rgb):
    c = np.asarray(rgb, float) / 255
    c = np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
    return c @ np.array([.2126, .7152, .0722])


def main():
    folder, part = Path(sys.argv[1]), sys.argv[2] if len(sys.argv) > 2 else ''
    worst, bad, count = {}, 0, 0
    for f in sorted(p for p in folder.glob('*.json') if part in p.stem):
        d = json.loads(f.read_text())
        im = np.asarray(Image.open(f.with_suffix('.png')).convert('RGB')).astype(float)
        for t in d['texts']:
            x0, y0, x1, y1 = [int(round(v * d['dpr'])) for v in t['box']]
            pad = 3
            a = im[max(0, y0 - pad):y1 + pad, max(0, x0 - pad):x1 + pad]
            if a.size == 0: continue
            want = np.array([float(v) for v in re.findall(r'[\d.]+', t['colour'])[:3]])
            # the letters: the pixels nearest to the colour asked for (opacity makes them paler, so the nearest are taken)
            far = np.abs(a - want).sum(2)
            near = far <= np.percentile(far, 1) + 14
            if near.sum() < 8: continue
            # the rim of the letters, and the darkest and the lightest pixel within one and a half CSS pixels of it: that is the outline
            rim, l = near & binary_dilation(~near), light(a)
            reach = 2 * round(1.5 * d['dpr']) + 1
            fill = np.median(l[near])
            dark, pale = np.median(minimum_filter(l, reach)[rim]), np.median(maximum_filter(l, reach)[rim])
            ratio = max((fill + .05) / (dark + .05), (pale + .05) / (fill + .05))
            count += 1
            if t['text'] not in worst or ratio < worst[t['text']][0]: worst[t['text']] = (ratio, f.stem)
            if ratio < NEED: bad += 1
    for text, (ratio, where) in sorted(worst.items(), key=lambda v: v[1][0])[:int(sys.argv[3]) if len(sys.argv) > 3 else 25]:
        print(f'{"LOW " if ratio < NEED else "    "}{ratio:5.1f}  {text:42s} {where}')
    print(f'{count} texts measured, {bad} under {NEED}')
    sys.exit(bad > 0)


if __name__ == '__main__':
    main()
