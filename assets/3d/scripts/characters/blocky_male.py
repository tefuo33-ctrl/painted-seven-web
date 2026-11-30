"""Мужской персонаж — КУБИЧЕСКИЙ стиль по референсам Тима (большая голова-кубик, лицо нарисовано пикселями).

Всё задано прямоугольниками в КУБИКАХ (1 кубик = 2 см), как рисует воксель-художник: ниже — размеры
тела и костюма в кубиках. Ось x — вправо (x > 0 — ЛЕВАЯ сторона персонажа), y — вглубь (лицо на -y),
z — вверх, стопы на z = 0.

ГАРДЕРОБ. Каждая вещь — отдельный объект: тело, рубашка (туловище / рукава), пиджак (туловище / рукава),
галстук, брюки, туфли, причёска, очки. Одежда серая (только светотень), цвет даёт материал Tint_*
(в игре material.color = цвет из гардероба). Слои вложены: рубашка на 1 кубик от тела, пиджак на 2,
лацканы на 3 — вещи, которые видны одновременно, не пересекаются поверхностями (ничего не мерцает).
Рукава рубашки и рукава пиджака — одно место: игра показывает либо те, либо другие.

АНИМАЦИЯ. Тело разрезано на жёсткие части (как у кубических персонажей): таз → туловище → голова,
плечо → предплечье → кисть, бедро → голень → стопа. Каждая часть — пустышка с шарниром в суставе,
все куски вещей висят на ней. Поворачиваешь пустышку — двигается часть со всей одеждой.

ЭМОЦИИ. Лицо (брови, глаза, рот) — отдельные плоские слои перед лицом: neutral, smile, laugh, angry,
sad, surprised, smirk, unimpressed. Игра показывает один.

  blender --background --python assets/3d/scripts/characters/blocky_male.py
"""
import json
import math
import os
import sys

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), "environment"))

from voxel import Grid, Palette  # noqa: E402

V = 0.02                      # размер кубика, м
NX, NY, NZ = 48, 36, 92       # сетка в кубиках (x и y — чётные: границы кубиков на целых числах)
SEED = 7

# ---------------------------------------------------------------------------
# Палитры
# ---------------------------------------------------------------------------
GRAYS = ["#3c3c3c", "#545454", "#6c6c6c", "#858585", "#9e9e9e", "#b8b8b8", "#d2d2d2", "#ebebeb", "#ffffff"]
SKIN = Palette("BlockSkin", ["#5e3422", "#7c4a30", "#9a603c", "#b8784c", "#cf905e", "#e0a672", "#ecbc8a", "#f6d2a6"],
               base=5, roughness=0.75)
BROW = Palette("BlockBrow", ["#1a0e08", "#2a180e", "#3a2416", "#4a3020"], base=1, roughness=0.9)
EYE_W = Palette("BlockEyeWhite", ["#cfc4b4", "#eae2d4", "#f8f4ec"], base=1, roughness=0.5)
PUPIL = Palette("BlockPupil", ["#120a08", "#22140e", "#341f14"], base=1, roughness=0.4)
LID = Palette("BlockLid", ["#3a2014", "#4e2c1c", "#623a26"], base=1, roughness=0.8)
MOUTH = Palette("BlockMouth", ["#5a2a1e", "#743828", "#8c4632"], base=1, roughness=0.7)
MOUTH_IN = Palette("BlockMouthIn", ["#5a0e0e", "#7a1616", "#9a2020"], base=1, roughness=0.6)
TEETH = Palette("BlockTeeth", ["#d8d0c4", "#f0ece4", "#ffffff"], base=1, roughness=0.4)
SOLE = Palette("BlockSole", ["#0a0a0c", "#141416", "#1e1e22"], base=1, roughness=0.8)
BUTTON = Palette("BlockButton", ["#4a3c2c", "#6a5840", "#8a7656", "#a8946e"], base=1, roughness=0.35)
LENS = Palette("BlockLens", ["#040406", "#0c0c10", "#16161c", "#2a2a34", "#5a5a6a"], base=1, roughness=0.05,
               metallic=0.4)
FRAME = Palette("BlockFrame", ["#020203", "#08080a", "#121216"], base=1, roughness=0.3)
SQUARE = Palette("BlockSquare", ["#c8c4bc", "#e4e0d8", "#f6f4ee", "#ffffff"], base=2, roughness=0.6)

# Цвета по умолчанию (как на референсе: кремовый двубортный костюм, белая рубашка, чёрный галстук).
COLORS = {"jacket": "#e4d6b8", "trousers": "#e4d6b8", "shirt": "#f4f1ea", "tie": "#141418",
          "hair": "#3a2618", "shoes": "#141416"}

_TINTS = {}


def tint(key):
    if key not in _TINTS:
        _TINTS[key] = Palette("Tint_" + key, GRAYS, base=6, roughness=0.75)
    return _TINTS[key]


# ---------------------------------------------------------------------------
# Сетка в целых кубиках
# ---------------------------------------------------------------------------
class VoxGrid:
    def __init__(self):
        self.g = Grid(V, size_xy=NX * V, size_y=NY * V, height=NZ * V)
        g = self.g
        self.X = np.floor(g.X / V + 1e-6).astype(int)     # номер кубика: кубик x занимает [x, x+1)
        self.Y = np.floor(g.Y / V + 1e-6).astype(int)
        self.Z = np.floor(g.Z / V + 1e-6).astype(int)
        self.AX = np.where(self.X >= 0, self.X, -self.X - 1)   # зеркальный номер: x и -x-1 — пара

    def box(self, x0, x1, y0, y1, z0, z1):
        return (self.X >= x0) & (self.X < x1) & (self.Y >= y0) & (self.Y < y1) & (self.Z >= z0) & (self.Z < z1)

    def mbox(self, x0, x1, y0, y1, z0, z1):
        """Пара зеркальных прямоугольников (для рук и ног): x0..x1 — с левой стороны (x > 0)."""
        return (self.AX >= x0) & (self.AX < x1) & (self.Y >= y0) & (self.Y < y1) & (self.Z >= z0) & (self.Z < z1)

    def empty(self):
        return np.zeros(self.X.shape, dtype=bool)


def dil(m, n=1):
    for _ in range(n):
        r = m.copy()
        r[1:] |= m[:-1]
        r[:-1] |= m[1:]
        r[:, 1:] |= m[:, :-1]
        r[:, :-1] |= m[:, 1:]
        r[:, :, 1:] |= m[:, :, :-1]
        r[:, :, :-1] |= m[:, :, 1:]
        m = r
    return m


def front(m):
    """Кубики маски, у которых спереди (-y) пусто."""
    pad = np.pad(m, ((0, 0), (1, 0), (0, 0)))
    return m & ~pad[:, :-1, :]


# ---------------------------------------------------------------------------
# ТЕЛО (в кубиках)
# ---------------------------------------------------------------------------
BUTTON_Z = 42                 # верхняя пуговица пиджака: отсюда вырез идёт вверх к воротнику
WAIST_Z = 36                  # линия пояса: выше — рубашка, ниже — брюки
WRIST_Z = 30                  # запястье
HEM_Z = 6                     # низ брюк (ниже — туфли)
FACE_Y = -9                   # передний слой лица


def body_parts(G):
    p = {}
    head = G.box(-10, 10, -9, 9, 61, 80)
    head &= ~((np.isin(G.AX, [9])) & np.isin(G.Y, [-9, 8]))                       # скруглённые рёбра
    head &= ~((G.Z == 79) & ((G.AX == 9) | np.isin(G.Y, [-9, 8])))
    head |= G.box(-9, 9, -9, 8, 59, 61)                                            # челюсть
    head |= G.box(-7, 7, -8, 6, 58, 59)                                            # подбородок
    head |= G.mbox(10, 11, -1, 2, 66, 72)                                          # уши
    head |= G.box(-1, 1, -11, -9, 64, 69) & ~((G.Y == -11) & (G.Z >= 67))          # нос
    p["head"] = head
    p["neck"] = G.box(-4, 4, -4, 4, 54, 60)
    torso = G.box(-9, 9, -5, 5, WAIST_Z, 55) | G.box(-9, 9, -6, 5, 44, 54)          # грудь чуть вперёд
    torso |= G.box(-11, 11, -5, 5, 50, 55)                                         # плечи
    p["torso"] = torso
    p["pelvis"] = G.box(-9, 9, -5, 5, 28, WAIST_Z)
    p["upper"] = G.mbox(12, 17, -3, 2, 42, 55) | G.mbox(9, 14, -3, 3, 49, 55)
    p["fore"] = G.mbox(12, 17, -4, 1, WRIST_Z, 43)
    hand = G.mbox(12, 17, -4, 2, 21, WRIST_Z) | G.mbox(11, 12, -4, -1, 24, 29)     # кулак и большой палец
    p["hand"] = hand
    p["thigh"] = G.mbox(2, 8, -3, 3, 16, 30)
    p["shin"] = G.mbox(2, 8, -3, 3, 5, 16)
    p["foot"] = G.mbox(2, 8, -8, 3, 0, 5)
    return p


# Части для анимации: (имя, родитель, шарнир в кубиках).
SEGMENTS = [
    ("pelvis", None, (0, 0, 32)),
    ("torso", "pelvis", (0, 0, WAIST_Z)),
    ("head", "torso", (0, 0, 58)),
    ("upperarm_R", "torso", (-14.5, 0, 53)), ("forearm_R", "upperarm_R", (-14.5, -1, 42)), ("hand_R", "forearm_R", (-14.5, -1, WRIST_Z)),
    ("upperarm_L", "torso", (14.5, 0, 53)), ("forearm_L", "upperarm_L", (14.5, -1, 42)), ("hand_L", "forearm_L", (14.5, -1, WRIST_Z)),
    ("thigh_R", "pelvis", (-5, 0, 28)), ("shin_R", "thigh_R", (-5, 0, 16)), ("foot_R", "shin_R", (-5, 0, HEM_Z)),
    ("thigh_L", "pelvis", (5, 0, 28)), ("shin_L", "thigh_L", (5, 0, 16)), ("foot_L", "shin_L", (5, 0, HEM_Z)),
]


def segment_of(G):
    """Номер части для каждого кубика (по положению)."""
    names = [s[0] for s in SEGMENTS]
    seg = np.full(G.X.shape, -1, dtype=int)
    left = G.X >= 0
    arm = (G.AX >= 11) & (G.Z >= 20) & (G.Z < 58)
    def put(mask, name):
        seg[mask & (seg < 0)] = names.index(name)
    put(G.Z >= 58, "head")
    for side, sm in (("L", left), ("R", ~left)):
        put(arm & sm & (G.Z >= 42), "upperarm_" + side)
        put(arm & sm & (G.Z >= WRIST_Z), "forearm_" + side)
        put(arm & sm, "hand_" + side)
    put(G.Z >= WAIST_Z, "torso")
    put(G.Z >= 28, "pelvis")
    for side, sm in (("L", left), ("R", ~left)):
        put(sm & (G.Z >= 16), "thigh_" + side)
        put(sm & (G.Z >= HEM_Z), "shin_" + side)
        put(sm, "foot_" + side)
    return seg


# ---------------------------------------------------------------------------
# Сборка вещей: каждая — набор (материал → маска) + раскраска
# ---------------------------------------------------------------------------
class Item:
    def __init__(self, slot, variant, G):
        self.slot, self.variant = slot, variant
        self.G = G
        self.mat = np.zeros(G.X.shape, dtype=np.int16)
        self.shade = np.zeros(G.X.shape, dtype=np.int16)
        self.pals = {}
        self.face_offset = 0.0           # сдвиг вперёд (для слоёв лица)

    def put(self, mask, idx, pal):
        self.mat[mask] = idx
        self.pals[idx] = pal

    def tint(self, mask, d):
        self.shade[mask & (self.mat > 0)] += d

    def noise(self, idx, dark, light, seed, blot=1):
        rng = np.random.default_rng(seed)
        shp = self.mat.shape
        if blot > 1:
            small = rng.random(tuple(s // blot + 1 for s in shp))
            r = np.repeat(np.repeat(np.repeat(small, blot, 0), blot, 1), blot, 2)[:shp[0], :shp[1], :shp[2]]
        else:
            r = rng.random(shp)
        sel = self.mat == idx
        self.shade[sel & (r < dark)] -= 1
        self.shade[sel & (r > 1 - light)] += 1

    @property
    def name(self):
        return f"M_{self.slot}" + (f"_{self.variant}" if self.variant else "")


def make_body(G, P):
    it = Item("body", "", G)
    skin = P["head"] | P["neck"] | P["torso"] | P["pelvis"] | P["upper"] | P["fore"] | P["hand"] | P["thigh"] \
        | P["shin"] | P["foot"]
    it.put(skin, 1, SKIN)
    Z, AX, Y = G.Z, G.AX, G.Y
    it.tint(P["head"] & (AX >= 8) & (Y > -6), -1)                       # бока головы в тени
    it.tint(P["head"] & (Z <= 60), -1)                                  # челюсть
    it.tint(P["head"] & (Z == 63) & (AX <= 1) & (Y <= -8), -1)          # тень под носом
    it.tint(P["head"] & (Y == -11), +1)                                 # кончик носа
    it.tint(P["head"] & (AX >= 10), -1)                                 # уши
    it.tint(P["neck"], -2)
    it.tint(P["hand"] & np.isin(Z, [23, 25, 27]) & (Y <= -2), -1)       # пальцы
    it.tint(P["hand"] & (AX == 11), +1)                                 # большой палец
    return it


def make_shirt(G, P):
    torso_core = P["torso"] | (P["neck"] & (G.Z < 58)) | P["pelvis"]
    t = Item("shirt", "body", G)
    s = dil(torso_core) & (G.Z >= WAIST_Z) & (G.Z < 58)
    s &= ~(G.box(-1, 1, -12, -3, 55, 58))                               # ворот чуть расстёгнут под узлом
    t.put(s, 1, tint("shirt"))
    t.tint(s & (G.Z >= 55), +1)                                         # воротник
    t.tint(s & (G.AX == 0) & (G.Y <= -6) & (G.Z < 55), -1)              # планка
    sl = Item("shirt", "sleeves", G)
    sleeve = dil(P["upper"] | P["fore"]) & (G.Z >= WRIST_Z) & ~s
    sl.put(sleeve, 1, tint("shirt"))
    sl.tint(sleeve & (G.Z <= WRIST_Z + 1), -1)                          # манжета
    return t, sl, s


def v_width(Z):
    return 1 + np.clip(Z - BUTTON_Z, 0, None) * 0.36


def make_jacket(G, P, shirt_torso, double=True, striped=False):
    j = Item("jacket", ("double" if double else "single") + ("_stripe" if striped else ""), G)
    Z, AX, Y, X = G.Z, G.AX, G.Y, G.X
    core = P["torso"] | P["pelvis"] | (P["neck"] & (Z < 56))
    body = dil(core, 2) & (Z >= 28) & (Z < 56) & ~((AX >= 11) & (Z >= 22) & (Z < 58) & ~dil(core, 2))
    body |= dil(P["neck"], 2) & (Y >= 0) & (Z >= 54) & (Z < 58)                   # воротник сзади
    vw = v_width(Z)
    opening = (Y <= -6) & (AX < vw) & (Z >= BUTTON_Z)
    body &= ~opening
    lapel = dil(body) & ~body & ~dil(shirt_torso, 0) & (Y <= -6) & (AX >= vw) & (AX < vw + 3) & (Z >= BUTTON_Z) & (Z < 56)
    lapel &= ~((Z >= 51) & (Z < 53) & (AX >= vw + 1.5))                           # вырез на лацкане
    body |= lapel
    sleeve = dil(P["upper"] | P["fore"]) & (Z >= WRIST_Z + 1) & ~body
    cuff = dil(P["fore"]) & (Z == WRIST_Z) & ~body                                # манжета рубашки из-под рукава
    j.put(body | sleeve, 1, tint("jacket"))
    j.put(cuff, 2, tint("shirt"))
    m = j.mat == 1
    j.tint(m & lapel, +2)
    j.tint(m & lapel & (AX >= vw + 2), -1)                                        # кромка лацкана
    j.tint(m & ~lapel & (Y <= -6) & (AX >= vw + 3) & (AX < vw + 4) & (Z >= BUTTON_Z) & (Z < 55), -1)   # тень от лацкана
    j.tint(m & (Z <= 29), -1)                                                     # низ полы
    j.tint(m & sleeve & (Z <= WRIST_Z + 2), -1)
    j.tint(m & (Z == 33) & (AX >= 4) & (AX < 9) & (Y <= -6), -2)                  # клапаны карманов
    j.tint(m & (Z == 47) & (X >= 4) & (X < 9) & (Y <= -6), -1)                    # нагрудный карман
    j.tint(m & sleeve & (Z >= 42) & (Z < 44), -1)                                 # складка на локте
    if striped:
        j.tint(m & (G.X % 3 == 0) & ~lapel, +2)
    j.tint(m & ~lapel & (G.Y <= -6) & np.isin(G.AX, [6]) & (Z < BUTTON_Z) & (Z >= 30), -1)   # складка от пуговиц
    j.tint(m & sleeve & np.isin(G.Z, [36, 37]) & (G.Y <= -3), -1)                    # складки на рукаве
    f = front(j.mat > 0)
    if double:
        for x in (-4, 3):
            for z in (34, 38, BUTTON_Z):
                j.put(f & (X == x) & (Z == z), 3, BUTTON)
        j.tint(m & f & (X == 1) & (Z < BUTTON_Z) & (Z >= 29), -2)                 # край запаха
    else:
        j.put(f & (X == 0) & (Z == BUTTON_Z - 2), 3, BUTTON)
        j.tint(m & f & (AX == 0) & (Z < BUTTON_Z - 2), -2)
    # Платок в нагрудном кармане (левая сторона персонажа, x > 0).
    outer = dil(j.mat > 0) & ~(j.mat > 0) & (Y <= -7)
    sq = outer & (((X >= 5) & (X < 9) & (Z == 48)) | ((X >= 6) & (X < 9) & (Z == 49)) | ((X == 7) & (Z == 50)))
    j.put(sq, 4, SQUARE)
    return j, body


def make_tie(G, P, shirt_torso):
    t = Item("tie", "", G)
    Z, AX, X = G.Z, G.AX, G.X
    layer = dil(shirt_torso) & ~shirt_torso & (G.Y <= -6)
    blade = layer & (AX < 1) & (Z >= BUTTON_Z - 1) & (Z < 54)
    knot = layer & (AX < 2) & (Z >= 54) & (Z < 57)
    t.put(blade | knot, 1, tint("tie"))
    t.tint(knot, +1)
    t.tint(blade & (Z == 53), -2)
    t.tint(blade & (X == 0), -1)
    return t


def make_trousers(G, P):
    t = Item("trousers", "plain", G)
    tr = dil(P["pelvis"] | P["thigh"] | P["shin"]) & (G.Z < WAIST_Z) & (G.Z >= HEM_Z)
    t.put(tr, 1, tint("trousers"))
    t.tint(tr & (G.Z >= WAIST_Z - 2), -1)                                         # пояс
    t.tint(tr & np.isin(G.AX, [5]) & (G.Y <= -4) & (G.Z < 28), +1)                # стрелки
    t.tint(tr & (G.AX <= 1) & (G.Z < 28), -1)                                     # между ногами
    t.tint(tr & (G.Z <= HEM_Z + 1), -1)
    return t


def make_shoes(G, P):
    t = Item("shoes", "oxford", G)
    sh = dil(P["foot"]) & (G.Z < HEM_Z)
    t.put(sh, 1, tint("shoes"))
    t.put(sh & (G.Z == 0), 2, SOLE)
    t.tint(sh & (G.Y <= -8) & (G.Z >= 2), +1)                                     # носок блестит
    t.tint(sh & (G.Z == HEM_Z - 1) & (G.Y <= -3), +1)
    return t


def make_hair_curly(G, P):
    """Кудри как на референсе: пышная шапка из «клубков» 2×2×2 — неровный край, тёмные ямки между завитками."""
    t = Item("hair", "curly", G)
    rng = np.random.default_rng(SEED + 5)
    H = P["head"]
    Z, Y, AX, X = G.Z, G.Y, G.AX, G.X
    # Линия роста: надо лбом низко (лоб — 3 ряда над бровями), на висках и над ушами, сзади — до шеи.
    line = np.where(Y <= -6, 75, np.where(Y >= 3, 61, np.where(Y >= -2, 72, 73)))
    vol = (dil(H, 3) & (Z >= 76)) | (dil(H, 2) & (Z >= line) & (Y > -7)) | (dil(H, 2) & (Z >= 75))
    vol &= ~H
    # Клубки: у каждого блока 2×2×2 свой «вес» — часть крайних блоков выпадает, край получается кудрявым.
    blk = rng.random((NX // 2 + 2, NY // 2 + 2, NZ // 2 + 2))
    bi, bj, bk = (G.X + 30) // 2 % blk.shape[0], (G.Y + 20) // 2 % blk.shape[1], G.Z // 2 % blk.shape[2]
    w = blk[bi, bj, bk]
    edge = vol & ~dil(H, 2)
    hair = vol & ~(edge & (w < 0.45))
    # Завитки поверх: отдельные клубки, торчащие на 1 кубик наружу.
    bump = dil(hair) & ~hair & ~H & (Z >= 74) & (w > 0.72) & (Y > -12)
    hair |= bump
    # Чёлка — неровный край надо лбом, не ниже бровей.
    fringe = dil(hair) & ~H & (Y <= -10) & (Z >= 74) & (Z < 77) & (w > 0.35) & (AX < 9)
    hair |= fringe
    hair &= ~((Y <= -10) & (Z < 74))
    t.put(hair, 1, tint("hair"))
    parity = ((G.X // 2 + G.Y // 2 + G.Z // 2) % 2 == 0)
    t.tint(hair & parity, -1)                                                       # клубки через один темнее
    t.tint(hair & (w > 0.8), +1)
    t.tint(hair & (Z >= 81), +1)
    t.tint(hair & (Z < 72), -1)
    t.tint(hair & ~dil(H, 2) & ~parity & (Z >= 76), +1)                             # верхушки завитков ловят свет
    return t


def make_glasses(G, P):
    t = Item("glasses", "sunglasses", G)
    Z, X, Y, AX = G.Z, G.X, G.Y, G.AX
    ly = FACE_Y - 1
    lens = (Y == ly) & (AX >= 1) & (AX < 9) & (Z >= 66) & (Z < 71) & ~((AX >= 7) & (Z == 66))
    rim = lens & ((Z == 70) | (AX == 8) | (AX == 1))
    bridge = (Y == ly) & (AX < 1) & (Z >= 69) & (Z < 71)
    temple = (AX == 10) & (Z == 70) & (Y >= ly) & (Y < -1)
    temple |= (Y == ly) & (AX == 9) & (Z == 70)
    t.put(lens, 1, LENS)
    t.put(rim | bridge | temple, 2, FRAME)
    t.tint(lens & (((X + Z) % 5) == 0) & (Z >= 68), +3)                          # блик
    return t


# ---------------------------------------------------------------------------
# Эмоции — пиксельные рисунки лица. Колонки: x = -8 … 7, строки сверху вниз: z = 73 … 61.
#   B бровь, L веко/ресница, W белок, P зрачок, M губы, R рот внутри, T зубы.
# Нос (x -1…0, z 64…68) — объёмный и в рисунок не входит.
# ---------------------------------------------------------------------------
FACE_TOP = 73
EMOTIONS = {
    "neutral": [
        "................",
        "................",
        "..BBBBB..BBBBB..",
        "................",
        "...LLL....LLL...",
        "...WPW....WPW...",
        "................",
        "................",
        "................",
        "................",
        "......MMMM......",
        "................",
        "................"],
    "smile": [
        "................",
        "..BBBBB..BBBBB..",
        "................",
        "................",
        "...LLL....LLL...",
        "...WPW....WPW...",
        "................",
        "................",
        "................",
        ".....M....M.....",
        "......MMMM......",
        "................",
        "................"],
    "laugh": [
        "................",
        "..BBBBB..BBBBB..",
        "................",
        "................",
        "....L......L....",
        "...L.L....L.L...",
        "................",
        "................",
        "................",
        ".....MMMMMM.....",
        ".....MTTTTM.....",
        ".....MRRRRM.....",
        "......MMMM......"],
    "angry": [
        "................",
        "..BB........BB..",
        "....BBB..BBB....",
        "................",
        "...LLL....LLL...",
        "...WPW....WPW...",
        "................",
        "................",
        "................",
        "................",
        "......MMMM......",
        ".....M....M.....",
        "................"],
    "sad": [
        "................",
        ".....BB..BB.....",
        "..BBB......BBB..",
        "................",
        "...LLL....LLL...",
        "...WPW....WPW...",
        "................",
        "................",
        "................",
        "................",
        "......MMMM......",
        ".....M....M.....",
        "................"],
    "surprised": [
        "..BBBBB..BBBBB..",
        "................",
        "................",
        "...LLL....LLL...",
        "...WWW....WWW...",
        "...WPW....WPW...",
        "...WWW....WWW...",
        "................",
        "................",
        "................",
        "......MMMM......",
        ".....MRRRRM.....",
        "......MMMM......"],
    "smirk": [
        "................",
        ".........BBBBB..",
        "..BBBBB.........",
        "................",
        "...LLL....LLL...",
        "...WPW....WPW...",
        "................",
        "................",
        "................",
        "..........M.....",
        "......MMMM......",
        "................",
        "................"],
    "unimpressed": [
        "................",
        "................",
        "................",
        "................",
        "..BBBBB..BBBBB..",
        "...LLL....LLL...",
        "...WPW....WPW...",
        "................",
        "................",
        "................",
        "................",
        ".......MMMM.....",
        "................",
        "................"],
}
FACE_PALS = {"B": (1, BROW), "L": (2, LID), "W": (3, EYE_W), "P": (4, PUPIL), "M": (5, MOUTH), "R": (6, MOUTH_IN),
             "T": (7, TEETH)}


def make_face(G, name, rows):
    t = Item("face", name, G)
    for r, row in enumerate(rows):
        z = FACE_TOP - r
        for c, ch in enumerate(row):
            if ch == ".":
                continue
            idx, pal = FACE_PALS[ch]
            t.put((G.X == c - 8) & (G.Z == z) & (G.Y == FACE_Y), idx, pal)
    t.face_offset = 0.0015              # на 1.5 мм перед лицом: не мерцает с кожей
    return t


# ---------------------------------------------------------------------------
# Сборка объектов в Blender
# ---------------------------------------------------------------------------
def apply_tint(obj, color_hex):
    lin = [((c / 255 + 0.055) / 1.055) ** 2.4 if c / 255 > 0.04045 else c / 255 / 12.92
           for c in (int(color_hex[i:i + 2], 16) for i in (1, 3, 5))]
    return lin


def tint_materials(colors):
    """Цвет вещей в Blender: узел умножения серой светотени на цвет (в игре — material.color)."""
    for key, pal in _TINTS.items():
        m = bpy.data.materials.get("Vox_" + pal.name)
        if not m or key not in colors:
            continue
        lin = apply_tint(None, colors[key])
        nt = m.node_tree
        bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
        vc = next(n for n in nt.nodes if n.type == "VERTEX_COLOR")
        mix = next((n for n in nt.nodes if n.type == "MIX" and n.label == "tint"), None)
        if mix is None:
            mix = nt.nodes.new("ShaderNodeMix")
            mix.label = "tint"
            mix.data_type = 'RGBA'
            mix.blend_type = 'MULTIPLY'
            mix.inputs[0].default_value = 1.0
            nt.links.new(vc.outputs["Color"], mix.inputs[6])
            nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
        mix.inputs[7].default_value = lin + [1.0]
        m.diffuse_color = lin + [1.0]


def build_item(item, seg, col, seg_objs):
    """Разрезать вещь по частям тела и повесить куски на пустышки частей."""
    out = []
    for si, (sname, _, _) in enumerate(SEGMENTS):
        mask = (item.mat > 0) & (seg == si)
        if not mask.any():
            continue
        g = Grid(V, size_xy=NX * V, size_y=NY * V, height=NZ * V)
        g.mat[mask] = item.mat[mask]
        g.shade[mask] = item.shade[mask]
        pals = {k: p for k, p in item.pals.items() if (g.mat == k).any()}
        obj = g.build_mesh(f"{item.name}__{sname}", pals, col)
        obj.location.y -= item.face_offset
        if item.slot == "body":
            # Срезы тела в суставах — на 0.8 мм внутрь: при сгибе одежда (брюки, рукава) всегда закрывает
            # тело и не мерцает с ним в одной плоскости.
            zs = item.G.Z[mask]
            z0, z1 = zs.min() * V, (zs.max() + 1) * V
            for vtx in obj.data.vertices:
                if abs(vtx.co.z - z0) < 1e-5:
                    vtx.co.z += 0.0008
                elif abs(vtx.co.z - z1) < 1e-5:
                    vtx.co.z -= 0.0008
        parent = seg_objs[sname]
        obj.parent = parent
        obj.matrix_parent_inverse = parent.matrix_world.inverted()
        obj["slot"], obj["variant"] = item.slot, item.variant
        out.append(obj)
    return out


DEFAULT = {"body", "shirt_body", "jacket_double", "tie", "trousers_plain", "shoes_oxford", "hair_curly",
           "glasses_sunglasses", "face_neutral"}


def build(col, location=(0, 0, 0)):
    G = VoxGrid()
    P = body_parts(G)
    seg = segment_of(G)
    root = bpy.data.objects.new("MaleBase", None)
    col.objects.link(root)
    seg_objs = {}
    for name, parent, pivot in SEGMENTS:
        e = bpy.data.objects.new("M_" + name, None)
        e.empty_display_size = 0.03
        col.objects.link(e)
        e.parent = root if parent is None else seg_objs[parent]
        seg_objs[name] = e
    # Пустышки: локальные смещения по шарнирам (в метрах).
    for name, parent, pivot in SEGMENTS:
        e = seg_objs[name]
        if parent is None:
            e.location = tuple(p * V for p in pivot)
        else:
            pp = next(s[2] for s in SEGMENTS if s[0] == parent)
            e.location = tuple((pivot[i] - pp[i]) * V for i in range(3))
    bpy.context.view_layer.update()

    body = make_body(G, P)
    shirt, sleeves, shirt_torso = make_shirt(G, P)
    jacket, jacket_body = make_jacket(G, P, shirt_torso, double=True)
    jacket_s, _ = make_jacket(G, P, shirt_torso, double=False)
    jacket_p, _ = make_jacket(G, P, shirt_torso, double=False, striped=True)
    items = [body, shirt, sleeves, jacket, jacket_s, jacket_p, make_tie(G, P, shirt_torso), make_trousers(G, P),
             make_shoes(G, P), make_hair_curly(G, P), make_glasses(G, P)]
    items += [make_face(G, n, rows) for n, rows in EMOTIONS.items()]
    objects = {}
    for it in items:
        objs = build_item(it, seg, col, seg_objs)
        key = it.slot + (f"_{it.variant}" if it.variant else "")
        for o in objs:
            o.hide_viewport = o.hide_render = key not in DEFAULT
        objects[key] = objs
    tint_materials(COLORS)
    root.location = location          # вся фигура переезжает вместе с частями
    return root, seg_objs, objects


def manifest(objects):
    segs = [{"name": n, "parent": p, "pivot_m": [round(c * V, 4) for c in piv]} for n, p, piv in SEGMENTS]
    items = [{"item": k, "objects": [o.name for o in objs], "default": k in DEFAULT,
              "tint": sorted({m.name.replace("Vox_Tint_", "") for o in objs for m in o.data.materials
                              if m.name.startswith("Vox_Tint_")})} for k, objs in objects.items()]
    return {"units": "метры, стопы на z = 0 (glTF: y = 0), лицом к -Y (glTF: +Z)", "voxel_m": V,
            "segments": segs, "items": items, "emotions": list(EMOTIONS), "default_colors": COLORS,
            "notes": "Рукава рубашки (shirt_sleeves) и рукава пиджака не носятся вместе: с пиджаком прячь shirt_sleeves."}


def main():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    col = bpy.data.collections.new("MaleBase")
    bpy.context.scene.collection.children.link(col)
    root, segs, objects = build(col)
    out = os.path.join(ASSETS, "export", "characters", "male_base")
    os.makedirs(out, exist_ok=True)
    for objs in objects.values():
        for o in objs:
            o.hide_viewport = False
    bpy.ops.object.select_all(action='DESELECT')
    root.select_set(True)
    for o in root.children_recursive:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, "male_base.glb"), export_format='GLB', use_selection=True,
                              export_yup=True, export_vertex_color='MATERIAL')
    with open(os.path.join(out, "male_base.json"), "w", encoding="utf-8") as f:
        json.dump(manifest(objects), f, ensure_ascii=False, indent=2)
    for k, objs in objects.items():
        for o in objs:
            o.hide_viewport = o.hide_render = k not in DEFAULT
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ASSETS, "blend", "characters", "male_base.blend"))
    print("OK male_base")


if __name__ == "__main__" and bpy.app.background:
    main()
