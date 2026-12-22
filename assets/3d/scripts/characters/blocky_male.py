"""Мужской персонаж — КУБИЧЕСКИЙ стиль по референсу Тима (кремовый двубортный костюм, очки, кудри).

Всё задано в КУБИКАХ (1 кубик = 2 см), как рисует воксель-художник. Ось x — вправо (x > 0 — ЛЕВАЯ сторона
персонажа), y — вглубь (лицо на -y), z — вверх, стопы на z = 0. Размеры лица сняты с референса по сетке:
ширина лица 18 кубиков; подбородок z 56, ямка 58, рот 61, нос 63…68, линзы очков 66…69, планка 70…71,
брови 72…73, линия волос 75.

ГАРДЕРОБ. Каждая вещь — отдельный объект: тело, рубашка (туловище / рукава), пиджак, галстук, брюки, туфли,
причёска, очки. Одежда серая (светотень), цвет — материал Tint_* (в игре material.color = цвет из гардероба).

ПИДЖАК — три слоя, как на референсе:
  1-й слой — «стена» пиджака;
  2-й слой (на кубик выше) — левый лацкан, левая пола запаха… точнее: вся правая пола двубортного запаха,
           левый карман и левая верхняя пуговица, воротник рубашки и галстук в вырезе;
  3-й слой (ещё на кубик) — правый лацкан, пуговицы на запахе, правый карман, нагрудный карман и платок,
           узел галстука.

КИСТИ — отдельная модель по референсу: ладонь, 4 пальца (каждый — своя часть с шарниром на костяшке)
и большой палец. Пальцы можно сгибать, чтобы держать карты.

АНИМАЦИЯ. Жёсткие части с шарнирами: таз → туловище → голова, плечо → предплечье → кисть → пальцы,
бедро → голень → стопа. Каждая часть — пустышка, все куски вещей висят на ней.

ЭМОЦИИ. Брови, глаза, рот — плоские слои перед лицом: neutral, smile, laugh, angry, sad, surprised,
smirk, unimpressed. Игра показывает один.

  blender --background --python assets/3d/scripts/characters/blocky_male.py

ВНИМАНИЕ: в игре стоит сглаженная версия — голова, костюм, рубашка, галстук, брюки и туфли из
male_smooth.py (он подменяет сетки в готовом male_base.glb, клипы сохраняются). Этот файл пишет в тот же
male_base.glb без клипов: после него модель нужно собирать заново. male_base.blend — прежний вид.
"""
import json
import os
import sys

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), "environment"))

from voxel import Grid, Palette  # noqa: E402

V = 0.02                      # размер кубика, м
NX, NY, NZ = 52, 40, 92       # сетка в кубиках (x и y — чётные: границы кубиков на целых числах)
SEED = 7

# ---------------------------------------------------------------------------
# Палитры (цвета сняты с референса)
# ---------------------------------------------------------------------------
GRAYS = ["#3c3c3c", "#545454", "#6c6c6c", "#858585", "#9e9e9e", "#b8b8b8", "#d2d2d2", "#ebebeb", "#ffffff"]
SKIN = Palette("BlockSkin", ["#5c2c12", "#783a18", "#94491f", "#ae5c2a", "#c47038", "#cc8048", "#d8925a",
                             "#e4a670", "#eebc8a"], base=5, roughness=0.75)
BROW = Palette("BlockBrow", ["#1a0c06", "#2a160c", "#3a2214", "#4a2e1c"], base=1, roughness=0.9)
EYE_W = Palette("BlockEyeWhite", ["#cfc4b4", "#eae2d4", "#f8f4ec"], base=1, roughness=0.5)
PUPIL = Palette("BlockPupil", ["#120a08", "#22140e", "#341f14"], base=1, roughness=0.4)
LID = Palette("BlockLid", ["#3a1a0c", "#4e2614", "#62321c"], base=1, roughness=0.8)
MOUTH = Palette("BlockMouth", ["#6a2a14", "#86381c", "#9a4424"], base=1, roughness=0.7)
MOUTH_IN = Palette("BlockMouthIn", ["#5a0e0e", "#7a1616", "#9a2020"], base=1, roughness=0.6)
TEETH = Palette("BlockTeeth", ["#d8d0c4", "#f0ece4", "#ffffff"], base=1, roughness=0.4)
DIMPLE = Palette("BlockDimple", ["#94491f", "#ae5c2a", "#c06a34"], base=1, roughness=0.75)
SOLE = Palette("BlockSole", ["#0a0a0c", "#141416", "#1e1e22"], base=1, roughness=0.8)
BUTTON = Palette("BlockButton", ["#6a5236", "#86693f", "#a2834e", "#bc9c62"], base=1, roughness=0.35)
LENS = Palette("BlockLens", ["#040406", "#0c0c10", "#16161c", "#2a2a34", "#6a6a78", "#9a9aa8"], base=1,
               roughness=0.05, metallic=0.4)
FRAME = Palette("BlockFrame", ["#020203", "#08080a", "#121216"], base=1, roughness=0.3)
SQUARE = Palette("BlockSquare", ["#c8c4bc", "#e4e0d8", "#f6f4ee", "#ffffff"], base=2, roughness=0.6)

COLORS = {"jacket": "#ead2a6", "trousers": "#ead2a6", "shirt": "#f4f1ea", "tie": "#121214",
          "hair": "#2a1c12", "shoes": "#221811"}

# Ткань: шаги светотени маленькие — цвет вещи ровный (объём даёт свет сцены).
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
        self.X = np.floor(g.X / V + 1e-6).astype(int)     # кубик x занимает [x, x+1)
        self.Y = np.floor(g.Y / V + 1e-6).astype(int)
        self.Z = np.floor(g.Z / V + 1e-6).astype(int)
        self.AX = np.where(self.X >= 0, self.X, -self.X - 1)   # зеркальный номер: x и -x-1 — пара

    def box(self, x0, x1, y0, y1, z0, z1):
        return (self.X >= x0) & (self.X < x1) & (self.Y >= y0) & (self.Y < y1) & (self.Z >= z0) & (self.Z < z1)

    def mbox(self, x0, x1, y0, y1, z0, z1):
        """Пара зеркальных прямоугольников: x0..x1 — с левой стороны (x > 0)."""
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


def dilbox(m, n=1):
    """Нарастить маску как коробку (по x, потом y, потом z): углы не срезаются."""
    for _ in range(n):
        for ax in range(3):
            r = m.copy()
            sl = [slice(None)] * 3
            a, b = list(sl), list(sl)
            a[ax], b[ax] = slice(1, None), slice(None, -1)
            r[tuple(a)] |= m[tuple(b)]
            r[tuple(b)] |= m[tuple(a)]
            m = r
    return m


def front(m):
    """Кубики маски, у которых спереди (-y) пусто."""
    pad = np.pad(m, ((0, 0), (1, 0), (0, 0)))
    return m & ~pad[:, :-1, :]


# ---------------------------------------------------------------------------
# ТЕЛО (в кубиках)
# ---------------------------------------------------------------------------
BUTTON_Z = 44                 # точка, где сходятся лацканы (низ выреза)
WAIST_Z = 36                  # линия пояса: выше — рубашка, ниже — брюки
HEM_Z = 5                     # низ брюк (ниже — туфли)
FACE_Y = -9                   # передний слой лица

# Голова по рядам: (z, полуширина, перед y, зад y). Передние рёбра скруглены в 2 ступеньки,
# челюсть сужается ступеньками к подбородку.
HEAD_ROWS = [(56, 6, -8, 3), (57, 7, -9, 4), (58, 8, -9, 5), (59, 9, -9, 6), (60, 9, -9, 7), (61, 9, -9, 8)] \
    + [(z, 9, -9, 9) for z in range(62, 77)] + [(77, 9, -9, 9), (78, 8, -8, 8), (79, 7, -7, 7)]

# Поза рук: плечо S, локоть E, запястье W (целые — кисть встаёт ровно по кубикам).
# ИСХОДНАЯ ПОЗА РОВНАЯ: обе руки прямо вниз вдоль тела, ладони к бёдрам, пальцы вниз. Правая рука —
# точное зеркало левой (кубик x ↔ −x−1). Все движения (держать карты, тасовать, раздавать) задаются
# анимациями от этой позы, а не «вылеплены» в модели.
ARMS = {
    "L": dict(S=(16.0, 0.0, 52.0), E=(16.0, -0.5, 41.5), W=(15, -1, 31), up=False, palm_in=True,
              upper=(13, 19, -3, 3, 42, 53), fore=(13, 19, -3, 2, 31, 43), cuff=("z", 31, 33)),
    "R": dict(S=(-16.0, 0.0, 52.0), E=(-16.0, -0.5, 41.5), W=(-16, -1, 31), up=False, palm_in=True,
              upper=(-19, -13, -3, 3, 42, 53), fore=(-19, -13, -3, 2, 31, 43), cuff=("z", 31, 33)),
}


def mirror(m):
    """Зеркало маски по x: кубик x ↔ −x−1 (сетка симметрична)."""
    return np.flip(m, 0)
ARM_R = (3.0, 2.8)            # радиус плеча и предплечья, кубики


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


# ---------------------------------------------------------------------------
# КИСТЬ — отдельная модель по референсу (в своих координатах, потом ставится к запястью).
#   lx — поперёк кисти (−4…4), ly — толщина (тыльная сторона на −y, к зрителю), lz — от запястья к пальцам.
#   Ладонь 8×4×5; 4 пальца по 2 кубика: идут вверх по тыльной стороне и загибаются к ладони (кулак);
#   большой палец — с внутренней стороны (к телу), поперёк пальцев.
# ---------------------------------------------------------------------------
FINGERS = [(-4, -2), (-2, 0), (0, 2), (2, 4)]            # по lx: мизинец … указательный (большой — у +lx)
KNUCKLE_Z = 5


def hand_local(G, arm, side):
    """Локальные координаты кисти для каждого кубика сетки (кисть ровно по кубикам)."""
    Wx, Wy, Wz = arm["W"]
    inner = 1 if side == "R" else -1          # большой палец — к телу
    lz = G.Z - Wz if arm["up"] else Wz - 1 - G.Z
    if arm.get("palm_in"):                    # ладонью к бедру: пальцы к телу, большой палец вперёд
        lx = -(G.Y - Wy) - 1
        ly = (G.X - Wx) * (-inner) - 1 if inner < 0 else (G.X - Wx)
        return lx, ly, lz
    lx = (G.X - Wx) * inner
    ly = G.Y - Wy
    return lx, ly, lz


# ---------------------------------------------------------------------------
# КИСТЬ (новая, в мировых кубиках левой руки; правая — зеркало). Рука висит вниз:
#   ладонь смотрит ВНУТРЬ, к бедру (−x), тыльная сторона — наружу (+x); пальцы вниз.
#   Ладонь: x 14…17 (4), y −5…2 (8), z 27…30 (4). Пальцы по 2 кубика в ширину (по y), спереди назад:
#   указательный (finger4, y −5…−4), средний (finger3), безымянный (finger2), мизинец (finger1, y 1…2).
#   Палец: x 15…16, z 23…26; верхний ряд z 26 — «сустав» внутри края ладони: палец вращается вокруг
#   его середины, поэтому при сгибе не отрывается от ладони (как у лего). Кончик (z 23) чуть загнут к ладони.
#   Большой палец — на ладонной стороне спереди: x 12…13, y −5…−4, z 26…29, вращается у основания.
#   Бороздки между пальцами — на тыльной стороне (x 16) и на ладони (x 15) — тёмные полосы по краю пальца.
# ---------------------------------------------------------------------------
HAND_FINGERS = {"finger4": (-5, -3), "finger3": (-3, -1), "finger2": (-1, 1), "finger1": (1, 3)}


def hand_parts_left(G):
    X, Y, Z = G.X, G.Y, G.Z
    box = lambda x0, x1, y0, y1, z0, z1: (X >= x0) & (X < x1) & (Y >= y0) & (Y < y1) & (Z >= z0) & (Z < z1)
    parts = {"palm": box(14, 18, -5, 3, 27, 31)}
    for name, (y0, y1) in HAND_FINGERS.items():
        f = box(15, 17, y0, y1, 24, 29)          # фаланга и «корень» (z 27–28) внутри ладони: при сгибе нет щели
        f |= box(14, 16, y0, y1, 23, 24)         # кончик загнут к ладони
        parts[name] = f
    parts["thumb"] = box(12, 14, -5, -3, 26, 30)
    return parts


def hand_parts(G, arm, side):
    if side == "R":
        parts = hand_parts_left(G)
        return {k: mirror(m) for k, m in parts.items()}, None
    return hand_parts_left(G), None


def hand_pivot(arm, side, part):
    """Шарнир части кисти в мировых кубиках (середина сустава — палец вращается вокруг неё)."""
    if side == "R":
        x, y, z = hand_pivot(ARMS["L"], "L", part)
        return (-x, y, z)
    if part in HAND_FINGERS:
        y0, y1 = HAND_FINGERS[part]
        return (16.0, (y0 + y1) / 2, 27.0)
    if part == "thumb":
        return (13.0, -4.0, 29.5)
    Wx, Wy, Wz = arm["W"]
    inner = 1 if side == "R" else -1
    sz = 1 if arm["up"] else -1
    if part.startswith("finger"):
        x0, x1 = FINGERS[int(part[-1]) - 1]
        lx, ly, lz = (x0 + x1) / 2, -1.0, KNUCKLE_Z
    else:                                     # большой палец
        lx, ly, lz = 4.0, -1.0, 1.0
    wz = Wz + lz if arm["up"] else Wz - lz
    if arm.get("palm_in"):
        return (Wx - ly - 0.5 if inner < 0 else Wx + ly, Wy - lx - 0.5, wz)
    return (Wx + lx * inner, Wy + ly, wz)


# ---------------------------------------------------------------------------
SHOULDER_TOP = {6: 56, 7: 56, 8: 56, 9: 56, 10: 56, 11: 56, 12: 56, 13: 56, 14: 56, 15: 56, 16: 56, 17: 55,
                18: 54, 19: 53}


def shoulder_cut(G, lift):
    """Линия плеч по столбцам: lift = 2 — пиджак, 1 — рубашка, 0 — тело."""
    top = np.full(G.Z.shape, 99)
    for ax, z in SHOULDER_TOP.items():
        top = np.where(G.AX == ax, z, top)
    top = np.where(G.AX > 19, 52, top)
    return (G.AX >= 6) & (G.Z >= top - 2 + lift) & (G.Z < 62)


def body_parts(G):
    p = {}
    head = G.empty()
    for z, hw, y0, y1 in HEAD_ROWS:
        row = (G.Z == z) & (G.AX < hw) & (G.Y >= y0) & (G.Y < y1)
        row &= ~((G.Y == y0) & (G.AX >= hw - 1))                  # рёбра — одна ступенька
        row &= ~((G.Y == y1 - 1) & (G.AX >= hw - 1))
        head |= row
    head |= G.mbox(9, 10, -2, 2, 63, 69) & ~(G.mbox(9, 10, -2, -1, 63, 64) | G.mbox(9, 10, -2, -1, 68, 69))   # уши
    head |= G.mbox(10, 11, -1, 1, 64, 68)
    # Нос — три ступеньки по 2 ряда: кончик (выступает на 2), середина и переносица (на 1).
    head |= G.box(-1, 1, -10, -9, 64, 70)
    head |= G.box(-1, 1, -11, -10, 64, 66)
    p["head"] = head
    p["neck"] = G.box(-4, 4, -4, 3, 52, 58)
    torso = G.box(-10, 10, -5, 5, WAIST_Z, 54)
    torso |= G.box(-12, 12, -5, 5, 49, 54)
    p["torso"] = torso & ~shoulder_cut(G, 0)
    p["pelvis"] = G.box(-9, 9, -5, 5, 28, WAIST_Z)
    p["upper"], p["fore"], p["cuff_zone"] = G.empty(), G.empty(), G.empty()
    p["fore_t"] = np.full(G.X.shape, 9.0)
    p["hands"] = {}
    for side, arm in ARMS.items():
        hp, _ = hand_parts(G, arm, side)
        hand_all = np.zeros(G.X.shape, dtype=bool)
        for m in hp.values():
            hand_all |= m
        p["upper"] |= G.box(*arm["upper"]) & ~hand_all
        p["fore"] |= G.box(*arm["fore"]) & ~hand_all
        ax, c0, c1 = arm["cuff"]
        coord = G.Y if ax == "y" else G.Z
        sidem = (G.X < 0) if side == "R" else (G.X >= 0)
        p["cuff_zone"] |= sidem & (coord >= c0) & (coord < c1)
        p["hands"][side] = hp
    p["hand"] = G.empty()
    for hp in p["hands"].values():
        for m in hp.values():
            p["hand"] |= m
    p["thigh"] = G.mbox(2, 8, -3, 3, 16, 30)
    p["shin"] = G.mbox(2, 8, -3, 3, 5, 16)
    p["foot"] = G.mbox(2, 8, -8, 3, 0, 5)
    return p


HAND_PARTS = ["palm", "finger1", "finger2", "finger3", "finger4", "thumb"]


def segments():
    segs = [
        ("pelvis", None, (0, 0, 32)),
        ("torso", "pelvis", (0, 0, WAIST_Z)),
        ("head", "torso", (0, 0, 56)),
    ]
    for side, arm in ARMS.items():
        W = arm["W"]
        segs += [(f"upperarm_{side}", "torso", arm["S"]), (f"forearm_{side}", f"upperarm_{side}", arm["E"]),
                 # Запястье — ровно на стыке ладони и манжеты (верх ладони, её середина): кисть вращается
                 # вокруг него и не отходит от рукава.
                 (f"hand_{side}", f"forearm_{side}", (16.0 if side == "L" else -16.0, -1.0, 31.0))]
        for part in HAND_PARTS[1:]:
            segs.append((f"{part}_{side}", f"hand_{side}", hand_pivot(arm, side, part)))
    for side, sx in (("R", -5), ("L", 5)):
        segs += [(f"thigh_{side}", "pelvis", (sx, 0, 28)), (f"shin_{side}", f"thigh_{side}", (sx, 0, 16)),
                 (f"foot_{side}", f"shin_{side}", (sx, 0, HEM_Z))]
    return segs


SEGMENTS = segments()


def segment_of(G, P):
    """Номер части для каждого кубика: кисти — по своим маскам, руки — по близости к отрезкам, остальное — по высоте."""
    names = [s[0] for s in SEGMENTS]
    seg = np.full(G.X.shape, -1, dtype=int)
    left = G.X >= 0

    def put(mask, name):
        seg[mask & (seg < 0)] = names.index(name)
    for side, hp in P["hands"].items():
        for part, m in hp.items():
            put(m, ("hand" if part == "palm" else part) + "_" + side)
    # Сама рука (кубики тела руки) — всегда рука, даже вплотную к туловищу: иначе внутренняя сторона
    # опущенной руки считалась туловищем, и к ней «прилипали» манжеты и куски рукава.
    for side, arm in ARMS.items():
        sm = (~left) if side == "R" else left
        du, _ = seg_dist(G, arm["S"], arm["E"])
        df, _ = seg_dist(G, arm["E"], arm["W"])
        armb = (P["upper"] | P["fore"]) & sm
        put(armb & (df <= du), "forearm_" + side)
        put(armb, "upperarm_" + side)
    core = dil(G.box(-12, 12, -6, 5, 24, 54), 2) & ~((G.AX >= 14) & (G.Z < 52))
    put(G.Z >= 56, "head")
    for side, arm in ARMS.items():
        sm = (~left) if side == "R" else left
        du, _ = seg_dist(G, arm["S"], arm["E"])
        df, tf = seg_dist(G, arm["E"], arm["W"])
        zone = sm & ~core & ((du < ARM_R[0] + 2.5) | (df < ARM_R[1] + 2.5))
        put(zone & (df <= du), "forearm_" + side)
        put(zone, "upperarm_" + side)
    put(G.Z >= WAIST_Z, "torso")
    put(G.Z >= 24, "pelvis")
    for side, sm in (("L", left), ("R", ~left)):
        put(sm & (G.Z >= 16), "thigh_" + side)
        put(sm & (G.Z >= HEM_Z), "shin_" + side)
        put(sm, "foot_" + side)
    return seg


# ---------------------------------------------------------------------------
# Вещи
# ---------------------------------------------------------------------------
class Item:
    def __init__(self, slot, variant, G):
        self.slot, self.variant = slot, variant
        self.G = G
        self.mat = np.zeros(G.X.shape, dtype=np.int16)
        self.shade = np.zeros(G.X.shape, dtype=np.int16)
        self.pals = {}
        self.face_offset = 0.0
        # Какие кубики вещи — рукав (идут за рукой); остальное идёт за туловищем или ногами.
        self.arm_mask = np.zeros(G.X.shape, dtype=bool)

    def put(self, mask, idx, pal):
        self.mat[mask] = idx
        self.pals[idx] = pal

    def tint(self, mask, d):
        self.shade[mask & (self.mat > 0)] += d

    @property
    def name(self):
        return f"M_{self.slot}" + (f"_{self.variant}" if self.variant else "")


def make_body(G, P):
    it = Item("body", "", G)
    skin = P["head"] | P["neck"] | P["torso"] | P["pelvis"] | P["upper"] | P["fore"] | P["hand"] | P["thigh"] \
        | P["shin"] | P["foot"]
    it.put(skin, 1, SKIN)
    Z, AX, Y, X = G.Z, G.AX, G.Y, G.X
    H = P["head"]
    it.tint(H & (AX >= 8) & (Y > -8), -1)                              # бок головы — одна грань
    it.tint(H & (Z <= 57), -1)                                         # низ челюсти
    it.tint(H & (Z == 63) & (AX <= 1) & (Y <= -8), -1)                 # тень под носом
    it.tint(H & (Y == -11), +1)                                        # кончик носа
    it.tint(H & (Y <= -10) & (X == -1), -1)                            # бок носа в тени
    it.tint(H & (AX >= 9) & (Y >= -2) & (Y < 2) & (Z >= 63) & (Z < 69), -1)   # уши
    it.tint(H & (AX == 10), -1)
    it.tint(P["neck"], -2)
    # Кисти: бороздки между пальцами — по заднему краю каждого пальца (кроме мизинца), с тыльной
    # стороны и с ладони; ряд костяшек на тыльной стороне чуть темнее; большой палец светлее.
    for side, hp in P["hands"].items():
        flip = (lambda m: mirror(m)) if side == "R" else (lambda m: m)
        Yl = Y
        for name, (y0, y1) in HAND_FINGERS.items():
            f = hp[name]
            if name != "finger1":
                it.tint(f & flip((Yl == y1 - 1)), -2)                  # бороздка у соседнего пальца
            it.tint(f & flip(Z == 23), -1)                             # загнутый кончик в тени
        it.tint(hp["palm"] & flip((X == 17) & (Z == 27)), -1)          # костяшки
        it.tint(hp["thumb"], +1)
    return it


def v_width(Z):
    """Полуширина выреза пиджака на высоте Z."""
    return 1 + np.clip(Z - BUTTON_Z, 0, None) * 0.64


def make_shirt(G, P):
    torso_core = P["torso"] | (P["neck"] & (G.Z < 56)) | P["pelvis"]
    t = Item("shirt", "body", G)
    s = dil(torso_core) & (G.Z >= WAIST_Z) & (G.Z < 53) & ~(shoulder_cut(G, 1) & (G.AX >= 6))
    s |= G.box(-6, 6, -7, 5, 52, 56) & ~G.box(-5, 5, -6, 4, 52, 56) | G.box(-5, 5, -6, 4, 52, 56)   # ворот-полоса
    vw = v_width(G.Z)
    panel = dil(s) & ~s & (G.Y <= -6) & (G.AX < vw) & (G.Z >= BUTTON_Z) & (G.Z < 54)   # вровень с пиджаком
    s = s | panel
    t.put(s, 1, tint("shirt"))
    t.tint(s & (G.Z >= 54), +1)                                        # воротник
    t.tint(s & (G.AX == 0) & (G.Y <= -6) & (G.Z < 52), -1)             # планка
    sl = Item("shirt", "sleeves", G)
    sleeve = dil(P["upper"] | P["fore"]) & ~s & ~P["hand"] & ~shoulder_cut(G, 1)
    sl.put(sleeve, 1, tint("shirt"))
    sl.arm_mask = sleeve
    sl.tint(sleeve & P["cuff_zone"], -1)
    return t, sl, s


def make_shirt_open(G, P):
    """Рубашка без пиджака (персонаж из Tripo): ворот расстёгнут — вырез до груди, уголки воротника лежат
    по краям выреза; рукава закатаны чуть ниже локтя (валик), ниже — голое предплечье."""
    torso_core = P["torso"] | (P["neck"] & (G.Z < 56)) | P["pelvis"]
    Z, AX, Y, X = G.Z, G.AX, G.Y, G.X
    t = Item("shirt", "open", G)
    # Без пиджака рубашка закрывает и верх плеч (у рубашки под пиджаком верх плеч — под пиджаком).
    s = dil(torso_core) & (Z >= WAIST_Z) & (Z < 56) & ~(shoulder_cut(G, 1) & (AX >= 6))
    s |= G.box(-6, 6, -7, 5, 52, 56) & ~G.box(-5, 5, -6, 4, 52, 56) | G.box(-5, 5, -6, 4, 52, 56)   # ворот-полоса
    vw = 1 + np.clip(Z - 47, 0, None) * 0.4
    opening = (Y <= -5) & (AX < vw) & (Z >= 47)
    s &= ~(opening | ((Y <= -6) & (AX < 4) & (Z >= 52)))                      # спереди ворот не сходится
    s &= ~P["neck"]
    t.put(s, 1, tint("shirt"))
    t.tint(s & (Z >= 54), +1)                                               # ворот сзади светлее
    t.tint(s & (X == -1) & (Y <= -6) & (Z < 46), -1)                        # планка
    for z in (43, 39):
        t.tint(s & (X == 0) & (Y <= -6) & (Z == z), +1)                     # пуговицы
    # Уголки воротника — 2-й слой вдоль краёв выреза, лежат на груди.
    o = dil(s) & ~s & (Y <= -7) & ~P["neck"]
    collar = o & (Z >= 49) & (Z < 56) & (AX >= np.floor(vw)) & (AX < np.floor(vw) + 3) & (AX < 8)
    t.put(collar, 1, tint("shirt"))
    t.tint(collar, +1)
    t.tint(collar & (AX >= np.floor(vw) + 2), -1)                           # наружный край уголка
    # Рукава до валика; валик — на кубик толще, три ряда.
    sl = Item("shirt", "rolled", G)
    arm = P["upper"] | P["fore"]
    sleeve = dil(arm) & ~s & ~P["hand"] & ~shoulder_cut(G, 1) & (Z >= 40)
    roll = dilbox(dil(arm)) & ~arm & ~P["hand"] & (Z >= 37) & (Z < 40) & (AX >= 11)
    sl.put(sleeve | roll, 1, tint("shirt"))
    sl.arm_mask = sleeve | roll
    sl.tint(roll, +1)
    sl.tint(roll & (Z == 37), -1)                                            # нижний край валика в тени
    sl.tint(sleeve & (Z == 40), -1)                                          # тень над валиком
    return t, sl, s


WATCH_BAND = Palette("BlockWatchBand", ["#4a4a50", "#62626a", "#7c7c84", "#96969e"], base=2, roughness=0.35)
WATCH_FACE = Palette("BlockWatchFace", ["#9a9aa2", "#c4c4ca", "#e2e2e6", "#f4f4f6"], base=2, roughness=0.25)


def make_watch(G, P):
    """Часы на левом запястье (как у персонажа из Tripo): браслет в 2 ряда и квадратный циферблат снаружи."""
    t = Item("watch", "", G)
    fore_l = P["fore"] & (G.X >= 0)
    band = dil(fore_l) & ~fore_l & ~P["hand"] & (G.Z >= 32) & (G.Z < 34)
    face = (G.X == 20) & (G.Y >= -2) & (G.Y < 2) & (G.Z >= 31) & (G.Z < 35)   # на кубик над браслетом
    t.put(band, 1, WATCH_BAND)
    t.put(face, 2, WATCH_FACE)
    t.tint(face & ((G.Y == -2) | (G.Y == 1) | (G.Z == 31) | (G.Z == 34)), -1)   # ободок темнее
    return t


def make_jacket(G, P, shirt_torso, double=True, striped=False):
    """Пиджак в три слоя (см. описание сверху)."""
    j = Item("jacket", ("double" if double else "single") + ("_stripe" if striped else ""), G)
    Z, AX, Y, X = G.Z, G.AX, G.Y, G.X
    core = P["torso"] | P["pelvis"] | G.box(-9, 9, -5, 5, 26, 28)
    body = dilbox(dil(core)) & (Z >= 26) & (Z < 56) & ~shoulder_cut(G, 2)
    body &= ~G.box(-6, 6, -7, 5, 52, 60)                                         # ворот рубашки — свой
    body |= G.box(-8, 8, 4, 7, 52, 57) & ~G.box(-6, 6, 4, 5, 52, 57)              # воротник пиджака сзади
    vw = v_width(Z)
    opening = (Y <= -6) & (AX < vw) & (Z >= BUTTON_Z)
    body &= ~opening
    arm_d = dil(P["upper"] | P["fore"]) & ~body & ~P["hand"] & ~shoulder_cut(G, 2)
    cuff = arm_d & P["cuff_zone"]
    sleeve = arm_d & ~cuff
    j.put(body | sleeve, 1, tint("jacket"))
    j.put(cuff, 2, tint("shirt"))
    j.arm_mask = sleeve | cuff
    chest = (AX <= 12) & (Z >= 26) & (Z < 55)
    # --- 2-й слой: на кубик поверх «стены».
    o1 = dil(body) & ~body & ~dil(shirt_torso) & (Y <= -7) & chest
    # Лацкан — треугольник: у точки выреза 1 кубик, к плечу шире (до 7). Внутренний край — край выреза.
    lw = 1 + np.clip(Z - BUTTON_Z, 0, None) * 0.6
    lapel_l = o1 & (X < 0) & (AX >= vw) & (AX < vw + lw) & (Z >= BUTTON_Z)
    layer2 = lapel_l.copy()
    if double:
        # Верхняя пола: её край — продолжение внутреннего края правого лацкана, вертикально до низа.
        # От точки выреза край идёт ступеньками вниз-влево (по кубику на ряд) до x = -5, дальше — вертикально.
        flap_edge = np.maximum(-5, -1 - (BUTTON_Z - Z))
        flap = o1 & (X >= flap_edge) & ~((Z >= BUTTON_Z) & (X < vw))
        layer2 |= flap
    pocket_l = o1 & (X >= -12) & (X < -6) & (Z == 31)
    layer2 |= pocket_l
    j.put(layer2, 1, tint("jacket"))
    btn_l = o1 & (X == -8) & (Z == 43) if double else G.empty()
    # --- 3-й слой: поверх запаха.
    solid = j.mat > 0
    o2 = dil(solid) & ~solid & ~dil(shirt_torso) & (Y <= -8) & chest
    # Нагрудный карман и платок — под правым лацканом: платок выглядывает из-под его кромки.
    edge = np.floor(vw + lw).astype(int)                                          # первый столбец за лацканом
    welt = o2 & (X >= edge - 1) & (X < 12) & (Z == 47)
    sq = o2 & (((Z == 48) & (X >= edge - 1) & (X < edge + 3)) | ((Z == 49) & (X >= edge - 1) & (X < edge + 2))
               | ((Z == 50) & (X >= edge - 1) & (X < edge + 1))) & (X >= 0)
    j.put(welt, 1, tint("jacket"))
    j.put(sq, 4, SQUARE)
    # Правый лацкан — поверх кармана и платка.
    o3 = dil(j.mat > 0) & ~(j.mat > 0) & (Y <= -8) & chest
    lapel_r = o3 & (X >= 0) & (AX >= vw) & (AX < vw + lw) & (Z >= BUTTON_Z)
    if not double:
        lapel_r = dil(body) & ~body & ~dil(shirt_torso) & (Y <= -7) & chest & (X >= 0) & (AX >= vw) \
            & (AX < vw + lw) & (Z >= BUTTON_Z)
    pocket_r = o2 & (X >= 6) & (X < 12) & (Z == 31)
    j.put(lapel_r | pocket_r, 1, tint("jacket"))
    if double:
        for x, z in ((6, 43), (-3, 38), (2, 38), (-3, 32), (2, 32)):
            j.put(o2 & (X == x) & (Z == z), 3, BUTTON)
        j.put(btn_l, 3, BUTTON)
    else:
        for z in (BUTTON_Z - 2, 37):
            j.put(o1 & (X == 0) & (Z == z), 3, BUTTON)
    # Светотень: лацканы светлее, кромки темнее, край запаха — линия.
    m = j.mat == 1
    j.tint(m & (lapel_l | lapel_r), +1)
    j.tint(m & (lapel_l | lapel_r) & (AX < vw + 1), +1)                         # край у выреза светлее
    j.tint(m & (lapel_l | lapel_r) & (AX >= vw + lw - 1), -2)                   # наружная кромка
    if double:
        j.tint(m & flap & (X == flap_edge), -2)                                 # край запаха
    j.tint(m & (pocket_l | pocket_r), -1)
    j.tint(m & (Z <= 26), -1)
    if striped:
        j.tint(m & (G.X % 3 == 0) & ~(lapel_l | lapel_r), +2)
    return j, body


def make_tie(G, P, shirt_torso):
    """Галстук: лезвие на 2-м слое (поверх рубашки) уходит под пиджак; узел — отдельный кубик ещё выше."""
    t = Item("tie", "", G)
    Z, AX = G.Z, G.AX
    layer = dil(shirt_torso) & ~shirt_torso & (G.Y <= -7)
    blade = layer & (AX < 1) & (Z >= BUTTON_Z) & (Z < 52)
    blade |= layer & (AX < 2) & (Z >= BUTTON_Z + 1) & (Z < 48)                 # книзу шире
    knot = layer & (AX < 2) & (Z >= 52) & (Z < 55)
    # Узел — плоский, без выступающих кубиков сверху (Тим: «горбинка» лишняя).
    t.put(blade | knot, 1, tint("tie"))
    t.tint(knot & (AX < 1) & (Z >= 52) & (Z < 54), +1)                          # узел чуть светлее
    t.tint(blade & (Z == 51), -2)                                               # тень под узлом
    t.tint(blade & (G.X == 0) & (Z < 50), -1)                                   # складка
    return t


def make_collar(G, shirt_torso):
    """Уголки воротника рубашки — 2-й слой, по бокам от узла."""
    t = Item("collar", "", G)
    o = dil(shirt_torso) & ~shirt_torso & (G.Y <= -7)
    c = o & (((G.AX >= 2) & (G.AX < 5) & (G.Z >= 53) & (G.Z < 56)) | ((G.AX >= 2) & (G.AX < 4) & (G.Z == 52))
             | ((G.AX == 2) & (G.Z == 51)))
    t.put(c, 1, tint("shirt"))
    t.tint(c, +1)
    return t


def make_trousers(G, P):
    t = Item("trousers", "plain", G)
    tr = dil(P["pelvis"] | P["thigh"] | P["shin"]) & (G.Z < WAIST_Z) & (G.Z >= HEM_Z)
    t.put(tr, 1, tint("trousers"))
    t.tint(tr & (G.Z >= WAIST_Z - 2), -1)
    t.tint(tr & np.isin(G.AX, [5]) & (G.Y <= -4) & (G.Z < 28), +1)              # стрелки
    t.tint(tr & (G.AX <= 1) & (G.Z < 28), -1)
    t.tint(tr & (G.Z <= HEM_Z + 1), -1)
    return t


def make_shoes(G, P):
    t = Item("shoes", "oxford", G)
    sh = dil(P["foot"]) & (G.Z < HEM_Z)
    sh |= G.mbox(2, 8, -10, -9, 0, 3)                                          # носок вперёд
    t.put(sh, 1, tint("shoes"))
    t.put(sh & (G.Z == 0), 2, SOLE)
    t.tint(sh & (G.Y <= -8) & (G.Z >= 2), +2)
    t.tint(sh & (G.Z == HEM_Z - 1) & (G.Y <= -3), +1)
    return t


def make_hair_curly(G, P):
    """Кудри: шапка из отдельных пучков 2×2 (у каждого свой оттенок, между ними ямки); надо лбом пучки
    свисают на край лба; по бокам — до уха, сзади — до затылка."""
    t = Item("hair", "curly", G)
    rng = np.random.default_rng(SEED + 5)
    H = P["head"]
    Z, Y, AX, X = G.Z, G.Y, G.AX, G.X
    line = np.where(Y <= -7, 77, np.where(Y >= 3, 65, np.where(Y >= -2, 70, 74)))
    bx, by, bz = (X + 40) // 2, (Y + 40) // 2, (Z + 1) // 2
    key = bx * 10007 + by * 101 + bz
    uniq, inv = np.unique(key, return_inverse=True)
    sel = rng.random(len(uniq))[inv.reshape(key.shape)]
    base = dil(H, 2) & ~H & (Z >= line)
    dome = dil(H, 4) & ~H & (Z >= 78) & (Y > -11)
    hair = base | (dome & ~(~dil(H, 3) & (sel < 0.35)))
    outer = dil(hair) & ~hair & ~H & (Z >= line - 1) & (Y > -12)
    hair |= outer & (sel > 0.55)
    fringe = (Y >= -11) & (Y < -9) & (Z >= 76) & (Z < 78) & (AX < 8) & (sel > 0.45) & ~H
    hair |= fringe & dil(hair)
    hair &= ~((Y <= -10) & (Z < 76))
    hair &= ~(G.mbox(9, 12, -3, 3, 63, 69))                                      # уши открыты
    t.put(hair, 1, tint("hair"))
    tone = np.floor(sel * 4).astype(int) - 2
    t.shade[hair] += tone[hair].astype(np.int16)
    t.tint(hair & ((X // 2 + Y // 2 + (Z + 1) // 2) % 2 == 0), -1)
    t.tint(hair & (Z >= 82), +1)
    return t


# ---------------------------------------------------------------------------
# Причёски по референсу Тима (кроме зачёркнутых): у всех — общий материал Tint_hair, цвет из игры.
# ---------------------------------------------------------------------------
def _hairline(G, front, temple, side, back):
    """Нижний край волос: спереди (над лбом), у висков, сбоку, сзади."""
    Y = G.Y
    return np.where(Y <= -7, front, np.where(Y >= 3, back, np.where(Y >= -2, side, temple)))


def _cell_rand(G, seed, sx=1, sy=1, sz=1):
    """Случайное число 0…1 на каждую ячейку sx×sy×sz (одинаковое внутри ячейки)."""
    rng = np.random.default_rng(SEED + seed)
    key = ((G.X + 40) // sx) * 10007 + ((G.Y + 40) // sy) * 101 + (G.Z + 1) // sz
    uniq, inv = np.unique(key, return_inverse=True)
    return rng.random(len(uniq))[inv.reshape(key.shape)]


def _open_face(G, hair, fringe_z, ears=True):
    """Лицо открыто ниже линии чёлки; уши — открыты (если ears)."""
    hair &= ~((G.Y <= -10) & (G.Z < fringe_z))
    if ears:
        hair &= ~(G.mbox(9, 12, -3, 3, 63, 69))
    return hair


def _hair(G, variant, hair, seed):
    t = Item("hair", variant, G)
    t.put(hair, 1, tint("hair"))
    sel = _cell_rand(G, seed)
    t.shade[hair] += (np.floor(sel * 3).astype(int) - 1)[hair].astype(np.int16)   # лёгкая пестрота
    return t


def make_hair_crop(G, P):
    """Короткая стрижка: волосы плотно по голове, сверху — неровная щётка."""
    H, Z, Y = P["head"], G.Z, G.Y
    hair = dil(H, 1) & ~H & (Z >= _hairline(G, 77, 75, 71, 66))
    top = dil(H, 2) & ~H & (Z >= 80) & (Y > -9)
    hair |= top & (_cell_rand(G, 21) > 0.35)
    hair = _open_face(G, hair, 77)
    t = _hair(G, "crop", hair, 22)
    t.tint(hair & (Z <= 72), -1)                 # виски темнее
    return t


def make_hair_side_part(G, P):
    """Пробор слева, волосы зачёсаны направо, справа от пробора — объём."""
    H, Z, Y, X = P["head"], G.Z, G.Y, G.X
    hair = dil(H, 2) & ~H & (Z >= _hairline(G, 77, 75, 70, 65))
    hair |= dilbox(H, 4) & ~H & (Z >= 79) & (X >= -3) & (Y > -11) & (Y < 6) & ~((G.AX >= 8) & (Z >= 83))
    hair = _open_face(G, hair, 77)
    t = _hair(G, "side_part", hair, 23)
    t.tint(hair & (X == -4) & (Z >= 79), -3)    # линия пробора
    t.tint(hair & (X > -4) & ((X + Z) % 3 == 0), -1)     # пряди вбок
    t.tint(hair & (X < -4) & ((Y + Z) % 3 == 0), -1)
    t.tint(hair & (Z >= 83), +1)
    return t


def make_hair_slicked(G, P):
    """Гладко зачёсаны назад, надо лбом — небольшой подъём."""
    H, Z, Y, X, AX = P["head"], G.Z, G.Y, G.X, G.AX
    hair = dil(H, 2) & ~H & (Z >= _hairline(G, 77, 75, 70, 63))
    hair |= dil(H, 3) & ~H & (Y <= -5) & (Z >= 79) & (AX < 8)
    hair = _open_face(G, hair, 77)
    t = _hair(G, "slicked", hair, 24)
    t.tint(hair & (X % 2 == 0), -2)              # бороздки от расчёски — вдоль, назад
    t.tint(hair & (AX <= 3) & (Z >= 81), +3)    # блеск сверху (волосы гладкие, с гелем)
    return t


def make_hair_pompadour(G, P):
    """Помпадур: короткие бока, спереди высокий зачёс вверх и назад."""
    H, Z, Y, X, AX = P["head"], G.Z, G.Y, G.X, G.AX
    hair = dil(H, 1) & ~H & (Z >= _hairline(G, 77, 75, 71, 66))
    quiff = dilbox(H, 4) & ~H & (Z >= 79) & (Y <= 1) & (Y >= -12) & (AX < 8)
    quiff &= ~((AX >= 6) & (Z >= 83)) & ~((Y <= -12) & (Z < 81))
    hair |= quiff
    hair = _open_face(G, hair, 77)
    t = _hair(G, "pompadour", hair, 25)
    t.tint(hair & (Z >= 79) & (X % 2 == 0), -1)
    t.tint(hair & (Z >= 83), +1)
    t.tint(hair & (Z <= 74), -1)
    return t


def make_hair_swept(G, P):
    """Средней длины, закрывают уши, чёлка наискось на лоб."""
    H, Z, Y, X, AX = P["head"], G.Z, G.Y, G.X, G.AX
    hair = dil(H, 3) & ~H & (Z >= _hairline(G, 76, 72, 63, 60))
    sweep = (Y >= -11) & (Y <= -10) & (X >= -8) & (X <= 5) & (Z >= 74 + (X + 8) // 4) & (Z < 79)
    hair |= sweep
    hair &= ~((Y <= -10) & (Z < 74))
    hair &= ~((AX >= 9) & (Y <= -6) & (Z < 73))  # скулы открыты
    t = _hair(G, "swept", hair, 26)
    t.tint(hair & ((Z + X // 2) % 4 == 0), -1)   # волны
    t.tint(hair & (Z >= 83), +1)
    return t


def make_hair_ponytail(G, P):
    """Зачёсаны назад и собраны в хвост на затылке."""
    H, Z, Y, X, AX = P["head"], G.Z, G.Y, G.X, G.AX
    hair = dil(H, 2) & ~H & (Z >= _hairline(G, 77, 75, 70, 64))
    # Короткий толстый хвост у затылка: прилегает к волосам, книзу сужается.
    tail = G.box(-3, 3, 8, 12, 58, 68) | G.box(-2, 2, 8, 11, 54, 58) | G.box(-1, 1, 8, 10, 51, 54)
    tail &= ~H
    hair |= tail
    hair = _open_face(G, hair, 77)
    t = _hair(G, "ponytail", hair, 27)
    t.tint(hair & (X % 3 == 0) & (Z >= 67), -1)
    t.tint(tail & (Z >= 65) & (Z < 67), -3)       # резинка
    t.tint(tail & (Z < 65) & ((Z + X) % 3 == 0), -1)
    return t


def make_hair_spiky(G, P):
    """Растрёпанные: торчащие пряди разной высоты, пара прядей падает на лоб."""
    H, Z, Y, X = P["head"], G.Z, G.Y, G.X
    hair = dil(H, 2) & ~H & (Z >= _hairline(G, 77, 75, 70, 65))
    top_z = np.max(np.where(hair, Z, -1), axis=2, keepdims=True)
    col = _cell_rand(G, 28, 2, 2, 200)
    height = np.floor(col * 5).astype(int)              # 0…4 кубика вверх
    spikes = (Z > top_z) & (Z <= top_z + height) & (top_z >= 77) & (Y > -11)
    hair |= spikes
    fringe = (Y >= -11) & (Y < -9) & (Z >= 75) & (Z < 78) & (G.AX < 7) & (_cell_rand(G, 29, 2, 1, 1) > 0.5)
    hair |= fringe & dil(hair)
    hair = _open_face(G, hair, 75)
    t = _hair(G, "spiky", hair, 30)
    t.tint(hair & ((X // 2 + Y // 2) % 2 == 0), -1)
    t.tint(spikes, +1)
    return t


def make_hair_long(G, P):
    """Длинные волнистые до плеч; лицо открыто."""
    H, Z, Y, X, AX = P["head"], G.Z, G.Y, G.X, G.AX
    hair = dil(H, 2) & ~H & (Z >= _hairline(G, 76, 73, 58, 56))
    sides = G.mbox(8, 12, -5, 11, 56, 76) & ~H
    back = G.box(-11, 11, 8, 12, 46, 70) & ~H
    hair |= sides | back
    hair &= ~((Y <= -10) & (Z < 76))
    hair &= ~((AX >= 8) & (Y <= -6) & (Z < 74))   # щёки открыты
    edge = _cell_rand(G, 31, 1, 1, 2)
    hair &= ~((Z < 50) & (edge > 0.6))              # неровный низ
    t = _hair(G, "long", hair, 32)
    t.tint(hair & ((Z // 2 + X) % 3 == 0), -1)      # волны
    t.tint(hair & (Z >= 83), +1)
    return t


# Тим оставил три причёски: кудри (make_hair_curly), короткую и чёлку набок. Остальные функции
# остаются в файле на будущее, но в модель не идут.
HAIR_MAKERS = [make_hair_crop, make_hair_swept]


def make_hair_from(G, P, name):
    """Причёска, снятая по кубикам с модели Tripo (tripo_transfer.py → data/<name>.json)."""
    with open(os.path.join(HERE, "data", name + ".json"), encoding="utf-8") as f:
        data = json.load(f)
    t = Item("hair", name, G)
    ox, oy = -int(round(G.X.min())), -int(round(G.Y.min()))      # индекс кубика в сетке
    hair, shade = G.empty(), np.zeros(G.X.shape, dtype=np.int16)
    for x, y, z, s in data["voxels"]:
        hair[x + ox, y + oy, z] = True
        shade[x + ox, y + oy, z] = s
    H = P["head"]
    hair &= ~H
    # Лицо открыто: пряди на лоб — не ниже z 75 (брови эмоций поднимаются до z 74), ниже — ни кубика перед лицом.
    hair &= ~((G.Y <= -8) & (G.AX < 9) & (G.Z < 75))
    t.put(hair, 1, tint("hair"))
    t.shade[hair] += shade[hair]
    return t


def make_hair_tripo1(G, P):
    return make_hair_from(G, P, "tripo1")


def make_glasses(G, P):
    """Очки как на референсе: планка во всю ширину (2 ряда), линзы по 4 ряда, между ними — нос; блик диагональю."""
    t = Item("glasses", "sunglasses", G)
    Z, X, Y, AX = G.Z, G.X, G.Y, G.AX
    ly = FACE_Y - 1
    bar = (Y == ly) & (AX < 10) & (Z == 70)
    lens = (Y == ly) & (AX >= 1) & (AX < 9) & (Z >= 66) & (Z < 70)
    lens &= ~(((AX >= 6) & (Z == 66)) | ((AX >= 8) & (Z == 67)) | ((AX == 1) & (Z == 66)))
    temple = (AX == 9) & (Z == 70) & (Y > ly) & (Y < -1)
    t.put(lens, 1, LENS)
    t.put(bar | temple, 2, FRAME)
    glint = lens & (((X == -5) & (Z == 67)) | ((X == -4) & (Z == 68)) | ((X == 4) & (Z == 67)) | ((X == 5) & (Z == 68)))
    t.tint(glint, +4)
    return t


# ---------------------------------------------------------------------------
# Эмоции. Колонки: x = -8 … 7; строки сверху вниз: z = 74 … 58.
#   r2 (z72) брови · r5 (z69) веки · r6–r7 (z68–67) глаза · r12 (z62) рот · r15 (z59) ямка.
#   Нос (x -1…0, z 63…68) — объёмный, в рисунок не входит.
# ---------------------------------------------------------------------------
FACE_TOP = 74
_E = "................"


def _face(rows):
    out = [_E] * 17
    for i, r in rows.items():
        out[i] = r
    return out


_BROWS = "BBBBBBB..BBBBBBB"
_LIDS = "..LLLL....LLLL.."
_EYES = "..WPPW....WPPW.."
_MOUTH = "....MMMMMMMM...."
_DIMPLE = ".......DD......."
EMOTIONS = {
    "neutral": _face({2: _BROWS, 5: _LIDS, 6: _EYES, 12: _MOUTH, 15: _DIMPLE}),
    "smile": _face({1: _BROWS, 5: _LIDS, 6: _EYES, 11: "...M........M...", 12: _MOUTH, 15: _DIMPLE}),
    "laugh": _face({1: _BROWS, 5: "...LL......LL...", 6: "..L..L....L..L..",
                    11: _MOUTH, 12: "....MTTTTTTM....", 13: "....MRRRRRRM....", 14: ".....MMMMMM....."}),
    "angry": _face({1: ".BB..........BB.", 2: "...BBB....BBB...", 5: _LIDS, 6: _EYES,
                    12: _MOUTH, 13: "...M........M..."}),
    "sad": _face({1: "....BB....BB....", 2: ".BBB........BBB.", 5: _LIDS, 6: _EYES,
                  12: _MOUTH, 13: "...M........M..."}),
    "surprised": _face({1: _BROWS, 4: _LIDS, 5: "..WWWW....WWWW..", 6: _EYES, 7: "..WWWW....WWWW..",
                        11: ".....MMMMMM.....", 12: "....MRRRRRRM....", 13: ".....MMMMMM....."}),
    "smirk": _face({1: ".........BBBBBBB", 2: "BBBBBBB.........", 5: _LIDS, 6: _EYES,
                    11: "...........M....", 12: "....MMMMMMM.....", 15: _DIMPLE}),
    "unimpressed": _face({3: _BROWS, 5: _LIDS, 6: _LIDS, 7: _EYES, 12: ".....MMMMMMM....", 15: _DIMPLE}),
    # Ярость: брови резко вниз к переносице, тяжёлые веки, стиснутые зубы.
    "furious": _face({1: ".B............B.", 2: "..BBB......BBB..", 3: "....BB....BB....",
                      5: "..LLLL....LLLL..", 6: _EYES,
                      11: "...MMMMMMMMMM...", 12: "...MTTTTTTTTM...", 13: "...MMMMMMMMMM..."}),
    # Шок: брови под самую чёлку, круглые глаза, рот буквой «О».
    "shocked": _face({0: "..BBBBB..BBBBB..", 4: "..WWWW....WWWW..", 5: "..WWWW....WWWW..", 6: _EYES,
                      7: "..WWWW....WWWW..", 11: "......MMMM......", 12: ".....MRRRRM.....",
                      13: ".....MRRRRM.....", 14: ".....MRRRRM.....", 15: "......MMMM......"}),
    # Уверенность: одна бровь приподнята, взгляд из-под век, улыбка уголком.
    "confident": _face({1: ".........BBBBBB.", 2: ".BBBBBB.........", 5: _LIDS, 6: "..LLLL....LLLL..",
                        7: _EYES, 11: "............M...", 12: "....MMMMMMMM....", 15: _DIMPLE}),
}
FACE_PALS = {"B": (1, BROW), "L": (2, LID), "W": (3, EYE_W), "P": (4, PUPIL), "M": (5, MOUTH), "R": (6, MOUTH_IN),
             "T": (7, TEETH), "D": (8, DIMPLE)}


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
def srgb_to_lin(color_hex):
    return [((c / 255 + 0.055) / 1.055) ** 2.4 if c / 255 > 0.04045 else c / 255 / 12.92
            for c in (int(color_hex[i:i + 2], 16) for i in (1, 3, 5))]


def tint_materials(colors):
    """Цвет вещей в Blender: узел умножения серой светотени на цвет (в игре — material.color)."""
    for key, pal in _TINTS.items():
        m = bpy.data.materials.get("Vox_" + pal.name)
        if not m or key not in colors:
            continue
        lin = srgb_to_lin(colors[key])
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
            # Срезы тела в суставах — на 0.8 мм внутрь: при сгибе одежда закрывает тело и не мерцает с ним.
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


def nearest_body_segment(seg, body, steps=8):
    """Для каждого кубика — часть тела ближайшего кубика тела (метки «растекаются» от тела наружу).
    Одежда получает ту же часть, что и тело под ней: рукав — руку, полы — туловище; тогда при
    движении ни один кусок ткани не остаётся висеть на соседней части."""
    lab = np.where(body, seg, -1)
    for _ in range(steps):
        free = lab < 0
        if not free.any():
            break
        for axis in range(3):
            for shift in (1, -1):
                moved = np.roll(lab, shift, axis=axis)
                take = free & (lab < 0) & (moved >= 0)
                lab[take] = moved[take]
    return np.where(lab >= 0, lab, seg)


def joint_balls(G, P):
    """Шары вокруг точек поворота (плечо, локоть, запястье): при сгибе шар остаётся на месте и
    закрывает щель между частями — сквозь сустав больше не видно насквозь. Возвращает список
    (маска шара, часть-владелец)."""
    X, Y, Z = _cells(G)
    names = [s[0] for s in SEGMENTS]
    pivots = {s[0]: s[2] for s in SEGMENTS}
    balls = []
    for side in ("L", "R"):
        for part, radius in ((f"upperarm_{side}", 3.6), (f"forearm_{side}", 3.2), (f"hand_{side}", 2.4)):
            c = pivots[part]
            d = np.sqrt((X - c[0]) ** 2 + (Y - c[1]) ** 2 + (Z - c[2]) ** 2)
            balls.append((d <= radius, names.index(part)))
    return balls


DEFAULT = {"body", "shirt_body", "collar", "jacket_double", "tie", "trousers_plain", "shoes_oxford", "hair_curly",
           "glasses_sunglasses", "face_neutral"}

# Готовые персонажи (одно тело и одни анимации — разные вещи и цвета). «skin» — цвет кожи для перекраски
# материалов кожи в игре (как SKIN_TONES), остальное — цвета Tint_*.
CHARACTERS = {
    "gentleman": {"items": sorted(DEFAULT), "colors": dict(COLORS), "skin": "#cc8048"},
    # Персонаж из Tripo (painted-seven-model-1): белая рубашка с открытым воротом и закатанными рукавами,
    # чёрные брюки и туфли, часы на левой руке, лохматые чёрные волосы. Цвета — с его текстуры
    # (data/tripo1.json), рубашка чуть светлее: на текстуре в ней запечена тень.
    "tripo1": {"items": ["body", "shirt_open", "shirt_rolled", "trousers_plain", "shoes_oxford", "hair_tripo1",
                         "watch", "face_neutral"],                  # без очков (Тим, 6 декабря)
               "colors": {"shirt": "#ebe7e1", "trousers": "#18171a", "shoes": "#151311", "hair": "#1f1d1c"},
               "skin": "#e3a473"},
}


def build(col, location=(0, 0, 0)):
    G = VoxGrid()
    P = body_parts(G)
    seg = segment_of(G, P)
    root = bpy.data.objects.new("MaleBase", None)
    col.objects.link(root)
    seg_objs = {}
    for name, parent, pivot in SEGMENTS:
        e = bpy.data.objects.new("M_" + name, None)
        e.empty_display_size = 0.02
        col.objects.link(e)
        e.parent = root if parent is None else seg_objs[parent]
        seg_objs[name] = e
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
    jacket, _ = make_jacket(G, P, shirt_torso, double=True)
    jacket_s, _ = make_jacket(G, P, shirt_torso, double=False)
    jacket_p, _ = make_jacket(G, P, shirt_torso, double=False, striped=True)
    items = [body, shirt, sleeves, make_collar(G, shirt_torso), jacket, jacket_s, jacket_p,
             make_tie(G, P, shirt_torso), make_trousers(G, P), make_shoes(G, P), make_hair_curly(G, P),
             make_glasses(G, P)]
    items += [make(G, P) for make in HAIR_MAKERS]
    shirt_open, rolled, _ = make_shirt_open(G, P)
    items += [shirt_open, rolled, make_watch(G, P), make_hair_tripo1(G, P)]
    items += [make_face(G, n, rows) for n, rows in EMOTIONS.items()]
    objects = {}
    # Причёски целиком на голове (длинные волосы и хвост ниже подбородка — тоже), иначе при повороте
    # головы часть волос оставалась бы на туловище.
    # А воротник пиджака сзади поднимается выше шеи — он на туловище, иначе крутился бы вместе с головой.
    head = [s[0] for s in SEGMENTS].index("head")
    torso = [s[0] for s in SEGMENTS].index("torso")
    # Одежда идёт за телом под ней, но строго по своей группе: рукав — только за рукой,
    # полы, ворот и галстук — только за туловищем, брюки и туфли — только за ногами.
    # (Иначе бок пиджака у опущенной руки «прилипал» к руке и при подъёме руки уезжал с ней.)
    arm_seg = nearest_body_segment(seg, P["upper"] | P["fore"])
    trunk_seg = nearest_body_segment(seg, P["torso"] | P["pelvis"] | P["neck"])
    trunk_seg = np.where(trunk_seg == head, torso, trunk_seg)
    leg_seg = nearest_body_segment(seg, P["pelvis"] | P["thigh"] | P["shin"] | P["foot"])
    balls = joint_balls(G, P)
    for it in items:
        if it.slot == "hair":
            item_seg = np.where(it.mat > 0, head, seg)
        elif it.slot in ("jacket", "shirt", "collar", "tie"):
            item_seg = np.where(it.arm_mask, arm_seg, trunk_seg)
        elif it.slot in ("trousers", "shoes"):
            item_seg = leg_seg
        elif it.slot == "watch":
            item_seg = arm_seg                   # часы целиком на предплечье (иначе циферблат доставался тазу)
        else:
            item_seg = seg
        # Суставы: рукав (пиджака или рубашки) и тело заполняют шар вокруг точки поворота своей части.
        if it.slot in ("jacket", "body") or (it.slot == "shirt" and it.variant in ("sleeves", "rolled")):
            main = 1
            pal = it.pals.get(main)
            for ball, owner in balls:
                if pal is None:
                    break
                near = dil(it.mat > 0, 1) & (item_seg == owner)
                fill = ball & ~(it.mat > 0) & dil(near, 2)
                if it.slot == "body" and not SEGMENTS[owner][0].startswith("hand"):
                    continue                     # тело под рукавом не рисуется — шар нужен только у кисти
                it.put(fill, main, pal)
                item_seg = np.where(fill, owner, item_seg)        # шар — у части, которая вращается
        objs = build_item(it, item_seg, col, seg_objs)
        key = it.slot + (f"_{it.variant}" if it.variant else "")
        for o in objs:
            o.hide_viewport = o.hide_render = key not in DEFAULT
        objects[key] = objs
    tint_materials(COLORS)
    root.location = location
    return root, seg_objs, objects


def manifest(objects):
    segs = [{"name": n, "parent": p, "pivot_m": [round(c * V, 4) for c in piv]} for n, p, piv in SEGMENTS]
    items = [{"item": k, "objects": [o.name for o in objs], "default": k in DEFAULT,
              "tint": sorted({m.name.replace("Vox_Tint_", "") for o in objs for m in o.data.materials
                              if m.name.startswith("Vox_Tint_")})} for k, objs in objects.items()]
    return {"units": "метры, стопы на z = 0 (glTF: y = 0), лицом к -Y (glTF: +Z)", "voxel_m": V,
            "segments": segs, "items": items, "emotions": list(EMOTIONS), "default_colors": COLORS,
            "characters": CHARACTERS,
            "notes": "Рукава рубашки (shirt_sleeves) и рукава пиджака не носятся вместе: с пиджаком прячь "
                     "shirt_sleeves. Пальцы: finger1..4_R/L и thumb_R/L — шарниры на костяшках, сгибать по x."}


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
