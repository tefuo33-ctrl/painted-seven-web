"""ITEM_CHESS_KNIGHT — шахматный конь Painted Seven из кубиков 1 см (как Minecraft), на деревянной тумбе.

Тумба — утверждённая Тимом (D:/Dev/p7-source/blender/knight_v2.py, pedestal()). Конь — вручную по рядам:
основание с золотой окантовкой, толстая нижняя часть шеи, изогнутая шея, голова, вытянутая морда, два уха,
ступенчатая грива, глаза и ноздри. Симметрия: левая и правая стороны коня одинаковые (зеркало по y).
Морда смотрит в +x (узор тумбы спереди, −y; конь виден сбоку, как на референсах Тима).

Материалы: Dark Wood (тело), Black Brown (грива, ноздри), Warm Gold (окантовка, узор тумбы),
Dark Bronze (глаза), Pedestal Wood и Stone (тумба). Цвет кубика — атрибут col (лёгкая разница тонов между
кубиками, чтобы блоки читались), материал задаёт блеск.

Иерархия (для анимации ChessKnight_Jump): ChessKnight_Root (низ-центр тумбы) → ChessKnight_Pedestal,
ChessKnight_Body → ChessKnight_Head (шарнир на шее).

Живой Blender:  exec(open(r".../chess_knight.py", encoding="utf-8").read(), {})
"""
import math
import os
import shutil
import subprocess
import sys

import bpy
import numpy as np

sys.path.insert(0, r"D:/Dev/p7-source/blender")
import importlib
import voxel_tools as VT
importlib.reload(VT)

REPO = r"D:/Dev/painted-seven-web"
CELL = 0.01
PED_TOP = 11                       # верх тумбы (кубиков)
HEAD_Z = 12                        # с этого ряда коня (над тумбой) — голова, отдельная часть
NECK_PIVOT = (-1, 0, PED_TOP + HEAD_Z)
BLEND = os.path.join(REPO, "assets", "3d", "blend", "items", "chess_knight.blend")
GLB_EXPORT = os.path.join(REPO, "assets", "3d", "export", "items", "chess_knight.glb")
GLB_PUBLIC = os.path.join(REPO, "public", "models", "items", "chess_knight.glb")

# тумба из утверждённого скрипта (без сборки)
_src = open(r"D:/Dev/p7-source/blender/knight_v2.py", encoding="utf-8").read()
_ns = {}
exec(_src.split('old = bpy.data.objects.get("KnightV2_Plinth")')[0], _ns)
rgb = _ns["rgb"]

MATS = {   # имя: (шероховатость, металл)
    "Dark Wood": (0.62, 0.0),
    "Black Brown": (0.7, 0.0),
    "Warm Gold": (0.42, 0.65),
    "Dark Bronze": (0.5, 0.5),
    "Pedestal Wood": (0.68, 0.0),
    "Stone": (0.85, 0.0),
}
DARK_WOOD = [rgb(h) for h in ("#15100d", "#110d0b", "#1a1410", "#15100d")]   # тёмные тона (Тим)
BLACK_BROWN = [rgb(h) for h in ("#080605", "#0c0907")]
GOLD = [rgb("#b08430"), rgb("#97702a")]
BRONZE = rgb("#7a5a34")


def tone(pal, x, y, z):
    """Тон кубика: одинаковый слева и справа (по |y|), без случайного шума."""
    yy = y if y >= 0 else -1 - y
    return pal[(x * 3 + yy * 5 + z * 7) % len(pal)]


# Профиль коня сбоку, сверху вниз: (xmin, xmax). Ряд 0 — верх головы. z над тумбой = 18 - индекс.
ROWS = [(-1, 3), (-2, 4), (-3, 5), (-4, 6), (-5, 7), (-5, 7), (-6, 7),       # голова (z 18..12)
        (-6, 2), (-6, 0), (-6, -1), (-6, 0), (-5, 1), (-5, 2), (-5, 3),       # вырез под челюстью, шея (11..5)
        (-5, 3), (-5, 3), (-6, 4)]                                             # толстая нижняя часть шеи (4..2)
PROFILE = {18 - r: ab for r, ab in enumerate(ROWS)}


def half_width(x, z, xmin, xmax):
    if z >= HEAD_Z:
        h = 3 if x <= 4 else 2              # голова 6 см, морда 4 см
    elif z >= 8:
        h = 3                               # изогнутая шея
    else:
        h = 4                               # нижняя часть шеи — толще
    if x in (xmin, xmax) and z not in (2,):
        h -= 1                              # скругление краёв
    return max(h, 1)


def knight():
    """{(x, y, z): (материал, цвет)} — левая половина (y >= 0), потом зеркало y -> -1-y."""
    c = {}
    Z = PED_TOP
    # основание фигуры: широкий плоский слой (углы срезаны) и слой с золотой окантовкой
    for x in range(-6, 6):
        for y in range(0, 6):
            if abs(x + 0.5) > 5 and y == 5:
                continue
            c[(x, y, Z)] = ("Dark Wood", tone(DARK_WOOD, x, y, 0))
    for x in range(-5, 5):
        for y in range(0, 5):
            if abs(x + 0.5) > 4 and y == 4:
                continue
            edge = abs(x + 0.5) > 4 or y == 4
            c[(x, y, Z + 1)] = ("Warm Gold", GOLD[0]) if edge else ("Dark Wood", tone(DARK_WOOD, x, y, 1))
    # тело по профилю
    for z, (xmin, xmax) in PROFILE.items():
        for x in range(xmin, xmax + 1):
            for y in range(half_width(x, z, xmin, xmax)):
                c[(x, y, Z + z)] = ("Dark Wood", tone(DARK_WOOD, x, y, z))
    # грива: сплошной гребень по затылку и шее на кубик дальше спины — повторяет ступени профиля
    for z in range(6, 19):
        xmin = PROFILE[z][0]
        for y in (0, 1):
            for dx in (1, 2):                       # грива торчит на 2 кубика (Тим: на 1 длиннее)
                c[(xmin - dx, y, Z + z)] = ("Black Brown", tone(BLACK_BROWN, xmin - dx, y, z))
    # уши: по одному с каждой стороны, торчат вверх и чуть назад
    for (x, z) in ((-1, 19), (0, 19), (-1, 20), (0, 20), (-1, 21)):
        c[(x, 2, Z + z)] = ("Dark Wood", tone(DARK_WOOD, x, 2, z))
    for (x, z) in ((0, 19), (0, 20)):
        c[(x, 1, Z + z)] = ("Black Brown", BLACK_BROWN[0])        # внутренняя сторона уха темнее
    # глаза (бронза, со «бровью» над ними), ноздри, рот
    c[(3, 3, Z + 15)] = ("Dark Bronze", BRONZE)
    c[(3, 3, Z + 16)] = ("Black Brown", BLACK_BROWN[1])
    c[(4, 3, Z + 16)] = ("Black Brown", BLACK_BROWN[1])
    c[(7, 1, Z + 13)] = ("Black Brown", BLACK_BROWN[0])
    for x in (6, 7):
        for y in (0, 1):
            c.pop((x, y, Z + 12), None)                            # рот — вырез внизу морды
    out = dict(c)
    for (x, y, z), v in c.items():
        out[(x, -1 - y, z)] = v
    return out


ORNAMENT = ["G..",          # узор (Тим): крест без боковых полосок; столбцы — от середины филёнки наружу
            "gG.",
            "gG.",
            "G.."]


def pedestal():
    cells = _ns["pedestal"]()
    # узор переносится с передней филёнки (−y) на ту, куда смотрит конь (+x)
    for k, col in list(cells.items()):
        if k[1] == -5 and 3 <= k[2] <= 6 and -4 <= k[0] <= 3:
            cells[k] = _ns["PANEL"]
    for r, row in enumerate(ORNAMENT):
        z = 6 - r
        for j, ch in enumerate(row):
            if ch == ".":
                continue
            for y in (j, -1 - j):
                cells[(4, y, z)] = _ns["GOLD"] if ch == "G" else _ns["GOLD_DARK"]
    out = {}
    for k, col in cells.items():
        key = tuple(np.round(col, 3))
        if any(np.allclose(col, g, atol=0.02) for g in (_ns["GOLD"], _ns["GOLD_DARK"])):
            out[k] = ("Warm Gold", GOLD[0] if np.allclose(col, _ns["GOLD"], atol=0.02) else GOLD[1])
        elif any(np.allclose(col, g, atol=0.02) for g in (_ns["STONE"], _ns["STONE_LIGHT"])):
            out[k] = ("Stone", col)
        else:
            out[k] = ("Pedestal Wood", col)
    return out


def material(name):
    m = bpy.data.materials.get("Knight " + name) or bpy.data.materials.new("Knight " + name)
    m.use_nodes = True
    nt = m.node_tree
    bs = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    at = next((n for n in nt.nodes if n.type == "ATTRIBUTE"), None) or nt.nodes.new("ShaderNodeAttribute")
    at.attribute_name = "col"
    nt.links.new(at.outputs["Color"], bs.inputs["Base Color"])
    r, mt = MATS[name]
    bs.inputs["Roughness"].default_value = r
    bs.inputs["Metallic"].default_value = mt
    return m


def collection():
    sc = bpy.context.window.scene
    col = bpy.data.collections.get("ITEM_CHESS_KNIGHT") or bpy.data.collections.new("ITEM_CHESS_KNIGHT")
    for o in list(col.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    if col.name not in sc.collection.children:
        sc.collection.children.link(col)
    return col


def mesh_part(name, cells, col, pivot):
    """Одна часть: по объекту на материал, потом слить в один меш; начало координат — в шарнире."""
    parts = []
    for mname in sorted({v[0] for v in cells.values()}):
        ks = [k for k, v in cells.items() if v[0] == mname]
        u = np.array(ks)
        cc = np.array([cells[k][1] for k in ks])
        ob, _ = VT.build(f"_{name}_{mname}", u, cc, CELL, (0, 0, 0), col.name)
        ob.data.materials.clear()
        ob.data.materials.append(material(mname))
        parts.append(ob)
    for o in parts:
        for cl in list(o.users_collection):
            if cl != col:
                cl.objects.unlink(o)
    with bpy.context.temp_override(active_object=parts[0], selected_editable_objects=parts,
                                   selected_objects=parts):
        bpy.ops.object.join()
    ob = parts[0]
    ob.name = ob.data.name = name
    p = np.array(pivot, float) * CELL
    from mathutils import Matrix
    ob.data.transform(Matrix.Translation((-p[0], -p[1], -p[2])))
    ob.location = tuple(p)
    return ob


def build():
    col = collection()
    root = bpy.data.objects.new("ChessKnight_Root", None)
    root.empty_display_size = 0.08
    col.objects.link(root)
    kn = knight()
    head = {k: v for k, v in kn.items() if k[2] >= PED_TOP + HEAD_Z}
    body = {k: v for k, v in kn.items() if k[2] < PED_TOP + HEAD_Z}
    P = mesh_part("ChessKnight_Pedestal", pedestal(), col, (0, 0, 0))
    B = mesh_part("ChessKnight_Body", body, col, (0, 0, PED_TOP))
    H = mesh_part("ChessKnight_Head", head, col, NECK_PIVOT)
    for o in (P, B):
        o.parent = root
    H.parent = B
    H.location = tuple((np.array(NECK_PIVOT) - np.array((0, 0, PED_TOP))) * CELL)
    for o in (P, B, H):
        o["rest_loc"] = tuple(o.location)
    return root, P, B, H


def jump(B, H):
    g = {}
    exec(open(os.path.join(REPO, "assets", "3d", "scripts", "items", "items_parts.py"), encoding="utf-8").read(), g)
    S = g["S"]
    kb, kh = [(1, dict(loc=(0, 0, 0), rot=(0, 0, 0)))], [(1, dict(rot=(0, 0, 0)))]
    for i in range(3):
        t0 = 0.3 + i * 0.8
        kb += [(S(t0), dict(loc=(0, 0, 0), rot=(0, 0, 30 * i))),
               (S(t0 + 0.2), dict(loc=(0, 0, 0.012), rot=(0, 0, 30 * i))),
               (S(t0 + 0.4), dict(loc=(0, 0, 0.09), rot=(0, 8 if i % 2 else -8, 30 * i + 15))),
               (S(t0 + 0.65), dict(loc=(0, 0, 0), rot=(0, 0, 30 * (i + 1))))]
        kh += [(S(t0 + 0.2), dict(rot=(0, 0, 0))), (S(t0 + 0.4), dict(rot=(0, -14, 0))),
               (S(t0 + 0.65), dict(rot=(0, 8, 0)))]
    kb += [(S(3.0), dict(loc=(0, 0, 0), rot=(0, 0, 0)))]
    kh += [(S(3.0), dict(rot=(0, 0, 0)))]
    g["anim"]("ChessKnight_Jump", {B: kb, H: kh})


def export(root):
    os.makedirs(os.path.dirname(GLB_EXPORT), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for o in [root] + list(root.children_recursive):
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=GLB_EXPORT, export_format="GLB", use_selection=True, export_yup=True,
                              export_animations=True, export_animation_mode="NLA_TRACKS",
                              export_force_sampling=True, export_frame_step=1)
    shutil.copyfile(GLB_EXPORT, GLB_PUBLIC)


def save_blend(root):
    objs = {root, *root.children_recursive}
    data = set(objs) | {bpy.data.collections["ITEM_CHESS_KNIGHT"]}
    for o in objs:
        if o.data:
            data.add(o.data)
            data |= {m for m in o.data.materials if m}
        if o.animation_data:
            for t in o.animation_data.nla_tracks:
                for s in t.strips:
                    data.add(s.action)
    os.makedirs(os.path.dirname(BLEND), exist_ok=True)
    bpy.data.libraries.write(BLEND, data, fake_user=True)


ROOT, PED, BODY, HEAD = build()
tris = sum(len(p.vertices) - 2 for o in (PED, BODY, HEAD) for p in o.data.polygons)
print("knight ok, треугольников", tris, "размер", tuple(round(v, 3) for v in (
    max(o.dimensions[0] for o in (PED, BODY)), max(o.dimensions[1] for o in (PED, BODY)),
    (PED_TOP + 22) * CELL)))
