"""Общие функции предметов из кубиков 1 см (как шахматный конь): материалы, части с шарнирами, экспорт.

    exec(open(r".../vox_common.py", encoding="utf-8").read(), ns)
"""
import os
import shutil
import sys

import bpy
import numpy as np
from mathutils import Matrix

sys.path.insert(0, r"D:/Dev/p7-source/blender")
import importlib
import voxel_tools as VT
importlib.reload(VT)

REPO = r"D:/Dev/painted-seven-web"
CELL = 0.01


def rgb(h):
    return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)]) / 255.0


def material(name, rough, metal):
    """Материал: цвет — атрибут col (тон кубика), шероховатость и металл — свои."""
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bs = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    at = next((n for n in nt.nodes if n.type == "ATTRIBUTE"), None) or nt.nodes.new("ShaderNodeAttribute")
    at.attribute_name = "col"
    nt.links.new(at.outputs["Color"], bs.inputs["Base Color"])
    bs.inputs["Roughness"].default_value = rough
    bs.inputs["Metallic"].default_value = metal
    return m


def collection(name):
    sc = bpy.context.window.scene
    col = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    for o in list(col.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    if col.name not in sc.collection.children:
        sc.collection.children.link(col)
    return col


def mesh_part(name, cells, col, pivot, mats):
    """cells: {(x, y, z): (материал, цвет)}; mats: {материал: bpy material}. Начало координат — в pivot (кубики)."""
    parts = []
    for mname in sorted({v[0] for v in cells.values()}):
        ks = [k for k, v in cells.items() if v[0] == mname]
        u = np.array(ks)
        cc = np.array([cells[k][1] for k in ks])
        ob, _ = VT.build(f"_{name}_{mname}", u, cc, CELL, (0, 0, 0), col.name)
        ob.data.materials.clear()
        ob.data.materials.append(mats[mname])
        parts.append(ob)
    for o in parts:
        for cl in list(o.users_collection):
            if cl != col:
                cl.objects.unlink(o)
    if len(parts) > 1:
        with bpy.context.temp_override(active_object=parts[0], selected_editable_objects=parts,
                                       selected_objects=parts):
            bpy.ops.object.join()
    ob = parts[0]
    ob.name = ob.data.name = name
    p = np.array(pivot, float) * CELL
    ob.data.transform(Matrix.Translation((-p[0], -p[1], -p[2])))
    ob.location = tuple(p)
    ob["rest_loc"] = tuple(p)
    return ob


def mirror_x(cells):
    """Левая половина (x >= 0) → обе: x -> -1-x."""
    out = dict(cells)
    for (x, y, z), v in cells.items():
        out[(-1 - x, y, z)] = v
    return out


def export(file_id, root):
    exp = os.path.join(REPO, "assets", "3d", "export", "items", file_id + ".glb")
    pub = os.path.join(REPO, "public", "models", "items", file_id + ".glb")
    bpy.ops.object.select_all(action="DESELECT")
    for o in [root] + list(root.children_recursive):
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=exp, export_format="GLB", use_selection=True, export_yup=True,
                              export_animations=True, export_animation_mode="NLA_TRACKS",
                              export_force_sampling=True, export_frame_step=1,
                              export_optimize_animation_keep_anim_object=True)
    shutil.copyfile(exp, pub)
    return pub


def save_blend(file_id, root, col_name):
    path = os.path.join(REPO, "assets", "3d", "blend", "items", file_id + ".blend")
    objs = {root, *root.children_recursive}
    data = set(objs) | {bpy.data.collections[col_name]}
    for o in objs:
        if o.data:
            data.add(o.data)
            data |= {m for m in o.data.materials if m}
        if o.animation_data:
            for t in o.animation_data.nla_tracks:
                for s in t.strips:
                    data.add(s.action)
    bpy.data.libraries.write(path, data, fake_user=True)
    return path


def anim_tools():
    """anim(track, spec), S(сек) — из items_parts.py."""
    g = {}
    exec(open(os.path.join(REPO, "assets", "3d", "scripts", "items", "items_parts.py"), encoding="utf-8").read(), g)
    return g
