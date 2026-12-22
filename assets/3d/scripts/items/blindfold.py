"""ITEM_BLINDFOLD — шёлковая повязка на глаза, кубики 1 см (ТЗ Тима, 20.12.2026, с поправкой: надевается и
затягивается под голову каждого персонажа, на столе лежит развязанной).

Устройство. Полоса и завязки — цепочка жёстких звеньев с шарнирами (кубики не растягиваются):
  Blindfold_Main_Fabric — середина 14 см на глаза (+ Blindfold_Gold_Trim, Blindfold_Inner_Fabric);
  Blindfold_Left_Wing / Right_Wing — «щёчки» 7 см, загибаются по лицу;
  Blindfold_Left_Tie_01..13 / Right_Tie_01..13 — звенья завязки по 6 см; последнее, 14-е, — с раздвоенным
  концом (Blindfold_Left_End / Right_End);
  Blindfold_Knot — узел на затылке (виден только после затягивания).
Для каждого персонажа по размерам его головы (ширина, глубина, высота глаз — замерены в моделях) считается,
как звенья обходят голову: от края лица по боку до середины затылка; что осталось — свисает концами
(лишние звенья убираются в узел). Поэтому клипы надевания — свои у каждого персонажа (суффикс __<модель>),
посадка (узел HEAD_BLINDFOLD_SOCKET на кости M_head, масштаб 1) — в blindfold_fit.json.

Оси (Blender): x — вправо персонажа, −y — вперёд, z — вверх; Blindfold_Root — середина полосы на уровне глаз,
на плоскости лица. В покое (кадр без анимации) повязка лежит развязанной, прямой лентой — как на столе.

Точки для рук администратора: Blindfold_Grip_Center (верх середины), Blindfold_Grip_Left / Right (на 2-м звене).
Анимации: Blindfold_Idle_Table, Blindfold_PickUp; для каждого персонажа: Blindfold_Position__<m>,
Blindfold_Wrap__<m>, Blindfold_Tighten__<m>, Blindfold_Idle_Worn__<m>, Blindfold_Untie__<m> (и те же без
суффикса — для purple_suit, по умолчанию).

Живой Blender:  exec(open(r".../blindfold.py", encoding="utf-8").read(), {})
"""
import json
import math
import os

import bpy
import numpy as np

_ns = {}
exec(open(os.path.join(r"D:/Dev/painted-seven-web/assets/3d/scripts/items", "vox_common.py"),
          encoding="utf-8").read(), _ns)
rgb, mesh_part = _ns["rgb"], _ns["mesh_part"]
CELL = 0.01
REPO = _ns["REPO"]

MATS = {
    "Blindfold_Burgundy": (0.8, 0.0),
    "Blindfold_DarkRed": (0.8, 0.0),
    "Blindfold_Gold": (0.42, 0.6),
    "Blindfold_InnerFabric": (0.9, 0.0),
}
BURG = [rgb("#7a1426"), rgb("#84182c")]
DARK = rgb("#5a0d1a")
GOLD = [rgb("#c4922e"), rgb("#a87c28")]
INNER = rgb("#3e0912")

MAIN_HALF = 7          # середина: x -7..6
WING = 7               # длина щёчки, кубиков
TIE = 6                # длина звена завязки, кубиков
N_TIE = 14             # хватает обойти самую большую голову (male_base) и оставить концы
HANG = 2               # сколько звеньев свисает концами после узла

# Головы (в осях головы Blender, метры): посадка (центр глаз на плоскости лица), полуширина с причёской
# на уровне глаз, затылок (y) — из замеров моделей (см. ТЗ).
HEADS = {
    "purple_suit":       dict(socket=(0.0, -0.185, 0.23), W=0.225, back=0.26),
    "young_woman_cubes": dict(socket=(0.0, -0.13, 0.165), W=0.16, back=0.19),
    "young_woman":       dict(socket=(-0.01, -0.13, 0.165), W=0.17, back=0.19),
    "male_solid":        dict(socket=(0.0, -0.19, 0.26), W=0.255, back=0.25),
    "male_base":         dict(socket=(0.0, -0.19, 0.26), W=0.29, back=0.25),
    "man_01":            dict(socket=(0.0, -0.199, 0.195), W=0.2, back=0.22),
    "man_02":            dict(socket=(0.0, -0.205, 0.25), W=0.2, back=0.22),
    "man_03":            dict(socket=(0.0, -0.174, 0.162), W=0.2, back=0.22),
    "man_04":            dict(socket=(0.0, -0.205, 0.215), W=0.23, back=0.22),
    "man_05":            dict(socket=(0.0, -0.205, 0.125), W=0.29, back=0.22),
    "woman_01":          dict(socket=(0.0, -0.205, 0.115), W=0.29, back=0.26),
    "woman_02":          dict(socket=(0.0, -0.205, 0.18), W=0.29, back=0.26),
}
DEFAULT = "purple_suit"


def fab(x, z):
    xx = x if x >= 0 else -1 - x
    return ("Blindfold_DarkRed", DARK) if (xx // 3 + z) % 4 == 0 else ("Blindfold_Burgundy", BURG[(xx + z) % 2])


# ------------------------------------------------------------------------------- геометрия (левая сторона)
def main_cells():
    main, trim, inner = {}, {}, {}
    for x in range(0, MAIN_HALF):
        for z in range(-4, 4):
            if z in (-4, 3):
                trim[(x, -1, z)] = ("Blindfold_Gold", GOLD[0])
            else:
                main[(x, -1, z)] = fab(x, z)
            inner[(x, 0, z)] = ("Blindfold_InnerFabric", INNER)
            if x < 5 and -2 <= z <= 1:
                main[(x, -2, z)] = fab(x, z)            # мягкий объём на глазах
    return main, trim, inner


def wing_cells():
    """Щёчка: от x=0 (шарнир) до WING-1; высота сужается с 8 до 6; снаружи ткань, изнутри тёмная."""
    c = {}
    for x in range(WING):
        top = 3 if x < 3 else 2
        bot = -4 if x < 3 else -3
        for z in range(bot, top + 1):
            c[(x, -1, z)] = ("Blindfold_Gold", GOLD[0]) if z in (bot, top) else fab(x, z)
            c[(x, 0, z)] = ("Blindfold_InnerFabric", INNER)
    return c


def tie_cells(last=False):
    """Звено завязки: 6 кубиков по x, высота 4 (z -2..1) с золотом сверху и снизу, толщина 1 (y 0)."""
    c = {}
    for x in range(TIE):
        for z in range(-2, 2):
            if last and x >= TIE - 2 and z in (-1, 0):
                continue                                 # раздвоенный конец (ласточкин хвост)
            c[(x, 0, z)] = ("Blindfold_Gold", GOLD[1]) if z in (-2, 1) else fab(x, z)
    return c


def knot_cells():
    c = {}
    for x in range(-2, 2):
        for y in range(0, 3):
            for z in range(-2, 2):
                if (x in (-2, 1)) and (z in (-2, 1)):
                    continue
                c[(x, y, z)] = ("Blindfold_Gold", GOLD[0]) if y == 2 and x in (-1, 0) and z in (-1, 0) else \
                    ("Blindfold_Burgundy", BURG[(x + y + z) % 2])
    return c


def mirror(cells):
    return {(-1 - x, y, z): v for (x, y, z), v in cells.items()}


# ------------------------------------------------------------------------------- сборка
def build():
    col = _ns["collection"]("ITEM_BLINDFOLD")
    mats = {n: _ns["material"](n, *v) for n, v in MATS.items()}
    root = bpy.data.objects.new("Blindfold_Root", None)
    root.empty_display_size = 0.05
    col.objects.link(root)
    main, trim, inner = main_cells()
    both = lambda d: {**d, **mirror(d)}
    M = mesh_part("Blindfold_Main_Fabric", both(main), col, (0, 0, 0), mats)
    T = mesh_part("Blindfold_Gold_Trim", both(trim), col, (0, 0, 0), mats)
    I = mesh_part("Blindfold_Inner_Fabric", both(inner), col, (0, 0, 0), mats)
    M.parent = root
    T.parent = I.parent = M
    chains = {}
    for side, sgn in (("Left", 1), ("Right", -1)):
        wc = wing_cells()
        W = mesh_part(f"Blindfold_{side}_Wing", wc if sgn > 0 else mirror(wc), col, (0, 0, 0), mats)
        W.parent = M
        W.location = (sgn * MAIN_HALF * CELL, 0, 0)
        W["rest_loc"] = tuple(W.location)
        chain = [W]
        parent, plen = W, WING
        for i in range(1, N_TIE + 1):
            tc = tie_cells(last=(i == N_TIE))
            name = f"Blindfold_{side}_Tie_{i:02d}" if i < N_TIE else f"Blindfold_{side}_End"
            S = mesh_part(name, tc if sgn > 0 else mirror(tc), col, (0, 0, 0), mats)
            S.parent = parent
            S.location = (sgn * plen * CELL, 0 if i > 1 else -0.5 * CELL, 0)
            S["rest_loc"] = tuple(S.location)
            chain.append(S)
            parent, plen = S, TIE
        chains[side] = chain
        g = bpy.data.objects.new(f"Blindfold_Grip_{side}", None)          # точка для руки администратора
        g.empty_display_size = 0.015
        col.objects.link(g)
        g.parent = chain[2]
        g.location = (sgn * TIE / 2 * CELL, 0, 0)
    gc = bpy.data.objects.new("Blindfold_Grip_Center", None)
    gc.empty_display_size = 0.015
    col.objects.link(gc)
    gc.parent = M
    gc.location = (0, -0.01, 0.04)
    K = mesh_part("Blindfold_Knot", knot_cells(), col, (0, 0, 0), mats)
    K.parent = root
    K["rest_loc"] = (0.0, 0.0, 0.0)
    K.scale = (0.001,) * 3
    return root, dict(M=M, K=K, L=chains["Left"], R=chains["Right"])


# ------------------------------------------------------------------------------- обход головы
CONTOURS_FILE = os.path.join(REPO, "assets", "3d", "scripts", "items", "blindfold_heads.json")
# Мужские головы угловатые: по эллипсу ткань срезала углы у висков, поэтому у них звенья идут по контуру
# головы вместе с причёской на уровне повязки (выпуклая оболочка, +1,2 см наружу, замер в моделях).
# Девушкам (Тим: так выглядело хорошо) — ровный обхват по эллипсу (их в файле контуров нет).
CONTOURS = json.load(open(CONTOURS_FILE)) if os.path.exists(CONTOURS_FILE) else {}


def left_path(model):
    """Путь левой завязки по контуру: от передней части у x = край середины до затылка (x = 0), шаг 2 мм."""
    h = np.array(CONTOURS[model])
    n = len(h)
    pts = []
    for k in range(n):
        a, b = h[k], h[(k + 1) % n]
        m = max(1, int(np.linalg.norm(b - a) / 0.002))
        for t in range(m):
            pts.append(a + (b - a) * t / m)
    pts = np.array(pts)
    cy = (h[:, 1].min() + h[:, 1].max()) / 2
    # начало: передняя сторона (y < середины), x ближе всего к краю середины
    front = np.where((pts[:, 1] < cy) & (pts[:, 0] > 0))[0]
    s0 = front[np.argmin(np.abs(pts[front, 0] - MAIN_HALF * CELL))]
    # направление обхода — туда, где x растёт
    step = 1 if pts[(s0 + 5) % len(pts), 0] > pts[s0, 0] else -1
    path, k = [], s0
    for _ in range(len(pts)):
        path.append(pts[k])
        if pts[k, 1] > cy and pts[k, 0] <= 0:
            break
        k = (k + step) % len(pts)
    return np.array(path)


def wrap_pose(head, model=None):
    """Углы звеньев (левая сторона) для головы: [(yaw_rel°, pitch_rel°, scale)], позиция узла (Blender, от Root)."""
    if model in CONTOURS:
        path = left_path(model)
        D = float(path[-1][1])
    else:                                            # запасной вариант — эллипс
        sx, sy, sz = head["socket"]
        a = head["W"] + 0.012
        D = head["back"] - sy + 0.012
        b = c = D / 2
        fs = np.linspace(math.asin(min(1.0, MAIN_HALF * CELL / a)), math.pi, 600)
        path = np.stack([a * np.sin(fs), c - b * np.cos(fs)], 1)
    cur = np.array([MAIN_HALF * CELL, 0.0])        # конец середины повязки
    lengths = [WING * CELL] + [TIE * CELL] * N_TIE
    out, prev_yaw, reached, idx = [], 0.0, None, 0
    for i, L in enumerate(lengths):
        if reached is not None:
            n_after = i - reached
            if n_after == 1:
                out.append((-prev_yaw, 90.0, 1.0))          # первое свисающее: вниз из узла
            elif n_after <= HANG:
                out.append((0.0, 0.0, 1.0))
            else:
                out.append((0.0, 0.0, 0.001))               # лишнее — убрано в узел
            continue
        while idx < len(path) - 1 and np.linalg.norm(path[idx] - cur) < L:
            idx += 1
        if idx >= len(path) - 1:
            reached = i
        nxt = path[idx]
        d = nxt - cur
        yaw = math.degrees(math.atan2(d[1], d[0]))
        rel = (yaw - prev_yaw + 180.0) % 360.0 - 180.0      # без лишнего оборота
        out.append((rel, 0.0, 1.0))
        prev_yaw = prev_yaw + rel
        cur = cur + d / np.linalg.norm(d) * L               # звено жёсткое: длина L
    knot = (0.0, D - 0.004, 0.0)
    return out, knot


def free_pose(fan=1):
    """Развязанная, на столе: длинная лента лежит свободными изгибами (змейкой), концы расходятся в стороны."""
    return [(0.0, 0.0, 1.0)] + [(fan * (28 if (i // 2) % 2 else -28), 0.0, 1.0) for i in range(N_TIE)]


def hang_pose():
    """В руке перед лицом: щёчки прямые, завязки свисают вниз."""
    return [(0.0, 0.0, 1.0), (0.0, 70.0, 1.0)] + [(0.0, 8.0, 1.0)] * (N_TIE - 1)


def loose_wrap(pose):
    """Обхватили, но не затянули: последние звенья ещё разведены, концы не опущены."""
    out = []
    for i, (yw, pt, s) in enumerate(pose):
        out.append((yw * (0.85 if i > 2 else 1.0), 0.0, 1.0))
    return out


# ------------------------------------------------------------------------------- анимации
def animate(root, P, heads=HEADS):
    g = _ns["anim_tools"]()
    S, anim = g["S"], g["anim"]
    M, K, L, R = P["M"], P["K"], P["L"], P["R"]

    def chain_keys(frames):
        """frames: [(кадр, pose)] → ключи для звеньев L и R (зеркально)."""
        spec = {}
        for side, ch, sgn in (("L", L, 1), ("R", R, -1)):
            for i, ob in enumerate(ch):
                spec[ob] = [(fr, dict(rot=(0, sgn * pose[i][1], sgn * pose[i][0]), scale=(pose[i][2],) * 3))
                            for fr, pose in frames]
        return spec

    table = dict(loc=(0, -0.30, -0.42), rot=(-90, 0, 0))       # на столе: лежит плашмя перед персонажем
    hand = dict(loc=(0, -0.14, 0.0), rot=(0, 0, 0))            # в руке перед лицом
    on = dict(loc=(0, 0, 0), rot=(0, 0, 0))
    kh = dict(loc=(0, 0, 0), scale=(0.001,) * 3)
    anim("Blindfold_Idle_Table", {M: [(1, table), (S(2.0), table)], K: [(1, kh), (S(2.0), kh)],
                                  **chain_keys([(1, free_pose(1)), (S(1.0), free_pose(1.3)), (S(2.0), free_pose(1))])})
    anim("Blindfold_PickUp", {M: [(1, table), (S(0.5), dict(loc=(0, -0.24, -0.2), rot=(-40, 0, 0))), (S(1.2), hand)],
                              K: [(1, kh), (S(1.2), kh)],
                              **chain_keys([(1, free_pose(1)), (S(0.6), free_pose(0.5)), (S(1.2), hang_pose())])})
    fit = {}
    for model, head in heads.items():
        worn, knot = wrap_pose(head, model)
        loose = loose_wrap(worn)
        face = [worn[0]] + hang_pose()[1:]
        kon = dict(loc=knot, scale=(1, 1, 1))
        kpre = dict(loc=(knot[0], knot[1] + 0.01, knot[2]), scale=(0.001,) * 3)
        names = [model] + ([""] if model == DEFAULT else [])
        for suf in names:
            sfx = f"__{suf}" if suf else ""
            anim(f"Blindfold_Position{sfx}", {M: [(1, hand), (S(0.8), on)], K: [(1, kpre), (S(0.8), kpre)],
                                              **chain_keys([(1, hang_pose()), (S(0.8), face)])})
            mid = [worn[i] if i <= 3 else face[i] for i in range(len(worn))]
            anim(f"Blindfold_Wrap{sfx}", {M: [(1, on), (S(1.4), on)], K: [(1, kpre), (S(1.4), kpre)],
                                          **chain_keys([(1, face), (S(0.7), [(*mid[i][:2], 1.0) for i in range(len(mid))]),
                                                        (S(1.4), loose)])})
            anim(f"Blindfold_Tighten{sfx}", {M: [(1, on), (S(0.3), dict(loc=(0, 0.003, 0), rot=(0, 0, 0))), (S(0.9), on)],
                                             K: [(1, kpre), (S(0.35), kpre), (S(0.55), dict(loc=knot, scale=(1.25,) * 3)),
                                                 (S(0.9), kon)],
                                             **chain_keys([(1, loose), (S(0.35), worn), (S(0.9), worn)])})
            sway = lambda k: [(p[0], p[1] + (k if i >= len(worn) - HANG else 0), p[2]) for i, p in enumerate(worn)]
            anim(f"Blindfold_Idle_Worn{sfx}", {M: [(1, on), (S(2.0), on)], K: [(1, kon), (S(2.0), kon)],
                                               **chain_keys([(1, worn), (S(0.7), sway(6)), (S(1.4), sway(-4)), (S(2.0), worn)])})
            anim(f"Blindfold_Untie{sfx}", {M: [(1, on), (S(0.9), on), (S(1.4), hand), (S(2.0), table)],
                                           K: [(1, kon), (S(0.3), dict(loc=knot, scale=(1.15,) * 3)), (S(0.5), kpre), (S(2.0), kpre)],
                                           **chain_keys([(1, worn), (S(0.4), loose), (S(0.9), hang_pose()),
                                                         (S(1.4), hang_pose()), (S(2.0), free_pose(1))])})
        # посадка: Blender головы (x, y, z) → glTF (x, z, −y)
        sx, sy, sz = head["socket"]
        fit[model] = {"parent": "M_head", "position": [sx, sz, -sy], "rotation": [0, 0, 0], "scale": [1, 1, 1],
                      "clips": f"__{model}"}
    return fit


def rest(P):
    for ob in [P["M"]] + P["L"] + P["R"]:
        ob.rotation_euler = (0, 0, 0)
        ob.scale = (1, 1, 1)
        if "rest_loc" in ob:
            ob.location = ob["rest_loc"]
    P["K"].scale = (0.001,) * 3


def write_fit(fit):
    data = {"socket": "HEAD_BLINDFOLD_SOCKET",
            "notes": "Одна модель blindfold.glb на всех, масштаб 1 (кубики не растягиваются). Пустышка HEAD_BLINDFOLD_SOCKET "
                     "— дочерняя M_head с position/rotation(рад) (glTF, метры модели); в неё — Blindfold_Root. Клипы надевания "
                     "свои у каждого персонажа: имя + clips (Blindfold_Position__purple_suit …); без суффикса — purple_suit. "
                     "Порядок: Idle_Table → PickUp → Position → Wrap → Tighten → Idle_Worn (петля) … Untie. "
                     "Своих очков персонажа на время повязки не показывать.",
            "default": fit[DEFAULT], "characters": fit}
    for p in (os.path.join(REPO, "public", "models", "items", "blindfold_fit.json"),
              os.path.join(REPO, "assets", "3d", "export", "items", "blindfold_fit.json")):
        json.dump(data, open(p, "w", encoding="utf-8"), ensure_ascii=False, indent=1)


ROOT, PARTS = build()
objs = [ROOT] + list(ROOT.children_recursive)
tris = sum(len(p.vertices) - 2 for o in objs if o.type == "MESH" for p in o.data.polygons)
print("blindfold ok, треугольников", tris)
