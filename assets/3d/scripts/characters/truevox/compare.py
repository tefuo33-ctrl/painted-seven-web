"""Сравнение «оригинал Tripo ↔ воксели»: спереди, сзади, слева, справа, в перспективе — для всех пресетов.

    blender -b --factory-startup --python assets/3d/scripts/characters/truevox/compare.py
Персонаж — TV_CHAR (config.py). Кадры — в CACHE/compare/<имя>/<объект>_<вид>.png; сборка в одну картинку — compose_compare.py (обычный Python).
Одинаковые камера, свет и фон для всех; оригинал — с его текстурами, срезан по полу (без постамента).
"""
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
exec(open(os.path.join(HERE, "build.py"), encoding="utf-8").read())

OUT = os.path.join(C.CACHE, "compare", C.NAME)
VIEWS = {"front": (0, -1, 0), "back": (0, 1, 0), "left": (1, 0, 0), "right": (-1, 0, 0),
         "perspective": (0.75, -1, 0.45)}


def original():
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=C.SOURCE_FBX)
    o = next(x for x in bpy.data.objects if x not in before and x.type == "MESH")
    d = os.path.dirname(C.SOURCE_TEX)
    names = {"basecolor": "tex_basecolor.jpg", "normal": "tex_normal.jpg", "roughness": "tex_roughness.jpg",
             "metallic": "tex_metallic.jpg"}
    nt = o.data.materials[0].node_tree
    for n in list(nt.nodes):
        if n.type == "TEX_IMAGE" and n.image:
            for k, f in names.items():
                if k in n.image.name:
                    if os.path.exists(os.path.join(d, f)):
                        n.image.filepath = os.path.join(d, f)
                        n.image.reload()
                    else:                                  # карты нет в исходниках — без неё (только цвет)
                        for link in list(n.outputs[0].links) + list(n.outputs[1].links if len(n.outputs) > 1 else []):
                            nt.links.remove(link)
    for n in nt.nodes:                                     # прозрачности у оригинала нет
        if n.type == "BSDF_PRINCIPLED":
            for link in list(n.inputs["Alpha"].links):
                nt.links.remove(link)
            n.inputs["Alpha"].default_value = 1.0
    dz_path = os.path.join(C.CACHE, C.NAME + "_stretch_dz.npy")
    if os.path.exists(dz_path):                            # удлинённое туловище (pipeline.stretch_mesh)
        import numpy as np
        dz = np.load(dz_path)
        co = np.empty(len(o.data.vertices) * 3, np.float32)
        o.data.vertices.foreach_get("co", co)
        assert len(dz) * 3 == len(co), "порядок вершин FBX не совпал с кэшем меша"
        co = co.reshape(-1, 3)
        co[:, 2] += dz
        o.data.vertices.foreach_set("co", co.ravel())
        o.data.update()
    s = C.SCALE
    o.data.transform(Matrix.Diagonal((s, s, s, 1)) @ Matrix.Translation(tuple(-c for c in C.CENTER)))
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:],
                           plane_co=(0, 0, C.CHAR.get("metric_min_z", 0.0)),
                           plane_no=(0, 0, 1), clear_inner=True)
    bm.to_mesh(o.data)
    bm.free()
    o.name = "Original"
    return [o]


def setup():
    sc = bpy.context.scene
    for eng in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE", "BLENDER_WORKBENCH"):
        try:
            sc.render.engine = eng
            break
        except TypeError:
            continue
    sc.render.resolution_x, sc.render.resolution_y = 480, 900
    sc.render.film_transparent = False
    sc.view_settings.view_transform = "Standard"
    w = bpy.data.worlds.new("W")
    w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (0.32, 0.32, 0.34, 1)
    bg.inputs[1].default_value = 0.9
    sc.world = w
    for name, rot, energy in (("Key", (50, 0, -35), 3.2), ("Fill", (60, 0, 150), 1.2)):
        L = bpy.data.lights.new(name, "SUN")
        L.energy = energy
        ob = bpy.data.objects.new(name, L)
        ob.rotation_euler = [math.radians(a) for a in rot]
        sc.collection.objects.link(ob)
    cam = bpy.data.cameras.new("Cam")
    camo = bpy.data.objects.new("Cam", cam)
    sc.collection.objects.link(camo)
    sc.camera = camo
    return sc, camo


def shoot(sc, camo, objs, tag):
    target = Vector((0, 0, 0.88))
    for view, d in VIEWS.items():
        d = Vector(d).normalized()
        cam = camo.data
        if view == "perspective":
            cam.type = "PERSP"
            cam.lens = 50
            camo.location = target + d * 4.2
        else:
            cam.type = "ORTHO"
            cam.ortho_scale = 1.95
            camo.location = target + d * 5
        camo.rotation_euler = (target - camo.location).to_track_quat("-Z", "Y").to_euler()
        sc.render.filepath = os.path.join(OUT, f"{tag}_{view}.png")
        bpy.ops.render.render(write_still=True)


def main():
    os.makedirs(OUT, exist_ok=True)
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    sc, camo = setup()
    groups = {"original": original()}
    for preset in ("high", "balanced", "performance"):
        col = bpy.data.collections.new(preset)
        sc.collection.children.link(col)
        root, joints, objects = build(preset, prefix=preset[0] + "_", col=col)
        for k, v in objects.items():
            for o in v:
                if (k.startswith("face_") and k != "face_neutral") or k.endswith("_seated"):
                    o.hide_render = True                    # вариант «сидя» — только в посадке
        groups[preset] = [o for o in col.objects]
    all_objs = [o for g in groups.values() for o in g]
    for tag, objs in groups.items():
        keep = set(o.name for o in objs)
        for o in all_objs:
            if o.type == "MESH" and not (k := o.name).startswith("x"):
                o.hide_render = o.name not in keep or ("M_face_" in o.name and "face_neutral" not in o.name)                     or "_seated__" in o.name
        shoot(sc, camo, objs, tag)
        print("OK", tag)


if __name__ == "__main__":
    main()
