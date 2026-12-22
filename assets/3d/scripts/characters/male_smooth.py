"""Мужчина в костюме (male_base, пресет gentleman) — ровные формы вместо лесенок.

blocky_male.py собирал его из кубиков 2 см: при движении головы на лице открывались просветы (см. weld),
читались стыки пластин, а при наклоне и сгибе в поясе и локтях открывались чёрные щели. Здесь те же вещи с теми же
именами узлов, шарнирами и материалами собраны на сетке 1 см крупными цельными блоками. Меняются только
сетки деталей; скелет, клипы, очки, причёски (кудри Тиму нравятся прежние) и рубашка tripo1 берутся из готового
male_base.glb без изменений.

  blender -b --factory-startup --python male_smooth.py -- <исходный male_base.glb> <куда записать.glb>

Единицы — сантиметры: x > 0 — левая сторона персонажа, лицо на −y, стопы на z = 0.
"""
import copy
import json
import os
import struct
import sys

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import blocky_male as B  # noqa: E402
from voxel import Grid  # noqa: E402

NX, NY, NZ = 104, 80, 184
X, Y, Z = np.meshgrid(np.arange(NX) - NX // 2, np.arange(NY) - NY // 2, np.arange(NZ), indexing="ij")
AX = np.where(X >= 0, X, -1 - X)
PIVOT = {n: tuple(c * 2 for c in p) for n, _, p in B.SEGMENTS}          # шарниры, см

SKIN = B.SKIN
T = B.tint


def box(x0, x1, y0, y1, z0, z1):
    """Пара зеркальных брусков, границы включительно; x — от середины."""
    return (AX >= x0) & (AX <= x1) & (Y >= y0) & (Y <= y1) & (Z >= z0) & (Z <= z1)


def xbox(x0, x1, y0, y1, z0, z1):
    return (X >= x0) & (X <= x1) & (Y >= y0) & (Y <= y1) & (Z >= z0) & (Z <= z1)


def blk(x0, x1, y0, y1, z0, z1, c=1, inner=False):
    """Ровный блок с одной фаской c на вертикальных рёбрах (inner — и на внутренних, у рук и ног)."""
    m = box(x0, x1, y0, y1, z0, z1)
    side = (AX > x1 - c) | ((AX < x0 + c) if inner else False)
    return m & ~(side & ((Y < y0 + c) | (Y > y1 - c)))


def ball(name, r):
    """Шар вокруг шарнира: закрывает сустав при любом сгибе (в покое спрятан внутри блоков)."""
    x, y, z = PIVOT[name + "_L"]
    return (AX + .5 - x) ** 2 + (Y + .5 - y) ** 2 + (Z + .5 - z) ** 2 <= r * r


class Part:
    """Кусок вещи на одном шарнире: материал и оттенок каждого кубика."""

    def __init__(self):
        self.mat = np.zeros(X.shape, np.int16)
        self.shade = np.zeros(X.shape, np.int16)
        self.pals = {}

    def put(self, mask, pal, shade=0):
        i = next((k for k, p in self.pals.items() if p is pal), len(self.pals) + 1)
        self.pals[i] = pal
        self.mat[mask] = i
        self.shade[mask] = shade
        return self

    def cut(self, mask):
        self.mat[mask] = 0
        return self


def one(mask, pal, shade=0):
    return Part().put(mask, pal, shade)


def limbs(mask, pal, name, out, item, extra=()):
    """Одинаковая деталь на обе стороны: левая и правая — отдельные узлы."""
    for s, side in (("L", X >= 0), ("R", X < 0)):
        p = one(mask & side, pal)
        for m, q in extra:
            p.put(m & side, q)
        out[f"M_{item}__{name}_{s}"] = p


# --- голова -------------------------------------------------------------------------------------------
def head():
    def ring(hw, y1, z0, z1):                                   # перед плоский на всю высоту; на ребре — 1 см
        return box(0, hw, -18, y1, z0, z1) & ~((AX == hw) & ((Y == -18) | (Y == y1)))
    h = ring(13, 6, 112, 113) | ring(15, 10, 114, 115) | ring(16, 14, 116, 117) | ring(17, 17, 118, 157)
    h |= box(0, 7, -8, 6, 104, 111)                             # шея — вместе с головой: щели у ворота нет
    ear = box(18, 20, -4, 3, 126, 138) & ~((Z == 138) & ((Y == -4) | (Y == 3))) & ~((Z <= 128) & (Y >= 2))
    h |= ear & ~box(20, 20, -2, 1, 129, 135)
    h |= box(0, 1, -20, -19, 128, 139) | box(0, 2, -21, -19, 128, 131) | box(0, 1, -22, -22, 128, 131)
    return h


# --- костюм -------------------------------------------------------------------------------------------
BTN = 88                                                          # где сходятся лацканы
VW = np.minimum(1 + np.clip(Z - BTN, 0, None) // 2, 11)                           # полуширина выреза: ровная линия 1 : 2
OPEN = (Z >= BTN) & (AX <= VW)


def lapel():
    """Лацкан с острым уголком: наружный край идёт под 45°, над уголком — воротник пиджака."""
    outer = np.where(Z < 103, 3 + (Z - BTN), 13 + (Z - 103) // 3)
    return (Z >= BTN) & (Z <= 109) & (AX > VW) & (AX <= np.minimum(outer, 17))


def jacket(kind):
    out, J, double = {}, T("jacket"), kind == "double"
    item = "jacket_" + kind
    body = blk(0, 23, -14, 13, 72, 107, 2) | blk(0, 23, -12, 11, 108, 109) | box(0, 19, -10, 10, 110, 111)
    body |= box(0, 12, 7, 12, 110, 113)                           # воротник сзади
    t = one(body & ~(OPEN & (Y <= -11)) & ~box(0, 11, -14, 6, 104, 113), J)
    p = one(blk(0, 23, -14, 13, 52, 71, 2) | blk(0, 22, -13, 12, 72, 79, 2), J)   # верх спрятан в туловище: пояс не раскрывается
    lap = lapel()
    if double:                                                    # запах: край от точки выреза наискось, потом вниз
        edge = np.maximum(-10, -2 - (BTN - Z))
        flap = (X >= edge) & (AX <= 21) & (Y == -15) & (Z < BTN)
        flap |= (X >= 0) & (AX <= 21) & (AX > VW) & (Y == -15) & (Z >= BTN) & (Z <= 107)
        t.put(flap & (Z >= 72), J)
        p.put(flap & (Z >= 52) & (Z < 72), J)
        t.put(lap & (((X < 0) & (Y == -15)) | ((X >= 0) & (Y == -16))), J, 1)
        for x, z in ((12, 84), (4, 76), (-6, 76)):
            t.put(xbox(x, x + 1, -16, -16, z, z + 1), B.BUTTON)
        t.put(xbox(-16, -15, -15, -15, 84, 85), B.BUTTON)
        for x in (4, -6):
            p.put(xbox(x, x + 1, -16, -16, 64, 65), B.BUTTON)
        front = -16
    else:
        t.put(lap & (Y == -15), J, 1)
        for z in (84, 76):
            t.put(xbox(-1, 0, -15, -15, z, z + 1), B.BUTTON)
        front = -15
    t.put(xbox(13, 19, front, front, 93, 94), J)                  # нагрудный карман и платок
    t.put(xbox(13, 17, front, front, 95, 96) | xbox(14, 15, front, front, 97, 98), B.SQUARE)
    p.put(xbox(8, 18, front, front, 61, 63) | xbox(-19, -12, -15, -15, 61, 63), J)
    t.put(ball("upperarm", 6.8) & ~body, J)
    out[f"M_{item}__torso"], out[f"M_{item}__pelvis"] = t, p
    limbs(blk(24, 39, -8, 7, 79, 109, 1, True) | blk(25, 38, -7, 6, 110, 111), J, "upperarm", out, item)
    limbs(blk(25, 38, -9, 6, 66, 87, 1, True) | ball("forearm", 6.2), J, "forearm", out, item,
          [(blk(26, 37, -8, 5, 61, 65, 1, True), T("shirt"))])
    return out


def stripes(parts):
    """Тонкая полоска ткани (single_stripe)."""
    for p in parts.values():
        j = next(i for i, q in p.pals.items() if q is T("jacket"))
        p.shade[(p.mat == j) & (X % 6 == 0)] += 2
    return parts


def clothes():
    out = {}
    # Рубашка в вырезе чуть темнее воротника — край воротника читается и на белом.
    sh = one(box(0, 15, -13, 6, 80, 107) & (AX <= VW + 2), T("shirt"), -2)
    out["M_shirt_body__torso"] = sh.put(blk(0, 11, -13, 9, 106, 112) & ~box(0, 7, -9, 7, 111, 112), T("shirt"), 1)
    # Воротник: крыло идёт от узла вниз и наружу и уходит ПОД лацкан (пиджак — слоем выше, острых концов не видно).
    wing = (Y == -14) & (Z <= 111) & (AX >= 2) & (AX <= VW) & (Z >= 107 - (AX - 2) * 4 // 3)
    wing |= box(5, 11, -15, -14, 110, 111) & (AX <= VW)           # перегиб воротника у шеи
    out["M_collar__torso"] = one(wing, T("shirt"), 2)
    # Галстук: узел-трапеция между крыльями, перехват, полотно расширяется и уходит под запах; косая полоска ткани.
    tie = Part()
    w = np.select([Z >= 103, Z >= 99, Z >= 95], [1, 2, 3], 4)
    blade = (AX <= np.minimum(w, VW)) & (Y == -14) & (Z >= BTN) & (Z <= 104)
    blade |= (AX <= np.minimum(w - 1, VW)) & (Y == -15) & (Z >= BTN) & (Z <= 103)          # середина выпуклая
    tie.put(blade, T("tie"), 2)
    tie.shade[blade & ((Z - X) % 7 < 2)] = -3
    tie.shade[blade & (((AX == 0) & (Z >= 98)) | (Z >= 103))] = -4                         # складка под узлом
    k = np.select([Z >= 109, Z >= 106], [3, 2], 1)
    knot = (AX <= k) & (Y >= -16) & (Y <= -14) & (Z >= 105) & (Z <= 110) & ~((Y == -16) & (AX == k))
    out["M_tie__torso"] = tie.put(knot, T("tie"), 2)
    tie.shade[knot & ((Z + X) % 7 < 2)] = -3
    TR = T("trousers")
    out["M_trousers_plain__pelvis"] = one(blk(0, 19, -11, 10, 50, 71, 2), TR)
    limbs(blk(2, 18, -8, 7, 27, 59, 1, True), TR, "thigh", out, "trousers_plain")
    limbs(blk(3, 17, -7, 6, 10, 37, 1, True), TR, "shin", out, "trousers_plain")
    limbs(blk(3, 17, -17, 7, 2, 5, 2) | blk(4, 16, -10, 6, 6, 9), T("shoes"), "foot", out, "shoes_oxford",
          [(blk(2, 18, -18, 8, 0, 1, 2), B.SOLE)])
    return out


def weld(o):
    """Свести грани вершина к вершине. Игра чуть утапливает внутренние слои (кожу, рубашку), сдвигая вершины по
    отдельности: если длинная грань проходит мимо чужой вершины, там открывалась щель толщиной в волос."""
    me = o.data
    P = np.rint(np.array([v.co[:] for v in me.vertices]) * 1000).astype(int)
    lines = [{}, {}, {}]                                          # точки на каждой прямой вдоль оси
    for p in {tuple(q) for q in P}:
        for a in range(3):
            lines[a].setdefault((p[(a + 1) % 3], p[(a + 2) % 3]), set()).add(p[a])
    verts, faces, cols, mats, at = [], [], [], [], {}
    col = me.color_attributes["Col"].data
    for f in me.polygons:
        q, ring = [tuple(P[i]) for i in f.vertices], []
        for a, b in zip(q, q[1:] + q[:1]):
            ax = next(i for i in range(3) if a[i] != b[i])
            on = [t for t in lines[ax][(a[(ax + 1) % 3], a[(ax + 2) % 3])] if min(a[ax], b[ax]) < t < max(a[ax], b[ax])]
            ring.append(a)
            for t in sorted(on, reverse=a[ax] > b[ax]):
                c = list(a)
                c[ax] = t
                ring.append(tuple(c))
        c, n = tuple(col[f.loop_start].color_srgb), np.array(f.normal)
        ax = int(np.abs(n).argmax())
        u, w = [i for i in range(3) if i != ax]
        # Треугольники без вырожденных: на каждом шаге срезаем самый «толстый» угол.
        ring = list(ring)
        area = lambda a, b, d: (b[u] - a[u]) * (d[w] - a[w]) - (b[w] - a[w]) * (d[u] - a[u])
        sign = 1 if sum(area(ring[0], ring[i], ring[i + 1]) for i in range(1, len(ring) - 1)) > 0 else -1
        while len(ring) >= 3:
            best, bi = 0, None
            for i in range(len(ring)):
                a, b, d = ring[i - 1], ring[i], ring[(i + 1) % len(ring)]
                s = area(a, b, d) * sign
                rest = [r for r in ring if r not in (a, b, d)]
                if s <= 0 or (len(ring) > 3 and all(area(a, d, r) == 0 for r in rest)):
                    continue                                      # после среза остались бы точки на одной прямой
                if best == 0 or s < best:
                    best, bi = s, i
            if bi is None:
                raise SystemExit("weld: не разрезать грань " + o.name)
            tri = [ring[bi - 1], ring[bi], ring[(bi + 1) % len(ring)]]
            faces.append([at.setdefault((t, ax, n[ax] > 0, c), len(at)) for t in tri])
            cols.append(c)
            mats.append(f.material_index)
            ring.pop(bi)
    verts = [None] * len(at)
    for (t, *_), i in at.items():
        verts[i] = [x / 1000 for x in t]
    new = bpy.data.meshes.new(me.name)
    new.from_pydata(verts, [], faces)
    for m in me.materials:
        new.materials.append(m)
    attr = new.color_attributes.new("Col", "BYTE_COLOR", "CORNER")
    attr.data.foreach_set("color_srgb", [x for c in cols for x in c * 3])
    new.polygons.foreach_set("material_index", mats)
    new.update()
    o.data = new


# --- сборка -------------------------------------------------------------------------------------------
def make(name, part, col):
    g = Grid(.01, size_xy=NX * .01, size_y=NY * .01, height=NZ * .01)
    g.mat[:], g.shade[:] = part.mat, part.shade
    pals = {k: p for k, p in part.pals.items() if (g.mat == k).any()}
    # Кромки и тени по рядам кубиков не рисуем: объём даёт свет игры, а ряды читались как стыки.
    o = g.build_mesh(name, pals, col, face_light={"top": 0, "side": 0, "bottom": 0}, edge_light=False, occlusion=False)
    if not name.startswith("M_jacket"):               # наружный слой игра не утапливает
        weld(o)
    piv = PIVOT[name.split("__")[1]]
    # Внутренняя часть сустава на 1,5 мм тоньше наружной: совпадающих граней нет, стык не мерцает и не чернеет.
    if any(t in name for t in ("__forearm", "__shin", "__pelvis")) and "trousers_plain__pelvis" not in name:
        c = np.array([v.co[:] for v in o.data.vertices])
        lo, hi = c.min(0), c.max(0)
        for v in o.data.vertices:
            for i in (0, 1):
                m, h = (lo[i] + hi[i]) / 2, (hi[i] - lo[i]) / 2
                v.co[i] = m + (v.co[i] - m) * (1 - .0015 / h)
    for v in o.data.vertices:
        v.co.x -= piv[0] * .01
        v.co.y -= piv[1] * .01
        v.co.z -= piv[2] * .01
    return o


def hands_and_faces(col):
    """Кисти и лица — из blocky_male: форма та же (под неё посчитан хват карт), бороздки и ямочка мягче."""
    G = B.VoxGrid()
    P = B.body_parts(G)
    seg = B.segment_of(G, P)
    body = B.make_body(G, P)
    for hp in P["hands"].values():
        for m in hp.values():
            body.shade[m] = np.clip(body.shade[m], -1, 0)
    empties = {}
    for n, _, p in B.SEGMENTS:
        e = empties[n] = bpy.data.objects.new("T_" + n, None)
        col.objects.link(e)
        e.location = tuple(c * B.V for c in p)
    bpy.context.view_layer.update()
    names = [s[0] for s in B.SEGMENTS]
    for m, owner in B.joint_balls(G, P):
        if names[owner].startswith("hand"):
            fill = m & ~(body.mat > 0) & B.dil(B.dil(body.mat > 0) & (seg == owner), 2)
            body.put(fill, 1, B.SKIN)
            seg = np.where(fill, owner, seg)
    B.DIMPLE.colors[:] = ["#b06a38", "#bb743f", "#c47c46"]
    draw = Grid.build_mesh                                        # и кисти — без тёмных рядов по кромкам
    B.Grid.build_mesh = lambda g, n, p, c: draw(g, n, p, c, face_light={"top": 0, "side": 0, "bottom": 0}, edge_light=False, occlusion=False)
    objs = [o for o in B.build_item(body, seg, col, empties) if any(k in o.name for k in ("hand_", "finger", "thumb"))]
    B.Grid.build_mesh = draw
    for n, rows in B.EMOTIONS.items():
        objs += B.build_item(B.make_face(G, n, rows), seg, col, empties)
    for o in objs:
        if o.name.startswith("M_body"):
            for v in o.data.vertices:
                v.co += o.location
            o.location = (0, 0, 0)
        weld(o)
    for o in objs:                                                # вершины — от шарнира, как у остальных
        piv = empties[o.name.split("__")[1]].location
        for v in o.data.vertices:
            v.co += o.location - piv
    return objs


def read(path):
    b = open(path, "rb").read()
    n = struct.unpack("<I", b[12:16])[0]
    return json.loads(b[20:20 + n]), b[28 + n:]


def swap(src, new, dst):
    """Подменить сетки узлов src сетками из new. Скелет, клипы и остальные узлы — байт в байт."""
    a, ab = read(src)
    n, nb = read(new)
    ab = bytearray(ab)
    names = {m["name"]: i for i, m in enumerate(a["materials"])}
    nodes = {x["name"]: x for x in a["nodes"]}
    index = {x["name"]: i for i, x in enumerate(a["nodes"])}
    acc = {}

    def accessor(i):
        if i not in acc:
            s = copy.deepcopy(n["accessors"][i])
            v = copy.deepcopy(n["bufferViews"][s["bufferView"]])
            while len(ab) % 4:
                ab.append(0)
            at = v.get("byteOffset", 0)
            v["byteOffset"], v["buffer"] = len(ab), 0
            ab.extend(nb[at:at + v["byteLength"]])
            a["bufferViews"].append(v)
            s["bufferView"] = len(a["bufferViews"]) - 1
            a["accessors"].append(s)
            acc[i] = len(a["accessors"]) - 1
        return acc[i]
    done = set()
    for x in n["nodes"]:
        if "mesh" not in x:
            continue
        m = copy.deepcopy(n["meshes"][x["mesh"]])
        for q in m["primitives"]:
            q["attributes"] = {k: accessor(v) for k, v in q["attributes"].items()}
            q["indices"] = accessor(q["indices"])
            q["material"] = names[n["materials"][q["material"]]["name"]]
        a["meshes"].append(m)
        node = nodes.get(x["name"])
        if node is None:
            raise SystemExit("нет узла " + x["name"])
        for k in ("translation", "rotation", "scale", "matrix"):
            node.pop(k, None)
        node["mesh"] = len(a["meshes"]) - 1
        done.add(x["name"])
    # Куски переделанных вещей, которых больше нет (например, тело под одеждой не трогаем — оно остаётся).
    items = {d.split("__")[0] for d in done} - {"M_body"}
    print("## заменено", len(done), "осталось старых:", [k for k in index if "__" in k and k.split("__")[0] in items and k not in done])
    pack(a, ab, dst)


def pack(a, ab, dst):
    """Записать .glb, выбросив неиспользуемые сетки и данные."""
    used = sorted({x["mesh"] for x in a["nodes"] if "mesh" in x})
    mm = {o: i for i, o in enumerate(used)}
    a["meshes"] = [a["meshes"][i] for i in used]
    for x in a["nodes"]:
        if "mesh" in x:
            x["mesh"] = mm[x["mesh"]]
    keep = set()
    for m in a["meshes"]:
        for q in m["primitives"]:
            keep |= set(q["attributes"].values()) | {q["indices"]}
    for c in a.get("animations", []):
        for s in c["samplers"]:
            keep |= {s["input"], s["output"]}
    keep = sorted(keep)
    am = {o: i for i, o in enumerate(keep)}
    a["accessors"] = [a["accessors"][i] for i in keep]
    for m in a["meshes"]:
        for q in m["primitives"]:
            q["attributes"] = {k: am[v] for k, v in q["attributes"].items()}
            q["indices"] = am[q["indices"]]
    for c in a.get("animations", []):
        for s in c["samplers"]:
            s["input"], s["output"] = am[s["input"]], am[s["output"]]
    views, out, vm = [], bytearray(), {}
    for s in a["accessors"]:
        i = s["bufferView"]
        if i not in vm:
            v = dict(a["bufferViews"][i])
            while len(out) % 4:
                out.append(0)
            at = v.get("byteOffset", 0)
            v["byteOffset"] = len(out)
            out.extend(ab[at:at + v["byteLength"]])
            views.append(v)
            vm[i] = len(views) - 1
        s["bufferView"] = vm[i]
    a["bufferViews"], a["buffers"] = views, [{"byteLength": len(out)}]
    j = json.dumps(a, ensure_ascii=False, separators=(",", ":")).encode()
    j += b" " * (-len(j) % 4)
    out += b"\0" * (-len(out) % 4)
    a = struct.pack("<III", 0x46546C67, 2, 28 + len(j) + len(out)) + struct.pack("<II", len(j), 0x4E4F534A) + j
    open(dst, "wb").write(a + struct.pack("<II", len(out), 0x4E4942) + out)


def main():
    src, dst = sys.argv[sys.argv.index("--") + 1:][:2]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    col = bpy.context.scene.collection
    H = head()
    # Нос оттенён, как раньше: без этого в мягком свете игры он сливался с лицом. Уши чуть темнее лица.
    nose = H & (Y <= -19)
    shade = np.zeros(H.shape, int)
    shade[nose & (X < 0)] = -1
    shade[nose & (Y == -22)] = 1
    shade[nose & (Y == -22) & (X < 0)] = 0
    shade[H & (Y == -18) & (AX <= 2) & (Z >= 126) & (Z <= 127)] = -1
    ear = H & (AX >= 18)
    shade[ear] = -1
    shade[ear & (AX == 19) & (Y >= -2) & (Y <= 1) & (Z >= 129) & (Z <= 135)] = -2
    skull = one(H, SKIN)
    skull.shade = shade
    parts = {"M_body__head": skull, **clothes()}
    parts.update(jacket("double"))
    parts.update(jacket("single"))
    parts.update(stripes({k.replace("single", "single_stripe"): p for k, p in jacket("single").items()}))
    objs = [make(n, p, col) for n, p in parts.items()] + hands_and_faces(col)
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        if o.parent:
            o.parent = None
        o.matrix_world.identity()
        o.location = (0, 0, 0)
        o.select_set(True)
    tmp = dst + ".parts.glb"
    bpy.ops.export_scene.gltf(filepath=tmp, export_format="GLB", use_selection=True, export_yup=True,
                              export_vertex_color="MATERIAL", export_animations=False)
    swap(src, tmp, dst)
    os.remove(tmp)
    tri = {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs}
    look = [k for k in tri if "single" not in k and (not k.startswith("M_face_") or "neutral" in k)]
    print("OK", dst, "треугольников у персонажа:", sum(tri[k] for k in look), {k: tri[k] for k in look if tri[k] > 250})


if __name__ == "__main__":
    main()
