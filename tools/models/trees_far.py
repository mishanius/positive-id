"""Photographs the detailed trees for the far level and writes all files of the shapes (run trees.py first).

    tools/models/.venv/bin/python -I tools/models/trees_far.py [photos|files]

Every shape is drawn from AZ directions round it and at two heights of the camera: 32 strips of nine pictures, all trees at the same number of dots a metre.
Two pages without light, one above the other in one flat picture, as blocks for phones (far.bin) and as far.webp for computers:
above  red = tone of the leaf (0..1.2), green = shade, blue = matter: under 0.2 wood, 0.3 dry leaf, 0.5 to 1 leaf from old to young
below  red, blue = direction of the surface in the picture (right, up), green = cover
trees.bin holds the simple shapes and, as `about`, where each strip lies and how large it is; trees_near.bin holds the detailed shapes.
"""
import json, math, os, sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '..', '..', 'public', 'trees'); CACHE = os.path.join(HERE, 'cache'); sys.path[:0] = [HERE, os.path.join(HERE, '..', 'pack')]
from blocks import write_blocks
from buffers import write_meshes

AZ, EL, EDGE = 9, (36, 57), 3
# dots a metre: the largest at which the pictures are shown (FROM in src/view/objects/trees.ts), low things from nearer by
DOTS, DOTS_LOW = 8.5, 14


def shapes(level):
    raw = np.load(f'{CACHE}/trees.npz'); return {k[:-2][:-2]: tuple(raw[f'{k[:-2]}/{i}'] for i in range(5)) for k in raw.files if k.endswith(f'_{level}/0')}


def views():
    """object space: right, up and towards the camera, for every column"""
    for e in EL:
        for k in range(AZ): a, h = 2 * math.pi * k / AZ, math.radians(e); to = np.array([math.sin(a) * math.cos(h), math.sin(h), math.cos(a) * math.cos(h)]); right = np.cross((0, 1, 0), to); right /= np.linalg.norm(right); yield np.array([right, np.cross(to, right), to])


def shelves(sizes, wide):
    """strips (width, height) on a page of that width, the high ones first: height of the page, and the corner of each strip"""
    left, at, y = sorted(range(len(sizes)), key=lambda i: (-sizes[i][1], -sizes[i][0])), {}, 0
    while left:
        x, high = 0, sizes[left[0]][1]
        for i in list(left):
            if x + sizes[i][0] <= wide: at[i] = (x, y); x += sizes[i][0]; left.remove(i)
        y += high
    return y, at


def photos():
    import bpy
    trees = shapes(0); V = list(views()); strips = []
    for n, (p, *_) in trees.items():
        dots = DOTS_LOW if n[:4] in ('bush', 'hedg') else DOTS
        for e in range(len(EL)):
            q = np.concatenate([p @ R.T for R in V[e * AZ:(e + 1) * AZ]]); half, low, high = np.abs(q[:, 0]).max(), q[:, 1].min(), q[:, 1].max()
            # whole blocks of eight dots for each picture, so that no block holds two trees
            strips.append(dict(name=n, e=e, size=[round(float(v), 3) for v in (half, low, high)], w=math.ceil((2 * half * dots + 2 * EDGE) / 8) * 8, h=math.ceil(((high - low) * dots + 2 * EDGE) / 8) * 8))
    sizes = [(s['w'] * AZ, s['h']) for s in strips]; W = min(range(max(w for w, _ in sizes), 2049, 8), key=lambda w: w * shelves(sizes, w)[0]); H, places = shelves(sizes, W); info = {'page': [W, H], 'edge': EDGE, 'shapes': {}}
    P, N, UV, C, T, D, at = [], [], [], [], [], [], 0
    for i, s in enumerate(strips):
        p, nn, uv, c, t = trees[s['name']]; half, low, high = s['size']; w, h = s['w'], s['h']; left, top = places[i]; info['shapes'].setdefault(s['name'], []).append([*s['size'], left, top, w, h])
        # depth is flat and the reach of the shade short: both in the proportion for which the look was tuned, 74 dots for each tree
        k = math.sqrt((w - 2 * EDGE) * (h - 2 * EDGE)) / 74
        for col, R in enumerate(V[s['e'] * AZ:(s['e'] + 1) * AZ]):
            q = p @ R.T; x = (q[:, 0] / half * .5 + .5) * (w - 2 * EDGE) + EDGE + left + col * w; y = (q[:, 1] - low) / (high - low) * (h - 2 * EDGE) + EDGE + H - top - h
            P.append(np.column_stack([x, y, q[:, 2] * k])); N.append(nn @ R.T); UV.append(uv); C.append(c); T.append(t + at); D.append(np.full(len(p), 20 * k)); at += len(p)
    P, N, UV, C, T, D = (np.concatenate(v) for v in (P, N, UV, C, T, D)); print(len(T), 'triangles', W, 'x', H, 'filled', round(sum(a * b for a, b in sizes) / W / H, 2))
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; me = bpy.data.meshes.new('all'); me.vertices.add(len(P)); me.vertices.foreach_set('co', P.astype(np.float32).reshape(-1)); me.loops.add(len(T) * 3); me.loops.foreach_set('vertex_index', T.astype(np.int32).reshape(-1)); me.polygons.add(len(T)); me.polygons.foreach_set('loop_start', np.arange(len(T)) * 3); me.update()
    me.attributes.new('n', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', N.astype(np.float32).reshape(-1)); me.attributes.new('uvs', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', np.column_stack([UV[:, 0], 1 - UV[:, 1], np.zeros(len(UV))]).astype(np.float32).reshape(-1)); me.attributes.new('c', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', C[:, :3].astype(np.float32).reshape(-1)); me.attributes.new('m', 'FLOAT', 'POINT').data.foreach_set('value', C[:, 3].astype(np.float32)); me.attributes.new('d', 'FLOAT', 'POINT').data.foreach_set('value', D.astype(np.float32))
    o = bpy.data.objects.new('all', me); sc.collection.objects.link(o); m = bpy.data.materials.new('m'); me.materials.append(m); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); L = t.links.new
    def node(kind, *ins, **kw):
        n = t.nodes.new('ShaderNode' + kind)
        for k, v in kw.items(): setattr(n, k, v)
        for i, v in enumerate(ins):
            if v is None: continue
            if hasattr(v, 'node'): L(v, n.inputs[i])
            else: n.inputs[i].default_value = v
        return n
    mt = lambda op, *a, clamp=False: node('Math', *a, operation=op, use_clamp=clamp).outputs[0]
    attr = lambda k: node('Attribute', attribute_name=k); im = bpy.data.images.load(os.path.abspath(f'{OUT}/leaves.webp')); im.colorspace_settings.name = 'Non-Color'; tex = node('TexImage', attr('uvs').outputs['Vector'], image=im); d = node('SeparateColor', tex.outputs[0]).outputs; c = node('SeparateXYZ', attr('c').outputs['Vector']).outputs; matter = attr('m').outputs['Fac']; n = node('SeparateXYZ', attr('n').outputs['Vector']).outputs
    leafy = mt('GREATER_THAN', matter, .6); see = mt('MAXIMUM', mt('GREATER_THAN', d[1], .42), mt('SUBTRACT', 1., leafy)); tone = mt('DIVIDE', mt('MULTIPLY', d[0], mt('MULTIPLY_ADD', c[2], .68, .62)), 1.2)
    y = mt('ADD', mt('MULTIPLY', d[2], .6), mt('MULTIPLY', c[2], .55)); y = mt('MULTIPLY_ADD', mt('DIVIDE', mt('SUBTRACT', y, .45), .5, clamp=True), .5, .5)
    dry = mt('MULTIPLY', leafy, mt('LESS_THAN', matter, .85)); wood = mt('LESS_THAN', matter, .4); blue = mt('ADD', mt('MULTIPLY', dry, .3), mt('ADD', mt('MULTIPLY', wood, .06), mt('MULTIPLY', y, mt('SUBTRACT', 1., mt('ADD', dry, wood)))))
    # the light that finds its way between the leaves, over 2 m
    ao = node('AmbientOcclusion', None, attr('d').outputs['Fac'], samples=8, only_local=False); shade = mt('MULTIPLY', c[0], mt('MULTIPLY_ADD', ao.outputs['AO'], .75, .3), clamp=True)
    first = node('CombineColor', tone, shade, blue).outputs[0]; half = lambda v: mt('MULTIPLY_ADD', v, .5, .5); second = node('CombineColor', half(n[0]), half(n[2]), half(n[1])).outputs[0]
    emit = node('Emission', first); mix = node('MixShader', see, node('BsdfTransparent').outputs[0], emit.outputs[0]); L(mix.outputs[0], node('OutputMaterial').inputs[0])
    cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.ortho_scale = max(W, H); cam.clip_end = 400; co = bpy.data.objects.new('c', cam); co.location = (W / 2, H / 2, 200); sc.collection.objects.link(co); sc.camera = co
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 64; sc.cycles.use_denoising = False; sc.cycles.use_adaptive_sampling = False; sc.cycles.transparent_max_bounces = 128; sc.cycles.max_bounces = 0; sc.cycles.pixel_filter_type = 'BOX'; sc.cycles.filter_width = 1.; sc.render.film_transparent = True; sc.render.resolution_x, sc.render.resolution_y = W, H; sc.view_settings.view_transform = 'Raw'; sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_depth = '32'; sc.render.image_settings.color_mode = 'RGBA'
    out = []
    for k, src in enumerate((first, second)):
        L(src, emit.inputs[0]); f = os.path.abspath(f'{CACHE}/far_{k}.exr'); sc.render.filepath = f; bpy.ops.render.render(write_still=True); i = bpy.data.images.load(f); a = np.zeros(W * H * 4, np.float32); i.pixels.foreach_get(a); out.append(a.reshape(H, W, 4)[::-1])
    a, b = out; cover = a[..., 3]; full = [v[..., :3] / np.maximum(v[..., 3:], 1e-4) for v in out]
    from scipy.ndimage import uniform_filter
    for r in (1, 2, 4, 8): # what lies beside a tree takes its colour, so that no edge gets dark
        w = uniform_filter(np.where(cover > .02, cover, 0), 2 * r + 1)[..., None]
        for v in full: s = uniform_filter(np.where(cover[..., None] > .02, v * cover[..., None], 0), (2 * r + 1, 2 * r + 1, 1)); gap = (cover <= .02)[..., None] & (w > 1e-3); v[:] = np.where(gap, s / np.maximum(w, 1e-3), v)
        cover = np.where((cover <= .02) & (w[..., 0] > 1e-3), .0201, cover)
    cover = a[..., 3]; full[1][..., 1] = cover; far = [np.clip(v, 0, 1) for v in full]; bare = cover <= .02; hit = cover > .5
    # where there is no tree at all, one quiet tone: it packs away
    far[0][bare & (w[..., 0] <= 1e-3)] = far[0][hit].mean(0); far[1][bare & (w[..., 0] <= 1e-3)] = (.5, 0, .5)
    np.savez(f'{CACHE}/far.npz', pages=(np.stack(far) * 255 + .5).astype(np.uint8), info=np.array(json.dumps(info)))
    print('cover', round(float(cover.mean()), 3), 'tone', round(float(far[0][..., 0][hit].mean() * 1.2), 3), 'shade', round(float(far[0][..., 1][hit].mean()), 3))


def files():
    raw = np.load(f'{CACHE}/far.npz'); (a, b), info = raw['pages'], json.loads(str(raw['info'])); cover = b[..., 1]
    f = f'{OUT}/far.webp'; Image.fromarray(np.vstack([a, b])).save(f + '.tmp', 'WEBP', quality=80, method=6, use_sharp_yuv=True); os.replace(f + '.tmp', f); print('far.webp', os.path.getsize(f) // 1000, 'kB'); info['page'][1] = 2 * len(a)
    # in the smaller levels every dot counts as much as it covers; after that the cover goes to its channel, in the lower half
    lower = lambda v: np.arange(len(v))[:, None] >= len(v) / 2; size = write_blocks(f'{OUT}/far.bin', [np.vstack([np.dstack([v, cover]) for v in (a, b)])], (8, 8), False, True, last=lambda v, _: np.dstack([v[..., 0], np.where(lower(v), v[..., 3], v[..., 1]), v[..., 2], np.full_like(v[..., 3], 255)])); print('far.bin', size // 1000, 'kB')
    write_meshes(f'{OUT}/trees.bin', {k: (*v, None) for k, v in shapes(1).items()}, 16, info, grain=16, turns=31, shades=51); write_meshes(f'{OUT}/trees_near.bin', {k: (*v, None) for k, v in shapes(0).items()}, 16, grain=32, turns=15, shades=31)


if __name__ == '__main__':
    what = sys.argv[1:] or ['photos', 'files']
    if 'photos' in what: photos()
    if 'files' in what: files()
