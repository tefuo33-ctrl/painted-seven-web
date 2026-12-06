"""Части тела (общий скелет) и материалы каждого кубика.

Скелет — тот же, что у прежних персонажей (имена и иерархия шарниров male_base: на них работают все анимации
игры). Точки шарниров — по анатомии модели Tripo (метры игры, см. LANDMARKS). Границы частей — плоскости
через суставы; где граница на оригинале не видна (пальцы у кисти-«варежки»), она взята из раскладки пальцев
скелета и правится вручную в data/<имя>_overrides.json.
"""
import json
import os

import numpy as np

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
# Материалы; аксессуары — отдельный модуль (очки, галстук, платок в кармане).
MATERIALS = ["skin", "hair", "glasses", "jacket", "shirt", "tie", "pocket_square", "trousers", "shoes"]
ACCESSORIES = {"glasses", "tie", "pocket_square"}

# Ориентиры анатомии модели (метры игры; x > 0 — левая сторона персонажа, лицо к −y).
LANDMARKS = {
    "neck_z": 1.20,        # низ шеи: выше — голова (кроме воротника рубашки и пиджака)
    "armpit_z": 0.97,      # подмышка: ниже руки — отдельные куски
    "arm_split_x": 0.215,  # выше подмышки рука — всё, что дальше от середины
    "elbow_z": 0.89,
    "wrist_z": 0.675,      # верх кисти (ниже — кожа кисти; манжета — у предплечья)
    "knuckle_z": 0.60,     # костяшки: ниже — пальцы
    "thumb_inner_x": 0.255,  # большой палец — внутренняя сторона кисти (ближе к телу)
    "thumb_z": 0.59,
    "waist_z": 0.70,       # шарнир туловища (поясница)
    "pelvis_z": 0.60,
    "crotch_z": 0.49,
    "hip_z": 0.50,
    "knee_z": 0.27,
    "ankle_z": 0.06,
}


def _hex(c):
    return "#%02x%02x%02x" % tuple(int(v) for v in c)


def classify(color, centers, seg):
    """Материал наружного кубика по цвету и части тела (цвет текстуры sRGB 0…255)."""
    r, g, b = (color[:, i].astype(float) for i in range(3))
    lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
    x, y, z = centers.T
    head = seg == SEG_INDEX["head"]
    arm = np.isin(seg, [SEG_INDEX[n] for n in MODULES["arms"]])
    leg = np.isin(seg, [SEG_INDEX[n] for n in ("thigh_L", "thigh_R", "shin_L", "shin_R", "foot_L", "foot_R")])
    skin = (r > 150) & (g > 95) & (r > b + 50) & (g > b + 20)
    grey = (np.max(color, 1).astype(float) - np.min(color, 1)) < 30
    white = ((lum > 150) | ((lum > 105) & grey)) & ~skin        # рубашка и манжеты (в тени — серые)
    navy = (b > r + 4) & (lum < 120)
    dark = lum < 45
    mat = np.full(len(color), "jacket", dtype=object)
    # голова: кожа / очки / волосы
    hair = head & ~skin
    glasses = head & (y < -0.10) & (z > 1.37) & (z < 1.49) & (lum < 110) & ~skin
    mat[hair] = "hair"
    mat[glasses] = "glasses"
    mat[head & skin] = "skin"
    mat[head & white & (z < 1.25)] = "shirt"       # уголки воротника у шеи
    # туловище, таз, руки
    body = ~head & ~leg
    mat[body & white] = "shirt"
    mat[body & navy & (np.abs(x) < 0.07)] = "tie"
    mat[body & skin] = "skin"
    pocket = body & white & (x > 0.05) & (x < 0.2) & (z > 0.95) & (z < 1.1) & (y < -0.05)
    mat[pocket] = "pocket_square"
    # ноги
    mat[leg] = "trousers"
    mat[leg & (z < 0.06) & dark] = "shoes"
    mat[leg & (z < 0.04)] = "shoes"
    return mat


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
            if zs[k] >= L["armpit_z"] or zs[k] < L["crotch_z"]:
                continue
            lab, n = nd.label(occ[:, :, k])
            mid = set(np.unique(lab[np.abs(xs) < 0.05, :][:, :]).tolist()) - {0}
            for l in range(1, n + 1):
                if l not in mid:
                    arm[:, :, k] |= lab == l
            # кусок, где рука срослась с телом: режем по arm_split_x + 0.02
            arm[:, :, k] |= (occ[:, :, k] & (np.abs(xs)[:, None] >= L["arm_split_x"] + 0.02)) & (zs[k] > 0.6)
    except ImportError:
        arm = (AX >= L["arm_split_x"] + 0.02) & (Z < L["armpit_z"]) & (Z >= L["crotch_z"])
    arm |= (AX >= L["arm_split_x"]) & (Z >= L["armpit_z"]) & (Z < L["neck_z"])
    arm &= occ
    put(arm & (Z >= L["elbow_z"]), "upperarm_")
    put(arm & (Z < L["elbow_z"]) & (Z >= L["wrist_z"]), "forearm_")
    hand = arm & (Z < L["wrist_z"])
    thumb = hand & (AX < L["thumb_inner_x"]) & (Z >= L["thumb_z"])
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
    P["head"] = (hx, hy, L["neck_z"])
    for s in ("L", "R"):
        ax, ay = center([f"upperarm_{s}"], L["elbow_z"], L["armpit_z"] + 0.06)
        P[f"upperarm_{s}"] = (ax, ay, 1.10)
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
