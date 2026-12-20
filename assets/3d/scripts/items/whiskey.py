"""ITEM_WHISKEY — бутылка дорогого виски и два хрустальных бокала, кубики 1 см (ТЗ Тима, 20.12.2026).

Основа — бутылка и бокалы Трипо и референсы Тима: прямоугольная бутылка янтарного стекла с виски внутри,
ступенчатые плечи, горлышко с воротничком, массивная пробка тёмного дерева с золотом, бордовая этикетка
с золотой рамкой и пикой; два низких бокала с гранями (срезанные углы) и толстым дном.
Всё симметрично слева направо (зеркало x -> -1-x), бокалы стоят спереди по обе стороны.

Объекты (ITEM_WHISKEY): Whiskey_Root (низ-центр) →
  Whiskey_Bottle_Body (толстое дно, шарнир в центре дна) → Whiskey_Bottle_Glass, Whiskey_Liquid,
      Whiskey_Label;
  Whiskey_Stopper (шарнир — низ шляпки) → Whiskey_Stopper_Gold;
  Whiskey_Glass_Left → Whiskey_Liquid_Left; Whiskey_Glass_Right → Whiskey_Liquid_Right (шарнир — низ напитка);
  Whiskey_Pour_Stream (струя, шарнир сверху).
Анимации: Whiskey_Uncork, Whiskey_Pour, Whiskey_Toast.

Живой Blender:  exec(open(r".../whiskey.py", encoding="utf-8").read(), {})
"""
import math
import os

import bpy
import numpy as np

_ns = {}
exec(open(os.path.join(r"D:/Dev/painted-seven-web/assets/3d/scripts/items", "vox_common.py"),
          encoding="utf-8").read(), _ns)
rgb, mesh_part, mirror_x = _ns["rgb"], _ns["mesh_part"], _ns["mirror_x"]
CELL = 0.01

MATS = {   # имя: (шероховатость, металл, прозрачность alpha)
    "Whiskey_DarkAmberGlass": (0.15, 0.0, 0.6),
    "Whiskey_Liquid": (0.25, 0.0, 0.92),
    "Whiskey_BurgundyLabel": (0.8, 0.0, 1.0),
    "Whiskey_Gold": (0.42, 0.65, 1.0),
    "Whiskey_DarkWood": (0.7, 0.0, 1.0),
    "Whiskey_CrystalGlass": (0.08, 0.0, 0.38),
}
AMBER = [rgb(h) for h in ("#7a4416", "#6b3a12", "#844a18")]
LIQUID = [rgb(h) for h in ("#c06a1e", "#b0601a")]
LABEL = rgb("#5a0f18")
GOLD = [rgb("#c4922e"), rgb("#a87c28")]
WOOD = [rgb(h) for h in ("#3a2414", "#442a18")]
CRYSTAL = [rgb(h) for h in ("#dfe6ea", "#c6d0d6", "#eef2f4")]

# бутылка: (z, полуширина по x, y от, y до) — снаружи
BOTTLE = [(z, 6, -4, 3) for z in range(0, 18)] + [
    (18, 5, -3, 2), (19, 4, -2, 1), (20, 3, -2, 1)] + [(z, 2, -2, 1) for z in range(21, 25)] + [(25, 3, -3, 2)]
LIQ_TOP = 14                       # уровень виски в бутылке (последний ряд)
GLASS_X = 11                       # центр бокала по x (левый — зеркально), кубики
GLASS_Y = (-13, -6)                # бокалы спереди бутылки
SPADE = ["..##..", ".####.", "######", "######", "..##..", ".####."]   # пика на этикетке, сверху вниз (z 13..8)


def tone(pal, x, y, z):
    xx = x if x >= 0 else -1 - x
    return pal[(xx * 3 + (y + 20) * 5 + z * 7) % len(pal)]


def bottle():
    glass, liquid, base, label, stopper, gold = {}, {}, {}, {}, {}, {}
    for z, hx, y0, y1 in BOTTLE:
        for x in range(hx):
            for y in range(y0, y1 + 1):
                shell = x == hx - 1 or y in (y0, y1)
                if z <= 1:
                    base[(x, y, z)] = ("Whiskey_DarkAmberGlass", tone(AMBER, x, y, z))   # толстое дно
                elif shell or z == 25:
                    glass[(x, y, z)] = ("Whiskey_DarkAmberGlass", tone(AMBER, x, y, z))
                elif z <= LIQ_TOP:
                    liquid[(x, y, z)] = ("Whiskey_Liquid", tone(LIQUID, x, y, z))
    # воротничок горлышка (z25) — с отверстием под пробку
    for y in (-1, 0):
        glass.pop((0, y, 25), None)
    # этикетка — на кубик перед стеклом (y = -5), 10 × 12, рамка и пика золотые, внизу золотая «надпись»
    for x in range(5):
        for z in range(4, 16):
            frame = x == 4 or z in (4, 15)
            label[(x, -5, z)] = ("Whiskey_Gold", GOLD[0]) if frame else ("Whiskey_BurgundyLabel", LABEL)
    for r, row in enumerate(SPADE):
        z = 13 - r
        for c, ch in enumerate(row):
            x = c - 3
            if ch == "#" and x >= 0:
                label[(x, -5, z)] = ("Whiskey_Gold", GOLD[0])
    for x in range(3):
        label[(x, -5, 6)] = ("Whiskey_Gold", GOLD[1])                             # строка «надписи»
    # пробка: узкая часть в горлышке (z23..25), широкая шляпка (z26..28), золотая шишечка сверху (z29)
    for z in (23, 24, 25):
        for y in (-1, 0):
            stopper[(0, y, z)] = ("Whiskey_DarkWood", WOOD[0])
    for z in (26, 27, 28):
        for x in range(3):
            for y in range(-3, 3):
                if x == 2 and y in (-3, 2) and z == 28:
                    continue                                                      # скруглённые углы
                stopper[(x, y, z)] = ("Whiskey_DarkWood", tone(WOOD, x, y, z))
    for y in (-1, 0):
        gold[(0, y, 29)] = ("Whiskey_Gold", GOLD[0])
    for x in range(3):
        for y in range(-3, 3):
            if x == 2 or y in (-3, 2):
                stopper[(x, y, 26)] = ("Whiskey_Gold", GOLD[1])                   # золотой ободок шляпки
    return [mirror_x(p) for p in (base, glass, liquid, label, stopper, gold)]


def tumbler(cx):
    """Бокал с центром x = cx (между кубиками cx-1 и cx): дно 6 × 6 (z0..1), стенки 8 × 8 со срезанными углами
    (z2..8), внутри виски (z2..4). Возвращает (стекло, напиток)."""
    g, liq = {}, {}
    y0, y1 = GLASS_Y
    yc = (y0 + y1 + 1) / 2
    for z in range(0, 9):
        for x in range(cx - 4, cx + 4):
            for y in range(y0, y1 + 1):
                dx, dy = abs(x + 0.5 - cx), abs(y + 0.5 - yc)
                if z <= 1:
                    if dx < 3 and dy < 3:
                        g[(x, y, z)] = ("Whiskey_CrystalGlass", CRYSTAL[(x + y) % 3])
                    continue
                if dx > 3 and dy > 3:
                    continue                                                      # грани: срезанный угол
                outer = dx > 3 or dy > 3 or (dx > 2 and dy > 2)
                if outer:
                    g[(x, y, z)] = ("Whiskey_CrystalGlass", CRYSTAL[(x + z) % 3])
                elif z <= 4:
                    liq[(x, y, z)] = ("Whiskey_Liquid", LIQUID[(x + y + z) % 2])
    return g, liq


def mirror_glass(cells):
    return {(-1 - x, y, z): v for (x, y, z), v in cells.items()}


def build():
    col = _ns["collection"]("ITEM_WHISKEY")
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
        mats[n] = mt
    root = bpy.data.objects.new("Whiskey_Root", None)
    root.empty_display_size = 0.08
    col.objects.link(root)
    base, glass, liquid, label, stopper, gold = bottle()
    B = mesh_part("Whiskey_Bottle_Body", base, col, (0, 0, 0), mats)
    G = mesh_part("Whiskey_Bottle_Glass", glass, col, (0, 0, 0), mats)
    L = mesh_part("Whiskey_Liquid", liquid, col, (0, 0, 2), mats)
    T = mesh_part("Whiskey_Label", label, col, (0, 0, 0), mats)
    S = mesh_part("Whiskey_Stopper", stopper, col, (0, -0.5, 26), mats)
    SG = mesh_part("Whiskey_Stopper_Gold", gold, col, (0, -0.5, 29), mats)
    B.parent = root
    for o in (G, L, T):
        o.parent = B
    S.parent = root                                   # пробку снимают и кладут на стол — она не ездит с бутылкой
    SG.parent = S
    SG.location = (0, 0, 3 * CELL)
    SG["rest_loc"] = tuple(SG.location)
    gR, lR = tumbler(GLASS_X)
    gL, lL = mirror_glass(gR), mirror_glass(lR)
    yc = (GLASS_Y[0] + GLASS_Y[1] + 1) / 2
    GR = mesh_part("Whiskey_Glass_Right", gR, col, (GLASS_X, yc, 0), mats)
    GL = mesh_part("Whiskey_Glass_Left", gL, col, (-GLASS_X, yc, 0), mats)
    LR = mesh_part("Whiskey_Liquid_Right", lR, col, (GLASS_X, yc, 2), mats)
    LL = mesh_part("Whiskey_Liquid_Left", lL, col, (-GLASS_X, yc, 2), mats)
    for gl, lq in ((GR, LR), (GL, LL)):
        gl.parent = root
        lq.parent = gl
        lq.location = (0, 0, 2 * CELL)
        lq["rest_loc"] = tuple(lq.location)
    # струя: столбик 2 × 2 над правым бокалом, от z22 до верха напитка (z5); шарнир сверху
    stream = {}
    for z in range(5, 23):
        for x in (GLASS_X - 1, GLASS_X):
            for y in (math.floor(yc) - 1, math.floor(yc)):
                if x == GLASS_X - 1 or z % 3:
                    stream[(x, y, z)] = ("Whiskey_Liquid", LIQUID[z % 2])
    ST = mesh_part("Whiskey_Pour_Stream", stream, col, (GLASS_X, yc, 23), mats)
    ST.parent = root
    return root, dict(B=B, S=S, SG=SG, GL=GL, GR=GR, LL=LL, LR=LR, ST=ST)


def animate(P):
    g = _ns["anim_tools"]()
    S, anim = g["S"], g["anim"]
    B, ST, GL, GR, LR = P["B"], P["ST"], P["GL"], P["GR"], P["LR"]
    hide = dict(scale=(0.001, 0.001, 0.001))
    # 1. Uncork ~1,2 с: пробка поворачивается, поднимается и ложится на стол; бутылка остаётся открытой
    off = dict(loc=(-0.13, 0.05, -0.23), rot=(0, 0, 50))          # пробка лежит на столе слева сзади
    anim("Whiskey_Uncork", {P["S"]: [(1, dict(loc=(0, 0, 0), rot=(0, 0, 0))), (S(0.3), dict(loc=(0, 0, 0.004), rot=(0, 0, 35))),
                                     (S(0.6), dict(loc=(0, 0, 0.06), rot=(0, 0, 50))),
                                     (S(1.0), dict(loc=(-0.12, 0.05, 0.0), rot=(0, 0, 50))), (S(1.2), off)],
                            ST: [(1, hide), (S(1.2), hide)]})
    # 2. Pour ~3 с: бутылка поднимается и наклоняется горлышком к правому бокалу, струя, уровень растёт
    th = 72.0
    mouth = 0.25
    gx, gy = GLASS_X * CELL, (GLASS_Y[0] + GLASS_Y[1] + 1) / 2 * CELL
    bx = gx - mouth * math.sin(math.radians(th))
    bz = 0.27 - mouth * math.cos(math.radians(th))
    tilt = dict(loc=(bx, gy, bz), rot=(0, th, 0))
    anim("Whiskey_Pour", {
        P["S"]: [(1, off), (S(3.0), off)],
        B: [(1, dict(loc=(0, 0, 0), rot=(0, 0, 0))), (S(0.3), dict(loc=(0, 0, 0.06), rot=(0, 0, 0))),
            (S(0.9), tilt), (S(2.1), tilt), (S(2.7), dict(loc=(0, 0, 0.06), rot=(0, 0, 0))),
            (S(3.0), dict(loc=(0, 0, 0), rot=(0, 0, 0)))],
        ST: [(1, hide), (S(0.9), hide), (S(1.15), dict(scale=(1, 1, 1))), (S(1.85), dict(scale=(1, 1, 1))),
             (S(2.1), hide), (S(3.0), hide)],
        LR: [(1, dict(scale=(1, 1, 1))), (S(1.15), dict(scale=(1, 1, 1))), (S(2.0), dict(scale=(1, 1, 1.6))),
             (S(3.0), dict(scale=(1, 1, 1.6)))],
    })
    # 3. Toast ~1,8 с: бокалы поднимаются навстречу, касаются над столом перед бутылкой, возвращаются
    meet = (GLASS_X - 4.2) * CELL
    anim("Whiskey_Toast", {
        GL: [(1, dict(loc=(0, 0, 0), rot=(0, 0, 0))), (S(0.6), dict(loc=(meet * 0.8, 0, 0.09), rot=(0, 8, 0))),
             (S(0.85), dict(loc=(meet, 0, 0.10), rot=(0, 12, 0))), (S(1.0), dict(loc=(meet * 0.93, 0, 0.10), rot=(0, 8, 0))),
             (S(1.8), dict(loc=(0, 0, 0), rot=(0, 0, 0)))],
        GR: [(1, dict(loc=(0, 0, 0), rot=(0, 0, 0))), (S(0.6), dict(loc=(-meet * 0.8, 0, 0.09), rot=(0, -8, 0))),
             (S(0.85), dict(loc=(-meet, 0, 0.10), rot=(0, -12, 0))), (S(1.0), dict(loc=(-meet * 0.93, 0, 0.10), rot=(0, -8, 0))),
             (S(1.8), dict(loc=(0, 0, 0), rot=(0, 0, 0)))],
        ST: [(1, hide), (S(1.8), hide)],
    })


def rest():
    """В покое струи нет (сплющена до нуля)."""
    PARTS["ST"].scale = (0.001, 0.001, 0.001)


ROOT, PARTS = build()
rest()
objs = [ROOT] + list(ROOT.children_recursive)
tris = sum(len(p.vertices) - 2 for o in objs if o.type == "MESH" for p in o.data.polygons)
print("whiskey ok, треугольников", tris)
