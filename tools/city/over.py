"""The small picture of all the ground as finished blocks: public/city/over.bin. It is what a phone shows of the ground before it has painted the
first page itself, and far outside the centre.

    GPU_RUN="command that runs a script on a graphics chip" python3 tools/city/over.py
    python3 tools/city/over.py picture.png                        (painted already, by `send` of the test page: north is up)

The command gets the script tools/city/over.mjs and SIDE, and in its environment DIST (the page), OUT (where the picture has to go) and REPO.
Run it after finish.ts and skins.py: the picture shows what they have made.
"""
import os, shutil, subprocess, sys, tempfile
import numpy as np
from PIL import Image

ROOT = os.path.abspath(f'{os.path.dirname(os.path.abspath(__file__))}/../..')
sys.path[:0] = [f'{ROOT}/tools/pack']
from blocks import write_blocks  # noqa: E402

SIDE, BLOCK, OUT = 1024, (8, 8), f'{ROOT}/public/city'


def paint(folder):
    page = f'{folder}/page'
    subprocess.run(['npx', 'vite', 'build', 'src/view/city/dev', '--config', 'src/view/city/dev/vite.config.ts', '--outDir', page, '--emptyOutDir', '--logLevel', 'warn'], cwd=ROOT, check=True)
    for d in ('city', 'world', 'textures'): shutil.copytree(f'{ROOT}/public/{d}', f'{page}/{d}')
    subprocess.run([*os.environ['GPU_RUN'].split(), 'tools/city/over.mjs', str(SIDE)], cwd=ROOT, check=True, env={**os.environ, 'REPO': ROOT, 'DIST': page, 'OUT': folder})
    return f'{folder}/over.rgba'


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as folder:
        # the first row of a file of blocks is the south
        a = np.asarray(Image.open(sys.argv[1]).convert('RGBA'))[::-1].copy() if len(sys.argv) > 1 else np.fromfile(paint(folder), np.uint8).reshape(SIDE, SIDE, 4).copy()
    assert a.shape == (SIDE, SIDE, 4)
    assert a[..., :3].std() > 15, 'the picture is empty: it was painted before the ground had been loaded'
    a[..., 3] = 255
    size = write_blocks(f'{OUT}/over.bin', [a], BLOCK, True)
    subprocess.run(['node', '--experimental-strip-types', '--no-warnings', f'{ROOT}/tools/city/inputs.ts', 'over'], check=True)
    print(f'over.bin: {SIDE} x {SIDE}, {size / 1e6:.2f} MB')
