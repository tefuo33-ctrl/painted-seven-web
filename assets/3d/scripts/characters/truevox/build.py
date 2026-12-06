"""Сборка воксельного персонажа в Blender из данных pipeline.py: скелет-«пустышки» и меши частей.

Скелет — шарниры M_<часть> (имена и иерархия общие для всех персонажей, на них — все анимации игры).
Меши — M_<персонаж>_<материал>__<часть>: каждый кусок висит на своём шарнире (модули можно смешивать между
персонажами — у всех одни шарниры). Грани кубиков слиты жадно (mesh.py), цвета — в вершинах.
Лица для эмоций — M_face_<эмоция>__head (как у прежних персонажей; игра переключает брови и рот).

Предпросмотр в открытом Blender (через MCP):
    exec(open(r"D:/Dev/painted-seven-web/assets/3d/scripts/characters/truevox/build.py", encoding="utf-8").read())
    preview("balanced")
Экспорт (фоновый Blender, чтобы не трогать открытые сцены):
    blender -b --factory-startup --python build.py -- export balanced
"""
import json
import os
import sys

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__)) if "__file__" in globals() else \
    r"D:\Dev\painted-seven-web\assets\3d\scripts\characters\truevox"
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import importlib                                    # noqa: E402
import config as C                                  # noqa: E402
import mesh as M                                    # noqa: E402
import segment as S                                 # noqa: E402
for _m in (C, M, S):
    importlib.reload(_m)

CHAR = C.PREFIX                 # приставка вещей персонажа: M_<prefix>_<материал>__<часть>
FACE_OFFSET = 0.003             # лицо эмоции — на 3 мм перед кожей (игра утапливает его на 1.5 мм)

# Эмоции: узоры бровей и рта прежних персонажей (blocky_male.EMOTIONS), 16 клеток в ширину.
# Глаза за тёмными очками не видны — их кубики не рисуются. «neutral» — рот самого персонажа (с текстуры),
# без бровей: так спокойное лицо — ровно как у оригинала.
FACE_CHARS = {"B": ("Vox_BlockBrow", "#2a160c"), "L": ("Vox_BlockLid", "#4e2614"),
              "W": ("Vox_BlockEyeWhite", "#eae2d4"), "P": ("Vox_BlockPupil", "#22140e"),
              "M": ("Vox_BlockMouth", "#86381c"), "R": ("Vox_BlockMouthIn", "#7a1616"),
              "T": ("Vox_BlockTeeth", "#f0ece4"), "D": ("Vox_BlockDimple", "#ae5c2a")}


def load(preset):
    d = np.load(os.path.join(C.DATA, f"{C.NAME}_{preset}.npz"))
    meta = json.load(open(os.path.join(C.DATA, C.NAME + ".json"), encoding="utf-8"))
    return d, meta


def srgb_lin(c):
    c = np.asarray(c, float) / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def vertex_material(name):
    m = bpy.data.materials.get(name)
    if m is None:
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nt = m.node_tree
        bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
        vc = nt.nodes.new("ShaderNodeVertexColor")
        vc.layer_name = "Col"
        nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.9
    return m


def make_mesh(name, verts, quads, colors_lin, material, parent, pivot_world, col, mat_index=None, frame=None):
    """material — один материал или список (тогда mat_index — номер материала на каждый квадрат).
    frame — поворот системы шарнира в покое (3×3): вершины записываются в его системе."""
    me = bpy.data.meshes.new(name)
    local = verts - np.asarray(pivot_world)
    if frame is not None:
        local = local @ np.asarray(frame)          # R⁻¹·v для каждой строки: v @ R
    me.from_pydata(local.tolist(), [], quads.tolist())
    ca = me.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
    rgba = np.c_[np.repeat(colors_lin, 4, axis=0), np.ones(len(quads) * 4)].astype(np.float32)
    ca.data.foreach_set("color", rgba.ravel())
    me.color_attributes.active_color = ca
    for m in (material if isinstance(material, list) else [material]):
        me.materials.append(m)
    if mat_index is not None:
        me.polygons.foreach_set("material_index", np.asarray(mat_index, np.int32))
    me.validate()
    ob = bpy.data.objects.new(name, me)
    col.objects.link(ob)
    ob.parent = parent
    return ob


def build(preset="balanced", prefix="", col=None, location=(0, 0, 0)):
    d, meta = load(preset)
    info = meta["presets"][preset]
    pitch = float(d["voxel"])
    og = tuple(d["origin"])
    shape = tuple(int(s) for s in d["shape"])
    piv = info["pivots_m"]
    col = col or bpy.context.scene.collection
    root = bpy.data.objects.new(prefix + S.CHAR.ROOT_NAME, None)
    col.objects.link(root)
    root.location = location
    frames = S.arm_frames(piv)
    joints = {}
    for name, parent in S.SEGMENTS:
        e = bpy.data.objects.new(prefix + "M_" + name, None)
        e.empty_display_size = 0.02
        col.objects.link(e)
        e.parent = root if parent is None else joints[parent]
        p = np.array(piv[name])
        if parent is None:
            e.location = tuple(p)
        else:
            Fp = frames.get(parent, np.eye(3))
            e.location = tuple(Fp.T @ (p - np.array(piv[parent])))
            Fl = Fp.T @ frames.get(name, np.eye(3))
            if not np.allclose(Fl, np.eye(3)):
                e.rotation_mode = "QUATERNION"
                e.rotation_quaternion = _quat(Fl)
        joints[name] = e
    bpy.context.view_layer.update()

    ijk = d["ijk"].astype(int)
    pal = d["palette"]
    color = d["color"]
    mat = d["material"]
    seg = d["segment"]
    fill = d["joint_fill"].astype(int)
    lin_pal = srgb_lin(pal)
    material = vertex_material("TV_Vertex")
    objects = {}
    seated_skirt = "seated_ijk" in d.files
    for si, (sname, _) in enumerate(S.SEGMENTS):
        own = seg == si
        fsel = fill[fill[:, 0] == si, 1:] if len(fill) else np.zeros((0, 3), int)
        solid = np.zeros(shape, bool)
        solid[tuple(ijk[own].T)] = True
        # суставной шар: кубики родителя у шарнира — те же цвет и материал
        cid = np.full(shape, -1, np.int64)
        mid = np.full(shape, -1, np.int64)
        cid[tuple(ijk[own].T)] = color[own]
        mid[tuple(ijk[own].T)] = mat[own]
        if len(fsel):
            lookup = {tuple(v): i for i, v in enumerate(ijk.tolist())}
            src = np.array([lookup[tuple(v)] for v in fsel.tolist()])
            solid[tuple(fsel.T)] = True
            cid[tuple(fsel.T)] = color[src]
            mid[tuple(fsel.T)] = mat[src]
        for mi, mname in enumerate(S.MATERIALS):
            mask = solid & (mid == mi)
            if not mask.any():
                continue
            verts, quads, qc, _ = M.greedy_mesh(mask, cid, solid, og, pitch)
            if not len(quads):
                continue
            item = f"{CHAR}_{mname}"
            if seated_skirt and mname == "skirt" and sname.startswith("thigh_"):
                item += "_standing"                    # колокол оригинала — только стоя (см. seated_skirt.py)
            name = f"{prefix}M_{item}__{sname}"
            ob = make_mesh(name, verts, quads, lin_pal[qc], material, joints[sname], piv[sname], col,
                           frame=frames.get(sname))
            objects.setdefault(item, []).append(ob)
    if seated_skirt:                                    # юбка «сидя»: кубики по сетке позы «сидя», в системе бедра
        import seated_skirt as SK
        importlib.reload(SK)
        R_sit = SK.rot_x(SK.SIT)
        sij = d["seated_ijk"].astype(int)
        for side in ("L", "R"):
            own = d["seated_segment"] == S.SEG_INDEX[f"thigh_{side}"]
            if not own.any():
                continue
            solid = np.zeros(shape, bool)
            solid[tuple(sij[own].T)] = True
            cid = np.full(shape, -1, np.int64)
            cid[tuple(sij[own].T)] = d["seated_color"][own]
            verts, quads, qc, _ = M.greedy_mesh(solid, cid, solid, og, pitch)
            item = f"{CHAR}_skirt_seated"
            ob = make_mesh(f"{prefix}M_{item}__thigh_{side}", verts, quads, lin_pal[qc], material,
                           joints[f"thigh_{side}"], piv[f"thigh_{side}"], col, frame=R_sit)
            objects.setdefault(item, []).append(ob)
    if info.get("face"):
        faces = build_faces_texture(d, info, prefix, joints, piv, col)
    else:
        faces = build_faces(d, meta, preset, prefix, joints, piv, col)
    objects.update(faces)
    return root, joints, objects


def _quat(Rm):
    from mathutils import Matrix
    return Matrix([list(r) for r in Rm]).to_quaternion()


def build_faces_texture(d, info, prefix, joints, piv, col):
    """Лица эмоций по раскладке face.py (глаза, веки, рот с текстуры; брови — в эмоциях)."""
    import face as F
    importlib.reload(F)
    pitch = float(d["voxel"])
    og = np.array(d["origin"])
    shape = tuple(int(s) for s in d["shape"])
    ijk = d["ijk"].astype(int)
    head = d["segment"] == S.SEG_INDEX["head"]
    occ = np.zeros(shape, bool)
    occ[tuple(ijk[head].T)] = True
    has = occ.any(1)
    front = np.argmax(occ, axis=1)
    out = {}
    material_of = {}
    for emo, cells in F.emotion_cells(info["face"]).items():
        cells = {(i, k): v for (i, k), v in cells.items()
                 if 0 <= i < shape[0] and 0 <= k < shape[2] and has[i, k]}
        if not cells:
            continue
        names = sorted({m for m, _ in cells.values()})
        verts, quads, cols, mids = [], [], [], []
        for (i, k), (mname, c) in sorted(cells.items()):
            y = og[1] + front[i, k] * pitch - FACE_OFFSET
            x0, x1 = og[0] + i * pitch, og[0] + (i + 1) * pitch
            z0, z1 = og[2] + k * pitch, og[2] + (k + 1) * pitch
            b = len(verts)
            verts += [(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)]
            quads.append((b, b + 1, b + 2, b + 3))
            cols.append(c)
            mids.append(names.index(mname))
        mats = [material_of.setdefault(n, vertex_material(n)) for n in names]
        ob = make_mesh(f"{prefix}M_face_{emo}__head", np.array(verts, float), np.array(quads),
                       srgb_lin(np.array(cols)), mats, joints["head"], piv["head"], col, mids)
        out[f"face_{emo}"] = [ob]
    return out


def _blocky_emotions():
    """Узоры эмоций из blocky_male.py (только словарь EMOTIONS и его помощники, без Blender-части)."""
    src = open(os.path.join(HERE, "..", "blocky_male.py"), encoding="utf-8").read()
    start = src.index("_E = ")
    end = src.index("FACE_PALS = ")
    ns = {}
    exec(src[start:end], ns)
    return ns["EMOTIONS"]


def build_faces(d, meta, preset, prefix, joints, piv, col):
    """Лица эмоций на передней поверхности головы: брови над очками и рот, по кубику на клетку узора."""
    pitch = float(d["voxel"])
    og = np.array(d["origin"])
    shape = tuple(int(s) for s in d["shape"])
    ijk = d["ijk"].astype(int)
    head = d["segment"] == S.SEG_INDEX["head"]
    pal = d["palette"]
    occ = np.zeros(shape, bool)
    occ[tuple(ijk[head].T)] = True
    matg = np.full(shape, -1)
    matg[tuple(ijk[head].T)] = d["material"][head]
    colg = np.full(shape, -1)
    colg[tuple(ijk[head].T)] = d["color"][head]
    skin = S.MATERIALS.index("skin")
    # передний кубик головы в каждом столбце (x, z)
    has = occ.any(1)
    front = np.argmax(occ, axis=1)
    zc = lambda k: og[2] + (k + 0.5) * pitch
    xc = lambda i: og[0] + (i + 0.5) * pitch
    # лицо: середина — середина кожи лица на высоте рта; рот — тёмные клетки кожи ниже очков
    L = meta["landmarks_m"]
    k_mouth = int(round((1.31 - og[2]) / pitch - 0.5))
    rows_skin = [i for i in range(shape[0]) if has[i, k_mouth] and matg[i, front[i, k_mouth], k_mouth] == skin]
    i_mid = int(round(np.mean(rows_skin)))
    face_cells = [(i, k) for i in range(shape[0]) for k in range(shape[2])
                  if has[i, k] and matg[i, front[i, k], k] == skin and 1.22 < zc(k) < 1.40]
    lab = lambda c: _lab(pal[c])
    skin_cols = np.array([colg[i, front[i, k], k] for i, k in face_cells])
    # цвет «чистой» кожи — самый частый цвет кожи лица (точный тексель, не среднее)
    vals, cnt = np.unique(skin_cols, return_counts=True)
    clean = vals[np.argmax(cnt)]
    clean_lab = lab(clean)
    mouth_cells = {(i, k) for (i, k), c in zip(face_cells, skin_cols)
                   if np.linalg.norm(lab(c) - clean_lab) > 6 and abs(i - i_mid) <= 6 and 1.26 < zc(k) < 1.36}
    emotions = _blocky_emotions()
    material_of = {}
    out = {}
    for emo, rows in emotions.items():
        cells = {}                                         # (i, k) -> (материал, цвет sRGB 0…255)
        if emo == "neutral":
            for (i, k) in mouth_cells:
                cells[(i, k)] = ("Vox_BlockMouth", pal[colg[i, front[i, k], k]])
        else:
            for (i, k) in mouth_cells:                     # подложка: кожа поверх нарисованного рта
                cells[(i, k)] = ("Vox_BlockMouth", pal[clean])
            for r, row in enumerate(rows):
                k = k_mouth + 12 - r                       # 12-й ряд узора — рот
                for c, ch in enumerate(row):
                    if ch == "." or ch not in FACE_CHARS:
                        continue
                    i = i_mid + c - 8
                    if not (0 <= i < shape[0] and 0 <= k < shape[2]) or not has[i, k]:
                        continue
                    if matg[i, front[i, k], k] != skin:
                        continue                           # на очках и волосах не рисуем (глаза — за очками)
                    mname, hexc = FACE_CHARS[ch]
                    cells[(i, k)] = (mname, np.array([int(hexc[j:j + 2], 16) for j in (1, 3, 5)]))
        if not cells:
            continue
        names = sorted({m for m, _ in cells.values()})
        verts, quads, cols, mids = [], [], [], []
        for (i, k), (mname, c) in sorted(cells.items()):
            y = og[1] + front[i, k] * pitch - FACE_OFFSET
            x0, x1 = og[0] + i * pitch, og[0] + (i + 1) * pitch
            z0, z1 = og[2] + k * pitch, og[2] + (k + 1) * pitch
            b = len(verts)
            verts += [(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)]
            quads.append((b, b + 1, b + 2, b + 3))
            cols.append(c)
            mids.append(names.index(mname))
        mats = [material_of.setdefault(n, vertex_material(n)) for n in names]
        ob = make_mesh(f"{prefix}M_face_{emo}__head", np.array(verts, float), np.array(quads),
                       srgb_lin(np.array(cols)), mats, joints["head"], piv["head"], col, mids)
        group = [ob]
        out[f"face_{emo}"] = group
    return out


def _lab(c):
    c = srgb_lin(c)
    M_ = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
    xyz = c @ M_.T / np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.array([116 * f[1] - 16, 500 * (f[0] - f[1]), 200 * (f[1] - f[2])])


def preview(preset="balanced", scene_name="TV_Preview", location=(0, 0, 0), clear=True):
    """Собрать в отдельной сцене открытого Blender с приставкой TVP_ (имена не пересекаются со сценой аниматора)."""
    sc = bpy.data.scenes.get(scene_name) or bpy.data.scenes.new(scene_name)
    bpy.context.window.scene = sc
    if clear:
        for o in list(sc.objects):
            me = o.data if o.type == "MESH" else None
            bpy.data.objects.remove(o)
            if me is not None and me.users == 0:
                bpy.data.meshes.remove(me)
    root, joints, objects = build(preset, prefix=f"TVP{preset[0]}_", col=sc.collection, location=location)
    return root, joints, objects
