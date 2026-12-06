"""Картинки «сидит на стуле игры»: посадка как в игре (см. pose_check.py), Balanced, фоновый Blender.

    TV_CHAR=young_woman blender -b --factory-startup --python assets/3d/scripts/characters/truevox/seated_render.py
Кадры — CACHE/seated/<имя>_<вид>.png; лист — compose_compare.py (assets/3d/previews/characters/<имя>_seated.png).
"""
import math
import os
import sys

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
exec(open(os.path.join(HERE, "build.py"), encoding="utf-8").read())
from compare import setup                                              # noqa: E402  (свет, фон, камера)

OUT = os.path.join(C.CACHE, "seated")
CHAIR = os.path.join(C.REPO, "assets", "3d", "export", "environment", "chair.glb")
SCALE, HIP_HEIGHT, BEHIND = 0.85, 0.5, 0.15 / (5.85 / 0.8)
# вид: (направление на камеру, высота точки взгляда, ортографический размер или None — перспектива)
VIEWS = {"front": ((0, -1, 0.0), 0.72, 1.6), "side": ((1, 0, 0), 0.72, 1.6), "back34": ((0.8, 1, 0.5), 0.72, None),
         "player": ((0, -1, 0.28), 1.02, None)}
POSES = {"rest": {}, "look": {"head": (0.42, 0, 0.6)}}           # голова: (вниз, 0, поворот) — радианы


def main():
    os.makedirs(OUT, exist_ok=True)
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    sc, camo = setup()
    sc.render.resolution_x, sc.render.resolution_y = 720, 720
    bpy.ops.import_scene.gltf(filepath=CHAIR)
    col = bpy.data.collections.new("Seated")
    sc.collection.children.link(col)
    root, joints, objects = build("balanced", col=col)
    for k, v in objects.items():
        for o in v:
            o.hide_render = (k.startswith("face_") and k != "face_neutral") or k.endswith("_standing")
    hip = joints["thigh_L"].matrix_world.translation.z
    root.scale = (SCALE,) * 3
    root.location = (0, BEHIND, HIP_HEIGHT - SCALE * hip)
    for s in ("L", "R"):
        joints[f"thigh_{s}"].rotation_euler.x = -1.3
        joints[f"shin_{s}"].rotation_euler.x = 1.22
    for pose, rots in POSES.items():
        h = joints["head"]
        x, _, yaw = rots.get("head", (0, 0, 0))
        h.rotation_euler = (x, 0, yaw)            # glTF x (наклон) = Blender x; glTF y (поворот) = Blender z
        bpy.context.view_layer.update()
        for view, (d, tz, ortho) in VIEWS.items():
            if pose != "rest" and view not in ("player", "side"):
                continue
            target = Vector((0, 0, tz))
            d = Vector(d).normalized()
            cam = camo.data
            if ortho:
                cam.type, cam.ortho_scale = "ORTHO", ortho
                camo.location = target + d * 5
            else:
                cam.type, cam.lens = "PERSP", 50
                camo.location = target + d * (2.2 if view == "player" else 3.4)
            camo.rotation_euler = (target - camo.location).to_track_quat("-Z", "Y").to_euler()
            sc.render.filepath = os.path.join(OUT, f"{C.NAME}_{pose}_{view}.png")
            bpy.ops.render.render(write_still=True)
            print("OK", pose, view)


main()
