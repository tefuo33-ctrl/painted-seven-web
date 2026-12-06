"""Лица эмоций на воксельной голове (balanced) — проверочный лист.

    blender -b --factory-startup --python assets/3d/scripts/characters/truevox/emotions_sheet.py
Персонаж — TV_CHAR. Кадры — CACHE/emotions/<имя>/<эмоция>.png (и blink.png — моргание, как в игре: глаза
сжаты по высоте до 15 %); лист — compose_compare.py → assets/3d/previews/characters/<имя>_emotions.png.
"""
import os
import sys

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
_src = open(os.path.join(HERE, "compare.py"), encoding="utf-8").read()
exec(_src[:_src.index("def main():")])                  # build(), setup()

OUT = os.path.join(C.CACHE, "emotions", C.NAME)
os.makedirs(OUT, exist_ok=True)
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)
sc, camo = setup()
sc.render.resolution_x = sc.render.resolution_y = 360
root, joints, objects = build("balanced", col=sc.collection)
faces = {k[5:]: v for k, v in objects.items() if k.startswith("face_")}
camo.data.type = "ORTHO"
camo.data.ortho_scale = 0.62
target = Vector((-0.01, 0, 1.42))
camo.location = target + Vector((0.25, -1, 0.1)).normalized() * 4
camo.rotation_euler = (target - camo.location).to_track_quat("-Z", "Y").to_euler()
for emo in faces:
    for k, v in faces.items():
        for o in v:
            o.hide_render = k != emo
    sc.render.filepath = os.path.join(OUT, emo + ".png")
    bpy.ops.render.render(write_still=True)
# моргание: в игре глаза (веко, белок, зрачок) сжимаются по высоте вокруг своей середины до 15 %
neutral = faces.get("neutral", [None])[0]
if neutral is not None:
    me = neutral.data
    eye_mats = {i for i, m in enumerate(me.materials) if m.name in ("Vox_BlockLid", "Vox_BlockEyeWhite",
                                                                   "Vox_BlockPupil")}
    vids = {v for p in me.polygons if p.material_index in eye_mats for v in p.vertices}
    if vids:
        zs = [me.vertices[v].co.z for v in vids]
        mid = (min(zs) + max(zs)) / 2
        for v in vids:
            me.vertices[v].co.z = mid + (me.vertices[v].co.z - mid) * 0.15
        for k, v in faces.items():
            for o in v:
                o.hide_render = k != "neutral"
        sc.render.filepath = os.path.join(OUT, "blink.png")
        bpy.ops.render.render(write_still=True)

