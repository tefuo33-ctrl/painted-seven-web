"""ITEM_MONOCLE — старинный монокль: одна круглая прозрачная линза, массивная золотая оправа, длинная цепочка
из крупных звеньев с брелоком на конце. Кубики 1 см (ТЗ Тима, 20.12.2026; референс — монокль в верхнем ряду
справа и монокль Трипо).

Оси (Blender): x — вправо персонажа, −y — вперёд (от глаза), z — вверх. Monocle_Root — центр линзы (так он и
встаёт к правому глазу: monocle_fit.json — точка MONOCLE_EYE_SOCKET на кости M_head для каждого персонажа).
В покое монокль стоит вертикально, цепочка свисает прямо вниз от петли сбоку.

Объекты (ITEM_MONOCLE): Monocle_Root → Monocle_GoldFrame (линза и оправа двигаются вместе) → Monocle_Lens,
Monocle_Attachment (петля — с внешней стороны, к виску), MONOCLE_GRIP (хват — край оправы у носа),
Monocle_Chain (начало цепочки у петли) → Monocle_Chain_Link_01..12 (каждое — дочернее предыдущего)
→ Monocle_Chain_End (брелок).
Анимации: Monocle_PickUp, Monocle_Inspect, Monocle_PutDown, Monocle_Chain_Idle.

Живой Blender:  exec(open(r".../monocle.py", encoding="utf-8").read(), {})
"""
import json
import math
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
    "Monocle_ClearGlass": (0.05, 0.0, 0.22),
    "Monocle_Gold": (0.4, 0.65, 1.0),
    "Monocle_GoldDark": (0.45, 0.6, 1.0),
    "Monocle_ChainGold": (0.4, 0.65, 1.0),
}
GOLD = [rgb("#d09a30"), rgb("#c08a2a")]
GOLD_DARK = rgb("#8c6420")
CHAIN = [rgb("#c8922c"), rgb("#b08026")]
GLASS = rgb("#d6ecf6")

R_OUT, R_IN = 7.0, 5.0         # оправа: кольцо от 5 до 7 кубиков от центра (линза — 10 см)
N_LINKS = 12
LINK_STEP = 2                  # звенья заходят друг в друга: шаг 2 кубика при высоте звена 3
ATTACH = (-9, 0)               # петля с внешней стороны (к виску правого глаза, x < 0)


def frame_cells():
    frame, lens = {}, {}
    for x in range(-8, 8):
        for z in range(-8, 8):
            r = math.hypot(x + 0.5, z + 0.5)
            if R_IN <= r < R_OUT:
                ang = math.degrees(math.atan2(z + 0.5, x + 0.5)) % 360
                deco = any(abs(ang - a) < 9 for a in (45, 135, 225, 315))
                for y in (-1, 0):
                    frame[(x, y, z)] = ("Monocle_GoldDark", GOLD_DARK) if deco and y == -1 else \
                        ("Monocle_Gold", GOLD[(x + z) % 2])
                if deco:
                    frame[(x, -2, z)] = ("Monocle_GoldDark", GOLD_DARK)       # выпуклые «заклёпки»
            elif r < R_IN:
                lens[(x, -1, z)] = ("Monocle_ClearGlass", GLASS)
    return frame, lens


def attach_cells():
    c = {}
    for (x, z) in ((7, 0), (8, 0), (8, -1), (8, 1), (9, 0), (9, -1), (9, 1)):
        if (x, z) == (8, 0):
            continue                                                         # дырочка петли
        c[(x, -1, z)] = ("Monocle_Gold", GOLD[0])
    return c


def link_cells(k):
    """Звено-колечко 3 × 3 без середины; чётные — в плоскости xz, нечётные — в плоскости yz."""
    c = {}
    for a in (-1, 0, 1):
        for z in (0, -1, -2):
            if a == 0 and z == -1:
                continue
            key = (a, 0, z) if k % 2 == 0 else (0, a, z)
            c[key] = ("Monocle_ChainGold", CHAIN[(a + z) % 2])
    return c


def end_cells():
    """Брелок: золотая перекладинка-«T» (как у карманных часов)."""
    c = {}
    for z in (0, -1):
        c[(0, 0, z)] = ("Monocle_ChainGold", CHAIN[0])
    for x in (-2, -1, 0, 1, 2):
        c[(x, 0, -2)] = ("Monocle_Gold", GOLD[0])
    c[(-2, 0, -3)] = ("Monocle_GoldDark", GOLD_DARK)
    c[(2, 0, -3)] = ("Monocle_GoldDark", GOLD_DARK)
    return c


def build():
    col = _ns["collection"]("ITEM_MONOCLE")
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
            mt.use_backface_culling = True
        mats[n] = mt
    root = bpy.data.objects.new("Monocle_Root", None)
    root.empty_display_size = 0.05
    col.objects.link(root)
    frame, lens = frame_cells()
    F = mesh_part("Monocle_GoldFrame", frame, col, (0, 0, 0), mats)
    L = mesh_part("Monocle_Lens", lens, col, (0, 0, 0), mats)
    A = mesh_part("Monocle_Attachment", {(-1 - x, y, z): v for (x, y, z), v in attach_cells().items()}, col, (0, 0, 0), mats)
    F.parent = root
    L.parent = A.parent = F
    grip = bpy.data.objects.new("MONOCLE_GRIP", None)
    grip.empty_display_size = 0.015
    col.objects.link(grip)
    grip.parent = F
    grip.location = (R_OUT * CELL, -0.005, 0.0)           # край оправы напротив петли (к носу)
    chain = bpy.data.objects.new("Monocle_Chain", None)
    chain.empty_display_size = 0.01
    col.objects.link(chain)
    chain.parent = F
    chain.location = ((ATTACH[0] + 0.5) * CELL, -0.5 * CELL, (ATTACH[1] - 0.5) * CELL)
    chain["rest_loc"] = tuple(chain.location)
    links, parent = [], chain
    for k in range(N_LINKS):
        lk = mesh_part(f"Monocle_Chain_Link_{k + 1:02d}", link_cells(k), col, (0.5 if k % 2 == 0 else 0, 0 if k % 2 == 0 else 0.5, 0), mats)
        lk.parent = parent
        lk.location = (0, 0, 0 if k == 0 else -LINK_STEP * CELL)
        lk["rest_loc"] = tuple(lk.location)
        links.append(lk)
        parent = lk
    E = mesh_part("Monocle_Chain_End", end_cells(), col, (0.5, 0, 0), mats)
    E.parent = parent
    E.location = (0, 0, -LINK_STEP * CELL)
    E["rest_loc"] = tuple(E.location)
    return root, dict(F=F, chain=chain, links=links, E=E)


def animate(P):
    g = _ns["anim_tools"]()
    S, anim = g["S"], g["anim"]
    F, CH, LK = P["F"], P["chain"], P["links"]
    rest = dict(loc=(0, 0, 0), rot=(0, 0, 0))
    table = dict(loc=(0, -0.28, -0.45), rot=(-90, 0, 0))       # лежит на столе
    hand = dict(loc=(0.02, -0.16, -0.06), rot=(0, 0, 8))         # в руке перед лицом
    eye = rest                                                  # у глаза (точка MONOCLE_EYE_SOCKET)
    on_table = [(0, 0, 30 if k % 4 < 2 else -30) for k in range(N_LINKS)]   # цепочка змейкой по столу
    hanging = [(0, 0, 0)] * N_LINKS

    def chain_keys(frames):
        spec = {}
        for k, ob in enumerate(LK):
            spec[ob] = [(fr, dict(rot=pose[k])) for fr, pose in frames]
        return spec

    sway = lambda a: [(0, a * (1 if k < 6 else 0.6), 0) for k in range(N_LINKS)]
    anim("Monocle_PickUp", {F: [(1, table), (S(0.5), dict(loc=(0.01, -0.24, -0.25), rot=(-45, 0, 4))), (S(1.2), hand)],
                            CH: [(1, dict(rot=(0, 0, 0))), (S(1.2), dict(rot=(0, 0, 0)))],
                            **chain_keys([(1, on_table), (S(0.6), sway(6)), (S(1.0), sway(-4)), (S(1.2), hanging)])})
    anim("Monocle_Inspect", {F: [(1, hand), (S(0.6), eye), (S(1.1), dict(loc=(0, 0, 0.003), rot=(0, 0, -3))),
                                 (S(1.6), dict(loc=(0, 0, 0.002), rot=(0, 0, 3))), (S(2.2), eye)],
                             **chain_keys([(1, hanging), (S(0.6), sway(8)), (S(1.2), sway(-6)), (S(1.7), sway(3)), (S(2.2), hanging)])})
    anim("Monocle_PutDown", {F: [(1, eye), (S(0.4), hand), (S(0.9), dict(loc=(0.01, -0.24, -0.25), rot=(-45, 0, 4))), (S(1.3), table)],
                             **chain_keys([(1, hanging), (S(0.4), sway(7)), (S(0.9), sway(-5)), (S(1.3), on_table)])})
    anim("Monocle_Chain_Idle", chain_keys([(1, hanging), (S(0.6), sway(5)), (S(1.3), sway(-4)), (S(2.0), hanging)]))


def rest_pose(P):
    for ob in [P["F"], P["chain"], P["E"]] + P["links"]:
        ob.rotation_euler = (0, 0, 0)
        if "rest_loc" in ob:
            ob.location = ob["rest_loc"]
    P["F"].location = (0, 0, 0)


# Точка у глаза для каждого персонажа (оси головы Blender: правый глаз — x < 0), масштаб монокля.
EYES = {
    "purple_suit":       dict(pos=(-0.09, -0.205, 0.23), scale=1.0),
    "young_woman_cubes": dict(pos=(-0.055, -0.14, 0.16), scale=0.65),
    "young_woman":       dict(pos=(-0.06, -0.14, 0.16), scale=0.65),
    "male_solid":        dict(pos=(-0.08, -0.198, 0.25), scale=1.0),
    "male_base":         dict(pos=(-0.08, -0.198, 0.25), scale=1.0),
    "man_01":            dict(pos=(-0.06, -0.207, 0.195), scale=0.75),
    "man_02":            dict(pos=(-0.075, -0.207, 0.25), scale=0.75),
    "man_03":            dict(pos=(-0.0715, -0.182, 0.162), scale=0.8),
    "man_04":            dict(pos=(-0.095, -0.207, 0.215), scale=0.75),
    "man_05":            dict(pos=(-0.105, -0.217, 0.125), scale=0.8),
    "woman_01":          dict(pos=(-0.105, -0.207, 0.115), scale=0.75),
    "woman_02":          dict(pos=(-0.095, -0.207, 0.18), scale=0.75),
}


def write_fit():
    chars = {k: {"parent": "M_head", "position": [v["pos"][0], v["pos"][2], -v["pos"][1]], "rotation": [0, 0, 0],
                 "scale": [v["scale"]] * 3} for k, v in EYES.items()}
    data = {"socket": "MONOCLE_EYE_SOCKET",
            "notes": "Пустышка MONOCLE_EYE_SOCKET — дочерняя M_head (glTF, метры модели): в Monocle_Inspect монокль "
                     "приходит в неё (Monocle_Root = центр линзы у правого глаза). Хват рукой — MONOCLE_GRIP.",
            "default": chars["purple_suit"], "characters": chars}
    for p in (os.path.join(REPO, "public", "models", "items", "monocle_fit.json"),
              os.path.join(REPO, "assets", "3d", "export", "items", "monocle_fit.json")):
        json.dump(data, open(p, "w", encoding="utf-8"), ensure_ascii=False, indent=1)


ROOT, PARTS = build()
objs = [ROOT] + list(ROOT.children_recursive)
tris = sum(len(p.vertices) - 2 for o in objs if o.type == "MESH" for p in o.data.polygons)
print("monocle ok, треугольников", tris)
