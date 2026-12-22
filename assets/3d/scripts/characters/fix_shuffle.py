"""Правки рук в тасовках готовой модели.

1. «Стопками» (shuffle_strip): левая рука лежит на сукне рядом с новой стопкой, а не под столом.

Подбор позы когда-то не нашёл места для левой руки, и она оставалась внизу, внутри крышки стола. Здесь рука берётся
из рифла (там обе ладони лежат на сукне), отводится наружу от стопки и чуть прижимает карты, когда ложится пачка.
2. С ключом --elbows (male_base, у него широкие рукава): локти приподняты, чтобы предплечья не врезались в бортик.
   Локоть поворачивается вокруг линии «плечо — кисть», сама кисть остаётся там же и так же повёрнута.

Меняются только повороты рук в этих клипах, остальное в файле — байт в байт. Применять один раз к новой модели.

  python assets/3d/scripts/characters/fix_shuffle.py модель.glb [--elbows]     (файл из assets/3d/export)
"""
import json
import struct
import sys

import numpy as np

KIND = {5126: ("<f4", 4)}
WIDTH = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}


class Glb:
    def __init__(self, path):
        self.raw = bytearray(open(path, "rb").read())
        n = struct.unpack("<I", self.raw[12:16])[0]
        self.j = json.loads(self.raw[20:20 + n])
        self.base = 28 + n
        self.nodes = self.j["nodes"]
        self.id = {n["name"]: i for i, n in enumerate(self.nodes)}

    def view(self, i):
        a = self.j["accessors"][i]
        v = self.j["bufferViews"][a["bufferView"]]
        kind, size = KIND[a["componentType"]]
        k = WIDTH[a["type"]]
        assert v.get("byteStride", size * k) == size * k, "нужен файл до сжатия (assets/3d/export)"
        o = self.base + v.get("byteOffset", 0) + a.get("byteOffset", 0)
        return np.frombuffer(self.raw, kind, a["count"] * k, o).reshape(-1, k)

    def clip(self, name):
        a = next(a for a in self.j["animations"] if a["name"] == name)
        return {(self.nodes[c["target"]["node"]]["name"], c["target"]["path"]): a["samplers"][c["sampler"]] for c in a["channels"]}


def mul(a, b):
    x, y, z, w = a
    X, Y, Z, W = b
    return np.array([w * X + x * W + y * Z - z * Y, w * Y - x * Z + y * W + z * X,
                     w * Z + x * Y - y * X + z * W, w * W - x * X - y * Y - z * Z])


def inv(q):
    return np.array([-q[0], -q[1], -q[2], q[3]])


def about(axis, deg):
    r = np.radians(deg) / 2
    return np.array([*(np.array(axis) * np.sin(r)), np.cos(r)])


def turn(q, v):
    return mul(mul(q, np.array([*v, 0.0])), inv(q))[:3]


def lift_elbow(g, name, side, deg):
    """Поднять локоть на deg°: меняются плечо и (обратно) кисть, предплечье относительно плеча — прежнее."""
    clip = g.clip(name)
    tr = lambda j: np.array(g.nodes[g.id[j]]["translation"], float)
    keys = {j: g.view(clip[(j, "rotation")]["output"]) for j in ("M_torso", *(f"M_{p}_{side}" for p in ("upperarm", "forearm", "hand")))}
    torso, upper, fore, hand = keys.values()
    assert len(torso) == len(upper) == len(fore) == len(hand), name
    others = [s["output"] for a in g.j["animations"] for s in a["samplers"]]
    assert all(others.count(clip[(f"M_{p}_{side}", "rotation")]["output"]) == 1 for p in ("upperarm", "hand")), "общая дорожка"
    for i in range(len(upper)):
        t, u, f, h = (k[i].astype(float) for k in (torso, upper, fore, hand))
        wu = mul(t, u)
        wf = mul(wu, f)
        line = turn(wu, tr(f"M_forearm_{side}")) + turn(wf, tr(f"M_hand_{side}"))
        q = about(line / np.linalg.norm(line), deg if side == "L" else -deg)
        upper[i] = mul(inv(t), mul(q, wu))
        hand[i] = mul(inv(mul(q, wf)), mul(wf, h))


def main(path, elbows=False, out=14.0):
    g = Glb(path)
    strip, riffle = g.clip("shuffle_strip"), g.clip("shuffle_riffle")
    rot = lambda clip, j, k: g.view(clip[(j, "rotation")]["output"])[k].astype(float)
    others = {s["output"] for a in g.j["animations"] if a["name"] != "shuffle_strip" for s in a["samplers"]}
    others |= {s["output"] for (j, _), s in strip.items() if not j.endswith("_L")}
    arm = [f"M_{p}_L" for p in ("upperarm", "forearm", "hand", "finger1", "finger2", "finger3", "finger4", "thumb")]
    new = {}
    for j in arm:
        s = strip[(j, "rotation")]
        if s["output"] in others:                                  # дорожка общая с другим клипом или рукой
            print("   не тронуто (общая дорожка):", j)
            continue
        t = g.view(s["input"])[:, 0]
        press = np.sin(np.pi * np.clip((t - t[0]) / (t[-1] - t[0]), 0, 1)) ** 2       # середина цикла: пачка легла
        q0 = rot(riffle, j, 0)
        rows = []
        for i in range(len(t)):
            q = q0
            if j == "M_upperarm_L":                                # тот же поворот плеча в мире, что в рифле, и наружу
                q = mul(inv(rot(strip, "M_torso", min(i, len(g.view(strip[("M_torso", "rotation")]["output"])) - 1))),
                        mul(about((0, 1, 0), out), mul(rot(riffle, "M_torso", 0), q0)))
            elif "finger" in j:
                q = mul(q0, about((1, 0, 0), -5 * press[i]))
            rows.append(q / np.linalg.norm(q))
        new[j] = (s["output"], np.array(rows))
    for i, v in new.values():
        g.view(i)[:] = v
    if elbows:
        for name, side, deg in (("shuffle_riffle", "L", 38), ("shuffle_riffle", "R", 38), ("shuffle_strip", "L", 18)):
            lift_elbow(g, name, side, deg)
    open(path, "wb").write(g.raw)
    print("OK", path)


if __name__ == "__main__":
    main(sys.argv[1], "--elbows" in sys.argv)
