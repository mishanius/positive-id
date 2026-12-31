"""A plain glTF 2.0 binary writer: named meshes, no scene tricks, no generator tag."""
import json
import os
import struct

import numpy as np

TYPES = {np.dtype('float32'): 5126, np.dtype('uint16'): 5123, np.dtype('uint8'): 5121, np.dtype('int8'): 5120, np.dtype('uint32'): 5125}
KINDS = {1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4'}


def write(path, meshes):
    """meshes: name -> dict of glTF attribute name -> array (n, k), and 'index'. Whole-number colours, normals, uv and
    weights are stored as 0..1 or -1..1."""
    blob, views, accs, out = bytearray(), [], [], []

    def add(a, target, normalized=False, bounds=False):
        a = np.ascontiguousarray(a)
        k = 1 if a.ndim == 1 else a.shape[1]
        while len(blob) % 4:
            blob.append(0)
        views.append(dict(buffer=0, byteOffset=len(blob), byteLength=a.nbytes, target=target))
        acc = dict(bufferView=len(views) - 1, componentType=TYPES[a.dtype], count=len(a), type=KINDS[k])
        if normalized:
            acc['normalized'] = True
        if bounds:
            acc |= dict(min=[float(x) for x in a.min(0)], max=[float(x) for x in a.max(0)])
        accs.append(acc)
        blob.extend(a.tobytes())
        return len(accs) - 1

    quantized = False
    for name, m in meshes.items():
        attr = {}
        for k, a in m.items():
            if k == 'index':
                continue
            whole = a.dtype != np.float32
            if k == 'NORMAL' and whole:
                a, quantized = np.concatenate([a[:, :3], np.zeros((len(a), 1), a.dtype)], 1), True
                # three bytes and one of padding: the stride keeps the graphics chip happy
                while len(blob) % 4:
                    blob.append(0)
                views.append(dict(buffer=0, byteOffset=len(blob), byteLength=a.nbytes, byteStride=4, target=34962))
                accs.append(dict(bufferView=len(views) - 1, componentType=TYPES[a.dtype], count=len(a), type='VEC3', normalized=True))
                blob.extend(a.tobytes())
                attr[k] = len(accs) - 1
                continue
            attr[k] = add(a, 34962, whole and k != 'JOINTS_0', k == 'POSITION')
        out.append(dict(name=name, primitives=[dict(attributes=attr, indices=add(m['index'], 34963))]))
    g = dict(asset=dict(version='2.0'), scene=0, scenes=[dict(nodes=list(range(len(out))))],
             nodes=[dict(name=m['name'], mesh=i) for i, m in enumerate(out)], meshes=out, accessors=accs, bufferViews=views,
             buffers=[dict(byteLength=len(blob))])
    if quantized:
        g |= dict(extensionsUsed=['KHR_mesh_quantization'], extensionsRequired=['KHR_mesh_quantization'])
    j = json.dumps(g, separators=(',', ':')).encode()
    j += b' ' * (-len(j) % 4)
    blob.extend(b'\0' * (-len(blob) % 4))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + '.part', 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(j) + 8 + len(blob)))
        f.write(struct.pack('<I4s', len(j), b'JSON') + j + struct.pack('<I4s', len(blob), b'BIN\0') + blob)
    os.replace(path + '.part', path)


def read(path):
    """the same back into arrays, for the checks"""
    with open(path, 'rb') as f:
        d = f.read()
    n = struct.unpack('<I', d[12:16])[0]
    g, b = json.loads(d[20:20 + n]), d[28 + n:]
    kinds = {v: k for k, v in TYPES.items()}

    def arr(i):
        a = g['accessors'][i]
        v = g['bufferViews'][a['bufferView']]
        k = {v: k for k, v in KINDS.items()}[a['type']]
        t = kinds[a['componentType']]
        step = v.get('byteStride', k * t.itemsize)
        raw = np.frombuffer(b, np.uint8, v['byteLength'], v['byteOffset']).reshape(a['count'], step)[:, :k * t.itemsize]
        x = np.frombuffer(raw.tobytes(), t).reshape(a['count'], k)
        return x / np.iinfo(t).max if a.get('normalized') else x

    return {m['name']: {k: arr(i) for k, i in m['primitives'][0]['attributes'].items()} | dict(index=arr(m['primitives'][0]['indices'])[:, 0])
            for m in g['meshes']}
