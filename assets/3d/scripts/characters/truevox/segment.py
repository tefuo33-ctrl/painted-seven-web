"""Части тела (общий скелет) и материалы каждого кубика.

Скелет — тот же, что у прежних персонажей (имена и иерархия шарниров male_base: на них работают все анимации
игры). Точки шарниров — по анатомии модели Tripo (метры игры, см. LANDMARKS). Границы частей — плоскости
через суставы; где граница на оригинале не видна (пальцы у кисти-«варежки»), она взята из раскладки пальцев
скелета и правится вручную в data/<имя>_overrides.json.
"""
import importlib
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import config as C  # noqa: E402

# Шарниры: имя, родитель (как SEGMENTS в blocky_male.py). Порядок = номер части в данных.
SEGMENTS = [
    ("pelvis", None), ("torso", "pelvis"), ("head", "torso"),
    ("upperarm_L", "torso"), ("forearm_L", "upperarm_L"), ("hand_L", "forearm_L"),
    ("finger1_L", "hand_L"), ("finger2_L", "hand_L"), ("finger3_L", "hand_L"), ("finger4_L", "hand_L"),
    ("thumb_L", "hand_L"),
    ("upperarm_R", "torso"), ("forearm_R", "upperarm_R"), ("hand_R", "forearm_R"),
    ("finger1_R", "hand_R"), ("finger2_R", "hand_R"), ("finger3_R", "hand_R"), ("finger4_R", "hand_R"),
    ("thumb_R", "hand_R"),
    ("thigh_R", "pelvis"), ("shin_R", "thigh_R"), ("foot_R", "shin_R"),
    ("thigh_L", "pelvis"), ("shin_L", "thigh_L"), ("foot_L", "shin_L"),
]
SEG_INDEX = {n: i for i, (n, _) in enumerate(SEGMENTS)}

# Модули (как в ТЗ): какие части тела в какой модуль входят.
MODULES = {
    "head": ["head"],
    "upper_body": ["torso"],
    "arms": [n for n, _ in SEGMENTS if n.split("_")[0] in ("upperarm", "forearm", "hand", "finger1", "finger2",
                                                           "finger3", "finger4", "thumb")],
    "lower_body": ["pelvis", "thigh_L", "thigh_R", "shin_L", "shin_R", "foot_L", "foot_R"],
}

# Своё у каждого персонажа (char_<имя>.py): ориентиры, материалы, раскраска, модули по материалу.
CHAR = importlib.import_module("char_" + C.NAME)
MATERIALS = CHAR.MATERIALS
MATERIAL_MODULES = CHAR.MATERIAL_MODULES
ACCESSORIES = set(CHAR.MATERIAL_MODULES.get("accessories", []))
LANDMARKS = CHAR.LANDMARKS


def classify(color, centers, seg):
    """Материал наружного кубика по цвету и части тела (цвет текстуры sRGB 0…255)."""
    return CHAR.classify(color, centers, seg, SEG_INDEX, MODULES)


def fixup(segv, mat, exposed, centers):
    """Перенос кубиков между частями после раскраски (воротник — к туловищу, манжета — к предплечью и т. п.)."""
    return CHAR.fixup(segv, mat, exposed, centers, SEG_INDEX)


def segment(occ, origin, pitch):
    """Номер части тела для каждой занятой клетки (−1 — пусто) и точки шарниров (метры игры)."""
    L = LANDMARKS
    shape = occ.shape
    xs = origin[0] + (np.arange(shape[0]) + 0.5) * pitch
    ys = origin[1] + (np.arange(shape[1]) + 0.5) * pitch
    zs = origin[2] + (np.arange(shape[2]) + 0.5) * pitch
    X, Y, Z = np.meshgrid(xs, ys, zs, indexing="ij")
    AX = np.abs(X)
    seg = np.full(shape, -1, np.int16)
    side = np.where(X > 0, "L", "R")

    def put(mask, name_of_side):
        for s in ("L", "R"):
            m = mask & occ & (side == s) if name_of_side.endswith("_") else None
            seg[m] = SEG_INDEX[name_of_side + s]

    # 1. руки: ниже подмышки — куски среза, не содержащие середину; выше — дальше arm_split_x
    try:
        from scipy import ndimage as nd
        arm = np.zeros(shape, bool)
        for k in range(shape[2]):
            if zs[k] >= L["armpit_z"] or zs[k] < L["arm_min_z"]:
                continue
            lab, n = nd.label(occ[:, :, k])
            mid = set(np.unique(lab[np.abs(xs) < L["mid_half_x"], :][:, :]).tolist()) - {0}
            for l in range(1, n + 1):
                if l not in mid:
                    arm[:, :, k] |= lab == l
            # кусок, где рука срослась с телом: режем по arm_split_x + 0.02
            arm[:, :, k] |= (occ[:, :, k] & (np.abs(xs)[:, None] >= L["arm_split_x"] + 0.02)) & (zs[k] > L["arm_merge_min_z"])
    except ImportError:
        arm = (AX >= L["arm_split_x"] + 0.02) & (Z < L["armpit_z"]) & (Z >= L["arm_min_z"])
    arm |= (AX >= L["arm_split_x"]) & (Z >= L["armpit_z"]) & (Z < L["neck_z"])
    arm &= occ
    put(arm & (Z >= L["elbow_z"]), "upperarm_")
    put(arm & (Z < L["elbow_z"]) & (Z >= L["wrist_z"]), "forearm_")
    hand = arm & (Z < L["wrist_z"])
    thumb = CHAR.thumb_mask(hand, X, Y, Z, AX, L)
    put(thumb, "thumb_")
    fingers = hand & ~thumb & (Z < L["knuckle_z"])
    put(hand & ~thumb & ~fingers, "hand_")
    # пальцы: 4 полосы по глубине (y) кисти; finger1 — сзади (+y), finger4 — спереди, у большого пальца
    for s in ("L", "R"):
        f = fingers & (side == s)
        if not f.any():
            continue
        y0, y1 = Y[f].min() - pitch / 2, Y[f].max() + pitch / 2
        band = np.clip(((y1 - Y) / (y1 - y0) * 4).astype(int), 0, 3)      # 0 — сзади
        for b in range(4):
            seg[f & (band == b)] = SEG_INDEX[f"finger{b + 1}_{s}"]
    rest = occ & (seg < 0)
    # 2. ноги
    legs = rest & (Z < L["crotch_z"])
    put(legs & (Z >= L["knee_z"]), "thigh_")
    put(legs & (Z < L["knee_z"]) & (Z >= L["ankle_z"]), "shin_")
    put(legs & (Z < L["ankle_z"]), "foot_")
    rest = occ & (seg < 0)
    # 3. туловище, таз, голова
    seg[rest & (Z < L["waist_z"])] = SEG_INDEX["pelvis"]
    seg[rest & (Z >= L["waist_z"]) & (Z < L["neck_z"])] = SEG_INDEX["torso"]
    seg[rest & (Z >= L["neck_z"])] = SEG_INDEX["head"]
    return seg, (X, Y, Z)


def pivots(occ, seg, XYZ, pitch):
    """Точки шарниров (метры игры): высоты — из LANDMARKS, x и y — середина своей части у сустава."""
    L = LANDMARKS
    X, Y, Z = XYZ

    def center(names, z0, z1):
        m = np.isin(seg, [SEG_INDEX[n] for n in names]) & (Z >= z0) & (Z < z1)
        return float(X[m].mean()), float(Y[m].mean())

    P = {"pelvis": (0.0, 0.0, L["pelvis_z"]), "torso": (0.0, 0.0, L["waist_z"])}
    hx, hy = center(["head"], L["neck_z"], L["neck_z"] + 0.06)
    if "head_xy" in L:                       # середина шеи задана (длинные волосы сзади сдвигают середину головы)
        hx, hy = L["head_xy"]
    P["head"] = (hx, hy, L["neck_z"])
    for s in ("L", "R"):
        ax, ay = center([f"upperarm_{s}"], L["elbow_z"], L["armpit_z"] + 0.06)
        P[f"upperarm_{s}"] = (ax, ay, L["shoulder_z"])
        ex, ey = center([f"upperarm_{s}", f"forearm_{s}"], L["elbow_z"] - 0.04, L["elbow_z"] + 0.04)
        P[f"forearm_{s}"] = (ex, ey, L["elbow_z"])
        wx, wy = center([f"forearm_{s}", f"hand_{s}"], L["wrist_z"] - 0.03, L["wrist_z"] + 0.03)
        P[f"hand_{s}"] = (wx, wy, L["wrist_z"])
        for i in range(1, 5):
            n = f"finger{i}_{s}"
            m = seg == SEG_INDEX[n]
            P[n] = (float(X[m].mean()), float(Y[m].mean()), L["knuckle_z"]) if m.any() else P[f"hand_{s}"]
        m = seg == SEG_INDEX[f"thumb_{s}"]
        P[f"thumb_{s}"] = (float(X[m].mean()), float(Y[m].mean()), float(Z[m].max())) if m.any() else P[f"hand_{s}"]
        tx, ty = center([f"thigh_{s}"], L["crotch_z"] - 0.06, L["crotch_z"])
        P[f"thigh_{s}"] = (tx, ty, L["hip_z"])
        kx, ky = center([f"thigh_{s}", f"shin_{s}"], L["knee_z"] - 0.03, L["knee_z"] + 0.03)
        P[f"shin_{s}"] = (kx, ky, L["knee_z"])
        fx, fy = center([f"shin_{s}"], L["ankle_z"], L["ankle_z"] + 0.04)
        P[f"foot_{s}"] = (fx, fy, L["ankle_z"])
    return {k: tuple(round(v, 4) for v in p) for k, p in P.items()}


def apply_overrides(path, seg, mat_grid, XYZ):
    """Ручные поправки: [{"box": [x0,y0,z0,x1,y1,z1] (метры игры), "segment": "...", "material": "..."}]."""
    if not os.path.exists(path):
        return 0
    X, Y, Z = XYZ
    n = 0
    for rule in json.load(open(path, encoding="utf-8")).get("rules", []):
        x0, y0, z0, x1, y1, z1 = rule["box"]
        m = (seg >= 0) & (X >= x0) & (X < x1) & (Y >= y0) & (Y < y1) & (Z >= z0) & (Z < z1)
        if "segment" in rule:
            seg[m] = SEG_INDEX[rule["segment"]]
        if "material" in rule:
            mat_grid[m] = MATERIALS.index(rule["material"])
        n += int(m.sum())
    return n


def arm_frames(piv):
    """Наклон рук в покое (char_<имя>.ARM_REST_TILT): поворот, переводящий «рука висит прямо вниз» в руку
    персонажа (плечо → запястье). Руки записываются выпрямленными в системе плеча, а этот поворот — поворот
    шарнира плеча в покое. Анимации задают поворот плеча сами (как у male_base) — руки идут как у мужчины."""
    if not getattr(CHAR, "ARM_REST_TILT", False):
        return {}
    out = {}
    for s in ("L", "R"):
        d = np.array(piv[f"hand_{s}"]) - np.array(piv[f"upperarm_{s}"])
        d /= np.linalg.norm(d)
        down = np.array([0.0, 0.0, -1.0])
        axis = np.cross(down, d)
        sn, cs = np.linalg.norm(axis), float(down @ d)
        if sn < 1e-9:
            continue
        k = axis / sn
        K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]])
        Rm = np.eye(3) + sn * K + (1 - cs) * K @ K
        for n, _ in SEGMENTS:
            if n.endswith("_" + s) and n.split("_")[0] in ("upperarm", "forearm", "hand", "finger1", "finger2",
                                                         "finger3", "finger4", "thumb"):
                out[n] = Rm
    return out
