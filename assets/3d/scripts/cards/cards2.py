"""Колода Painted Seven, редизайн 2026-12: пиксель-арт по референсам Тима (assets/cards-reference-2026-12/).

    python assets/3d/scripts/cards/cards2.py [--swap-black]

Без Blender (Pillow + numpy).
  фигуры J/Q/K — сняты клетка в клетку с ref_court_cards (блок 9 px), по мастям меняются костюм, волосы и глаза
  рубашка      — ref_card_back, развёрнута из перспективы и снята сеткой 37×55
  масти, ранги — нарисованы по сеткам ref_suits / ref_ranks
  атлас        — 1280×960, ячейка 128×192, раскладка как в src/three/cardAtlas.ts
Результат: export/cards/cards.png (+@2x), копия в public/cards/, превью в previews/cards/.
--swap-black — вариант, где костюмы пик и треф поменяны под цвета новых значков (только превью).
"""
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
REF = os.path.join(ROOT, "assets", "cards-reference-2026-12")
OUT = os.path.join(ROOT, "assets", "3d", "export", "cards")
PREV = os.path.join(ROOT, "assets", "3d", "previews", "cards")
PUBLIC = os.path.join(ROOT, "public", "cards")

W, H = 128, 192
SUITS = ["spades", "clubs", "diamonds", "hearts"]
RANKS = [6, 7, 8, 9, 10, 11, 12, 13, 14]


def C(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


PAPER, EDGE = C("#fdfcf9"), C("#d6cfc1")
LINE = C("#c7ae88")
# Цвета мастей (ref_suits): тень, основной, средний, свет.
SUIT_TONES = {
    "spades": [C("#0a1122"), C("#17233f"), C("#263659"), C("#46597f")],
    "hearts": [C("#7d1214"), C("#c11d20"), C("#d63a32"), C("#ee7660")],
    "diamonds": [C("#430b16"), C("#76152a"), C("#97303f"), C("#cb655a")],
    "clubs": [C("#07170d"), C("#133222"), C("#1f4a30"), C("#447049")],
}
# Костюмы, волосы и глаза — как в нынешней колоде (cards.py: SUIT_STYLE, JACK_IRIS).
CLOTH = {"hearts": None, "diamonds": C("#7a1a46"), "clubs": C("#2e3a6a"), "spades": C("#2a4a34")}
HAIR = {
    "hearts": {11: C("#6a3a22"), 12: C("#8e3a1c"), 13: C("#6e5e54")},
    "diamonds": {11: C("#b08a44"), 12: C("#caa054"), 13: C("#9a5a2a")},
    "clubs": {11: C("#2c201a"), 12: C("#4e2c1a"), 13: C("#3c3638")},
    "spades": {11: C("#8a3a1e"), 12: C("#1e1614"), 13: C("#c4bcb2")},
}
JACK_IRIS = {"hearts": C("#7a4a2a"), "diamonds": C("#4a7a3a"), "clubs": C("#3a5c9a"), "spades": C("#9a6a28")}

# ---------------------------------------------------------------------------
# Масти: большая сетка (19 клеток) — туз, индекс, значки; малая (13) — очки и значки интерфейса
# ---------------------------------------------------------------------------


def _sym(widths, extra=None, size=19):
    """Строки по ширинам вокруг центра; extra — {номер строки: готовая строка}."""
    rows = []
    for i, w in enumerate(widths):
        if extra and i in extra:
            rows.append(extra[i])
        else:
            rows.append(("#" * w).center(size, "."))
    return rows


SUIT_BIG = {
    "spades": _sym([1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 19, 19, 19, 19, 17, 0, 0, 3, 3, 5, 7],
                   {15: "..######.#.######..", 16: "...####.###.####..."}),
    "hearts": [
        "...####.....####...",
        "..######...######..",
        ".########.########.",
        "###################", "###################", "###################", "###################",
        "###################", "###################", "###################",
        ".#################.", ".#################.", "..###############..", "...#############...",
        "....###########....", ".....#########.....", "......#######......", ".......#####.......",
        "........###........", ".........#.........",
    ],
    "diamonds": _sym([1, 1, 3, 5, 5, 7, 9, 11, 11, 13, 15, 17, 15, 13, 11, 11, 9, 7, 5, 5, 3, 1, 1]),
    "clubs": _sym([5, 7, 9, 11, 11, 11, 11, 11, 9, 0, 0, 19, 19, 19, 19, 0, 0, 3, 5, 7],
                  {9: "...####..#..####...", 10: ".#######.#.#######.",
                   15: ".#######.#.#######.", 16: "..#####.###.#####.."}),
}
SUIT_SMALL = {
    "spades": _sym([1, 3, 5, 7, 9, 11, 13, 13, 13, 0, 1, 3, 5], {9: ".####.#.####."}, 13),
    "hearts": ["..##.....##..", ".####...####.", "######.######", "#############", "#############",
               "#############", ".###########.", "..#########..", "...#######...", "....#####....",
               ".....###.....", "......#......"],
    "diamonds": _sym([1, 3, 3, 5, 7, 9, 11, 9, 7, 5, 3, 3, 1], size=13),
    "clubs": ["....#####....", "...#######...", "...#######...", "...#######...", "....#####....",
              ".###..#..###.", "#####.#.#####", "#############", "#####.#.#####", ".###..#..###.",
              "......#......", "......#......", "....#####...."],
}


def suit_art(suit, grid, scale):
    """Значок с объёмом как на ref_suits: свет по левому верхнему краю, тень по правому нижнему."""
    dark, base, mid, light = SUIT_TONES[suit]
    m = np.array([[ch == "#" for ch in row] for row in grid])
    h, w = m.shape
    p = np.pad(m, 2)

    def at(dy, dx):
        return p[2 + dy:2 + dy + h, 2 + dx:2 + dx + w]
    a = np.zeros((h, w, 4), np.uint8)
    a[m] = (*base, 255)
    ul = m & (~at(-1, 0) | ~at(0, -1))                       # край сверху-слева
    ul2 = m & ~ul & (~at(-2, 0) | ~at(0, -2))
    dr = m & (~at(1, 0) | ~at(0, 1))                         # край снизу-справа
    yy, xx = np.mgrid[0:h, 0:w]
    left = xx < w * 0.55
    a[ul2 & left & (yy < h * 0.6)] = (*mid, 255)
    a[ul & left & (yy < h * 0.75)] = (*light, 255)
    a[ul & left & (yy < h * 0.75) & ((xx + yy) % 3 == 0)] = (*mid, 255)
    a[dr & ~ul] = (*dark, 255)
    big = np.repeat(np.repeat(a, scale, 0), scale, 1)
    return Image.fromarray(big, "RGBA")


# ---------------------------------------------------------------------------
# Ранги: жирный чёрный шрифт с засечками (ref_ranks), 16 строк
# ---------------------------------------------------------------------------
G6 = ["...#####...", "..#######..", ".###...###.", "###.....##.", "###........", "###........",
      "###.####...", "#########..", "####...###.", "###.....###", "###.....###", "###.....###",
      "###.....###", ".###...###.", "..#######..", "...#####..."]
FONT = {
    "6": G6,
    "7": ["###########", "###########", "##......###", "##......###", ".......###.", ".......###.",
          "......###..", "......###..", ".....###...", ".....###...", "....###....", "....###....",
          "....###....", "....###....", "....###....", "....###...."],
    "8": ["...#####...", "..#######..", ".###...###.", ".##.....##.", ".##.....##.", ".###...###.",
          "..#######..", "..#######..", ".###...###.", "###.....###", "###.....###", "###.....###",
          "###.....###", ".###...###.", "..#######..", "...#####..."],
    "9": [r[::-1] for r in G6[::-1]],
    "1": ["..###.", ".####.", "#####.", "..###.", "..###.", "..###.", "..###.", "..###.", "..###.", "..###.",
          "..###.", "..###.", "..###.", "..###.", "######", "######"],
    "0": ["..#####..", ".#######.", "###...###", "##.....##", "##.....##", "##.....##", "##.....##",
          "##.....##", "##.....##", "##.....##", "##.....##", "##.....##", "##.....##", "###...###",
          ".#######.", "..#####.."],
    "J": ["...########", "...########", "......###..", "......###..", "......###..", "......###..",
          "......###..", "......###..", "......###..", "......###..", "###...###..", "###...###..",
          "###...###..", "####.####..", ".#######...", "..#####...."],
    "Q": ["...#####...", "..#######..", ".###...###.", "###.....###", "###.....###", "###.....###",
          "###.....###", "###.....###", "###.....###", "###..#..###", "###..##.###", "###...#####",
          ".###...###.", "..########.", "...########", ".........##"],
    "K": ["####...####", "####...####", ".##....##..", ".##...##...", ".##..##....", ".##.##.....",
          ".####......", ".#####.....", ".##.###....", ".##..###...", ".##...###..", ".##....##..",
          ".##....###.", ".##.....##.", "####...####", "####...####"],
    "A": ["....###....", "...#####...", "...#####...", "..###.###..", "..###.###..", "..##...##..",
          ".###...###.", ".##.....##.", ".##.....##.", ".#########.", ".#########.", ".##.....##.",
          ".##.....##.", ".##.....##.", "####...####", "####...####"],
}
LETTERS = {11: "J", 12: "Q", 13: "K", 14: "A"}


def rank_art(rank, color, scale=2):
    txt = str(rank) if rank <= 10 else LETTERS[rank]
    cols = []
    for ch in txt:
        g = np.array([[c == "#" for c in row] for row in FONT[ch]])
        cols += [g, np.zeros((16, 1), bool)]
    m = np.concatenate(cols[:-1], 1)
    a = np.zeros((*m.shape, 4), np.uint8)
    a[m] = (*color, 255)
    return Image.fromarray(np.repeat(np.repeat(a, scale, 0), scale, 1), "RGBA")


# ---------------------------------------------------------------------------
# Фигуры: сетка с ref_court_cards
# ---------------------------------------------------------------------------
COURT_BOXES = {11: (104, 183, 442, 640), 12: (508, 183, 845, 640), 13: (912, 183, 1240, 640)}
PITCH = 9.0


def court_grid(rank):
    a = np.array(Image.open(os.path.join(REF, "ref_court_cards.webp")).convert("RGB"), float)
    x0, y0, x1, y1 = COURT_BOXES[rank]
    c = a[y0:y1, x0:x1]
    origin = []
    for axis, base in ((1, x0), (0, y0)):
        g = np.abs(np.diff(c, axis=axis)).sum(2).sum(0 if axis == 1 else 1)
        ph = np.angle((g * np.exp(2j * np.pi * np.arange(len(g)) / PITCH)).sum()) / (2 * np.pi) * PITCH
        origin.append((ph + 1.0) % PITCH + base)
    ox, oy = origin
    nx, ny = int((x1 - ox) / PITCH), int((y1 - oy) / PITCH)
    out = np.zeros((ny, nx, 3))
    for j in range(ny):
        for i in range(nx):
            cx, cy = int(ox + (i + 0.5) * PITCH), int(oy + (j + 0.5) * PITCH)
            out[j, i] = np.median(a[cy - 2:cy + 3, cx - 2:cx + 3].reshape(-1, 3), 0)
    return out


def figure_mask(g, rank):
    """Клетки самой фигуры (без рамки, индекса и значков), только верхняя половина."""
    m = np.zeros(g.shape[:2], bool)
    for r in range(4, 25):
        if r == 4 and rank != 13:
            continue
        for c in range(7, 31):
            if r <= 13 and not 13 <= c <= 27:
                continue
            px = g[r, c]
            if px.min() > 205 and px.sum() > 690:
                continue
            m[r, c] = True
    return m


def kmeans(px, k=26, it=60):
    rng = np.random.default_rng(1)
    cen = px[rng.choice(len(px), k, replace=False)].copy()
    for _ in range(it):
        lab = ((px[:, None] - cen[None]) ** 2).sum(2).argmin(1)
        for i in range(k):
            if (lab == i).any():
                cen[i] = px[lab == i].mean(0)
    return cen


def kind(c):
    r, g, b = c
    if r + g + b < 190 and r < 90:
        return "dark"
    if r > 170 and g > 120 and b < 110 and r - g < 80:
        return "gold"
    if r > 190 and g > 175:
        return "cream"
    if r > 190 and g >= 110 and b >= 80:
        return "skin"
    if g < r * 0.4 and b < r * 0.65:
        return "red"
    if r > b * 1.4 and g >= b * 0.9:
        return "brown"
    return "other"


def lum(c):
    return c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15


def retint(c, base, ref):
    """Тот же свет-тень, другой цвет."""
    k = min(max(lum(c) / lum(ref), 0.35), 1.55)
    return tuple(int(min(255, v * k)) for v in base)


def is_hair(rank, r, i, k):
    if k not in ("brown", "dark"):
        return False
    if rank == 11:
        return 7 <= r <= 15
    if rank == 12:
        return 5 <= r <= 19
    if rank == 13:
        return 9 <= r <= 14 or (15 <= r <= 19 and 7 <= i <= 15)
    return False


GRIDS = {}


def prepared():
    if not GRIDS:
        raw = {r: court_grid(r) for r in (11, 12, 13)}
        masks = {r: figure_mask(raw[r], r) for r in raw}
        cen = kmeans(np.concatenate([raw[r][masks[r]] for r in raw]))
        for r in raw:
            cells = {}
            for j, c in zip(*np.nonzero(masks[r])):
                col = cen[((raw[r][j, c] - cen) ** 2).sum(1).argmin()]
                cells[(int(j), int(c))] = tuple(int(round(v)) for v in col)
            GRIDS[r] = cells
    return GRIDS


def court_cells(rank, suit, cloth_map):
    """Цветные клетки фигуры масти: костюм, волосы и глаза — как в нынешней колоде."""
    out = {}
    cloth = cloth_map[suit]
    hair = HAIR[suit][rank]
    for (r, c), col in prepared()[rank].items():
        k = kind(col)
        i = c - 7
        if is_hair(rank, r, i, k):
            col = retint(col, hair, C("#6f3f26"))
        elif k == "red" and cloth is not None:
            col = retint(col, cloth, C("#a82a2a"))
        out[(r, c)] = col
    iris = JACK_IRIS[suit] if rank == 11 else C("#4a2c1c")
    for eye in ((11, 16), (11, 19)):
        out[eye] = tuple(int(v * 0.8) for v in iris)
    return out


def draw_cells(img, cells):
    """Фигура и её отражение: клетка = 4×4 пикселя (фигура занимает ~85% высоты, как на референсе); нижняя половина — поворот на 180°, как на референсе."""
    px = img.load()
    for (r, c), col in cells.items():
        for rr, cc in ((r, c), (49 - r, 35 - c)):
            x, y = 64 + (cc - 18) * 4, 96 + (rr - 25) * 4
            for dy in range(4):
                for dx in range(4):
                    if 0 <= x + dx < W and 0 <= y + dy < H:
                        px[x + dx, y + dy] = (*col, 255)


# ---------------------------------------------------------------------------
# Джокер 7♠: шут в том же стиле (голова нарисована по клеткам, туловище — как у валета, в две краски)
# ---------------------------------------------------------------------------
JESTER = [
    "..........RR..........",
    ".....RRR..RRNN..NNN...",
    "....RRRRR.RRNN.NNNNN..",
    "...RRR.RRRRRNNNNN.NNN.",
    "...RR...RRRRNNNN...NN.",
    "...RR.GGGGGGGGGG...NN.",
    "...RR..WWWWWWWW....NN.",
    "...GG.WWWWWWWWWW..GG..",
    "...GG.WkkWWWWkkW..GG..",
    "......WWkWWWWkWW......",
    "......WWWWWDWWWW......",
    "......WRWWWWWWRW......",
    ".......WRRRRRRW.......",
    ".....SSS.WWWW.SSS.....",
    "...SSSSSSSSSSSSSSSS...",
]
JESTER_COL = {"R": C("#a41f27"), "N": C("#20294a"), "G": C("#e8a93a"), "W": C("#f6f1e8"), "k": C("#1a1216"),
              "D": C("#c9bfb0"), "S": C("#e9dcc0")}


def jester_cells():
    cells = {}
    for j, row in enumerate(JESTER):
        for i, ch in enumerate(row):
            if ch != ".":
                cells[(3 + j, 7 + i)] = JESTER_COL[ch]
    for (r, c), col in prepared()[11].items():
        if r >= 18:                                    # туловище валета в «шахматку» красный/синий
            if kind(col) == "red":
                col = retint(col, C("#a41f27") if (c < 18) == (r < 21) else C("#2c3a66"), C("#a82a2a"))
            cells[(r, c)] = col
    return cells


# ---------------------------------------------------------------------------
# Карта
# ---------------------------------------------------------------------------
def blank():
    img = Image.new("RGBA", (W, H), (*PAPER, 255))
    px = img.load()
    for y in range(H):
        for x in range(W):
            ex, ey = min(x, W - 1 - x), min(y, H - 1 - y)
            if (ex < 6 and ey < 3) or (ex < 3 and ey < 6):          # ступенчатые углы
                px[x, y] = (0, 0, 0, 0)
            elif ex == 0 or ey == 0 or (ex < 7 and ey < 4) and (ex == 6 or ey == 3) \
                    or (ex < 4 and ey < 7) and (ex == 3 or ey == 6):
                px[x, y] = (*EDGE, 255)
    return img


def rect(img, x0, y0, x1, y1, col):
    img.paste(Image.new("RGBA", (x1 - x0, y1 - y0), (*col, 255)), (x0, y0))


def frame(img, accent):
    """Тонкая двойная рамка с цветными уголками (ref_court_cards): сверху-справа и снизу-слева."""
    top_x0 = 60
    for d in (0, 4):
        rect(img, top_x0, 11 + d, 116 - d, 12 + d, LINE)
        rect(img, 115 - d, 11 + d, 116 - d, 130, LINE)
        rect(img, 12 + d, 180 - d, W - top_x0, 181 - d, LINE)
        rect(img, 12 + d, 62, 13 + d, 181 - d, LINE)
    rect(img, 110, 8, 120, 14, accent)
    rect(img, 114, 8, 120, 18, accent)
    rect(img, W - 120, H - 14, W - 110, H - 8, accent)
    rect(img, W - 120, H - 18, W - 114, H - 8, accent)


def corner(img, rank, suit, big_pip):
    """Индекс в левом верхнем углу и повёрнутый — в правом нижнем."""
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    glyph = rank_art(rank, SUIT_TONES[suit][1])
    gx = 6 if glyph.width <= 22 else 4
    layer.alpha_composite(glyph, (gx, 7))
    pip = suit_art(suit, SUIT_BIG[suit], 1)
    layer.alpha_composite(pip, (gx + (glyph.width - pip.width) // 2, 43))
    if big_pip:
        side = suit_art(suit, SUIT_SMALL[suit], 1)
        layer.alpha_composite(side, (gx + glyph.width + 3, 12))
    img.alpha_composite(layer)
    img.alpha_composite(layer.rotate(180))


PIPS = {
    6: [(-1, 0), (1, 0), (-1, .5), (1, .5), (-1, 1), (1, 1)],
    7: [(-1, 0), (1, 0), (0, .25), (-1, .5), (1, .5), (-1, 1), (1, 1)],
    8: [(-1, 0), (1, 0), (0, .25), (-1, .5), (1, .5), (0, .75), (-1, 1), (1, 1)],
    9: [(-1, 0), (1, 0), (-1, 1 / 3), (1, 1 / 3), (0, .5), (-1, 2 / 3), (1, 2 / 3), (-1, 1), (1, 1)],
    10: [(-1, 0), (1, 0), (0, 1 / 6), (-1, 1 / 3), (1, 1 / 3), (-1, 2 / 3), (1, 2 / 3), (0, 5 / 6), (-1, 1), (1, 1)],
}


def face(suit, rank, cloth_map=CLOTH):
    img = blank()
    frame(img, SUIT_TONES[suit][1])
    joker = suit == "spades" and rank == 7
    if joker:
        draw_cells(img, jester_cells())
    elif rank >= 11 and rank != 14:
        draw_cells(img, court_cells(rank, suit, cloth_map))
    elif rank == 14:
        a = suit_art(suit, SUIT_BIG[suit], 4)
        img.alpha_composite(a, ((W - a.width) // 2, (H - a.height) // 2))
    else:
        pip = suit_art(suit, SUIT_SMALL[suit], 2)
        for col, row in PIPS[rank]:
            x = 64 + col * 24 - pip.width // 2
            y = int(round(46 + row * 100)) - pip.height // 2
            img.alpha_composite(pip if row <= .5 else pip.rotate(180), (x, y))
    corner(img, rank, suit, big_pip=11 <= rank <= 13)
    return img


def back():
    """Рубашка: развернуть верхнюю карту колоды из перспективы и снять сеткой 37×55."""
    ref = Image.open(os.path.join(REF, "ref_card_back.webp")).convert("RGB")
    src = [(x / 3 + 390, y / 3 + 185) for x, y in ((730, 70), (1400, 265), (790, 925), (105, 690))]
    fw, fh = 240, 360
    A, b = [], []
    for (x, y), (u, v) in zip(src, ((0, 0), (fw, 0), (fw, fh), (0, fh))):
        A += [[u, v, 1, 0, 0, 0, -x * u, -x * v], [0, 0, 0, u, v, 1, -y * u, -y * v]]
        b += [x, y]
    coef = np.linalg.solve(np.array(A, float), np.array(b, float))
    a = np.array(ref.transform((fw, fh), Image.PERSPECTIVE, tuple(coef), Image.BICUBIC), float)
    nx, ny = 37, 55
    g = np.zeros((ny, nx, 3))
    for j in range(ny):
        for i in range(nx):
            cx, cy = int((i + .5) * fw / nx), int((j + .5) * fh / ny)
            g[j, i] = np.median(a[max(cy - 1, 0):cy + 2, max(cx - 1, 0):cx + 2].reshape(-1, 3), 0)
    g = np.median(np.stack([g, g[:, ::-1], g[::-1], g[::-1, ::-1]]), 0)        # узор симметричен
    pal = np.array([C("#7d0c14"), C("#a8161c"), C("#c42424"), C("#e25644"), C("#dea45c"), C("#f8deb0"),
                    C("#fffaf2")], float)
    p = pal[((g[:, :, None] - pal[None, None]) ** 2).sum(3).argmin(2)].astype(np.uint8)
    cream, gold, red = np.array(C("#f8deb0")), np.array(C("#dea45c")), np.array(C("#c42424"))
    for y0 in (2, ny - 7):                                                     # угловые квадраты
        for x0 in (2, nx - 7):
            p[y0:y0 + 5, x0:x0 + 5] = cream
            p[y0 + 1:y0 + 4, x0 + 1:x0 + 4] = gold
            p[y0 + 2, x0 + 2] = red
    art = Image.fromarray(p).resize((nx * 3, ny * 3), Image.NEAREST).convert("RGBA")
    img = blank()
    img.alpha_composite(art, ((W - art.width) // 2, (H - art.height) // 2))
    return img


def icon(suit):
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    a = suit_art(suit, SUIT_BIG[suit], 5)
    img.alpha_composite(a, ((W - a.width) // 2, (H - a.height) // 2))
    return img


def atlas(cloth_map=CLOTH):
    out = Image.new("RGBA", (W * 10, H * 5), (0, 0, 0, 0))

    def put(cell, img):
        out.paste(img, ((cell % 10) * W, (cell // 10) * H))
    for si, suit in enumerate(SUITS):
        for ri, rank in enumerate(RANKS):
            put(si * 9 + ri, face(suit, rank, cloth_map))
    put(36, back())
    put(37, Image.new("RGBA", (W, H), (240, 236, 228, 255)))
    for i, suit in enumerate(SUITS):
        put(38 + i, icon(suit))
    return out


def sheet(cloth_map, path):
    """Лист для проверки: по ряду на масть (6…A) и рубашка, на фоне сукна."""
    gap = 10
    out = Image.new("RGBA", ((W + gap) * 9 + gap, (H + gap) * 5 + gap), (38, 64, 44, 255))
    for si, suit in enumerate(("hearts", "diamonds", "clubs", "spades")):
        for ri, rank in enumerate(RANKS):
            out.alpha_composite(face(suit, rank, cloth_map), (gap + ri * (W + gap), gap + si * (H + gap)))
    out.alpha_composite(back(), (gap, gap + 4 * (H + gap)))
    for i, suit in enumerate(SUITS):
        out.alpha_composite(icon(suit), (gap + (i + 1) * (W + gap), gap + 4 * (H + gap)))
    out.save(path)


def main():
    os.makedirs(PREV, exist_ok=True)
    if "--swap-black" in sys.argv:
        swapped = dict(CLOTH, spades=CLOTH["clubs"], clubs=CLOTH["spades"])
        sheet(swapped, os.path.join(PREV, "cards_v2_swap_black.png"))
        print("OK swap preview")
        return
    sheet(CLOTH, os.path.join(PREV, "cards_v2_sheet.png"))
    a = atlas()
    a.save(os.path.join(OUT, "cards.png"), optimize=True)
    a.resize((a.width * 2, a.height * 2), Image.NEAREST).save(os.path.join(OUT, "cards@2x.png"), optimize=True)
    a.save(os.path.join(PUBLIC, "cards.png"), optimize=True)
    print("OK atlas", a.size)


if __name__ == "__main__":
    main()
