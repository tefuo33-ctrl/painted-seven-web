"""Покерный стол, вариант 2 (в игре с 22.12.2026, public/models/poker_table.glb). Размеры настоящие — в игре его не надо растягивать.
Верх — из кубиков 0,5 см (как у предметов), ножка — из кубиков 1 см. Узор симметричен по всем осям."""
import numpy as np

from voxel import Grid, Palette

RADIUS = 1.005       # край стола
RAIL = 0.055         # ширина борта (в игре был ~0.12)
LIP = 0.010          # насколько борт выше сукна (был 0.04)
FELT_Z = 0.72        # верх сукна
# Места на сукне у каждого игрока. x — вправо от него, y — от центра стола к нему.
# Те же числа — в src/three/table.ts (ITEM_SLOTS, TRICK_TRAY): меняешь здесь — меняй и там.
SLOT_R = 0.083                                  # круг под предмет
SLOTS = [(0.271, 0.649), (0.427, 0.559), (0.4275, 0.740)]  # три круга справа, треугольником: два к центру, один к краю
TRAY = (-0.280, 0.740)                          # ячейка под взятки слева
TRAY_HALF = (0.125, 0.080)

WOOD = Palette("Table2Wood", ["#24100b", "#34170f", "#451f14", "#582a1b", "#6a3524", "#7a402c"], base=3, roughness=0.92, specular=0.15)
DARK = Palette("Table2Dark", ["#1a0b08", "#24100b", "#34170f", "#451f14", "#582a1b"], base=2, roughness=0.95, specular=0.1)
FELT = Palette("Table2Felt", ["#23422a", "#294c30", "#2f5636", "#35603c"], base=1, roughness=1.0, specular=0.0)
BRASS = Palette("Table2Brass", ["#7a5a22", "#94702c", "#ad8638", "#c29a48"], base=1, roughness=0.6, metallic=0.0, specular=0.3)
M_WOOD, M_DARK, M_FELT, M_BRASS = 1, 2, 3, 4
PALETTES = {M_WOOD: WOOD, M_DARK: DARK, M_FELT: FELT, M_BRASS: BRASS}


def make_top():
    v = 0.005
    z0 = FELT_Z - 0.035
    g = Grid(v, size_xy=2 * RADIUS + 0.04, height=0.05, origin_z=z0)
    f = FELT_Z
    inner = RADIUS - RAIL
    # Борт: плоский сверху, край со снятой фаской.
    for k in range(9):
        top = f + LIP - k * v
        inset = [0.005, 0, 0, 0, 0, 0, 0, 0, 0.005][k]
        g.put(g.disk(RADIUS - inset, top - v, top), M_WOOD)
    # Сукно и тонкая латунная полоска по его краю.
    g.cut(g.disk(inner, f, f + 0.05))
    g.put(g.disk(inner, f - 0.02, f), M_FELT)
    g.put(g.ring(inner - 2 * v, inner, f - v, f), M_BRASS)
    # У каждого из четырёх: три круга под предметы и прямоугольная ячейка под взятки — заподлицо, в латуни.
    level = g.zs(f - v, f)
    for side in range(4):
        c, n = [(1, 0), (0, 1), (-1, 0), (0, -1)][side]
        lx, ly = g.X * c + g.Y * n, g.X * n - g.Y * c      # вправо от игрока и от центра к нему
        for sx, sy in SLOTS:
            away = np.hypot(lx - sx, ly - sy)
            g.put((away < SLOT_R) & level, M_WOOD)
            g.put((away >= SLOT_R - 2 * v) & (away < SLOT_R) & level, M_BRASS)
        ax, ay = np.abs(lx - TRAY[0]), np.abs(ly - TRAY[1])
        box = (ax < TRAY_HALF[0]) & (ay < TRAY_HALF[1]) & level
        g.put(box, M_WOOD)
        g.put(box & ((ax > TRAY_HALF[0] - 2 * v) | (ay > TRAY_HALF[1] - 2 * v)), M_BRASS)
    return g


def make_apron():
    """Пояс под бортом: два валика и ромбы между ними. Кубики 1 см — под бортом мелочи не видно."""
    f = FELT_Z
    g = Grid(0.01, size_xy=2 * RADIUS, height=0.12, origin_z=f - 0.15)
    g.put(g.disk(RADIUS - 0.035, f - 0.13, f - 0.03), M_DARK)
    g.put(g.disk(RADIUS - 0.022, f - 0.05, f - 0.04), M_WOOD)
    g.put(g.disk(RADIUS - 0.022, f - 0.13, f - 0.12), M_WOOD)
    g.put(g.disk(RADIUS - 0.050, f - 0.15, f - 0.13), M_DARK)
    n = 48
    u = np.abs(((np.arctan2(np.abs(g.Y), np.abs(g.X)) / (2 * np.pi) * n) % 1) - 0.5) * 2
    w = np.abs(g.Z - (f - 0.085)) / 0.035
    g.put(g.ring(RADIUS - 0.05, RADIUS - 0.035, f - 0.12, f - 0.05) & (u + w < 0.95), M_WOOD)
    return g


def make_leg():
    v = 0.01
    g = Grid(v, size_xy=0.92, height=0.70)
    g.put(g.disk(0.30, 0.64, 0.68), M_DARK)
    g.put(g.disk(0.22, 0.60, 0.64), M_WOOD)
    g.put(g.square(0.11, 0.16, 0.60, chamfer=0.45), M_DARK)
    g.put(g.square(0.14, 0.54, 0.57, chamfer=0.45), M_WOOD)
    g.put(g.square(0.14, 0.22, 0.25, chamfer=0.45), M_WOOD)
    g.put(g.square(0.16, 0.12, 0.20, chamfer=0.45), M_DARK)
    # Четыре лапы, к краю ниже.
    for length, h in ((0.42, 0.05), (0.36, 0.08), (0.28, 0.11), (0.21, 0.14)):
        g.put(g.cross(0.05, length, 0.0, h), M_DARK)
    g.put(g.cross(0.06, 0.44, 0.0, 0.03) & (np.maximum(np.abs(g.X), np.abs(g.Y)) > 0.36), M_WOOD)
    return g


def drop_hidden(o):
    """Убрать то, чего никто не видит: грани, что смотрят вниз, и верх пояса, закрытый столешницей."""
    import bmesh
    b = bmesh.new()
    b.from_mesh(o.data)
    apron = "Apron" in o.name
    dead = [p for p in b.faces if p.normal.z < -0.5 or (apron and p.normal.z > 0.5 and max(v.co.z for v in p.verts) > FELT_Z - 0.035)]
    bmesh.ops.delete(b, geom=dead, context='FACES')
    b.to_mesh(o.data)
    b.free()


def build(col):
    out = []
    for name, g in (("Table2_Top", make_top()), ("Table2_Apron", make_apron()), ("Table2_Leg", make_leg())):
        same = all((a == b).all() for a in (g.mat, g.shade) for b in (np.rot90(a), np.rot90(a, 2)))
        o = g.build_mesh(name, PALETTES, col, occlusion=False)
        if name != "Table2_Leg":
            drop_hidden(o)
        print(name, "граней", len(o.data.polygons), "одинаков со всех 4 мест", same)
        out.append(o)
    return out
