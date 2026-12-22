"""Золотой слиток — взятка (вариант 2, 22.12.2026): крупнее, со скосами, рамкой и выбитой семёркой.
Кубики 0,5 см, настоящий размер 12 x 5,5 x 3,5 см — в игре не увеличивается."""
import numpy as np

from voxel import Grid, Palette

GOLD = Palette("Gold2", ["#6e4312", "#94601a", "#ba8224", "#d9a233", "#f0c04c", "#ffdc7a"], base=3, roughness=0.55, specular=0.3)
SEVEN = ["11111", "11111", "00011", "00110", "01100", "01100", "01100"]


def build(col):
    v = 0.005
    g = Grid(v, size_xy=0.12, size_y=0.055, height=0.035)
    for k in range(7):
        i = (k + 1) // 3                       # стенки сужаются кверху
        g.put(g.box(-0.06 + i * v, 0.06 - i * v, -0.0275 + i * v, 0.0275 - i * v, k * v, (k + 1) * v), 1)
    top = g.K == 6
    # Утопленная площадка с рамкой, на ней — выбитая семёрка и две риски по бокам.
    ax, ay = np.abs(g.X), np.abs(g.Y)
    g.tint(top & (ax < 0.045) & (ay < 0.0125), -1)
    # Семёрка стоит вдоль слитка: её верх смотрит от хозяина к центру стола.
    for row, line in enumerate(SEVEN):
        for c, on in enumerate(line):
            if on == "1":
                g.tint(top & (g.I == 15 - row) & (g.J == 7 - c), -2)
    g.tint(top & (ax > 0.028) & (ax < 0.033) & (ay < 0.0125), -1)
    o = g.build_mesh("GoldBar2", {1: GOLD}, col)
    print("GoldBar2 граней", len(o.data.polygons))
    return [o]
