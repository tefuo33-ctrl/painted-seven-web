"""Анимации игры на этом персонаже: куда входят руки (в тело, бёдра с юбкой, голову, стол) — по клипам.

    TV_CHAR=young_woman python clip_check.py [пресет]

Клипы — из экспортированного GLB (assets/3d/export/characters/<имя>/<имя>.glb, те же, что у male_base: только
повороты). Посадка — как в игре (см. pose_check.py): бёдра −1.3, голени +1.22, юбка — вариант «сидя».
Каждый ключевой кадр: кубики предплечий, кистей, пальцев (плечо не в счёт — оно растёт из туловища) переводятся
в систему каждой части тела и проверяются по её кубикам; стол — плита под сукном (0.72 м над полом, радиус борта
по table.ts), примерно: точная проверка стола — в лаборатории игры (src/lab).
Результат — data/<имя>_clip_check.json и таблица в консоли (глубина — в сантиметрах модели).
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
import pose_check as PC               # noqa: E402

METRE = 5.85 / 0.8
TABLE_RADIUS_M = 5.85 * 1.4 * 1.15 / METRE                # table.ts: TABLE_RADIUS (единицы) → метры сцены
SEAT_DISTANCE_M = (8.0 + (5.85 * 1.4 * 1.15 - 5.85)) / METRE
FELT_M = 0.72
ARM = ("forearm", "hand", "finger1", "finger2", "finger3", "finger4", "thumb")


def quat_mat(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def read_clips(path):
    data = open(path, "rb").read()
    ln = struct.unpack("<I", data[12:16])[0]
    js = json.loads(data[20:20 + ln])
    off = 20 + ln
    bl = struct.unpack("<I", data[off:off + 4])[0]
    binc = data[off + 8:off + 8 + bl]

    def acc(i):
        a = js["accessors"][i]
        bv = js["bufferViews"][a["bufferView"]]
        n = {"SCALAR": 1, "VEC4": 4, "VEC3": 3}[a["type"]]
        assert a["componentType"] == 5126
        return np.frombuffer(binc, np.float32, count=a["count"] * n,
                             offset=bv.get("byteOffset", 0) + a.get("byteOffset", 0)).reshape(a["count"], n)

    clips = {}
    for anim in js.get("animations", []):
        tracks = {}
        for ch in anim["channels"]:
            node = js["nodes"][ch["target"]["node"]]["name"]
            s = anim["samplers"][ch["sampler"]]
            tracks[node[2:]] = (acc(s["input"])[:, 0], acc(s["output"]))
        clips[anim["name"]] = tracks
    return clips


def sample(track, t):
    times, q = track
    if t <= times[0]:
        return q[0]
    if t >= times[-1]:
        return q[-1]
    i = int(np.searchsorted(times, t)) - 1
    a = (t - times[i]) / (times[i + 1] - times[i])
    q0, q1 = q[i], q[i + 1]
    if np.dot(q0, q1) < 0:
        q1 = -q1
    r = q0 * (1 - a) + q1 * a
    return r / np.linalg.norm(r)


def main(preset):
    fig = PC.Figure(preset)
    clips = read_clips(os.path.join(C.REPO, "assets", "3d", "export", "characters", C.NAME, C.NAME + ".glb"))
    seated = {n: PC.rot_gltf(x=a) for n, a in (("thigh_L", -1.3), ("thigh_R", -1.3), ("shin_L", 1.22), ("shin_R", 1.22))}
    # неподвижное в клипах: таз, голова, ноги (с юбкой «сидя») — сетка в позе «сидя»
    still = fig.pose(seated)
    legs = np.isin(fig.seg, [S.SEG_INDEX[n] for n in ("thigh_L", "thigh_R", "shin_L", "shin_R")]) & ~fig.standing_only
    lap_pts = np.concatenate([still[legs], fig.seated_pos])
    lap = np.zeros(fig.shape, bool)
    q = np.floor((lap_pts - fig.og) / fig.pitch).astype(int)
    ok = np.all((q >= 0) & (q < np.array(fig.shape)), 1)
    lap[tuple(q[ok].T)] = True
    lap = nd.binary_closing(lap, iterations=1)
    lap_depth = nd.distance_transform_edt(lap) * fig.pitch
    # части тела в покое (кубики своей части) — для торса, таза и головы
    bodies = {}
    for name in ("torso", "pelvis", "head"):
        g = fig.grid_of((fig.seg == S.SEG_INDEX[name]) & ~fig.standing_only)
        bodies[name] = nd.distance_transform_edt(g) * fig.pitch
    # стол в системе модели (метры модели, Blender): центр впереди, сукно на FELT_M над полом
    offset = np.array([0.0, PC.BEHIND, PC.HIP_HEIGHT - PC.SCALE * fig.hip])
    t_center = np.array([0.0, -(SEAT_DISTANCE_M + PC.BEHIND)]) / PC.SCALE
    t_radius = TABLE_RADIUS_M / PC.SCALE
    t_top = (FELT_M - offset[2]) / PC.SCALE
    arm_sel = np.isin(fig.seg, [S.SEG_INDEX[f"{n}_{s}"] for n in ARM for s in "LR"]) & fig.exposed
    F = lambda n: fig.frames.get(n, np.eye(3))
    report = {}
    for cname, tracks in sorted(clips.items()):
        times = sorted({float(t) for tr in tracks.values() for t in tr[0]})
        worst = {}
        for t in times:
            rots = dict(seated)
            for n, tr in tracks.items():
                rots[n] = PC.P @ quat_mat(sample(tr, t)) @ PC.P.T
            # мировые преобразования шарниров
            W = {}
            for name, parent in S.SEGMENTS:
                if parent is None:
                    W[name] = (rots.get(name, np.eye(3)), fig.piv[name].copy())
                    continue
                tt = F(parent).T @ (fig.piv[name] - fig.piv[parent])
                R = rots.get(name, F(parent).T @ F(name))
                Rp, Tp = W[parent]
                W[name] = (Rp @ R, Rp @ tt + Tp)
            pts = np.empty((0, 3))
            parts = []
            for si, (name, _) in enumerate(S.SEGMENTS):
                m = arm_sel & (fig.seg == si)
                if not m.any():
                    continue
                R, Tt = W[name]
                p = ((fig.pos[m] - fig.piv[name]) @ F(name)) @ R.T + Tt
                pts = np.concatenate([pts, p])
                parts += [name] * len(p)
            parts = np.array(parts)

            def note(target, depth):
                for part in np.unique(parts[depth > fig.pitch * 0.5]):
                    dmax = float(depth[parts == part].max())
                    key = (part.split("_")[0].rstrip("1234") + "_" + part[-1], target)
                    w = worst.setdefault(key, [0.0, 0])
                    w[0] = max(w[0], dmax)
                    w[1] += 1
            for name, depth in bodies.items():                # в систему части тела
                R, Tt = W[name]
                local = (pts - Tt) @ R @ F(name).T + fig.piv[name]
                note(name, PC.inside_depth(local, depth, fig.og, fig.pitch))
            note("legs", PC.inside_depth(pts, lap_depth, fig.og, fig.pitch))
            r = np.linalg.norm(pts[:, :2] - t_center, axis=1)
            below = t_top - pts[:, 2]
            in_table = (r < t_radius) & (below > 0) & (below < 0.10 / PC.SCALE)
            note("table", np.where(in_table, below, 0.0))
        rows = {f"{a}→{b}": {"max_cm": round(v[0] * 100, 1), "frames": v[1], "of": len(times)}
                for (a, b), v in sorted(worst.items(), key=lambda kv: -kv[1][0])}
        report[cname] = rows
        print(f"{cname:18s}", "; ".join(f"{k} {v['max_cm']} см ({v['frames']} кадр.)" for k, v in rows.items()) or "чисто")
    with open(os.path.join(C.DATA, f"{C.NAME}_clip_check.json"), "w", encoding="utf-8") as f:
        json.dump({"preset": preset, "clips": report}, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else C.DEFAULT_PRESET)
