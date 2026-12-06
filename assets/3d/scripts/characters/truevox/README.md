# Настоящие воксели из модели Tripo (фаза 1: purple-suit)

Конвейер: анализ → сетка → занятость → цвет → воксельная модель → модули → скелет → проверка анимаций →
оптимизация → экспорт.

| Шаг | Файл | Где запускать |
|---|---|---|
| FBX → кэш меша (`D:/Dev/p7-source/cache`) | `export_mesh.py` | Blender (MCP или Scripting) |
| Вокселизация трёх пресетов, части тела, материалы, суставы, метрики | `pipeline.py` | Python 3 + numpy + scipy |
| Предпросмотр в открытом Blender (сцена TV_Preview) | `build.py` → `preview("balanced")` | Blender (MCP) |
| GLB для игры + анимации + manifest | `export.py` | `blender -b --factory-startup --python export.py` |
| Сжатие для сайта | `node scripts/optimize-models.mjs public/models/characters/purple_suit*.glb` | Node |

* Исходник: `assets/3d/tripo-source/purple-suit/tripo_purple_suit.fbx` + `tex_basecolor.jpg`.
* Модель Tripo → метры игры: `config.py` (пол — верх постамента, рост 1.75 м).
* Пресеты: high 1 см, balanced 2 см (в игре по умолчанию), performance 3 см — каждый заново из оригинала.
* Данные кубиков: `data/purple_suit_<пресет>.npz` — `ijk` (клетка; центр = origin + (ijk + ½)·voxel),
  `voxel` (размер), `color` → `palette` (точный цвет текселя, без усреднения), `material` → MATERIALS,
  `segment` → SEGMENTS (часть тела), `exposed`, `joint_fill` (шары суставов). Сводка и метрики —
  `data/purple_suit.json`.
* Ручные поправки границ частей и материалов — `data/purple_suit_overrides.json`.
* Скелет — шарниры male_base (те же имена и иерархия: работают анимации игры), точки — по анатомии Tripo.
