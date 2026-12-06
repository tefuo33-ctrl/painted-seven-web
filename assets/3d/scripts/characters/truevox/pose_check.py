"""Проверка поз: персонаж сидит на стуле игры, поворачивает и наклоняет голову — что во что входит.

    TV_CHAR=young_woman python pose_check.py [пресет]

Посадка — как в игре (src/three/character.ts и players.ts): шарнир бедра на высоте 0.5 м над полом,
персонаж в масштабе 0.85, на 0.15 единицы игры (2 см) дальше от стола, чем стул; бёдра повёрнуты на −1.3 рад,
голени на +1.22 рад (повороты glTF, ось x). Голова: поворот (yaw) до ±1.1 рад, наклон вниз к картам до
0.42 + 0.22 рад, наклон вбок ±0.14 рад. Руки — в покое (их позы — дело аниматора, его клипы проверяются отдельно).

Считается по кубикам (центр кубика в позе): сколько кубиков каждой вещи внутри стула и внутри других частей
тела, и на какую глубину. Стул — assets/3d/export/environment/chair.glb.
Результат — data/<имя>_pose_check.json.
"""
import json
import os
import struct
import sys

import numpy as np
from scipy import ndimage as nd

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import config as C                    # noqa: E402
import segment as S                   # noqa: E402
from voxelize import solid_parity     # noqa: E402

CHAIR = os.path.join(C.REPO, "assets", "3d", "export", "environment", "chair.glb")
SCALE = 0.85                          # character.ts: SCALE
HIP_HEIGHT = 0.5                      # character.ts: HIP_HEIGHT (м)
BEHIND = 0.15 / (5.85 / 0.8)          # players.ts: SIT_OFFSET в единицах игры → метры
P = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], float)     # glTF (y вверх) → Blender (z вверх)


def rot_gltf(x=0.0, y=0.0, z=0.0):
    """Поворот three.js (Euler XYZ в системе glTF) → матрица в системе Blender."""
    cx, sx, cy, sy, cz, sz = np.cos(x), np.sin(x), np.cos(y), np.sin(y), np.cos(z), np.sin(z)
    Rx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    Ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    Rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return P @ (Rx @ Ry @ Rz) @ P.T


def read_glb_mesh(path):
    data = open(path, "rb").read()
    ln = struct.unpack("<I", data[12:16])[0]
    js = json.loads(data[20:20 + ln])
    off = 20 + ln
    bl = struct.unpack("<I", data[off:off + 4])[0]
    binc = data[off + 8:off + 8 + bl]

    def acc(i):
        a = js["accessors"][i]
        bv = js["bufferViews"][a["bufferView"]]
        dt = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8}[a["componentType"]]
        n = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
        start = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
        stride = bv.get("byteStride", 0)
        if stride and stride != n * np.dtype(dt).itemsize:
            raw = np.frombuffer(binc, np.uint8, count=stride * a["count"], offset=start).reshape(a["count"], stride)
            return raw[:, :n * np.dtype(dt).itemsize].copy().view(dt).reshape(a["count"], n)
        return np.frombuffer(binc, dt, count=a["count"] * n, offset=start).reshape(a["count"], n)

    V, T = [], []
    for node in js["nodes"]:
        if "mesh" not in node:
            continue
        M = np.eye(4)
        if "matrix" in node:
            M = np.array(node["matrix"]).reshape(4, 4).T
        else:
            t = node.get("translation", [0, 0, 0])
            qx, qy, qz, qw = node.get("rotation", [0, 0, 0, 1])
            s = node.get("scale", [1, 1, 1])
            R = np.array([[1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - qz * qw), 2 * (qx * qz + qy * qw)],
                          [2 * (qx * qy + qz * qw), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qx * qw)],
                          [2 * (qx * qz - qy * qw), 2 * (qy * qz + qx * qw), 1 - 2 * (qx * qx + qy * qy)]])
            M[:3, :3] = R * np.array(s)
            M[:3, 3] = t
        for prim in js["meshes"][node["mesh"]]["primitives"]:
            pos = acc(prim["attributes"]["POSITION"]).astype(float)
            idx = acc(prim["indices"]).astype(np.int64).reshape(-1, 3)
            pos = pos @ M[:3, :3].T + M[:3, 3]
            T.append(idx + sum(len(v) for v in V))
            V.append(pos)
    V = np.concatenate(V) @ P.T                          # → Blender
    return V, np.concatenate(T)


def chair_solid(pitch=0.01):
    V, T = read_glb_mesh(CHAIR)
    lo = V.min(0) - pitch
    shape = tuple(np.ceil((V.max(0) - lo) / pitch).astype(int) + 2)
    occ, odd = solid_parity(V, T, tuple(lo), pitch, shape)
    return occ, lo, pitch, odd


class Figure:
    def __init__(self, preset):
        d = np.load(os.path.join(C.DATA, f"{C.NAME}_{preset}.npz"))
        meta = json.load(open(os.path.join(C.DATA, C.NAME + ".json"), encoding="utf-8"))
        self.info = meta["presets"][preset]
        self.piv = {k: np.array(v) for k, v in self.info["pivots_m"].items()}
        self.pitch = float(d["voxel"])
        self.og = np.array(d["origin"])
        self.shape = tuple(int(s) for s in d["shape"])
        self.ijk = d["ijk"].astype(int)
        self.seg = d["segment"].astype(int)
        self.mat = np.array(S.MATERIALS)[d["material"]]
        self.exposed = d["exposed"]
        self.pos = self.og + (self.ijk + 0.5) * self.pitch
        self.frames = S.arm_frames(self.info["pivots_m"])
        self.hip = float(self.piv["thigh_L"][2])
        # юбка девушки: ниже шарнира бедра — вариант «стоя»; сидя вместо него — «сидя» (seated_skirt.py)
        thighs = np.isin(self.seg, [S.SEG_INDEX["thigh_L"], S.SEG_INDEX["thigh_R"]])
        self.standing_only = thighs & (self.mat == "skirt") if "seated_ijk" in d.files else np.zeros(len(self.seg), bool)
        self.seated_pos = self.og + (d["seated_ijk"] + 0.5) * self.pitch if "seated_ijk" in d.files else np.zeros((0, 3))
        self.seated_seg = d["seated_segment"].astype(int) if "seated_ijk" in d.files else np.zeros(0, int)

    def pose(self, rots):
        """Мировые точки кубиков (метры модели, система Blender) при поворотах шарниров rots: имя → 3×3."""
        F = lambda n: self.frames.get(n, np.eye(3))
        W = {}
        for name, parent in S.SEGMENTS:
            if parent is None:
                W[name] = (rots.get(name, np.eye(3)), self.piv[name].copy())
                continue
            t = F(parent).T @ (self.piv[name] - self.piv[parent])
            R = rots.get(name, F(parent).T @ F(name))
            Rp, Tp = W[parent]
            W[name] = (Rp @ R, Rp @ t + Tp)
        out = np.empty_like(self.pos)
        for si, (name, _) in enumerate(S.SEGMENTS):
            m = self.seg == si
            R, Tt = W[name]
            local = (self.pos[m] - self.piv[name]) @ F(name)
            out[m] = local @ R.T + Tt
        return out

    def grid_of(self, mask):
        g = np.zeros(self.shape, bool)
        g[tuple(self.ijk[mask].T)] = True
        return g


def inside(points, grid, origin, pitch):
    """Глубина точки внутри занятых клеток (м; 0 — снаружи)."""
    depth = nd.distance_transform_edt(grid) * pitch
    q = np.floor((points - origin) / pitch).astype(int)
    ok = np.all((q >= 0) & (q < np.array(grid.shape)), 1)
    out = np.zeros(len(points))
    out[ok] = depth[q[ok, 0], q[ok, 1], q[ok, 2]]
    return out


def inside_depth(points, depth, origin, pitch):
    """Как inside(), но по готовой карте глубины (distance_transform_edt · pitch)."""
    q = np.floor((points - origin) / pitch).astype(int)
    ok = np.all((q >= 0) & (q < np.array(depth.shape)), 1)
    out = np.zeros(len(points))
    out[ok] = depth[q[ok, 0], q[ok, 1], q[ok, 2]]
    return out


def summary(depth, fig, sel, min_depth):
    hit = sel & (depth > min_depth)
    rows = {}
    for si, (name, _) in enumerate(S.SEGMENTS):
        for mname in S.MATERIALS:
            m = hit & (fig.seg == si) & (fig.mat == mname)
            if m.any():
                rows[f"{mname}__{name}"] = {"voxels": int(m.sum()), "exposed": int((m & fig.exposed).sum()),
                                            "max_depth_mm": round(float(depth[m].max()) * 1000, 1)}
    return rows


def main(preset):
    fig = Figure(preset)
    seated = {n: rot_gltf(x=a) for n, a in (("thigh_L", -1.3), ("thigh_R", -1.3), ("shin_L", 1.22), ("shin_R", 1.22))}
    report = {"preset": preset, "voxel_m": fig.pitch, "hip_m": fig.hip, "checks": {}}
    tol = fig.pitch * 0.5            # центр кубика глубже половины кубика — настоящее пересечение
    # 1. стул: сидя, голова прямо
    occ, lo, cp, odd = chair_solid()
    offset = np.array([0.0, BEHIND, HIP_HEIGHT - SCALE * fig.hip])
    world = fig.pose(seated) * SCALE + offset
    d_chair = inside(world, occ, lo, cp) / SCALE                       # в метрах модели
    report["chair_odd_columns"] = int(odd)
    report["checks"]["seated_vs_chair"] = summary(d_chair, fig, ~fig.standing_only, tol)
    if len(fig.seated_pos):                     # юбка «сидя» уже в позе
        dsk = inside(fig.seated_pos * SCALE + offset, occ, lo, cp) / SCALE
        hit = dsk > tol
        report["checks"]["seated_vs_chair"]["skirt_seated"] = {
            "voxels": int(hit.sum()), "of": int(len(dsk)),
            "max_depth_mm": round(float(dsk.max()) * 1000, 1) if len(dsk) else 0}
        # и против ног и туловища в позе «сидя» (кроме самих бёдер под юбкой)
        own = fig.pose(seated)
        body = ~fig.standing_only & ~np.isin(fig.seg, [S.SEG_INDEX["thigh_L"], S.SEG_INDEX["thigh_R"]])
        bg = np.zeros(fig.shape, bool)
        q = np.floor((own[body] - fig.og) / fig.pitch).astype(int)
        ok = np.all((q >= 0) & (q < np.array(fig.shape)), 1)
        bg[tuple(q[ok].T)] = True
        db = inside(fig.seated_pos, bg, fig.og, fig.pitch)
        report["checks"]["skirt_seated_into_body"] = {"voxels": int((db > tol).sum()), "of": int(len(db)),
                                                      "max_depth_mm": round(float(db.max()) * 1000, 1)}
    # 2. сидя: ноги и юбка против таза и туловища (и наоборот)
    rest = fig.pos
    legs = np.isin(fig.seg, [S.SEG_INDEX[n] for n in ("thigh_L", "thigh_R", "shin_L", "shin_R", "foot_L", "foot_R")])
    trunk = np.isin(fig.seg, [S.SEG_INDEX[n] for n in ("pelvis", "torso")])
    posed = fig.pose(seated)
    d1 = inside(posed[legs], fig.grid_of(trunk), fig.og, fig.pitch)
    depth = np.zeros(len(rest))
    depth[legs] = d1
    report["checks"]["seated_legs_into_trunk"] = summary(depth, fig, legs & fig.exposed & ~fig.standing_only, tol)
    lg = np.zeros(fig.shape, bool)
    q = np.floor((posed[legs] - fig.og) / fig.pitch).astype(int)
    ok = np.all((q >= 0) & (q < np.array(fig.shape)), 1)
    lg[tuple(q[ok].T)] = True
    depth = np.zeros(len(rest))
    depth[trunk] = inside(rest[trunk], lg, fig.og, fig.pitch)
    report["checks"]["seated_trunk_into_legs"] = summary(depth, fig, trunk & fig.exposed, tol)
    # 3. голова: повороты и наклоны против туловища и плеч (в покое), кроме длинных волос на спине
    head = fig.seg == S.SEG_INDEX["head"]
    body = np.isin(fig.seg, [S.SEG_INDEX[n] for n in ("torso", "upperarm_L", "upperarm_R")])
    bodyg = fig.grid_of(body & (fig.mat != "hair"))  # волосы в волосах (затылок в длинных волосах) не видны
    poses = {"yaw_+0.6": dict(y=0.6), "yaw_-0.6": dict(y=-0.6), "yaw_+1.1": dict(y=1.1), "yaw_-1.1": dict(y=-1.1),
             "down_0.42": dict(x=0.42), "down_0.64": dict(x=0.64), "down_0.64_yaw_0.6": dict(x=0.64, y=0.6), "up_0.2": dict(x=-0.2),
             "tilt_0.16": dict(z=0.16), "tilt_-0.16": dict(z=-0.16), "yaw_1.1_tilt_0.16": dict(y=1.1, z=0.16)}
    for name, angles in poses.items():
        posed = fig.pose({"head": rot_gltf(**angles)})
        depth = np.zeros(len(rest))
        depth[head] = inside(posed[head], bodyg, fig.og, fig.pitch)
        report["checks"]["head_" + name] = summary(depth, fig, head & fig.exposed, tol)
    out = os.path.join(C.DATA, f"{C.NAME}_pose_check.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
    for k, v in report["checks"].items():
        print(k, json.dumps(v, ensure_ascii=False))
    print("chair odd columns", odd)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else C.DEFAULT_PRESET)
