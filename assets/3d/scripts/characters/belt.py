"""Мужчина 3: пояс — цвета пальто и ходит вместе с корпусом. Применять после recolor.py и nose.py, один раз:

  python assets/3d/scripts/characters/belt.py assets/3d/export/characters/man_03/man_03.glb
  node scripts/pack-models.mjs …

Раньше пояс был деталью таза: корпус наклонялся, и его низ косо резал пояс. Теперь наоборот — пояс с пряжкой висит на
корпусе, а внутренняя вставка (она меньше и цвета пальто) — на тазе: при наклоне под поясом видна складка пальто.
Материал пояса — Vox_Tint_coat: перекрасили пальто в гардеробе — перекрасился и пояс.
"""
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from recolor import Glb  # noqa: E402

OUTER = ["M_man03_belt__pelvis", "M_man03_metal__pelvis", "M_man03_coat_dark__pelvis"]  # таз → корпус
INNER = "M_man03_belt__torso"  # корпус → таз


def main(path):
    g = Glb(path)
    nodes = g.j["nodes"]
    assert not g.j["asset"].get("extras", {}).get("belt"), "уже сделано"
    at = {n["name"]: i for i, n in enumerate(nodes)}
    pelvis, torso = at["M_pelvis"], at["M_torso"]
    parent = {c: i for i, n in enumerate(nodes) for c in n.get("children", [])}

    def origin(i):
        p = np.zeros(3)
        while i is not None:
            assert "rotation" not in nodes[i] or np.allclose(np.abs(nodes[i]["rotation"][3]), 1), nodes[i]["name"]
            p += nodes[i].get("translation", [0, 0, 0])
            i = parent.get(i)
        return p

    step = origin(torso) - origin(pelvis)

    def move(name, old, new, shift):
        i = at[name]
        assert parent[i] == old, name
        nodes[old]["children"].remove(i)
        nodes[new].setdefault("children", []).append(i)
        nodes[i]["translation"] = [float(x) for x in np.array(nodes[i].get("translation", [0, 0, 0])) + shift]

    coat = next(i for i, m in enumerate(g.j["materials"]) if m["name"] == "Vox_Tint_coat")
    tone = g.read(g.j["meshes"][nodes[at["M_man03_coat__torso"]]["mesh"]]["primitives"][0]["attributes"]["COLOR_0"])[0]
    for name in ("M_man03_belt__pelvis", INNER):
        for p in g.j["meshes"][nodes[at[name]]["mesh"]]["primitives"]:
            a = g.j["accessors"][p["attributes"]["COLOR_0"]]
            c = np.tile(tone, (a["count"], 1)).astype("<f4")
            o = g.j["bufferViews"][a["bufferView"]].get("byteOffset", 0) + a.get("byteOffset", 0)
            g.b[o:o + c.nbytes] = c.tobytes()
            if "min" in a:
                a["min"], a["max"] = c.min(0).tolist(), c.max(0).tolist()
            p["material"] = coat
    for name in OUTER:
        move(name, pelvis, torso, -step)
    move(INNER, torso, pelvis, step)
    for name in OUTER:
        nodes[at[name]]["name"] = name.replace("__pelvis", "__torso")
    nodes[at[INNER]]["name"] = INNER.replace("__torso", "__pelvis")
    g.j["asset"].setdefault("extras", {})["belt"] = 1
    g.save(path)
    print("пояс перенесён на корпус, цвет пальто", tone)


if __name__ == "__main__":
    main(sys.argv[1])
