"""Лицо по текстуре: глаза, веки и рот оригинала → клетки пресета → лица эмоций (части лица в игре).

Для персонажей с видимыми глазами (char_<имя>.FACE). Черты лица оригинала снимаются картинкой 1 мм (вид
спереди, ближайшая к зрителю точка поверхности), каждый пиксель получает класс (char_<имя>.face_classes).
Раскладка на клетки пресета (кубики пресета, тот же шаг):
  * веко — ряд клеток, где середина тёмного верхнего века; под ним — ряды глаза (белок и зрачок);
  * столбцы глаза — где белок и радужка покрывают не меньше 40 % клетки (у века или под ним); ряды глаза —
    где они покрывают в среднем ≥ 30 %; зрачок — столбцы с радужкой ≥ 50 %;
  * рот — ряд, где рта больше всего, столбцы — где рот покрывает ≥ 40 % клетки в этом ряду.
Цвета — точные тексели оригинала (самый частый цвет класса), без усреднения.
Кубики головы под глазами и ртом (везде, где их видно на текстуре) перекрашиваются в кожу: глаза и рот рисует только лицо эмоции, поэтому
моргание (сжатие глаз по высоте) открывает кожу — глаз закрывается.
"""
import numpy as np

RES = 0.001                                         # картинка лица: 1 мм на пиксель


def face_image(V, T, UV, tex, center, scale, window):
    """Вид спереди на окно лица: цвет ближайшей к зрителю (−y) точки поверхности. V — в единицах Tripo."""
    from voxelize import surface_samples
    x0, x1, z0, z1 = window
    G = (V - np.asarray(center)) * scale
    c = G[T].mean(1)
    sel = (c[:, 2] > z0 - 0.02) & (c[:, 2] < z1 + 0.02) & (c[:, 0] > x0 - 0.02) & (c[:, 0] < x1 + 0.02) & \
        (c[:, 1] < 0.02)
    pts, cols = surface_samples(G, T[sel], UV[sel], tex, RES * 0.4)
    W, H = int(round((x1 - x0) / RES)), int(round((z1 - z0) / RES))
    ix = ((pts[:, 0] - x0) / RES).astype(int)
    iz = ((z1 - pts[:, 2]) / RES).astype(int)
    ok = (ix >= 0) & (ix < W) & (iz >= 0) & (iz < H)
    ix, iz, y, cc = ix[ok], iz[ok], pts[ok, 1], cols[ok]
    order = np.argsort(-y)                          # ближние (меньший y) пишутся последними
    img = np.zeros((H, W, 3), np.uint8)
    img[iz[order], ix[order]] = cc[order]
    X = x0 + (np.arange(W) + 0.5) * RES
    Z = z1 - (np.arange(H) + 0.5) * RES
    XX, ZZ = np.meshgrid(X, Z)
    return img, XX, ZZ


def _mode_color(img, mask):
    cols = img[mask].reshape(-1, 3)
    if not len(cols):
        return None
    vals, cnt = np.unique(cols, axis=0, return_counts=True)
    return [int(v) for v in vals[np.argmax(cnt)]]


def layout(img, XX, ZZ, cls, og, pitch, shape, cfg):
    """Раскладка черт лица на клетки пресета (номера столбцов i по x и рядов k по z сетки пресета)."""
    i_of = lambda x: int(np.floor((x - og[0]) / pitch))
    k_of = lambda z: int(np.floor((z - og[2]) / pitch))
    ci = ((XX - og[0]) // pitch).astype(int)
    ck = ((ZZ - og[2]) // pitch).astype(int)
    cells_per = (pitch / RES) ** 2

    def cover(mask):
        out = {}
        ii, kk = ci[mask], ck[mask]
        for (i, k), n in zip(*np.unique(np.stack([ii, kk], 1), axis=0, return_counts=True)):
            out[(int(i), int(k))] = n / cells_per
        return out

    eye_any = np.isin(cls, ["L", "W", "P", "D"])
    iris = np.isin(cls, ["P", "D"])
    k_lid = k_of(cfg["lid_z"])
    eyes = []
    for side in (-1, 1):                            # −1 — правый глаз персонажа (x < 0)
        m = eye_any & ((XX - cfg["center_x"]) * side > 0)
        cov = cover(m)
        cov_iris = cover(iris & ((XX - cfg["center_x"]) * side > 0))
        cov_eye = cover(np.isin(cls, ["W", "P", "D"]) & ((XX - cfg["center_x"]) * side > 0))
        cand = sorted({i for (i, k), f in cov_eye.items() if f >= 0.4 and k in (k_lid, k_lid - 1)})
        rows = [k for k in range(k_lid - 1, k_lid - 8, -1)
                if np.mean([cov_eye.get((i, k), 0) for i in cand]) >= 0.3]
        rows = [k for n, k in enumerate(rows) if k == k_lid - 1 - n] or [k_lid - 1]   # подряд под веком
        frac = {i: np.mean([cov_iris.get((i, k), 0) for k in rows]) for i in cand}
        best = max(cand, key=lambda i: frac[i])
        pupil = [best]                              # зрачок — сплошной кусок столбцов вокруг самого тёмного
        for step in (-1, 1):
            i = best + step
            while frac.get(i, 0) >= 0.5:
                pupil.append(i)
                i += step
        pupil.sort()
        # ширина глаза — по оригиналу (одинаковая у обоих глаз), зрачок — посередине
        xs = XX[np.isin(cls, ["W", "P", "D"]) & ((XX - cfg["center_x"]) * side > 0)]
        eyes.append({"rows": rows, "pupil": pupil, "width": float(np.percentile(xs, 98) - np.percentile(xs, 2))})
    n = max(2, int(round(np.mean([e["width"] for e in eyes]) / pitch)))     # оба глаза одной ширины
    for e in eyes:
        start = int(round(np.mean(e["pupil"]) - (n - 1) / 2))
        e["cols"] = list(range(start, start + n))
        e["inner"] = min(e["cols"], key=lambda i: abs((og[0] + (i + 0.5) * pitch) - cfg["center_x"]))
        if n == 2:                                  # глаз в две клетки: зрачок у переносицы у обоих глаз
            e["pupil"] = [e["inner"]]
        e["pupil"] = [i for i in e["pupil"] if i in e["cols"]] or [e["inner"]]
        del e["width"]
    mcov = cover(cls == "M")
    rows_m = {}
    for (i, k), f in mcov.items():
        rows_m[k] = rows_m.get(k, 0) + f
    k_mouth = max(rows_m, key=rows_m.get)
    mouth_cols = sorted(i for (i, k), f in mcov.items() if k == k_mouth and f >= 0.4)
    if not mouth_cols:
        mouth_cols = [max((i for (i, k) in mcov if k == k_mouth), key=lambda i: mcov[(i, k_mouth)])]
    colors = {"lid": _mode_color(img, cls == "L"), "white": _mode_color(img, cls == "W"),
              "pupil": _mode_color(img, cls == "D"), "iris": _mode_color(img, cls == "P"),
              "mouth": _mode_color(img, cls == "M"), "skin": _mode_color(img, cls == "s"),
              "brow": [int(cfg["brow_color"][j:j + 2], 16) for j in (1, 3, 5)]}
    # клетки головы, где на текстуре есть глаз или рот (хоть 12 %): их кубики — цвета кожи, иначе нарисованный
    # глаз просвечивал бы при моргании и в эмоциях с другой формой глаз
    clear = sorted([int(i), int(k)] for (i, k), f in cover(eye_any | (cls == "M")).items() if f >= 0.12)
    return {"lid_row": k_lid, "eyes": eyes, "mouth_row": int(k_mouth), "mouth_cols": [int(i) for i in mouth_cols],
            "colors": colors, "clear": clear}


def painted_cells(lay):
    """Клетки (i, k), где на голове нарисованы глаза и рот (их кубики перекрашиваются в кожу)."""
    out = set()
    for e in lay["eyes"]:
        for i in e["cols"]:
            for k in [lay["lid_row"]] + e["rows"]:
                out.add((i, k))
    for i in lay["mouth_cols"]:
        out.add((i, lay["mouth_row"]))
    out |= {tuple(c) for c in lay.get("clear", [])}
    return out


# ---------------------------------------------------------------------------------------------------------
# Эмоции: из раскладки спокойного лица. Каждая — набор клеток (i, k) → (материал, цвет sRGB).
# Материалы — как у прежних персонажей (игра раскладывает лицо на брови, глаза и рот по имени материала).
# ---------------------------------------------------------------------------------------------------------
LID, WHITE, PUPIL = "Vox_BlockLid", "Vox_BlockEyeWhite", "Vox_BlockPupil"
MOUTH, MOUTH_IN, TEETH, BROW = "Vox_BlockMouth", "Vox_BlockMouthIn", "Vox_BlockTeeth", "Vox_BlockBrow"
MOUTH_IN_COLOR = [122, 22, 22]
TEETH_COLOR = [240, 236, 228]


def _eye(cells, lay, e, mode, side):
    c = lay["colors"]
    cols, rows, lid = e["cols"], e["rows"], lay["lid_row"]
    outer = max(cols, key=lambda i: abs(i - e["inner"]))
    inner = e["inner"]
    if mode == "closed":                            # смех: дуга ∩ — веко посередине, края ниже
        for i in cols:
            k = lid - 1 if i in (inner, outer) and len(cols) >= 3 else lid
            cells[(i, k)] = (LID, c["lid"])
        return
    lid_k = lid + 1 if mode == "wide" else lid
    eye_rows = ([lid] if mode == "wide" else []) + list(rows)
    squint_one = mode == "squint" and len(eye_rows) == 1
    if mode == "squint" and len(eye_rows) > 1:      # улыбка: нижний ряд глаза уходит (щёки)
        eye_rows = eye_rows[:-1]
    if mode == "half":
        if len(eye_rows) > 1:                       # скука, уверенность: веко опущено на ряд
            cells.update({(i, eye_rows[0]): (LID, c["lid"]) for i in cols})
            eye_rows = eye_rows[1:]
        else:                                       # глаз в один ряд: тяжёлое веко закрывает белок у виска
            cells[(outer, eye_rows[0])] = (LID, c["lid"])
    for i in cols:
        cells[(i, lid_k)] = (LID, c["lid"])
    if mode == "angry":                             # злость: веко опущено к переносице
        cells[(inner, eye_rows[0])] = (LID, c["lid"])
    if mode == "sad":                               # грусть: веко опущено к виску
        cells[(outer, eye_rows[0])] = (LID, c["lid"])
    pupil = e["pupil"]
    for i in cols:
        for k in eye_rows:
            if (i, k) in cells:
                continue
            p = i in pupil and not (mode == "wide" and k == eye_rows[0] and len(eye_rows) > 1)
            if squint_one and not p:
                continue                            # глаз в один ряд: при улыбке белок уходит, зрачок щёлкой
            cells[(i, k)] = (PUPIL, c["pupil"]) if p else (WHITE, c["white"])


def _mouth(cells, lay, mode):
    c = lay["colors"]
    cols, k = list(lay["mouth_cols"]), lay["mouth_row"]
    while len(cols) < 3:                            # для фигур нужны хотя бы 3 клетки
        cols = cols + [cols[-1] + 1] if len(cols) % 2 else [cols[0] - 1] + cols
    a, b = cols[0], cols[-1]
    mid = cols[1:-1]
    M = (MOUTH, c["mouth"])
    if mode == "neutral":
        for i in lay["mouth_cols"]:
            cells[(i, k)] = M
    elif mode == "smile":                           # уголки вверх
        for i in mid:
            cells[(i, k)] = M
        cells[(a - (len(cols) < 4), k + 1)] = M
        cells[(b + (len(cols) < 4), k + 1)] = M
    elif mode == "sad":                             # уголки вниз
        for i in mid:
            cells[(i, k)] = M
        cells[(a, k - 1)] = M
        cells[(b, k - 1)] = M
    elif mode == "angry":                           # сжатый рот, уголки вниз
        for i in cols:
            cells[(i, k)] = M
        cells[(a, k - 1)] = M
        cells[(b, k - 1)] = M
    elif mode == "laugh":                           # открытый: зубы сверху, внутри темно
        for i in cols:
            cells[(i, k)] = (TEETH, TEETH_COLOR) if i in mid else M
        for i in mid:
            cells[(i, k - 1)] = (MOUTH_IN, MOUTH_IN_COLOR)
        cells[(a, k + 1)] = M
        cells[(b, k + 1)] = M
    elif mode == "furious":                         # оскал: два ряда зубов, уголки вниз
        for i in cols:
            cells[(i, k)] = (TEETH, TEETH_COLOR)
            cells[(i, k - 1)] = (MOUTH_IN, MOUTH_IN_COLOR) if i in mid else M
        cells[(a - 1, k - 1)] = M
        cells[(b + 1, k - 1)] = M
    elif mode in ("surprised", "shocked"):          # «о»: тёмная середина, шире и выше — испуг
        w = mid if mode == "surprised" else cols
        for i in w:
            cells[(i, k)] = (MOUTH_IN, MOUTH_IN_COLOR)
            cells[(i, k - 1)] = (MOUTH_IN, MOUTH_IN_COLOR)
        if mode == "shocked":
            for i in mid:
                cells[(i, k - 2)] = (MOUTH_IN, MOUTH_IN_COLOR)
                cells[(i, k + 1)] = (TEETH, TEETH_COLOR)
    elif mode == "smirk":                           # ухмылка: левый уголок вверх
        for i in cols[:-1]:
            cells[(i, k)] = M
        cells[(b, k + 1)] = M
    elif mode == "unimpressed":                     # ровная короткая линия
        for i in cols[1:]:
            cells[(i, k)] = M
    elif mode == "confident":                       # лёгкая ухмылка
        for i in cols[1:-1]:
            cells[(i, k)] = M
        cells[(b, k)] = M
        cells[(b + 1, k + 1)] = M


def _brows(cells, lay, mode):
    """Брови под чёлкой не видны; в эмоциях — короткие черты над веком (выше — над чёлкой)."""
    c = lay["colors"]
    B = (BROW, c["brow"])
    k1, k2 = lay["lid_row"] + 1, lay["lid_row"] + 2
    for e in lay["eyes"]:
        inner = e["inner"]
        step = 1 if max(e["cols"]) > inner else -1     # от переносицы к виску
        i_in, i_out = inner, inner + step
        if mode == "angry":
            cells[(i_in, k1)] = B
            cells[(i_out, k2)] = B
            cells[(i_out + step, k2)] = B
        elif mode == "sad":
            cells[(i_in, k2)] = B
            cells[(i_out, k1)] = B
            cells[(i_out + step, k1)] = B
        elif mode == "surprised":
            for i in (i_in, i_out, i_out + step):
                cells[(i, k2)] = B
        elif mode == "smirk" and step > 0:             # одна бровь вверх
            for i in (i_in, i_out, i_out + step):
                cells[(i, k2)] = B


# эмоция: (брови, глаза, рот)
EMOTIONS = {
    "neutral": (None, "open", "neutral"),
    "smile": (None, "squint", "smile"),
    "laugh": (None, "closed", "laugh"),
    "angry": ("angry", "angry", "angry"),
    "sad": ("sad", "sad", "sad"),
    "surprised": ("surprised", "wide", "surprised"),
    "smirk": ("smirk", "open", "smirk"),
    "unimpressed": (None, "half", "unimpressed"),
    "furious": ("angry", "angry", "furious"),
    "shocked": ("surprised", "wide", "shocked"),
    "confident": (None, "half", "confident"),
}


def emotion_cells(lay):
    out = {}
    for emo, (brow, eyes, mouth) in EMOTIONS.items():
        cells = {}
        for n, e in enumerate(lay["eyes"]):
            _eye(cells, lay, e, eyes, n)
        _mouth(cells, lay, mouth)
        if brow:
            _brows(cells, lay, brow)
        out[emo] = {k: (m, list(c)) for k, (m, c) in cells.items()}
    return out
