"""ITEM_CIGAR — дорогая сигара с золотым кольцом, серебряная зажигалка и пепельник, кубики 1 см (ТЗ Тима, 20.12.2026).

Основа — сигара и зажигалка Трипо и референсы Тима (тёмная сигара с кольцом, тлеющий конец, зажигалка
с откидной крышкой, кубический дым). Сигара лежит перед пепельником, зажигалка справа.

Объекты (ITEM_CIGAR): Cigar_Root (низ-центр) →
  Cigar_Body (шарнир — центр сигары) → Cigar_GoldBand, Cigar_Ember, Cigar_Smoke, Cigar_Grip (точка хвата);
  Cigar_Lighter_Body (шарнир — центр дна) → Cigar_Lighter_Lid (шарнир — задний верхний край), Cigar_Lighter_Flame;
  Cigar_Ashtray.
Анимации: Cigar_PickUp, Cigar_Light, Cigar_Puff, Cigar_PutDown, Cigar_Lighter_Open.
Свечение тлеющего конца — материал Cigar_EmberOrange (emissive, в Three.js можно менять emissiveIntensity).

Живой Blender:  exec(open(r".../cigar.py", encoding="utf-8").read(), {})
"""
import os

import bpy
import numpy as np

_ns = {}
exec(open(os.path.join(r"D:/Dev/painted-seven-web/assets/3d/scripts/items", "vox_common.py"),
          encoding="utf-8").read(), _ns)
rgb, mesh_part = _ns["rgb"], _ns["mesh_part"]
CELL = 0.01

MATS = {   # имя: (шероховатость, металл, alpha, свечение)
    "Cigar_DarkBrown": (0.85, 0.0, 1.0, None),
    "Cigar_TobaccoBrown": (0.85, 0.0, 1.0, None),
    "Cigar_Gold": (0.42, 0.6, 1.0, None),
    "Cigar_EmberOrange": (0.6, 0.0, 1.0, (1.0, 0.35, 0.05)),
    "Cigar_Charcoal": (0.95, 0.0, 1.0, None),
    "Cigar_Silver": (0.3, 0.8, 1.0, None),
    "Cigar_AshtrayDark": (0.35, 0.3, 1.0, None),
    "Cigar_Smoke": (0.9, 0.0, 0.55, None),
    "Cigar_Flame": (0.5, 0.0, 1.0, (1.0, 0.7, 0.2)),
}
DARK = [rgb(h) for h in ("#28150b", "#23120a", "#2c180d")]
TOBACCO = [rgb(h) for h in ("#3c2213", "#432716")]
GOLD = [rgb("#c4922e"), rgb("#a87c28")]
BURG = rgb("#5a0f18")
EMBER = [rgb("#c84a10"), rgb("#a83a0e")]
EMBER_RED = rgb("#8a1a10")
CHAR = [rgb("#3c3a38"), rgb("#555250")]
SILVER = [rgb(h) for h in ("#8e9296", "#7e8288", "#9ea2a6")]
ASH = [rgb(h) for h in ("#2a1a18", "#331f1c", "#3d2622")]
SMOKE = rgb("#c8c4bf")
FLAME = [rgb("#ffb030"), rgb("#ff7a1a"), rgb("#ffe080")]

CIG_X = (-12, 11)            # сигара вдоль x, сечение 4 × 4 со срезанными углами (y -2..1, z 0..3)
CIG_Y0 = -7                  # сигара спереди: y = CIG_Y0 + (-2..1)
BAND_X = range(-8, -4)       # золотое кольцо
LIGHTER = (16, 4)            # центр зажигалки (x, y)
ASHTRAY = (-13, 7)           # центр пепельника


def section(full=True):
    """Клетки сечения (dy, dz): 4 × 4 без углов, или 2 × 2 (кончик)."""
    if not full:
        return [(dy, dz) for dy in (-1, 0) for dz in (1, 2)]
    return [(dy, dz) for dy in range(-2, 2) for dz in range(4) if not (dy in (-2, 1) and dz in (0, 3))]


def cigar():
    body, band, ember = {}, {}, {}
    x0, x1 = CIG_X
    for x in range(x0, x1 + 1):
        tip = x == x0                                   # закруглённая головка
        for dy, dz in section(not tip):
            y, z = CIG_Y0 + dy, dz
            if x >= x1 - 1:                             # тлеющий конец — 2 кубика
                if x == x1 and (dy, dz) in section(False):
                    ember[(x, y, z)] = ("Cigar_EmberOrange", EMBER[(dy + dz) % 2])
                elif x == x1:
                    ember[(x, y, z)] = ("Cigar_EmberOrange", EMBER_RED) if (dy + dz) % 2 else \
                        ("Cigar_Charcoal", CHAR[0])
                else:
                    ember[(x, y, z)] = ("Cigar_Charcoal", CHAR[(dy + dz) % 2])   # кольцо пепла
                continue
            if x in BAND_X:
                emblem = dz == 3 and dy in (-1, 0) and x in (-7, -6)            # пика-эмблема сверху
                band[(x, y, z)] = ("Cigar_EmberOrange", BURG) if False else \
                    (("Cigar_DarkBrown", BURG) if emblem else ("Cigar_Gold", GOLD[0] if x in (-8, -5) else GOLD[1]))
                continue
            k = (x + dz + (dy + 2) * 2) % 5                 # спиральная обёртка листа
            body[(x, y, z)] = ("Cigar_TobaccoBrown", TOBACCO[k % 2]) if k == 0 or tip else \
                ("Cigar_DarkBrown", DARK[k % 3])
    return body, band, ember


def lighter():
    """Зажигалка 5 × 3 × 10 см: корпус (z0..6) с золотой полоской, крышка (z7..9) на шарнире сзади,
    внутри под крышкой — «трубка» с огоньком."""
    lb, lid, flame = {}, {}, {}
    cx, cy = LIGHTER
    for x in range(cx - 2, cx + 3):
        for y in range(cy - 1, cy + 2):
            for z in range(7):
                col = ("Cigar_Gold", GOLD[0]) if z == 5 else ("Cigar_Silver", SILVER[(x + y + z) % 3])
                lb[(x, y, z)] = col
            for z in range(7, 10):
                lid[(x, y, z)] = ("Cigar_Silver", SILVER[(x + z) % 3])
    lb[(cx, cy - 2, 3)] = ("Cigar_Gold", GOLD[0])           # золотая кнопка спереди
    for z in (10, 11):
        flame[(cx, cy, z)] = ("Cigar_Flame", FLAME[z % 2])
    flame[(cx, cy, 12)] = ("Cigar_Flame", FLAME[2])
    return lb, lid, flame


def ashtray():
    """Пепельник 12 × 12 × 3 см, тёмная бронза: дно, толстые стенки, 4 выемки для сигары по сторонам."""
    a = {}
    cx, cy = ASHTRAY
    for x in range(cx - 6, cx + 6):
        for y in range(cy - 6, cy + 6):
            dx, dy = abs(x + 0.5 - cx), abs(y + 0.5 - cy)
            if dx > 5 and dy > 5:
                continue                                    # срезанные углы
            a[(x, y, 0)] = ("Cigar_AshtrayDark", ASH[(x + y) % 3])
            wall = dx > 3.5 or dy > 3.5
            if not wall:
                continue
            notch = (dx < 1.5 or dy < 1.5)                  # выемки по центру каждой стороны
            for z in (1, 2):
                if z == 2 and notch:
                    continue
                a[(x, y, z)] = ("Cigar_AshtrayDark", ASH[(x + y + z) % 3])
    return a


def smoke():
    s = {}
    for (x, y, z) in ((0, 0, 0), (1, 0, 2), (0, -1, 4), (1, -1, 6), (0, 0, 8)):
        s[(CIG_X[1] + x, CIG_Y0 + y, 4 + z)] = ("Cigar_Smoke", SMOKE)
    return s


def build():
    col = _ns["collection"]("ITEM_CIGAR")
    mats = {}
    for n, (r, m, a, em) in MATS.items():
        mt = _ns["material"](n, r, m)
        bs = next(nd for nd in mt.node_tree.nodes if nd.type == "BSDF_PRINCIPLED")
        bs.inputs["Alpha"].default_value = a
        if a < 1.0:
            try:
                mt.surface_render_method = "BLENDED"
            except Exception:
                mt.blend_method = "BLEND"
        if em:
            bs.inputs["Emission Color"].default_value = (*em, 1.0)
            bs.inputs["Emission Strength"].default_value = 0.6
        mats[n] = mt
    root = bpy.data.objects.new("Cigar_Root", None)
    root.empty_display_size = 0.08
    col.objects.link(root)
    body, band, ember = cigar()
    mid = ((CIG_X[0] + CIG_X[1] + 1) / 2, CIG_Y0, 2)
    C = mesh_part("Cigar_Body", body, col, mid, mats)
    BD = mesh_part("Cigar_GoldBand", band, col, mid, mats)
    E = mesh_part("Cigar_Ember", ember, col, (CIG_X[1] + 1, CIG_Y0, 2), mats)
    SM = mesh_part("Cigar_Smoke", smoke(), col, (CIG_X[1] + 0.5, CIG_Y0, 4), mats)
    lb, lid, flame = lighter()
    cx, cy = LIGHTER
    LB = mesh_part("Cigar_Lighter_Body", lb, col, (cx + 0.5, cy + 0.5, 0), mats)
    LD = mesh_part("Cigar_Lighter_Lid", lid, col, (cx + 0.5, cy + 2, 7), mats)
    FL = mesh_part("Cigar_Lighter_Flame", flame, col, (cx + 0.5, cy + 0.5, 10), mats)
    AT = mesh_part("Cigar_Ashtray", ashtray(), col, (ASHTRAY[0], ASHTRAY[1], 0), mats)
    grip = bpy.data.objects.new("Cigar_Grip", None)            # точка хвата рукой (у головки, за кольцом)
    grip.empty_display_size = 0.02
    col.objects.link(grip)
    for o in (C, LB, AT):
        o.parent = root
    for o, p in ((BD, mid), (E, (CIG_X[1] + 1, CIG_Y0, 2)), (SM, (CIG_X[1] + 0.5, CIG_Y0, 4)),
                 (grip, (-10, CIG_Y0, 2))):
        o.parent = C
        o.location = tuple((np.array(p) - np.array(mid)) * CELL)
        o["rest_loc"] = tuple(o.location)
    for o, p in ((LD, (cx + 0.5, cy + 2, 7)), (FL, (cx + 0.5, cy + 0.5, 10))):
        o.parent = LB
        o.location = tuple((np.array(p) - np.array((cx + 0.5, cy + 0.5, 0))) * CELL)
        o["rest_loc"] = tuple(o.location)
    return root, dict(C=C, E=E, SM=SM, LB=LB, LD=LD, FL=FL, mid=mid)


def animate(P):
    g = _ns["anim_tools"]()
    S, anim = g["S"], g["anim"]
    C, E, SM, LB, LD, FL = P["C"], P["E"], P["SM"], P["LB"], P["LD"], P["FL"]
    rest = dict(loc=(0, 0, 0), rot=(0, 0, 0))
    held = dict(loc=(0, -0.02, 0.18), rot=(0, 0, 0))           # «в руке»: подняли над столом
    face = dict(loc=(-0.02, -0.05, 0.26), rot=(0, -12, 0))     # к лицу
    hid = dict(scale=(0.001, 0.001, 0.001))
    shown = dict(scale=(1, 1, 1))
    # кончик сигары в позе held (мир): x = конец сигары, y, z
    ember_w = np.array([(CIG_X[1] + 1.5) * CELL, CIG_Y0 * CELL - 0.02, 0.02 + 0.18])
    lighter_rest = np.array([(LIGHTER[0] + 0.5) * CELL, (LIGHTER[1] + 0.5) * CELL, 0.0])
    flame_up = np.array([0.0, 0.0, 0.11])
    d = ember_w + np.array([0.025, 0.0, -0.012]) - (lighter_rest + flame_up)
    near = dict(loc=tuple(d), rot=(0, 0, 0))
    anim("Cigar_PickUp", {C: [(1, rest), (S(0.5), dict(loc=(0, -0.01, 0.08), rot=(0, 0, 5))), (S(1.2), held)],
                          SM: [(1, hid), (S(1.2), hid)], FL: [(1, hid), (S(1.2), hid)]})
    anim("Cigar_Light", {
        C: [(1, held), (S(3.0), held)],
        LB: [(1, rest), (S(0.6), dict(loc=(d[0] * 0.5, d[1] * 0.5, d[2] * 0.7), rot=(0, 0, 0))), (S(1.0), near),
             (S(2.2), near), (S(2.7), dict(loc=(d[0] * 0.3, d[1] * 0.3, 0.05), rot=(0, 0, 0))), (S(3.0), rest)],
        LD: [(1, dict(rot=(0, 0, 0))), (S(0.7), dict(rot=(0, 0, 0))), (S(0.95), dict(rot=(-115, 0, 0))),
             (S(2.2), dict(rot=(-115, 0, 0))), (S(2.45), dict(rot=(0, 0, 0))), (S(3.0), dict(rot=(0, 0, 0)))],
        FL: [(1, hid), (S(0.95), hid), (S(1.1), shown), (S(2.1), shown), (S(2.25), hid), (S(3.0), hid)],
        E: [(1, dict(scale=(1, 1, 1))), (S(1.3), dict(scale=(1, 1, 1))), (S(1.7), dict(scale=(1.25, 1.15, 1.15))),
            (S(2.2), dict(scale=(1.1, 1.05, 1.05))), (S(3.0), dict(scale=(1, 1, 1)))],
        SM: [(1, hid), (S(3.0), hid)],
    })
    anim("Cigar_Puff", {
        C: [(1, held), (S(0.7), face), (S(1.6), face), (S(2.3), held), (S(3.0), held)],
        E: [(1, dict(scale=(1, 1, 1))), (S(0.7), dict(scale=(1, 1, 1))), (S(1.1), dict(scale=(1.3, 1.2, 1.2))),
            (S(1.6), dict(scale=(1, 1, 1))), (S(3.0), dict(scale=(1, 1, 1)))],
        SM: [(1, dict(loc=(0, 0, 0), scale=(0.001, 0.001, 0.001))), (S(1.1), dict(loc=(0, 0, 0), scale=(0.001, 0.001, 0.001))),
             (S(1.5), dict(loc=(0, 0, 0.02), scale=(1, 1, 1))), (S(2.6), dict(loc=(0, 0, 0.12), scale=(1.4, 1.4, 1.4))),
             (S(3.0), dict(loc=(0, 0, 0.16), scale=(0.001, 0.001, 0.001)))],
    })
    anim("Cigar_PutDown", {C: [(1, held), (S(0.7), dict(loc=(0, -0.01, 0.07), rot=(0, 0, 4))), (S(1.2), rest)],
                           SM: [(1, hid), (S(1.2), hid)], FL: [(1, hid), (S(1.2), hid)]})
    anim("Cigar_Lighter_Open", {
        LD: [(1, dict(rot=(0, 0, 0))), (S(0.3), dict(rot=(-118, 0, 0))), (S(0.4), dict(rot=(-110, 0, 0))),
             (S(1.2), dict(rot=(-110, 0, 0))), (S(1.45), dict(rot=(0, 0, 0))), (S(1.6), dict(rot=(0, 0, 0)))],
        FL: [(1, hid), (S(0.4), hid), (S(0.5), shown), (S(1.2), shown), (S(1.3), hid), (S(1.6), hid)],
    })


def rest_pose(P):
    for o in (P["SM"], P["FL"]):
        o.scale = (0.001, 0.001, 0.001)


ROOT, PARTS = build()
rest_pose(PARTS)
objs = [ROOT] + list(ROOT.children_recursive)
tris = sum(len(p.vertices) - 2 for o in objs if o.type == "MESH" for p in o.data.polygons)
print("cigar ok, треугольников", tris)
