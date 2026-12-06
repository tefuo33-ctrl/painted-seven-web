"""Настройки переноса моделей Tripo в настоящие воксели. Персонаж выбирается переменной окружения TV_CHAR
(по умолчанию purple_suit): `TV_CHAR=young_woman python pipeline.py`."""
import os

ROOT = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(ROOT, "..", "..", "..", "..", ".."))
CACHE = r"D:/Dev/p7-source/cache"                     # кэш меша (большой, не в репозитории)
DATA = os.path.join(ROOT, "data")                    # воксельные данные пресетов (в репозитории)

# Персонажи. Модель Tripo → метры игры: game = (tripo − center) · scale.
# floor_z — верх постамента (постамент в персонажа не входит); height — рост в метрах игры (от пола до макушки);
# metric_min_z — ниже этой высоты поверхность оригинала в метриках не считается (там постамент);
# color_min_z — ниже этой высоты точки оригинала не дают цвет кубикам (цвет постамента не попадает на подошвы).
CHARACTERS = {
    "purple_suit": {"folder": "purple-suit", "fbx": "tripo_purple_suit.fbx", "prefix": "purple",
                    "floor_z": 0.094, "top_z": 0.999, "center_xy": (0.0, 0.017), "height": 1.75},
    "young_woman": {"folder": "young-woman", "fbx": "tripo_young_woman.fbx", "prefix": "woman",
                    "floor_z": 0.053, "top_z": 0.981, "center_xy": (0.0, 0.0), "height": 1.65,
                    "metric_min_z": 0.006, "color_min_z": 0.006, "triangles": "661 тыс."},   # верх постамента неровный — до 4 мм над полом
}
NAME = os.environ.get("TV_CHAR", "purple_suit")
CHAR = CHARACTERS[NAME]
SOURCE_FBX = os.path.join(REPO, "assets", "3d", "tripo-source", CHAR["folder"], CHAR["fbx"])
SOURCE_TEX = os.path.join(REPO, "assets", "3d", "tripo-source", CHAR["folder"], "tex_basecolor.jpg")
MESH_NPZ = os.path.join(CACHE, NAME + "_mesh.npz")
PREFIX = CHAR["prefix"]                               # вещи: M_<prefix>_<материал>__<часть>
if CHAR["floor_z"] is not None:
    FLOOR_Z = CHAR["floor_z"]
    CENTER = (CHAR["center_xy"][0], CHAR["center_xy"][1], FLOOR_Z)
    SCALE = CHAR["height"] / (CHAR["top_z"] - FLOOR_Z)

# Пресеты: сторона кубика в метрах игры. Каждый считается заново из оригинала.
PRESETS = {"high": 0.01, "balanced": 0.02, "performance": 0.03}
DEFAULT_PRESET = "balanced"
# Границы сетки (метры игры), общие для всех персонажей: x и y — от центра, z — от пола.
HALF_X, HALF_Y, TOP_Z = 0.52, 0.40, 1.84
SUB = {"high": 3, "balanced": 4, "performance": 4}   # мелкая сетка: SUB³ проб на кубик
SAMPLE = {"high": 4, "balanced": 6, "performance": 6}  # точек поверхности на сторону кубика (для цвета)
FILL = 0.5       # кубик занят, если внутри модели не меньше половины его объёма


def grid(pitch):
    """(origin_game, shape) сетки пресета: границы кубиков — кратны pitch, x = 0 — граница между кубиками."""
    import math
    nx = math.ceil(HALF_X / pitch)
    ny = math.ceil(HALF_Y / pitch)
    nz = math.ceil(TOP_Z / pitch)
    return (-nx * pitch, -ny * pitch, 0.0), (2 * nx, 2 * ny, nz)


def to_native(origin_game, pitch):
    """Начало сетки и шаг — в единицах модели Tripo."""
    return tuple(o / SCALE + c for o, c in zip(origin_game, CENTER)), pitch / SCALE
