# Предметы Painted Seven из модели Тима (Tripo, items_zip): каждый предмет — слоями кубиков 1 см с цветом текстуры.
# Запуск в живом Blender: exec(open(...).read(), g); затем g["voxel_item"](name, tile, ...).
import bpy, numpy as np, sys
sys.path.insert(0, r"D:/Dev/p7-source/blender")
import importlib, voxel_tools as VT
importlib.reload(VT)

Z = "D:/Dev/p7-source/items_zip/"
D = np.load(Z + "mesh.npz"); V, TRI, UV = D["V"], D["tri"], D["uv"]
TOPS = np.load(Z + "tile_tops.npy")
TILE = np.load(Z + "tri_tile.npy"); TC = np.load(Z + "tiles.npy")
S = 2.4                         # масштаб: модель Tripo → настоящий размер (конь с подставкой ≈ 30 см)
CELL = 0.005                    # кубик 0,5 см (Тим: можно мельче для детализации)
NO_FILL = {"blindfold", "pink_glasses", "monocle"}   # кольца и тонкие детали — внутри не заливать
TILE_TOP = 0.0125               # верх плитки в модели Tripo — всё ниже отрезаем
ITEMS = {"chess_knight": 0, "pink_glasses": 1, "blindfold": 2, "card_press": 3, "envelope": 4,
         "whiskey": 6, "cigar": 8, "monocle": 9}


def texture():
    t = np.load(Z + "basecolor_u8.npy", mmap_mode="r")     # sRGB, строки снизу вверх (как uv)
    return t, t.shape[1], t.shape[0]


TEX, TW, TH = texture()


def sample(tile, per_m2=1.6e7):
    sel = TILE == tile
    t = TRI[sel]; uv = UV[sel]
    A, B, C = V[t[:, 0]], V[t[:, 1]], V[t[:, 2]]
    area = 0.5 * np.linalg.norm(np.cross(B - A, C - A), axis=1)
    n = np.random.default_rng(1).poisson(area * per_m2 * S * S) + 1
    idx = np.repeat(np.arange(len(t)), n)
    r = np.random.default_rng(2).random((len(idx), 2))
    m = r.sum(1) > 1; r[m] = 1 - r[m]
    a, b = r[:, :1], r[:, 1:]
    P = A[idx] + a * (B[idx] - A[idx]) + b * (C[idx] - A[idx])
    U = uv[idx, 0] + a * (uv[idx, 1] - uv[idx, 0]) + b * (uv[idx, 2] - uv[idx, 0])
    x = np.clip((U[:, 0] % 1) * (TW - 1), 0, TW - 1).astype(int)
    y = np.clip((U[:, 1] % 1) * (TH - 1), 0, TH - 1).astype(int)
    col = TEX[y, x].astype(np.float32) / 255.0
    P = P - np.array([TC[tile, 0], TC[tile, 1], 0])
    top = TOPS[tile] + 0.0012                      # верх плитки этого предмета (+ шов плиток)
    keep = P[:, 2] > top
    P = P[keep]; col = col[keep]
    P[:, 2] -= top
    return P * S, col


def voxel_item(name, k=16, fill=None, min_size=60, loc=(0, 0, 0)):
    fill = (name not in NO_FILL) if fill is None else fill
    P, col = sample(ITEMS[name])
    u, c, n = VT.voxelize(P, col, CELL)
    keep = n >= 2
    u, c = u[keep], c[keep]
    if fill:
        u, c = VT.fill(u, c)
    u, c, dropped = VT.drop_floating(u, c, min_size)
    C = VT.kmeans(c, min(k, len(c)))
    lab = ((c[:, None] - C[None]) ** 2).sum(2).argmin(1)
    c = C[lab]
    u = u - np.array([int(round(np.median(u[:, 0]))), int(round(np.median(u[:, 1]))), u[:, 2].min()])
    ob, nf = VT.build("ITEM_" + name, u, c, CELL, loc, "ITEMS_VOX")
    np.savez(Z + f"vox_{name}.npz", u=u, c=c)
    return ob, len(u), nf, dropped
