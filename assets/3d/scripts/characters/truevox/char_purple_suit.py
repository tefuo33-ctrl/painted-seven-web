"""Персонаж purple_suit: мужчина в фиолетовом костюме, тёмные очки. Ориентиры, материалы и правила раскраски."""
import numpy as np

# Материалы; аксессуары — отдельный модуль (очки, галстук, платок в кармане).
MATERIALS = ["skin", "hair", "glasses", "jacket", "shirt", "tie", "pocket_square", "trousers", "shoes"]
# Модули по материалу (вещи этих материалов не входят в модули частей тела).
MATERIAL_MODULES = {"accessories": ["glasses", "tie", "pocket_square"]}
ROOT_NAME = "PurpleSuit"
NOTES = ("Настоящие воксели по модели Tripo (assets/3d/scripts/characters/truevox). Цвет — в вершинах, "
         "материалы белые, перекраски нет. Вещи не утапливать слоями: это одна сплошная поверхность. "
         "Шарниры — те же имена, что у male_base; точки шарниров свои (руки уже, ноги короче): "
         "в анимациях только повороты. Глаза за очками не рисуются (у лиц эмоций только брови и рот).")
LABEL = "Мужчина в фиолетовом костюме"

# Ориентиры анатомии модели (метры игры; x > 0 — левая сторона персонажа, лицо к −y).
LANDMARKS = {
    "neck_z": 1.20,        # низ шеи: выше — голова (кроме воротника рубашки и пиджака)
    "armpit_z": 0.97,      # подмышка: ниже руки — отдельные куски
    "arm_split_x": 0.215,  # выше подмышки рука — всё, что дальше от середины
    "arm_min_z": 0.49,     # ниже рук нет (дальше — ноги)
    "arm_merge_min_z": 0.6,  # где рука срослась с телом: режем по arm_split_x + 0.02 выше этой высоты
    "mid_half_x": 0.05,    # середина тела (кусок среза с ней — туловище)
    "shoulder_z": 1.10,    # шарнир плеча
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
ARM_REST_TILT = False      # руки висят прямо, как у male_base


def thumb_mask(hand, X, Y, Z, AX, L):
    """Большой палец — внутренняя сторона кисти (ближе к телу), выше thumb_z."""
    return hand & (AX < L["thumb_inner_x"]) & (Z >= L["thumb_z"])


def classify(color, centers, seg, SEG_INDEX, MODULES):
    """Материал наружного кубика по цвету и части тела (цвет текстуры sRGB 0…255)."""
    r, g, b = (color[:, i].astype(float) for i in range(3))
    lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
    x, y, z = centers.T
    head = seg == SEG_INDEX["head"]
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


def fixup(segv, mat, exposed, centers, SEG_INDEX):
    """Перенос кубиков между частями после раскраски. Возвращает маску изменённых и их новые части."""
    head_i, torso_i = SEG_INDEX["head"], SEG_INDEX["torso"]
    # воротник и галстук выше шеи — у туловища (иначе крутились бы вместе с головой)
    move = (segv == head_i) & np.isin(mat, ["shirt", "jacket", "tie"]) & exposed
    segv[move] = torso_i
    # кисть — только кожа: манжета и рукав ниже запястья остаются у предплечья (одинаково у обеих рук)
    for side in ("L", "R"):
        hand_parts = [SEG_INDEX[f"{n}_{side}"] for n in ("hand", "finger1", "finger2", "finger3", "finger4", "thumb")]
        cuff = np.isin(segv, hand_parts) & exposed & (mat != "skin")
        segv[cuff] = SEG_INDEX[f"forearm_{side}"]
    return segv
