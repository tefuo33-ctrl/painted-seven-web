"""Персонаж young_woman: светлые длинные волосы с чёлкой, белая кофта, клетчатая юбка, белые гольфы, кеды.

Отличия от мужчины (что пришлось добавить ради её тела):
  * руки в покое отведены от тела на ~12° (иначе кисти ушли бы в юбку). Наклон хранится в шарнире плеча
    (ARM_REST_TILT): сами руки записаны «выпрямленными», и анимации male_base двигают их так же, как у мужчины;
  * длинные волосы ниже плеч и пряди у лица ниже подбородка — у туловища, а не у головы: при повороте и
    наклоне головы они не проходят сквозь плечи и грудь;
  * юбка выше шарнира бедра — у таза; ниже — у бёдер, в двух вариантах: «стоя» (колокол оригинала) и
    «сидя» (лежит на коленях, seated_skirt.py) — игра показывает вариант по позе;
  * глаза видны: они рисуются частью лица (моргание и эмоции), а кубики головы под ними — цвета кожи;
  * туловище длиннее, чем у оригинала, на 10 см (STRETCH, по слову Тима): сидя за столом у неё короткое
    туловище и длинные ноги, плечи были на 15 см ниже соседей, а руки в анимациях уходили в стол. Полоса
    0.76…1.02 м (верх юбки, живот, низ кофты) растянута, всё выше неё, а также руки целиком и голова, поднято
    на 10 см (pipeline.stretch_mesh). Ориентиры ниже — по оригиналу; LANDMARKS и FACE пересчитываются.
Новых шарниров нет: скелет тот же, что у всех персонажей.
"""
import numpy as np

MATERIALS = ["skin", "hair", "top", "skirt", "socks", "shoes"]
# Модули по материалу: юбка, длинные волосы и гольфы — отдельно от частей тела.
MATERIAL_MODULES = {"hair": ["hair"], "skirt": ["skirt"], "socks": ["socks"]}
ROOT_NAME = "YoungWoman"
NOTES = ("Настоящие воксели по модели Tripo (assets/3d/scripts/characters/truevox). Цвет — в вершинах, "
         "материалы белые, перекраски нет. Вещи не утапливать слоями: это одна сплошная поверхность. "
         "Шарниры — те же имена, что у male_base; точки шарниров свои: в анимациях только повороты. "
         "У M_upperarm_L/R есть поворот в покое (rest_rotation_xyzw): руки девушки в покое отведены от тела, "
         "а сами руки записаны выпрямленными — анимации ставят руки так же, как у male_base. "
         "Юбка ниже шарнира бедра — у бёдер, длинные волосы ниже плеч — у туловища. "
         "Глаза видны: глаза, веки и рот — части лица эмоций (моргание — сжатие глаз), "
         "кубики головы под ними — цвета кожи. Брови (под чёлкой их не видно) есть только в эмоциях.")
LABEL = "Девушка"

# Удлинение туловища: полоса z0…z1 растягивается на d, выше — сдвиг на d; руки (с кистями) и голова — сдвиг на d.
STRETCH = {"z0": 0.76, "z1": 1.02, "d": 0.10}
RIGID = ("upperarm", "forearm", "hand", "finger", "thumb", "head")
_ARM_KEYS = ("arm_min_z", "elbow_z", "wrist_z", "knuckle_z", "thumb_z")


def stretch_z(z):
    """Высота точки туловища после удлинения (метры игры)."""
    z0, z1, d = STRETCH["z0"], STRETCH["z1"], STRETCH["d"]
    z = np.asarray(z, float)
    out = np.where(z <= z0, z, np.where(z >= z1, z + d, z0 + (z - z0) * (z1 - z0 + d) / (z1 - z0)))
    return float(out) if out.ndim == 0 else out


_stretched = True


def Z(z):
    """Высота из оригинала → в текущей (удлинённой) модели."""
    return stretch_z(z) if _stretched else z


# ориентиры по оригиналу Tripo (до удлинения)
LANDMARKS_SOURCE = {
    "neck_z": 1.27,        # низ подбородка: выше — голова
    "head_xy": (0.0, 0.0),  # шарнир головы — середина шеи
    "hair_cut_z": 1.26,    # волосы ниже — у туловища (не задевают плечи при повороте головы)
    "hair_cut_front_z": 1.285,  # пряди у лица (спереди) — у туловища ниже подбородка: при наклоне головы вниз
    "hair_front_y": -0.02,      #   их концы не уходят в грудь
    "armpit_z": 1.03,
    "arm_split_x": 0.155,
    "arm_min_z": 0.60,     # ниже кончиков пальцев рук нет (дальше — юбка и ноги)
    "arm_merge_min_z": 9.0,  # руки нигде не срастаются с телом
    "mid_half_x": 0.05,
    "shoulder_z": 1.16,
    "elbow_z": 0.94,
    "wrist_z": 0.745,      # конец рукава
    "knuckle_z": 0.665,
    "thumb_z": 0.64,       # большой палец — спереди кисти (−y), выше этой высоты
    "thumb_front_y": -0.06,
    "waist_z": 0.92,       # шарнир туловища: верх юбки
    "pelvis_z": 0.82,
    "crotch_z": 0.74,      # граница таза и бёдер — по шарниру бедра (юбка ниже — у бёдер)
    "hip_z": 0.74,
    "knee_z": 0.40,        # чуть выше гольфов
    "ankle_z": 0.10,       # верх кед
    "skirt_hem_z": 0.565,
    "socks_top_z": 0.355,
}


def _landmarks(on):
    if not on:
        return dict(LANDMARKS_SOURCE)
    return {k: (v + STRETCH["d"] if k in _ARM_KEYS else stretch_z(v)) if k.endswith("_z") else v
            for k, v in LANDMARKS_SOURCE.items()}


LANDMARKS = _landmarks(True)
ARM_REST_TILT = True
SEATED_SKIRT = True        # нижняя часть юбки: вариант «стоя» (оригинал) и «сидя» (на коленях), seated_skirt.py


def thumb_mask(hand, X, Y, Z, AX, L):
    """Большой палец — спереди кисти (ладони смотрят к бёдрам)."""
    return hand & (Y < L["thumb_front_y"]) & (Z >= L["thumb_z"])


def classify(color, centers, seg, SEG_INDEX, MODULES):
    L = LANDMARKS
    r, g, b = (color[:, i].astype(float) for i in range(3))
    lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
    x, y, z = centers.T
    head = seg == SEG_INDEX["head"]
    arm = np.isin(seg, [SEG_INDEX[n] for n in MODULES["arms"]])
    leg = np.isin(seg, [SEG_INDEX[n] for n in ("shin_L", "shin_R", "foot_L", "foot_R")])
    skin = (r > 205) & (r - g > 40) & (g - b < 70) & (b > 85)
    hair = (r - b > 70) & (b < 110) & ~skin
    white = (lum > 175) & (r - b < 50)
    mat = np.full(len(color), "top", dtype=object)
    # голова: волосы и кожа (тёмное на лице — глаза и рот — тоже кожа: они рисуются частью лица)
    mat[head] = "skin"
    mat[head & hair] = "hair"
    mat[head & white & (z < L["neck_z"] + 0.02)] = "top"            # воротник
    # туловище и руки: кофта; кожа — живот, шея, кисти; волосы — пряди и длинные волосы
    body = ~head & (z >= L["waist_z"] - 0.01)
    mat[(body | arm) & skin] = "skin"
    mat[(body | arm) & hair & (z > Z(1.0))] = "hair"
    # юбка: всё между подолом и верхом юбки, кроме рук и кожи бёдер
    skirt_zone = ~head & ~arm & (z >= L["skirt_hem_z"]) & (z < L["waist_z"] - 0.01)
    mat[skirt_zone] = "skirt"
    # ноги ниже юбки: кожа, гольфы, кеды
    legs = ~head & ~arm & (z < L["skirt_hem_z"])
    mat[legs] = "skin"
    mat[legs & (z < L["socks_top_z"])] = "socks"
    mat[legs & (z < L["ankle_z"])] = "shoes"
    return mat


def fixup(segv, mat, exposed, centers, SEG_INDEX):
    L = LANDMARKS
    z = centers[:, 2]
    head_i, torso_i, pelvis_i = SEG_INDEX["head"], SEG_INDEX["torso"], SEG_INDEX["pelvis"]
    arms = [SEG_INDEX[f"{n}_{s}"] for s in "LR" for n in ("upperarm", "forearm", "hand", "finger1", "finger2",
                                                          "finger3", "finger4", "thumb")]
    # воротник кофты выше шеи — у туловища
    segv[(segv == head_i) & (mat == "top") & exposed] = torso_i
    # волосы ниже среза и пряди, попавшие к рукам, — у туловища
    y = centers[:, 1]
    low = (z < L["hair_cut_z"]) | ((y < L["hair_front_y"]) & (z < L["hair_cut_front_z"]))
    segv[(mat == "hair") & low & ((segv == head_i) | np.isin(segv, arms))] = torso_i
    # юбка выше шарнира туловища — у таза; кофта у таза — у туловища
    segv[(segv == torso_i) & (mat == "skirt")] = pelvis_i
    segv[(segv == pelvis_i) & (mat == "top")] = torso_i
    # кисть — только кожа: рукав ниже запястья — у предплечья
    for side in ("L", "R"):
        hand_parts = [SEG_INDEX[f"{n}_{side}"] for n in ("hand", "finger1", "finger2", "finger3", "finger4", "thumb")]
        cuff = np.isin(segv, hand_parts) & exposed & (mat != "skin")
        segv[cuff] = SEG_INDEX[f"forearm_{side}"]
    return segv


# Лицо: черты берутся с текстуры (картинка лица 1 мм) и рисуются частью лица для эмоций.
FACE_SOURCE = {
    "window": (-0.13, 0.12, 1.32, 1.50),   # x0, x1, z0, z1 (метры игры, по оригиналу)
    "center_x": -0.005,                    # середина лица (между глазами и по рту)
    "lid_z": 1.459,                        # середина тёмного верхнего века
    "brow_color": "#6b3f17",
}


def _face(on):
    f = dict(FACE_SOURCE)
    if on:
        x0, x1, z0, z1 = f["window"]
        f["window"] = (x0, x1, stretch_z(z0), stretch_z(z1))
        f["lid_z"] = stretch_z(f["lid_z"])
    return f


FACE = _face(True)


def set_stretched(on):
    """Ориентиры и лицо — по оригиналу (False: разметка частей до удлинения) или по удлинённой модели (True).
    Словари меняются на месте: segment.LANDMARKS — тот же объект."""
    global _stretched
    _stretched = on
    LANDMARKS.clear()
    LANDMARKS.update(_landmarks(on))
    FACE.clear()
    FACE.update(_face(on))


def face_classes(img, XX, ZZ):
    """Классы пикселей картинки лица: 'L' веко, 'W' белок, 'P' радужка и зрачок, 'D' тёмный зрачок,
    'M' рот, 's' кожа, '.' прочее."""
    r, g, b = (img[..., i].astype(int) for i in range(3))
    lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
    cls = np.full(img.shape[:2], ".", "U1")
    hair = (r > 150) & (g > 100) & (r - b > 90) & (g - b > 50) & (lum < 175)
    skin = (r > 200) & (g > 130) & (r - g > 30) & (r - b > 60) & ~hair
    cls[skin] = "s"
    eyezone = (ZZ > Z(1.405)) & (ZZ < Z(1.47)) & (np.abs(XX + 0.005) > 0.02) & (np.abs(XX + 0.005) < 0.1)
    white = eyezone & (lum > 200) & ((r - b) < 45)
    dark = eyezone & (lum < 75) & (r >= g)
    lid = dark & (ZZ >= Z(1.451))
    pupil = dark & ~lid
    iris = eyezone & ~dark & ~white & ~skin & ~hair
    mouth = (ZZ > Z(1.347)) & (ZZ < Z(1.365)) & (np.abs(XX) < 0.06) & (r - g > 60) & (r > 170)
    cls[white] = "W"
    cls[iris] = "P"
    cls[pupil] = "D"
    cls[lid] = "L"
    cls[mouth] = "M"
    return cls
