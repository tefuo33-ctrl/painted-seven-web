"""Упрощение воксельных моделей окружения: python simplify_voxels.py вход.glb выход.glb

В исходных моделях у каждого кубика свой оттенок, поэтому грани не сливаются: сотни тысяч треугольников и
«шумная» картинка. Здесь:
  1. все грани вдоль осей раскладываются по плоскостям на клетки (размер кубика);
  2. оттенок сглаживается по соседям (камень и доски остаются, шум отдельных кубиков уходит)
     и сводится к нескольким спокойным цветам на материал;
  3. одинаковые соседние клетки снова собираются в большие прямоугольники.
Форма, имена узлов, места и материалы не меняются. Грани не вдоль осей остаются как были.
"""
import json, struct, sys
import numpy as np

LUM = np.array([0.2126, 0.7152, 0.0722])
JOINTS = {'Stone': 0.72, 'FloorStone': 0.8}
COMP = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NUM = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
# Сколько цветов оставить материалу (по умолчанию 2) и насколько широко сглаживать (клеток).
LEVELS = {'Stone': 3, 'FloorStone': 3, 'Leaf': 2, 'WallWood': 2, 'Rug': 2}
BLUR = {'Stone': 3, 'FloorStone': 3, 'WallWood': 3, 'Leaf': 2, 'Rug': 2}


def read(path):
    d = open(path, 'rb').read()
    n = struct.unpack_from('<I', d, 12)[0]
    return json.loads(d[20:20 + n]), d[20 + n + 8:]


def accessor(j, b, i):
    a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]; t = COMP[a['componentType']]; k = NUM[a['type']]
    off = v.get('byteOffset', 0) + a.get('byteOffset', 0); size = np.dtype(t).itemsize * k; stride = v.get('byteStride', size)
    if stride == size:
        r = np.frombuffer(b, t, a['count'] * k, off).reshape(-1, k)
    else:
        raw = np.frombuffer(b, np.uint8, stride * (a['count'] - 1) + size, off)
        idx = np.arange(a['count'])[:, None] * stride + np.arange(size)
        r = raw[idx].copy().view(t).reshape(-1, k)
    r = r.astype(np.float64)
    if a.get('normalized') or (t != np.float32 and a['type'] != 'SCALAR' and t in (np.uint8, np.uint16)):
        r = r / np.iinfo(t).max
    return r


def cell_size(p):
    """Размер кубика: самый мелкий частый шаг координат."""
    best = 0.02
    for s in (0.04, 0.02, 0.01, 0.005):
        q = p / s
        if np.mean(np.abs(q - np.round(q)) < 0.02) > 0.98:
            return s
        best = s
    return best


def smooth(img, mask, radius):
    """Среднее по соседям — только внутри маски."""
    if radius < 1: return img
    w = mask.astype(float); x = img * w[..., None]
    for ax in (0, 1):
        k = 2 * radius + 1
        def box(a):
            pad = [(0, 0)] * a.ndim; pad[ax] = (radius + 1, radius)
            c = np.cumsum(np.pad(a, pad), axis=ax)
            return np.take(c, range(k, c.shape[ax]), ax) - np.take(c, range(0, c.shape[ax] - k), ax)
        x, w = box(x), box(w)
    return x / np.maximum(w[..., None], 1e-9)


def rectangles(lab):
    """Жадно: одинаковые клетки (lab > 0) — в прямоугольники."""
    lab = lab.copy(); H, W = lab.shape; out = []
    for y, x in zip(*np.nonzero(lab)):
        c = lab[y, x]
        if c == 0: continue
        row = lab[y]; x2 = x + 1
        while x2 < W and row[x2] == c: x2 += 1
        y2 = y + 1
        while y2 < H and np.all(lab[y2, x:x2] == c): y2 += 1
        lab[y:y2, x:x2] = 0
        out.append((y, x, y2, x2, c))
    return out


def simplify(pos, col, tri, name):
    P = pos[tri]; C = col[tri].mean(1)[:, :3]
    n = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]); L = np.linalg.norm(n, axis=1); ok = L > 1e-12
    P, C, n = P[ok], C[ok], n[ok] / L[ok][:, None]
    ax = np.abs(n).argmax(1); flat = np.abs(n[np.arange(len(n)), ax]) > 0.999
    s = cell_size(pos)
    key = name.replace('Vox_', '')
    levels, blur = LEVELS.get(key, 2), BLUR.get(key, 1)
    # Палитра материала: по яркости, взвешенно по площади.
    area = L[ok]; lum = C @ [0.2126, 0.7152, 0.0722]
    V, N, K, I = [], [], [], []
    def quad(pts, nn, c):
        i = len(V); V.extend(pts); N.extend([nn] * 4); K.extend([c] * 4); I.extend([i, i + 1, i + 2, i, i + 2, i + 3])
    planes = {}
    for t in np.nonzero(flat)[0]:
        a = ax[t]; sg = 1 if n[t, a] > 0 else -1
        planes.setdefault((a, sg, int(round(P[t, 0, a] / (s / 2)))), []).append(t)
    cells = []
    for (a, sg, d), ts in planes.items():
        u, v = [(1, 2), (2, 0), (0, 1)][a]
        Q = P[ts][:, :, [v, u]] / s                         # строки — v, столбцы — u
        lo = np.floor(Q.min((0, 1)) + 1e-3).astype(int); hi = np.ceil(Q.max((0, 1)) - 1e-3).astype(int)
        H, W = np.maximum(hi - lo, 1); img = np.zeros((H, W, 3)); mask = np.zeros((H, W), bool)
        for q, t in zip(Q - lo, ts):
            y0, x0 = np.floor(q.min(0) + 1e-3).astype(int); y1, x1 = np.ceil(q.max(0) - 1e-3).astype(int)
            gy, gx = np.mgrid[y0:max(y1, y0 + 1), x0:max(x1, x0 + 1)]
            cy, cx = gy + 0.5, gx + 0.5
            e = [(q[(k + 1) % 3, 1] - q[k, 1]) * (cy - q[k, 0]) - (q[(k + 1) % 3, 0] - q[k, 0]) * (cx - q[k, 1]) for k in range(3)]
            e = np.array(e); ins = np.all(e >= -1e-6, 0) | np.all(e <= 1e-6, 0)
            img[gy[ins], gx[ins]] = C[t]; mask[gy[ins], gx[ins]] = True
        soft = smooth(img, mask, blur)
        # Швы плит и камней: клетка заметно темнее своей окрестности — остаётся тёмной (их не размываем).
        joint = np.zeros((H, W), bool)
        if key in JOINTS:
            wide = smooth(img, mask, 5) @ LUM; joint = mask & (img @ LUM < wide * JOINTS[key])
        cells.append((a, sg, P[ts[0], 0, a], u, v, lo, soft, mask, joint))
    if cells:
        allc = np.concatenate([c[6][c[7]] for c in cells]); al = allc @ [0.2126, 0.7152, 0.0722]
        cuts = np.quantile(al, np.linspace(0, 1, levels + 1)[1:-1]) if al.std() > 0.006 else np.array([])
        lv = np.digitize(al, cuts); pal = np.array([allc[lv == k].mean(0) if np.any(lv == k) else allc.mean(0) for k in range(len(cuts) + 1)])
        # Оттенки ближе друг к другу: рисунок угадывается, но не рябит.
        pal = pal.mean(0) + (pal - pal.mean(0)) * 0.6
        pal = np.vstack([pal, pal.mean(0) * 0.62])                # последний цвет — шов
        for a, sg, w, u, v, lo, img, mask, joint in cells:
            lab = (np.digitize(img @ [0.2126, 0.7152, 0.0722], cuts) + 1) * mask
            for _ in range(2):                               # убрать одиночные клетки
                cnt = np.stack([sum(np.roll(lab == k, sh, axx) for axx in (0, 1) for sh in (-1, 1)) for k in range(1, len(pal) + 1)])
                best = cnt.argmax(0) + 1; own = np.take_along_axis(cnt, np.maximum(lab - 1, 0)[None], 0)[0]
                lab = np.where(mask & (own <= 1) & (cnt.max(0) >= 2), best, lab)
            if joint.any():                                       # шов — линия: одиночные тёмные клетки не в счёт
                near = sum(np.roll(joint, sh, axx) for axx in (0, 1) for sh in (-1, 1)); lab = np.where(joint & (near >= 2), len(pal), lab)
            nn = np.zeros(3); nn[a] = sg
            for y0, x0, y1, x1, c in rectangles(lab):
                pts = []
                for yy, xx in ((y0, x0), (y0, x1), (y1, x1), (y1, x0)):
                    p = np.zeros(3); p[a] = w; p[u] = (xx + lo[1]) * s; p[v] = (yy + lo[0]) * s; pts.append(p)
                quad(pts if sg > 0 else pts[::-1], nn, pal[c - 1])
    for t in np.nonzero(~flat)[0]:
        i = len(V); V.extend(P[t]); N.extend([n[t]] * 3); K.extend([C[t]] * 3); I.extend([i, i + 1, i + 2])
    return np.array(V, np.float32), np.array(N, np.float32), np.array(K), np.array(I, np.uint32)


def main(src, dst):
    j, b = read(src); out = bytearray(); views, accs = [], []; before = after = 0
    def put(arr, target, comp, typ, norm=False, mm=False):
        while len(out) % 4: out.append(0)
        views.append({'buffer': 0, 'byteOffset': len(out), 'byteLength': arr.nbytes, 'target': target}); out.extend(arr.tobytes())
        a = {'bufferView': len(views) - 1, 'componentType': comp, 'count': len(arr), 'type': typ}
        if norm: a['normalized'] = True
        if mm: a['min'], a['max'] = arr.min(0).tolist(), arr.max(0).tolist()
        accs.append(a); return len(accs) - 1
    for m in j['meshes']:
        for p in m['primitives']:
            at = p['attributes']; pos = accessor(j, b, at['POSITION'])
            tri = (accessor(j, b, p['indices'])[:, 0].astype(int) if 'indices' in p else np.arange(len(pos))).reshape(-1, 3)
            col = accessor(j, b, at['COLOR_0'])[:, :3] if 'COLOR_0' in at else np.ones((len(pos), 3))
            V, N, K, I = simplify(pos, col, tri, j['materials'][p['material']]['name'])
            before += len(tri); after += len(I) // 3
            K8 = np.concatenate([np.round(np.clip(K, 0, 1) * 65535), np.full((len(K), 1), 65535)], 1).astype(np.uint16)
            p['attributes'] = {'POSITION': put(V, 34962, 5126, 'VEC3', mm=True), 'NORMAL': put(N, 34962, 5126, 'VEC3'), 'COLOR_0': put(K8, 34962, 5123, 'VEC4', True)}
            p['indices'] = put(I, 34963, 5125, 'SCALAR')
    j['bufferViews'], j['accessors'], j['buffers'] = views, accs, [{'byteLength': len(out)}]
    j.pop('images', None); j.pop('textures', None); j.pop('samplers', None)
    js = json.dumps(j, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4); out += b'\0' * (-len(out) % 4)
    open(dst, 'wb').write(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(out)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(out), 0x004E4942) + bytes(out))
    print(f'{src.split("/")[-1]}: {before} -> {after}', flush=True)


main(sys.argv[1], sys.argv[2])
