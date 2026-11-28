"""Продолжение комнаты за спиной игрока — ВОКСЕЛЬНЫЙ стиль (камень 4 см, остальное 2 см).

По референсу Тима (игровая комната): пол террасы продлён назад, правая стена продлена до угла,
сзади — новая стена: двустворчатая дверь с полукруглым окном в каменной арке, шкаф с кубками,
дартс в фиолетовом шкафчике, стойка с киями, настенный фонарь, деревца в кадках.
На полу: бильярдный стол с лампой на три зелёных абажура, шахматный столик с двумя креслами,
большой ковёр и коврик у двери.

Задняя стена собирается в «рамке стены» (как fireplace_wall: x — вдоль стены, лицо — y = FRONT,
комната — в сторону -y) и поворачивается на 180°, чтобы смотреть на стол.

  blender --background --python assets/3d/scripts/environment/build_parts.py -- back_room
"""
import math

import bpy
import numpy as np

from voxel import Grid, Palette
from parts import chair, fireplace_wall as fw, floor

# ---------------------------------------------------------------------------
# НАСТРОЙКИ
# ---------------------------------------------------------------------------
STONE_VOXEL, VOXEL = fw.STONE_VOXEL, fw.VOXEL
FRONT, THICK, HEIGHT = fw.FRONT, fw.THICK, fw.HEIGHT

FLOOR_EXT = (11.24, 6.12)        # продолжение пола, м (швы совпадают с полом террасы)
FLOOR_EXT_Y = -11.96             # середина продолжения по y (пол террасы кончается на y = -8.9)
BACK_PLACE = (-0.26, -14.74)     # рамка задней стены → мир (поворот 180°); лицо стены на y = -14.62
BACK_LENGTH = 10.72              # от левого края пола до правой стены
BACK_PILASTERS = [2.2]           # по краям — угловые столбы (make_corner)
RIGHT_PLACE = (5.22, -11.96)     # продолжение правой стены (как у fireplace_wall, поворот -90°)
RIGHT_LENGTH = 6.12
RIGHT_PILASTERS = [0.0]

# Что где на задней стене (x в рамке стены; в мире x = -0.26 - x).
DOOR_X = -3.96
CABINET_X = 0.0
DART_X = -2.0
SCONCE_X = -3.0
CUES_X = 3.14
PLANTS = [4.75, -1.35]
# На полу (x, y в рамке стены; комната — y < 0).
BILLIARD = (2.04, -2.14)
CHESS = (-1.96, -2.04)
RUG = ((6.8, 3.2), (0.0, -2.25))
DOORMAT = ((1.4, 0.6), (DOOR_X, -0.55))
SEED = 21

STONE = fw.STONE
WOOD = fw.WOOD
GOLD = fw.GOLD
INK = fw.INK
FELT = Palette("Felt", ["#06200e", "#0a2e14", "#0e3c1a", "#144e22", "#1c622c", "#267836"], base=3, roughness=0.95)
SHADE = Palette("LampShade", ["#0a2210", "#103218", "#184422", "#22582c", "#2e6e38", "#3c8646"], base=3,
                roughness=0.4, metallic=0.2)
BULB = Palette("Bulb", ["#f6a745", "#fbd27a", "#fded9e", "#fff8d8"], base=2, roughness=0.5,
               emission="#ffd080", emission_strength=3.0)
PURPLE = Palette("DartPurple", ["#140a28", "#20103c", "#2c1850", "#3a2266", "#4a2e7e"], base=2, roughness=0.8)
GLASS = Palette("FanGlass", ["#1a0c2c", "#2a1442", "#3c1e5a", "#523074", "#6c4490"], base=2, roughness=0.15,
                emission="#7a3cff", emission_strength=0.15)
CREAM, RED, GREEN, BLUE = fw.BOOKS[4], fw.BOOKS[0], fw.BOOKS[1], fw.BOOKS[2]
LAMP_LIGHT = ("#ffd08a", 45.0)
CABINET_LIGHT = ("#ffc070", 25.0)


def _col():
    return fw._col()


def _stone_grid(length, pilasters, size_y=0.8):
    g = Grid(STONE_VOXEL, size_xy=length, height=HEIGHT, size_y=size_y)
    F, L, box = FRONT, length / 2, g.box
    g.put(box(-L, L, F, F + THICK, 0, HEIGHT - 0.12), 1)
    g.put(box(-L, L, F - 0.04, F, 0, 0.20), 1)
    g.put(box(-L, L, F - 0.08, F, 3.20, 3.36), 1)
    g.put(box(-L, L, F - 0.16, F, 3.36, 3.48), 1)
    g.put(box(-L, L, F - 0.12, F, 3.48, 3.60), 1)
    pil = np.zeros(g.mat.shape, dtype=bool)
    for px in pilasters:
        pil |= box(px - 0.22, px + 0.22, F - 0.16, F + 0.04, 0, 3.20)
        pil |= box(px - 0.26, px + 0.26, F - 0.20, F + 0.04, 0, 0.28)
        pil |= box(px - 0.26, px + 0.26, F - 0.20, F + 0.04, 2.96, 3.20)
    g.put(pil, 1)
    return g, pil


def cut_piers(g, frame):
    """Убрать из стены (рамка frame = (место, поворот)) всё, что занимает угловой столб: в углу — только столб,
    поверхности разных кусков не совпадают, и ничего не мерцает."""
    (fx, fy), rot = frame
    c, s = math.cos(rot), math.sin(rot)
    WX, WY = fx + c * g.X - s * g.Y, fy + s * g.X + c * g.Y
    h = pier_half(g.Z)
    for cx, cy in PIERS.values():
        g.cut((np.abs(WX - cx) < h) & (np.abs(WY - cy) < h))


def _finish_stone(g, pil, rng, name, frame=None):
    if frame:
        cut_piers(g, frame)
    stone = g.mat == 1
    fw._blocks(g, stone & ~pil, rng)
    fw._blocks(g, stone & pil, rng, course=fw.COURSE * 2, block=200)
    g.tint(stone & pil, +1)
    g.tint(stone & pil & (g.Z > 2.96) & (g.Z < 3.0), -2)
    g.tint(stone & (g.Z > 3.2), +1)
    g.noise(1, 0.16, 0.08, seed=SEED, blot=2)
    return g.build_mesh(name, {1: STONE, 2: fw.SOOT}, _col())


# ---------------------------------------------------------------------------
# Задняя стена с аркой двери
# ---------------------------------------------------------------------------
def make_back_wall(rng):
    g, pil = _stone_grid(BACK_LENGTH, BACK_PILASTERS)
    F, box, dx = FRONT, g.box, DOOR_X
    r_out, r_in, spring = 0.92, 0.72, 2.40
    # Обрамление: колонны по бокам двери и арка.
    for s in (-1, 1):
        g.put(box(dx + s * 0.82 - 0.12, dx + s * 0.82 + 0.12, F - 0.14, F, 0, spring), 1)
        g.put(box(dx + s * 0.82 - 0.16, dx + s * 0.82 + 0.16, F - 0.18, F, 0, 0.2), 1)
        g.put(box(dx + s * 0.82 - 0.16, dx + s * 0.82 + 0.16, F - 0.18, F, spring - 0.12, spring), 1)
    rr = np.sqrt((g.X - dx) ** 2 + (g.Z - spring) ** 2)
    arch = (rr < r_out + 0.02) & (g.Z >= spring) & (g.Y >= F - 0.14) & (g.Y < F)
    g.put(arch, 1)
    g.tint(arch & (rr > r_out - 0.06), +1)
    # Проём (ниша глубиной 0.24 — в ней дверь).
    opening = ((np.abs(g.X - dx) < r_in) & (g.Z < spring)) | ((rr < r_in) & (g.Z >= spring))
    g.cut(opening & (g.Y < F + 0.24))
    g.put(opening & (g.Y >= F + 0.24) & (g.Y < F + 0.28), 2)
    return _finish_stone(g, pil, rng, "Back_Stone", (BACK_PLACE, math.pi))


def make_door():
    g = Grid(VOXEL, size_xy=1.48, height=3.16, size_y=0.12)
    W, G, Gl, P = 1, 2, 3, 4
    r, spring = 0.72, 2.40
    rr = np.sqrt(g.X ** 2 + (g.Z - spring) ** 2)
    leafs = (np.abs(g.X) < r) & (g.Z < spring) & (np.abs(g.Y) < 0.04)
    g.put(leafs, W)
    g.tint(leafs & (np.abs(g.X) < 0.02), -3)                                     # шов между створками
    for cx in (-0.36, 0.36):                                                     # филёнки
        for z0, z1 in ((0.20, 1.05), (1.25, 2.20)):
            panel = leafs & (np.abs(g.X - cx) < 0.24) & (g.Z > z0) & (g.Z < z1)
            g.tint(panel, -1)
            g.tint(panel & ((np.abs(np.abs(g.X - cx) - 0.23) < 0.011) | (np.abs(g.Z - z1) < 0.02)), -1)
            g.tint(panel & (np.abs(g.Z - z0) < 0.02), +1)
    g.tint(leafs & (g.Z > spring - 0.08), -1)                                    # перекладина
    for s in (-1, 1):
        g.put(g.box(s * 0.06 - 0.02, s * 0.06 + 0.02, -0.06, -0.04, 1.00, 1.24), G)   # ручки
    fan = (rr < r) & (g.Z >= spring) & (np.abs(g.Y) < 0.02)
    g.put(fan, Gl)
    ang = np.degrees(np.arctan2(g.Z - spring, g.X))
    bars = fan & ((rr > r - 0.06) | (rr < 0.12) | (np.abs(g.X) < 0.02)
                  | (np.abs(ang - 45) < 4) | (np.abs(ang - 135) < 4) | (g.Z < spring + 0.04))
    g.put(bars, W)
    g.tint(fan & (g.Z > spring + 0.3), +1)
    g.noise(W, 0.2, 0.1, seed=SEED + 1)
    obj = g.build_mesh("Back_Door", {W: WOOD, G: GOLD, Gl: GLASS}, _col())
    obj.location = (DOOR_X, FRONT + 0.20, 0)
    return obj


# ---------------------------------------------------------------------------
# Шкаф с кубками
# ---------------------------------------------------------------------------
def _trophy(g, cx, cy, z, scale, mat):
    s = lambda v: v * scale
    g.put(g.square_at(cx, cy, s(0.05), z, z + s(0.03)), WOOD_M)                  # подставка
    g.put(g.square_at(cx, cy, s(0.02), z + s(0.03), z + s(0.08)), mat)            # ножка
    g.put(g.square_at(cx, cy, s(0.04), z + s(0.08), z + s(0.10)), mat)
    g.put(g.square_at(cx, cy, s(0.06), z + s(0.10), z + s(0.20), True), mat)       # чаша
    g.put(g.square_at(cx, cy, s(0.07), z + s(0.18), z + s(0.20)), mat)
    g.cut(g.square_at(cx, cy, s(0.04), z + s(0.14), z + s(0.20)))
    for sx in (-1, 1):                                                             # ручки
        g.put(g.box(cx + sx * s(0.07) - 0.01 * (sx < 0) * 2, cx + sx * s(0.07) + 0.02 * (sx > 0),
                    cy - 0.01, cy + 0.01, z + s(0.11), z + s(0.17)), mat)


WOOD_M, GOLD_M, PURP_M, SILV_M = 1, 2, 3, 4


def make_cabinet():
    W, H = 2.04, 2.32
    g = Grid(VOXEL, size_xy=W, height=H, size_y=0.48)
    hw, box = W / 2, g.box
    g.put(box(-hw, hw, -0.22, 0.24, 0, 0.84), WOOD_M)                            # тумба
    g.put(box(-hw - 0.0, hw, -0.24, 0.24, 0.84, 0.88), WOOD_M)                   # столешница
    g.put(box(-hw + 0.02, hw - 0.02, 0.20, 0.24, 0.88, 2.20), WOOD_M)            # задняя стенка
    for x in (-hw + 0.02, -0.34, 0.30, hw - 0.06):                               # стойки
        g.put(box(x, x + 0.04, -0.06, 0.24, 0.88, 2.20), WOOD_M)
    g.put(box(-hw, hw, -0.10, 0.24, 2.20, 2.32), WOOD_M)                         # карниз
    for z in (1.30, 1.74):
        g.put(box(-hw + 0.02, hw - 0.02, -0.06, 0.20, z - 0.03, z), WOOD_M)
    # Дверцы тумбы.
    for i in range(4):
        x0 = -hw + 0.06 + i * 0.48
        panel = box(x0, x0 + 0.44, -0.24, -0.22, 0.10, 0.76)
        g.put(panel, WOOD_M)
        g.tint(panel & ((np.abs(g.X - x0) < 0.02) | (np.abs(g.X - x0 - 0.42) < 0.02) | (g.Z < 0.12) | (g.Z > 0.74)), +1)
        g.put(box(x0 + 0.20, x0 + 0.24, -0.26, -0.24, 0.40, 0.46), GOLD_M)
    g.tint((g.mat == WOOD_M) & (g.Y > 0.19), -2)
    # Кубки и щиты.
    g.put(box(-0.30, 0.30, -0.04, 0.16, 0.88, 0.96), WOOD_M)                     # подиум большого кубка
    _trophy(g, 0.0, 0.06, 1.34, 1.9, GOLD_M)
    _trophy(g, 0.0, 0.06, 0.96, 1.4, GOLD_M)
    for cx in (-0.68, 0.66):
        _trophy(g, cx, 0.06, 0.88, 1.2, SILV_M if cx < 0 else GOLD_M)
        _trophy(g, cx, 0.06, 1.74, 1.0, GOLD_M)
        shield = (np.abs(g.X - cx) < 0.10) & (g.Z > 1.34) & (g.Z < 1.62) & (g.Y >= 0.16) & (g.Y < 0.20) \
            & (np.abs(g.X - cx) < 0.10 - np.maximum(0, 1.42 - g.Z) * 0.9)
        g.put(shield, PURP_M)
        g.put(shield & ((np.abs(np.abs(g.X - cx) - 0.08) < 0.011) | (np.abs(g.Z - 1.60) < 0.011) | (np.abs(g.X - cx) < 0.011)), GOLD_M)
    g.noise(WOOD_M, 0.2, 0.1, seed=SEED + 2)
    g.tint(g.mat == GOLD_M, 0)
    silver = Palette("Silver", ["#3a3a44", "#5a5a66", "#80808c", "#a8a8b4", "#d0d0da"], base=3, roughness=0.3, metallic=0.7)
    obj = g.build_mesh("Back_TrophyCabinet", {WOOD_M: WOOD, GOLD_M: GOLD, PURP_M: PURPLE, SILV_M: silver}, _col())
    obj.location = (CABINET_X, FRONT - 0.24, 0)
    return obj


# ---------------------------------------------------------------------------
# Дартс и стойка с киями
# ---------------------------------------------------------------------------
def make_dartboard():
    g = Grid(VOXEL, size_xy=1.20, height=0.92, origin_z=1.24, size_y=0.12)
    W, P, C, D, R, Gn = 1, 2, 3, 4, 5, 6
    zc = 1.72
    g.put(g.box(-0.30, 0.30, 0.0, 0.06, 1.36, 2.08), W)                          # шкафчик
    g.put(g.box(-0.26, 0.26, -0.02, 0.0, 1.40, 2.04), P)
    for x0, x1 in ((-0.58, -0.30), (0.30, 0.58)):                                # открытые дверцы
        g.put(g.box(x0, x1, 0.0, 0.04, 1.36, 2.08), W)
        g.put(g.box(x0 + 0.03, x1 - 0.03, -0.02, 0.0, 1.42, 2.02), P)
    rr = np.sqrt(g.X ** 2 + (g.Z - zc) ** 2)
    ang = (np.degrees(np.arctan2(g.Z - zc, g.X)) + 9) % 360
    sector = (ang // 18).astype(int) % 2
    board = (rr < 0.23) & (g.Y >= -0.06) & (g.Y < -0.02)
    g.put(board & (sector == 0), D)
    g.put(board & (sector == 1), C)
    ring = board & ((np.abs(rr - 0.21) < 0.012) | (np.abs(rr - 0.13) < 0.012))
    g.put(ring & (sector == 0), R)
    g.put(ring & (sector == 1), Gn)
    g.put(board & (rr < 0.035), Gn)
    g.put(board & (rr < 0.015), R)
    g.put(g.box(-0.26, 0.26, -0.10, 0.06, 1.26, 1.30), W)                         # полочка
    g.put(g.box(-0.04, 0.0, -0.10, -0.06, 1.30, 1.34), R)                         # дротики на полке
    g.put(g.box(0.04, 0.08, -0.10, -0.06, 1.30, 1.34), Gn)
    obj = g.build_mesh("Back_Dartboard", {W: WOOD, P: PURPLE, C: CREAM, D: INK, R: RED, Gn: GREEN}, _col(),
                       occlusion=False)
    obj.location = (DART_X, FRONT - 0.06, 0)
    return obj


def make_cue_rack():
    g = Grid(VOXEL, size_xy=0.72, height=1.70, origin_z=0.66, size_y=0.12)
    W, L, D = 1, 2, 3
    g.put(g.box(-0.30, 0.30, 0.0, 0.06, 0.70, 2.10), W)
    g.tint(g.box(-0.26, 0.26, 0.0, 0.06, 0.74, 2.06), -2)
    g.put(g.box(-0.30, 0.30, -0.06, 0.06, 0.70, 0.76), W)                        # низ со гнёздами
    g.put(g.box(-0.30, 0.30, -0.06, 0.06, 1.70, 1.74), W)                        # держатель
    for i, x in enumerate(np.arange(-0.20, 0.21, 0.10)):
        g.put(g.box(x - 0.01, x + 0.01, -0.04, -0.02, 0.76, 1.95), L)
        g.put(g.box(x - 0.01, x + 0.01, -0.04, -0.02, 0.76, 1.10), D)            # тёмный турняк
    tri_z = 2.12
    tri = (g.Z > tri_z) & (g.Z < tri_z + 0.22) & (np.abs(g.X) < (tri_z + 0.22 - g.Z) * 0.6) & (g.Y >= 0) & (g.Y < 0.04)
    g.put(tri & ~((np.abs(g.X) < (tri_z + 0.18 - g.Z) * 0.6 - 0.03) & (g.Z > tri_z + 0.03)), W)
    light = Palette("CueWood", ["#6a4824", "#8a6232", "#a87c42", "#c49854", "#dcb46a"], base=2, roughness=0.5)
    obj = g.build_mesh("Back_CueRack", {W: WOOD, L: light, D: INK}, _col())
    obj.location = (CUES_X, FRONT - 0.06, 0)
    return obj


# ---------------------------------------------------------------------------
# Бильярд и лампа
# ---------------------------------------------------------------------------
def make_billiard(rng):
    Lx, Ly = 2.60, 1.50
    g = Grid(VOXEL, size_xy=Lx, height=0.90, size_y=Ly)
    W, F, G, K = 1, 2, 3, 4
    hx, hy, box = Lx / 2, Ly / 2, g.box
    g.put(box(-hx + 0.06, hx - 0.06, -hy + 0.06, hy - 0.06, 0.56, 0.78), W)     # короб
    g.put(box(-hx, hx, -hy, hy, 0.76, 0.86), W)                                  # борта
    g.put(box(-hx + 0.12, hx - 0.12, -hy + 0.12, hy - 0.12, 0.78, 0.82), F)      # сукно
    g.cut(box(-hx + 0.12, hx - 0.12, -hy + 0.12, hy - 0.12, 0.82, 0.86))
    g.put(box(-hx + 0.08, hx - 0.08, -hy + 0.08, hy - 0.08, 0.82, 0.84) & ~box(-hx + 0.12, hx - 0.12, -hy + 0.12, hy - 0.12, 0, 1), F)
    for sx in (-1, 0, 1):                                                        # лузы
        for sy in (-1, 1):
            px, py = sx * (hx - 0.12), sy * (hy - 0.12)
            pocket = ((g.X - px) ** 2 + (g.Y - py) ** 2 < 0.06 ** 2) & g.zs(0.78, 0.86)
            g.put(pocket, K)
            if sx:
                g.put(box(px - 0.12 * (sx > 0) - 0.0, px + 0.12 * (sx < 0), py - 0.12 * (sy > 0), py + 0.12 * (sy < 0),
                          0.86, 0.88) & ~pocket, G)
    for sx in (-1, 1):                                                           # ноги
        for sy in (-1, 1):
            lx, ly = sx * (hx - 0.22), sy * (hy - 0.22)
            g.put(g.turned_square(lx, ly, [(0.08, 0.0, 0.08, True), (0.06, 0.08, 0.30, False),
                                           (0.09, 0.30, 0.42, True), (0.06, 0.42, 0.56, False)]), W)
            g.put(g.square_at(lx, ly, 0.10, 0.62, 0.70), G)                      # латунные накладки
    g.tint((g.mat == W) & g.zs(0.84, 0.86), +1)
    g.tint((g.mat == W) & g.zs(0.56, 0.60), -1)
    g.noise(W, 0.2, 0.1, seed=SEED + 3)
    g.noise(F, 0.1, 0.05, seed=SEED + 4)
    mats = {W: WOOD, F: FELT, G: GOLD, K: INK}
    balls = [CREAM, RED, BLUE, GREEN, fw.BOOKS[3], GOLD, RED, BLUE, INK]
    for i, pal in enumerate(balls):
        mats[10 + i] = pal
        bx = rng.uniform(-hx + 0.3, hx - 0.3)
        by = rng.uniform(-hy + 0.3, hy - 0.3)
        g.put(g.square_at(round(bx / 0.02) * 0.02, round(by / 0.02) * 0.02, 0.03, 0.82, 0.88, True), 10 + i)
    cue = (np.abs((g.Y + 0.1) - (g.X - 0.4) * 0.25) < 0.012) & (g.X > -0.6) & (g.X < 0.9) & g.zs(0.82, 0.84)
    g.put(cue, 9 + 10)
    mats[19] = Palette("CueOnTable", ["#6a4824", "#8a6232", "#a87c42", "#c49854"], base=2)
    obj = g.build_mesh("Back_Billiard", mats, _col())
    obj.location = (BILLIARD[0], BILLIARD[1], 0)
    return obj


def make_pool_lamp():
    z = 1.62
    g = Grid(VOXEL, size_xy=1.80, height=HEIGHT - z + 0.04, origin_z=z - 0.04, size_y=0.40)
    B, S, L = 1, 2, 3
    g.put(g.box(-0.80, 0.80, -0.02, 0.02, z + 0.20, z + 0.24), B)                # латунная штанга
    for s in (-0.78, 0.78):
        g.put(g.box(s - 0.03, s + 0.03, -0.03, 0.03, z + 0.18, z + 0.26), B)
    for cx in (-0.56, 0.0, 0.56):
        g.put(g.box(cx - 0.01, cx + 0.01, -0.01, 0.01, z + 0.12, z + 0.20), B)
        for k in range(6):                                                       # абажур-пирамида
            half = 0.06 + k * 0.025
            zz = z + 0.12 - k * 0.02
            ring = g.square_at(cx, 0, half, zz - 0.02, zz) & ~g.square_at(cx, 0, half - 0.04, zz - 0.02, zz)
            g.put(ring if k > 0 else g.square_at(cx, 0, half, zz - 0.02, zz), S)
        g.put(g.square_at(cx, 0, 0.19, z - 0.02, z) & ~g.square_at(cx, 0, 0.17, z - 0.02, z), B)
        g.put(g.square_at(cx, 0, 0.04, z, z + 0.04), L)
    for s in (-0.5, 0.5):                                                        # цепи
        for k, zz in enumerate(np.arange(z + 0.26, HEIGHT, 0.06)):
            link = g.box(s - 0.02, s + 0.02, -0.01, 0.01, zz, zz + 0.04) if k % 2 == 0 else \
                g.box(s - 0.01, s + 0.01, -0.02, 0.02, zz, zz + 0.04)
            g.put(link & ~g.box(s - 0.01 * (k % 2 == 0), s + 0.01 * (k % 2 == 0), -0.01 * (k % 2), 0.01 * (k % 2),
                                 zz + 0.01, zz + 0.03), B)
    g.tint((g.mat == S) & (g.Z > z + 0.06), +1)
    obj = g.build_mesh("Back_PoolLamp", {B: GOLD, S: SHADE, L: BULB}, _col())
    obj.location = (BILLIARD[0], BILLIARD[1], 0)
    lights = [_light("Back_LampLight", *LAMP_LIGHT, (BILLIARD[0] + cx, BILLIARD[1], z - 0.06)) for cx in (-0.56, 0, 0.56)]
    return [obj] + lights


# ---------------------------------------------------------------------------
# Шахматный столик и кресла
# ---------------------------------------------------------------------------
def make_chess():
    g = Grid(VOXEL, size_xy=0.80, height=0.90, size_y=0.80)
    W, Cr, Dk = 1, 2, 3
    g.put(g.box(-0.38, 0.38, -0.38, 0.38, 0.68, 0.74), W)
    g.put(g.box(-0.32, 0.32, -0.32, 0.32, 0.58, 0.68), W)
    for sx in (-1, 1):
        for sy in (-1, 1):
            g.put(g.turned_square(sx * 0.27, sy * 0.27, [(0.04, 0.0, 0.06, True), (0.03, 0.06, 0.58, False)]), W)
    cell = 0.06
    ci = np.floor((g.X + 0.24) / cell).astype(int)
    cj = np.floor((g.Y + 0.24) / cell).astype(int)
    on = (np.abs(g.X) < 0.24) & (np.abs(g.Y) < 0.24) & g.zs(0.74, 0.76)
    g.put(on & ((ci + cj) % 2 == 0), Cr)
    g.put(on & ((ci + cj) % 2 == 1), Dk)
    heights = [0.08, 0.06, 0.07, 0.10, 0.12, 0.07, 0.06, 0.08]
    for i in range(8):
        cx = -0.24 + (i + 0.5) * cell
        for row, side, h in ((0, Cr, None), (1, Cr, 0.04), (6, Dk, 0.04), (7, Dk, None)):
            if (i + row) % 3 == 1 and row in (1, 6):
                continue                                                         # часть пешек уже сыграна
            cy = -0.24 + (row + 0.5) * cell
            hh = heights[i] if h is None else h
            g.put(g.square_at(cx, cy, 0.02, 0.76, 0.76 + hh), side)
            g.put(g.square_at(cx, cy, 0.01, 0.76 + hh, 0.76 + hh + 0.02), side)
    g.noise(W, 0.2, 0.1, seed=SEED + 5)
    obj = g.build_mesh("Back_ChessTable", {W: WOOD, Cr: CREAM, Dk: INK}, _col())
    obj.location = (CHESS[0], CHESS[1], 0)
    out = [obj]
    for s, name in ((-1, "Back_Armchair_L"), (1, "Back_Armchair_R")):
        c = chair.build(_col(), name=name)[0]
        c.location = (CHESS[0] + s * 0.72, CHESS[1], 0)
        c.rotation_euler = (0, 0, -s * math.pi / 2)  # кресло смотрит на столик
        out.append(c)
    return out


def _light(name, hex_color, watts, loc, radius=0.08):
    return fw._light(name, hex_color, watts, loc, radius)


# ---------------------------------------------------------------------------
# Угловые столбы: в задних углах обе стены уходят в один каменный столб (как пилястра на два лица).
# ---------------------------------------------------------------------------
# Столб квадратный: от внешнего угла стен до 0.36 м внутрь комнаты от каждой стены.
PIERS = {"Corner_BackLeft": (-5.24, -14.64), "Corner_BackRight": (5.12, -14.64)}
PIER_PROFILE = [(0.42, 0.0, 0.28), (0.38, 0.28, 2.96), (0.42, 2.96, 3.36), (0.50, 3.36, 3.48), (0.46, 3.48, 3.60)]


def pier_half(Z):
    h = np.zeros_like(Z)
    for half, z0, z1 in PIER_PROFILE:
        h = np.where((Z >= z0) & (Z < z1), half, h)
    return h


def make_corner(name, loc, rng):
    g = Grid(STONE_VOXEL, size_xy=1.04, height=HEIGHT, size_y=1.04)
    for half, z0, z1 in PIER_PROFILE:
        g.put(g.square_at(0, 0, half, z0, z1), 1)
    s = g.mat == 1
    fw._blocks(g, s & (g.Z < 2.96) & (g.Z > 0.28), rng, course=fw.COURSE * 2, block=200)
    g.tint(s, +1)
    g.tint(s & (g.Z > 2.96) & (g.Z < 3.0), -2)
    g.tint(s & (g.Z > 3.2), +1)
    g.noise(1, 0.16, 0.08, seed=SEED + 9, blot=2)
    obj = g.build_mesh(name, {1: STONE}, _col())
    obj.location = (loc[0], loc[1], 0)
    return obj


def make_front_fill(name, x0, x1, rng):
    """Кусок стены между концом боковой стены (y = -0.5) и аркой: от пола до арки, вокруг колонны — по её профилю."""
    from parts import column
    g = Grid(STONE_VOXEL, size_xy=x1 - x0, size_y=0.96, height=column.HEIGHT)
    cx = (x0 + x1) / 2
    g.put(np.ones(g.mat.shape, dtype=bool), 1)
    col_x = 4.94 * (1 if cx > 0 else -1)
    for half, z0, z1, _ in column.BASE + column.CAPITAL + [(column.SHAFT_HALF, *column.SHAFT_Z, False)]:
        g.cut((np.abs(g.X + cx - col_x) < half) & (np.abs(g.Y + 0.02) < half) & g.zs(z0, z1))
    fw._blocks(g, g.mat == 1, rng)
    g.noise(1, 0.16, 0.08, seed=SEED + 11, blot=2)
    obj = g.build_mesh(name, {1: STONE}, _col())
    obj.location = (cx, -0.02, 0)
    return obj


def _frame(col, name, loc, rot_z):
    e = bpy.data.objects.new(name, None)
    col.objects.link(e)
    e.location = (loc[0], loc[1], 0)
    e.rotation_euler = (0, 0, rot_z)
    return e


def build(col):
    fw._COL[0] = col
    rng = np.random.default_rng(SEED)
    roots = []

    # Продолжение пола.
    fg = floor.make_grid(FLOOR_EXT, SEED)
    fl = fg.build_mesh("Back_Floor", {floor.MAT_FLOOR: floor.FLOOR}, col,
                       face_light={"top": 0, "side": -1, "bottom": -2})
    fl.location = (0, FLOOR_EXT_Y, 0)
    roots.append(fl)

    # Продолжение правой стены.
    right = _frame(col, "RightWallExt", RIGHT_PLACE, -math.pi / 2)
    g, pil = _stone_grid(RIGHT_LENGTH, RIGHT_PILASTERS)
    _finish_stone(g, pil, rng, "RightExt_Stone", (RIGHT_PLACE, -math.pi / 2)).parent = right
    for o in [fw.make_sconce(-1.4, "RightExt_Lantern_L"), fw.make_sconce(1.4, "RightExt_Lantern_R")]:
        o.parent = right
    for dx in (-1.4, 1.4):
        _light("RightExt_LanternLight", *fw.LANTERN_LIGHT, (dx, FRONT - 0.28, fw.LANTERN_Z + 0.27)).parent = right
    roots.append(right)

    # Задняя стена и всё, что перед ней.
    back = _frame(col, "BackWall", BACK_PLACE, math.pi)
    objs = [make_back_wall(rng), make_door(), make_cabinet(), make_dartboard(), make_cue_rack(),
            fw.make_sconce(SCONCE_X, "Back_Lantern")]
    for i, x in enumerate(PLANTS):
        objs += fw.make_plant(x, f"Back_Plant{i + 1}", rng)
    objs += [make_billiard(rng)] + make_pool_lamp() + make_chess()
    objs += [fw.make_rug(RUG[0], RUG[1], "Back_Rug"), fw.make_rug(DOORMAT[0], DOORMAT[1], "Back_DoorMat")]
    objs += [_light("Back_LanternLight", *fw.LANTERN_LIGHT, (SCONCE_X, FRONT - 0.28, fw.LANTERN_Z + 0.27)),
             _light("Back_CabinetLight", *CABINET_LIGHT, (CABINET_X, FRONT - 0.5, 1.9), 0.3)]
    for o in objs:
        o.parent = back
    roots.append(back)
    roots += [make_corner(name, loc, rng) for name, loc in PIERS.items()]
    return roots


def preview(objects, path):
    import ps3d
    meshes = []
    for o in objects:
        if o.type == 'MESH':
            meshes.append(o)
        meshes += [c for c in o.children_recursive if c.type == 'MESH']
    ps3d.render_preview(meshes, path, view=(0.3, 1.0, 0.45))
