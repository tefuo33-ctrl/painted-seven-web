"""Левая стена комнаты (четвёртая) — ВОКСЕЛЬНЫЙ стиль (камень 4 см, остальное 2 см).

По референсу Тима (кабинет с окнами на закат): высокие арочные окна в каменной кладке — через них видно
море и солнце, между окнами настенные фонари; у стены мраморный бюст на постаменте, письменный стол
с зелёной лампой и креслом, напольные часы, глобус, деревца в кадках.

Стена закрывает левый край террасы (x = -5.62) от колонны у балюстрады до задней стены.
Собирается в «рамке стены» (как fireplace_wall) и поворачивается на +90°, лицом к столу.

  blender --background --python assets/3d/scripts/environment/build_parts.py -- left_wall
"""
import math

import bpy
import numpy as np

from voxel import Grid, Palette
from parts import back_room as br, chair, fireplace_wall as fw

# ---------------------------------------------------------------------------
# НАСТРОЙКИ
# ---------------------------------------------------------------------------
STONE_VOXEL, VOXEL, FRONT, HEIGHT = fw.STONE_VOXEL, fw.VOXEL, fw.FRONT, fw.HEIGHT
PLACE = (-5.34, -7.76)          # рамка стены → мир (поворот +90°): лицо стены на x = -5.22
LENGTH = 14.52                  # от колонны у балюстрады (y = -0.5) до угла (y = -15.02)
PILASTERS = []                  # у колонны — без пилястры, в заднем углу — угловой столб
WINDOWS = [5.86, 3.06, 0.26, -2.54, -5.34]     # середины окон вдоль стены (мир: y = x - 7.76)
WIN_HALF = 0.70                 # полуширина окна, м
SILL = 0.50                     # подоконник
SPRING = 2.30                   # откуда начинается полукруг
LANTERNS = [4.46, 1.66, -1.14, -3.94]          # фонари между окнами
BUST_X = 4.46
GLOBE_X = -1.14
PLANTS = [-6.4]                 # у балюстрады слева — вазон с розой, деревце не нужно
DESK_X = -2.54
CLOCK_X = -3.94
SEED = 31

STONE, WOOD, GOLD = fw.STONE, fw.WOOD, fw.GOLD
FRAME = Palette("WindowFrame", ["#120a06", "#1c100a", "#28170e", "#362014", "#462a1a"], base=2, roughness=0.6)
MARBLE = Palette("Marble", ["#7a6e66", "#9a8e84", "#b8aca0", "#d2c8bc", "#e6ded2", "#f4eee4"], base=4, roughness=0.35)
LEATHER_G = Palette("DeskLeather", ["#081a10", "#0e2616", "#14341e", "#1c4428"], base=2, roughness=0.7)
DIAL = Palette("ClockDial", ["#8a7e68", "#b4a684", "#d8cca8", "#efe6c8"], base=2, roughness=0.5)
SEA = Palette("GlobeSea", ["#0c1c34", "#14284a", "#1e3a62", "#2a4e7c", "#386494"], base=2, roughness=0.5)
LAND = Palette("GlobeLand", ["#2a2a10", "#44441a", "#606026", "#7c7a34", "#9a9444"], base=2, roughness=0.6)
PAPER = fw.BOOKS[4]
INK = fw.INK


def _col():
    return fw._col()


def _rr(g, cx, cz):
    return np.sqrt((g.X - cx) ** 2 + (g.Z - cz) ** 2)


def _window_hole(g, wx, half=WIN_HALF):
    return ((np.abs(g.X - wx) < half) & (g.Z > SILL) & (g.Z < SPRING)) | ((_rr(g, wx, SPRING) < half) & (g.Z >= SPRING))


def make_wall(rng):
    g, pil = br._stone_grid(LENGTH, PILASTERS)
    F = FRONT
    for wx in WINDOWS:
        rr = _rr(g, wx, SPRING)
        arch = (rr < WIN_HALF + 0.16) & (g.Z >= SPRING) & (g.Y >= F - 0.08) & (g.Y < F)
        jambs = (np.abs(np.abs(g.X - wx) - WIN_HALF - 0.08) < 0.08) & (g.Z > SILL) & (g.Z < SPRING) \
            & (g.Y >= F - 0.08) & (g.Y < F)
        g.put(arch | jambs, 1)
        g.put(g.box(wx - WIN_HALF - 0.16, wx + WIN_HALF + 0.16, F - 0.12, F + 0.40, SILL - 0.08, SILL), 1)   # подоконник
        g.cut(_window_hole(g, wx) & (g.Z >= SILL))
        g.tint((g.mat == 1) & arch & (rr > WIN_HALF + 0.08), +1)
        g.tint((g.mat == 1) & (np.abs(_rr(g, wx, SPRING) - WIN_HALF - 0.02) < 0.03) & (g.Z > SPRING) & (np.abs(g.X - wx) < 0.05), +2)   # замковый камень
    return br._finish_stone(g, pil, rng, "Left_Stone", (PLACE, math.pi / 2))


def make_window(wx, i):
    """Деревянная рама с переплётом посередине толщины стены (стекла нет — за окном море)."""
    g = Grid(VOXEL, size_xy=2 * WIN_HALF + 0.04, height=SPRING + WIN_HALF - SILL + 0.04, origin_z=SILL - 0.02,
             size_y=0.08)
    hole = _window_hole(g, 0.0)
    inner = _window_hole(g, 0.0, WIN_HALF - 0.06) & (g.Z > SILL + 0.06)
    rr = _rr(g, 0.0, SPRING)
    ang = np.degrees(np.arctan2(g.Z - SPRING, g.X))
    bars = (np.abs(g.X) < 0.02) | (np.abs(np.abs(g.X) - 0.33) < 0.015) & (g.Z < SPRING)
    bars |= (np.abs(g.Z - 1.20) < 0.015) | (np.abs(g.Z - 1.80) < 0.015) | (np.abs(g.Z - SPRING) < 0.02)
    bars |= (g.Z > SPRING) & ((np.abs(ang - 45) < 3) | (np.abs(ang - 135) < 3) | (np.abs(rr - 0.35) < 0.015))
    frame = hole & (~inner | bars) & (np.abs(g.Y) < 0.03)
    g.put(frame, 1)
    g.tint((g.mat == 1) & ~inner, -1)
    obj = g.build_mesh(f"Left_Window{i + 1}", {1: FRAME}, _col())
    obj.location = (wx, FRONT + 0.20, 0)
    return obj


def _ell(X, Y, Z, c, r):
    qx, qy, qz = (X - c[0]) / r[0], (Y - c[1]) / r[1], (Z - c[2]) / r[2]
    return np.sqrt(qx * qx + qy * qy + qz * qz) - 1.0


def make_bust_objects():
    sg = Grid(STONE_VOXEL, size_xy=0.48, height=1.0)
    sg.put(sg.square_at(0, 0, 0.22, 0.0, 0.10), 1)
    sg.put(sg.square_at(0, 0, 0.16, 0.10, 0.88), 1)
    sg.put(sg.square_at(0, 0, 0.22, 0.88, 0.96), 1)
    sg.tint((sg.mat == 1) & sg.zs(0.88, 0.96), +1)
    sg.tint((sg.mat == 1) & sg.zs(0.10, 0.18), -1)
    sg.noise(1, 0.15, 0.1, seed=SEED, blot=2)
    ped = sg.build_mesh("Left_BustPedestal", {1: MARBLE}, _col())
    g = Grid(VOXEL, size_xy=0.44, height=0.52, origin_z=0.96, size_y=0.30)
    X, Y, Z = g.X, g.Y, g.Z
    base = (np.abs(X) < 0.10) & (np.abs(Y) < 0.08) & (Z < 1.02)
    chest = _ell(X, Y, Z, (0, 0, 1.10), (0.19, 0.10, 0.10)) < 0
    neck = (np.sqrt(X ** 2 + Y ** 2) < 0.05) & (Z > 1.14) & (Z < 1.26)
    head = _ell(X, Y, Z, (0, -0.01, 1.34), (0.075, 0.09, 0.105)) < 0
    nose = _ell(X, Y, Z, (0, -0.098, 1.33), (0.012, 0.02, 0.025)) < 0
    hair = (_ell(X, Y, Z, (0, 0.005, 1.36), (0.085, 0.10, 0.11)) < 0) & (Z > 1.37) | \
           (_ell(X, Y, Z, (0, 0.03, 1.33), (0.085, 0.08, 0.10)) < 0) & (Y > 0.02)
    g.put(base | chest | neck | head | nose | hair, 1)
    m = g.mat == 1
    g.tint(m & hair & ~head, -1)
    g.tint(m & (np.abs(Z - 1.345) < 0.011) & (np.abs(np.abs(X) - 0.03) < 0.012) & (Y < -0.06), -2)   # глазницы
    g.tint(m & (Z > 1.18) & (Y < -0.04), +1)
    bust = g.build_mesh("Left_Bust", {1: MARBLE}, _col())
    for o in (ped, bust):
        o.location = (BUST_X, FRONT - 0.45, 0)
        o.rotation_euler = (0, 0, 0)
    return [ped, bust]


def make_desk():
    g = Grid(VOXEL, size_xy=1.36, height=1.20, size_y=0.70)
    W, Lt, G, P, Sh, Bu = 1, 2, 3, 4, 5, 6
    hx, hy, box = 0.68, 0.35, g.box
    g.put(box(-hx, hx, -hy, hy, 0.72, 0.78), W)                                  # столешница
    g.mat[box(-hx + 0.08, hx - 0.08, -hy + 0.08, hy - 0.08, 0.76, 0.78)] = Lt     # зелёная кожа
    for sx in (-1, 1):                                                           # тумбы с ящиками
        x0 = sx * (hx - 0.22)
        g.put(box(x0 - 0.20, x0 + 0.20, -hy + 0.02, hy - 0.02, 0.0, 0.72), W)
        for k, z in enumerate((0.10, 0.34, 0.56)):
            g.tint(box(x0 - 0.18, x0 + 0.18, -hy + 0.02, -hy + 0.04, z, z + 0.02), -2)
            g.put(box(x0 - 0.03, x0 + 0.03, -hy, -hy + 0.02, z + 0.08, z + 0.10), G)
    g.put(box(-0.26, 0.26, -hy + 0.04, hy - 0.04, 0.60, 0.72), W)                # средний ящик
    # Лампа банкира: латунная ножка, зелёный абажур, свет.
    lx = 0.38
    g.put(g.square_at(lx, 0.12, 0.06, 0.78, 0.80), G)
    g.put(g.square_at(lx, 0.14, 0.01, 0.80, 1.06), G)
    shade = (np.abs(g.X - lx) < 0.15) & (np.abs(g.Y - 0.06) < 0.06 - np.maximum(0, g.Z - 1.06) * 0.6) & g.zs(1.04, 1.12)
    g.put(shade, Sh)
    g.put((np.abs(g.X - lx) < 0.12) & (np.abs(g.Y - 0.06) < 0.03) & g.zs(1.02, 1.04), Bu)
    # Бумаги и раскрытая книга.
    g.put(box(-0.30, -0.06, -0.12, 0.12, 0.80, 0.82), P)
    g.put(box(-0.04, 0.20, -0.10, 0.08, 0.80, 0.82), P)
    g.tint(box(-0.30, -0.06, -0.12, 0.12, 0.80, 0.82) & ((g.J % 2) == 0), -1)
    g.put(box(0.07, 0.09, -0.10, 0.08, 0.80, 0.83), 7)                           # закладка-корешок
    g.tint(g.mat == W, 0)
    g.noise(W, 0.2, 0.1, seed=SEED + 1)
    obj = g.build_mesh("Left_Desk", {W: WOOD, Lt: LEATHER_G, G: GOLD, P: PAPER, Sh: br.SHADE, Bu: br.BULB,
                                     7: fw.BOOKS[0]}, _col())
    obj.location = (DESK_X, FRONT - 0.55, 0)
    light = fw._light("Left_DeskLight", "#ffd08a", 20.0, (DESK_X + lx, FRONT - 0.55 + 0.06, 0.98))
    c = chair.build(_col(), name="Left_DeskChair")[0]
    c.location = (DESK_X, FRONT - 1.25, 0)
    c.rotation_euler = (0, 0, math.pi)            # кресло спинкой в комнату, лицом к столу
    return [obj, light, c]


def make_clock():
    g = Grid(VOXEL, size_xy=0.56, height=2.30, size_y=0.34)
    W, G, D, K = 1, 2, 3, 4
    box = g.box
    g.put(box(-0.22, 0.22, -0.14, 0.14, 0.0, 0.12), W)                           # цоколь
    g.put(box(-0.18, 0.18, -0.12, 0.14, 0.12, 1.40), W)                          # корпус
    g.put(box(-0.24, 0.24, -0.15, 0.15, 1.40, 1.46), W)
    g.put(box(-0.22, 0.22, -0.14, 0.14, 1.46, 1.94), W)                          # голова часов
    g.put(box(-0.26, 0.26, -0.16, 0.16, 1.94, 2.00), W)
    crown = box(-0.20, 0.20, -0.12, 0.12, 2.00, 2.30) & (np.abs(g.X) < 0.20 - (g.Z - 2.0) * 0.6)
    g.put(crown, W)
    g.put(box(-0.02, 0.02, -0.04, 0.0, 2.20, 2.30), G)
    rr = np.sqrt(g.X ** 2 + (g.Z - 1.70) ** 2)
    face = (rr < 0.17) & (g.Y < -0.12) & (g.Y >= -0.16)
    g.put(face, D)
    g.put(face & (np.abs(rr - 0.16) < 0.012), G)
    ticks = face & (np.abs(rr - 0.13) < 0.012) & ((np.round(np.degrees(np.arctan2(g.Z - 1.70, g.X)) / 30) % 1) == 0) \
        & (np.abs(np.degrees(np.arctan2(g.Z - 1.70, g.X)) % 30) < 8)
    g.put(ticks, K)
    g.put(face & (np.abs(g.X) < 0.011) & (g.Z > 1.70) & (g.Z < 1.81), K)             # стрелки
    g.put(face & (np.abs(g.Z - 1.70) < 0.011) & (g.X > 0) & (g.X < 0.08), K)
    window = box(-0.10, 0.10, -0.14, -0.12, 0.40, 1.20)
    g.put(window, K)
    g.tint(window, 1)
    pend = (np.sqrt(g.X ** 2 + (g.Z - 0.62) ** 2) < 0.06) & (g.Y < -0.12) & (g.Y >= -0.16)
    rod = (np.abs(g.X) < 0.011) & (g.Z > 0.62) & (g.Z < 1.16) & (g.Y < -0.12) & (g.Y >= -0.16)
    g.put(pend | rod, G)
    g.noise(W, 0.2, 0.1, seed=SEED + 2)
    obj = g.build_mesh("Left_Clock", {W: WOOD, G: GOLD, D: DIAL, K: INK}, _col())
    obj.location = (CLOCK_X, FRONT - 0.18, 0)
    return obj


def make_globe(rng):
    g = Grid(VOXEL, size_xy=0.56, height=1.10, size_y=0.56)
    W, S, Lnd, G = 1, 2, 3, 4
    for a in (0, 120, 240):                                                      # три ножки
        ax, ay = math.cos(math.radians(a)), math.sin(math.radians(a))
        for k in range(20):
            t = k / 19
            x, y, z = ax * (0.22 - 0.12 * t), ay * (0.22 - 0.12 * t), 0.02 + 0.5 * t
            g.put(g.square_at(round(x / 0.02) * 0.02, round(y / 0.02) * 0.02, 0.02, z - 0.02, z + 0.03), W)
    g.put(g.square_at(0, 0, 0.06, 0.50, 0.56), W)
    c = 0.80
    r = np.sqrt(g.X ** 2 + g.Y ** 2 + (g.Z - c) ** 2)
    sphere = r < 0.22
    lat = np.arcsin(np.clip((g.Z - c) / np.maximum(r, 1e-6), -1, 1))
    lon = np.arctan2(g.Y, g.X)
    land = (np.sin(lon * 3 + 1.0) * np.cos(lat * 2.5) + 0.4 * np.sin(lon * 7) * np.sin(lat * 5)) > 0.45
    g.put(sphere & ~land, S)
    g.put(sphere & land, Lnd)
    meridian = (np.abs(r - 0.25) < 0.015) & (np.abs(g.X) < 0.015)
    g.put(meridian & (g.Z > 0.56), G)
    g.noise(S, 0.15, 0.1, seed=SEED + 3)
    obj = g.build_mesh("Left_Globe", {W: WOOD, S: SEA, Lnd: LAND, G: GOLD}, _col())
    obj.location = (GLOBE_X, FRONT - 0.55, 0)
    return obj


def build(col):
    fw._COL[0] = col
    rng = np.random.default_rng(SEED)
    root = br._frame(col, "LeftWall", PLACE, math.pi / 2)
    objs = [make_wall(rng)] + [make_window(wx, i) for i, wx in enumerate(WINDOWS)]
    for i, x in enumerate(LANTERNS):
        objs.append(fw.make_sconce(x, f"Left_Lantern{i + 1}"))
        objs.append(fw._light("Left_LanternLight", *fw.LANTERN_LIGHT, (x, FRONT - 0.28, fw.LANTERN_Z + 0.27)))
    objs += make_bust_objects() + make_desk() + [make_clock(), make_globe(rng)]
    for i, x in enumerate(PLANTS):
        objs += fw.make_plant(x, f"Left_Plant{i + 1}", rng)
    for o in objs:
        o.parent = root
    return [root, br.make_front_fill("Left_FrontFill", -5.62, -5.22, rng)]


def preview(objects, path):
    import ps3d
    meshes = [c for o in objects for c in o.children_recursive if c.type == 'MESH']
    ps3d.render_preview(meshes, path, view=(1.0, 0.2, 0.3))
