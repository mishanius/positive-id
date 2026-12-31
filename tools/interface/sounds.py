"""Makes public/sounds/sounds.ogg, sounds.mp3 and src/audio/table.ts from the raw voice takes and the recordings in cache/.

Usage: .venv/bin/python sounds.py
Every sound lies in one file, with silence between; the table says where. Voices go through a radio: 300 to 3,000 Hz, compressed,
a little overdriven, with a click at the start and at the end. All effects are recordings (see CREDITS-interface.md), nothing is made by code.
"""
import hashlib
import json
import subprocess
from pathlib import Path

import numpy as np
from scipy.signal import butter, resample_poly, sosfiltfilt

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
RAW, FS, KENNEY = HERE / 'cache/voice', HERE / 'cache/sfx/fs', HERE / 'cache/sfx/kenney/interface'
RATE = 48000
GAP = .25
LINES = json.loads((HERE / 'lines.json').read_text())


def load(path, start=0.0, length=None, chain=None):
    cmd = ['ffmpeg', '-v', 'error', '-ss', str(start), *(['-t', str(length)] if length else []), '-i', str(path), *(['-af', chain] if chain else []), '-f', 'f32le', '-ac', '1', '-ar', str(RATE), '-']
    return np.frombuffer(subprocess.run(cmd, capture_output=True, check=True).stdout, np.float32).astype(np.float64)


def band(x, low, high, order=2):
    if low:
        x = sosfiltfilt(butter(order, low, 'highpass', fs=RATE, output='sos'), x)
    return sosfiltfilt(butter(order, high, 'lowpass', fs=RATE, output='sos'), x) if high else x


db = lambda v: 10 ** (v / 20)
rms = lambda x: np.sqrt((x ** 2).mean() + 1e-12)
loud = lambda x, level: x * db(level) / rms(x)
peak = lambda x, level: x * db(level) / np.abs(x).max()


def fade(x, start=.0, end=.0):
    x = x.copy()
    a, b = int(start * RATE), int(end * RATE)
    if a: x[:a] *= np.sin(np.linspace(0, np.pi / 2, a)) ** 2
    if b: x[-b:] *= np.cos(np.linspace(0, np.pi / 2, b)) ** 2
    return x


def loop(x, length, cross=2.0):
    """A piece that flows into its own beginning, with a margin of itself on both sides for the padding of the codecs."""
    n, c = int(length * RATE), int(cross * RATE)
    y = x[c:c + n].copy()
    t = np.linspace(0, np.pi / 2, c)
    y[-c:] = y[-c:] * np.cos(t) + x[:c] * np.sin(t)
    return y


# ------------------------------------------------------------------------------------------------ the radio
RADIO = {
    'control': 'highpass=f=300,highpass=f=300,lowpass=f=3000,lowpass=f=3000,acompressor=threshold=-26dB:ratio=4:attack=4:release=70:makeup=3',
    # the pilot sits beside you: the same radio, a little closer and cleaner
    'pilot': 'highpass=f=260,highpass=f=260,lowpass=f=3400,lowpass=f=3400,acompressor=threshold=-24dB:ratio=3:attack=5:release=90:makeup=2',
}
hiss = band(load(FS / 'radio-am-759967.ogg', 5.25, .85), 300, 3000)
hiss = loud(hiss / np.maximum(np.convolve(np.abs(hiss), np.ones(4800) / 4800, 'same'), 1e-4), 0)  # even level
key_on = fade(band(load(FS / 'radio-walkie-760245.ogg', 0, .068), 300, 3000), .002, .012)
key_off = fade(band(load(FS / 'radio-end-47646.ogg', .145, .145), 300, 3000), .004, .03)
relay = fade(band(load(FS / 'relay-one-876593.ogg', .012, .034), 250, 3400), .001, .012)


def voice(name):
    who, _, _ = LINES[name]
    x = load(RAW / f'{name}.mp3', chain=RADIO[who])
    n = RATE // 100
    level = np.array([rms(x[i:i + n]) for i in range(0, len(x) - n, n)])
    on = np.where(level > level.max() * db(-32))[0]
    a, b = max(0, on[0] * n - n), min(len(x), (on[-1] + 2) * n)
    # a take that was cut off by the generator gets a short decay instead of a hard edge
    x = fade(x[a:b], .006, .05 if level[on[-1]] > level.max() * db(-24) else .02)
    x = np.tanh(loud(x, -13) * (2.2 if who == 'control' else 1.3))
    active = np.concatenate([x[i:i + n] for i in range(0, len(x) - n, n) if rms(x[i:i + n]) > db(-32) * np.abs(x).max()])
    x = x * db(-19) / rms(active)
    if who == 'control':
        lead = len(key_on) + int(.03 * RATE)
        y = np.zeros(lead + len(x) + int(.03 * RATE) + len(key_off))
        y[:len(key_on)] += loud(key_on, -27)
        y[lead:lead + len(x)] += x
        y[-len(key_off):] += loud(key_off, -28)
        bed = np.resize(np.concatenate([hiss, hiss[::-1]]), len(y))
        y[len(key_on):-len(key_off)] += fade(bed * db(-45), .01, .01)[len(key_on):-len(key_off)]
    else:
        lead = len(relay) + int(.02 * RATE)
        y = np.zeros(lead + len(x) + int(.05 * RATE) + len(relay))
        y[:len(relay)] += peak(relay, -25)
        y[lead:lead + len(x)] += x
        y[-len(relay):] += peak(relay, -30)
    return y


# ------------------------------------------------------------------------------------------------ the effects
def impact():
    """A blast far away over a real city. The same recording an octave lower gives the weight one feels."""
    x = load(FS / 'impact-city-613560.ogg', 5.5, 7.0)
    level = np.sqrt(np.convolve(x ** 2, np.ones(RATE // 8) / (RATE // 8), 'same')) + 1e-4
    x = band(x / level ** .42, 32, 1500)  # the echoes from the houses come forward
    deep = band(resample_poly(load(FS / 'impact-city-613560.ogg', 5.5, 2.6), 2, 1), 28, 110)
    x = peak(x, -8)
    x[:len(deep)] += peak(deep, -4)[:len(x)]
    return peak(fade(x, .004, 3.5), -1.5)


def launch():
    """A real rocket, heard through the hull: the hard start, then it runs away."""
    x = band(load(FS / 'launch-himars-854476.ogg', 0, 3.4), 45, 1600)
    away = np.exp(-np.arange(len(x)) / RATE / .85)
    x = x * away
    return peak(fade(x, .015, 1.2), -3)


def engine():
    x = band(load(FS / 'engine-kodiak-696392.ogg', 33, 20), 42, 1400)
    air = band(load(FS / 'air-rushing-454072.ogg', 20, 20), 180, 2600)
    n = min(len(x), len(air))
    return loop(loud(x[:n], -18) + loud(air[:n], -30), 16)


EFFECTS = {
    'lock': lambda: peak(fade(band(load(FS / 'lock-dslrbeep-740670.ogg'), 300, 5000), .001, .004), -6),
    'laser': lambda: peak(fade(band(load(FS / 'relay-one-876593.ogg', .012), 200, 5500), .001, .01), -4),
    'film': lambda: peak(fade(band(load(FS / 'relay-two-740252.ogg', .034, .05), 300, 6000), .001, .02), -6),
    'press': lambda: peak(fade(load(KENNEY / 'select_002.ogg') if (KENNEY / 'select_002.ogg').exists() else load(next(KENNEY.rglob('select_002.ogg'))), .0005, .004), -6),
    'launch': launch,
    'impact': impact,
}


def main():
    parts, table, at = [], {}, GAP
    parts.append(np.zeros(int(GAP * RATE)))

    def add(name, x):
        nonlocal at
        assert np.abs(x).max() < 1, f'{name} clips'
        assert name not in table, f'two sounds are called {name}'
        table[name] = [round(at, 4), round(len(x) / RATE, 4)]
        parts.extend([x, np.zeros(int(GAP * RATE))])
        at += len(x) / RATE + int(GAP * RATE) / RATE

    for name in LINES:
        add(name, voice(name))
    for name, make in EFFECTS.items():
        add(name, make())
    e, m = engine(), int(.3 * RATE)
    start = at + .3
    add('engine', np.concatenate([e[-m:], e, e[:m]]))
    table['engine'] = [round(start, 4), round(len(e) / RATE, 6)]
    whole = np.concatenate(parts)

    out = ROOT / 'public/sounds'
    out.mkdir(parents=True, exist_ok=True)
    wav = HERE / 'cache/sounds.wav'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-', '-c:a', 'pcm_s16le', str(wav)], input=whole.astype(np.float32).tobytes(), check=True)
    clean = ['-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact']
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(wav), *clean, '-c:a', 'libopus', '-b:a', '44k', '-application', 'audio', str(out / 'sounds.ogg')], check=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(wav), *clean, '-c:a', 'libmp3lame', '-b:a', '64k', '-ar', '44100', str(out / 'sounds.mp3')], check=True)
    mark = hashlib.sha1((out / 'sounds.ogg').read_bytes()).hexdigest()[:8]
    rows = ',\n'.join(f"  {k}: [{v[0]}, {v[1]}]" for k, v in table.items())
    (ROOT / 'src/audio/table.ts').write_text(
        '/** Made by tools/interface/sounds.py: where each sound lies in public/sounds/sounds.ogg and .mp3, start and length in seconds. */\n'
        f"export const VERSION = '{mark}'\nexport const TABLE = {{\n{rows},\n}} as const satisfies Record<string, readonly [number, number]>\nexport type SoundName = keyof typeof TABLE\n")
    size = {f: (out / f).stat().st_size // 1024 for f in ('sounds.ogg', 'sounds.mp3')}
    print(len(table), 'sounds', round(len(whole) / RATE, 1), 's', size, 'KB, together', sum(size.values()))


if __name__ == '__main__':
    main()
