#!/bin/bash
# Сборка каменного зала в public/models/scene/hall.glb (~1 мин): build.sh [отсчётов света, 160 — готовое качество]
B="${BLENDER:-/c/Program Files (x86)/Steam/steamapps/common/Blender/blender.exe}"; cd "$(dirname "$0")"; ROOT="$(cd ../../../../.. && pwd)"
"$B" -b --factory-startup --python hall.py -- ${1:-160} 2>&1 | grep -E "Error|error|line |tris|baked|coplanar|pairs"
"$B" -b "$ROOT/.debug/hall/hall.blend" --python finish.py 2>&1 | grep -E "Error|line |tris|glb"
cd "$ROOT" && node scripts/pack-models.mjs public/models/scene/hall.glb
