"""Потолок комнаты — ВОКСЕЛЬНЫЙ стиль (кубики 4 см): каменные плиты и тёмные деревянные балки.

Лежит на карнизах стен (низ — на высоте стен 3.6 м) от арки над балюстрадой до задней стены.
Балки идут поперёк комнаты, от левой стены до правой, концами уходят в карнизы.
В игре: люстра висит на цепи до потолка — низ потолка на 2.88 м выше сукна.

  blender --background --python assets/3d/scripts/environment/build_parts.py -- ceiling
"""
import numpy as np

from voxel import Grid
from parts import back_room as br, fireplace_wall as fw, floor

VOXEL = 0.04
Z0 = 3.60                       # низ потолка = верх стен и арки
THICK = 0.12
X_RANGE = (-5.62, 5.62)
Y_RANGE = (-15.02, 0.46)        # от задней стены до лица арки
TILE = floor.TILE               # плиты как на полу (швы над швами)
BEAM_STEP = 2.24                # шаг балок вдоль комнаты, м (4 плиты)
BEAM_W, BEAM_H = 0.24, 0.20     # сечение балки
SEED = 41


def build(col):
    sx, sy = X_RANGE[1] - X_RANGE[0], Y_RANGE[1] - Y_RANGE[0]
    cy = (Y_RANGE[0] + Y_RANGE[1]) / 2
    # Плиты.
    g = Grid(VOXEL, size_xy=sx, size_y=sy, height=THICK, origin_z=Z0)
    g.put(np.ones(g.mat.shape, dtype=bool), 1)
    wy = g.Y + cy                                                   # мировые координаты
    fx, fy = g.X / TILE, (wy + 4.12) / TILE                         # швы — над швами пола (центр пола y = -4.12)
    jx = np.abs(fx - np.round(fx)) * TILE < VOXEL / 2
    jy = np.abs(fy - np.round(fy)) * TILE < VOXEL / 2
    g.tint(jx | jy, -2)
    rng = np.random.default_rng(SEED)
    ti, tj = np.floor(fx).astype(int), np.floor(fy).astype(int)
    tones = rng.choice([-1, 0, 0, 1], size=(ti.max() - ti.min() + 1, tj.max() - tj.min() + 1))
    g.shade += np.where(jx | jy, 0, tones[ti - ti.min(), tj - tj.min()]).astype(np.int16)
    g.noise(1, 0.08, 0.05, seed=SEED, blot=2)
    slab = g.build_mesh("Ceiling_Stone", {1: fw.STONE}, col, face_light={"top": -1, "side": -1, "bottom": -1})
    slab.location = (0, cy, 0)
    # Балки поперёк комнаты.
    bg = Grid(VOXEL, size_xy=sx, size_y=sy, height=BEAM_H + 0.04, origin_z=Z0 - BEAM_H)
    wy = bg.Y + cy
    k = np.round((wy - (-0.5)) / BEAM_STEP)
    on = (np.abs(wy - (-0.5) - k * BEAM_STEP) < BEAM_W / 2) & (wy < -0.5 + 0.01) & (wy > Y_RANGE[0] + 0.4)
    beams = on & (bg.Z < Z0)
    bg.put(beams, 1)
    b = bg.mat == 1
    bg.tint(b & (bg.Z < Z0 - BEAM_H + 0.05), -1)
    bg.tint(b & ((bg.I // 6) % 2 == 0) & (bg.Z > Z0 - 0.06), -1)              # волокна
    bg.noise(1, 0.25, 0.12, seed=SEED + 1)
    beam = bg.build_mesh("Ceiling_Beams", {1: fw.WOOD}, col)
    beam.location = (0, cy, 0)
    return [slab, beam]


def preview(objects, path):
    import ps3d
    ps3d.render_preview(objects, path, view=(0.3, -1.0, -0.6))
