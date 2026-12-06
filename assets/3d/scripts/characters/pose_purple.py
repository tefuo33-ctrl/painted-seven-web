"""Позы и анимации рук для персонажа purple_suit (настоящие воксели) — запускать в Blender через MCP.

Подбор поз тот же, что у male_base (pose_tools.py), но на шарнирах и одежде purple_suit: у него руки уже,
плечи выше, пиджак объёмнее, сиденье выше. Старые позы — отправная точка; каждая поза и каждый кадр
проверяются заново и, где рука уходит в тело, стол или другую руку, поправляются (pose_data_purple.json).

    bpy.ops.wm.read_homefile(use_empty=True)          # отдельным вызовом: имена шарниров должны быть свободны
    ns = {"__name__": "purple"}
    exec(open(r"D:/Dev/painted-seven-web/assets/3d/scripts/characters/pose_purple.py", encoding="utf-8").read(), ns)
    ns["setup"]()                                    # модель + стол + анимации из pose_data_purple.json
    ns["check_all"]()                                # касания по кадрам (как у male_base)
    ns["export_clips"]()                             # purple_suit_clips.glb: только анимации шарниров

Анимации в модель игры дописывает truevox/export.py (CLIPS_FROM → purple_suit_clips.glb).
"""
import contextlib
import io
import json
import math
import os
import re

import bpy
from mathutils.bvhtree import BVHTree

HERE = r"D:/Dev/painted-seven-web/assets/3d/scripts/characters"
REPO = r"D:/Dev/painted-seven-web"
exec(open(os.path.join(HERE, "pose_tools.py"), encoding="utf-8").read(), globals())

GLB = os.path.join(REPO, "assets", "3d", "export", "characters", "purple_suit", "purple_suit.glb")
CLIPS_OUT = os.path.join(REPO, "assets", "3d", "export", "characters", "purple_suit", "purple_suit_clips.glb")
DATA = os.path.join(HERE, "pose_data_purple.json")
SCENE = "PurpleBase"
ROOT = "PurpleSuit"
# Игра сажает персонажа так, чтобы шарнир бедра был на высоте сиденья 0.5 м (character.ts: HIP_HEIGHT,
# SCALE 0.85); у purple_suit бедро на 0.50 м модели (у male_base — 0.56), поэтому подъём больше.
HIP = 0.50
LIFT_P = (0.5 - HIP * 0.85) / 0.85
# Стол (FELT, RAIL_TOP, TABLE_CENTER_Y) — тот же, что у male_base: он стоит в мире игры, а не на персонаже.
# Глаза держащего (центр очков в позе сидя): к ним ладонь с веером.
EYES = (0.0, -0.14, 1.50)   # центр очков сидящего (−0.01, −0.16, 1.52), чуть за стёклами

# Тело и голова: всё, куда рука не должна уходить (одежда на корпусе, бёдрах и голове).
BODY_PARTS = re.compile(r"^M_purple_\w+__(torso|pelvis|thigh_[LR]|head)$")
ARM_PARTS = re.compile(r"^M_purple_\w+__(upperarm|forearm|hand|finger[1-4]|thumb)_([LR])$")


def scene():
    return bpy.data.scenes[SCENE]


def body_names():
    return [o.name for o in scene().objects if o.type == "MESH" and BODY_PARTS.match(o.name)]


def arm_names(side, upper=True):
    out = []
    for o in scene().objects:
        m = ARM_PARTS.match(o.name) if o.type == "MESH" else None
        if m and m.group(2) == side and (upper or m.group(1) != "upperarm"):
            out.append(o.name)
    return out


def merged_bvh(names):
    """Одна поверхность из нескольких деталей: у purple_suit вещи — куски одной сплошной оболочки
    (без внутренних слоёв), поэтому «внутри или снаружи» решает ближайшая грань всей оболочки сразу."""
    sc = scene()
    verts, polys = [], []
    for n in names:
        o = sc.objects[n]
        m = o.matrix_world
        base = len(verts)
        verts += [m @ v.co for v in o.data.vertices]
        polys += [tuple(base + i for i in p.vertices) for p in o.data.polygons]
    return BVHTree.FromPolygons(verts, polys) if polys else None


def depth_in(names_a, tree, reach=0.05):
    if tree is None:
        return 0.0
    sc = scene()
    worst = 0.0
    for a in names_a:
        o = sc.objects[a]
        m = o.matrix_world
        for v in o.data.vertices:
            p = m @ v.co
            loc, nrm, _, dist = tree.find_nearest(p, reach)
            if loc is not None and (p - loc).dot(nrm) < 0:
                worst = max(worst, dist)
    return worst


def body_groups():
    body = body_names()
    return {
        "torso": [n for n in body if n.endswith(("__torso", "__pelvis"))],
        "head": [n for n in body if n.endswith("__head")],
        "thigh_L": [n for n in body if n.endswith("__thigh_L")],
        "thigh_R": [n for n in body if n.endswith("__thigh_R")],
    }


def body_pen(side, detail=False):
    bpy.context.view_layer.update()
    lower = arm_names(side, upper=False)
    upper = [n for n in arm_names(side) if "__upperarm_" in n]
    out = {}
    for g, names in body_groups().items():
        tree = merged_bvh(names)
        # Плечо срастается с корпусом (шов), поэтому плечо проверяем только с головой и бёдрами.
        out[g] = max(depth_in(lower, tree), depth_in(upper, tree) if g != "torso" else 0.0)
    return out if detail else max(out.values())


def arms_pen():
    bpy.context.view_layer.update()
    L, R = arm_names("L", upper=False), arm_names("R", upper=False)
    return max(depth_in(L, merged_bvh(R)), depth_in(R, merged_bvh(L)))


def seat(on=True):
    sc = scene()
    for s in "LR":
        sc.objects[f"M_thigh_{s}"].rotation_euler = (-1.3, 0, 0) if on else (0, 0, 0)
        sc.objects[f"M_shin_{s}"].rotation_euler = (1.22, 0, 0) if on else (0, 0, 0)
    sc.objects[ROOT].location.z = LIFT_P if on else 0
    bpy.context.view_layer.update()


def prepare():
    """Модель purple_suit из GLB игры (как есть: шарниры, одежда), опорный стол, посадка."""
    if bpy.context.window:
        sc = bpy.data.scenes.get(SCENE) or bpy.data.scenes.new(SCENE)
        bpy.context.window.scene = sc
    else:   # blender --background: окна нет, работаем в текущей сцене
        sc = bpy.context.scene
        sc.name = SCENE
    for o in list(sc.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    with contextlib.redirect_stdout(io.StringIO()):
        bpy.ops.import_scene.gltf(filepath=GLB)
    if "M_torso" not in sc.objects:
        raise RuntimeError("Имена шарниров заняты: сначала bpy.ops.wm.read_homefile(use_empty=True)")
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a)
    for o in sc.objects:
        if o.animation_data:
            o.animation_data_clear()
        if o.type == "EMPTY" and o.name.startswith("M_"):
            o.rotation_mode = "ZXY" if ("forearm" in o.name or "hand" in o.name) else "XYZ"
            o.rotation_euler = (0, 0, 0)
    table_refs(True)
    seat(True)
    return {}


def load():
    return json.load(open(DATA, encoding="utf-8"))


def save(d):
    with open(DATA, "w", encoding="utf-8") as f:
        f.write(json.dumps(d, indent=1, ensure_ascii=False))


def setup():
    prepare()
    d = load()
    globals()["d"] = d
    build_all(d)
    return d


def export_clips():
    """Только анимации шарниров (повороты) — в purple_suit_clips.glb; модель игры собирает truevox/export.py."""
    sc = scene()
    table_refs(False)
    seat(False)
    attach_nla()
    for o in sc.objects:
        if o.type == "EMPTY" and o.name.startswith("M_"):
            o.rotation_euler = (0, 0, 0)
    root = sc.objects[ROOT]
    bpy.ops.object.select_all(action="DESELECT")
    root.select_set(True)
    for o in root.children_recursive:
        o.select_set(o.type == "EMPTY")
    with contextlib.redirect_stdout(io.StringIO()):
        bpy.ops.export_scene.gltf(filepath=CLIPS_OUT, export_format="GLB", use_selection=True, use_active_scene=True,
                                  export_yup=True, export_animations=True, export_animation_mode="NLA_TRACKS",
                                  export_force_sampling=True, export_optimize_animation_size=False,
                                  export_optimize_animation_keep_anim_object=True)
    bpy.ops.object.select_all(action="DESELECT")
    table_refs(True)
    seat(True)
    data = open(CLIPS_OUT, "rb").read()
    n = struct.unpack("<I", data[12:16])[0]
    return [a["name"] for a in json.loads(data[20:20 + n]).get("animations", [])]


# ---------------------------------------------------------------------------
# Исправление касаний: старые ключи — отправная точка, правка минимальная
# ---------------------------------------------------------------------------
# Поправки хранятся отдельно от старых поз: d["FIX"][клип][кадр][шарнир] = поворот (градусы).
# build_all() строит клипы как у male_base и поверх ставит эти ключи.
PARAMS = [("upperarm", 0), ("upperarm", 1), ("upperarm", 2), ("forearm", 0), ("forearm", 2), ("hand", 0)]


def _joint(side, part):
    return scene().objects[f"M_{part}_{side}"]


def _verts(names):
    sc = scene()
    out = []
    for n in names:
        o = sc.objects[n]
        m = o.matrix_world
        out += [m @ v.co for v in o.data.vertices]
    return out


def _depth(pts, tree, reach=0.05):
    worst = 0.0
    for p in pts:
        loc, nrm, _, dist = tree.find_nearest(p, reach)
        if loc is not None and (p - loc).dot(nrm) < 0:
            worst = max(worst, dist)
    return worst


def _table(pts):
    bottom, inner = FELT - 0.02, 1.136 * TABLE_GROWTH
    worst = 0.0
    for p in pts:
        r = math.hypot(p.x, p.y - TABLE_CENTER_Y)
        if p.z <= bottom or r >= RAIL_OUT:
            continue
        top = RAIL_TOP if r > inner else FELT
        worst = max(worst, min(top - p.z, p.z - bottom, RAIL_OUT - r))
    return worst


class Probe:
    """Быстрая оценка одной руки, пока корпус и другая рука неподвижны (деревья тела строятся один раз)."""

    def __init__(self, side):
        bpy.context.view_layer.update()
        self.side = side
        other = "R" if side == "L" else "L"
        self.groups = {g: merged_bvh(n) for g, n in body_groups().items()}
        self.other_names = arm_names(other, upper=False)
        self.other_tree = merged_bvh(self.other_names)
        self.other_pts = _verts(self.other_names)
        self.lower = arm_names(side, upper=False)
        self.upper = [n for n in arm_names(side) if "__upperarm_" in n]

    def pen(self):
        bpy.context.view_layer.update()
        lo, up = _verts(self.lower), _verts(self.upper)
        b = 0.0
        for g, t in self.groups.items():
            b = max(b, _depth(lo, t))
            if g != "torso":
                b = max(b, _depth(up, t))
        tb = _table(lo + up)
        own = merged_bvh(self.lower)
        a = max(_depth(lo, self.other_tree), _depth(self.other_pts, own))
        return b, tb, a


def _get(side):
    return [math.degrees(_joint(side, part).rotation_euler[i]) for part, i in PARAMS]


def _set(side, v):
    for (part, i), x in zip(PARAMS, v):
        o = _joint(side, part)
        r = list(o.rotation_euler)
        r[i] = math.radians(x)
        o.rotation_euler = r


def _hand_state(side):
    h = _joint(side, "hand")
    return h.matrix_world.translation.copy(), palm_normal(side)


def fix_side(side, holds=False, margin=0.006, max_iter=40, steps=(-10, -5, 5, 10), keep_hand=0.0):
    """Наименьшая правка плеча, локтя и кисти одной руки, после которой она чистая (с запасом margin).
    Рука с картами держит ладонь к глазам: допускается сдвиг кисти до 4 см и поворот ладони до ~14°."""
    pr = Probe(side)
    v0 = _get(side)
    pos0, n0 = _hand_state(side)
    goal = LIMIT - margin

    def cost(v):
        _set(side, v)
        b, t, a = pr.pen()
        bad = max(b, t, a)
        if holds:
            pos, n = _hand_state(side)
            if (pos - pos0).length > 0.04 or n.dot(n0) < 0.97:
                return 1e9, bad
        change = sum(abs(x - y) for x, y in zip(v, v0)) / 1000
        if keep_hand:   # кисть должна остаться, где была (руки сцеплены на животе и т.п.)
            change += keep_hand * (_hand_state(side)[0] - pos0).length
        return max(0.0, bad - goal) * 100 + change, bad

    cur = list(v0)
    c, bad = cost(cur)
    if bad <= goal:
        _set(side, v0)
        return None
    for _ in range(max_iter):
        best = (c, bad, cur)
        for i in range(len(PARAMS)):
            for st in steps:
                v = list(cur)
                v[i] += st
                c2, b2 = cost(v)
                if c2 < best[0]:
                    best = (c2, b2, v)
        if best[2] is cur:
            break
        c, bad, cur = best
        if bad <= goal:
            break
    _set(side, cur)
    return {"from": [round(x, 1) for x in v0], "to": [round(x, 1) for x in cur], "pen": round(bad, 4)}


def _unbind():
    for j in JOINTS:
        ad = scene().objects[j].animation_data
        if ad:
            ad.action = None


def _keyframes(clip):
    act = bpy.data.actions["char_" + clip]
    fr = set()
    for layer in act.layers:
        for strip in layer.strips:
            for cb in strip.channelbags:
                for fc in cb.fcurves:
                    fr |= {int(round(k.co[0])) for k in fc.keyframe_points}
    return sorted(fr)


def side_pens(side):
    b = body_pen(side)
    t = table_pen(side)
    return max(b, t)


def fix_frame(clip, frame, holds="", keep_hand=0.0):
    """Правит кадр клипа: какая рука задевает — ту и двигает. Возвращает поправки {шарнир: поворот}."""
    play(clip, frame)
    _unbind()
    out = {}
    bad = {s: side_pens(s) for s in "LR"}
    a = arms_pen()
    order = sorted("LR", key=lambda s: -bad[s])
    for s in order:
        if bad[s] > LIMIT - 0.006 or a > LIMIT - 0.006:
            r = fix_side(s, holds=(s in holds), keep_hand=keep_hand)
            if r and r["pen"] > LIMIT - 0.006:
                # Мелкими шагами не выбраться (рука глубоко в пиджаке) — шаги крупнее.
                _set(s, r["from"])
                r = fix_side(s, holds=(s in holds), steps=(-30, -20, -10, -5, 5, 10, 20, 30), keep_hand=keep_hand)
            if r:
                out[s] = r
                a = arms_pen()
    joints = {}
    for s in out:
        for part in ("upperarm", "forearm", "hand"):
            o = _joint(s, part)
            joints[o.name] = [round(math.degrees(x), 2) for x in o.rotation_euler]
    return joints, out


def apply_fix(fix):
    """Ставит поправки поверх клипов build_actions (ключи в те же действия)."""
    sc = scene()
    for clip, frames in fix.items():
        act = bpy.data.actions.get("char_" + clip)
        if not act:
            continue
        for f, joints in frames.items():
            play(clip, int(f))
            for j, rot in joints.items():
                o = sc.objects[j]
                o.rotation_euler = tuple(math.radians(x) for x in rot)
                o.keyframe_insert("rotation_euler", frame=int(f))


def build_all(d):
    build_actions(d["P"], d["SH"], d["G"])
    apply_fix(d.get("FIX", {}))
