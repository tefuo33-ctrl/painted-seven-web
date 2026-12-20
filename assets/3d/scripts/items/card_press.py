"""ITEM_CARD_PRESS — старинный настольный карточный пресс: тёмное дерево, латунь, винт с Т-ручкой, прижимная
площадка, шестерёнки сбоку; под прессом — семёрка пик из колоды игры. Кубики 1 см (ТЗ Тима, 20.12.2026;
референс — пресс в нижнем ряду коллекции предметов и пресс Трипо).

Карта — настоящая карта игры: размер как в игре (CARD_W × CARD_H = 1 × 1,5 ед. игры = 13,7 × 20,5 см),
рисунок — ячейка 7♠ атласа public/cards/cards.png. Лежит длинной стороной поперёк пресса.

Объекты (ITEM_CARD_PRESS): CardPress_Root (низ-центр) → CardPress_Base (основание; шарнир — центр низа)
→ CardPress_Base_Trim, CardPress_CardPlatform, CardPress_LeftSupport, CardPress_RightSupport,
CardPress_TopBeam, CardPress_Gears (вращаются вокруг оси x), CardPress_Card,
CardPress_Screw (ось — вертикаль по центру) → CardPress_Handle, и CardPress_PressPlate (только вверх-вниз).
Анимации: CardPress_PickUp, CardPress_PlaceCard, CardPress_Activate, CardPress_Reset.

Живой Blender:  exec(open(r".../card_press.py", encoding="utf-8").read(), {})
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
REPO = _ns["REPO"]

MATS = {
    "CardPress_DarkWood": (0.8, 0.0),
    "CardPress_WarmWood": (0.75, 0.0),
    "CardPress_Gold": (0.42, 0.6),
    "CardPress_Bronze": (0.45, 0.5),
    "CardPress_DarkMetal": (0.5, 0.6),
}
DARK = [rgb(h) for h in ("#3a2012", "#331c10", "#40251a")]
WARM = [rgb(h) for h in ("#6a3e22", "#74462a")]
GOLD = [rgb("#c4922e"), rgb("#a87c28")]
BRONZE = [rgb("#7a5228"), rgb("#64421e")]
METAL = rgb("#2e2a28")

CARD_W_M, CARD_H_M = 0.137, 0.205        # карта игры в метрах (CARD_W 1 × CARD_H 1,5 ед.; 1 м = 7,31 ед.)
PLATE_REST_Z = 9                         # низ прижимной площадки в покое, кубиков
CARD_TOP = 0.052                         # верх карты, м
TRAVEL = PLATE_REST_Z * CELL - CARD_TOP - 0.001


def tone(pal, x, y, z):
    xx = x if x >= 0 else -1 - x
    return pal[(xx * 3 + (y + 20) * 5 + z * 7) % len(pal)]


def parts():
    base, trim, plat, sup, beam, screw, handle, plate, gears = ({} for _ in range(9))
    for x in range(14):                                   # основание 28 × 20 × 4, край сверху светлее
        for y in range(-10, 10):
            for z in range(4):
                edge = z == 3 and (x == 13 or y in (-10, 9))
                base[(x, y, z)] = ("CardPress_WarmWood", tone(WARM, x, y, z)) if edge else \
                    ("CardPress_DarkWood", tone(DARK, x, y, z))
    for (x, y) in ((12, -10), (13, -10), (13, -9), (12, 9), (13, 9), (13, 8)):   # латунные уголки
        for z in (2, 3):
            trim[(x, y, z)] = ("CardPress_Gold", GOLD[0])
    for x in range(3):                                    # табличка спереди
        for z in (1, 2):
            trim[(x, -11, z)] = ("CardPress_Gold", GOLD[1])
    for x in range(11):                                   # площадка под карту
        for y in range(-8, 8):
            plat[(x, y, 4)] = ("CardPress_WarmWood", tone(WARM, x, y, 4))
    for x in (11, 12, 13):                                # стойка (левая; правая — зеркально)
        for y in range(-2, 2):
            for z in range(4, 24):
                sup[(x, y, z)] = ("CardPress_DarkWood", tone(DARK, x, y, z))
    for z in (7, 20):                                     # латунные крепления на стойке
        sup[(12, -3, z)] = ("CardPress_Gold", GOLD[0])
    for x in range(14):                                   # верхняя балка 28 × 6 × 4
        for y in range(-3, 3):
            for z in range(24, 28):
                if x < 2 and -1 <= y <= 0:
                    continue                              # отверстие под винт
                beam[(x, y, z)] = ("CardPress_DarkWood", tone(DARK, x, y, z))
    for z in (24, 27):
        beam[(13, -4, z)] = ("CardPress_Gold", GOLD[1])
    # винт 2 × 2 от площадки (z 11) через балку до ручки (z 33); резьба — тёмные полосы через кубик
    for z in range(11, 34):
        for x in (0,):
            for y in (-1, 0):
                screw[(x, y, z)] = ("CardPress_Bronze", BRONZE[(z // 2) % 2])
    for x in range(2):                                    # гайка-упор под площадкой
        for y in range(-2, 2):
            screw[(x, y, 10)] = ("CardPress_DarkMetal", METAL)
    # Т-ручка: ступица 4 × 4 (z 33..35) и перекладина через всю ширину с шарами на концах
    for x in range(2):
        for y in range(-2, 2):
            for z in range(33, 36):
                handle[(x, y, z)] = ("CardPress_Gold", GOLD[0])
    for x in range(2, 10):
        for y in (-1, 0):
            handle[(x, y, 34)] = ("CardPress_Gold", GOLD[(x // 2) % 2])
    for x in (10, 11):
        for y in range(-2, 2):
            for z in (33, 34, 35):
                handle[(x, y, z)] = ("CardPress_Gold", GOLD[0])
    # прижимная площадка 18 × 12 × 2 (латунь, тёмная кромка)
    for x in range(9):
        for y in range(-6, 6):
            for z in (PLATE_REST_Z, PLATE_REST_Z + 1):
                edge = x == 8 or y in (-6, 5)
                plate[(x, y, z)] = ("CardPress_DarkMetal", METAL) if edge and z == PLATE_REST_Z else \
                    ("CardPress_Gold", GOLD[(x + y) % 2])
    # шестерня на боку левой стойки (x = 14..15), ось — x; зубцы — ступеньки
    gy, gz = 0, 14
    for y in range(-5, 5):
        for z in range(9, 19):
            r = math.hypot(y + 0.5 - gy, z + 0.5 - gz)
            ang = math.atan2(z + 0.5 - gz, y + 0.5 - gy)
            tooth = (int((ang + math.pi) / (2 * math.pi) * 8) % 2 == 0)
            if r <= 3.2 or (r <= 4.6 and tooth):
                gears[(14, y, z)] = ("CardPress_Bronze", BRONZE[0] if r > 1.5 else BRONZE[1])
                if r <= 1.5:
                    gears[(15, y, z)] = ("CardPress_Gold", GOLD[0])
    return base, trim, plat, sup, beam, screw, handle, plate, gears


def card_mesh(col):
    """Карта: тонкий брусок 20,5 × 13,7 × 0,2 см, сверху — ячейка 7♠ атласа колоды (cards.png)."""
    w, h, t = CARD_H_M, CARD_W_M, 0.002
    z0 = CARD_TOP - t
    V = [(-w / 2, -h / 2, z0), (w / 2, -h / 2, z0), (w / 2, h / 2, z0), (-w / 2, h / 2, z0),
         (-w / 2, -h / 2, CARD_TOP), (w / 2, -h / 2, CARD_TOP), (w / 2, h / 2, CARD_TOP), (-w / 2, h / 2, CARD_TOP)]
    F = [(4, 5, 6, 7), (0, 3, 2, 1), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    me = bpy.data.meshes.new("CardPress_Card")
    me.from_pydata(V, [], F)
    uv = me.uv_layers.new()
    # атлас 10 × 5 ячеек; 7♠ — ячейка 1 (столбец 1, верхний ряд). Карта повёрнута: длинная сторона — по x.
    u0, u1 = 1 / 10, 2 / 10
    v0, v1 = 1 - 1 / 5, 1.0
    top = [(u0, v0), (u0, v1), (u1, v1), (u1, v0)]      # углы верхней грани: повернули на 90°
    back = [(9 / 10 + 0.01, 4 / 5 - 0.19)] * 4               # низ/кромки — светлое место рубашки
    loops = []
    for fi, f in enumerate(F):
        loops += top if fi == 0 else [(0.905, 0.62)] * 4
    uv.data.foreach_set("uv", [c for p in loops for c in p])
    m = bpy.data.materials.get("CardPress_CardSurface") or bpy.data.materials.new("CardPress_CardSurface")
    m.use_nodes = True
    nt = m.node_tree
    bs = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tex = next((n for n in nt.nodes if n.type == "TEX_IMAGE"), None) or nt.nodes.new("ShaderNodeTexImage")
    img = bpy.data.images.load(os.path.join(REPO, "public", "cards", "cards.png"), check_existing=True)
    tex.image = img
    tex.interpolation = "Closest"
    nt.links.new(tex.outputs["Color"], bs.inputs["Base Color"])
    bs.inputs["Roughness"].default_value = 0.6
    me.materials.append(m)
    ob = bpy.data.objects.new("CardPress_Card", me)
    col.objects.link(ob)
    return ob


def build():
    col = _ns["collection"]("ITEM_CARD_PRESS")
    mats = {n: _ns["material"](n, *v) for n, v in MATS.items()}
    root = bpy.data.objects.new("CardPress_Root", None)
    root.empty_display_size = 0.08
    col.objects.link(root)
    base, trim, plat, sup, beam, screw, handle, plate, gears = parts()
    B = mesh_part("CardPress_Base", mirror_x(base), col, (0, 0, 0), mats)
    T = mesh_part("CardPress_Base_Trim", mirror_x(trim), col, (0, 0, 0), mats)
    CP = mesh_part("CardPress_CardPlatform", mirror_x(plat), col, (0, 0, 0), mats)
    LS = mesh_part("CardPress_LeftSupport", sup, col, (0, 0, 0), mats)
    RS = mesh_part("CardPress_RightSupport", {(-1 - x, y, z): v for (x, y, z), v in sup.items()}, col, (0, 0, 0), mats)
    TB = mesh_part("CardPress_TopBeam", mirror_x(beam), col, (0, 0, 0), mats)
    SC = mesh_part("CardPress_Screw", mirror_x(screw), col, (0, 0, 10), mats)
    H = mesh_part("CardPress_Handle", mirror_x(handle), col, (0, 0, 33), mats)
    PL = mesh_part("CardPress_PressPlate", mirror_x(plate), col, (0, 0, PLATE_REST_Z), mats)
    G = mesh_part("CardPress_Gears", gears, col, (14, 0, 14), mats)
    C = card_mesh(col)
    B.parent = root
    for o in (T, CP, LS, RS, TB, SC, PL, G, C):
        o.parent = B
    H.parent = SC
    H.location = (0, 0, (33 - 10) * CELL)
    H["rest_loc"] = tuple(H.location)
    C["rest_loc"] = (0.0, 0.0, 0.0)
    return root, dict(B=B, SC=SC, H=H, PL=PL, G=G, C=C)


def animate(P):
    g = _ns["anim_tools"]()
    S, anim = g["S"], g["anim"]
    B, SC, PL, G, C = P["B"], P["SC"], P["PL"], P["G"], P["C"]
    up = dict(loc=(0, 0, 0), rot=(0, 0, 0))
    down = dict(loc=(0, 0, -TRAVEL), rot=(0, 0, 720))
    anim("CardPress_PickUp", {B: [(1, dict(loc=(0, 0.12, 0), rot=(0, 0, 0))), (S(0.4), dict(loc=(0, 0.08, 0.08), rot=(4, 0, 0))),
                                  (S(0.9), dict(loc=(0, 0.0, 0.03), rot=(0, 0, 0))), (S(1.2), up)]})
    anim("CardPress_PlaceCard", {C: [(1, dict(loc=(0.22, -0.12, 0.10), rot=(0, 0, 25))), (S(0.6), dict(loc=(0.08, -0.04, 0.05), rot=(0, 0, 8))),
                                     (S(1.0), dict(loc=(0, 0, 0.004), rot=(0, 0, 0))), (S(1.2), dict(loc=(0, 0, 0), rot=(0, 0, 0)))]})
    anim("CardPress_Activate", {
        SC: [(1, up), (S(0.3), up), (S(1.6), down), (S(1.7), dict(loc=(0, 0, -TRAVEL - 0.0015), rot=(0, 0, 735))),
             (S(2.1), down), (S(2.9), up)],
        PL: [(1, dict(loc=(0, 0, 0))), (S(0.45), dict(loc=(0, 0, 0))), (S(1.6), dict(loc=(0, 0, -TRAVEL))),
             (S(1.7), dict(loc=(0, 0, -TRAVEL - 0.0015))), (S(2.1), dict(loc=(0, 0, -TRAVEL))), (S(2.9), dict(loc=(0, 0, 0)))],
        G: [(1, dict(rot=(0, 0, 0))), (S(0.3), dict(rot=(0, 0, 0))), (S(1.6), dict(rot=(240, 0, 0))), (S(2.1), dict(rot=(240, 0, 0))),
            (S(2.9), dict(rot=(0, 0, 0)))],
    })
    anim("CardPress_Reset", {
        SC: [(1, down), (S(1.2), up)],
        PL: [(1, dict(loc=(0, 0, -TRAVEL))), (S(0.15), dict(loc=(0, 0, -TRAVEL))), (S(1.2), dict(loc=(0, 0, 0)))],
        G: [(1, dict(rot=(240, 0, 0))), (S(1.2), dict(rot=(0, 0, 0)))],
    })


def rest(P):
    for k in ("B", "SC", "H", "PL", "G", "C"):
        o = P[k]
        if "rest_loc" in o:
            o.location = o["rest_loc"]
        o.rotation_euler = (0, 0, 0)


ROOT, PARTS = build()
objs = [ROOT] + list(ROOT.children_recursive)
tris = sum(len(p.vertices) - 2 for o in objs if o.type == "MESH" for p in o.data.polygons)
print("press ok, треугольников", tris)
