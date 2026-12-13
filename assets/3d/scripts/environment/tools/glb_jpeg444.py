# Пережимает картинки внутри .glb в JPEG без размытия цвета (4:4:4): пиксели остаются чёткими.
# python glb_jpeg444.py <файл.glb> <папка с исходными png> [качество]
import json, struct, sys, io, os
from PIL import Image
path, src = sys.argv[1], sys.argv[2]
q = int(sys.argv[3]) if len(sys.argv) > 3 else 92
b = open(path, "rb").read()
jl = struct.unpack("<I", b[12:16])[0]; j = json.loads(b[20:20 + jl])
binstart = 20 + jl + 8; binlen = struct.unpack("<I", b[20 + jl:24 + jl])[0]
old = b[binstart:binstart + binlen]
img_views = {im["bufferView"]: im for im in j["images"]}
out = bytearray(); views = []
for i, bv in enumerate(j["bufferViews"]):
    o = bv.get("byteOffset", 0); data = old[o:o + bv["byteLength"]]
    if i in img_views:
        im = img_views[i]
        png = Image.open(os.path.join(src, im["name"] + ".png")).convert("RGB")
        buf = io.BytesIO(); png.save(buf, "JPEG", quality=q, subsampling=0, optimize=True); data = buf.getvalue()
    while len(out) % 4: out += b"\0"
    bv = dict(bv); bv["byteOffset"] = len(out); bv["byteLength"] = len(data); out += data; views.append(bv)
while len(out) % 4: out += b"\0"
j["bufferViews"] = views; j["buffers"][0]["byteLength"] = len(out)
js = json.dumps(j, separators=(",", ":")).encode()
while len(js) % 4: js += b" "
glb = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(out)) + struct.pack("<I", len(js)) + b"JSON" + js \
      + struct.pack("<I", len(out)) + b"BIN\0" + bytes(out)
open(path, "wb").write(glb)
print(path, len(glb) // 1024, "KB")
