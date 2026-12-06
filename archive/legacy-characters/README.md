# Архив прежних персонажей (до настоящих вокселей)

Снимок всех файлов прежних человеческих моделей игры на коммите `99a316f` (2026-12-06):
модели и анимации (`public/models/characters`, `assets/3d/export/characters`), исходники Blender
(`assets/3d/blend/characters`), скрипты сборки и поз (`assets/3d/scripts/characters`), картинки-сравнения,
а также код, который их загружал (`src/three/character.ts`, `behavior.ts`, `players.ts`, `src/shared/skin.ts`)
и его тест.

Это независимые копии: пути внутри — те же, что в репозитории. Ничего здесь не правится и не удаляется;
оригиналы в репозитории тоже не удалены. Контрольные суммы — `SHA256SUMS`
(проверка: `sed 's#  \./#  ../../#' SHA256SUMS | sha256sum -c` из этой папки сверяет с оригиналами,
`sha256sum -c SHA256SUMS` — сам архив).

Как вернуть старых персонажей: скопировать `public/models/characters/male_base.*` и `grip.json` обратно
в `public/models/characters/` и вернуть загрузку `male_base` в `src/three/character.ts`.

Не вошли (не были в игре и не в git — черновики другой сессии): `assets/3d/blend/characters/base_male.blend`,
`assets/3d/export/characters/base_male/`, `assets/3d/scripts/characters/{anatomy,base_male,build_base_male,rig}.py`.
