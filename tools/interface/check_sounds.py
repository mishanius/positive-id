"""Cuts every sound out of the finished files again, the way the game does it, and measures it: level, ends, the seam of the loop.
With --speech it writes the radio lines to cache/check/ for check_voices.py."""
import re
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
RATE = 48000
table = {m[1]: (float(m[2]), float(m[3])) for m in re.finditer(r'  (\w+): \[([\d.]+), ([\d.]+)\]', (HERE.parents[1] / 'src/audio/table.ts').read_text())}
level = lambda x: 20 * np.log10(np.sqrt((x ** 2).mean()) + 1e-9)
faults = 0
for kind in ('ogg', 'mp3'):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(HERE.parents[1] / f'public/sounds/sounds.{kind}'), '-f', 'f32le', '-ac', '1', '-ar', str(RATE), '-'], capture_output=True, check=True).stdout
    a = np.frombuffer(raw, np.float32)
    rows = []
    for name, (start, length) in table.items():
        x, before = a[int(start * RATE):int((start + length) * RATE)], a[int((start - .2) * RATE):int((start - .03) * RATE)]
        top = 20 * np.log10(np.abs(x).max() + 1e-9)
        rows.append((name, length, top, level(x)))
        if name != 'engine' and level(before) > -60: faults += 1; print(kind, name, 'no silence before it:', round(level(before)))
        if top > -.3: faults += 1; print(kind, name, 'too loud', round(top, 1))
    if kind == 'ogg':
        for i in range(0, len(rows), 4): print('   '.join(f'{n:9s} {d:5.2f}s {p:5.1f} {r:5.1f}' for n, d, p, r in rows[i:i + 4]))
    s, d = table['engine']; i, n = int(s * RATE), round(d * RATE)
    seam = level(a[i:i + 9600] - a[i + n:i + n + 9600]) - level(a[i:i + 9600])
    print(kind, f'{len(a) / RATE:.1f} s, seam of the engine loop {seam:.0f} dB')
    if '--speech' in sys.argv and kind == 'ogg':
        out = HERE / 'cache/check'; out.mkdir(exist_ok=True)
        for name, (start, length) in table.items():
            with wave.open(str(out / f'{name}.wav'), 'wb') as w:
                w.setnchannels(1); w.setsampwidth(2); w.setframerate(RATE); w.writeframes((a[int(start * RATE):int((start + length) * RATE)] * 32767).astype(np.int16).tobytes())
print('faults:', faults); sys.exit(faults > 0)
