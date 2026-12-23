"""ITEM_PISTOL — старый револьвер из кубиков 1 см (просьба Тима, 23.12.2026): воронёная сталь, латунь, рукоять из ореха.

Ствол смотрит вдоль +x, рукоять вниз. Объекты: Pistol_Root → Pistol_Body, Pistol_Cylinder (шарнир — ось барабана),
Pistol_Hammer (шарнир — ось курка), Pistol_Trigger; пустышки Pistol_Grip (точка хвата) и Pistol_Muzzle (срез ствола).
Клипов нет: курок, барабан и отдачу двигает игра (src/three/gunshot.ts).

blender -b --factory-startup -P assets/3d/scripts/items/pistol.py
"""
import os

import bpy
import numpy as np

_ns = {}
exec(open(os.path.join(r"D:/Dev/painted-seven-web/assets/3d/scripts/items", "vox_common.py"), encoding="utf-8").read(), _ns)
rgb, mesh_part, CELL = _ns["rgb"], _ns["mesh_part"], 0.01
MATS = {"Pistol_DarkMetal": (0.45, 0.7), "Pistol_Brass_Gold": (0.42, 0.6), "Pistol_Walnut": (0.85, 0.0)}
STEEL = [rgb(h) for h in ("#3a3f47", "#424852", "#343940")]
LIGHT = rgb("#5a626d")
HOLE = rgb("#0d0e10")
BRASS = [rgb("#c4922e"), rgb("#a87c28")]
WOOD = [rgb(h) for h in ("#5a2d18", "#6a3820", "#4c2513")]


def steel(x, y, z):
    return ("Pistol_DarkMetal", STEEL[(x + 2 * z + y) % 3])


def body():
    c = {}
    for x in range(4, 16):                                   # ствол: 3 × 3 со светлой гранью сверху
        for y in (-1, 0, 1):
            for z in (8, 9, 10):
                if y and z in (8, 10) and x > 5:
                    continue
                c[(x, y, z)] = ("Pistol_DarkMetal", LIGHT) if z == 10 else steel(x, y, z)
    c[(15, 0, 9)] = ("Pistol_DarkMetal", HOLE)
    c[(14, 0, 11)] = ("Pistol_Brass_Gold", BRASS[0])         # мушка
    for x in range(5, 13):                                   # шомпол под стволом
        c[(x, 0, 7)] = steel(x, 0, 7)
    for y in (-1, 0, 1):                                     # кольцо у среза
        for z in (8, 9, 10):
            if (y, z) != (0, 9) and not (y and z != 9):
                c[(15, y, z)] = ("Pistol_Brass_Gold", BRASS[1])
    for y in (-1, 0, 1):                                     # рамка вокруг барабана
        for x in range(-2, 5):
            c[(x, y, 5)] = steel(x, y, 5)
            c[(x, y, 11)] = steel(x, y, 11) if y == 0 else c.get((x, y, 11), steel(x, y, 11))
        for z in range(5, 11):
            for x in (-3, -2, 4):
                c[(x, y, z)] = steel(x, y, z)
    for (x, z) in ((-1, 2), (0, 1), (1, 1), (2, 1), (3, 2), (3, 3), (3, 4), (-1, 3), (-1, 4)):   # скоба
        c[(x, 0, z)] = ("Pistol_Brass_Gold", BRASS[(x + z) % 2])
    left = {6: (-5, -2), 5: (-5, -2), 4: (-6, -3), 3: (-6, -3), 2: (-7, -3), 1: (-7, -4), 0: (-8, -4), -1: (-8, -4)}
    for z, (a, b) in left.items():                           # рукоять с наклоном назад
        for x in range(a, b + 1):
            for y in (-1, 0, 1):
                if y and x in (a, b):
                    continue
                c[(x, y, z)] = ("Pistol_Walnut", WOOD[(x + z * 2 + y) % 3])
    for x in range(-8, -3):                                  # латунная пятка
        for y in (-1, 0, 1):
            if not (y and x in (-8, -4)):
                c[(x, y, -2)] = ("Pistol_Brass_Gold", BRASS[(x + y) % 2])
    for y in (-1, 1):
        c[(-4, y, 3)] = ("Pistol_Brass_Gold", BRASS[0])      # винт
    return c


def cylinder():
    c = {}
    for x in range(-1, 4):
        for y in range(-2, 3):
            for z in range(6, 11):
                dy, dz = abs(y), abs(z - 8)
                if dy == 2 and dz == 2:
                    continue
                groove = x in (1, 2) and ((dy == 2 and dz == 0) or (dz == 2 and dy == 0))
                c[(x, y, z)] = ("Pistol_DarkMetal", HOLE if groove else LIGHT if (dy + dz) % 2 else STEEL[x % 3])
    return c


def hammer():
    return {(x, 0, z): steel(x, 0, z) for (x, z) in ((-4, 7), (-4, 8), (-4, 9), (-5, 9), (-5, 10), (-6, 11), (-5, 11))}


def trigger():
    return {(1, 0, 4): ("Pistol_Brass_Gold", BRASS[0]), (0, 0, 3): ("Pistol_Brass_Gold", BRASS[0])}


def build():
    col = _ns["collection"]("ITEM_PISTOL")
    mats = {n: _ns["material"](n, r, m) for n, (r, m) in MATS.items()}
    root = bpy.data.objects.new("Pistol_Root", None)
    col.objects.link(root)
    half = np.array((0.5, 0.5, 0.5))
    parts = [("Pistol_Body", body(), (0, 0.5, 0)), ("Pistol_Cylinder", cylinder(), (1.5, 0.5, 8.5)),
             ("Pistol_Hammer", hammer(), (-3.5, 0.5, 7.5)), ("Pistol_Trigger", trigger(), (1.5, 0.5, 5))]
    for name, cells, pivot in parts:
        mesh_part(name, cells, col, pivot, mats).parent = root
    for name, at in (("Pistol_Grip", (-4.5, 0, 2.5)), ("Pistol_Muzzle", (15.5, 0, 9))):
        e = bpy.data.objects.new(name, None)
        e.location = tuple((np.array(at) + half) * CELL)
        e.parent = root
        col.objects.link(e)
    return root


bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete()
root = build()
print("PISTOL", _ns["export"]("pistol", root), _ns["save_blend"]("pistol", root, "ITEM_PISTOL"))
# Снимок для проверки
if os.environ.get("PISTOL_SHOT"):
    sc = bpy.context.scene
    import mathutils
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); sc.collection.objects.link(cam); sc.camera = cam
    cam.location = (0.12, -0.5, 0.2); cam.rotation_euler = (mathutils.Vector((0.04, 0, 0.05)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN")); sun.data.energy = 4; sun.rotation_euler = (0.7, 0.2, 0.5); sc.collection.objects.link(sun)
    sc.world = sc.world or bpy.data.worlds.new("w"); sc.render.resolution_x, sc.render.resolution_y = 700, 500
    sc.render.filepath = os.environ["PISTOL_SHOT"]; bpy.ops.render.render(write_still=True)
