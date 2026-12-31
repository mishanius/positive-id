"""the pictures of the test page: known colours, one-pixel stripes, a real one; writes into the folder given"""
import os, sys
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')); from blocks import write_blocks, levels, to_light
out = sys.argv[1]; os.makedirs(out, exist_ok=True); N = 96
bars = np.zeros((N, N, 4), np.uint8); bars[..., 3] = 255
for i, c in enumerate([(255, 0, 0), (0, 255, 0), (0, 0, 255), (128, 128, 128), (30, 60, 120), (200, 180, 140), (255, 255, 255), (0, 0, 0)]): bars[(i // 4) * 48:(i // 4 + 1) * 48, (i % 4) * 24:(i % 4 + 1) * 24, :3] = c
stripes = np.zeros((N, N, 4), np.uint8); stripes[..., 3] = 255; stripes[:, ::2, :3] = 255                                # black and white, one pixel each: grey only if averaged as light
leaf = np.zeros((N, N, 4), np.uint8); leaf[:, :, :3] = (90, 160, 40); y, x = np.mgrid[0:N, 0:N]; hole = ((x // 4 + y // 4) % 2) == 0; leaf[..., 3] = 255; leaf[hole] = (255, 0, 255, 0)   # what is cut away is pink: it must not show
print(write_blocks(f'{out}/srgb.bin', [bars, stripes, bars[::-1].copy()], (6, 6), True), write_blocks(f'{out}/data.bin', [bars, stripes], (8, 8), False), write_blocks(f'{out}/cover.bin', [leaf], (6, 6), True, True), write_blocks(f'{out}/flat.bin', [bars], (8, 8), True))
# odd sizes keep their average
v = np.random.default_rng(1).integers(0, 256, (45, 77, 4), np.uint8); v[..., 3] = 255; l = levels(v, True, False); assert [p.shape[:2] for p in l] == [(45, 77), (22, 38), (11, 19), (5, 9), (2, 4), (1, 2), (1, 1)]
assert abs(to_light(l[-1][0, 0, :3] / 255) - to_light(v[..., :3] / 255).mean((0, 1))).max() < .006; print('levels good')
