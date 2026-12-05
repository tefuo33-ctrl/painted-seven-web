"""Позы и анимации рук персонажа male_base — запускать в Blender (через MCP или «Run Script»).

    exec(open(r"D:/Dev/painted-seven-web/assets/3d/scripts/characters/pose_tools.py", encoding="utf-8").read())
    run_all()        # собрать модель, подобрать позы, создать анимации, проверить по кадрам, выгрузить

Правила (как у людей, по просьбе Тима):
  * Поворот кисти — на 70 % предплечьем вокруг его оси и на 30 % самой кистью; кисть сгибается не больше 30°.
  * Ничто ни через что не проходит: рука не уходит в корпус, голову, ноги, стол и бортик глубже 1 см
    (касаться можно — рука лежит на бедре или бортике). Проверяется каждая поза и каждый кадр анимаций.
  * Карты в одной руке (ладонь к лицу), вторая свободна: на бедре, на бортике, под подбородком, на колене.
    Обе руки перед собой — только у проигрывающего.

Сцена «MaleBase» создаётся заново; сцену пользователя не трогает.
"""
import heapq
import importlib.util
import io
import json
import math
import os
import re
import struct
import sys
import contextlib

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

SCRIPT = r"D:\Dev\painted-seven-web\assets\3d\scripts\characters\blocky_male.py"
LIFT = 0.024 / 0.85                      # сидящего персонажа игра поднимает на 2.4 см (в метрах модели)
FELT = 0.819 + LIFT                      # верх сукна (м модели)
RAIL_TOP = FELT + 0.04 / 0.85            # верх бортика
TABLE_CENTER_Y = -1.687                  # центр стола (м модели) перед персонажем
EYES = (0, -0.06, 1.33)
LIMIT = 0.012                            # глубже 1.2 см — уже «сквозь»
JOINTS = ["M_torso"] + [f"M_{p}_{s}" for s in "LR" for p in ("upperarm", "forearm", "hand", "finger1", "finger2", "finger3", "finger4", "thumb")]
BODY = ["M_jacket_double__torso", "M_jacket_double__pelvis", "M_body__head", "M_hair_curly__head",
        "M_trousers_plain__thigh_L", "M_trousers_plain__thigh_R", "M_trousers_plain__pelvis"]
bm = None


def scene():
    return bpy.data.scenes["MaleBase"]


# ---------------------------------------------------------------------------
# Модель и опорный стол
# ---------------------------------------------------------------------------
def rebuild():
    global bm
    spec = importlib.util.spec_from_file_location("blocky_male", SCRIPT)
    bm = importlib.util.module_from_spec(spec)
    sys.modules["blocky_male"] = bm
    spec.loader.exec_module(bm)
    sc = bpy.data.scenes.get("MaleBase") or bpy.data.scenes.new("MaleBase")
    bpy.context.window.scene = sc
    for o in list(sc.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for c in list(sc.collection.children):
        sc.collection.children.unlink(c)
        bpy.data.collections.remove(c)
    col = bpy.data.collections.new("MaleBase")
    sc.collection.children.link(col)
    root, segs, objects = bm.build(col)
    for s in "LR":
        sc.objects[f"M_forearm_{s}"].rotation_mode = 'ZXY'     # сначала поворот вокруг своей оси, потом сгиб
        sc.objects[f"M_hand_{s}"].rotation_mode = 'ZXY'
    return objects


def seat(on=True):
    sc = scene()
    for s in "LR":
        sc.objects[f"M_thigh_{s}"].rotation_euler = (-1.3, 0, 0) if on else (0, 0, 0)
        sc.objects[f"M_shin_{s}"].rotation_euler = (1.22, 0, 0) if on else (0, 0, 0)
    sc.objects["MaleBase"].location.z = LIFT if on else 0
    bpy.context.view_layer.update()


def table_refs(on=True):
    sc = scene()
    for n in ("RefTable", "RefRail"):
        if n in bpy.data.objects:
            bpy.data.objects.remove(bpy.data.objects[n], do_unlink=True)
    if not on:
        return

    def ring(name, r0, r1, z0, z1):
        me = bpy.data.meshes.new(name)
        o = bpy.data.objects.new(name, me)
        sc.collection.objects.link(o)
        b = bmesh.new()
        n = 96
        for i in range(n):
            a0, a1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n
            pts = [(r0, a0, z0), (r1, a0, z0), (r1, a1, z0), (r0, a1, z0), (r0, a0, z1), (r1, a0, z1), (r1, a1, z1), (r0, a1, z1)]
            vs = [b.verts.new((r * math.cos(a), TABLE_CENTER_Y + r * math.sin(a), z)) for r, a, z in pts]
            for f in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
                b.faces.new([vs[k] for k in f])
        bmesh.ops.remove_doubles(b, verts=b.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(b, faces=b.faces)
        b.to_mesh(me)
        b.free()
    ring("RefTable", 0.0, 1.136, FELT - 0.02, FELT)
    ring("RefRail", 1.136, 1.318, FELT - 0.02, RAIL_TOP)


# ---------------------------------------------------------------------------
# Проверка «сквозь»: насколько глубоко вершины руки ушли внутрь тела или стола
# ---------------------------------------------------------------------------
def world_bvh(o):
    m = o.matrix_world
    return BVHTree.FromPolygons([m @ v.co for v in o.data.vertices], [tuple(p.vertices) for p in o.data.polygons])


def arm_names(side, upper=True):
    sc = scene()
    n = ([f"M_jacket_double__upperarm_{side}"] if upper else []) + [f"M_jacket_double__forearm_{side}", f"M_body__hand_{side}"] \
        + [f"M_body__finger{i}_{side}" for i in range(1, 5)] + [f"M_body__thumb_{side}"]
    return [x for x in n if x in sc.objects]


def depth(names_a, names_b):
    bpy.context.view_layer.update()
    sc = scene()
    trees = [world_bvh(sc.objects[n]) for n in names_b if n in sc.objects]
    worst = 0.0
    for a in names_a:
        o = sc.objects[a]
        m = o.matrix_world
        for v in o.data.vertices:
            p = m @ v.co
            for t in trees:
                loc, nrm, _, dist = t.find_nearest(p, 0.05)
                if loc is not None and (p - loc).dot(nrm) < 0:
                    worst = max(worst, dist)
    return worst


def body_pen(side):
    d = depth(arm_names(side, upper=False), BODY)
    return max(d, depth([f"M_jacket_double__upperarm_{side}"], ["M_body__head", "M_hair_curly__head", "M_trousers_plain__thigh_L", "M_trousers_plain__thigh_R"]))


def table_pen(side):
    return depth(arm_names(side), ["RefTable", "RefRail"])


def arms_pen():
    return max(depth(arm_names("L", upper=False), arm_names("R", upper=False)), depth(arm_names("R", upper=False), arm_names("L", upper=False)))


def clean(side):
    return body_pen(side) <= LIMIT and table_pen(side) <= LIMIT


# ---------------------------------------------------------------------------
# Позы
# ---------------------------------------------------------------------------
def pose(p):
    sc = scene()
    for name, (x, y, z) in p.items():
        sc.objects[name].rotation_euler = (math.radians(x), math.radians(y), math.radians(z))
    bpy.context.view_layer.update()


def turn(side, fx, T, hx):
    """Поворот T — на 70 % предплечьем вокруг своей оси, на 30 % кистью; кисть сгибается на hx."""
    pose({f"M_forearm_{side}": (fx, 0, 0.7 * T), f"M_hand_{side}": (hx, 0, 0.3 * T)})


def fit(side, target, torso=0, hand_T=0, n=300):
    """Плечо и локоть, при которых запястье в точке target, а рука нигде не уходит в тело и стол."""
    sc = scene()
    sgn = 1 if side == "L" else -1
    pose({"M_torso": (torso, 0, 0)})
    h = sc.objects[f"M_hand_{side}"]

    def ev(ux, uy, uz, fx):
        pose({f"M_upperarm_{side}": (ux, uy * sgn, uz * sgn)})
        turn(side, fx, hand_T, 0)
        p = h.matrix_world.translation
        return abs(p.x - target[0]) + abs(p.y - target[1]) + abs(p.z - target[2])
    cands = [(ev(ux, uy, uz, fx), ux, uy, uz, fx)
             for ux in range(-150, 31, 10) for uy in (-30, -15, 0, 15, 30) for uz in range(-90, 91, 15) for fx in range(-150, 1, 10)]
    chosen = None
    for c in heapq.nsmallest(n, cands):
        if c[0] > 0.08:
            break
        ev(*c[1:])
        if clean(side):
            chosen = list(c)
            break
    if chosen is None:
        return None
    e, ux, uy, uz, fx = chosen
    for _ in range(2):
        best = (e, ux, uy, uz, fx)
        for d in ((-5, 0, 0, 0), (5, 0, 0, 0), (0, -5, 0, 0), (0, 5, 0, 0), (0, 0, -5, 0), (0, 0, 5, 0), (0, 0, 0, -5), (0, 0, 0, 5)):
            c = (ux + d[0], uy + d[1], uz + d[2], fx + d[3])
            e2 = ev(*c)
            if e2 < best[0] and clean(side):
                best = (e2,) + c
        e, ux, uy, uz, fx = best
    ev(ux, uy, uz, fx)
    return {"err": round(e, 3), "upper": [ux, uy * sgn, uz * sgn], "fore": fx, "hand": tuple(h.matrix_world.translation)}


def mirror_fit(r):
    u = r["upper"]
    return {**r, "upper": [u[0], -u[1], -u[2]], "hand": (-r["hand"][0], r["hand"][1], r["hand"][2])}


def fit_left(target, torso, hand_T=0):
    r = fit("R", (-target[0], target[1], target[2]), torso, -hand_T)
    return mirror_fit(r) if r else None


def palm_normal(side):
    h = scene().objects[f"M_hand_{side}"]
    return (h.matrix_world.to_3x3() @ Vector((-1 if side == "L" else 1, 0, 0))).normalized()


def best_turn(side, fx, toward):
    """Поворот руки, при котором ладонь смотрит на точку toward и ничего не уходит в тело и стол."""
    h = scene().objects[f"M_hand_{side}"]
    cands = []
    for T in range(-90, 91, 15):
        for hx in range(-30, 31, 10):
            turn(side, fx, T, hx)
            d = (Vector(toward) - h.matrix_world.translation).normalized()
            cands.append((palm_normal(side).dot(d), T, hx))
    cands.sort(reverse=True)
    for score, T, hx in cands:
        if score < 0.2:
            break
        turn(side, fx, T, hx)
        if clean(side):
            return T, hx
    return None


def arm_pose(side, f, T, hx):
    return {f"M_upperarm_{side}": tuple(f["upper"])}, (side, f["fore"], T, hx)


def apply(p):
    pose({"M_torso": (p["torso"], 0, 0), "M_upperarm_R": tuple(p["R"]["upper"]), "M_upperarm_L": tuple(p["L"]["upper"])})
    turn("R", p["R"]["fore"], *p["tR"])
    turn("L", p["L"]["fore"], *p["tL"])


HOLD_TARGETS = [(-0.16, -0.33, 0.98), (-0.18, -0.36, 0.96), (-0.15, -0.38, 0.94), (-0.20, -0.34, 1.00)]
SIT = {
    # имя: (куда свободная левая рука, куда смотрит её ладонь, наклон корпуса)
    "thigh": ([(0.16, -0.24, 0.78), (0.18, -0.26, 0.80), (0.17, -0.22, 0.83), (0.19, -0.20, 0.86)], "down", -3),
    "rail": ([(0.29, -0.40, RAIL_TOP + 0.07), (0.30, -0.42, RAIL_TOP + 0.09), (0.27, -0.38, RAIL_TOP + 0.08)], "down", 4),
    "chin": ([(0.06, -0.26, 1.10), (0.08, -0.28, 1.08), (0.05, -0.30, 1.12), (0.10, -0.30, 1.06)], "chin", 8),
    "slouch": ([(0.16, -0.34, 0.84), (0.18, -0.36, 0.86), (0.20, -0.30, 0.88), (0.22, -0.28, 0.90)], "down", -9),
    "drum": ([(0.29, -0.40, RAIL_TOP + 0.08), (0.30, -0.42, RAIL_TOP + 0.10)], "down", 4),
}


def solve_sit(name):
    frees, kind, torso = SIT[name]
    for h in HOLD_TARGETS:
        R = fit("R", h, torso)
        if not R:
            continue
        pose({"M_torso": (torso, 0, 0), "M_upperarm_R": tuple(R["upper"])})
        tR = best_turn("R", R["fore"], EYES)
        if not tR:
            continue
        for f in frees:
            L = fit_left(f, torso)
            if not L:
                continue
            pose({"M_upperarm_L": tuple(L["upper"])})
            lp = L["hand"]
            toward = (lp[0], lp[1], lp[2] - 0.4) if kind == "down" else (lp[0] - 0.4, lp[1], lp[2])
            tL = best_turn("L", L["fore"], toward)
            if tL:
                p = dict(torso=torso, R=R, L=L, tR=tR, tL=tL, holds="R", free=kind)
                apply(p)
                if arms_pen() <= LIMIT:
                    return p
    return None


def solve_loser():
    for torso, h in ((-2, (-0.10, -0.36, 0.95)), (-2, (-0.11, -0.40, 0.93)), (2, (-0.12, -0.42, 0.92)), (0, (-0.13, -0.38, 0.97))):
        R = fit("R", h, torso)
        if not R:
            continue
        pose({"M_torso": (torso, 0, 0), "M_upperarm_R": tuple(R["upper"])})
        tR = best_turn("R", R["fore"], EYES)
        if not tR:
            continue
        L = mirror_fit(R)
        p = dict(torso=torso, R=R, L=L, tR=tR, tL=(-tR[0], tR[1]), holds="both", free=None)
        apply(p)
        if clean("L") and arms_pen() <= LIMIT:
            return p
    return None


# ---------------------------------------------------------------------------
# Анимации
# ---------------------------------------------------------------------------
def make(name, keys, frames):
    sc = scene()
    if "char_" + name in bpy.data.actions:
        bpy.data.actions.remove(bpy.data.actions["char_" + name])
    act = bpy.data.actions.new("char_" + name)
    act.use_fake_user = True
    for j in JOINTS:
        o = sc.objects[j]
        ad = o.animation_data or o.animation_data_create()
        for t in list(ad.nla_tracks):
            ad.nla_tracks.remove(t)
        ad.action = act
        o.rotation_mode = 'ZXY' if ("forearm" in j or "hand" in j) else 'XYZ'
        for f, pz in sorted(keys.items()):
            o.rotation_euler = tuple(math.radians(c) for c in pz.get(j, (0, 0, 0)))
            o.keyframe_insert("rotation_euler", frame=f)
            if j.startswith("M_thumb_"):
                # Большой палец держащей руки приподнят над ладонью на толщину веера (ключ «@lift_<сторона>»).
                o.location = thumb_location(j[-1], pz.get("@lift_" + j[-1], 0))
                o.keyframe_insert("location", frame=f)
    act.frame_range = (0, frames)
    act.use_frame_range = True


THUMB_REST = {"R": (0.06, -0.06, -0.03), "L": (-0.06, -0.06, -0.03)}   # шарнир большого пальца у кисти (м)
THUMB_LIFT = 0.022   # насколько большой палец держащей руки приподнят над ладонью: под ним веер


def thumb_location(side, lift):
    x, y, z = THUMB_REST[side]
    return (x + (lift if side == "R" else -lift), y, z)


def fing(side, curl, thumb, per=None):
    s = 1 if side == "L" else -1
    p = {f"M_finger{i}_{side}": (0, s * (per[i - 1] if per else curl), 0) for i in range(1, 5)}
    # Большой палец всегда прижат к ладони (поворот наружу оставлял между ним и ладонью воздух).
    p[f"M_thumb_{side}"] = (0, 0, 0)
    return p


def arm(side, f, T=0, hx=0, hy=0):
    return {f"M_upperarm_{side}": tuple(f["upper"]), f"M_forearm_{side}": (f["fore"], 0, 0.7 * T), f"M_hand_{side}": (hx, hy, 0.3 * T)}


def mir(t):
    return (t[0], -t[1], -t[2])


# Рука с веером (по референсу Тима .debug/refs/hold_cards_*.webp и его просьбе «рука должна держать карты»):
# карты лежат рубашкой на ладони и прямых пальцах, большой палец прижимает их сверху, по лицу.
# Было: кулак (85°) — веер стоял перед кулаком и «висел в воздухе».
HOLD_CURL = 0


def hold_hand(side):
    """Пальцы держащей руки: прямые под веером, большой палец над веером (fit_grip.py → GRIP)."""
    return fing(side, HOLD_CURL, 0) | {"@lift_" + side: THUMB_LIFT}


def keys_of(p, mirrored=False):
    k = {"M_torso": (p["torso"], 0, 0)} | arm("R", p["R"], *p["tR"]) | arm("L", p["L"], *p["tL"])
    holdR = p["holds"] in ("R", "both")
    holdL = p["holds"] in ("L", "both")
    free = p.get("free")
    # Рука с картами (как на референсе Тима .debug/refs/hold_cards_*.webp): веер лежит на ладони, пальцы
    # прямые за картами, большой палец прижимает спереди. Веер ставит игра по G.grip (fit_grip.py).
    k |= hold_hand("R") if holdR else fing("R", 80 if free == "chin" else 10, 30 if free == "chin" else 8)
    if p["holds"] == "both":
        k |= fing("L", 85, 30)   # проигрывающий: веер в правой, левая кулаком рядом (прямые пальцы упёрлись бы в стол)
    else:
        k |= hold_hand("L") if holdL else fing("L", 80 if free == "chin" else 10, 30 if free == "chin" else 8)
    if mirrored:
        m = {"M_torso": k["M_torso"]}
        for j, v in k.items():
            if j != "M_torso":
                m[j[:-1] + ("R" if j.endswith("L") else "L")] = v if isinstance(v, (int, float)) else mir(v)
        k = m
    return k


DRIFT = -1   # на «вдохе» корпус чуть откидывается назад — от стола


def breathe(k):
    # Лёгкое «дыхание»: чуть качнулся корпус, руки не двигаются (иначе кисть задевала бы бортик или пиджак).
    k2 = dict(k)
    k2["M_torso"] = (k["M_torso"][0] + DRIFT, 0, 0)
    return k2


def build_actions(P, SH, G):
    for a in list(bpy.data.actions):
        if a.name.startswith("char_"):
            bpy.data.actions.remove(a)
    for name in ("thigh", "rail", "chin", "slouch"):
        if name not in P:
            continue
        b = keys_of(P[name])
        make("pose_r_" + name, {0: b, 48: breathe(b), 96: b}, 96)
        # Карты в левой: поза подобрана отдельно (пиджак несимметричный — зеркальная копия задевала бы).
        if ("L_" + name) in P:
            b = keys_of(P["L_" + name])
            make("pose_l_" + name, {0: b, 48: breathe(b), 96: b}, 96)
    if "drum" in P:
        b = keys_of(P["drum"])
        keys = {0: b}
        for f in range(0, 96, 6):
            # Пальцы постукивают вместе, одним целым (без щелей между пальцами).
            keys[f + 3] = b | fing("L", 22 if (f // 6) % 2 else 10, 8)
        keys[96] = b
        make("pose_r_drum", keys, 96)
    if "loser" in P:
        b = keys_of(P["loser"])
        make("pose_loser", {0: b, 48: breathe(b), 96: b}, 96)
    hold = keys_of(P["thigh"])
    if G.get("scratch"):
        sk = hold | arm("L", G["scratch"], 0, -20) | fing("L", 60, 20)
        keys = {0: hold, 12: sk}
        for i, f in enumerate(range(18, 60, 6)):
            keys[f] = sk | {"M_hand_L": (-20 + (15 if i % 2 else -10), 0, 0)}
        keys[66] = sk
        keys[78] = hold
        if G.get("scratch_mid"):
            # Рука поднимается через сторону, а не сквозь голову.
            mid = hold | arm("L", G["scratch_mid"], 0, -20) | fing("L", 30, 10)
            keys[6] = keys[72] = mid
        make("gesture_scratch", keys, 78)
    if G.get("neck"):
        nk = hold | arm("L", G["neck"]) | fing("L", 30, 10)
        keys = {0: hold, 12: nk}
        for i, f in enumerate(range(20, 64, 8)):
            keys[f] = nk | arm("L", G["neck"], 25 if i % 2 else -25)
        keys[66] = nk
        keys[78] = hold
        make("gesture_neck", keys, 78)

    # Карт на руках больше нет: руки убраны со стола — лежат на бёдрах или сцеплены на животе.
    for name, e in (G.get("empty") or {}).items():
        if not (e.get("R") and e.get("L")):
            continue
        b = {"M_torso": (e["torso"], 0, 0)} | arm("R", e["R"], e["R"]["T"], e["R"]["hx"]) | arm("L", e["L"], e["L"]["T"], e["L"]["hx"]) \
            | fing("R", 20, 0) | fing("L", 20, 0)
        make("empty_" + name, {0: b, 48: breathe(b), 96: b}, 96)

    # Бросок карты сверху вниз той рукой, что держит веер: вынул верхнюю карту, замахнулся вверх,
    # резко опустил руку к столу (карта вылетает на кадре ~10) и вернулся к позе.
    TH = G.get("throw") or {}
    for side, base_name in (("R", "thigh"), ("L", "L_thigh")):
        if f"{side}_up" not in TH or base_name not in P:
            continue
        b = keys_of(P[base_name])
        up, dn = TH[f"{side}_up"], TH[f"{side}_dn"]
        tb = b["M_torso"][0]
        k_up = b | {"M_torso": (tb - 2, 0, 0)} | arm(side, up, up["T"], up["hx"]) | fing(side, 45, 30)
        k_dn = b | {"M_torso": (tb + 5, 0, 0)} | arm(side, dn, dn["T"], dn["hx"]) | fing(side, 15, 10)
        keys = {0: b, 6: k_up, 11: k_dn, 14: k_dn, 24: b}
        # Промежуточные положения руки (подобраны так, чтобы по пути рука не задевала пиджак).
        for name, f, a, c, fingers in (("mid_in", 3, b, k_up, (30, 20)), ("mid_swing", 9, k_up, k_dn, (30, 20)), ("mid_out", 18, k_dn, b, (20, 10))):
            m = TH.get(f"{side}_{name}")
            if m:
                half = {k: ((a[k] + c.get(k, a[k])) / 2 if isinstance(a[k], (int, float)) else tuple((a[k][i] + c.get(k, a[k])[i]) / 2 for i in range(3))) for k in a}
                keys[f] = half | arm(side, m, m["T"], m["hx"]) | fing(side, *fingers)
        make("throw_" + side.lower(), keys, 24)

    # Бросок свободной рукой (по просьбе Тима): веер в одной руке, другая тянется к нему, берёт карту
    # пальцами за верх веера, вытягивает, замахивается и бросает сверху вниз, потом возвращается.
    #   throwfree_l — карты в правой (поза thigh), бросает левая; правая подносит веер к груди;
    #   throwfree_r — карты в левой (поза L_thigh), бросает правая; веер остаётся на месте.
    # Кадры (24 к/с, 40 кадров = 1.67 с): 0 поза → 8 дотянулась → 11 взяла → 15 вытянула → 20 замах →
    # 25 бросок (карта вылетает ~24-й кадр, 1.0 с) → 28 → 40 снова поза.
    # Ключи подобраны в Blender перебором: каждый кадр без касаний тела, стола и другой руки (LIMIT),
    # путь кисти — плавная дуга (подъём у корпуса, затем вперёд; возврат над бортиком и вниз у корпуса),
    # пик скорости — в момент броска, как у throw_l/throw_r. Сохранены в pose_data.json → G.throwfree.
    for side, keys in (G.get("throwfree") or {}).items():
        make("throwfree_" + side.lower(), {int(f): {j: (v if isinstance(v, (int, float)) else tuple(v)) for j, v in k.items()} for f, k in keys.items()}, 40)

    def sh(key, T, hx=0, hy=0, cl=15, tl=0, cr=None, tr=None):
        s = SH[key]
        return {"M_torso": (s["torso"], 0, 0)} | arm("L", s["L"], T, hx, hy) | arm("R", s["R"], -T, hx, -hy) \
            | fing("L", cl, tl) | fing("R", cl if cr is None else cr, tl if tr is None else tr)
    rk = {0: sh("riffle_split", -90), 3: sh("riffle_house", -90, 0, 12, 10, 15)}
    for i, f in enumerate(range(5, 11)):
        rk[f] = sh("riffle_house", -84, 0, 12, 8, 35, 10, 5) if i % 2 == 0 else sh("riffle_house", -84, 0, 12, 12, 5, 8, 35)
    rk |= {12: sh("riffle_push", -80, 0, -3, 0, 0), 14: sh("riffle_push", -80, -3, -3, 0, 0), 16: sh("riffle_split", -90)}
    make("shuffle_riffle", rk, 16)
    # Левая рука держит колоду так же, как карты в позе «карты в левой» (подобрана без касаний пиджака).
    oT = {"M_torso": (4, 0, 0)} | arm("L", SH["over_L"], *SH.get("over_L_turn", (90, 0))) | fing("L", 35, 10)
    make("shuffle_overhand", {f: oT | arm("R", SH["over_R_up" if f % 8 == 0 else "over_R_dn"], 90) | fing("R", 30, 15)
                              | ({} if f % 8 == 0 else fing("L", 35, 35)) for f in range(0, 13, 4)}, 12)
    sT = {"M_torso": (30, 0, 0)} | arm("L", SH["strip_L"], *SH.get("strip_L_turn", (-90, 0))) | fing("L", 8, 5)
    make("shuffle_strip", {0: sT | arm("R", SH["strip_R_a"], 90) | fing("R", 30, 20), 7: sT | arm("R", SH["strip_R_b"], 90) | fing("R", 15, 10),
                           9: sT | arm("R", SH["strip_R_b"], 90) | fing("R", 15, 10), 14: sT | arm("R", SH["strip_R_a"], 90) | fing("R", 30, 20)}, 14)
    # Раздача. Колода лежит на левой ладони (раскрытый хват: пальцы под колодой, большой палец сбоку —
    # согнутые пальцы проходили сквозь колоду в 36 карт). Правая берёт верхнюю карту и движется к получателю
    # с лёгким щелчком запястья (hy -10). deal_R1 подобран в fit_grip.py: кисть поворачивается ≤ 11°/кадр
    # (было до 26°/кадр — «выворот запястья»), ничего не задевает колоду, тело и стол.
    dLf = tuple(SH.get("deal_L_fingers", (30, 20)))
    dT = {"M_torso": (10, 0, 0)} | arm("L", SH["deal_L"], *SH.get("deal_L_turn", (90, 0))) | fing("L", *dLf)
    r1T = SH.get("deal_R1_turn", (90, 0, -30))
    make("deal", {0: dT | arm("R", SH["deal_R0"], 90) | fing("R", 15, 25),
                  int(SH.get("deal_R1_frame", 4)): dT | arm("R", SH["deal_R1"], *r1T) | fing("R", *SH.get("deal_R1_fingers", (-5, 5))),
                  10: dT | arm("R", SH["deal_R0"], 90) | fing("R", 15, 25)}, 10)


def solve_shuffles():
    z = FELT
    SH = {}
    for key, (x, y, zz, torso, T) in {"riffle_split": (0.06, -0.47, z + 0.07, 34, -90), "riffle_house": (0.13, -0.46, z + 0.07, 34, -90),
                                      "riffle_push": (0.045, -0.48, z + 0.065, 34, -70)}.items():
        r = fit("R", (-x, y, zz), torso, -T) or fit("R", (-x, y, zz + 0.02), torso, -T)
        SH[key] = {"torso": torso, "R": r, "L": mirror_fit(r)}
    SH["over_L"] = fit_left((0.05, -0.30, 1.00), 4, 90)
    SH["over_R_up"] = fit("R", (-0.02, -0.30, 1.08), 4, 90)
    SH["over_R_dn"] = fit("R", (-0.02, -0.30, 1.02), 4, 90)
    SH["strip_R_a"] = fit("R", (-0.02, -0.47, z + 0.11), 30, 90)
    SH["strip_R_b"] = fit("R", (0.03, -0.46, z + 0.10), 30, 90) or fit("R", (0.0, -0.46, z + 0.11), 30, 90)
    SH["strip_L"] = fit_left((0.14, -0.42, z + 0.11), 30, -90)
    SH["deal_L"] = fit_left((0.07, -0.33, z + 0.11), 10, 90)
    SH["deal_R0"] = fit("R", (-0.06, -0.34, z + 0.11), 10, 90)
    SH["deal_R1"] = fit("R", (-0.17, -0.45, z + 0.10), 10, 90)
    return SH


def solve_gestures():
    return {"scratch": fit_left((0.13, 0.04, 1.36), 0), "neck": fit_left((0.07, 0.06, 1.18), 0)}


# ---------------------------------------------------------------------------
# Проверка по кадрам и выгрузка
# ---------------------------------------------------------------------------
def play(name, frame):
    sc = scene()
    act = bpy.data.actions["char_" + name]
    for j in JOINTS:
        ad = sc.objects[j].animation_data
        ad.action = act
        slot = next((s for s in act.slots if s.name_display == j), None)
        if slot:
            ad.action_slot = slot
    sc.frame_set(frame)


def check_all(step=2):
    report = {}
    for act in sorted((a for a in bpy.data.actions if a.name.startswith("char_")), key=lambda a: a.name):
        name = act.name[5:]
        bad = []
        for f in range(0, int(act.frame_range[1]) + 1, step):
            play(name, f)
            b = max(body_pen("L"), body_pen("R"))
            t = max(table_pen("L"), table_pen("R"))
            a = arms_pen()
            if max(b, t, a) > LIMIT:
                bad.append((f, round(b, 3), round(t, 3), round(a, 3)))
        report[name] = bad
    return report


def attach_nla():
    sc = scene()
    acts = [a for a in bpy.data.actions if a.name.startswith("char_")]
    for j in JOINTS:
        o = sc.objects[j]
        ad = o.animation_data or o.animation_data_create()
        ad.action = None
        for t in list(ad.nla_tracks):
            ad.nla_tracks.remove(t)
        for a in acts:
            tr = ad.nla_tracks.new()
            tr.name = a.name.replace("char_", "")
            st = tr.strips.new(tr.name, 0, a)
            slot = next((s for s in a.slots if s.name_display == o.name), None)
            if slot is not None:
                st.action_slot = slot
            tr.mute = True


def export(objects):
    sc = scene()
    table_refs(False)
    seat(False)
    attach_nla()
    for o in sc.objects:
        if o.type == 'EMPTY' and o.name.startswith("M_"):
            o.rotation_euler = (0, 0, 0)
    for s in "RL":
        sc.objects[f"M_thumb_{s}"].location = THUMB_REST[s]
    out = os.path.join(bm.ASSETS, "export", "characters", "male_base")
    for objs in objects.values():
        for o in objs:
            o.hide_viewport = False
    root = sc.objects["MaleBase"]
    bpy.ops.object.select_all(action='DESELECT')
    root.select_set(True)
    for o in root.children_recursive:
        o.select_set(True)
    with contextlib.redirect_stdout(io.StringIO()):
        bpy.ops.export_scene.gltf(filepath=os.path.join(out, "male_base.glb"), export_format='GLB', use_selection=True,
                                  use_active_scene=True, export_yup=True, export_vertex_color='MATERIAL',
                                  export_animations=True, export_animation_mode='NLA_TRACKS', export_force_sampling=True,
                                  export_optimize_animation_size=False, export_optimize_animation_keep_anim_object=True)
    for k, objs in objects.items():
        for o in objs:
            o.hide_viewport = o.hide_render = k not in bm.DEFAULT
    bpy.ops.object.select_all(action='DESELECT')
    with open(os.path.join(out, "male_base.json"), "w", encoding="utf-8") as f:
        json.dump(bm.manifest(objects), f, ensure_ascii=False, indent=2)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(bm.ASSETS, "blend", "characters", "male_base.blend"), copy=True)
    data = open(os.path.join(out, "male_base.glb"), "rb").read()
    n = struct.unpack("<I", data[12:16])[0]
    j = json.loads(data[20:20 + n])
    return [a["name"] for a in j.get("animations", [])]


def prepare():
    objects = rebuild()
    table_refs(True)
    seat(True)
    sc = scene()
    covered = re.compile(r"^M_body__(torso|pelvis|upperarm_[LR]|forearm_[LR]|thigh_[LR]|shin_[LR]|foot_[LR])$")
    for o in sc.objects:
        if covered.match(o.name):
            o.hide_viewport = True     # как в игре: тело под одеждой не рисуется
    return objects


DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)) if "__file__" in globals() else
                    r"D:/Dev/painted-seven-web/assets/3d/scripts/characters", "pose_data.json")


def from_saved(report_step=2):
    """Собрать анимации из сохранённых поз (pose_data.json, проверены без касаний) и проверить их."""
    objects = prepare()
    d = json.load(open(DATA, encoding="utf-8"))
    build_actions(d["P"], d["SH"], d["G"])
    return objects, check_all(report_step)


def run_all(report_step=2):
    objects = prepare()
    P = {}
    for name in SIT:
        p = solve_sit(name)
        if p:
            P[name] = p
        print("поза", name, "OK" if p else "НЕТ РЕШЕНИЯ")
    p = solve_loser()
    if p:
        P["loser"] = p
    print("поза loser", "OK" if p else "НЕТ РЕШЕНИЯ")
    SH = solve_shuffles()
    print("тасовки", {k: (v["err"] if v and "err" in v else (v["R"]["err"] if v and v.get("R") else None)) for k, v in SH.items()})
    G = solve_gestures()
    print("жесты", {k: (v["err"] if v else None) for k, v in G.items()})
    build_actions(P, SH, G)
    report = check_all(report_step)
    for k, v in report.items():
        print("кадры", k, "чисто" if not v else v[:4])
    return P, SH, G, report, objects
