"""Meshes as finished buffers in one file: the browser hands them to the graphics chip as they are (src/view/objects/files.ts reads them).

File: "PIDG", length of the json (32 bit, little-endian), json, then the buffers. json: metres = what 32767 stands for, buffers = name -> first byte, bytes
(from the end of the json, all on multiples of 4), meshes = name -> first index, number of indices, about = whatever the drawing code wants to know.
Buffers for all meshes together: place = x, y, z, part (16 bit), normal = x, y, z, 0 (8 bit), uv (16 bit), colour = r, g, b, a (8 bit), index (16 bit, or 32
where there are more than 65,536 corners).
"""
import gzip, json, os, struct
import numpy as np


def order(t, size=24):
    """triangles that share corners one after the other: the chip works out fewer corners, and the file packs better"""
    n = len(t); near = [[] for _ in range(t.max() + 1)]
    for i, (a, b, c) in enumerate(t.tolist()): near[a].append(i); near[b].append(i); near[c].append(i)
    rows, done, out, cache, start = t.tolist(), np.zeros(n, bool), [], [], 0
    while len(out) < n:
        best, score = -1, 0
        for v in cache:
            for i in near[v]:
                if not done[i]: s = sum(x in cache for x in rows[i]) * 100 - len(near[v]); best, score = (i, s) if s > score or best < 0 else (best, score)
            if score > 250: break
        if best < 0:
            while done[start]: start += 1
            best = start
        done[best] = True; out.append(best)
        for v in rows[best]:
            if v in cache: cache.remove(v)
            cache.insert(0, v)
        del cache[size:]
        for v in rows[best]: near[v] = [i for i in near[v] if i != best]
    return t[out]


def write_meshes(path, meshes, metres, about=None, grain=8, turns=63, shades=85):
    """meshes: name -> (places V x 3, normals V x 3, uv V x 2, colours V x 4 (all 0..1), triangles T x 3, part V or None). What nobody sees packs away:
    `grain`: places on a grid of so many units (at 8 m and 8 units that is 2 mm); `turns`, `shades`: steps from 0 to 1 of the normals and colours"""
    streams, index, table, base = {k: [] for k in ('place', 'normal', 'uv', 'colour')}, [], {}, 0
    for name, (p, n, uv, c, t, part) in meshes.items():
        assert np.isfinite(p).all() and np.abs(p).max() < metres, (name, float(np.abs(p).max())); assert uv.min() >= -1e-6 and uv.max() <= 1 + 1e-6, name
        P = np.round(p / metres * 32767 / grain) * grain; part = np.zeros(len(p)) if part is None else part
        rows = np.column_stack([P, part, np.round(np.round(n * turns) * 127 / turns), np.round(np.round(uv * 2048) * 65535 / 2048), np.round(np.round(c * shades) * 255 / shades)]).astype(np.int64); t = np.asarray(t)
        _, first, inv = np.unique(rows, axis=0, return_index=True, return_inverse=True); t = inv.reshape(-1)[t]; rows = rows[first]; t = t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]
        # corners in the order of their first use
        t = order(t)
        used, at = np.unique(t.reshape(-1), return_index=True); queue = used[np.argsort(at)]; new = np.zeros(len(rows), np.int64); new[queue] = np.arange(len(queue)); rows = rows[queue]; t = new[t]
        streams['place'].append(rows[:, :4].astype('<i2')); streams['normal'].append(np.column_stack([rows[:, 4:7], np.zeros(len(rows), np.int64)]).astype(np.int8)); streams['uv'].append(rows[:, 7:9].astype('<u2')); streams['colour'].append(rows[:, 9:13].astype(np.uint8))
        table[name] = [sum(len(i) for i in index), t.size]; index.append((t + base).reshape(-1)); base += len(rows)
    parts = {**{k: np.concatenate(v).tobytes() for k, v in streams.items()}, 'index': np.concatenate(index).astype('<u2' if base <= 65536 else '<u4').tobytes()}; at, where, body = 0, {}, []
    for k, b in parts.items(): where[k] = [at, len(b)]; b += b'\0' * (-len(b) % 4); body.append(b); at += len(b)
    text = json.dumps({'metres': metres, 'buffers': where, 'meshes': table, 'about': about}, separators=(',', ':'), allow_nan=False).encode(); text += b' ' * (-len(text) % 4)
    data = b'PIDG' + struct.pack('<I', len(text)) + text + b''.join(body)
    open(path + '.tmp', 'wb').write(data); os.replace(path + '.tmp', path)
    print(f'{os.path.basename(path)}: {len(table)} meshes, {base} corners, {sum(len(i) for i in index) // 3} triangles, {len(data) / 1000:.0f} kB, {len(gzip.compress(data, 6)) / 1000:.0f} kB packed')
