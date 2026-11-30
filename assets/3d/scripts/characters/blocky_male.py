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
COLORS = {"jacket": "#f2e4c4", "trousers": "#f2e4c4", "shirt": "#f4f1ea", "tie": "#141418",
          "hair": "#3a2618", "shoes": "#141416"}

# Ткань: шаги светотени маленькие — цвет вещи ровный, как на референсе (объём даёт свет сцены).
CLOTH = ["#8c8c8c", "#a2a2a2", "#b4b4b4", "#c4c4c4", "#d2d2d2", "#dedede", "#e8e8e8", "#f1f1f1", "#f8f8f8",
         "#ffffff"]
_TINTS = {}


def tint(key):
    if key not in _TINTS:
        pal = GRAYS if key == "hair" else CLOTH
        _TINTS[key] = Palette("Tint_" + key, pal, base=7 if pal is CLOTH else 6, roughness=0.75)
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
BUTTON_Z = 45                 # верхняя пуговица пиджака: отсюда вырез идёт вверх к воротнику
WAIST_Z = 36                  # линия пояса: выше — рубашка, ниже — брюки
WRIST_Z = 30                  # запястье
HEM_Z = 5                     # низ брюк (ниже — туфли)
FACE_Y = -9                   # передний слой лица


# Голова по рядам (как на референсе): (z, полуширина, перед y, зад y). Скулы шире всего, челюсть
# сужается ступеньками к круглому подбородку, макушка скруглена.
HEAD_ROWS = [
    (57, 5, -8, 3), (58, 7, -9, 4), (59, 8, -9, 5), (60, 8, -9, 6), (61, 9, -9, 7), (62, 9, -9, 8), (63, 9, -9, 8),
] + [(z, 9, -9, 9) for z in range(64, 77)] + [(77, 9, -8, 9), (78, 8, -8, 8), (79, 7, -7, 7)]

# Поза рук (в кубиках): плечо S, локоть E, запястье W. Правая (x < 0) держит карты у груди,
# левая опущена, кулак у бедра — как на референсе. Рука — «трубка» со скруглённым локтем.
ARMS = {
    "R": dict(S=(-15.0, 0.0, 53.0), E=(-15.0, 0.0, 38.5), W=(-15.0, -9.0, 38.5), hand_dir=(0.0, -0.25, 1.0)),
    "L": dict(S=(14.5, 0.0, 53.0), E=(15.0, -0.5, 41.5), W=(15.5, -1.5, 30.5)),
}
ARM_R = (2.7, 2.5)              # толщина (радиус) плеча и предплечья, кубики
HAND = (7.0, 5.0, 4.0)          # кисть: длина, ширина, толщина


def _cells(G):
    return G.X + 0.5, G.Y + 0.5, G.Z + 0.5


def seg_dist(G, a, b):
    """Расстояние от центров кубиков до отрезка a-b и параметр t (0 у a, 1 у b)."""
    X, Y, Z = _cells(G)
    a, b = np.array(a, float), np.array(b, float)
    d = b - a
    t = ((X - a[0]) * d[0] + (Y - a[1]) * d[1] + (Z - a[2]) * d[2]) / float(d @ d)
    tc = np.clip(t, 0, 1)
    dx, dy, dz = X - (a[0] + tc * d[0]), Y - (a[1] + tc * d[1]), Z - (a[2] + tc * d[2])
    return np.sqrt(dx * dx + dy * dy + dz * dz), t


def hand_frame(arm):
    E, W = np.array(arm["E"]), np.array(arm["W"])
    d = np.array(arm.get("hand_dir", W - E), float)
    d = d / np.linalg.norm(d)
    s = np.cross(d, [0, 0, 1.0])
    s = s / np.linalg.norm(s) if np.linalg.norm(s) > 1e-6 else np.array([1.0, 0, 0])
    n = np.cross(s, d)
    return W, d, s, n


def hand_mask(G, arm):
    X, Y, Z = _cells(G)
    W, d, s, n = hand_frame(arm)
    px, py, pz = X - W[0], Y - W[1], Z - W[2]
    a = px * d[0] + py * d[1] + pz * d[2]
    b = px * s[0] + py * s[1] + pz * s[2]
    c = px * n[0] + py * n[1] + pz * n[2]
    L, w, t = HAND
    fist = (a >= -0.5) & (a < L) & (np.abs(b) < w / 2) & (np.abs(c) < t / 2)
    fist &= ~((a >= L - 1.2) & (np.abs(b) >= w / 2 - 1) & (np.abs(c) >= t / 2 - 1))       # скруглённые костяшки
    thumb = (a >= 1) & (a < 5) & (np.abs(b) < 1.2) & (c >= t / 2 - 0.5) & (c < t / 2 + 1.2)
    return fist | thumb, a, c


def shoulder_cut(G, lift):
    """Скат плеча ступеньками: от шеи (|x| = 6) вниз к руке. lift — на сколько кубиков выше (слой одежды)."""
    return (G.AX >= 6) & (G.Z >= 54 + lift - np.floor(np.maximum(0, G.AX - 6) * 0.55)) & (G.Z < 60)


def hand_b(G, arm):
    """Координата поперёк кисти (b) — по ней рисуются пальцы."""
    X, Y, Z = _cells(G)
    W, d, s, n = hand_frame(arm)
    return None, (X - W[0]) * s[0] + (Y - W[1]) * s[1] + (Z - W[2]) * s[2]


def body_parts(G):
    p = {}
    head = G.empty()
    for z, hw, y0, y1 in HEAD_ROWS:
        row = (G.Z == z) & (G.AX < hw) & (G.Y >= y0) & (G.Y < y1)
        row &= ~((G.AX == hw - 1) & ((G.Y == y0) | (G.Y == y1 - 1)))                       # скруглённые рёбра
        head |= row
    head |= G.mbox(9, 10, -1, 2, 63, 70)                                                    # уши
    head |= G.mbox(10, 11, 0, 2, 64, 69)
    head |= G.box(-1, 1, -11, -9, 63, 68) & ~((G.Y == -11) & (G.Z >= 66))                  # нос
    p["head"] = head
    p["neck"] = G.box(-4, 4, -4, 3, 54, 60)
    torso = G.box(-10, 10, -5, 5, WAIST_Z, 55) | G.box(-10, 10, -6, 5, 44, 54)              # грудь чуть вперёд
    torso |= G.box(-11, 11, -5, 5, 50, 55)                                                 # плечи
    p["torso"] = torso & ~shoulder_cut(G, 0)
    p["pelvis"] = G.box(-9, 9, -5, 5, 28, WAIST_Z)
    p["upper"], p["fore"], p["hand"] = G.empty(), G.empty(), G.empty()
    p["fore_t"] = np.full(G.X.shape, 9.0)
    for side, arm in ARMS.items():
        sidem = (G.X < 0) if side == "R" else (G.X >= 0)
        du, _ = seg_dist(G, arm["S"], arm["E"])
        df, tf = seg_dist(G, arm["E"], arm["W"])
        hm, _, _ = hand_mask(G, arm)
        up = (du < ARM_R[0]) & sidem
        fo = (df < ARM_R[1]) & (tf <= 1.0) & ~up & sidem
        p["upper"] |= (up | (G.mbox(9, 14, -3, 3, 49, 55) & sidem)) & ~shoulder_cut(G, 0)
        p["fore"] |= fo
        p["hand"] |= hm & ~up & ~fo & sidem
        p["fore_t"] = np.where(sidem & (df < ARM_R[1] + 2.5), tf, p["fore_t"])
    p["thigh"] = G.mbox(2, 8, -3, 3, 16, 30)
    p["shin"] = G.mbox(2, 8, -3, 3, 5, 16)
    p["foot"] = G.mbox(2, 8, -8, 3, 0, 5)
    return p


# Части для анимации: (имя, родитель, шарнир в кубиках) — шарниры рук берутся из позы.
SEGMENTS = [
    ("pelvis", None, (0, 0, 32)),
    ("torso", "pelvis", (0, 0, WAIST_Z)),
    ("head", "torso", (0, 0, 57)),
    ("upperarm_R", "torso", ARMS["R"]["S"]), ("forearm_R", "upperarm_R", ARMS["R"]["E"]), ("hand_R", "forearm_R", ARMS["R"]["W"]),
    ("upperarm_L", "torso", ARMS["L"]["S"]), ("forearm_L", "upperarm_L", ARMS["L"]["E"]), ("hand_L", "forearm_L", ARMS["L"]["W"]),
    ("thigh_R", "pelvis", (-5, 0, 28)), ("shin_R", "thigh_R", (-5, 0, 16)), ("foot_R", "shin_R", (-5, 0, HEM_Z)),
    ("thigh_L", "pelvis", (5, 0, 28)), ("shin_L", "thigh_L", (5, 0, 16)), ("foot_L", "shin_L", (5, 0, HEM_Z)),
]


def segment_of(G, P=None):
    """Номер части для каждого кубика: руки — по близости к своим отрезкам, остальное — по высоте."""
    names = [s[0] for s in SEGMENTS]
    seg = np.full(G.X.shape, -1, dtype=int)
    left = G.X >= 0

    def put(mask, name):
        seg[mask & (seg < 0)] = names.index(name)
    core = dil(G.box(-11, 11, -6, 5, 24, 56), 2)                       # туловище с пиджаком
    put(G.Z >= 57, "head")
    for side, arm in ARMS.items():
        sm = (~left) if side == "R" else left
        du, _ = seg_dist(G, arm["S"], arm["E"])
        df, tf = seg_dist(G, arm["E"], arm["W"])
        hm, a, _ = hand_mask(G, arm)
        zone = sm & ~core & ((du < ARM_R[0] + 2.5) | (df < ARM_R[1] + 2.5) | dil(hm, 2))
        put(zone & dil(hm, 1) & ~((df < ARM_R[1] + 1.6) & (tf <= 0.98)), "hand_" + side)
        put(zone & (df <= du), "forearm_" + side)
        put(zone, "upperarm_" + side)
    put(G.Z >= WAIST_Z, "torso")
    put(G.Z >= 24, "pelvis")                                            # полы пиджака висят на тазе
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
    it.tint(P["head"] & (AX >= 7) & (Y > -6), -1)                       # бока головы в тени
    it.tint(P["head"] & (Z <= 58), -1)                                  # челюсть
    it.tint(P["head"] & (Z == 62) & (AX <= 1) & (Y <= -8), -1)          # тень под носом
    it.tint(P["head"] & (Y == -11), +1)                                 # кончик носа
    it.tint(P["head"] & (AX >= 9), -1)                                  # уши
    it.tint(P["neck"], -2)
    for side, arm in ARMS.items():                                      # пальцы: полоски поперёк кулака
        hm, a, c = hand_mask(G, arm)
        _, b = hand_b(G, arm)
        frontc = c <= -HAND[2] / 2 + 1.0                                # сторона пальцев
        it.tint(P["hand"] & hm & frontc & (a >= 2.5) & np.isin(np.floor(b + HAND[1] / 2), [1, 3]), -2)   # бороздки
        it.tint(P["hand"] & hm & (a >= HAND[0] - 1.5), -1)              # костяшки
        it.tint(P["hand"] & hm & (c >= HAND[2] / 2 - 0.5), +1)          # большой палец светлее
    return it


def make_shirt(G, P):
    torso_core = P["torso"] | (P["neck"] & (G.Z < 58)) | P["pelvis"]
    t = Item("shirt", "body", G)
    s = dil(torso_core) & (G.Z >= WAIST_Z) & (G.Z < 58) & ~(shoulder_cut(G, 1) & (G.AX >= 6))
    s &= ~(G.box(-1, 1, -12, -3, 55, 58))                               # ворот чуть расстёгнут под узлом
    vw = v_width(G.Z)
    panel = dil(s) & ~s & (G.Y <= -6) & (G.AX < vw) & (G.Z >= BUTTON_Z) & (G.Z < 56)   # в вырезе пиджака
    s = s | panel
    t.put(s, 1, tint("shirt"))
    t.tint(s & (G.Z >= 55), +1)                                         # воротник
    # Уголки воротника — поверх рубашки, по бокам от узла галстука (видны в вырезе пиджака).
    collar = dil(s) & ~s & (G.Y <= -6) & (((G.AX >= 2) & (G.AX < 4) & (G.Z >= 53) & (G.Z < 57))
                                        | ((G.AX == 2) & (G.Z == 52)))
    t.put(collar, 1, tint("shirt"))
    t.tint(collar & (G.Z >= 55), +1)
    t.tint(s & (G.AX == 0) & (G.Y <= -6) & (G.Z < 55), -1)              # планка
    sl = Item("shirt", "sleeves", G)
    sleeve = dil(P["upper"] | P["fore"]) & ~s & ~P["hand"] & ((P["fore_t"] < 1.0) | (P["fore_t"] > 8)) & ~shoulder_cut(G, 1)
    sl.put(sleeve, 1, tint("shirt"))
    sl.tint(sleeve & (P["fore_t"] >= 0.88), -1)                          # манжета
    return t, sl, s


def v_width(Z):
    return 1 + np.clip(Z - BUTTON_Z, 0, None) * 0.62


def make_jacket(G, P, shirt_torso, double=True, striped=False):
    j = Item("jacket", ("double" if double else "single") + ("_stripe" if striped else ""), G)
    Z, AX, Y, X = G.Z, G.AX, G.Y, G.X
    core = P["torso"] | P["pelvis"] | G.box(-9, 9, -5, 5, 26, 28) | (P["neck"] & (Z < 56))   # полы до бёдер
    body = dil(core, 2) & (Z >= 26) & (Z < 56) & ~shoulder_cut(G, 2)
    body |= dil(P["neck"], 2) & (Y >= 0) & (Z >= 54) & (Z < 58)                   # воротник сзади
    vw = v_width(Z)
    opening = (Y <= -6) & (AX < vw) & (Z >= BUTTON_Z)
    body &= ~opening
    lapel = dil(body) & ~body & ~dil(shirt_torso, 0) & (Y <= -6) & (AX >= vw) & (AX < vw + 4) & (Z >= BUTTON_Z) & (Z < 56)
    lapel &= ~((Z >= 52) & (Z < 54) & (AX >= vw + 1.5))                           # вырез на лацкане
    body |= lapel
    ft = P["fore_t"]
    arm_d = dil(P["upper"] | P["fore"]) & ~body & ~P["hand"] & ~shoulder_cut(G, 2)
    sleeve = arm_d & ((ft < 0.86) | (ft > 8))
    cuff = arm_d & (ft >= 0.86) & (ft < 1.0)                                         # манжета рубашки из-под рукава
    j.put(body | sleeve, 1, tint("jacket"))
    j.put(cuff, 2, tint("shirt"))
    m = j.mat == 1
    j.tint(m & lapel, +1)
    j.tint(m & lapel & (AX < vw + 1), +1)                                         # край лацкана у выреза светлее
    edge = m & ~lapel & dil(lapel) & ~dil(shirt_torso) & (Y <= -6)
    j.tint(edge, -3)                                                              # тёмная кромка вокруг лацкана
    j.tint(m & (Z <= 26), -1)                                                     # низ полы
    j.tint(m & sleeve & (ft >= 0.76), -1)
    j.tint(m & (Z == 34) & (AX >= 4) & (AX < 10) & (Y <= -6), -2)                 # клапаны карманов
    j.tint(m & (Z == 33) & (AX >= 4) & (AX < 10) & (Y <= -6), -1)
    j.tint(m & (Z == 47) & (X >= 4) & (X < 9) & (Y <= -6), -1)                    # нагрудный карман
    j.tint(m & sleeve & (np.abs(ft) < 0.12), -1)                                  # складка на локте
    if striped:
        j.tint(m & (G.X % 3 == 0) & ~lapel, +2)
    j.tint(m & ~lapel & (G.Y <= -6) & np.isin(G.AX, [6]) & (Z < BUTTON_Z) & (Z >= 30), -1)   # складка от пуговиц
    j.tint(m & sleeve & np.isin(G.Z, [36, 37]) & (G.Y <= -3), -1)                    # складки на рукаве
    f = front(j.mat > 0)
    if double:
        for x in (-4, 3):
            for z in (36, 41):
                j.put(f & (X == x) & (Z == z), 3, BUTTON)
        j.tint(m & f & (X == 1) & (Z < BUTTON_Z) & (Z >= 26), -2)                 # край запаха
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
    layer = dil(shirt_torso) & ~shirt_torso & (G.Y <= -7)
    width = np.ones_like(Z)
    blade = layer & (AX < width) & (Z >= BUTTON_Z - 1) & (Z < 54)
    knot = layer & (AX < 2) & (Z >= 54) & (Z < 57)
    t.put(blade | knot, 1, tint("tie"))
    t.tint(knot, +1)
    t.tint(blade & (Z == 53), -2)
    t.tint(blade & (X == 0) & (Z < 51), -1)                                       # складка по середине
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
    """Кудри как на референсе: пышная шапка выше и шире головы, из «клубков» 2×2×2 — неровный край,
    тёмные ямки между завитками; по бокам — до очков, надо лбом — неровная чёлка."""
    t = Item("hair", "curly", G)
    rng = np.random.default_rng(SEED + 5)
    H = P["head"]
    Z, Y, AX, X = G.Z, G.Y, G.AX, G.X
    # Линия роста: надо лбом (лоб — 4 ряда над бровями), на висках до очков, сзади — до шеи.
    line = np.where(Y <= -7, 75, np.where(Y >= 3, 60, np.where(Y >= -2, 69, 71)))
    vol = (dil(H, 3) & (Z >= 74)) | (dil(H, 3) & (Z >= line) & (Y > -8))
    vol |= G.box(-12, 12, -9, 12, 77, 88) & (((X + 0.5) / 11.5) ** 2 + ((Y - 1.0) / 10.8) ** 2 + ((Z - 77) / 10.5) ** 2 < 1)
    vol &= ~H
    blk = rng.random((NX // 2 + 2, NY // 2 + 2, NZ // 2 + 2))
    bi, bj, bk = (G.X + 30) // 2 % blk.shape[0], (G.Y + 20) // 2 % blk.shape[1], G.Z // 2 % blk.shape[2]
    w = blk[bi, bj, bk]
    edge = vol & ~dil(H, 3)
    hair = vol & ~(edge & (w < 0.42))
    bump = dil(hair) & ~hair & ~H & (Z >= 72) & (w > 0.74) & (Y > -12)
    hair |= bump
    fringe = dil(hair) & ~H & (Y <= -10) & (Z >= 74) & (Z < 76) & (w > 0.45) & (AX < 9)
    hair |= fringe
    hair &= ~((Y <= -10) & (Z < 74))
    t.put(hair, 1, tint("hair"))
    parity = ((G.X // 2 + G.Y // 2 + G.Z // 2) % 2 == 0)
    t.tint(hair & parity & ~dil(H, 1), -1)                                          # ямки между клубками
    t.tint(hair & (w > 0.8), +1)
    t.tint(hair & (Z >= 82), +1)
    t.tint(hair & (Z < 70), -1)
    t.tint(hair & ~parity & (Z >= 76) & ~dil(H, 2), +1)                             # верхушки завитков
    return t


def make_glasses(G, P):
    t = Item("glasses", "sunglasses", G)
    Z, X, Y, AX = G.Z, G.X, G.Y, G.AX
    ly = FACE_Y - 1
    lens = (Y == ly) & (AX >= 1) & (AX < 9) & (Z >= 64) & (Z < 69) & ~((AX >= 7) & (Z == 64))
    rim = lens & ((Z == 68) | (AX == 8) | (AX == 1))
    bridge = (Y == ly) & (AX < 1) & (Z >= 67) & (Z < 69)
    temple = (AX == 9) & (Z == 68) & (Y >= ly) & (Y < -1)
    t.put(lens, 1, LENS)
    t.put(rim | bridge | temple, 2, FRAME)
    t.tint(lens & (((X + Z) % 5) == 0) & (Z >= 66), +3)                          # блик
    return t


# ---------------------------------------------------------------------------
# Эмоции — пиксельные рисунки лица. Колонки: x = -8 … 7, строки сверху вниз: z = 73 … 61.
#   B бровь, L веко/ресница, W белок, P зрачок, M губы, R рот внутри, T зубы.
# Нос (x -1…0, z 64…68) — объёмный и в рисунок не входит.
# ---------------------------------------------------------------------------
FACE_TOP = 71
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
    seg = segment_of(G, P)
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
