"""ITEM_ENVELOPE — бордовый бумажный конверт с золотой окантовкой, кубики 1 см (ТЗ Тима, 20.12.2026).

Лежит на столе задней стороной вверх (клапан и печать сверху), лицевая сторона снизу — золотая рамка и пика.
Размер 24 × 16 см, край 3 см, середина «надута» до 4 см (+ клапан и печать) — внутри карман для слитков; под клапаном в задней
стороне — треугольный проём, через него видно тёмную внутреннюю бумагу и туда кладут слитки.

Объекты (ITEM_ENVELOPE): Envelope_Root (низ-центр) → Envelope_Front (лицевая сторона), Envelope_Body (стенки
и внутреннее дно), Envelope_Back (задняя сторона), Envelope_GoldBorder (окантовка), Envelope_Flap (клапан,
шарнир на дальнем крае) → Envelope_WaxSeal (печать, шарнир в центре низа).
Анимации: Envelope_Open, Envelope_Close, Envelope_Reveal (= открыть, для раскрытия заказа в начале взятки).

Живой Blender:  exec(open(r".../envelope.py", encoding="utf-8").read(), {})
"""
import os

import bpy
import numpy as np

_ns = {}
exec(open(os.path.join(r"D:/Dev/painted-seven-web/assets/3d/scripts/items", "vox_common.py"),
          encoding="utf-8").read(), _ns)
rgb, mesh_part, mirror_x = _ns["rgb"], _ns["mesh_part"], _ns["mirror_x"]

MATS = {
    "Envelope_BurgundyPaper": (0.85, 0.0),
    "Envelope_RedPaper": (0.85, 0.0),
    "Envelope_GoldTrim": (0.45, 0.6),
    "Envelope_Wax": (0.55, 0.0),
    "Envelope_InnerPaper": (0.9, 0.0),
}
BURGUNDY = [rgb(h) for h in ("#4e0e18", "#561020", "#4a0c16")]
RED = [rgb(h) for h in ("#6c1622", "#741a28")]
GOLD = [rgb("#c4922e"), rgb("#a87c28")]
WAX = [rgb("#7c1016"), rgb("#5e0b10")]
INNER = rgb("#240609")

HX, Y0, Y1 = 12, -8, 7           # x: -12..11, y: -8..7 (дальний край — +y, там шарнир клапана)
TIP = -2                         # острие клапана (ряд y)


def tone(pal, x, y, z):
    xx = x if x >= 0 else -1 - x
    return pal[(xx * 3 + y * 5 + z * 7) % len(pal)]


def flap_hw(y):
    """Полуширина клапана в ряду y: ровно на кубик за ряд (линия под 45°, как под линейкой) — от края 12
    у шарнира до 3 у острия, где печать."""
    return HX - (Y1 - y)


def ring(x, y):
    return x == HX - 1 or y in (Y0, Y1)


SPADE = ["..##..",    # пика на лицевой стороне (снизу), сверху вниз по y; 6 столбцов x -3..2
         ".####.",
         "######",
         "######",
         "..##..",
         ".####."]


def bulge(x, y):
    """Середина задней стороны выше края на кубик — бумага «надута» слитками внутри (не коробка)."""
    return x < HX - 2 and Y0 + 2 < y < Y1 - 2


def back_z(x, y):
    return 3 if bulge(x, y) else 2


def parts():
    front, body, back, border, flap, seal = {}, {}, {}, {}, {}, {}
    for x in range(HX):
        for y in range(Y0, Y1 + 1):
            # z0 — лицевая сторона (снизу), z1 — по краю стенка, внутри тёмное дно кармана
            front[(x, y, 0)] = ("Envelope_BurgundyPaper", tone(BURGUNDY, x, y, 0))
            if ring(x, y):
                body[(x, y, 1)] = ("Envelope_BurgundyPaper", tone(BURGUNDY, x, y, 1))
                border[(x, y, 2)] = ("Envelope_GoldTrim", GOLD[0])        # золотая окантовка сверху по краю
                continue
            body[(x, y, 1)] = ("Envelope_InnerPaper", INNER)
            # задняя сторона; под клапаном — проём (на 2 кубика уже клапана)
            if TIP + 1 <= y <= Y1 - 1 and x < flap_hw(y) - 2:
                continue
            low = y < TIP + 1 and (y - Y0) < (HX - x) * (TIP + 1 - Y0) / HX
            col = ("Envelope_RedPaper", tone(RED, x, y, 3)) if low else \
                ("Envelope_BurgundyPaper", tone(BURGUNDY, x, y, 3))
            back[(x, y, back_z(x, y))] = col
            if back_z(x, y) == 3 and not bulge(x + 1, y) or back_z(x, y) == 3 and not (bulge(x, y + 1) and bulge(x, y - 1)):
                back[(x, y, 2)] = col                                       # бортик «подушки»
    # пика на лицевой стороне (снизу, по центру)
    for r, row in enumerate(SPADE):
        y = 2 - r
        for c, ch in enumerate(row):
            x = c - 3
            if ch == "#" and x >= 0:
                front[(x, y, 0)] = ("Envelope_GoldTrim", GOLD[1])
    # клапан — над задней стороной (повторяет её ступень), треугольник; край — золото
    for y in range(TIP, Y1 + 1):
        hw = flap_hw(y)
        for x in range(hw):
            edge = x >= hw - 2 or y == Y1                 # кромка в 2 кубика — сплошная ступенчатая линия
            z = (back_z(x, y) if not ring(x, y) else 2) + 1
            flap[(x, y, z)] = ("Envelope_GoldTrim", GOLD[0]) if edge else \
                ("Envelope_BurgundyPaper", tone(BURGUNDY, x, y, 4))
    # печать — у острия клапана: диск 6 × 6 со срезанными углами (z5), сверху золотой знак (z6)
    for x in range(3):
        for y in range(TIP - 2, TIP + 4):
            if x == 2 and y in (TIP - 2, TIP + 3):
                continue
            seal[(x, y, 5)] = ("Envelope_Wax", WAX[0] if (x + y) % 3 else WAX[1])
    return [mirror_x(p) for p in (front, body, back, border, flap, seal)]


def build():
    col = _ns["collection"]("ITEM_ENVELOPE")
    mats = {n: _ns["material"](n, *v) for n, v in MATS.items()}
    root = bpy.data.objects.new("Envelope_Root", None)
    root.empty_display_size = 0.06
    col.objects.link(root)
    front, body, back, border, flap, seal = parts()
    F = mesh_part("Envelope_Front", front, col, (0, 0, 0), mats)
    B = mesh_part("Envelope_Body", body, col, (0, 0, 0), mats)
    K = mesh_part("Envelope_Back", back, col, (0, 0, 0), mats)
    G = mesh_part("Envelope_GoldBorder", border, col, (0, 0, 0), mats)
    hinge = (0, Y1 + 1, 3)
    L = mesh_part("Envelope_Flap", flap, col, hinge, mats)
    sp = (0, TIP + 1, 5)
    W = mesh_part("Envelope_WaxSeal", seal, col, sp, mats)
    for o in (F, B, K, G, L):
        o.parent = root
    W.parent = L
    W.location = tuple((np.array(sp) - np.array(hinge)) * 0.01)
    W["rest_loc"] = tuple(W.location)
    return root, L, W


def animate(L, W):
    g = _ns["anim_tools"]()
    S, anim = g["S"], g["anim"]
    OPEN = -155
    anim("Envelope_Open", {
        W: [(1, dict(loc=(0, 0, 0), scale=1.0)), (S(0.25), dict(loc=(0, 0, 0.012), scale=1.12)),
            (S(0.55), dict(loc=(0, 0, 0.02), scale=0.01)), (S(1.5), dict(loc=(0, 0, 0.02), scale=0.01))],
        L: [(1, dict(rot=(0, 0, 0))), (S(0.35), dict(rot=(0, 0, 0))), (S(1.3), dict(rot=(OPEN, 0, 0))),
            (S(1.5), dict(rot=(OPEN, 0, 0)))],
    })
    anim("Envelope_Close", {
        L: [(1, dict(rot=(OPEN, 0, 0))), (S(0.9), dict(rot=(0, 0, 0))), (S(1.5), dict(rot=(0, 0, 0)))],
        W: [(1, dict(loc=(0, 0, 0.02), scale=0.01)), (S(0.9), dict(loc=(0, 0, 0.02), scale=0.01)),
            (S(1.15), dict(loc=(0, 0, 0.006), scale=1.2)), (S(1.5), dict(loc=(0, 0, 0), scale=1.0))],
    })
    anim("Envelope_Reveal", {
        W: [(1, dict(loc=(0, 0, 0), scale=1.0)), (S(0.25), dict(loc=(0, 0, 0.012), scale=1.12)),
            (S(0.55), dict(loc=(0, 0, 0.02), scale=0.01)), (S(2.0), dict(loc=(0, 0, 0.02), scale=0.01))],
        L: [(1, dict(rot=(0, 0, 0))), (S(0.35), dict(rot=(0, 0, 0))), (S(1.3), dict(rot=(OPEN, 0, 0))),
            (S(2.0), dict(rot=(OPEN, 0, 0)))],
    })


ROOT, FLAP, SEAL = build()
objs = [ROOT] + list(ROOT.children_recursive)
tris = sum(len(p.vertices) - 2 for o in objs if o.type == "MESH" for p in o.data.polygons)
print("envelope ok, треугольников", tris)
