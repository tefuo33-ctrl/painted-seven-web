"""Экспорт воксельного персонажа в GLB для игры (фоновый Blender — открытые сцены аниматора не трогаются).

    "C:/Program Files (x86)/Steam/steamapps/common/Blender/blender.exe" -b --factory-startup \
        --python assets/3d/scripts/characters/truevox/export.py

Для каждого пресета: собрать (build.py) → GLB → дописать анимации игры (из male_base.glb: только повороты
шарниров — у нового персонажа свои точки шарниров) → manifest <имя>.json в формате male_base.json.
Персонаж — TV_CHAR (см. config.py). Затем: node scripts/optimize-models.mjs public/models/characters/<имя>*.glb
"""
import json
import os
import shutil
import struct
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
exec(open(os.path.join(HERE, "build.py"), encoding="utf-8").read())      # build(), C, S, CHAR

OUT = os.path.join(C.REPO, "assets", "3d", "export", "characters", C.NAME)
PUBLIC = os.path.join(C.REPO, "public", "models", "characters")
# анимации: свои, подогнанные аниматором под этого персонажа (<имя>_clips.glb), если есть; иначе — male_base
CLIPS_OWN = os.path.join(OUT, C.NAME + "_clips.glb")
CLIPS_FROM = CLIPS_OWN if os.path.exists(CLIPS_OWN) else \
    os.path.join(C.REPO, "assets", "3d", "export", "characters", "male_base", "male_base.glb")
FILES = {"balanced": C.NAME + ".glb", "high": C.NAME + "_high.glb", "performance": C.NAME + "_performance.glb"}


def read_glb(path):
    data = open(path, "rb").read()
    off, js, bin_ = 12, None, b""
    while off < len(data):
        ln, ty = struct.unpack("<II", data[off:off + 8])
        chunk = data[off + 8:off + 8 + ln]
        if ty == 0x4E4F534A:
            js = json.loads(chunk)
        elif ty == 0x004E4942:
            bin_ = chunk
        off += 8 + ln
    return js, bytearray(bin_)


def write_glb(path, js, bin_):
    jb = json.dumps(js, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    jb += b" " * (-len(jb) % 4)
    bb = bytes(bin_) + b"\0" * (-len(bin_) % 4)
    js["buffers"][0]["byteLength"] = len(bb)
    jb = json.dumps(js, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    jb += b" " * (-len(jb) % 4)
    with open(path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(jb) + 8 + len(bb)))
        f.write(struct.pack("<II", len(jb), 0x4E4F534A) + jb)
        f.write(struct.pack("<II", len(bb), 0x004E4942) + bb)


def add_clips(path):
    """Анимации игры из CLIPS_FROM → в наш GLB по именам шарниров; только повороты (rotation)."""
    print("клипы из", CLIPS_FROM)
    js, bin_ = read_glb(path)
    src, sbin = read_glb(CLIPS_FROM)
    names = {n.get("name"): i for i, n in enumerate(js["nodes"])}
    js.setdefault("animations", [])
    js.setdefault("bufferViews", [])
    copied = {}

    def copy_accessor(ai):
        if ai in copied:
            return copied[ai]
        a = dict(src["accessors"][ai])
        bv = src["bufferViews"][a["bufferView"]]
        start = bv.get("byteOffset", 0)
        raw = sbin[start:start + bv["byteLength"]]
        while len(bin_) % 4:
            bin_.append(0)
        js["bufferViews"].append({"buffer": 0, "byteOffset": len(bin_), "byteLength": len(raw)})
        bin_.extend(raw)
        a["bufferView"] = len(js["bufferViews"]) - 1
        js["accessors"].append(a)
        copied[ai] = len(js["accessors"]) - 1
        return copied[ai]

    for anim in src["animations"]:
        samplers, channels = [], []
        for ch in anim["channels"]:
            if ch["target"]["path"] != "rotation":
                continue
            node = src["nodes"][ch["target"]["node"]]["name"]
            if node not in names:
                continue
            s = anim["samplers"][ch["sampler"]]
            samplers.append({"input": copy_accessor(s["input"]), "output": copy_accessor(s["output"]),
                             "interpolation": s.get("interpolation", "LINEAR")})
            channels.append({"sampler": len(samplers) - 1, "target": {"node": names[node], "path": "rotation"}})
        if channels:
            js["animations"].append({"name": anim["name"], "samplers": samplers, "channels": channels})
    write_glb(path, js, bin_)
    return [a["name"] for a in js["animations"]]


def manifest(objects_by_preset, meta):
    info = meta["presets"][C.DEFAULT_PRESET]
    objects = objects_by_preset[C.DEFAULT_PRESET]
    piv = info["pivots_m"]
    items = []
    for key, objs in objects.items():
        it = {"item": key, "objects": [o.name for o in objs], "default": not key.startswith("face_")
              or key == "face_neutral", "tint": []}
        for pose in ("standing", "seated"):            # вариант вещи только для одной позы (юбка девушки)
            if key.endswith("_" + pose):
                it["pose"] = pose
        items.append(it)
    mods = {}
    by_material = {m for ms in S.MATERIAL_MODULES.values() for m in ms}
    for mod, segs in S.MODULES.items():
        mods[mod] = sorted(o.name for k, objs in objects.items() if not k.startswith("face_") for o in objs
                           if o.name.split("__")[1] in segs and k.split("_", 1)[1] not in by_material and
                           not any(k.split("_", 1)[1].startswith(m + "_") for m in by_material))
    for mod, materials in S.MATERIAL_MODULES.items():
        mods[mod] = sorted(o.name for k, objs in objects.items() for o in objs
                           if k.split("_", 1)[1] in materials or
                           any(k.split("_", 1)[1].startswith(m + "_") for m in materials))
    wear = [k for k in objects if not k.startswith("face_")] + ["face_neutral"]
    return {
        "units": "метры, стопы на z = 0 (glTF: y = 0), лицом к -Y (glTF: +Z)",
        "kind": "truevox",
        "voxel_m": info["voxel_m"],
        "segments": [dict({"name": n, "parent": p, "pivot_m": list(piv[n])},
                          **({"rest_rotation_xyzw": REST[n]} if n in REST else {})) for n, p in S.SEGMENTS],
        "hip_m": piv["thigh_L"][2],
        "items": items,
        "modules": mods,
        "emotions": [k[5:] for k in objects if k.startswith("face_")],
        "default_colors": {},
        "characters": {C.NAME: {"items": wear, "colors": {}}},
        "presets": {p: {"file": FILES[p], "voxel_m": meta["presets"][p]["voxel_m"],
                        "voxels": meta["presets"][p]["voxels"], "metrics": meta["presets"][p]["metrics"]}
                    for p in FILES if p in meta["presets"]},
        "default_preset": C.DEFAULT_PRESET,
        "notes": S.CHAR.NOTES,
    }


REST = {}


def main():
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(PUBLIC, exist_ok=True)
    meta = json.load(open(os.path.join(C.DATA, C.NAME + ".json"), encoding="utf-8"))
    by_preset = {}
    for preset, fname in FILES.items():
        for o in list(bpy.data.objects):
            bpy.data.objects.remove(o, do_unlink=True)
        for me in list(bpy.data.meshes):
            bpy.data.meshes.remove(me)
        col = bpy.data.collections.get(S.CHAR.ROOT_NAME) or bpy.data.collections.new(S.CHAR.ROOT_NAME)
        if col.name not in bpy.context.scene.collection.children:
            bpy.context.scene.collection.children.link(col)
        root, joints, objects = build(preset, col=col)
        if preset == C.DEFAULT_PRESET:                 # поворот шарниров в покое (glTF: x, y, z, w; y — вверх)
            for n, e in joints.items():
                if e.rotation_mode == "QUATERNION":
                    q = e.rotation_quaternion
                    REST[n] = [round(q.x, 6), round(q.z, 6), round(-q.y, 6), round(q.w, 6)]
        by_preset[preset] = {k: [type("O", (), {"name": o.name})() for o in v] for k, v in objects.items()}
        bpy.ops.object.select_all(action="DESELECT")
        for o in col.objects:
            o.select_set(True)
        path = os.path.join(OUT, fname)
        bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_yup=True,
                                  export_vertex_color="MATERIAL", export_animations=False, export_normals=True,
                                  export_texcoords=False)
        clips = add_clips(path)
        shutil.copyfile(path, os.path.join(PUBLIC, fname))
        tris = sum(len(o.data.polygons) * 2 for o in col.objects if o.type == "MESH")
        print("OK", preset, fname, os.path.getsize(path), "bytes,", tris, "треугольников,", len(clips), "анимаций")
    man = manifest(by_preset, meta)
    for p in (os.path.join(OUT, C.NAME + ".json"), os.path.join(PUBLIC, C.NAME + ".json")):
        with open(p, "w", encoding="utf-8") as f:
            json.dump(man, f, ensure_ascii=False, indent=1)


main()
