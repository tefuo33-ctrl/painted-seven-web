"""Нос готовой модели: своя форма и оттенки кожи, чтобы он не сливался с лицом (у базового оттенки уже есть).

Раньше вся кожа была одного цвета, и нос было не видно. Старый нос вырезается, лицо под ним закрывается, новый
собирается из коробок с оттенками. Цвет кожи в гардеробе по-прежнему меняется: в вершинах только соотношения.
Применять один раз, после recolor.py, к файлу до сжатия (assets/3d/export), потом scripts/pack-models.mjs:

  python assets/3d/scripts/characters/nose.py man_01 модель.glb [куда.glb]
"""
import struct
import sys

import numpy as np

from recolor import Glb

# оттенки: F — перёд со светлой стороны, D — перёд с тёмной, R/L — бока, T — верх, B — низ
BRIDGE = dict(F=.97, D=.89, R=.84, L=.79, T=1, B=.8)
WINGS = dict(F=.91, D=.85, R=.82, L=.77, T=.97, B=.74)
TIP = dict(F=1.08, D=.98, R=.86, L=.81, T=1.06, B=.74)
# минималистичный нос: один ровный тон спереди, мягкие бока
SMALL = dict(F=1.05, D=1.05, R=.88, L=.84, T=1.04, B=.76)
LINE = dict(F=.95, D=.95, R=.9, L=.87, T=1, B=.9)

# face — плоскость лица; old — где был старый нос (полуширина, низ, верх); boxes — (полуширина, низ, верх, перёд, оттенки);
# under — тень под носом (полуширина, низ, верх, оттенок). Метры, система головы.
NOSES = {
    "man_01": dict(face=.19, old=(.02, .12, .21), under=(.024, .11, .123, .8), boxes=[
        (.014, .15, .216, .206, BRIDGE), (.03, .124, .147, .21, WINGS), (.019, .123, .157, .226, TIP)]),
    "man_02": dict(face=.19, old=(.04, .17, .25), under=None, boxes=[
        (.02, .215, .256, .212, BRIDGE), (.04, .17, .205, .214, WINGS), (.024, .169, .222, .234, TIP)]),
    "man_03": dict(face=.165, old=None, under=(.019, .077, .086, .86), boxes=[
        (.0105, .11, .15, .1725, LINE), (.0195, .086, .113, .187, SMALL)]),
    "man_04": dict(face=.19, old=(.04, .14, .25), under=None, boxes=[
        (.02, .17, .229, .211, BRIDGE), (.04, .14, .17, .213, WINGS), (.022, .139, .18, .232, TIP)]),
    "man_05": dict(face=.19, old=(.05, .01, .13), under=None, boxes=[
        (.021, .05, .104, .208, BRIDGE), (.05, .01, .044, .215, WINGS), (.031, .009, .066, .242, TIP)]),
    "woman_02": dict(face=.19, old=(.03, .12, .19), under=(.024, .11, .12, .88), boxes=[
        (.012, .16, .2, .1965, LINE), (.025, .12, .165, .225, SMALL)]),
    "woman_01": dict(face=.19, old=(.03, .06, .1), under=(.024, .05, .06, .88), boxes=[
        (.012, .1, .135, .1965, LINE), (.025, .06, .1, .225, SMALL)]),
    "young_woman_cubes": dict(face=.12, old=(.01, .11, .15), under=(.011, .103, .109, .88), boxes=[
        (.012, .109, .125, .134, SMALL)]),
}


def hue(skin, k):
    """Тень кожи не серая, а теплее и гуще (как у базового); светлее 1 цвет вершины быть не может."""
    c = skin * np.array([k, k ** 2.2, k ** 2.8])
    return c / max(1, c.max())


def build(n, skin):
    pos, nor, col = [], [], []

    def quad(a, b, c, d, normal, k):
        pos.extend([a, b, c, a, c, d])
        nor.extend([normal] * 6)
        col.extend([hue(skin, k)] * 6)

    s, f = .45, .893  # бока чуть повёрнуты к зрителю: иначе при свете сверху они чёрные, как царапины

    def box(w, y0, y1, z1, t):
        z0 = n["face"] - .002
        quad((-w, y0, z1), (0, y0, z1), (0, y1, z1), (-w, y1, z1), (0, 0, 1), t["D"])
        quad((0, y0, z1), (w, y0, z1), (w, y1, z1), (0, y1, z1), (0, 0, 1), t["F"])
        quad((w, y0, z1), (w, y0, z0), (w, y1, z0), (w, y1, z1), (s, 0, f), t["R"])
        quad((-w, y0, z0), (-w, y0, z1), (-w, y1, z1), (-w, y1, z0), (-s, 0, f), t["L"])
        quad((-w, y1, z1), (w, y1, z1), (w, y1, z0), (-w, y1, z0), (0, 1, 0), t["T"])
        quad((-w, y0, z0), (w, y0, z0), (w, y0, z1), (-w, y0, z1), (0, -s, f), t["B"])

    z = n["face"]
    if n["old"]:
        w, y0, y1 = n["old"]
        quad((-w, y0, z), (w, y0, z), (w, y1, z), (-w, y1, z), (0, 0, 1), 1)
    if n["under"]:
        w, y0, y1, k = n["under"]
        z += .0006
        quad((-w, y0, z), (w, y0, z), (w, y1, z), (-w, y1, z), (0, 0, 1), k)
    for b in n["boxes"]:
        box(*b)
    return [np.array(x, "f4") for x in (pos, nor, col)]


def add(g, data, kind, target, comp):
    g.b += b"\0" * (-len(g.b) % 4)
    raw = data.tobytes()
    g.j["bufferViews"].append(dict(buffer=0, byteOffset=len(g.b), byteLength=len(raw), target=target))
    g.b += raw
    a = dict(bufferView=len(g.j["bufferViews"]) - 1, componentType=comp, count=len(data), type=kind)
    if kind == "VEC3":
        a["min"], a["max"] = data.min(0).tolist(), data.max(0).tolist()
    g.j["accessors"].append(a)
    return len(g.j["accessors"]) - 1


def nose(who, src, dst):
    n = NOSES[who]
    g = Glb(src)
    asset = g.j["asset"].setdefault("extras", {})
    assert not asset.get("nose"), "нос уже сделан"
    asset["nose"] = 1
    found = [x for x in g.j["nodes"] if x.get("name", "").endswith("__head") and "_skin" in x["name"] and "dark" not in x["name"]]
    node = next((x for x in found if "nose" in x["name"]), found[0])
    p, = g.j["meshes"][node["mesh"]]["primitives"]
    a = p["attributes"]
    P, N, C = (g.read(a[k]) for k in ("POSITION", "NORMAL", "COLOR_0"))
    tri = g.read(p["indices"]).reshape(-1, 3).astype(int)
    skin = np.median(C, 0)
    if "nose" in node["name"]:  # нос отдельной вещью: заменяется целиком
        gone = np.ones(len(tri), bool)
    else:
        w, y0, y1 = n["old"]
        v = P[tri]
        e = 1e-3
        gone = ((v[..., 2] > n["face"] - e) & (abs(v[..., 0]) < w + e) & (v[..., 1] > y0 - e) & (v[..., 1] < y1 + e)).all(1)
        gone &= v[..., 2].max(1) > n["face"] + e  # само лицо остаётся
        assert not (P[tri[~gone]][..., 2] > n["face"] + e).any(), "остался кусок старого носа"
    keep = tri[~gone]
    used = np.unique(keep)
    new = np.full(len(P), -1)
    new[used] = np.arange(len(used))
    pos, nor, col = build(n, skin)
    P, N, C = (np.vstack([old[used], x]).astype("<f4") for old, x in ((P, pos), (N, nor), (C, col)))
    idx = np.concatenate([new[keep].ravel(), np.arange(len(pos)) + len(used)]).astype("<u4")
    p["attributes"] = dict(a, POSITION=add(g, P, "VEC3", 34962, 5126), NORMAL=add(g, N, "VEC3", 34962, 5126), COLOR_0=add(g, C, "VEC3", 34962, 5126))
    p["indices"] = add(g, idx.reshape(-1, 1), "SCALAR", 34963, 5125)
    g.save(dst)
    print(who, node["name"], "убрано граней", int(gone.sum()), "добавлено", len(pos) // 3)


if __name__ == "__main__":
    nose(sys.argv[1], sys.argv[2], sys.argv[-1])
