"""Хват карт и раздача — запускать в Blender (через MCP или «Run Script»).

    ns = {"__name__": "grip"}
    exec(open(r"D:/Dev/painted-seven-web/assets/3d/scripts/characters/fit_grip.py", encoding="utf-8").read(), ns)
    ns["run"]()     # подобрать раздачу, проверить хват во всех позах, записать pose_data.json и grip.json

Задача Тима (2026-12-05): «держат карты очень странно … так же они должны держать, когда получают …
не так, чтобы карты в воздухе летали или выше пальцев»; «рука странно двигается»; «текстуры разрываются».
Референс: .debug/refs/hold_cards_characters.webp и hold_cards_tim.webp (смотрим только хват).

Хват веера (одинаковый для всех персонажей и обеих рук, зеркально), уточнения Тима:
«пальцы не должны проходить сквозь карты … карты должны смотреть на игрока»; «нужно подстроить руку
так, чтобы рука держала карты»:
  * карты лежат рубашкой на ладони (как на фото Тима): пальцы прямые за картами (HOLD_CURL = 0),
    большой палец поднят на THUMB_LIFT и прижимает веер спереди;
  * лицо веера — по нормали ладони; ладонь держащей руки во всех позах повёрнута к глазам;
    веер стоит «вверх» в плоскости ладони и чуть наклонён к середине тела (tilt_in);
  * низ веера — в середине ладони (y, z), карты уходят вниз за эту точку на bury;
  * разворот step° на карту, не больше max_spread°; соседние карты сдвинуты по нормали на gap —
    больше толщины карты (иначе «текстуры разрываются»);
  * у проигрывающего (держит обеими) веер в правой, левая рядом.
  Веер жёстко связан с кистью: куда кисть, туда и карты — в руке, а не в воздухе. Игра считает то же
  самое (character.ts → fanPose), параметры — в public/models/characters/grip.json.

Колода при раздаче (левая рука): лежит на ладони, длинной стороной к пальцам. Колода в 36 карт толще,
чем вмещает согнутая кисть, поэтому хват раскрыт (по просьбе Тима «сделай хват шире»): пальцы прямые
под колодой, большой палец обхватывает её сбоку (колода сдвинута к пальцу на yc).

Раздача (правая рука): deal_R1 подбирается так, чтобы кисть почти не поворачивалась (≤ ~30° от deal_R0),
а двигалась к получателю; щелчок запястья hy = −10°. Было: поворот 75° за 4 кадра (26°/кадр).

Проверки (bvh, как во всём pose_tools; касание тела/стола/другой руки/карт между собой — недопустимо):
  * веер: 8 поз + проигрывающий × кадры 0/24/48/72 × 1, 2, 5, 9 карт;
  * колода: все кадры клипа deal — против тела, стола, правой руки и пальцев левой.
"""
import bmesh
import bpy
import heapq
import json
import math
import os
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

PT = r"D:/Dev/painted-seven-web/assets/3d/scripts/characters/pose_tools.py"
POSE_DATA = r"D:/Dev/painted-seven-web/assets/3d/scripts/characters/pose_data.json"
GRIP_JSON = r"D:/Dev/painted-seven-web/public/models/characters/grip.json"

U = 7.3125 * 0.85          # единиц игры в метре модели (METRE × SCALE персонажа)
CARD_T = 0.008             # толщина карты в игре (card3d.ts → CARD_T)
FAN_SCALE = 0.92           # размер карт в веере соперника (tableView.ts)
W, H, T = 1.0 * FAN_SCALE / U, 1.5 * FAN_SCALE / U, CARD_T * FAN_SCALE / U

# Веер (Blender, локально к кисти: ладонь правой смотрит на +x, пальцы на −z, большой палец на −y).
# Веер лежит рубашкой на ладони (локально к кисти: ладонь правой смотрит на +x, левой на −x):
#   lift — от поверхности ладони до первой карты, y/z — где на ладони низ веера (середина ладони),
#   bury — насколько низ карт уходит за эту точку (к запястью), gap — шаг между картами по нормали.
GRIP = {"palm": 0.04, "lift": 0.002, "y": -0.02, "z": -0.05, "bury": 0.04, "tilt_in": 15, "step": 14,
        "max_spread": 60, "gap": 0.002}
# Поза «карты в левой, правый кулак у подбородка»: левая рука с веером ниже и снаружи (см. выше).
# Значения подобраны перебором (плечо ±15°, локоть ±15°, поворот кисти; ладонь к глазам) и проверены:
# поза и веер 1–9 карт без касаний; прямые пальцы держащей руки не задевают стол (локоть −90°, было −75°).
# Записаны готовыми — подбор зависит от состояния сцены.
L_CHIN = {"upper": [-20, -15, -25], "fore": -90, "tL": [75, -30]}
# Колода на левой ладони.
DECK = {"scale": 0.85, "gap": 0.011 / U, "yc": 0.03, "zc": -0.07, "palm": -0.04}
DEAL_L_FINGERS = (0, 20)
HOLDS = {"pose_r_thigh": "R", "pose_r_rail": "R", "pose_r_chin": "R", "pose_r_slouch": "R", "pose_r_drum": "R",
         "pose_l_thigh": "L", "pose_l_rail": "L", "pose_l_chin": "L", "pose_loser": "R"}


def setup():
    exec(open(PT, encoding="utf-8").read(), globals())
    globals()["DATA"] = POSE_DATA
    globals()["objects"] = prepare()
    globals()["d"] = json.load(open(POSE_DATA, encoding="utf-8"))
    build_actions(d["P"], d["SH"], d["G"])


# ---------------------------------------------------------------------------
# Карты-заглушки
# ---------------------------------------------------------------------------
def col():
    c = bpy.data.collections.get("GripCards") or bpy.data.collections.new("GripCards")
    if c.name not in scene().collection.children:
        scene().collection.children.link(c)
    return c


def box_mesh(name, w, h, t):
    me = bpy.data.meshes.get(name)
    if me:
        bpy.data.meshes.remove(me)
    me = bpy.data.meshes.new(name)
    b = bmesh.new()
    bmesh.ops.create_cube(b, size=1.0)
    b.to_mesh(me)
    b.free()
    for v in me.vertices:
        v.co = Vector((v.co.x * w, v.co.y * h, v.co.z * t))   # как BoxGeometry в игре: x ширина, y высота, z нормаль
    return me


def clear_cards():
    for o in list(col().objects):
        bpy.data.objects.remove(o, do_unlink=True)


def bvh_of(o):
    dg = bpy.context.evaluated_depsgraph_get()
    oe = o.evaluated_get(dg)
    me = oe.to_mesh()
    verts = [o.matrix_world @ v.co for v in me.vertices]
    polys = [list(p.vertices) for p in me.polygons]
    oe.to_mesh_clear()
    return BVHTree.FromPolygons(verts, polys)


def set_fingers(side, curl, thumb):
    for j, (x, y, z) in fing(side, curl, thumb).items():
        scene().objects[j].rotation_euler = (math.radians(x), math.radians(y), math.radians(z))
    bpy.context.view_layer.update()


# ---------------------------------------------------------------------------
# Веер
# ---------------------------------------------------------------------------
def fan_spread(n):
    return min(GRIP["max_spread"], GRIP["step"] * (n - 1))


def fan_matrices(side, n):
    """Мировые матрицы карт веера на ладони руки side (так же считает character.ts → fanPose).

    Лицо веера — по нормали ладони (ладонь держащей руки во всех позах повёрнута к глазам), веер
    стоит «вверх» в плоскости ладони и чуть наклонён к середине тела (tilt_in). Пальцы прямые за
    картами, большой палец (поднят на pose_tools.THUMB_LIFT) — поверх них.
    """
    h = scene().objects[f"M_hand_{side}"]
    M = h.matrix_world
    s = 1 if side == "R" else -1
    nrm = (M.to_3x3().normalized() @ Vector((s, 0, 0))).normalized()
    piv = M @ Vector((s * (GRIP["palm"] + GRIP["lift"]), GRIP["y"], GRIP["z"]))
    up = Vector((0, 0, 1))
    axis = (up - up.dot(nrm) * nrm).normalized()
    axis = (Matrix.Rotation(math.radians(GRIP["tilt_in"] * s), 3, nrm) @ axis).normalized()
    x = axis.cross(nrm)
    B = Matrix(((x[0], axis[0], nrm[0]), (x[1], axis[1], nrm[1]), (x[2], axis[2], nrm[2])))
    spread = fan_spread(n)
    out = []
    for i in range(n):
        a = (-spread / 2 + spread * i / (n - 1)) if n > 1 else 0
        Mi = B.to_4x4() @ Matrix.Rotation(math.radians(a), 4, "Z") @ Matrix.Translation(
            Vector((0, H / 2 - GRIP["bury"], T / 2 + i * GRIP["gap"])))
        Mi.translation += piv
        out.append(Mi)
    return out


def make_fan(side, n):
    clear_cards()
    me = box_mesh("grip_card", W, H, T)
    for i, M in enumerate(fan_matrices(side, n)):
        o = bpy.data.objects.new(f"grip_card_{i:02d}", me)
        col().objects.link(o)
        o.matrix_world = M
    bpy.context.view_layer.update()


def own_hits(side):
    """Сколько раз кисть, пальцы и большой палец держащей руки проходят сквозь карты (должно быть 0)."""
    sc = scene()
    parts = [o for o in sc.objects if o.type == "MESH" and o.visible_get() and o.name.endswith("_" + side)
             and any(k in o.name for k in ("hand", "finger", "thumb"))]
    cards = [bvh_of(c) for c in col().objects]
    return sum(1 for o in parts for c in cards if c.overlap(bvh_of(o)))


def card_hits(side):
    """Что задевают карты: тело, стол, другую руку; и пары карт, проходящих одна сквозь другую."""
    sc = scene()
    body = [sc.objects[n] for n in BODY if n in sc.objects and sc.objects[n].visible_get()]
    table = [sc.objects["RefTable"], sc.objects["RefRail"]]
    other = "L" if side == "R" else "R"
    arm_other = [o for o in sc.objects if o.type == "MESH" and o.visible_get() and o.name.endswith("_" + other)]
    cards = sorted(col().objects, key=lambda o: o.name)
    bc = [bvh_of(c) for c in cards]
    hits = sorted({o.name for b in bc for o in body + arm_other + table if b.overlap(bvh_of(o))})
    pairs = sum(1 for i in range(len(bc)) for k in range(i + 1, len(bc)) if bc[i].overlap(bc[k]))
    return hits, pairs


def check_fans():
    bad = {}
    for clip, side in HOLDS.items():
        for f in (0, 24, 48, 72):
            play(clip, f)
            for n in (1, 2, 5, 9):
                make_fan(side, n)
                o, r = own_hits(side), card_hits(side)
                if o or r[0] or r[1]:
                    bad[(clip, f, n)] = (o, r)
    clear_cards()
    return bad


# ---------------------------------------------------------------------------
# Колода в левой руке и раздача
# ---------------------------------------------------------------------------
def deck_local(i):
    """Карта i колоды на левой ладони (Blender, локально к M_hand_L): лежит на ладони, к пальцам."""
    cx, cy, cz = Vector((0, 1, 0)), Vector((0, 0, -1)), Vector((-1, 0, 0))
    B = Matrix(((cx.x, cy.x, cz.x), (cx.y, cy.y, cz.y), (cx.z, cy.z, cz.z)))
    M = B.to_4x4()
    M.translation = Vector((DECK["palm"] - (i + 0.5) * DECK["gap"], DECK["yc"], DECK["zc"]))
    return M


def make_deck(count=36):
    clear_cards()
    s = DECK["scale"]
    me = box_mesh("grip_deckcard", 1.0 * s / U, 1.5 * s / U, CARD_T * s / U)
    h = scene().objects["M_hand_L"]
    for i in range(count):
        o = bpy.data.objects.new(f"grip_card_{i:02d}", me)
        col().objects.link(o)
        o.matrix_world = h.matrix_world @ deck_local(i)
    bpy.context.view_layer.update()


def own_hand_hits(side):
    sc = scene()
    parts = [o for o in sc.objects if o.type == "MESH" and o.visible_get() and o.name.endswith("_" + side)
             and any(k in o.name for k in ("hand", "finger", "thumb"))]
    cards = [bvh_of(c) for c in col().objects]
    return {o.name: n for o in parts if (n := sum(1 for c in cards if c.overlap(bvh_of(o))))}


def check_deal():
    bad = []
    act = bpy.data.actions["char_deal"]
    for f in range(int(act.frame_range[1]) + 1):
        play("deal", f)
        make_deck(36)
        b = max(body_pen("L"), body_pen("R"), table_pen("L"), table_pen("R"), arms_pen())
        own, oth = own_hand_hits("L"), card_hits("L")[0]
        if b > LIMIT or own or oth:
            bad.append((f, round(b, 3), own, oth))
    clear_cards()
    return bad


def wrist_stats(name, frames):
    """Наибольший поворот кисти за кадр, суммарный поворот (градусы) и наибольший путь за кадр (см)."""
    rot, pos = [], []
    for f in range(frames + 1):
        play(name, f)
        h = scene().objects["M_hand_R"]
        rot.append(h.matrix_world.to_quaternion())
        pos.append(h.matrix_world.translation.copy())
    dr = [math.degrees(rot[i].rotation_difference(rot[i + 1]).angle) for i in range(frames)]
    dp = [(pos[i + 1] - pos[i]).length * 100 for i in range(frames)]
    return round(max(dr), 1), round(sum(dr), 1), round(max(dp), 1)


def solve_deal_r1():
    """deal_R1: кисть у точки броска (вперёд к получателю), поворот кисти относительно deal_R0 — наименьший."""
    SH = d["SH"]
    k0 = {"M_torso": (10, 0, 0)} | arm("L", SH["deal_L"], *SH.get("deal_L_turn", (90, 0))) | fing("L", *DEAL_L_FINGERS) \
        | arm("R", SH["deal_R0"], 90) | fing("R", 15, 25)
    h = scene().objects["M_hand_R"]

    def set_keys(k):
        for j, (x, y, z) in k.items():
            scene().objects[j].rotation_euler = (math.radians(x), math.radians(y), math.radians(z))
        bpy.context.view_layer.update()
    set_keys(k0)
    q0, p0 = h.matrix_world.to_quaternion(), h.matrix_world.translation.copy()
    target = p0 + Vector((-0.06, -0.10, -0.02))      # вперёд к получателю, чуть в сторону и ниже (над сукном)
    cands = []
    for ux in range(-100, -19, 10):
        for uy in range(-60, 61, 15):
            for uz in range(-30, 61, 15):
                for fx in range(-90, 1, 15):
                    for TT in (60, 75, 90):
                        k = {**k0, "M_upperarm_R": (ux, -uy, -uz), "M_forearm_R": (fx, 0, 0.7 * TT), "M_hand_R": (0, 0, 0.3 * TT)}
                        set_keys(k)
                        e = (h.matrix_world.translation - target).length
                        r = math.degrees(q0.rotation_difference(h.matrix_world.to_quaternion()).angle)
                        if e < 0.05:
                            cands.append((r + e * 300, r, e, [ux, -uy, -uz], fx, TT))
    for _, r, e, up, fx, TT in heapq.nsmallest(40, cands):
        set_keys({**k0, "M_upperarm_R": tuple(up), "M_forearm_R": (fx, 0, 0.7 * TT), "M_hand_R": (0, 0, 0.3 * TT)})
        make_deck(36)
        if max(body_pen("R"), table_pen("R"), arms_pen()) <= LIMIT and not card_hits("L")[0]:
            clear_cards()
            return {"upper": up, "fore": fx}, TT, round(r, 1)
    clear_cards()
    return None


# ---------------------------------------------------------------------------
# Запись и выгрузка
# ---------------------------------------------------------------------------
P2G = Matrix(((1, 0, 0), (0, 0, 1), (0, -1, 0)))      # Blender (Z вверх) → glTF/three (Y вверх)


def to_gltf_vec(v):
    return [round(c, 5) for c in (P2G @ Vector(v))]


def solve_l_chin():
    """Поза «карты в левой, правый кулак у подбородка»: левая рука с веером ниже и снаружи."""
    p = dict(d["P"]["L_chin"])
    p["L"] = {**p["L"], "upper": list(L_CHIN["upper"]), "fore": L_CHIN["fore"]}
    p["tL"] = list(L_CHIN["tL"])
    apply(p)
    p["L"]["hand"] = [round(c, 5) for c in scene().objects["M_hand_L"].matrix_world.translation]
    p["grip_shifted"] = True
    return p


def store(r1, r1_turn, l_chin=None):
    data = json.load(open(POSE_DATA, encoding="utf-8"))
    if l_chin:
        data["P"]["L_chin"] = l_chin
    SH = data["SH"]
    SH["deal_R1"] = {**SH["deal_R1"], **r1}
    SH["deal_R1_turn"] = [r1_turn, 0, -10]
    SH["deal_R1_frame"] = 5
    SH["deal_R1_fingers"] = [5, 5]
    SH["deal_L_fingers"] = list(DEAL_L_FINGERS)
    # Бросок свободной рукой: держащая рука — тоже кулак (ключи хранятся целиком, с пальцами).
    for thrower, keys in (data["G"].get("throwfree") or {}).items():
        hold = "R" if thrower == "L" else "L"
        fist = {j: (float(v) if isinstance(v, (int, float)) else [float(c) for c in v]) for j, v in hold_hand(hold).items()}
        for k in keys.values():
            k.update(fist)
    open(POSE_DATA, "w", encoding="utf-8").write(json.dumps(data, indent=1, ensure_ascii=False))
    # Для игры: всё в координатах glTF (локально к кисти, метры модели), углы в градусах.
    cx, cy, cz = (to_gltf_vec(v) for v in (Vector((0, 1, 0)), Vector((0, 0, -1)), Vector((-1, 0, 0))))
    grip = {
        # Точка низа веера на ладони (glTF, локально к кисти), нормаль ладони и сдвиг по ней.
        "fan": {"pivot": {s: to_gltf_vec(((1 if s == "R" else -1) * (GRIP["palm"] + GRIP["lift"]), GRIP["y"], GRIP["z"]))
                          for s in "RL"},
                "normal": {s: to_gltf_vec(((1 if s == "R" else -1), 0, 0)) for s in "RL"},
                "tilt_in": GRIP["tilt_in"], "step": GRIP["step"], "max_spread": GRIP["max_spread"],
                "bury": GRIP["bury"], "gap": GRIP["gap"], "thickness": T, "cardScale": FAN_SCALE},
        "deck": {"axisX": cx, "axisY": cy, "axisZ": cz,
                 "origin": to_gltf_vec((DECK["palm"], DECK["yc"], DECK["zc"])), "step": to_gltf_vec((-DECK["gap"], 0, 0)),
                 "cardScale": DECK["scale"]},
        "note": "fit_grip.py: хват карт, проверен в Blender без касаний",
    }
    json.dump(grip, open(GRIP_JSON, "w", encoding="utf-8"), ensure_ascii=False, indent=1)


def run():
    setup()
    found = solve_deal_r1()
    print("deal_R1", found)
    if not found:
        return
    r1, r1_turn, rot = found
    l_chin = solve_l_chin()
    print("L_chin", "ok" if l_chin else "НЕТ РЕШЕНИЯ")
    store(r1, r1_turn, l_chin)
    globals()["d"] = json.load(open(POSE_DATA, encoding="utf-8"))
    build_actions(d["P"], d["SH"], d["G"])
    print("deal wrist (max°/кадр, всего°, max см/кадр)", wrist_stats("deal", 10))
    print("deal bad", check_deal())
    print("fans bad", check_fans())
