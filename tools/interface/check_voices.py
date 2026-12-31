"""Does every radio line say exactly its words, and does it end cleanly?

Usage: uvx --index-url https://pypi.org/simple --from mlx-whisper python check_voices.py FOLDER [name ...]
FOLDER holds NAME.mp3, .wav or .ogg for the names in lines.json. Exit code 1 when a line is wrong.
"""
import json
import re
import subprocess
import sys
from pathlib import Path

import mlx_whisper
import numpy as np

HERE = Path(__file__).parent
RATE = 16000
lines = json.loads((HERE / 'lines.json').read_text())
folder, names = Path(sys.argv[1]), sys.argv[2:] or list(lines)
NUMBERS = {'1': 'one', '2': 'two', '3': 'three', '5': 'five', '10': 'ten'}
words = lambda t: [NUMBERS.get(w, w) for w in re.findall(r"[a-z0-9']+", t.lower().replace('’', "'"))]


def load(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-f', 'f32le', '-ac', '1', '-ar', str(RATE), '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).copy()


def pitch(a):
    n, found = int(.04 * RATE), []
    loud = max(np.sqrt((a[i:i + n] ** 2).mean()) for i in range(0, len(a) - n, n // 2))
    for i in range(0, len(a) - n, n // 2):
        x = a[i:i + n] - a[i:i + n].mean()
        if np.sqrt((x ** 2).mean()) > loud * .25:
            c = np.correlate(x, x, 'full')[n - 1:]
            k = RATE // 400 + int(np.argmax(c[RATE // 400:RATE // 60]))
            if c[k] > .5 * c[0]:
                found.append(RATE / k)
    return (np.median(found), np.std(found)) if found else (0, 0)


bad = 0
for name in names:
    path = next((p for e in ('mp3', 'wav', 'ogg') if (p := folder / f'{name}.{e}').exists()), None)
    if not path:
        print(f'{name:10s} NO FILE'); bad += 1; continue
    a = load(path)
    heard = mlx_whisper.transcribe(np.concatenate([a, np.zeros(RATE // 2, np.float32)]), path_or_hf_repo='mlx-community/whisper-large-v3-turbo', language='en', condition_on_previous_text=False)['text']
    n = RATE // 50
    level = np.array([np.sqrt((a[i:i + n] ** 2).mean() + 1e-12) for i in range(0, len(a) - n, n)])
    on = np.where(20 * np.log10(level / level.max()) > -32)[0]
    tail = 20 * np.log10(level[-3:].max() / level.max())
    ok = words(heard) == words(lines[name][2])
    bad += not ok
    p, q = pitch(a)
    print(f'{"ok " if ok else "BAD"} {name:10s} {len(a) / RATE:5.2f} s, speech {on[0] / 50:4.2f} to {on[-1] / 50 + .02:4.2f}, tail {tail:5.0f} dB, pitch {p:3.0f} +-{q:3.0f}  {heard.strip()!r}')
print(f'{len(names) - bad} of {len(names)} right')
sys.exit(bad > 0)
