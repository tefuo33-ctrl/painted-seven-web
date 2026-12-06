"""Вокселизация персонажа целиком: сетка → занятость → цвет → части тела → материалы → суставы → метрики.

Запуск (обычный Python 3 с numpy и scipy, вне Blender):
    python pipeline.py            # все пресеты
    python pipeline.py balanced   # один
Перед этим кэш меша: export_mesh.py в Blender (FBX → npz).
Результат: data/<имя>_<пресет>.npz (кубики) и data/<имя>.json (пивоты, палитра, метрики).
Персонаж — переменная окружения TV_CHAR (см. config.py).
Каждый пресет считается заново из оригинала.
"""
import json
import os
import sys
import time
import warnings

import numpy as np
from scipy import ndimage as nd
from scipy.spatial import cKDTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import config as C                       # noqa: E402
import segment as S                      # noqa: E402
from voxelize import load_mesh, surface_samples, voxelize   # noqa: E402

warnings.filterwarnings("ignore", category=RuntimeWarning)


def srgb_to_lab(c):
    c = np.asarray(c, float) / 255.0
    lin = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    M = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
    xyz = lin @ M.T / np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def joint_fill(occ, seg, piv, origin, pitch):
    """Шар внутри сустава: кубики родителя в шаре вокруг шарнира копируются ребёнку. В покое они целиком
    внутри тела (не видны); при сгибе закрывают щель. Радиус — расстояние от шарнира до поверхности − ½ кубика."""
    inside = nd.distance_transform_edt(occ) * pitch
    out = {}
    shape = occ.shape
    xs = origin[0] + (np.arange(shape[0]) + 0.5) * pitch
    ys = origin[1] + (np.arange(shape[1]) + 0.5) * pitch
    zs = origin[2] + (np.arange(shape[2]) + 0.5) * pitch
    for ci, (child, parent) in enumerate(S.SEGMENTS):
        if parent is None:
            continue
        p = np.array(piv[child])
        ijk = np.clip(((p - np.array(origin)) / pitch).astype(int), 0, np.array(shape) - 1)
        r = inside[tuple(ijk)] - pitch * 0.5
        if r < pitch:
            continue
        lo = np.maximum(ijk - int(r / pitch) - 1, 0)
        hi = np.minimum(ijk + int(r / pitch) + 2, shape)
        sub = np.s_[lo[0]:hi[0], lo[1]:hi[1], lo[2]:hi[2]]
        X, Y, Z = np.meshgrid(xs[sub[0]], ys[sub[1]], zs[sub[2]], indexing="ij")
        ball = ((X - p[0]) ** 2 + (Y - p[1]) ** 2 + (Z - p[2]) ** 2 <= r * r) & occ[sub] & \
            (seg[sub] == S.SEG_INDEX[parent]) & (inside[sub] >= pitch * 1.5)
        idx = np.argwhere(ball) + lo
        if len(idx):
            out[child] = idx
    return out


def run_preset(name, mesh, samples_cache):
    V, T, UV, tex = mesh
    pitch = C.PRESETS[name]
    og, shape = C.grid(pitch)
    on, pn = C.to_native(og, pitch)
    t = time.time()
    smp = surface_samples(V, T, UV, tex, pn / C.SAMPLE[name])
    if "color_min_z" in C.CHAR:                 # без точек постамента: его цвет иначе попадал на подошвы
        keep = (smp[0][:, 2] - C.CENTER[2]) * C.SCALE >= C.CHAR["color_min_z"]
        smp = (smp[0][keep], smp[1][keep])
    r = voxelize(V, T, UV, tex, on, pn, shape, C.SUB[name], C.FILL, smp)
    if hasattr(S.CHAR, "FACE"):
        flatten_face(r, samples_cache, og, pitch, shape)
    occ, idx = r["occ"], r["idx"]
    seg, XYZ = S.segment(occ, og, pitch)
    centers = np.stack([X[occ] for X in XYZ], 1)
    segv = seg[occ]
    color = r["color"].copy()
    exposed = r["exposed"]
    mat = S.classify(color, centers, segv)
    # перенос между частями (воротник — к туловищу, манжета — к предплечью, …; свои правила у персонажа)
    before = segv.copy()
    segv = S.fixup(segv, mat, exposed, centers)
    moved = segv != before
    seg[tuple(idx[moved].T)] = segv[moved]
    # внутренние кубики: материал и цвет ближайшего наружного той же части тела
    for si in np.unique(segv):
        own = segv == si
        ex = np.flatnonzero(exposed & own)
        inner = np.flatnonzero(~exposed & own)
        if len(inner) == 0:
            continue
        if len(ex) == 0:
            ex = np.flatnonzero(exposed)
        _, nn = cKDTree(idx[ex]).query(idx[inner], workers=-1)
        mat[inner] = mat[ex[nn]]
        color[inner] = color[ex[nn]]
    face_info = None
    if hasattr(S.CHAR, "FACE"):
        face_info = paint_face(samples_cache, og, pitch, shape, occ, seg, idx, segv, color, mat)
    mat_i = np.array([S.MATERIALS.index(m) for m in mat], np.int16)
    # ручные поправки
    mat_grid = np.full(shape, -1, np.int16)
    mat_grid[occ] = mat_i
    n_over = S.apply_overrides(os.path.join(C.DATA, C.NAME + "_overrides.json"), seg, mat_grid, XYZ)
    segv = seg[occ]
    mat_i = mat_grid[occ]
    piv = S.pivots(occ, seg, XYZ, pitch)
    fill = joint_fill(occ, seg, piv, og, pitch)
    # юбка «сидя» (см. seated_skirt.py)
    seated = None
    if getattr(S.CHAR, "SEATED_SKIRT", False):
        import seated_skirt as SK
        seated = SK.build(S.SEG_INDEX, color, idx, np.array(S.MATERIALS)[mat_i], segv, og, pitch, shape, piv,
                          S.LANDMARKS)
    # палитра без усреднения: точные цвета текселей
    pal, ci = np.unique(color, axis=0, return_inverse=True)
    metrics = measure(r, smp, og, pitch, on, pn, shape, color)
    print(f"{name}: {occ.sum()} кубиков ({exposed.sum()} снаружи), цветов {len(pal)}, поправок {n_over}, "
          f"{time.time() - t:.1f} с", metrics)
    os.makedirs(C.DATA, exist_ok=True)
    fill_arr = np.array([(S.SEG_INDEX[k], *v) for k, vs in fill.items() for v in vs], np.int16).reshape(-1, 4)
    extra = {}
    if seated is not None:
        pal_index = {tuple(c): n for n, c in enumerate(pal.tolist())}
        extra = {"seated_ijk": seated[0], "seated_segment": seated[2],
                 "seated_color": np.array([pal_index[tuple(c)] for c in seated[1].tolist()], np.int32)}
        print(f"  юбка сидя: {len(seated[0])} кубиков")
    np.savez_compressed(os.path.join(C.DATA, f"{C.NAME}_{name}.npz"),
                        ijk=idx.astype(np.int16), color=ci.ravel().astype(np.int32), palette=pal.astype(np.uint8),
                        material=mat_i, segment=segv.astype(np.int16), exposed=exposed,
                        joint_fill=fill_arr, origin=np.array(og), voxel=np.array(pitch), shape=np.array(shape),
                        **extra)
    return {"voxel_m": pitch, "origin_m": og, "shape": shape, "voxels": int(occ.sum()),
            "exposed": int(exposed.sum()), "colors": int(len(pal)), "pivots_m": piv, "metrics": metrics,
            "overrides_applied": n_over, "face": face_info,
            "material_counts": {m: int((mat_i == i).sum()) for i, m in enumerate(S.MATERIALS)},
            "segment_counts": {n: int((segv == i).sum()) for i, (n, _) in enumerate(S.SEGMENTS)}}


def flatten_face(r, cache, og, pitch, shape):
    """Лицо ровное (кроме носа): ямки под глазами и ртом оригинала (у правого глаза Tripo — углубление под
    зрачком) заполняются кубиками кожи до плоскости лица. Иначе черта лица, лежащая на переднем кубике
    столбца, уходит в ямку и выглядит иначе, чем на другом глазу. Выступы (нос, чёлка) не трогаются."""
    import face as F
    img, XX, ZZ, cls = cache["face"]
    lay = F.layout(img, XX, ZZ, cls, og, pitch, shape, S.CHAR.FACE)
    cells = {c for emo in F.emotion_cells(lay).values() for c in emo} | {tuple(c) for c in lay["clear"]}
    ii = [i for i, _ in cells]
    kk = [k for _, k in cells]
    i0, i1 = max(min(ii) - 1, 0), min(max(ii) + 1, shape[0] - 1)
    k0, k1 = max(min(kk) - 1, 0), min(max(kk) + 1, shape[2] - 1)
    occ = r["occ"]
    has = occ.any(1)
    front = np.argmax(occ, axis=1)
    box = np.zeros(has.shape, bool)
    box[i0:i1 + 1, k0:k1 + 1] = True
    box &= has
    vals, cnt = np.unique(front[box], return_counts=True)
    plane = int(vals[np.argmax(cnt)])                      # плоскость лица: самая частая глубина
    where = {tuple(v): n for n, v in enumerate(r["idx"].tolist())}
    at_plane = [where[(i, plane, k)] for i, k in np.argwhere(box & (front == plane))]
    cv, cc = np.unique(r["color"][at_plane], axis=0, return_counts=True)
    skin = cv[np.argmax(cc)]
    new = np.zeros_like(occ)
    for i, k in np.argwhere(box & (front > plane)):
        new[i, plane:front[i, k], k] = True
    if not new.any():
        return 0
    occ2 = occ | new
    idx2 = np.argwhere(occ2)
    color2 = np.empty((len(idx2), 3), r["color"].dtype)
    is_new = new[tuple(idx2.T)]
    color2[~is_new] = r["color"]                           # argwhere — тот же порядок для старых кубиков
    color2[is_new] = skin
    pad = np.pad(occ2, 1)
    exposed = np.zeros_like(occ2)
    for ax in range(3):
        for sgn in (-1, 1):
            exposed |= ~np.roll(pad, sgn, ax)[1:-1, 1:-1, 1:-1]
    r.update(occ=occ2, idx=idx2, color=color2, exposed=(exposed & occ2)[occ2])
    print(f"  лицо: плоскость y={plane}, добавлено кубиков {int(new.sum())}")
    return int(new.sum())


def paint_face(cache, og, pitch, shape, occ, seg, idx, segv, color, mat):
    """Глаза и рот по текстуре → клетки пресета; кубики головы под ними — цвета кожи (их рисует лицо)."""
    import face as F
    img, XX, ZZ, cls = cache["face"]
    lay = F.layout(img, XX, ZZ, cls, og, pitch, shape, S.CHAR.FACE)
    head = np.zeros(shape, bool)
    hv = segv == S.SEG_INDEX["head"]
    head[tuple(idx[hv].T)] = True
    front = np.argmax(head, axis=1)
    where = {tuple(v): n for n, v in enumerate(idx.tolist())}
    # кожа лица: самый частый цвет передних кубиков кожи в окне лица (точный тексель)
    x0, x1, z0, z1 = S.CHAR.FACE["window"]
    skin_cols = []
    for i in range(shape[0]):
        for k in range(shape[2]):
            xc, zc = og[0] + (i + 0.5) * pitch, og[2] + (k + 0.5) * pitch
            if head[i, :, k].any() and x0 < xc < x1 and z0 < zc < z1:
                n = where[(i, int(front[i, k]), k)]
                if mat[n] == "skin":
                    skin_cols.append(tuple(color[n]))
    vals, cnt = np.unique(np.array(skin_cols), axis=0, return_counts=True)
    clean = vals[np.argmax(cnt)]
    painted = 0
    for (i, k) in F.painted_cells(lay):
        if 0 <= i < shape[0] and 0 <= k < shape[2] and head[i, :, k].any():
            n = where[(i, int(front[i, k]), k)]
            color[n] = clean
            mat[n] = "skin"
            painted += 1
    lay["colors"]["clean_skin"] = [int(v) for v in clean]
    lay["painted"] = painted
    return lay


def measure(r, smp, og, pitch, on, pn, shape, color):
    """Метрики против оригинала: IoU силуэтов (5 видов), разница цвета (ΔE), расстояние поверхностей (мм)."""
    occ = r["occ"]
    occ_f = r["occ_fine"]
    sub = round(occ_f.shape[0] / occ.shape[0])
    up = occ.repeat(sub, 0).repeat(sub, 1).repeat(sub, 2)
    n0 = int(np.ceil(C.CHAR.get("metric_min_z", 0.0) / (pitch / sub)))
    if n0:                                       # бугры постамента над полом — не часть персонажа
        occ_f = occ_f.copy()
        occ_f[:, :, :n0] = up[:, :, :n0]
    iou = {}
    for view, ax in (("front", 1), ("back", 1), ("left", 0), ("right", 0), ("top", 2)):
        a = occ_f.any(ax)
        b = up.any(ax)
        iou[view] = round(float((a & b).sum() / max((a | b).sum(), 1)), 4)
    iou["volume_3d"] = round(float((occ_f & up).sum() / max((occ_f | up).sum(), 1)), 4)
    # цвет: каждая точка поверхности оригинала против цвета ближайшего наружного кубика
    pts, cols = smp
    pts_g = (pts - np.array(C.CENTER)) * C.SCALE
    ex_idx = r["idx"][r["exposed"]]
    ex_c = np.asarray(og) + (ex_idx + 0.5) * pitch
    tree = cKDTree(ex_c)
    sel = np.random.default_rng(0).choice(len(pts_g), size=min(400000, len(pts_g)), replace=False)
    sel = sel[pts_g[sel, 2] >= C.CHAR.get("metric_min_z", 0.0)]      # без постамента
    # только видимая поверхность: точки глубоко внутри тела (волосы, заходящие под кожу, и т. п.) не в счёт
    fine = pitch / sub
    fi = np.floor((pts_g[sel] - np.asarray(og)) / fine).astype(int)
    inner = np.ones(len(sel), bool)
    for dx in (-2, 0, 2):
        for dy in (-2, 0, 2):
            for dz in (-2, 0, 2):
                q = fi + (dx, dy, dz)
                okq = np.all((q >= 0) & (q < np.array(occ_f.shape)), 1)
                v = np.zeros(len(sel), bool)
                v[okq] = occ_f[q[okq, 0], q[okq, 1], q[okq, 2]]
                inner &= v
    sel = sel[~inner]
    _, nn = tree.query(pts_g[sel], workers=-1)
    de = np.linalg.norm(srgb_to_lab(cols[sel]) - srgb_to_lab(color[r["exposed"]][nn]), axis=1)
    # поверхность кубиков: точки на наружных гранях (3×3 на грань)
    occp = np.pad(occ, 1)
    fpts = []
    g = (np.arange(3) + 0.5) / 3
    for ax in range(3):
        for s in (-1, 1):
            nb = np.roll(occp, -s, ax)[1:-1, 1:-1, 1:-1]
            f = np.argwhere(occ & ~nb).astype(float) + 0.5
            f[:, ax] += 0.5 * s
            u, v = [a for a in range(3) if a != ax]
            for a in g:
                for b in g:
                    q = f.copy()
                    q[:, u] += a - 0.5
                    q[:, v] += b - 0.5
                    fpts.append(q)
    fpts = np.asarray(og) + np.concatenate(fpts) * pitch
    # подошвы (z = 0): у оригинала там постамент, отрезанный по полу, — сравнивать не с чем
    fpts = fpts[fpts[:, 2] > 1e-6]
    d1, _ = cKDTree(fpts).query(pts_g[sel], workers=-1)          # оригинал → кубики
    d2, _ = cKDTree(pts_g[sel]).query(fpts, workers=-1)          # кубики → видимая поверхность оригинала
    mm = lambda a: round(float(a) * 1000, 1)
    return {"silhouette_iou": iou,
            "color_delta_e": {"mean": round(float(de.mean()), 2), "median": round(float(np.median(de)), 2),
                              "p95": round(float(np.percentile(de, 95)), 2)},
            "surface_distance_mm": {"orig_to_vox_mean": mm(d1.mean()), "orig_to_vox_p95": mm(np.percentile(d1, 95)),
                                    "vox_to_orig_mean": mm(d2.mean()), "vox_to_orig_p95": mm(np.percentile(d2, 95)),
                                    "hausdorff": mm(max(d1.max(), d2.max()))},
            "odd_parity_columns": int(r["odd_columns"]), "surface_points": int(len(sel))}


def stretch_mesh(mesh):
    """Удлинение туловища (char_<имя>.STRETCH): разметка частей по оригиналу (Balanced) → вершины рук и головы
    поднимаются на d, остальные — по stretch_z. Сдвиг вершин (единицы Tripo) — CACHE/<имя>_stretch_dz.npy:
    им же compare.py удлиняет оригинал на сравнении."""
    V, T, UV, tex = mesh
    ch = S.CHAR
    ch.set_stretched(False)
    pitch = C.PRESETS["balanced"]
    og, shape = C.grid(pitch)
    on, pn = C.to_native(og, pitch)
    smp = surface_samples(V, T, UV, tex, pn / C.SAMPLE["balanced"])
    r = voxelize(V, T, UV, tex, on, pn, shape, C.SUB["balanced"], C.FILL, smp)
    seg, XYZ = S.segment(r["occ"], og, pitch)
    centers = np.stack([X[r["occ"]] for X in XYZ], 1)
    segv = seg[r["occ"]]
    segv = S.fixup(segv, S.classify(r["color"], centers, segv), r["exposed"], centers)
    rigid_i = [S.SEG_INDEX[n] for n, _ in S.SEGMENTS if n.split("_")[0].rstrip("1234") in ch.RIGID]
    Vg = (V - np.array(C.CENTER)) * C.SCALE
    _, nn = cKDTree(centers).query(Vg)
    rigid = np.isin(segv[nn], rigid_i)
    z_new = np.where(rigid, Vg[:, 2] + ch.STRETCH["d"], ch.stretch_z(Vg[:, 2]))
    V2 = V.copy()
    V2[:, 2] = z_new / C.SCALE + C.CENTER[2]
    np.save(os.path.join(C.CACHE, C.NAME + "_stretch_dz.npy"), (V2[:, 2] - V[:, 2]).astype(np.float32))
    ch.set_stretched(True)
    print("удлинение туловища:", ch.STRETCH, "вершин рук и головы:", int(rigid.sum()), "из", len(V))
    return V2, T, UV, tex


def main(names):
    mesh = load_mesh(C.MESH_NPZ)
    if hasattr(S.CHAR, "STRETCH"):
        mesh = stretch_mesh(mesh)
    cache = {}
    if hasattr(S.CHAR, "FACE"):
        import face as F
        img, XX, ZZ = F.face_image(*mesh, C.CENTER, C.SCALE, S.CHAR.FACE["window"])
        cache["face"] = (img, XX, ZZ, S.CHAR.face_classes(img, XX, ZZ))
    meta_path = os.path.join(C.DATA, C.NAME + ".json")
    meta = json.load(open(meta_path, encoding="utf-8")) if os.path.exists(meta_path) else {}
    meta.update({"name": C.NAME, "source": f"assets/3d/tripo-source/{C.CHAR['folder']}/{C.CHAR['fbx']}", "label": S.CHAR.LABEL,
                 "units": "метры игры, стопы на z = 0, лицом к −y, x > 0 — левая сторона персонажа",
                 "tripo_to_game": {"center": C.CENTER, "scale": C.SCALE},
                 "segments": [{"name": n, "parent": p} for n, p in S.SEGMENTS],
                 "modules": S.MODULES, "material_modules": S.MATERIAL_MODULES, "materials": S.MATERIALS,
                 "accessories": sorted(S.ACCESSORIES),
                 "landmarks_m": S.LANDMARKS, "default_preset": C.DEFAULT_PRESET,
                 "stretch": getattr(S.CHAR, "STRETCH", None)})
    meta.setdefault("presets", {})
    for n in names:
        meta["presets"][n] = run_preset(n, mesh, cache)
    with open(meta_path, "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main(sys.argv[1:] or list(C.PRESETS))
