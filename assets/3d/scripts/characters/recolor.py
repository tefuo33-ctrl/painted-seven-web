"""Сделать одежду, волосы и глаза готовой модели перекрашиваемыми в гардеробе. Вид по умолчанию не меняется.

Цвет детали в игре — цвет вершины × цвет материала. Здесь каждая вещь получает материал Vox_Tint_<ключ>, а в вершинах
остаются только оттенки относительно её основного цвета (того, что занимает больше всего места): игра меняет цвет
материала — оттенки живы. Бывают части светлее основного цвета (лацканы, полоски галстука), а в вершинах больше
единицы хранить нельзя, поэтому они поделены ещё на extras.shade материала, и игра умножает выбранный цвет на это число.
В лице: брови и усы — Vox_BlockBrowHair (красятся вместе с волосами), складки у бровей — Vox_BlockFold,
веки и закрытые глаза — Vox_BlockLid, губы и складки у рта — Vox_BlockDimple (эти три темнеют и светлеют вместе с кожей),
радужка — Vox_BlockPupil. Геометрия и анимации не меняются. Применять один раз к новой модели:

  python assets/3d/scripts/characters/recolor.py man_01 модель.glb [куда.glb]     (файл из assets/3d/export)
"""
import json
import struct
import sys

import numpy as np

# вещь модели → ключ цвета (что не названо — ремень, подошва, пуговицы — не перекрашивается)
ITEMS = {
    "man_01": dict(hair="hair", shirt="shirt", collar="shirt", trousers="trousers", shoes="shoes"),
    "man_02": dict(hair="hair", shirt="shirt", collar="shirt", tie="tie", trousers="trousers", shoes="shoes"),
    "man_03": dict(hair="hair", hair2="hair", coat="coat", coat_dark="coat", lapel="coat", skirt_standing="coat", skirt_seated="coat",
                   sweater="sweater", shirt="shirt", shirt_dark="shirt", tie="tie", tie2="tie", tie_dark="tie",
                   trousers="trousers", shoes="shoes", skin_dark="SKIN"),
    "man_04": dict(hair="hair", shirt="sweater", trousers="trousers", shoes="shoes"),
    "man_05": dict(hair="hair", jacket="jacket", vest="vest", shirt="shirt", tie="tie", trousers="trousers", shoes="shoes"),
    "woman_02": dict(hair="hair", dress="dress", skirt="dress", skirt_standing="dress", skirt_seated="dress", shoes="shoes"),
    "woman_01": dict(hair="hair", dress="dress", skirt="dress", skirt_standing="dress", skirt_seated="dress", shoes="shoes"),
}
# цвета бровей и усов; остальное в материале бровей — складки кожи
BROWS = {"man_01": {"926218", "ac761e"}, "man_02": {"583a24", "4e3420"}, "man_03": {"422a18"}, "man_04": {"623a24"}, "man_05": {"dedad4"}, "woman_01": {"25201b"}, "woman_02": {"9e7648"}}
# у man_02 веки опущенных глаз лежали в материале бровей
LIDS = {"man_02": {"d4966c"}}
# внутри рта: не зависит от цвета кожи
INSIDE = {"4c1216", "9c2228", "d6686c", "461214", "962428", "d0686a", "5c1c20", "a43c3a", "4a1414", "a63630", "ce685c",
          "b01214", "c82828", "541a1a", "d06a5e"}  # красная помада женщины в зелёном


def srgb(v):
    return np.where(v <= .0031308, v * 12.92, 1.055 * np.maximum(v, 1e-9) ** (1 / 2.4) - .055)


def hexes(c):
    return ["%02x%02x%02x" % tuple(x) for x in np.round(srgb(c) * 255).astype(int)]


class Glb:
    def __init__(self, path):
        raw = open(path, "rb").read()
        n = struct.unpack("<I", raw[12:16])[0]
        self.j = json.loads(raw[20:20 + n])
        self.b = bytearray(raw[28 + n:])

    def read(self, i):
        a = self.j["accessors"][i]
        v = self.j["bufferViews"][a["bufferView"]]
        kind = {5126: "<f4", 5125: "<u4", 5123: "<u2"}[a["componentType"]]
        k = {"SCALAR": 1, "VEC3": 3}[a["type"]]
        assert "byteStride" not in v, "нужен файл до сжатия (assets/3d/export)"
        return np.frombuffer(self.b, kind, a["count"] * k, v.get("byteOffset", 0) + a.get("byteOffset", 0)).reshape(-1, k).copy()

    def indices(self, old, idx):
        """Новый список треугольников (вершины общие со старым)."""
        self.b += b"\0" * (-len(self.b) % 4)
        data = idx.astype("<u4").tobytes()
        self.j["bufferViews"].append(dict(buffer=0, byteOffset=len(self.b), byteLength=len(data), target=34963))
        self.b += data
        self.j["accessors"].append(dict(bufferView=len(self.j["bufferViews"]) - 1, componentType=5125, count=len(idx), type="SCALAR"))
        return len(self.j["accessors"]) - 1

    def save(self, path):
        self.b += b"\0" * (-len(self.b) % 4)
        self.j["buffers"][0]["byteLength"] = len(self.b)
        t = json.dumps(self.j, ensure_ascii=False, separators=(",", ":")).encode()
        t += b" " * (-len(t) % 4)
        with open(path, "wb") as f:
            f.write(struct.pack("<4sII", b"glTF", 2, 28 + len(t) + len(self.b)))
            f.write(struct.pack("<I4s", len(t), b"JSON") + t + struct.pack("<I4s", len(self.b), b"BIN\0") + self.b)


def look(g):
    """Цвет каждого треугольника, как его видно (для проверки, что вид прежний)."""
    out = {}
    for n in g.j["nodes"]:
        if "mesh" not in n:
            continue
        rows = []
        for p in g.j["meshes"][n["mesh"]]["primitives"]:
            f = np.array(g.j["materials"][p["material"]]["pbrMetallicRoughness"].get("baseColorFactor", [1] * 4)[:3])
            i = g.read(p["indices"]).ravel()
            rows.append(np.hstack([g.read(p["attributes"]["POSITION"])[i], g.read(p["attributes"]["COLOR_0"])[i] * f]).reshape(-1, 18))
        r = np.vstack(rows)
        out[n["name"]] = r[np.lexsort(np.round(r[:, [0, 1, 2, 6, 7, 8, 12, 13, 14]], 5).T)]
    return out


def recolor(who, src, dst):
    g = Glb(src)
    mats = g.j["materials"]
    assert not any(m["name"].startswith("Vox_Tint_") for m in mats), "уже сделано"
    before = look(g)
    prims = []  # (вещь, примитив, материал → маска вершин)
    area = {}  # ключ → цвет → площадь
    seen = {}  # ключ → все его цвета
    for n in g.j["nodes"]:
        if "mesh" not in n:
            continue
        for p in g.j["meshes"][n["mesh"]]["primitives"]:
            c = g.read(p["attributes"]["COLOR_0"])
            old = mats[p["material"]]["name"]
            if n["name"].startswith("M_face_"):
                h = hexes(c)
                shut = n["name"].split("__")[0][7:] in ("closed", "laugh")
                name = [{"Vox_BlockBrow": "Vox_BlockBrowHair" if x in BROWS[who] else "Vox_BlockLid" if x in LIDS.get(who, ()) else "Vox_BlockFold",
                         "Vox_BlockMouth": old if x in INSIDE else "Vox_BlockDimple",
                         "Vox_BlockPupil": "Vox_BlockLid" if shut else old}.get(old, old) for x in h]
            else:
                key = ITEMS[who].get(n["name"].split("__")[0].split("_", 2)[2])
                name = [old if key is None else "Vox_BlockLid" if key == "SKIN" else f"Vox_Tint_{key}"] * len(c)
            name = np.array(name)
            prims.append((n, p, name))
            for m in set(name):
                group = "Vox_Tint_hair" if m == "Vox_BlockBrowHair" else m
                if group.startswith("Vox_Tint_") or group == "Vox_BlockPupil":
                    seen.setdefault(group, []).append(c[name == m])
                    if m != group:
                        continue
                    tri = g.read(p["indices"]).reshape(-1, 3)
                    v = g.read(p["attributes"]["POSITION"])[tri]
                    size = np.linalg.norm(np.cross(v[:, 1] - v[:, 0], v[:, 2] - v[:, 0]), axis=1)
                    for k, own, one in zip(map(tuple, c[tri[:, 0]]), name[tri[:, 0]] == m, size):
                        if own:
                            area.setdefault(group, {})[k] = area.setdefault(group, {}).get(k, 0) + one
    main = {k: np.array(max(v, key=v.get)) for k, v in area.items()}
    shade = {k: max(1.0, float((np.vstack(seen[k]) / main[k]).max())) for k in main}
    base = {k: main[k] * shade[k] for k in main}
    for t in (shade, base):
        t["Vox_BlockBrowHair"] = t["Vox_Tint_hair"]
    assert max(v.max() for v in base.values()) <= 1, base
    ids = {m["name"]: i for i, m in enumerate(mats)}

    def material(name):
        if name not in ids:
            mats.append(dict(json.loads(json.dumps(mats[0])), name=name))
            ids[name] = len(mats) - 1
        if name in base:
            mats[ids[name]]["pbrMetallicRoughness"]["baseColorFactor"] = [*map(float, base[name]), 1]
            mats[ids[name]]["extras"] = dict(shade=round(shade[name], 6))
        return ids[name]

    done = set()
    fresh = {}
    for n, p, name in prims:
        ca = p["attributes"]["COLOR_0"]
        assert ca not in done, "общие цвета"
        done.add(ca)
        c = g.read(ca).copy()
        tri = g.read(p["indices"]).reshape(-1, 3)
        assert (name[tri] == name[tri[:, :1]]).all(), n["name"]
        names = sorted(set(name))
        for m in names:
            if m in base:
                c[name == m] /= base[m].astype("f4")
        a = g.j["accessors"][ca]
        o = g.j["bufferViews"][a["bufferView"]].get("byteOffset", 0) + a.get("byteOffset", 0)
        g.b[o:o + c.nbytes] = c.astype("<f4").tobytes()
        if "min" in a:
            a["min"], a["max"] = c.min(0).tolist(), c.max(0).tolist()
        for m in names:
            q = dict(p, material=material(m))
            if len(names) > 1:
                q["indices"] = g.indices(p["indices"], tri[name[tri[:, 0]] == m].ravel())
            fresh.setdefault(n["mesh"], []).append(q)
    for i, ps in fresh.items():
        g.j["meshes"][i]["primitives"] = ps
    after = look(g)
    assert before.keys() == after.keys()
    worst = max(np.abs(before[k] - after[k]).max() for k in before)
    assert worst < 1e-3, worst
    g.save(dst)
    skin = np.vstack([g.read(p["attributes"]["COLOR_0"]) for m in g.j["meshes"] for p in m["primitives"] if mats[p["material"]]["name"] == "Vox_BlockSkin"]).mean(0)
    print(who, "вид прежний, отличие", float(worst))
    print("  skin: 0x" + hexes(skin[None])[0], *(f"{k.replace('Vox_Tint_', '').replace('Vox_BlockPupil', 'eyes')}: 0x{hexes(v[None])[0]}"
                                              for k, v in main.items()), {k: round(v, 2) for k, v in shade.items()})


if __name__ == "__main__":
    recolor(sys.argv[1], sys.argv[2], sys.argv[-1])
