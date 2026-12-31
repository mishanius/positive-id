"""Photographs the detailed trees for the far level (run trees.py first).

    tools/models/.venv/bin/python -I tools/models/trees_far.py

Every shape is drawn from AZ directions round it and at two heights of the camera, side by side: one row for each shape. Two pictures without light:
far_a.webp  red = tone of the leaf (0..1.2), green = shade, blue = matter: under 0.2 wood, 0.3 dry leaf, 0.5 to 1 leaf from old to young
far_b.webp  red, blue = direction of the surface in the picture (right, up), green = cover
far.json    per shape: half width and lowest and highest point in the picture for each height, in metres at scale 1
"""
import json, math, os, sys
import bpy
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '..', '..', 'public', 'trees'); RAW = os.path.join(HERE, 'cache', 'raw')
AZ, EL, PX, EDGE = 9, (36, 57), 80, 3


def strict(path, data):
    """json that every browser reads (no NaN), beside its place and then moved"""
    text = json.dumps(data, indent=1, allow_nan=False); open(path + '.tmp', 'w').write(text); os.replace(path + '.tmp', path)


def read():
    j = json.load(open(f'{RAW}/trees.json')); b = open(f'{RAW}/trees.bin', 'rb').read(); out = {}
    for m in j['meshes']:
        if m['name'].endswith('_0'): g = lambda a: np.frombuffer(b, np.float32, m['vertices'] * m['attributes'][a][1], m['attributes'][a][0]).reshape(m['vertices'], -1); out[m['name'][:-2]] = (g('POSITION'), g('NORMAL'), g('TEXCOORD_0'), g('COLOR_0'), np.frombuffer(b, np.uint32, m['triangles'] * 3, m['index']).reshape(-1, 3))
    return out


def views():
    """object space: right, up and towards the camera, for every column"""
    for e in EL:
        for k in range(AZ): a, h = 2 * math.pi * k / AZ, math.radians(e); to = np.array([math.sin(a) * math.cos(h), math.sin(h), math.cos(a) * math.cos(h)]); right = np.cross((0, 1, 0), to); right /= np.linalg.norm(right); yield np.array([right, np.cross(to, right), to])


def main():
    trees = read(); names = list(trees); W, H = PX * AZ * len(EL), PX * len(names); V = list(views()); info = {}
    P, N, UV, C, T, at = [], [], [], [], [], 0
    for row, n in enumerate(names):
        p, nn, uv, c, t = trees[n]; size = []
        for e in range(len(EL)): q = np.concatenate([p @ R.T for R in V[e * AZ:(e + 1) * AZ]]); size.append([round(float(np.abs(q[:, 0]).max()), 3), round(float(q[:, 1].min()), 3), round(float(q[:, 1].max()), 3)])
        info[n] = size
        for col, R in enumerate(V):
            w, y0, y1 = size[col // AZ]; q = p @ R.T; x = (q[:, 0] / w * .5 + .5) * (PX - 2 * EDGE) + EDGE + col * PX; y = (q[:, 1] - y0) / (y1 - y0) * (PX - 2 * EDGE) + EDGE + (len(names) - 1 - row) * PX
            P.append(np.column_stack([x, y, q[:, 2]])); N.append(nn @ R.T); UV.append(uv); C.append(c); T.append(t + at); at += len(p)
    P, N, UV, C, T = (np.concatenate(v) for v in (P, N, UV, C, T)); print(len(T), 'triangles', W, 'x', H)
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; me = bpy.data.meshes.new('all'); me.vertices.add(len(P)); me.vertices.foreach_set('co', P.astype(np.float32).reshape(-1)); me.loops.add(len(T) * 3); me.loops.foreach_set('vertex_index', T.astype(np.int32).reshape(-1)); me.polygons.add(len(T)); me.polygons.foreach_set('loop_start', np.arange(len(T)) * 3); me.update()
    me.attributes.new('n', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', N.astype(np.float32).reshape(-1)); me.attributes.new('uvs', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', np.column_stack([UV[:, 0], 1 - UV[:, 1], np.zeros(len(UV))]).astype(np.float32).reshape(-1)); me.attributes.new('c', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', C[:, :3].astype(np.float32).reshape(-1)); me.attributes.new('m', 'FLOAT', 'POINT').data.foreach_set('value', C[:, 3].astype(np.float32))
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
    attr = lambda k: node('Attribute', attribute_name=k); im = bpy.data.images.load(f'{OUT}/leaves.webp'); im.colorspace_settings.name = 'Non-Color'; tex = node('TexImage', attr('uvs').outputs['Vector'], image=im); d = node('SeparateColor', tex.outputs[0]).outputs; c = node('SeparateXYZ', attr('c').outputs['Vector']).outputs; matter = attr('m').outputs['Fac']; n = node('SeparateXYZ', attr('n').outputs['Vector']).outputs
    leafy = mt('GREATER_THAN', matter, .6); see = mt('MAXIMUM', mt('GREATER_THAN', d[1], .42), mt('SUBTRACT', 1., leafy)); tone = mt('DIVIDE', mt('MULTIPLY', d[0], mt('MULTIPLY_ADD', c[2], .68, .62)), 1.2)
    y = mt('ADD', mt('MULTIPLY', d[2], .6), mt('MULTIPLY', c[2], .55)); y = mt('MULTIPLY_ADD', mt('DIVIDE', mt('SUBTRACT', y, .45), .5, clamp=True), .5, .5)
    dry = mt('MULTIPLY', leafy, mt('LESS_THAN', matter, .85)); wood = mt('LESS_THAN', matter, .4); blue = mt('ADD', mt('MULTIPLY', dry, .3), mt('ADD', mt('MULTIPLY', wood, .06), mt('MULTIPLY', y, mt('SUBTRACT', 1., mt('ADD', dry, wood)))))
    # the light that finds its way between the leaves, over 2 m
    ao = node('AmbientOcclusion', None, 20., samples=8, only_local=False); shade = mt('MULTIPLY', c[0], mt('MULTIPLY_ADD', ao.outputs['AO'], .75, .3), clamp=True)
    first = node('CombineColor', tone, shade, blue).outputs[0]; half = lambda v: mt('MULTIPLY_ADD', v, .5, .5); second = node('CombineColor', half(n[0]), half(n[2]), half(n[1])).outputs[0]
    emit = node('Emission', first); mix = node('MixShader', see, node('BsdfTransparent').outputs[0], emit.outputs[0]); L(mix.outputs[0], node('OutputMaterial').inputs[0])
    cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.ortho_scale = W; cam.clip_end = 400; co = bpy.data.objects.new('c', cam); co.location = (W / 2, H / 2, 200); sc.collection.objects.link(co); sc.camera = co
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 64; sc.cycles.use_denoising = False; sc.cycles.use_adaptive_sampling = False; sc.cycles.transparent_max_bounces = 128; sc.cycles.max_bounces = 0; sc.cycles.pixel_filter_type = 'BOX'; sc.cycles.filter_width = 1.; sc.render.film_transparent = True; sc.render.resolution_x, sc.render.resolution_y = W, H; sc.view_settings.view_transform = 'Raw'; sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_depth = '32'; sc.render.image_settings.color_mode = 'RGBA'
    out = []
    for k, src in enumerate((first, second)):
        L(src, emit.inputs[0]); f = f'{RAW}/far_{k}.exr'; sc.render.filepath = f; bpy.ops.render.render(write_still=True); i = bpy.data.images.load(f); a = np.zeros(W * H * 4, np.float32); i.pixels.foreach_get(a); out.append(a.reshape(H, W, 4)[::-1])
    a, b = out; cover = a[..., 3]; full = [v[..., :3] / np.maximum(v[..., 3:], 1e-4) for v in out]
    from scipy.ndimage import uniform_filter
    for r in (1, 2, 4, 8): # what lies beside a tree takes its colour, so that no edge gets dark
        w = uniform_filter(np.where(cover > .02, cover, 0), 2 * r + 1)[..., None]
        for v in full: s = uniform_filter(np.where(cover[..., None] > .02, v * cover[..., None], 0), (2 * r + 1, 2 * r + 1, 1)); gap = (cover <= .02)[..., None] & (w > 1e-3); v[:] = np.where(gap, s / np.maximum(w, 1e-3), v)
        cover = np.where((cover <= .02) & (w[..., 0] > 1e-3), .0201, cover)
    cover = a[..., 3]; full[1][..., 1] = cover
    for n, v, q in (('far_a', full[0], 82), ('far_b', full[1], 86)): Image.fromarray((np.clip(v, 0, 1) * 255 + .5).astype(np.uint8)).save(f'{OUT}/{n}.webp.tmp', 'WEBP', quality=q, method=6, use_sharp_yuv=True); os.replace(f'{OUT}/{n}.webp.tmp', f'{OUT}/{n}.webp'); print(n, os.path.getsize(f'{OUT}/{n}.webp') // 1000, 'kB')
    strict(f'{OUT}/far.json', {'az': AZ, 'el': EL, 'px': PX, 'edge': EDGE, 'shapes': info}); hit = cover > .5
    print('cover', round(float(cover.mean()), 3), 'tone', round(float(full[0][..., 0][hit].mean() * 1.2), 3), 'shade', round(float(full[0][..., 1][hit].mean()), 3)); print({k: v[0] for k, v in info.items()})


main()
