"""Козырные пятёрки (предмет «Конверт» в «Плюсах») — в свободные ячейки 42…45 атласа public/cards/cards.png.

Собраны из самих карт колоды: шестёрка без средних значков, середина — от девятки, цифра — в той же сетке 4 px.
Запуск из корня проекта: python assets/cards/add_fives.py (повторный запуск ничего не портит).
Новая колода → запустить ещё раз."""
import numpy as np
from PIL import Image

PATH = "public/cards/cards.png"
W, H, P = 256, 384, 4
FIVE = ["#######", "#######", "##.....", "######.", "#######", "....###", ".....##", "##..###", "#######", ".#####."]
sheet = np.array(Image.open(PATH).convert("RGBA"))


def cell(n):
    x, y = n % 10 * W, n // 10 * H
    return sheet[y:y + H, x:x + W]


for suit in range(4):
    six, nine = cell(suit * 9), cell(suit * 9 + 3)
    card = six.copy()
    paper = six[150, 128].copy()
    ink = six[5 * P + 2, 6 * P + 2].copy()                      # цвет цифры
    card[160:226, 56:200] = paper                               # средние значки шестёрки
    card[166:218, 107:149] = nine[166:218, 107:149]             # один — посередине
    card[5 * P:15 * P, 2 * P:10 * P] = paper                    # старая цифра
    for r, row in enumerate(FIVE):
        for c, on in enumerate(row):
            if on == "#":
                card[(5 + r) * P:(6 + r) * P, (2 + c) * P:(3 + c) * P] = ink
    corner = card[5 * P:15 * P, 2 * P:10 * P][::-1, ::-1]
    card[H - 15 * P:H - 5 * P, W - 10 * P:W - 2 * P] = corner
    cell(42 + suit)[:] = card
Image.fromarray(sheet).save(PATH, optimize=True)
