"""Сборка кадров compare.py, emotions_sheet.py и seated_render.py в картинки assets/3d/previews/characters/
<имя>_compare.png, _compare_head.png, _emotions.png, _seated.png (с метриками). Персонаж — TV_CHAR."""
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import config as C  # noqa: E402

SRC = os.path.join(C.CACHE, "compare", C.NAME)
DST = os.path.join(C.REPO, "assets", "3d", "previews", "characters")
VIEWS = [("front", "спереди"), ("back", "сзади"), ("left", "слева"), ("right", "справа"),
         ("perspective", "перспектива")]
ROWS = [("original", "Оригинал Tripo"), ("high", "High Detail · 1 см"), ("balanced", "Balanced · 2 см\n(в игре)"),
        ("performance", "Performance · 3 см")]
font = lambda s: ImageFont.truetype("C:/Windows/Fonts/arial.ttf", s)
meta = json.load(open(os.path.join(C.DATA, C.NAME + ".json"), encoding="utf-8"))
if meta.get("stretch"):                    # оригинал на сравнении — с тем же удлинением туловища
    ROWS[0] = ("original", "Оригинал Tripo\n(туловище +%d см)" % round(meta["stretch"]["d"] * 100))


def label(row):
    if row == "original":
        return f"{C.CHAR.get('triangles', '650 тыс.')} треугольников, текстура 2000²"
    p = meta["presets"][row]
    m = p["metrics"]
    s, dist, de = m["silhouette_iou"], m["surface_distance_mm"], m["color_delta_e"]
    return (f"{p['voxels']:,} кубиков · силуэт IoU: спереди {s['front']:.3f}, сбоку {s['left']:.3f}, сверху "
            f"{s['top']:.3f}, объём {s['volume_3d']:.3f} · ΔE цвета {de['mean']} (95%: {de['p95']}) · "
            f"отклонение поверхности {dist['orig_to_vox_mean']} мм (95%: {dist['orig_to_vox_p95']} мм)").replace(",", " ", 1)


def full():
    w, h, sc = 480, 900, 0.5
    tw, th = int(w * sc), int(h * sc)
    head = 60
    sheet = Image.new("RGB", (240 + tw * 5, 50 + (th + head) * 4), (40, 40, 44))
    d = ImageDraw.Draw(sheet)
    for c, (_, name) in enumerate(VIEWS):
        d.text((240 + c * tw + tw // 2, 25), name, font=font(22), fill=(230, 230, 230), anchor="mm")
    for r, (key, name) in enumerate(ROWS):
        y = 50 + r * (th + head)
        d.multiline_text((10, y + th // 2), name, font=font(20), fill=(255, 255, 255), anchor="lm")
        for c, (v, _) in enumerate(VIEWS):
            im = Image.open(os.path.join(SRC, f"{key}_{v}.png")).convert("RGB").resize((tw, th), Image.LANCZOS)
            sheet.paste(im, (240 + c * tw, y))
        d.text((240, y + th + 8), label(key), font=font(16), fill=(200, 200, 200))
    sheet.save(os.path.join(DST, C.NAME + "_compare.png"))


def faces():
    # голова крупно: спереди и в перспективе
    crops = {"front": (100, 20, 380, 300), "perspective": (175, 95, 345, 265)}
    ch = 360                                      # высота кадра головы на листе
    tiles = []
    for key, name in ROWS:
        row = []
        for v, b in crops.items():
            im = Image.open(os.path.join(SRC, f"{key}_{v}.png")).convert("RGB")
            if v == "perspective":                # голова — верхние 27 % фигуры
                bg = im.getpixel((2, 2))
                px = im.load()
                ys = [y for y in range(im.height) if any(sum(abs(a - c) for a, c in zip(px[x, y], bg)) > 30
                                                         for x in range(0, im.width, 3))]
                top, bot = ys[0], ys[-1]
                h = int((bot - top) * 0.27)
                xs = [x for x in range(im.width) if any(sum(abs(a - c) for a, c in zip(px[x, y], bg)) > 30
                                                        for y in range(top, top + h, 3))]
                cx = (xs[0] + xs[-1]) // 2
                w = int(h * (b[2] - b[0]) / (b[3] - b[1]))
                b = (cx - w // 2, top - 6, cx + w // 2, top - 6 + h)
            row.append(im.crop(b))
        tiles.append((name, row))
    width = sum(int((b[2] - b[0]) * ch / (b[3] - b[1])) for b in crops.values()) + 20
    sheet = Image.new("RGB", (width, 4 * (ch + 40) + 10), (40, 40, 44))
    d = ImageDraw.Draw(sheet)
    for r, (name, row) in enumerate(tiles):
        y = 10 + r * (ch + 40)
        d.text((10, y), name.replace("\n", " "), font=font(20), fill=(255, 255, 255))
        x = 10
        for im in row:
            k = ch / im.height
            sheet.paste(im.resize((int(im.width * k), ch), Image.LANCZOS), (x, y + 30))
            x += int(im.width * k)
    sheet.save(os.path.join(DST, C.NAME + "_compare_head.png"))


EMO_RU = {"neutral": "спокойное", "blink": "моргание", "smile": "улыбка", "laugh": "смех", "angry": "злость",
          "sad": "грусть", "surprised": "удивление", "smirk": "ухмылка", "unimpressed": "скука",
          "furious": "ярость", "shocked": "испуг", "confident": "уверенность"}


def emotions():
    src = os.path.join(C.CACHE, "emotions", C.NAME)
    if not os.path.isdir(src):
        return
    names = [n for n in EMO_RU if os.path.exists(os.path.join(src, n + ".png"))]
    t, cols = 300, 6
    rows = (len(names) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * t, rows * (t + 34) + 50), (40, 40, 44))
    d = ImageDraw.Draw(sheet)
    d.text((10, 12), "Эмоции на голове Balanced (2 см). Глаза, веки и рот — части лица; моргание — как в игре",
           font=font(20), fill=(230, 230, 230))
    for n, name in enumerate(names):
        x, y = (n % cols) * t, 50 + (n // cols) * (t + 34)
        sheet.paste(Image.open(os.path.join(src, name + ".png")).convert("RGB").resize((t, t), Image.LANCZOS), (x, y))
        d.text((x + t // 2, y + t + 16), EMO_RU[name], font=font(20), fill=(255, 255, 255), anchor="mm")
    sheet.save(os.path.join(DST, C.NAME + "_emotions.png"))


def seated():
    src = os.path.join(C.CACHE, "seated")
    shots = [("rest_front", "сидит, спереди"), ("rest_side", "сбоку"), ("rest_back34", "сзади"),
             ("rest_player", "из-за стола (камера игрока)"), ("look_side", "голова: к картам и вбок, сбоку"),
             ("look_player", "голова: к картам и вбок")]
    if not os.path.exists(os.path.join(src, f"{C.NAME}_rest_front.png")):
        return
    t = 420
    sheet = Image.new("RGB", (3 * t, 2 * (t + 34) + 50), (40, 40, 44))
    d = ImageDraw.Draw(sheet)
    d.text((10, 12), "На стуле игры (посадка как в игре, Balanced): юбка — вариант «сидя», руки в покое",
           font=font(20), fill=(230, 230, 230))
    for n, (key, name) in enumerate(shots):
        x, y = (n % 3) * t, 50 + (n // 3) * (t + 34)
        sheet.paste(Image.open(os.path.join(src, f"{C.NAME}_{key}.png")).convert("RGB").resize((t, t), Image.LANCZOS),
                    (x, y))
        d.text((x + t // 2, y + t + 16), name, font=font(19), fill=(255, 255, 255), anchor="mm")
    sheet.save(os.path.join(DST, C.NAME + "_seated.png"))


full()
faces()
emotions()
seated()
print("OK")
