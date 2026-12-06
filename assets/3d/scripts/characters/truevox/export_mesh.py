"""Шаг 1 (в Blender): FBX Tripo → кэш меша для pipeline.py (вершины, треугольники, UV, текстура цвета).

    exec(open(r"D:/Dev/painted-seven-web/assets/3d/scripts/characters/truevox/export_mesh.py", encoding="utf-8").read())

Модель импортируется во временную сцену и сразу удаляется (650 тыс. треугольников не остаются в файле Blender).
Текстура — tex_basecolor.jpg рядом с FBX (в самом FBX текстуры не вшиты). Пиксели JPG — уже sRGB.
"""
import os
import sys

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__)) if "__file__" in globals() else \
    r"D:\Dev\painted-seven-web\assets\3d\scripts\characters\truevox"
sys.path.insert(0, HERE)
import config as C  # noqa: E402

prev = bpy.context.window.scene if bpy.context.window else bpy.context.scene
sc = bpy.data.scenes.new("TV_Import")
if bpy.context.window:
    bpy.context.window.scene = sc
before = set(bpy.data.objects)
bpy.ops.import_scene.fbx(filepath=C.SOURCE_FBX)
obj = next(o for o in bpy.data.objects if o not in before and o.type == "MESH")
me = obj.data
me.calc_loop_triangles()
nt = len(me.loop_triangles)
tri = np.empty(nt * 3, np.int32)
me.loop_triangles.foreach_get("vertices", tri)
loops = np.empty(nt * 3, np.int32)
me.loop_triangles.foreach_get("loops", loops)
v = np.empty(len(me.vertices) * 3, np.float32)
me.vertices.foreach_get("co", v)
uv = np.empty(len(me.loops) * 2, np.float32)
me.uv_layers.active.data.foreach_get("uv", uv)
img = bpy.data.images.load(C.SOURCE_TEX, check_existing=True)
W, H = img.size
px = np.empty(W * H * 4, np.float32)
img.pixels.foreach_get(px)
os.makedirs(C.CACHE, exist_ok=True)
np.savez_compressed(C.MESH_NPZ, verts=v.reshape(-1, 3), tris=tri.reshape(-1, 3),
                    tri_uv=uv.reshape(-1, 2)[loops].reshape(-1, 3, 2),
                    tex=(px.reshape(H, W, 4)[:, :, :3] * 255 + 0.5).astype(np.uint8))
# убрать всё импортированное
for o in [o for o in bpy.data.objects if o not in before]:
    data = o.data
    bpy.data.objects.remove(o, do_unlink=True)
    if data is not None and getattr(data, "users", 1) == 0:
        bpy.data.meshes.remove(data)
if bpy.context.window:
    bpy.context.window.scene = prev
bpy.data.scenes.remove(sc)
print("OK", nt, "треугольников →", C.MESH_NPZ)
