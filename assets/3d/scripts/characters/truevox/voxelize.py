"""Настоящая вокселизация модели Tripo: сетка, заполнение внутри, цвет каждого кубика — с поверхности оригинала.

Работает на чистом numpy (+ scipy, если есть) — вне Blender, по кэшу меша из export_mesh.py.

Как считается:
  1. Твёрдое тело. Модель Tripo замкнута (каждое ребро — ровно у двух треугольников), поэтому «внутри или снаружи»
     решается чётностью: вертикальный луч через центр клетки пересекает поверхность; между 1-м и 2-м, 3-м и 4-м
     пересечением — внутри. Считается на мелкой сетке (SUB клеток на сторону кубика).
  2. Кубик занят, если внутри модели не меньше FILL его объёма (по мелкой сетке). Так тело не толстеет и не худеет.
  3. Цвет кубика — цвет текстуры в ближайшей к центру кубика точке поверхности оригинала (один тексель, без
     усреднения и размытия). Внутренние кубики берут цвет ближайшего наружного (их не видно, но цвет нужен в данных).
Каждый пресет считается заново из оригинала, а не из другого пресета.
"""
import numpy as np

try:
    from scipy.spatial import cKDTree
except ImportError:                                   # Blender без scipy — медленнее, но работает
    cKDTree = None


def load_mesh(path):
    d = np.load(path)
    return d["verts"].astype(np.float64), d["tris"].astype(np.int64), d["tri_uv"].astype(np.float64), d["tex"]


def solid_parity(V, T, origin, pitch, shape):
    """Занятость клеток (центр внутри замкнутой модели) — чётность пересечений вертикальных лучей."""
    nx, ny, nz = shape
    P = V[T]                                          # (n, 3, 3)
    ox, oy, oz = origin
    lo = P.min(1)
    hi = P.max(1)
    ix0 = np.ceil((lo[:, 0] - ox) / pitch - 0.5).astype(np.int64)
    ix1 = np.floor((hi[:, 0] - ox) / pitch - 0.5).astype(np.int64)
    iy0 = np.ceil((lo[:, 1] - oy) / pitch - 0.5).astype(np.int64)
    iy1 = np.floor((hi[:, 1] - oy) / pitch - 0.5).astype(np.int64)
    cx = np.maximum(ix1 - ix0 + 1, 0)
    cy = np.maximum(iy1 - iy0 + 1, 0)
    cnt = cx * cy
    tid = np.repeat(np.arange(len(T)), cnt)
    k = np.arange(cnt.sum()) - np.repeat(np.cumsum(cnt) - cnt, cnt)
    ix = ix0[tid] + k % cx[tid]
    iy = iy0[tid] + k // cx[tid]
    px = ox + (ix + 0.5) * pitch
    py = oy + (iy + 0.5) * pitch
    a, b, c = P[tid, 0], P[tid, 1], P[tid, 2]
    # 2D-барицентрические координаты точки (px, py) в проекции треугольника
    d = (b[:, 1] - c[:, 1]) * (a[:, 0] - c[:, 0]) + (c[:, 0] - b[:, 0]) * (a[:, 1] - c[:, 1])
    ok = np.abs(d) > 1e-18
    with np.errstate(divide="ignore", invalid="ignore"):
        w0 = ((b[:, 1] - c[:, 1]) * (px - c[:, 0]) + (c[:, 0] - b[:, 0]) * (py - c[:, 1])) / d
        w1 = ((c[:, 1] - a[:, 1]) * (px - c[:, 0]) + (a[:, 0] - c[:, 0]) * (py - c[:, 1])) / d
    w2 = 1 - w0 - w1
    # полуоткрытое правило на рёбрах: точка ровно на общем ребре засчитывается одному треугольнику
    inside = ok & (w0 >= 0) & (w1 >= 0) & (w2 >= 0) & ~((w0 == 0) | (w1 == 0) | (w2 == 0))
    zc = w0 * a[:, 2] + w1 * b[:, 2] + w2 * c[:, 2]
    ix, iy, zc = ix[inside], iy[inside], zc[inside]
    good = (ix >= 0) & (ix < nx) & (iy >= 0) & (iy < ny)
    col = ix[good] * ny + iy[good]
    zc = zc[good]
    order = np.lexsort((zc, col))
    col, zc = col[order], zc[order]
    # номер пересечения внутри своего столбца
    start = np.r_[0, np.flatnonzero(np.diff(col)) + 1]
    run = np.diff(np.r_[start, len(col)])
    rank = np.arange(len(col)) - np.repeat(start, run)
    odd = int((run % 2 == 1).sum())
    enter = rank % 2 == 0
    z_in = zc[enter]
    z_out = np.r_[zc[1:], 0][enter]
    c_in = col[enter]
    k0 = np.clip(np.ceil((z_in - oz) / pitch - 0.5).astype(np.int64), 0, nz)
    k1 = np.clip(np.floor((z_out - oz) / pitch - 0.5).astype(np.int64) + 1, 0, nz)
    diff = np.zeros((nx * ny, nz + 1), np.int16)
    keep = k1 > k0
    np.add.at(diff, (c_in[keep], k0[keep]), 1)
    np.add.at(diff, (c_in[keep], k1[keep]), -1)
    occ = np.cumsum(diff[:, :nz], axis=1) > 0
    return occ.reshape(nx, ny, nz), odd


def surface_samples(V, T, UV, tex, step):
    """Точки на поверхности оригинала с шагом ≤ step и цвет текстуры в каждой (ближайший тексель)."""
    P = V[T]
    e = np.maximum.reduce([np.linalg.norm(P[:, 1] - P[:, 0], axis=1), np.linalg.norm(P[:, 2] - P[:, 1], axis=1),
                           np.linalg.norm(P[:, 0] - P[:, 2], axis=1)])
    n = np.maximum(np.ceil(e / step).astype(np.int64), 1)
    pts, uvs = [], []
    for m in np.unique(n):
        idx = np.flatnonzero(n == m)
        i, j = np.meshgrid(np.arange(m + 1), np.arange(m + 1), indexing="ij")
        sel = i + j <= m
        bi = (i[sel] / m)[None, :, None]
        bj = (j[sel] / m)[None, :, None]
        bk = 1 - bi - bj
        pts.append((P[idx, 0][:, None] * bk + P[idx, 1][:, None] * bi + P[idx, 2][:, None] * bj).reshape(-1, 3))
        u = UV[idx]
        uvs.append((u[:, 0][:, None] * bk + u[:, 1][:, None] * bi + u[:, 2][:, None] * bj).reshape(-1, 2))
    pts = np.concatenate(pts)
    uvs = np.concatenate(uvs)
    H, W = tex.shape[:2]
    tu = np.clip((uvs[:, 0] % 1.0) * W, 0, W - 1).astype(np.int64)
    tv = np.clip((uvs[:, 1] % 1.0) * H, 0, H - 1).astype(np.int64)
    return pts, tex[tv, tu]


def nearest(points, queries):
    if cKDTree is not None:
        return cKDTree(points).query(queries, workers=-1)
    raise RuntimeError("нужен scipy")


def voxelize(V, T, UV, tex, origin, pitch, shape, sub=4, fill=0.5, samples=None):
    """Пресет: кубики со стороной pitch (в единицах V), сетка shape от origin. Возвращает словарь массивов."""
    fine = pitch / sub
    fshape = tuple(s * sub for s in shape)
    occ_f, odd = solid_parity(V, T, origin, fine, fshape)
    frac = occ_f.reshape(shape[0], sub, shape[1], sub, shape[2], sub).mean((1, 3, 5))
    occ = frac >= fill
    if samples is None:
        samples = surface_samples(V, T, UV, tex, pitch / 6)
    pts, cols = samples
    idx = np.argwhere(occ)
    centers = np.asarray(origin) + (idx + 0.5) * pitch
    dist, near = nearest(pts, centers)
    color = cols[near]
    # снаружи ли кубик (есть пустой сосед по грани)
    pad = np.pad(occ, 1)
    exposed = np.zeros_like(occ)
    for ax in range(3):
        for s in (-1, 1):
            exposed |= ~np.roll(pad, s, ax)[1:-1, 1:-1, 1:-1]
    exposed &= occ
    return {"occ": occ, "frac": frac, "idx": idx, "color": color, "dist": dist, "exposed": exposed[occ],
            "odd_columns": odd, "occ_fine": occ_f}
