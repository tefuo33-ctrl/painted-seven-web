"""Юбка «сидя»: нижняя часть юбки, лежащая на коленях, — для посадки за столом.

Юбка-колокол оригинала держится на бёдрах. Когда бёдра поворачиваются вперёд на 1.3 рад (посадка в игре),
перед колокола встаёт горбом над коленями, а зад уходит под сиденье: жёсткий поворот не может «уложить»
ткань. Поэтому у нижней части юбки два варианта (вещи *_skirt_standing и *_skirt_seated; игра показывает
нужный по позе):
  * стоя — кубики оригинала (колокол ниже шарнира бедра);
  * сидя — слой в один кубик поверх бёдер (сверху и с боков, между коленями — провисает мостиком) длиной как
    юбка спереди. Кубики стоят по сетке в позе «сидя» (ровные, как всё остальное), записаны в системе бедра.
    Цвет — клетка юбки: тексель переда юбки на той же высоте от пояса и том же x.
"""
import numpy as np

SIT = -1.3                                   # поворот бёдер при посадке (glTF x; character.ts)


def rot_x(a):
    c, s = np.cos(a), np.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])


def build(seg_index, color, idx, mat, segv, og, pitch, shape, piv, L):
    """Кубики юбки «сидя»: (ijk в сетке позы «сидя», цвет, номер части). og, pitch, shape — сетка пресета."""
    R = rot_x(SIT)
    d = R @ np.array([0.0, 0.0, -1.0])                    # ось бедра сидя (вперёд и чуть вниз)
    up = R @ np.array([0.0, -1.0, 0.0])                   # бывший перед бедра — теперь верх
    hip = {s: np.array(piv[f"thigh_{s}"]) for s in ("L", "R")}
    h0 = (hip["L"] + hip["R"]) / 2
    X = abs(hip["L"][0] - hip["R"][0]) / 2                # полрасстояния между бёдрами
    length = L["hip_z"] - L["skirt_hem_z"]                 # длина юбки ниже шарнира бедра (спереди)
    r0, r1 = L.get("thigh_r_hip", 0.075), L.get("thigh_r_hem", 0.062)
    xs = og[0] + (np.arange(shape[0]) + 0.5) * pitch
    ys = og[1] + (np.arange(shape[1]) + 0.5) * pitch
    zs = og[2] + (np.arange(shape[2]) + 0.5) * pitch
    Xg, Yg, Zg = np.meshgrid(xs, ys, zs, indexing="ij")
    rel = np.stack([Yg - h0[1], Zg - h0[2]], -1)          # в плоскости yz (оба бедра на одной оси)
    s = rel @ d[1:]
    dyz = np.linalg.norm(rel - s[..., None] * d[1:], axis=-1)
    u = rel @ up[1:]                                      # высота над осью бедра (вверх по бывшему переду)
    r = r0 + (r1 - r0) * np.clip(s / length, 0, 1)
    half = X + np.sqrt(np.clip(r ** 2 - dyz ** 2, 0, None))
    inside = (s >= -pitch) & (s <= length + pitch) & (dyz <= r) & (np.abs(Xg) <= half)
    from scipy import ndimage as nd
    grown = nd.binary_dilation(inside, structure=np.ones((3, 3, 3), bool))
    drape = grown & ~inside & (s >= 0) & (s <= length) & (u >= -0.1 * r)   # бока — не ниже оси бедра (ниже — сиденье)
    # цвет: перед юбки (стоя) — первый наружный кубик юбки по y в столбце (x, z)
    skirt = np.isin(segv, [seg_index[n] for n in ("pelvis", "thigh_L", "thigh_R")]) & (mat == "skirt")
    sk = np.zeros(shape, bool)
    sk[tuple(idx[skirt].T)] = True
    front = np.argmax(sk, axis=1)
    has = sk.any(1)
    where = {tuple(v): n for n, v in enumerate(idx.tolist())}
    cells = np.argwhere(drape)
    out_c, out_s = [], []
    i_ok = np.flatnonzero(has.any(1))
    for i, j, k in cells:
        z_st = L["hip_z"] - s[i, j, k]                    # высота той же точки юбки стоя
        ks = int(np.clip(np.floor((z_st - og[2]) / pitch), 0, shape[2] - 1))
        ii = int(np.clip(i, i_ok.min(), i_ok.max()))
        rows = np.flatnonzero(has.any(0))
        if not has[:, ks].any():                       # у подола ряда юбки нет — ближайший ряд с юбкой
            ks = int(rows[np.argmin(np.abs(rows - ks))])
        col_has = np.flatnonzero(has[:, ks])
        if not has[ii, ks]:
            ii = int(col_has[np.argmin(np.abs(col_has - ii))])
        n = where[(ii, int(front[ii, ks]), ks)]
        out_c.append(color[n])
        out_s.append(seg_index["thigh_L" if xs[i] > 0 else "thigh_R"])
    return cells.astype(np.int16), np.array(out_c, np.uint8).reshape(-1, 3), np.array(out_s, np.int16), inside
