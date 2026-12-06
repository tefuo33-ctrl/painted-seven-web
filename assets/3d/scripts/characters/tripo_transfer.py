"""Перенос модели из Tripo (FBX с текстурой) на кубического персонажа male_base.

Модель Tripo — только образец: тело, кисти и суставы остаются нашими (на них работают все анимации).
С модели снимаются:
  * причёска — по кубикам: каждый кубик вокруг нашей головы пересчитывается в точку модели Tripo; если там
    внутри модели и цвет — волосы, кубик становится волосами, его оттенок — по текстуре;
  * цвета — кожа, волосы, рубашка, брюки, туфли, часы (средние по текстуре в известных местах).
Лицо НЕ переносится: оно плоское, как у male_base (брови, глаза, рот — слои эмоций), выступают только нос
и очки.

Соответствие головы (сняты лучами по модели Tripo, метры модели → наши кубики):
  подбородок z 0.770 → 56, брови z 0.878 → 72, лицо спереди y −0.062 → −9, ширина лица 0.138 → 18 кубиков,
  центр головы x −0.001 → 0. Масштаб по x и y — 130 кубиков на метр, по z — 148 ниже бровей и 130 выше.

Запуск в Blender (через MCP или Scripting):
    exec(open(r"D:/Dev/painted-seven-web/assets/3d/scripts/characters/tripo_transfer.py", encoding="utf-8").read())
    bake(r"D:/Dev/p7-source/tripo/model1_convert.fbx", "tripo1")

Результат — data/<имя>.json рядом со скриптом: кубики причёски (x, y, z, оттенок) и цвета. blocky_male.py
читает его в make_hair_tripo; сама модель Tripo (180 МБ) в репозиторий не кладётся.
"""
import json
import os

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import barycentric_transform

HERE = os.path.dirname(os.path.abspath(__file__)) if "__file__" in globals() else \
    r"D:\Dev\painted-seven-web\assets\3d\scripts\characters"
DATA = os.path.join(HERE, "data")

# Соответствие головы (см. описание сверху).
CHIN_T, BROW_T, FACE_Y_T, CX_T = 0.770, 0.878, -0.062, -0.001
CHIN, BROW, FACE_Y = 56, 72, -9
S_XY, S_LOW, S_HIGH = 130.0, 148.0, 130.0

# Где брать цвета: точка начала луча и направление (метры модели Tripo).
SAMPLES = {
    "skin": [((-0.035, -0.5, 0.83), (0, 1, 0)), ((0.035, -0.5, 0.83), (0, 1, 0)), ((-0.02, -0.5, 0.81), (0, 1, 0))],
    "shirt": [((0.05, -0.5, 0.62), (0, 1, 0)), ((-0.06, -0.5, 0.58), (0, 1, 0)), ((0.0, 0.5, 0.6), (0, -1, 0))],
    "trousers": [((0.05, -0.5, 0.35), (0, 1, 0)), ((-0.05, -0.5, 0.3), (0, 1, 0)), ((0.0, 0.5, 0.42), (0, -1, 0))],
    "shoes": [((0.05, -0.5, 0.09), (0, 1, 0)), ((-0.05, -0.5, 0.09), (0, 1, 0))],
}


def _tripo_point(X, Y, Z):
    """Центр нашего кубика (x, y, z) → точка в модели Tripo."""
    x = (X + 0.5) / S_XY + CX_T
    y = (Y + 0.5 - FACE_Y) / S_XY + FACE_Y_T
    zc = Z + 0.5
    if zc <= BROW:
        z = CHIN_T + (zc - CHIN) / S_LOW
    else:
        z = BROW_T + (zc - BROW) / S_HIGH
    return Vector((x, y, z))


class Sampler:
    def __init__(self, obj):
        bpy.context.view_layer.update()
        self.obj = obj
        self.inv = obj.matrix_world.inverted()
        self.bvh = BVHTree.FromObject(obj, bpy.context.evaluated_depsgraph_get())
        mat = obj.data.materials[0]
        tex = next(n for n in mat.node_tree.nodes if n.type == "TEX_IMAGE" and "basecolor" in n.image.name.lower())
        img = tex.image
        if img.size[0] == 0:
            img.reload()
        self.W, self.H = img.size
        px = np.empty(self.W * self.H * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        self.px = px.reshape(self.H, self.W, 4)
        self.me = obj.data
        self.uv = self.me.uv_layers.active.data

    def color(self, loc, fi):
        """Цвет текстуры (линейный RGB) в точке loc на грани fi."""
        poly = self.me.polygons[fi]
        li = list(poly.loop_indices)
        vs = [self.me.vertices[self.me.loops[i].vertex_index].co for i in li]
        uv = [Vector((self.uv[i].uv.x, self.uv[i].uv.y, 0)) for i in li]
        best = uv[0]
        for k in range(1, len(vs) - 1):           # треугольник веера, в котором точка
            p = barycentric_transform(loc, vs[0], vs[k], vs[k + 1], uv[0], uv[k], uv[k + 1])
            if p.x != p.x or p.y != p.y:          # вырожденный треугольник
                continue
            best = p
            if 0 <= p.x <= 1 and 0 <= p.y <= 1:
                break
        u = min(max(best.x, 0), 0.9999)
        v = min(max(best.y, 0), 0.9999)
        return self.px[int(v * self.H), int(u * self.W), :3]

    def probe(self, p):
        """(внутри ли модели, цвет ближайшей поверхности, расстояние до неё)."""
        loc, nor, fi, dist = self.bvh.find_nearest(p)
        if loc is None:
            return False, None, 9.0
        inside = (p - loc).dot(nor) < 0
        return inside, self.color(loc, fi), dist

    def ray_color(self, origin, direction):
        loc, nor, fi, dist = self.bvh.ray_cast(Vector(origin), Vector(direction))
        return None if loc is None else self.color(loc, fi)


def lum(c):
    """Яркость (текстура JPG — значения уже в sRGB)."""
    return float(0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2])


def is_hair(c):
    """Волосы на текстуре — тёмные и почти серые (кожа — тёплая, рубашка — светлая)."""
    return lum(c) < 0.32 and (c[0] - c[2]) < 0.08


def lin_to_hex(c):
    """Цвет текстуры (sRGB 0…1) → #rrggbb."""
    return "#" + "".join(f"{int(round(min(max(v, 0), 1) * 255)):02x}" for v in c)


def head_mask():
    """Наша голова (кубики тела головы) — без неё волосы не ставятся внутрь черепа."""
    import importlib.util
    import sys
    spec = importlib.util.spec_from_file_location("blocky_male_t", os.path.join(HERE, "blocky_male.py"))
    bm = importlib.util.module_from_spec(spec)
    sys.modules["blocky_male_t"] = bm
    spec.loader.exec_module(bm)
    G = bm.VoxGrid()
    P = bm.body_parts(G)
    return bm, G, P


def bake(fbx_path, name, obj_name=None):
    obj = bpy.data.objects.get(obj_name) if obj_name else None
    if obj is None:
        before = set(bpy.data.objects)
        bpy.ops.import_scene.fbx(filepath=fbx_path)
        obj = next(o for o in bpy.data.objects if o not in before and o.type == "MESH")
    obj.location = (0, 0, 0)
    smp = Sampler(obj)
    bm, G, P = head_mask()
    H = P["head"]

    # --- Цвета.
    colors = {}
    for key, rays in SAMPLES.items():
        cs = [c for c in (smp.ray_color(o, d) for o, d in rays) if c is not None]
        colors[key] = lin_to_hex(np.mean(cs, axis=0))

    # --- Причёска: кубики вокруг головы выше подбородка.
    region = (G.AX < 16) & (G.Y >= -15) & (G.Y < 15) & (G.Z >= 57) & ~H
    shell = bm.dil(H, 1) & ~H                     # слой прямо на черепе: закрыть его там, где у Tripo волосы
    cells, lums = [], []
    for X, Y, Z, on_shell in zip(G.X[region], G.Y[region], G.Z[region], shell[region]):
        inside, c, dist = smp.probe(_tripo_point(int(X), int(Y), int(Z)))
        if c is None or not is_hair(c):
            continue
        if inside or (on_shell and dist < 1.5 / S_XY):
            cells.append((int(X), int(Y), int(Z)))
            lums.append(lum(c))
    lums = np.array(lums)
    hair_lin = np.mean([smp.ray_color(o, d) for o, d in [((0.0, 0.5, 0.92), (0, -1, 0)), ((0.0, -0.5, 0.97), (0, 1, 0)),
                                                          ((-0.5, 0.0, 0.9), (1, 0, 0))]], axis=0)
    colors["hair"] = lin_to_hex(hair_lin)
    # Оттенок кубика: на сколько ступеней палитры светлее/темнее среднего (по яркости текстуры).
    mid = float(np.median(lums)) if len(lums) else 0.15
    shade = np.clip(np.round((lums - mid) / 0.05), -2, 2).astype(int) if len(lums) else []
    out = {"source": os.path.basename(fbx_path), "voxels": [[x, y, z, int(s)] for (x, y, z), s in zip(cells, shade)],
           "colors": colors,
           "mapping": {"chin_t": CHIN_T, "brow_t": BROW_T, "face_y_t": FACE_Y_T, "cx_t": CX_T,
                       "s_xy": S_XY, "s_low": S_LOW, "s_high": S_HIGH}}
    os.makedirs(DATA, exist_ok=True)
    with open(os.path.join(DATA, name + ".json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False)
    print("OK", name, len(cells), "кубиков волос", colors)
    return out
