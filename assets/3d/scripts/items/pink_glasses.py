"""ITEM_PINK_GLASSES — универсальные очки с прозрачными розовыми линзами, кубики 1 см (ТЗ Тима, 20.12.2026).

Одна модель на всех персонажей: закруглённо-прямоугольные линзы, перемычка, золотые шарниры, дужки
(отдельные, поворачиваются в шарнирах). Размер — под голову purple_suit (по его собственным очкам);
к другим персонажам очки подгоняются параметрами посадки (pink_glasses_fit.json: положение, поворот,
масштаб узла HEAD_GLASSES_SOCKET на кости M_head), сама модель одна.

Оси (Blender): x — вправо персонажа, −y — вперёд (от лица), z — вверх. Начало координат PinkGlasses_Root —
середина перемычки на уровне центра линз, на задней плоскости оправы (касается лица).

Объекты (ITEM_PINK_GLASSES): PinkGlasses_Root → PinkGlasses_Frame → PinkGlasses_Lens_Left/Right,
PinkGlasses_Bridge, PinkGlasses_Hinge_Left/Right, PinkGlasses_Temple_Left/Right (шарнир у петли).
Анимации: PinkGlasses_PickUp, PinkGlasses_Wear, PinkGlasses_Inspect.

Живой Blender:  exec(open(r".../pink_glasses.py", encoding="utf-8").read(), {})
"""
import json
import os

import bpy
import numpy as np

_ns = {}
exec(open(os.path.join(r"D:/Dev/painted-seven-web/assets/3d/scripts/items", "vox_common.py"),
          encoding="utf-8").read(), _ns)
rgb, mesh_part = _ns["rgb"], _ns["mesh_part"]
CELL = 0.01
REPO = _ns["REPO"]

MATS = {   # имя: (шероховатость, металл, alpha)
    "PinkGlasses_FrameMaterial": (0.5, 0.0, 1.0),
    "PinkGlasses_TransparentPink": (0.05, 0.0, 0.3),
    "PinkGlasses_GoldDetails": (0.4, 0.65, 1.0),
    "PinkGlasses_Temples": (0.5, 0.0, 1.0),
}
FRAME = [rgb("#6e1c3c"), rgb("#601834")]
LENS = rgb("#ff3d8e")                     # насыщенное розовое стекло (прозрачность — в материале)
GOLD = rgb("#c4922e")

# линза: x 2..15 (14 кубиков), z -5..4 (10 кубиков) относительно центра; кольцо оправы — край, углы скруглены
LX0, LX1, LZ0, LZ1 = 2, 15, -5, 4
BRIDGE_Z = (1, 2)                          # перемычка чуть выше центра линз
TEMPLE_LEN = 18                            # длина дужки назад, кубиков
HINGE_Z = (2, 3)


def lens_cells():
    """(ring, inner) для левой (x > 0) линзы. Скругление: углы кольца срезаны на 1, а соседние внутренние
    углы — часть оправы, так контур ступенчатый, без острых углов."""
    ring, inner = set(), set()
    for x in range(LX0, LX1 + 1):
        for z in range(LZ0, LZ1 + 1):
            ex = x in (LX0, LX1)
            ez = z in (LZ0, LZ1)
            if ex and ez:
                continue                               # срезанный угол
            near_corner = (x in (LX0 + 1, LX1 - 1)) and (z in (LZ0 + 1, LZ1 - 1))
            if ex or ez or near_corner:
                ring.add((x, z))
            else:
                inner.add((x, z))
    return ring, inner


def parts():
    ring, inner = lens_cells()
    frame, lens_l, bridge, hinge_l, temple_l = {}, {}, {}, {}, {}
    for (x, z) in ring:
        frame[(x, -1, z)] = ("PinkGlasses_FrameMaterial", FRAME[(x + z) % 2])
    for (x, z) in inner:
        lens_l[(x, -1, z)] = ("PinkGlasses_TransparentPink", LENS)
    for x in (0, 1):
        for z in BRIDGE_Z:
            bridge[(x, -1, z)] = ("PinkGlasses_FrameMaterial", FRAME[0])
    for z in HINGE_Z:                                   # петля: золото у внешнего края, на кубик назад
        hinge_l[(LX1, 0, z)] = ("PinkGlasses_GoldDetails", GOLD)
        hinge_l[(LX1 + 1, -1, z)] = ("PinkGlasses_GoldDetails", GOLD)
    for y in range(0, TEMPLE_LEN):                      # дужка назад вдоль +y, в конце загнута вниз
        temple_l[(LX1 + 1, y, HINGE_Z[1])] = ("PinkGlasses_Temples", FRAME[y % 2])
    for z in (HINGE_Z[1] - 1, HINGE_Z[1] - 2, HINGE_Z[1] - 3):
        temple_l[(LX1 + 1, TEMPLE_LEN, z + 1)] = ("PinkGlasses_Temples", FRAME[1])
    temple_l[(LX1 + 1, TEMPLE_LEN - 1, HINGE_Z[1])] = ("PinkGlasses_GoldDetails", GOLD)   # золотой кончик
    return frame, lens_l, bridge, hinge_l, temple_l


def mirror(cells):
    return {(-1 - x, y, z): v for (x, y, z), v in cells.items()}


def build():
    col = _ns["collection"]("ITEM_PINK_GLASSES")
    mats = {}
    for n, (r, m, a) in MATS.items():
        mt = _ns["material"](n, r, m)
        bs = next(nd for nd in mt.node_tree.nodes if nd.type == "BSDF_PRINCIPLED")
        bs.inputs["Alpha"].default_value = a
        if a < 1.0:
            try:
                mt.surface_render_method = "BLENDED"
            except Exception:
                mt.blend_method = "BLEND"
            mt.use_backface_culling = True               # одна стенка стекла — розовый слой не двоится
        mats[n] = mt
    root = bpy.data.objects.new("PinkGlasses_Root", None)
    root.empty_display_size = 0.05
    col.objects.link(root)
    frame, lens_l, bridge, hinge_l, temple_l = parts()
    frame_all = dict(frame)
    frame_all.update(mirror(frame))
    F = mesh_part("PinkGlasses_Frame", frame_all, col, (0, 0, 0), mats)
    LL = mesh_part("PinkGlasses_Lens_Left", lens_l, col, (0, 0, 0), mats)
    LR = mesh_part("PinkGlasses_Lens_Right", mirror(lens_l), col, (0, 0, 0), mats)
    BR = mesh_part("PinkGlasses_Bridge", {**bridge, **mirror(bridge)}, col, (0, 0, 0), mats)
    HL = mesh_part("PinkGlasses_Hinge_Left", hinge_l, col, (0, 0, 0), mats)
    HR = mesh_part("PinkGlasses_Hinge_Right", mirror(hinge_l), col, (0, 0, 0), mats)
    piv_l = (LX1 + 1.5, 0, HINGE_Z[1] + 0.5)
    piv_r = (-LX1 - 1.5, 0, HINGE_Z[1] + 0.5)
    TL = mesh_part("PinkGlasses_Temple_Left", temple_l, col, piv_l, mats)
    TR = mesh_part("PinkGlasses_Temple_Right", mirror(temple_l), col, piv_r, mats)
    F.parent = root
    for o in (LL, LR, BR, HL, HR, TL, TR):
        o.parent = F
    return root, dict(F=F, TL=TL, TR=TR)


def animate(P):
    g = _ns["anim_tools"]()
    S, anim = g["S"], g["anim"]
    F, TL, TR = P["F"], P["TL"], P["TR"]
    rest = dict(loc=(0, 0, 0), rot=(0, 0, 0))
    table = dict(loc=(0, -0.30, -0.42), rot=(0, 0, 0))     # ниже и перед лицом — «со стола»
    hand = dict(loc=(0, -0.14, -0.05), rot=(8, 0, 0))      # у лица, дужки ещё сложены
    fold_l, fold_r = dict(rot=(0, 0, 88)), dict(rot=(0, 0, -88))
    open_ = dict(rot=(0, 0, 0))
    anim("PinkGlasses_PickUp", {F: [(1, table), (S(0.5), dict(loc=(0, -0.24, -0.2), rot=(4, 0, 0))), (S(1.0), hand)],
                                TL: [(1, fold_l), (S(1.0), fold_l)], TR: [(1, fold_r), (S(1.0), fold_r)]})
    anim("PinkGlasses_Wear", {
        F: [(1, hand), (S(0.5), dict(loc=(0, -0.08, -0.01), rot=(3, 0, 0))), (S(0.9), rest),
            (S(1.05), dict(loc=(0, 0, 0.006), rot=(0, 0, 0))), (S(1.3), rest)],
        TL: [(1, fold_l), (S(0.45), open_), (S(1.3), open_)],
        TR: [(1, fold_r), (S(0.45), open_), (S(1.3), open_)],
    })
    anim("PinkGlasses_Inspect", {F: [(1, rest), (S(0.4), dict(loc=(0, 0, 0.004), rot=(0, 0, 4))),
                                     (S(0.9), dict(loc=(0, 0, 0.004), rot=(0, 0, -4))), (S(1.5), rest)]})


ROOT, PARTS = build()
objs = [ROOT] + list(ROOT.children_recursive)
tris = sum(len(p.vertices) - 2 for o in objs if o.type == "MESH" for p in o.data.polygons)
print("glasses ok, треугольников", tris, "ширина", round(PARTS["F"].dimensions[0], 3))
