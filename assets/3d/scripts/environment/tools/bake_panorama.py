# Запекает всё, что за пределами комнаты (небо, море, горы, город, сад), в картинки для игры.
# Запуск: blender -b background.blend --python bake_panorama.py -- <вариант: sunset|night> <папка>
import bpy, sys, os, math
from mathutils import Vector, Matrix
argv = sys.argv[sys.argv.index("--") + 1:]
VARIANT, OUT = argv[0], argv[1]
FACE = int(argv[2]) if len(argv) > 2 else 2048
R = 4000.0                                    # на таком расстоянии стоят картинки в игре (метры)
sc = bpy.context.scene
exec(bpy.data.texts["Map_Variant_Switch.py"].as_string().replace('VARIANT = "night"', f'VARIANT = "{VARIANT}"'),
     {"bpy": bpy})
# комната, стол и кресла есть в игре своими моделями — на картинке их быть не должно
ROOM = ("Preview", "LeftWall", "RightWall", "Ceiling", "BackRoom")
for o in bpy.data.objects:
    if o.type == "MESH" and o.name != "PreviewSky" and any(c.name in ROOM for c in o.users_collection):
        o.hide_render = True
TABLE_EYE = Vector((-0.65, -4.70, 1.60))      # центр игрового стола на высоте глаз
GARDEN_EYE = Vector((0.97, -5.23, 1.51))      # место игрока, который смотрит на окна в сад
# грань: направление, «верх», точка съёмки, обрезка (u0, v0, u1, v1) — только то, что видно из-за стола
FACES = {
    "py": (Vector((0, 1, 0)), Vector((0, 0, 1)), TABLE_EYE, (0.0, 0.16, 1.0, 0.80)),
    "nx": (Vector((-1, 0, 0)), Vector((0, 0, 1)), GARDEN_EYE, (0.0, 0.16, 1.0, 0.80)),
    "px": (Vector((1, 0, 0)), Vector((0, 0, 1)), TABLE_EYE, (0.0, 0.24, 0.32, 0.72)),
    "ny": (Vector((0, -1, 0)), Vector((0, 0, 1)), TABLE_EYE, (0.68, 0.24, 1.0, 0.72)),
}
camd = bpy.data.cameras.new("PanoCam"); camd.angle = math.radians(90); camd.sensor_fit = 'HORIZONTAL'
camd.clip_start = 0.1; camd.clip_end = 20000
cam = bpy.data.objects.new("PanoCam", camd); sc.collection.objects.link(cam); sc.camera = cam
r = sc.render
r.resolution_x = r.resolution_y = FACE; r.resolution_percentage = 100
r.image_settings.file_format = 'PNG'; r.image_settings.color_mode = 'RGB'
r.use_border = True; r.use_crop_to_border = True
layout = {}
for name, (d, up, eye, crop) in FACES.items():
    right = d.cross(up).normalized(); u = right.cross(d).normalized()
    cam.matrix_world = Matrix.Translation(eye) @ Matrix((right, u, -d)).transposed().to_4x4()
    r.border_min_x, r.border_min_y, r.border_max_x, r.border_max_y = crop
    r.filepath = os.path.join(OUT, f"{VARIANT}_{name}.png")
    bpy.ops.render.render(write_still=True)
    layout[name] = (d, right, u, eye, crop)
    print("PANO", VARIANT, name)
# запасной куб 6 × 128 px за полосами: если где-то щель — там будет цвет неба, а не чёрное
r.use_border = False; r.resolution_x = r.resolution_y = 128
for name, d, up in (("bpx", (1, 0, 0), (0, 0, 1)), ("bnx", (-1, 0, 0), (0, 0, 1)), ("bpy", (0, 1, 0), (0, 0, 1)),
                    ("bny", (0, -1, 0), (0, 0, 1)), ("bpz", (0, 0, 1), (0, 1, 0)), ("bnz", (0, 0, -1), (0, 1, 0))):
    d = Vector(d); up = Vector(up); right = d.cross(up).normalized(); u = right.cross(d).normalized()
    cam.matrix_world = Matrix.Translation(TABLE_EYE) @ Matrix((right, u, -d)).transposed().to_4x4()
    r.filepath = os.path.join(OUT, f"{VARIANT}_{name}.png"); bpy.ops.render.render(write_still=True)
    layout[name] = (d, right, u, TABLE_EYE, (0, 0, 1, 1))

# --- модель для игры: прямоугольники с картинками далеко вокруг стола
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
mats = {}
objs = []
for name, (d, right, u, eye, (u0, v0, u1, v1)) in layout.items():
    dist = R * (1.04 if name.startswith("b") else 1.0)
    a0, a1, b0, b1 = u0 * 2 - 1, u1 * 2 - 1, v0 * 2 - 1, v1 * 2 - 1
    corners = [eye + dist * (d + right * a + u * b) for a, b in ((a0, b0), (a1, b0), (a1, b1), (a0, b1))]
    me = bpy.data.meshes.new(f"Pano_{name}")
    me.from_pydata([tuple(c) for c in corners], [], [(0, 3, 2, 1)])   # гранью внутрь, к игроку
    uv = me.uv_layers.new(name="UVMap")
    for li, vi in enumerate(me.polygons[0].vertices):
        uv.data[li].uv = ((0, 0), (1, 0), (1, 1), (0, 1))[vi]
    img = bpy.data.images.load(os.path.join(OUT, f"{VARIANT}_{name}.png"))
    m = bpy.data.materials.new(f"Pano_{VARIANT}_{name}"); m.use_nodes = True
    nt = m.node_tree; bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tex = nt.nodes.new("ShaderNodeTexImage"); tex.image = img; tex.extension = 'EXTEND'
    tex.interpolation = 'Linear'
    nt.links.new(tex.outputs[0], bsdf.inputs["Base Color"])
    m.use_backface_culling = False
    me.materials.append(m)
    o = bpy.data.objects.new(f"Pano_{name}", me); sc.collection.objects.link(o); objs.append(o)
bpy.ops.object.select_all(action='DESELECT')
for o in objs: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, f"panorama_{VARIANT}.glb"), export_format='GLB',
                          use_selection=True, export_yup=True, export_image_format='JPEG',
                          export_jpeg_quality=90, export_materials='EXPORT')
print("PANO GLB", os.path.getsize(os.path.join(OUT, f"panorama_{VARIANT}.glb")))
