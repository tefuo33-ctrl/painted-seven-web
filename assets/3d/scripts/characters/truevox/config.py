"""Настройки переноса модели Tripo «purple-suit» в настоящие воксели (фаза 1 — один персонаж)."""
import os

ROOT = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(ROOT, "..", "..", "..", "..", ".."))
SOURCE_FBX = os.path.join(REPO, "assets", "3d", "tripo-source", "purple-suit", "tripo_purple_suit.fbx")
SOURCE_TEX = os.path.join(REPO, "assets", "3d", "tripo-source", "purple-suit", "tex_basecolor.jpg")
CACHE = r"D:/Dev/p7-source/cache"                     # кэш меша (большой, не в репозитории)
MESH_NPZ = os.path.join(CACHE, "purple_suit_mesh.npz")
DATA = os.path.join(ROOT, "data")                    # воксельные данные пресетов (в репозитории)

NAME = "purple_suit"
# Модель Tripo → метры игры: game = (tripo - CENTER) * SCALE.
# Пол — верх постамента (z 0.094); постамент в персонажа не входит. Рост 1.75 м, как у прежних персонажей.
FLOOR_Z = 0.094
CENTER = (0.0, 0.017, FLOOR_Z)
SCALE = 1.75 / (0.999 - FLOOR_Z)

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
