"""Жадное слияние граней кубиков (greedy meshing): соседние грани одного цвета — один прямоугольник.

Никогда не объект на кубик. Наружу выводятся только грани, за которыми нет кубика той же группы (solid):
внутренние грани между кубиками одной части тела не строятся.
"""
import numpy as np

# 6 направлений: ось, знак
DIRS = [(0, -1), (0, 1), (1, -1), (1, 1), (2, -1), (2, 1)]


def _greedy2d(ids):
    """Прямоугольники одинаковых id (>= 0) в 2D-массиве: [(i, j, h, w, id)]."""
    h, w = ids.shape
    used = np.zeros((h, w), bool)
    rects = []
    rows, cols = np.nonzero(ids >= 0)
    for i, j in zip(rows.tolist(), cols.tolist()):
        if used[i, j]:
            continue
        c = ids[i, j]
        ww = 1
        while j + ww < w and ids[i, j + ww] == c and not used[i, j + ww]:
            ww += 1
        hh = 1
        while i + hh < h and np.all(ids[i + hh, j:j + ww] == c) and not used[i + hh, j:j + ww].any():
            hh += 1
        used[i:i + hh, j:j + ww] = True
        rects.append((i, j, hh, ww, c))
    return rects


def greedy_mesh(mask, color_id, solid, origin, pitch):
    """mask — кубики этой детали; color_id — номер цвета на кубик (int, той же формы); solid — что закрывает грани.
    Возвращает verts (n,3), quads (m,4), quad_color (m,), quad_normal (m,3)."""
    verts, quads, qcol, qnor = [], [], [], []
    shape = mask.shape
    for ax, sgn in DIRS:
        nb = np.zeros_like(solid)
        sl_src = [slice(None)] * 3
        sl_dst = [slice(None)] * 3
        if sgn > 0:
            sl_src[ax] = slice(1, None)
            sl_dst[ax] = slice(0, -1)
        else:
            sl_src[ax] = slice(0, -1)
            sl_dst[ax] = slice(1, None)
        nb[tuple(sl_dst)] = solid[tuple(sl_src)]
        face = mask & ~nb
        if not face.any():
            continue
        ids = np.where(face, color_id, -1)
        u, v = [a for a in range(3) if a != ax]
        for k in np.flatnonzero(face.any(axis=tuple(a for a in range(3) if a != ax))):
            sl = [slice(None)] * 3
            sl[ax] = k
            for (i, j, hh, ww, c) in _greedy2d(ids[tuple(sl)]):
                plane = k + (1 if sgn > 0 else 0)
                corners = []
                for di, dj in ((0, 0), (hh, 0), (hh, ww), (0, ww)):
                    p = [0.0, 0.0, 0.0]
                    p[ax] = plane
                    p[u] = i + di
                    p[v] = j + dj
                    corners.append(p)
                # порядок вершин — против часовой стрелки, если смотреть снаружи
                n = [0, 0, 0]
                n[ax] = sgn
                a, b, c4 = np.array(corners[0]), np.array(corners[1]), np.array(corners[2])
                if np.dot(np.cross(b - a, c4 - a), n) < 0:
                    corners = corners[::-1]
                base = len(verts)
                verts.extend(corners)
                quads.append((base, base + 1, base + 2, base + 3))
                qcol.append(c)
                qnor.append(n)
    if not verts:
        return np.zeros((0, 3)), np.zeros((0, 4), int), np.zeros(0, int), np.zeros((0, 3))
    V = np.asarray(origin) + np.array(verts, float) * pitch
    return V, np.array(quads), np.array(qcol), np.array(qnor, float)
