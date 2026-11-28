"""Правая стена террасы с камином — ВОКСЕЛЬНЫЙ стиль (камень — кубики 4 см, всё остальное — 2 см).

По референсу Тима (каминный зал): каменная кладка с пилястрами и карнизом, камин с огнём,
картина с закатом и парусником над камином, по бокам два настенных фонаря, два деревца
в каменных кадках, книжный шкаф и бордовый ковёр с золотой каймой перед камином.

Система координат детали («рамка стены»): x — вдоль стены, лицо стены — плоскость y = FRONT,
комната — в сторону -y, пол — z = 0. Всё собирается под пустышку RightWall, которая ставит
стену на правый край террасы (x = 5.1 м, от колонны у балюстрады до края пола).

  blender --background --python assets/3d/scripts/environment/build_parts.py -- fireplace_wall
"""
import math

import bpy
import numpy as np

from voxel import Grid, Palette
from parts import balustrade, lantern, urn

# ---------------------------------------------------------------------------
# НАСТРОЙКИ
# ---------------------------------------------------------------------------
STONE_VOXEL = 0.04
VOXEL = 0.02
LENGTH = 8.4            # длина стены, м (от колонны у балюстрады до края пола)
HEIGHT = 3.6            # высота с карнизом, м
FRONT = -0.12           # лицо стены в рамке детали
THICK = 0.40            # толщина стены, м
COURSE = 7              # высота ряда кладки в кубиках (0.28 м — как у колонн)
BLOCK = 14              # длина блока в кубиках (0.56 м)
PILASTERS = [-2.6, 0.4, 3.6]          # где пилястры (x вдоль стены, м); у колонны — без пилястры

FIRE_X = -1.1           # середина камина вдоль стены (напротив стола)
LANTERN_DX = 1.05       # фонари — по бокам камина
LANTERN_Z = 1.55        # низ фонаря, м
PLANTS = [-3.25, 1.0]   # деревца в кадках
BOOKCASE_X = 2.3        # книжный шкаф
RUG = (2.6, 2.0, -2.0)  # ковёр: длина вдоль стены, ширина, середина по y
SEED = 11

# Где стена на террасе: начало рамки детали → мир (x, y), поворот -90° (лицо смотрит на стол).
PLACE = (5.22, -4.7)

# Палитры.
STONE = balustrade.STONE
SOOT = Palette("Soot", ["#0c0606", "#160c0a", "#22130e", "#2e1a12", "#3c2318"], base=2, roughness=0.95)
GOLD = Palette("FrameGold", ["#3a2408", "#5a3a10", "#7f5618", "#a87a22", "#cfa034", "#e8c25a", "#f6e08e"],
               base=3, roughness=0.35, metallic=0.6)
SKY = Palette("PaintSky", ["#2e1640", "#45204e", "#622a56", "#843456", "#a64052", "#c8544a", "#e27040",
                           "#f28e3e", "#f9b04a", "#fdd070", "#fff0b0"], base=0, roughness=0.8)
SEA = Palette("PaintSea", ["#120c24", "#1c1434", "#281c46", "#382656", "#4c3266", "#64407a", "#c87048",
                           "#f0a050", "#fcd27a"], base=0, roughness=0.8)
INK = Palette("PaintInk", ["#0e0814", "#180e20", "#24142c", "#321c38"], base=0, roughness=0.8)
WOOD = Palette("WallWood", ["#140804", "#200e06", "#30160a", "#42200e", "#562b14", "#6c381a", "#844822"],
               base=3, roughness=0.6)
BOOKS = [Palette("Book" + n, c, base=2, roughness=0.8) for n, c in (
    ("Red", ["#300606", "#4e0c0c", "#6e1414", "#8e1e1c", "#ac2c26"]),
    ("Green", ["#081a10", "#0e2a18", "#163c22", "#205030", "#2c663e"]),
    ("Blue", ["#0a1028", "#121c40", "#1c2a58", "#283a70", "#364c88"]),
    ("Brown", ["#1e1006", "#30190a", "#46260e", "#5c3414", "#74441c"]),
    ("Cream", ["#6e5a3e", "#8c7452", "#a89068", "#c2aa80", "#d8c29a"]),
)]
RUG_PAL = Palette("Rug", ["#22030a", "#36060e", "#4c0a14", "#640f1a", "#7c1622", "#94202c", "#aa2e36"],
                  base=3, roughness=0.95)
FIRE_OUT = Palette("FireOuter", ["#7a2006", "#a8340c", "#d04e14", "#ea6e22", "#f6922e"], base=2,
                   roughness=0.6, emission="#ff6a1c", emission_strength=2.5)
LEAF = urn.LEAF
SOIL = urn.SOIL

FIRE_LIGHT = ("#ff8a3c", 180.0)     # цвет и мощность (Вт) огня в камине
LANTERN_LIGHT = ("#ffb35a", 35.0)


def _blocks(g, mask, rng, course=COURSE, block=BLOCK):
    """Кладка: швы между рядами и блоками темнее, у каждого блока свой оттенок."""
    row = g.K // course
    offset = (row % 2) * (block // 2)
    col = (g.I + offset) // block
    g.tint(mask & (g.K % course == 0), -2)
    g.tint(mask & ((g.I + offset) % block == 0), -2)
    ids = row * 1000 + col
    for u in np.unique(ids[mask]):
        d = rng.choice([-1, 0, 0, 1])
        if d:
            g.tint(mask & (ids == u), int(d))


# ---------------------------------------------------------------------------
# Стена с камином (камень 4 см)
# ---------------------------------------------------------------------------
def make_wall(rng):
    g = Grid(STONE_VOXEL, size_xy=LENGTH, height=HEIGHT, size_y=1.2)
    S, D = 1, 2
    F = FRONT
    put, box = g.put, g.box
    L = LENGTH / 2
    put(box(-L, L, F, F + THICK, 0, HEIGHT - 0.12), S)                          # тело стены
    put(box(-L, L, F - 0.04, F, 0, 0.20), S)                                    # цоколь
    put(box(-L, L, F - 0.08, F, 3.20, 3.36), S)                                 # карниз
    put(box(-L, L, F - 0.16, F, 3.36, 3.48), S)
    put(box(-L, L, F - 0.12, F, 3.48, 3.60), S)
    pil = np.zeros(g.mat.shape, dtype=bool)
    for px in PILASTERS:
        pil |= box(px - 0.22, px + 0.22, F - 0.16, F + 0.04, 0, 3.20)
        pil |= box(px - 0.26, px + 0.26, F - 0.20, F + 0.04, 0, 0.28)          # база
        pil |= box(px - 0.26, px + 0.26, F - 0.20, F + 0.04, 2.96, 3.20)       # капитель
    put(pil, S)
    # Камин.
    fx = FIRE_X
    put(box(fx - 1.00, fx + 1.00, F - 0.84, F, 0, 0.08), S)                     # плита пода
    put(box(fx - 0.82, fx + 0.82, F - 0.48, F, 0.08, 0.96), S)                  # тело
    put(box(fx - 0.82, fx - 0.60, F - 0.56, F, 0.08, 1.12), S)                  # боковые стойки
    put(box(fx + 0.60, fx + 0.82, F - 0.56, F, 0.08, 1.12), S)
    put(box(fx - 0.82, fx + 0.82, F - 0.52, F, 0.96, 1.12), S)                  # фриз
    put(box(fx - 0.92, fx + 0.92, F - 0.62, F, 1.12, 1.24), S)                  # полка
    put(box(fx - 0.48, fx + 0.48, F - 0.44, F + 0.24, 0.08, 1.00), D)           # закопчённая топка
    g.cut(box(fx - 0.44, fx + 0.44, F - 0.60, F + 0.20, 0.08, 0.84))
    g.cut(box(fx - 0.36, fx + 0.36, F - 0.60, F + 0.20, 0.84, 0.88))            # ступенчатая арка
    g.cut(box(fx - 0.24, fx + 0.24, F - 0.60, F + 0.20, 0.88, 0.92))
    # Рисунок камня.
    stone = g.mat == S
    _blocks(g, stone & ~pil, rng)
    _blocks(g, stone & pil, rng, course=COURSE * 2, block=200)                  # пилястры — высокие гладкие блоки
    g.tint(stone & pil, +1)
    g.tint(stone & pil & (g.Z > 2.96) & (g.Z < 3.0), -2)                        # тень под капителью
    g.tint(stone & (g.Z > 3.2), +1)                                             # карниз ловит свет
    g.tint(stone & box(fx - 1.0, fx + 1.0, F - 0.84, F, 0, 0.08), -1)           # под темнее
    g.noise(S, 0.16, 0.08, seed=SEED, blot=2)
    g.noise(D, 0.25, 0.1, seed=SEED + 1)
    return g.build_mesh("Wall_Stone", {S: STONE, D: SOOT}, _col())


# ---------------------------------------------------------------------------
# Огонь (2 см)
# ---------------------------------------------------------------------------
def make_fire(rng):
    g = Grid(VOXEL, size_xy=0.84, height=0.62, origin_z=0.08, size_y=0.36)
    W, O, C = 1, 2, 3
    for y0 in (-0.07, 0.07):                                                    # два полена
        g.put((np.abs(g.X) < 0.36) & ((g.Y - y0) ** 2 + (g.Z - 0.15) ** 2 < 0.055 ** 2), W)
    g.put((np.abs(g.X) < 0.30) & ((g.Y) ** 2 + (g.Z - 0.23) ** 2 < 0.05 ** 2), W)
    cols = np.arange(g.nx)
    heights = 0.12 + 0.30 * np.clip(1 - np.abs(cols - (g.nx - 1) / 2) / (g.nx * 0.45), 0, 1) ** 0.8
    heights *= rng.uniform(0.6, 1.15, g.nx)
    h = heights[g.I]
    flame = (np.abs(g.Y) < 0.10) & (g.Z > 0.17) & (g.Z < 0.17 + h) & (np.abs(g.X) < 0.38) & (g.mat == 0)
    g.put(flame, O)
    core = flame & (np.abs(g.Y) < 0.05) & (g.Z < 0.17 + h * 0.6) & (np.abs(g.X) < 0.26)
    g.put(core, C)
    g.tint(g.mat == O, 0)
    g.tint((g.mat == O) & (g.Z > 0.17 + h * 0.7), -2)                           # кончики языков темнее
    g.tint((g.mat == C) & (g.Z < 0.30), +1)
    g.noise(W, 0.3, 0.1, seed=SEED + 2)
    obj = g.build_mesh("Wall_Fire", {W: WOOD, O: FIRE_OUT, C: lantern.FLAME}, _col())
    obj.location = (FIRE_X, FRONT - 0.20, 0)
    return obj


# ---------------------------------------------------------------------------
# Картина в золотой раме (2 см)
# ---------------------------------------------------------------------------
def make_painting(rng):
    g = Grid(VOXEL, size_xy=1.40, height=0.96, origin_z=1.46, size_y=0.12)
    FR, SK, SE, IN = 1, 2, 3, 4
    z0, z1, hw = 1.46, 2.42, 0.70
    g.put(g.box(-hw, hw, -0.04, 0.06, z0, z1), FR)
    inner = g.box(-hw + 0.08, hw - 0.08, -0.06, 0.06, z0 + 0.08, z1 - 0.08)
    g.cut(inner & (g.Y < 0.0))
    canvas = inner & (g.Y >= 0.0) & (g.Y < 0.02)
    u = (g.X + hw - 0.08) / (2 * hw - 0.16)
    w = (g.Z - z0 - 0.08) / (z1 - z0 - 0.16)
    horizon = 0.40
    sun_u, sun_w, sun_r = 0.62, 0.50, 0.07
    sky = canvas & (w >= horizon)
    g.put(sky, SK)
    idx = np.clip(np.round(8.5 - (w - horizon) / (1 - horizon) * 8.5 + rng.integers(-1, 1, g.mat.shape) * 0.4), 0, 9)
    g.shade[sky] = idx[sky].astype(np.int16)
    for cu, cw, half, tone in ((0.25, 0.80, 0.16, 4), (0.75, 0.70, 0.12, 6), (0.45, 0.62, 0.10, 7)):
        cloud = sky & (np.abs(w - cw) < 0.025) & (np.abs(u - cu) < half)
        g.shade[cloud] = tone
    sun = sky & ((u - sun_u) ** 2 + ((w - sun_w) * 0.75) ** 2 < sun_r ** 2)
    g.shade[sun] = 10
    hill = sky & (w < horizon + 0.16 - u * 0.55)                                # дальний мыс слева
    g.put(hill, IN)
    g.shade[hill] = 2
    sea = canvas & (w < horizon)
    g.put(sea, SE)
    g.shade[sea] = np.clip(np.round(5 - (horizon - w) / horizon * 3), 2, 5)[sea].astype(np.int16)
    glint = sea & (np.abs(u - sun_u) < 0.05 + (horizon - w) * 0.10) & (rng.random(g.mat.shape) < 0.55)
    g.shade[glint] = rng.choice([6, 7, 8], size=g.mat.shape)[glint].astype(np.int16)
    # Парусник.
    bu, bw = 0.30, horizon - 0.02
    hull = canvas & (np.abs(u - bu) < 0.09 - (bw + 0.04 - w) * 1.2) & (w > bw - 0.01) & (w < bw + 0.04)
    sail_main = canvas & (u > bu + 0.01) & (u < bu + 0.08) & (w > bw + 0.05) & (w < bw + 0.30 - (u - bu - 0.01) * 3.0)
    sail_jib = canvas & (u < bu - 0.01) & (u > bu - 0.07) & (w > bw + 0.05) & (w < bw + 0.24 - (bu - 0.01 - u) * 3.0)
    mast = canvas & (np.abs(u - bu) < 0.01) & (w > bw) & (w < bw + 0.32)
    for m in (hull, mast):
        g.put(m, IN)
        g.shade[m] = 0
    for m, tone in ((sail_main, 9), (sail_jib, 8)):                             # паруса подсвечены закатом
        g.put(m & ~mast, SK)
        g.shade[m & ~mast] = tone
    # Рама: ступенька внутрь, светлые кромки, узор «бусинами».
    frame = g.mat == FR
    g.tint(frame & (g.Y < -0.02), +1)
    edge_in = frame & ((np.abs(g.X) > hw - 0.10) & (np.abs(g.X) < hw - 0.06) | (g.Z > z0 + 0.06) & (g.Z < z0 + 0.10)
                       | (g.Z > z1 - 0.10) & (g.Z < z1 - 0.06))
    g.tint(edge_in, -1)
    g.tint(frame & ((g.I + g.K) % 4 == 0) & (g.Y < -0.02), +1)
    obj = g.build_mesh("Wall_Painting", {FR: GOLD, SK: SKY, SE: SEA, IN: INK}, _col(),
                       face_light={"top": 1, "side": 0, "bottom": -1}, edge_light=False, occlusion=False)
    obj.location = (FIRE_X, FRONT - 0.06, 0)
    return obj


# ---------------------------------------------------------------------------
# Настенный фонарь на кронштейне (2 см, фонарь — тот же, что на балюстраде)
# ---------------------------------------------------------------------------
def make_sconce(x, name):
    z = LANTERN_Z
    g = Grid(VOXEL, size_xy=0.40, height=0.90, origin_z=z - 0.18, size_y=0.44)
    lantern.add_lantern(g, 0.0, -0.06, z)
    I = lantern.MAT_IRON
    g.put(g.box(-0.06, 0.06, 0.16, 0.22, z - 0.16, z + 0.24), I)               # плита на стене
    g.put(g.box(-0.02, 0.02, -0.06, 0.16, z - 0.04, z), I)                      # полочка под фонарём
    for k in range(5):                                                         # косой упор
        yy = 0.16 - k * 0.04
        g.put(g.box(-0.02, 0.02, yy - 0.04, yy, z - 0.16 + k * 0.03, z - 0.10 + k * 0.03), I)
    lantern.decorate(g, 0.0, -0.06, z)
    pals = {lantern.MAT_IRON: lantern.IRON, lantern.MAT_GLASS: lantern.GLASS,
            lantern.MAT_FLAME: lantern.FLAME, lantern.MAT_CANDLE: lantern.CANDLE}
    obj = g.build_mesh(name, pals, _col())
    obj.location = (x, FRONT - 0.22, 0)
    return obj


# ---------------------------------------------------------------------------
# Деревце в каменной кадке (кадка 4 см, крона 2 см)
# ---------------------------------------------------------------------------
def make_plant(x, name, rng):
    sg = Grid(STONE_VOXEL, size_xy=0.64, height=0.60)
    sg.put(sg.square_at(0, 0, 0.30, 0.00, 0.08), 1)
    sg.put(sg.square_at(0, 0, 0.26, 0.08, 0.48), 1)
    sg.put(sg.square_at(0, 0, 0.30, 0.48, 0.56), 1)
    sg.put(sg.square_at(0, 0, 0.22, 0.52, 0.56), 2)                            # земля
    sg.tint((sg.mat == 1) & (sg.Z > 0.48), +1)
    sg.tint((sg.mat == 1) & sg.zs(0.24, 0.28), -1)                             # поясок
    sg.noise(1, 0.15, 0.08, seed=SEED + 5, blot=2)
    pot = sg.build_mesh(name + "_Pot", {1: STONE, 2: SOIL}, _col())

    g = Grid(VOXEL, size_xy=0.84, height=1.00, origin_z=0.54)
    g.put(g.square_at(0, 0, 0.03, 0.54, 0.86), 2)                              # ствол
    cz, rx, rz = 1.08, 0.36, 0.40
    n = rng.random(tuple(s // 3 + 1 for s in g.mat.shape))
    n = np.repeat(np.repeat(np.repeat(n, 3, 0), 3, 1), 3, 2)[:g.nx, :g.ny, :g.nz]
    d = (g.X / rx) ** 2 + (g.Y / rx) ** 2 + ((g.Z - cz) / rz) ** 2
    crown = d < 1.0 - 0.35 * n
    g.put(crown, 1)
    shell = crown & (d > 0.55)
    g.tint((g.mat == 1) & ~shell, -2)                                          # глубина кроны
    g.tint(shell & (g.Z > cz + 0.1), +2)
    g.tint(shell & (g.Z < cz - 0.15), -1)
    g.noise(1, 0.2, 0.18, seed=SEED + 6)
    g.noise(2, 0.3, 0.1, seed=SEED + 7)
    tree = g.build_mesh(name + "_Tree", {1: LEAF, 2: WOOD}, _col())
    for o in (pot, tree):
        o.location = (x, FRONT - 0.40, 0)
    return [pot, tree]


# ---------------------------------------------------------------------------
# Книжный шкаф (2 см)
# ---------------------------------------------------------------------------
def make_bookcase(rng):
    W, H, Dp = 1.24, 2.30, 0.44
    g = Grid(VOXEL, size_xy=W, height=H, size_y=Dp)
    WD = 1
    hw = W / 2
    g.put(g.box(-hw, hw, -0.18, 0.20, 0, 0.10), WD)                             # цоколь
    g.put(g.box(-hw + 0.02, -hw + 0.08, -0.18, 0.20, 0, 2.20), WD)              # боковины
    g.put(g.box(hw - 0.08, hw - 0.02, -0.18, 0.20, 0, 2.20), WD)
    g.put(g.box(-hw + 0.02, hw - 0.02, 0.16, 0.20, 0, 2.20), WD)                # задняя стенка
    g.put(g.box(-hw, hw, -0.22, 0.22, 2.16, 2.26), WD)                          # карниз
    g.put(g.box(-hw + 0.04, hw - 0.04, -0.20, 0.20, 2.26, 2.30), WD)
    back = g.box(-hw, hw, 0.16, 0.20, 0, 2.2)
    shelves = [0.10, 0.52, 0.94, 1.36, 1.78]
    for z in shelves[1:] + [2.16]:
        g.put(g.box(-hw + 0.08, hw - 0.08, -0.18, 0.16, z - 0.04, z), WD)
    g.tint((g.mat == WD) & back, -2)
    g.tint((g.mat == WD) & (g.Z > 2.16), +1)
    g.noise(WD, 0.2, 0.1, seed=SEED + 8)
    mats = {WD: WOOD}
    for i, p in enumerate(BOOKS):
        mats[10 + i] = p
    for z in shelves:
        x = -hw + 0.08
        while True:
            t = int(rng.integers(2, 4)) * VOXEL
            if x + t > hw - 0.08:
                break
            if rng.random() < 0.08:                                               # просвет
                x += 0.06
                continue
            h = float(rng.uniform(0.24, 0.36))
            m = 10 + int(rng.integers(0, len(BOOKS)))
            book = g.box(x, x + t, -0.14, 0.14, z, z + h)
            g.put(book, m)
            g.tint(book & (g.Y < -0.12) & ((np.abs(g.Z - (z + h - 0.05)) < 0.011) | (np.abs(g.Z - (z + 0.05)) < 0.011)), +2)
            x += t
    obj = g.build_mesh("Wall_Bookcase", mats, _col())
    obj.location = (BOOKCASE_X, FRONT - 0.22, 0)
    return obj


# ---------------------------------------------------------------------------
# Ковёр (2 см, один кубик толщиной)
# ---------------------------------------------------------------------------
def make_rug(size=None, loc=None, name="Wall_Rug"):
    """Ковёр. size — (длина, ширина), loc — (x, y) середины в рамке стены."""
    ln, wd = size or RUG[:2]
    loc = loc or (FIRE_X, RUG[2])
    g = Grid(VOXEL, size_xy=ln, height=VOXEL, size_y=wd)
    R, G = 1, 2
    g.put(g.box(-ln / 2, ln / 2, -wd / 2, wd / 2, 0, VOXEL), R)
    ex = np.minimum(g.I, g.nx - 1 - g.I)
    ey = np.minimum(g.J, g.ny - 1 - g.J)
    e = np.minimum(ex, ey)
    g.put((e < 2) | ((e >= 7) & (e < 9)), G)
    g.tint((g.mat == R) & (e >= 2) & (e < 7), -2)
    g.tint((g.mat == R) & (e >= 9) & (e < 13), -1)
    g.tint((g.mat == G) & (e < 2), -1)
    u = np.abs(g.X) / (ln / 2)
    v = np.abs(g.Y) / (wd / 2)
    dia = u * 1.0 + v * 1.0
    g.put((g.mat == R) & (e >= 13) & (np.abs(dia - 0.55) < 0.03), G)            # медальон
    g.put((g.mat == R) & (e >= 13) & (dia < 0.16), G)
    g.tint((g.mat == R) & (e >= 13) & (dia < 0.52), +1)
    g.tint((g.mat == R) & ((g.I // 3 + g.J // 3) % 2 == 0) & (e >= 13) & (dia > 0.6), -1)   # узор поля
    obj = g.build_mesh(name, {R: RUG_PAL, G: GOLD}, _col(),
                       face_light={"top": 0, "side": -1, "bottom": -2}, edge_light=False, occlusion=False)
    obj.location = (loc[0], loc[1], 0)
    return obj


# ---------------------------------------------------------------------------
def _light(name, hex_color, watts, loc, radius=0.1):
    d = bpy.data.lights.new(name, 'POINT')
    c = hex_color.lstrip("#")
    d.color = tuple(int(c[i:i + 2], 16) / 255 for i in (0, 2, 4))
    d.energy = watts
    d.shadow_soft_size = radius
    o = bpy.data.objects.new(name, d)
    o.location = loc
    _col().objects.link(o)
    return o


_COL = [None]


def _col():
    return _COL[0]


def build(col, place=True):
    """Собрать стену. place=True — поставить на правый край террасы (иначе рамка детали = мир)."""
    _COL[0] = col
    rng = np.random.default_rng(SEED)
    objs = [make_wall(rng), make_fire(rng), make_painting(rng)]
    objs += [make_sconce(FIRE_X - LANTERN_DX, "Wall_Lantern_L"), make_sconce(FIRE_X + LANTERN_DX, "Wall_Lantern_R")]
    for i, x in enumerate(PLANTS):
        objs += make_plant(x, f"Wall_Plant{i + 1}", rng)
    objs += [make_bookcase(rng), make_rug()]
    objs += [_light("Wall_FireLight", *FIRE_LIGHT, (FIRE_X, FRONT - 0.24, 0.40), 0.25)]
    for dx in (-LANTERN_DX, LANTERN_DX):
        objs.append(_light("Wall_LanternLight", *LANTERN_LIGHT, (FIRE_X + dx, FRONT - 0.28, LANTERN_Z + 0.27)))
    root = bpy.data.objects.new("RightWall", None)
    col.objects.link(root)
    for o in objs:
        o.parent = root
    if place:
        root.location = (PLACE[0], PLACE[1], 0)
        root.rotation_euler = (0, 0, -math.pi / 2)
        from parts import back_room                       # кусок стены у колонны арки (щель под аркой)
        return [root, back_room.make_front_fill("Wall_FrontFill", 5.10, 5.50, rng)]
    return [root]


def preview(objects, path):
    import ps3d
    meshes = [c for o in objects for c in o.children if c.type == 'MESH']
    ps3d.render_preview(meshes, path, view=(-1.0, 0.15, 0.2))
