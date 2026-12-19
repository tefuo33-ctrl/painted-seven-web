# Предметы: подвижные части с шарнирами, анимации (Actions → NLA-дорожки по именам ТЗ), сохранение и GLB.
# Источник — кубики 0,5 см из items_voxelize.py (items_zip/vox_<id>.npz). Живой Blender:
#   exec(open(r"D:/Dev/p7-source/blender/items_parts.py", encoding="utf-8").read(), {})
import bpy, numpy as np, os, sys, math
from mathutils import Matrix
sys.path.insert(0, r"D:/Dev/p7-source/blender")
import importlib, voxel_tools as VT
importlib.reload(VT)

Z = "D:/Dev/p7-source/items_zip/"
CELL = 0.005
FPS = 30
REPO = r"D:/Dev/painted-seven-web"
GLB_DIR = os.path.join(REPO, "public", "models", "items")
EXP_DIR = os.path.join(REPO, "assets", "3d", "export", "items")
BLEND = os.path.join(REPO, "assets", "3d", "blend", "items", "items.blend")


def load(n):
    d = np.load(Z + f"vox_{n}.npz")
    return d["u"], d["c"]


def comp_masks(n, u):
    lab = np.load(Z + f"lab_{n}.npy")
    order = np.argsort(-np.bincount(lab))
    return [lab == k for k in order]


def coll(name):
    sc = bpy.context.scene
    c = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if c.name not in sc.collection.children:
        sc.collection.children.link(c)
    for o in list(c.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    return c


def empty(name, col, loc=(0, 0, 0), parent=None, size=0.03):
    e = bpy.data.objects.new(name, None)
    e.empty_display_size = size
    col.objects.link(e)
    e.parent = parent
    e.location = loc
    return e


def part(name, u, c, pivot, root, col):
    """Меш части; начало координат — в шарнире pivot (в кубиках, в системе предмета)."""
    ob, nf = VT.build(name, u, c, CELL, (0, 0, 0), col.name)
    for cl in list(ob.users_collection):
        if cl != col:
            cl.objects.unlink(ob)
    p = np.array(pivot, float) * CELL
    ob.data.transform(Matrix.Translation((-p[0], -p[1], -p[2])))
    ob.parent = root
    ob.location = tuple(p)
    ob["rest_loc"] = tuple(p)
    return ob


def key(ob, frame, loc=None, rot=None, scale=None):
    """Ключ: loc — сдвиг от покоя (м), rot — градусы XYZ, scale — множитель."""
    base = ob.get("rest_loc", (0, 0, 0))
    if loc is not None:
        ob.location = tuple(base[i] + loc[i] for i in range(3))
        ob.keyframe_insert("location", frame=frame)
    if rot is not None:
        ob.rotation_euler = tuple(math.radians(r) for r in rot)
        ob.keyframe_insert("rotation_euler", frame=frame)
    if scale is not None:
        ob.scale = (scale,) * 3 if isinstance(scale, (int, float)) else scale
        ob.keyframe_insert("scale", frame=frame)


def push(ob, track):
    """Текущее действие объекта → NLA-дорожка track (одно имя у всех частей = одна анимация в glTF)."""
    ad = ob.animation_data
    act = ad.action
    act.name = f"{track}__{ob.name}"
    t = ad.nla_tracks.new()
    t.name = track
    s = t.strips.new(track, int(act.frame_range[0]), act)
    s.name = track
    ad.action = None
    base = ob.get("rest_loc", (0, 0, 0))
    ob.location = base
    ob.rotation_euler = (0, 0, 0)
    ob.scale = (1, 1, 1)


def anim(track, spec):
    """spec: {объект: [(кадр, dict(loc=…, rot=…, scale=…)), …]}"""
    for ob, keys in spec.items():
        if ob.animation_data is None:
            ob.animation_data_create()
        for f, kw in keys:
            key(ob, f, **kw)
        push(ob, track)


S = lambda sec: int(round(sec * FPS)) + 1     # секунды → кадр


# ------------------------------------------------------------------------------------------------
def chess_knight():
    col = coll("ITEM_CHESS_KNIGHT"); u, c = load("chess_knight")
    root = empty("ChessKnight_Root", col, size=0.06)
    ped = u[:, 2] < 22
    head = (u[:, 2] >= 40)
    body = ~ped & ~head
    P = part("ChessKnight_Pedestal", u[ped], c[ped], (0, 0, 0), root, col)
    B = part("ChessKnight_Body", u[body], c[body], (0, 0, 22), root, col)
    H = part("ChessKnight_Head", u[head], c[head], (0, 0, 40), root, col)
    # 3 прыжка: вся фигура (подставка остаётся) — подскок с поворотом, голова кивает; в конце — на месте
    kb, kh = [(1, dict(loc=(0, 0, 0), rot=(0, 0, 0)))], [(1, dict(loc=(0, 0, 0), rot=(0, 0, 0)))]
    for i in range(3):
        t0 = 0.3 + i * 0.8
        kb += [(S(t0), dict(loc=(0, 0, 0), rot=(0, 0, 0))), (S(t0 + 0.2), dict(loc=(0, 0, 0.012), rot=(0, 0, 0))),
               (S(t0 + 0.4), dict(loc=(0, 0, 0.09), rot=(0, 8 if i % 2 else -8, 30 * (i + 1)))),
               (S(t0 + 0.65), dict(loc=(0, 0, 0), rot=(0, 0, 30 * (i + 1))))]
        kh += [(S(t0 + 0.2), dict(loc=(0, 0, 0), rot=(0, 0, 0))), (S(t0 + 0.4), dict(loc=(0, 0, 0), rot=(0, -18, 0))),
               (S(t0 + 0.65), dict(loc=(0, 0, 0), rot=(0, 10, 0)))]
    kb += [(S(3.0), dict(loc=(0, 0, 0), rot=(0, 0, 0)))]
    kh += [(S(3.0), dict(loc=(0, 0, 0), rot=(0, 0, 0)))]
    # голова — дочерняя тела: поворачивается вместе с ним
    H.parent = B
    H.location = (0, 0, (40 - 22) * CELL)
    H["rest_loc"] = tuple(H.location)
    anim("ChessKnight_Jump", {B: kb, H: kh})
    return root


def envelope():
    col = coll("ITEM_ENVELOPE"); u, c = load("envelope")
    root = empty("Envelope_Root", col, size=0.06)
    top = u[:, 2].max()
    zs = 29
    line = zs + (top - zs) * np.abs(u[:, 0] + 0.5) / 31.0
    flap = (u[:, 1] <= -2) & (u[:, 2] >= line)
    body = ~flap
    B = part("Envelope_Body", u[body], c[body], (0, 0, 0), root, col)
    F = part("Envelope_Flap", u[flap], c[flap], (0, -2, top + 1), B, col)
    F.location = (0, -2 * CELL, (top + 1) * CELL)
    F["rest_loc"] = tuple(F.location)
    anim("Envelope_Open", {F: [(1, dict(rot=(0, 0, 0))), (S(0.4), dict(rot=(0, 0, 0))), (S(1.4), dict(rot=(-170, 0, 0))),
                                (S(2.0), dict(rot=(-165, 0, 0)))]})
    anim("Envelope_Reveal", {F: [(1, dict(rot=(0, 0, 0))), (S(0.8), dict(rot=(-170, 0, 0))), (S(2.5), dict(rot=(-170, 0, 0)))],
                             B: [(1, dict(loc=(0, 0, 0), rot=(0, 0, 0))), (S(0.8), dict(loc=(0, 0, 0), rot=(0, 0, 0))),
                                 (S(1.6), dict(loc=(0, 0, 0.03), rot=(25, 0, 0))), (S(2.5), dict(loc=(0, 0, 0), rot=(0, 0, 0)))]})
    return root


def whiskey():
    col = coll("ITEM_WHISKEY"); u, c = load("whiskey")
    root = empty("Whiskey_Root", col, size=0.06)
    bottle, gR, gL = comp_masks("whiskey", u)[:3]
    cork = bottle & (u[:, 2] >= 64)
    body = bottle & ~cork
    cx, cy = int(np.median(u[body, 0])), int(np.median(u[body, 1]))
    B = part("Whiskey_Bottle", u[body], c[body], (cx, cy, 0), root, col)
    K = part("Whiskey_Cork", u[cork], c[cork], (cx, cy, 64), root, col)
    G1 = part("Whiskey_Glass_1", u[gL], c[gL], (int(np.median(u[gL, 0])), int(np.median(u[gL, 1])), 0), root, col)
    G2 = part("Whiskey_Glass_2", u[gR], c[gR], (int(np.median(u[gR, 0])), int(np.median(u[gR, 1])), 0), root, col)
    g1 = np.array(G1["rest_loc"]); g2 = np.array(G2["rest_loc"]); b = np.array(B["rest_loc"])
    d1 = g1 - b; d2 = g2 - b
    a1 = math.degrees(math.atan2(d1[1], d1[0])); a2 = math.degrees(math.atan2(d2[1], d2[0]))
    anim("Whiskey_Pour", {
        K: [(1, dict(loc=(0, 0, 0), rot=(0, 0, 0))), (S(0.3), dict(loc=(0, 0, 0), rot=(0, 0, 0))),
            (S(0.8), dict(loc=(0, 0, 0.06), rot=(0, 0, 90))), (S(1.1), dict(loc=(-0.12, 0.05, -64 * CELL), rot=(0, 0, 90))),
            (S(3.4), dict(loc=(-0.12, 0.05, -64 * CELL), rot=(0, 0, 90))), (S(3.8), dict(loc=(0, 0, 0.06), rot=(0, 0, 0))),
            (S(4.0), dict(loc=(0, 0, 0), rot=(0, 0, 0)))],
        B: [(1, dict(loc=(0, 0, 0), rot=(0, 0, 0))), (S(1.1), dict(loc=(0, 0, 0), rot=(0, 0, 0))),
            (S(1.5), dict(loc=(d1[0] * 0.35, d1[1] * 0.35, 0.10), rot=(0, 0, 0))),
            (S(1.9), dict(loc=(d1[0] * 0.35, d1[1] * 0.35, 0.10), rot=(-60 * math.sin(math.radians(a1)), 60 * math.cos(math.radians(a1)), 0))),
            (S(2.3), dict(loc=(0, 0, 0.10), rot=(0, 0, 0))),
            (S(2.7), dict(loc=(d2[0] * 0.35, d2[1] * 0.35, 0.10), rot=(-60 * math.sin(math.radians(a2)), 60 * math.cos(math.radians(a2)), 0))),
            (S(3.1), dict(loc=(0, 0, 0), rot=(0, 0, 0))), (S(4.0), dict(loc=(0, 0, 0), rot=(0, 0, 0)))],
        G1: [(1, dict(loc=(0, 0, 0))), (S(3.2), dict(loc=(0, 0, 0))), (S(3.55), dict(loc=(0.03, 0, 0.04))),
             (S(3.75), dict(loc=(0.02, 0, 0.03))), (S(4.0), dict(loc=(0, 0, 0)))],
        G2: [(1, dict(loc=(0, 0, 0))), (S(3.2), dict(loc=(0, 0, 0))), (S(3.55), dict(loc=(-0.03, 0, 0.04))),
             (S(3.75), dict(loc=(-0.02, 0, 0.03))), (S(4.0), dict(loc=(0, 0, 0)))],
    })
    return root


def cigar():
    col = coll("ITEM_CIGAR"); u, c = load("cigar")
    root = empty("Cigar_Root", col, size=0.06)
    lighter, cig = comp_masks("cigar", u)[:2]
    smoke = lighter & (u[:, 2] >= 42)
    lid = lighter & ~smoke & ((u[:, 2] >= 26) | (u[:, 1] > 10))
    body = lighter & ~smoke & ~lid
    lx = int(np.median(u[body, 0]))
    C = part("Cigar_Cigar", u[cig], c[cig], (int(np.median(u[cig, 0])), int(np.median(u[cig, 1])), 0), root, col)
    L = part("Cigar_Lighter", u[body], c[body], (lx, int(np.median(u[body, 1])), 0), root, col)
    Ld = part("Cigar_LighterLid", u[lid], c[lid], (lx, 10, 26), root, col)
    Sm = part("Cigar_Smoke", u[smoke], c[smoke], (lx, int(np.median(u[smoke, 1])), 42), root, col)
    anim("Cigar_Use", {
        C: [(1, dict(loc=(0, 0, 0), rot=(0, 0, 0))), (S(0.2), dict(loc=(0, 0, 0), rot=(0, 0, 0))),
            (S(1.0), dict(loc=(0.03, -0.02, 0.16), rot=(0, -20, 0))), (S(2.6), dict(loc=(0.03, -0.02, 0.16), rot=(0, -20, 0))),
            (S(3.4), dict(loc=(0, 0, 0), rot=(0, 0, 0))), (S(4.0), dict(loc=(0, 0, 0), rot=(0, 0, 0)))],
        Ld: [(1, dict(rot=(0, 0, 0))), (S(0.6), dict(rot=(0, 0, 0))), (S(1.0), dict(rot=(100, 0, 0))),
             (S(2.6), dict(rot=(100, 0, 0))), (S(3.0), dict(rot=(0, 0, 0))), (S(4.0), dict(rot=(0, 0, 0)))],
        Sm: [(1, dict(loc=(0, 0, 0), scale=0.01)), (S(1.0), dict(loc=(0, 0, 0), scale=0.01)), (S(1.5), dict(loc=(0, 0, 0), scale=1.0)),
             (S(3.0), dict(loc=(0, 0, 0.08), scale=0.8)), (S(3.8), dict(loc=(0, 0, 0.14), scale=0.01)),
             (S(4.0), dict(loc=(0, 0, 0), scale=0.01))],
    })
    return root


def monocle():
    col = coll("ITEM_MONOCLE"); u, c = load("monocle")
    root = empty("Monocle_Root", col, size=0.06)
    ring = u[:, 2] >= 3
    base = ~ring
    Bs = part("Monocle_Chain", u[base], c[base], (0, 0, 0), root, col)
    R = part("Monocle_Lens", u[ring], c[ring], (0, 0, 3), root, col)
    anim("Monocle_Inspect", {R: [(1, dict(loc=(0, 0, 0), rot=(0, 0, 0))), (S(0.6), dict(loc=(0, -0.04, 0.10), rot=(-15, 0, 0))),
                                 (S(1.5), dict(loc=(0, -0.06, 0.12), rot=(-20, 0, 12))),
                                 (S(2.3), dict(loc=(0, -0.06, 0.12), rot=(-20, 0, -12))),
                                 (S(3.0), dict(loc=(0, 0, 0), rot=(0, 0, 0)))]})
    return root


def pink_glasses():
    col = coll("ITEM_PINK_GLASSES"); u, c = load("pink_glasses")
    root = empty("PinkGlasses_Root", col, size=0.06)
    front = u[:, 1] <= 4
    armL = ~front & (u[:, 0] < 0)
    armR = ~front & (u[:, 0] >= 0)
    F = part("PinkGlasses_Frame", u[front], c[front], (0, 0, 0), root, col)
    AL = part("PinkGlasses_ArmL", u[armL], c[armL], (-30, 4, 16), F, col)
    AR = part("PinkGlasses_ArmR", u[armR], c[armR], (28, 4, 16), F, col)
    for a, pv in ((AL, (-30, 4, 16)), (AR, (28, 4, 16))):
        a.location = tuple(np.array(pv) * CELL); a["rest_loc"] = tuple(a.location)
    anim("PinkGlasses_Inspect", {
        F: [(1, dict(loc=(0, 0, 0), rot=(0, 0, 0))), (S(0.7), dict(loc=(0, 0, 0.12), rot=(-70, 0, 0))),
            (S(2.3), dict(loc=(0, 0, 0.12), rot=(-70, 0, 0))), (S(3.0), dict(loc=(0, 0, 0), rot=(0, 0, 0)))],
        AL: [(1, dict(rot=(0, 0, 0))), (S(0.7), dict(rot=(0, 0, 0))), (S(1.0), dict(rot=(0, 0, 8))),
             (S(2.3), dict(rot=(0, 0, 8))), (S(3.0), dict(rot=(0, 0, 0)))],
        AR: [(1, dict(rot=(0, 0, 0))), (S(0.7), dict(rot=(0, 0, 0))), (S(1.0), dict(rot=(0, 0, -8))),
             (S(2.3), dict(rot=(0, 0, -8))), (S(3.0), dict(rot=(0, 0, 0)))],
    })
    return root


def card_press():
    col = coll("ITEM_CARD_PRESS"); u, c = load("card_press")
    root = empty("CardPress_Root", col, size=0.06)
    lever = u[:, 2] >= 50
    plate = (u[:, 2] >= 14) & (u[:, 2] < 26) & (u[:, 0] >= -26) & (u[:, 0] <= 25)
    base = ~lever & ~plate
    Bs = part("CardPress_Base", u[base], c[base], (0, 0, 0), root, col)
    Pl = part("CardPress_Plate", u[plate], c[plate], (0, 0, 14), root, col)
    Lv = part("CardPress_Lever", u[lever], c[lever], (0, 0, 50), root, col)
    drop = -0.02
    anim("CardPress_Activate", {
        Lv: [(1, dict(loc=(0, 0, 0), rot=(0, 0, 0))), (S(0.4), dict(loc=(0, 0, 0.02), rot=(0, 0, 0))),
             (S(1.4), dict(loc=(0, 0, drop), rot=(0, 0, 360))), (S(1.5), dict(loc=(0, 0, drop - 0.004), rot=(0, 0, 370))),
             (S(2.2), dict(loc=(0, 0, drop), rot=(0, 0, 370))), (S(3.0), dict(loc=(0, 0, 0), rot=(0, 0, 0)))],
        Pl: [(1, dict(loc=(0, 0, 0))), (S(0.4), dict(loc=(0, 0, 0))), (S(1.4), dict(loc=(0, 0, drop))),
             (S(1.5), dict(loc=(0, 0, drop - 0.004))), (S(2.2), dict(loc=(0, 0, drop))), (S(3.0), dict(loc=(0, 0, 0)))],
    })
    return root


def blindfold():
    col = coll("ITEM_BLINDFOLD"); u, c = load("blindfold")
    root = empty("Blindfold_Root", col, size=0.06)
    B = part("Blindfold_Band", u, c, (0, 0, 0), root, col)
    anim("Blindfold_Use", {B: [(1, dict(loc=(0, 0, 0), rot=(0, 0, 0), scale=1.0)),
                               (S(0.8), dict(loc=(0, 0, 0.15), rot=(0, 0, 90), scale=1.0)),
                               (S(1.6), dict(loc=(0, 0, 0.20), rot=(20, 0, 180), scale=1.08)),
                               (S(2.2), dict(loc=(0, 0, 0.20), rot=(0, 0, 360), scale=0.95)),
                               (S(3.0), dict(loc=(0, 0, 0), rot=(0, 0, 360), scale=1.0))]})
    return root


BUILDERS = {"chess_knight": chess_knight, "envelope": envelope, "whiskey": whiskey, "cigar": cigar,
            "monocle": monocle, "pink_glasses": pink_glasses, "card_press": card_press, "blindfold": blindfold}


def export(name, root):
    os.makedirs(GLB_DIR, exist_ok=True); os.makedirs(EXP_DIR, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    root.select_set(True)
    for o in root.children_recursive:
        o.select_set(True)
    path = os.path.join(EXP_DIR, name + ".glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_yup=True,
                              export_animations=True, export_animation_mode="NLA_TRACKS",
                              export_force_sampling=True, export_frame_step=1)
    import shutil
    shutil.copyfile(path, os.path.join(GLB_DIR, name + ".glb"))
    return path


def run(names=None, do_export=True):
    sc = bpy.data.scenes.get("Items") or bpy.data.scenes.new("Items")
    bpy.context.window.scene = sc
    sc.render.fps = FPS
    out = {}
    names = names or list(BUILDERS)
    for i, n in enumerate(names):
        root = BUILDERS[n]()
        root.location = ((i % 4) * 0.5, -(i // 4) * 0.55, 0)
        if do_export:
            root.location = (0, 0, 0)
            p = export(n, root)
            root.location = ((i % 4) * 0.5, -(i // 4) * 0.55, 0)
            out[n] = os.path.getsize(p)
    return out
