"""Reads the FBX files of the library with Blender and writes plain numpy files into cache/npz:  python extract.py [name ...]

Everything leaves here in the axes of the game: metres, +y up, a person faces +z, the left hand is at +x.
People:     positions, corner normals, uv, material, weights on the 80 bones, rest frames of the bones.
Movements:  one frame (rotation and position) per bone and picture, 30 pictures a second.
"""
import os
import sys

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, 'cache')
# Blender: z up, facing -y. Game: y up, facing +z.
AXES = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)


def frame(m):
    """4x4 of Blender -> rotation without scale and position, in game axes"""
    m = np.array(m)
    r = m[:3, :3] / np.linalg.norm(m[:3, :3], axis=0)
    return AXES @ r, AXES @ m[:3, 3]


def load(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=path)
    return next(o for o in bpy.data.objects if o.type == 'ARMATURE')


def person(name):
    arm = load(f'{CACHE}/fbx/{name}.fbx')
    ob = next(o for o in bpy.data.objects if o.type == 'MESH')
    me = ob.data
    me.calc_loop_triangles()
    names = [b.name for b in arm.data.bones]
    rest = [frame(arm.matrix_world @ b.matrix_local) for b in arm.data.bones]
    n = len(me.vertices)
    co = np.empty(n * 3)
    me.vertices.foreach_get('co', co)
    mw = np.array(ob.matrix_world)
    pos = (co.reshape(-1, 3) @ mw[:3, :3].T + mw[:3, 3]) @ AXES.T
    group = {g.index: names.index(g.name) for g in ob.vertex_groups if g.name in names}
    w = np.zeros((n, len(names)), np.float32)
    for v in me.vertices:
        for g in v.groups:
            if g.group in group:
                w[v.index, group[g.group]] = g.weight
    w /= np.maximum(w.sum(1, keepdims=True), 1e-9)
    t = len(me.loop_triangles)
    tri = np.empty(t * 3, np.int32)
    me.loop_triangles.foreach_get('vertices', tri)
    loops = np.empty(t * 3, np.int32)
    me.loop_triangles.foreach_get('loops', loops)
    mat = np.empty(t, np.int32)
    me.loop_triangles.foreach_get('material_index', mat)
    uv = np.empty(len(me.loops) * 2)
    me.uv_layers[0].data.foreach_get('uv', uv)
    nor = np.empty(len(me.loops) * 3)
    me.corner_normals.foreach_get('vector', nor)
    nm = np.linalg.inv(mw[:3, :3]).T
    nor = nor.reshape(-1, 3) @ nm.T @ AXES.T
    nor /= np.maximum(np.linalg.norm(nor, axis=1, keepdims=True), 1e-9)
    np.savez_compressed(
        f'{CACHE}/npz/{name}.npz', pos=pos, weights=w, tri=tri.reshape(-1, 3), mat=mat,
        uv=uv.reshape(-1, 2)[loops].reshape(-1, 3, 2), nor=nor[loops].reshape(-1, 3, 3),
        materials=[m.name.split('_', 1)[-1] for m in me.materials], bones=names,
        rest_r=np.array([r for r, _ in rest]), rest_p=np.array([p for _, p in rest]))
    print(name, n, 'vertices', t, 'triangles', [m.name for m in me.materials], 'height %.3f' % pos[:, 1].max())


def movement(name):
    arm = load(f'{CACHE}/anim/{name}.fbx')
    f0, f1 = (int(x) for x in arm.animation_data.action.frame_range)
    bones = list(arm.pose.bones)
    rr, pp = [], []
    for f in range(f0, f1 + 1):
        bpy.context.scene.frame_set(f)
        fr = [frame(arm.matrix_world @ b.matrix) for b in bones]
        rr.append([r for r, _ in fr])
        pp.append([p for _, p in fr])
    np.savez_compressed(f'{CACHE}/npz/{name}.npz', bones=[b.name for b in bones], r=np.array(rr, np.float32), p=np.array(pp, np.float32),
                        fps=bpy.context.scene.render.fps)
    print(name, f1 - f0 + 1, 'pictures')


if __name__ == '__main__':
    os.makedirs(f'{CACHE}/npz', exist_ok=True)
    from fetch import needed
    for n in sys.argv[1:] or sorted(set.union(*needed())):
        if not os.path.exists(f'{CACHE}/npz/{n}.npz'):
            (person if os.path.exists(f'{CACHE}/fbx/{n}.fbx') else movement)(n)
