"""Подбор анимаций «бросок свободной рукой» (throwfree_l / throwfree_r) — запускать в Blender.

Результат уже лежит в pose_data.json → G.throwfree, и pose_tools.build_actions собирает клипы из него.
Этот скрипт нужен, только если позы thigh / L_thigh (или сама модель) поменялись и ключи надо подобрать
заново. Тогда ключи пишутся в рабочий файл throwfree_keys.json рядом, а в конце store() кладёт их в
pose_data.json.

    exec(open(r"D:/Dev/painted-seven-web/assets/3d/scripts/characters/fit_throwfree.py", encoding="utf-8").read(), ns)
    ns["setup"]()          # модель, позы, черновые ключи (или продолжить с throwfree_keys.json)

Что делает клип (40 кадров при 24 к/с):
  0 поза → 8 свободная рука дотянулась до верха веера → 11 взяла карту → 15 вытянула → 20 замах →
  25 бросок (карта вылетает ~24-й кадр = 1.0 с, THROW_RELEASE в character.ts) → 28 → 40 снова поза.
  throwfree_l — карты в правой (поза thigh), правая подносит веер к груди, бросает левая.
  throwfree_r — карты в левой (поза L_thigh), веер остаётся на месте, бросает правая.

Методика (как она была применена; каждый шаг — короткий вызов, ключи сохраняются после каждого):
  1. Опорные позы (PK) подобраны перебором плеча/локтя к цели кисти с поворотом ладони best_turn()
     и проверкой касаний тела, стола и другой руки (LIMIT, как во всём pose_tools). Важно:
     * руки у модели короткие (~42 см), сойтись ладонями в середине груди они не могут — поэтому
       держащая рука подносит веер к груди, а свободная берёт карту пальцами за его верх;
     * fit_left() зеркалит через правую руку и не годится для движений поперёк тела — для них
       place_near() ниже (без зеркала, вторая рука остаётся в своей позе);
     * левая сторона пиджака (двубортный запах) мешает левой руке заходить к середине: для карт
       в левой веер остаётся на месте, а правая тянется к нему через грудь.
  2. pick_keys(): черновые ключи из опорных поз и готовых поз броска (G.throw: up / dn / mid_*).
  3. Путь кисти — плавная дуга, а не латки: точки пути ставит place_near() — из чистых вариантов
     берётся ближайший ПО УГЛАМ к соседним ключам (иначе Blender между разными «ветками» углов
     Эйлера крутит руку длинным путём и она дёргается). Для старта: подъём у корпуса (кадр 3–4),
     затем вперёд к вееру (кадр 6); для возврата: назад над бортиком (32), вниз у корпуса (36–37).
  4. Оставшиеся касания: сначала tune_key() — сдвинуть саму точку пути (шаг 5–15°), и только если
     не помогло — repair_one() мелким шагом (span=10, step=5). Крупные поправки (20°) дают рывки.
  5. Проверка: bad_frames(t) пусто на КАЖДОМ кадре (step=1); smoothness(): пик скорости кисти —
     в момент броска (≈3.4–3.7 м/с, как у throw_l/throw_r), без рывков назад, кроме замаха.
  6. store() → pose_data.json; затем pose_tools: from_saved() / export(); затем в репозитории
     cp export/.../male_base.glb public/models/characters/ && node scripts/optimize-models.mjs <файл>.
"""
import bpy, json, math, itertools, time, os
import heapq

PT = r"D:/Dev/painted-seven-web/assets/3d/scripts/characters/pose_tools.py"
POSE_DATA = r"D:/Dev/painted-seven-web/assets/3d/scripts/characters/pose_data.json"
KEYS_JSON = r"D:/Dev/painted-seven-web/assets/3d/scripts/characters/throwfree_keys.json"
FRAMES = 40

# Решённые позы (найдены перебором с проверкой касаний; см. лог сессии аниматора).
PK = {
    # Карты в правой (поза thigh), бросает левая: правая подносит веер к груди, левая тянется к его верху.
    "L": {"present": {"upper": [-80, -30, 30], "fore": 0, "T": -30, "hx": -30},
          "reach": {"upper": [-55, -35, -30], "fore": -80, "T": -45, "hx": -30},
          "pull": {"upper": [-70, -30, -15], "fore": -80, "T": 75, "hx": 30}},
    # Карты в левой (поза L_thigh), бросает правая: веер остаётся на месте, правая тянется к нему через грудь.
    "R": {"present": None,
          "reach": {"upper": [-90, -15, 45], "fore": 0, "T": -15, "hx": 30},
          "pull": {"upper": [-70, 30, 15], "fore": -80, "T": -75, "hx": 30}},
}


def armk(side, a):
    return arm(side, a, a["T"], a["hx"])


def pick_keys(thrower):
    base = keys_of(d["P"]["thigh" if thrower == "L" else "L_thigh"])
    hold = "R" if thrower == "L" else "L"
    tb = base["M_torso"][0]
    pk = PK[thrower]
    TH = d["G"]["throw"]
    pres = base | {"M_torso": (4, 0, 0)} | ((armk(hold, pk["present"]) | fing(hold, 45, 30)) if pk["present"] else {})
    reach = pres | armk(thrower, pk["reach"]) | fing(thrower, 10, 5)      # потянулась, пальцы раскрыты
    pinch = reach | fing(thrower, 50, 30)                                 # взяла карту
    pull = pres | armk(thrower, pk["pull"]) | fing(thrower, 50, 30)       # вытянула из веера
    up = base | {"M_torso": (tb - 2, 0, 0)} | armk(thrower, TH[f"{thrower}_up"]) | fing(thrower, 50, 30)   # замах
    dn = base | {"M_torso": (tb + 5, 0, 0)} | armk(thrower, TH[f"{thrower}_dn"]) | fing(thrower, 15, 10)   # бросок
    keys = {0: base, 8: reach, 11: pinch, 15: pull, 20: up, 25: dn, 28: dn, 40: base}
    for name, f, fingers in (("mid_swing", 23, (30, 20)), ("mid_out", 33, (20, 10))):
        m = TH.get(f"{thrower}_{name}")
        if m:
            keys[f] = base | {"M_torso": (tb + (1 if name == "mid_swing" else 2), 0, 0)} | armk(thrower, m) | fing(thrower, *fingers)
    return keys


def setup():
    """Собрать модель и позы (pose_tools), взять ключи: рабочий файл → G.throwfree → черновые."""
    exec(open(PT, encoding="utf-8").read(), globals())
    globals()["DATA"] = POSE_DATA
    globals()["objects"] = prepare()
    globals()["d"] = json.load(open(POSE_DATA, encoding="utf-8"))
    build_actions(d["P"], d["SH"], d["G"])
    if os.path.exists(KEYS_JSON):
        raw = json.load(open(KEYS_JSON, encoding="utf-8"))
    else:
        raw = d["G"].get("throwfree")
    if raw:
        globals()["KEYS"] = {t: {int(f): {j: tuple(v) for j, v in k.items()} for f, k in raw[t].items()} for t in raw}
    else:
        globals()["KEYS"] = {t: pick_keys(t) for t in "LR"}
    save()
    for t in "LR":
        make("throwfree_" + t.lower(), KEYS[t], FRAMES)


def store():
    """Записать готовые ключи в pose_data.json → G.throwfree (формат файла сохраняется: indent=1)."""
    data = json.load(open(POSE_DATA, encoding="utf-8"))
    data["G"]["throwfree"] = {t: {str(f): {j: [round(float(c), 2) for c in v] for j, v in sorted(KEYS[t][f].items())}
                                  for f in sorted(KEYS[t])} for t in "LR"}
    open(POSE_DATA, "w", encoding="utf-8").write(json.dumps(data, indent=1, ensure_ascii=False))


def place_near(side, tg, base_keys, toward, ref, top=60, maxerr=0.07):
    """Поза руки side с кистью у точки tg (ладонь к toward), без касаний; из подходящих — ближайшая по углам
    к ref = (upper [x, y, z], fore). base_keys — поза остального тела (ключ кадра)."""
    sc = scene()
    sgn = 1 if side == "L" else -1
    for j, (x, y, z) in base_keys.items():
        sc.objects[j].rotation_euler = (math.radians(x), math.radians(y), math.radians(z))
    bpy.context.view_layer.update()
    h = sc.objects[f"M_hand_{side}"]

    def ev(ux, uy, uz, fx):
        pose({f"M_upperarm_{side}": (ux, uy * sgn, uz * sgn)})
        turn(side, fx, 0, 0)
        q = h.matrix_world.translation
        return abs(q.x - tg[0]) + abs(q.y - tg[1]) + abs(q.z - tg[2])
    cands = [(ev(ux, uy, uz, fx), ux, uy, uz, fx) for ux in range(-180, 61, 15) for uy in range(-90, 91, 15)
             for uz in range(-135, 151, 15) for fx in range(-150, 1, 15)]
    pool = []
    for c in heapq.nsmallest(top, cands):
        if c[0] > maxerr:
            break
        up = [c[1], c[2] * sgn, c[3] * sgn]
        pool.append((sum(abs(up[i] - ref[0][i]) for i in range(3)) + abs(c[4] - ref[1]), c, up))
    for dist, c, up in sorted(pool):
        ev(*c[1:])
        tt = best_turn(side, c[4], toward)
        if not tt:
            continue
        turn(side, c[4], *tt)
        if max(body_pen(side), table_pen(side), arms_pen()) <= LIMIT:
            return {"err": round(c[0], 3), "upper": up, "fore": c[4], "T": tt[0], "hx": tt[1],
                    "hand": [round(v, 3) for v in h.matrix_world.translation], "dist": dist}
    return None


def save():
    json.dump({t: {str(f): {j: list(v) for j, v in k.items()} for f, k in KEYS[t].items()} for t in KEYS},
              open(KEYS_JSON, "w", encoding="utf-8"))


def bad_frames(t, step=1):
    name = "throwfree_" + t.lower()
    make(name, KEYS[t], FRAMES)
    out = []
    for f in range(0, FRAMES + 1, step):
        play(name, f)
        b, tb, a = max(body_pen("L"), body_pen("R")), max(table_pen("L"), table_pen("R")), arms_pen()
        if max(b, tb, a) > LIMIT:
            out.append((f, round(b, 3), round(tb, 3), round(a, 3)))
    return out


def cur_rot(j):
    return tuple(round(math.degrees(v), 2) for v in scene().objects[j].rotation_euler)


def repair_one(t, span=40, step=20):
    """Починить худший кадр одной рукой (той, что задевает сильнее). Ключ — ближайшая чистая поза."""
    name = "throwfree_" + t.lower()
    bad = bad_frames(t)
    if not bad:
        return "clean"
    f = max(bad, key=lambda b: max(b[1:]))[0]
    play(name, f)
    s = max("LR", key=lambda s: max(body_pen(s), table_pen(s)))
    snap = {j: cur_rot(j) for j in JOINTS}
    u, fo = snap[f"M_upperarm_{s}"], snap[f"M_forearm_{s}"]
    o = scene().objects[f"M_forearm_{s}"]
    rng = range(-span, span + 1, step)
    best = None
    for du in itertools.product(rng, rng, rng):
        for dfx in (-30, 0, 30):
            pose({f"M_upperarm_{s}": (u[0] + du[0], u[1] + du[1], u[2] + du[2])})
            o.rotation_euler = (math.radians(fo[0] + dfx), math.radians(fo[1]), math.radians(fo[2]))
            bpy.context.view_layer.update()
            if max(body_pen(s), table_pen(s), arms_pen()) <= LIMIT:
                cost = sum(map(abs, du)) + abs(dfx)
                if best is None or cost < best[0]:
                    best = (cost, (u[0] + du[0], u[1] + du[1], u[2] + du[2]), (fo[0] + dfx, fo[1], fo[2]))
    if not best:
        return f"cannot {f} {s}"
    k = dict(snap)
    k[f"M_upperarm_{s}"], k[f"M_forearm_{s}"] = best[1], best[2]
    KEYS[t][f] = k
    save()
    return f"fixed {f} {s} cost {best[0]}"


MAIN = {0, 8, 11, 15, 20, 23, 25, 28, 33, 40}


def score(t):
    s = smoothness(t, t)
    return s["reversals"] * 2 + s["max_speed"]


def relax(t, budget=38):
    """Сгладить путь: вспомогательные ключи убрать или подтянуть к среднему соседей, если клип остаётся чистым."""
    t0 = time.time()
    log = []
    base_score = score(t)
    for f in sorted(k for k in KEYS[t] if k not in MAIN):
        if time.time() - t0 > budget:
            break
        frames = sorted(KEYS[t])
        i = frames.index(f)
        prev, nxt = KEYS[t][frames[i - 1]], KEYS[t][frames[i + 1]]
        old = KEYS[t][f]
        tries = [None]   # None — убрать ключ совсем
        avg = {j: tuple((prev[j][c] + nxt[j][c]) / 2 for c in range(3)) for j in old if j in prev and j in nxt}
        tries.append({j: tuple(0.5 * old[j][c] + 0.5 * avg[j][c] for c in range(3)) if j in avg else old[j] for j in old})
        for cand in tries:
            if cand is None:
                del KEYS[t][f]
            else:
                KEYS[t][f] = cand
            if not bad_frames(t):
                sc = score(t)
                if sc < base_score - 0.05:
                    base_score = sc
                    log.append((f, "del" if cand is None else "avg", round(sc, 2)))
                    save()
                    break
            KEYS[t][f] = old
    make("throwfree_" + t.lower(), KEYS[t], FRAMES)
    return log, round(base_score, 2)


def window_bad(t, lo, hi):
    name = "throwfree_" + t.lower()
    make(name, KEYS[t], FRAMES)
    worst = 0
    for f in range(max(0, lo), min(FRAMES, hi) + 1):
        play(name, f)
        worst = max(worst, body_pen("L"), body_pen("R"), table_pen("L"), table_pen("R"), arms_pen())
    return worst


def tune_key(t, f, side, d=15, budget=38):
    """Сдвинуть саму опорную точку пути (плечо и локоть руки side в кадре f), чтобы отрезки до неё и после
    стали чистыми. Ключ-латки не добавляются — путь остаётся плавной дугой."""
    t0 = time.time()
    frames = sorted(KEYS[t])
    i = frames.index(f)
    lo, hi = frames[i - 1], frames[i + 1]
    old = KEYS[t][f]
    u, fo = old[f"M_upperarm_{side}"], old[f"M_forearm_{side}"]
    best = (window_bad(t, lo, hi), 0, old)
    for du in itertools.product((-d, 0, d), (-d, 0, d), (-d, 0, d)):
        for dfx in (-d, 0, d):
            if time.time() - t0 > budget:
                break
            cost = sum(map(abs, du)) + abs(dfx)
            if cost == 0:
                continue
            k = dict(old)
            k[f"M_upperarm_{side}"] = (u[0] + du[0], u[1] + du[1], u[2] + du[2])
            k[f"M_forearm_{side}"] = (fo[0] + dfx, fo[1], fo[2])
            KEYS[t][f] = k
            w = window_bad(t, lo, hi)
            if (w <= LIMIT and (best[0] > LIMIT or cost < best[1])) or (best[0] > LIMIT and w < best[0]):
                best = (w, cost, k)
    KEYS[t][f] = best[2]
    save()
    make("throwfree_" + t.lower(), KEYS[t], FRAMES)
    return round(best[0], 3), best[1]


def smoothness(t, side):
    name = "throwfree_" + t.lower()
    pts = []
    for f in range(FRAMES + 1):
        play(name, f)
        pts.append(scene().objects[f"M_hand_{side}"].matrix_world.translation.copy())
    v = [(pts[i + 1] - pts[i]).length * 24 for i in range(FRAMES)]
    rev = sum(1 for i in range(1, FRAMES) if (pts[i] - pts[i - 1]).dot(pts[i + 1] - pts[i]) < 0
              and (pts[i] - pts[i - 1]).length > 0.004 and (pts[i + 1] - pts[i]).length > 0.004)
    return {"max_speed": round(max(v), 2), "at": v.index(max(v)), "reversals": rev, "z": [round(p.z, 2) for p in pts[::4]]}
