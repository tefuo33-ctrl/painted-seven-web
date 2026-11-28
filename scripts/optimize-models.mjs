// Оптимизация 3D-моделей для сайта: node scripts/optimize-models.mjs [файлы.glb…]
//
// Без аргументов — все .glb в public/models. Для каждого файла:
//   1. если он уже сжат meshopt — распаковывает (MeshoptDecoder);
//   2. цвета вершин (COLOR_n, float32) → 16-битные целые: 16 → 8 байт на вершину, на глаз разницы нет;
//   3. нормали (NORMAL, float32) → 8-битные (KHR_mesh_quantization, шаг 4 байта): 12 → 4 байта.
//      У воксельных моделей нормали смотрят строго по осям — они сохраняются точно;
//   4. снова сжимает через scripts/pack-models.mjs.
// three.js (GLTFLoader) понимает и 16-битные цвета, и квантованные нормали.

import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MeshoptDecoder } from 'meshoptimizer';

const EXT = 'EXT_meshopt_compression';
const QUANT = 'KHR_mesh_quantization';
const COMPONENT_SIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const TYPE_COUNT = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const align4 = (n) => (n + 3) & ~3;

function findModels(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return findModels(path);
    return name.endsWith('.glb') ? [path] : [];
  });
}

function readGlb(file) {
  const data = readFileSync(file);
  let offset = 12;
  let json = null;
  let bin = Buffer.alloc(0);
  while (offset < data.length) {
    const length = data.readUInt32LE(offset);
    const type = data.readUInt32LE(offset + 4);
    const chunk = data.subarray(offset + 8, offset + 8 + length);
    if (type === 0x4e4f534a) json = JSON.parse(chunk.toString('utf8'));
    if (type === 0x004e4942) bin = chunk;
    offset += 8 + length;
  }
  return { json, bin };
}

function writeGlb(file, json, bin) {
  const jsonBytes = Buffer.from(JSON.stringify(json), 'utf8');
  const jsonPadded = Buffer.concat([jsonBytes, Buffer.alloc(align4(jsonBytes.length) - jsonBytes.length, 0x20)]);
  const binPadded = Buffer.concat([bin, Buffer.alloc(align4(bin.length) - bin.length)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonPadded.length + 8 + binPadded.length, 8);
  const chunk = (length, type) => {
    const b = Buffer.alloc(8);
    b.writeUInt32LE(length, 0);
    b.writeUInt32LE(type, 4);
    return b;
  };
  writeFileSync(file, Buffer.concat([header, chunk(jsonPadded.length, 0x4e4f534a), jsonPadded,
    chunk(binPadded.length, 0x004e4942), binPadded]));
}

/** Данные каждого bufferView (распакованные). */
function viewData(json, bin) {
  return json.bufferViews.map((view) => {
    const ext = view.extensions?.[EXT];
    if (!ext) return Buffer.from(bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength));
    const target = new Uint8Array(ext.count * ext.byteStride);
    const source = bin.subarray(ext.byteOffset ?? 0, (ext.byteOffset ?? 0) + ext.byteLength);
    MeshoptDecoder.decodeGltfBuffer(target, ext.count, ext.byteStride, source, ext.mode, ext.filter ?? 'NONE');
    return Buffer.from(target);
  });
}

function optimize(file) {
  const { json, bin } = readGlb(file);
  if ((json.buffers ?? []).length > 2) return 'пропущен (внешние буферы)';
  const data = viewData(json, bin);
  const before = statSync(file).size;
  const used = new Map();                              // bufferView -> сколько accessors на нём
  json.accessors.forEach((a) => a.bufferView !== undefined && used.set(a.bufferView, (used.get(a.bufferView) ?? 0) + 1));
  let colors = 0;
  let normals = 0;
  for (const mesh of json.meshes ?? []) {
    for (const primitive of mesh.primitives) {
      for (const [name, index] of Object.entries(primitive.attributes)) {
        const accessor = json.accessors[index];
        if (accessor.componentType !== 5126 || accessor.sparse || used.get(accessor.bufferView) !== 1) continue;
        if ((accessor.byteOffset ?? 0) !== 0) continue;
        const view = json.bufferViews[accessor.bufferView];
        const comps = TYPE_COUNT[accessor.type];
        const stride = view.extensions?.[EXT]?.byteStride ?? view.byteStride ?? comps * 4;
        const src = data[accessor.bufferView];
        const read = (i, c) => src.readFloatLE(i * stride + c * 4);
        if (name.startsWith('COLOR_') && (comps === 3 || comps === 4)) {
          const out = Buffer.alloc(accessor.count * 8);                       // RGB или RGBA, шаг 8 байт
          for (let i = 0; i < accessor.count; i++) {
            for (let c = 0; c < comps; c++) {
              out.writeUInt16LE(Math.round(Math.min(1, Math.max(0, read(i, c))) * 65535), i * 8 + c * 2);
            }
          }
          data[accessor.bufferView] = out;
          Object.assign(accessor, { componentType: 5123, normalized: true });
          delete accessor.min;
          delete accessor.max;
          view.byteStride = 8;
          colors++;
        } else if (name === 'NORMAL' && comps === 3) {
          const out = Buffer.alloc(accessor.count * 4);
          for (let i = 0; i < accessor.count; i++) {
            for (let c = 0; c < 3; c++) out.writeInt8(Math.round(Math.min(1, Math.max(-1, read(i, c))) * 127), i * 4 + c);
          }
          data[accessor.bufferView] = out;
          Object.assign(accessor, { componentType: 5120, normalized: true });
          delete accessor.min;
          delete accessor.max;
          view.byteStride = 4;
          normals++;
        }
      }
    }
  }
  // Собрать заново один несжатый буфер.
  const parts = [];
  let length = 0;
  json.bufferViews.forEach((view, i) => {
    const bytes = data[i];
    if (view.extensions) {
      delete view.extensions[EXT];
      if (!Object.keys(view.extensions).length) delete view.extensions;
    }
    view.buffer = 0;
    view.byteOffset = length;
    view.byteLength = bytes.length;
    const isIndex = json.accessors.some((a) => a.bufferView === i && json.meshes.some((m) => m.primitives.some((p) => json.accessors[p.indices] === a)));
    if (isIndex) delete view.byteStride;
    parts.push(bytes, Buffer.alloc(align4(bytes.length) - bytes.length));
    length += align4(bytes.length);
  });
  json.buffers = [{ byteLength: length }];
  const drop = (list) => (list ?? []).filter((e) => e !== EXT);
  json.extensionsUsed = drop(json.extensionsUsed);
  json.extensionsRequired = drop(json.extensionsRequired);
  if (normals) {
    json.extensionsUsed = [...new Set([...json.extensionsUsed, QUANT])];
    json.extensionsRequired = [...new Set([...json.extensionsRequired, QUANT])];
  }
  if (!json.extensionsRequired.length) delete json.extensionsRequired;
  writeGlb(file, json, Buffer.concat(parts));
  execFileSync(process.execPath, [join('scripts', 'pack-models.mjs'), file], { stdio: 'ignore' });
  const after = statSync(file).size;
  return `${(before / 1e6).toFixed(2)} МБ → ${(after / 1e6).toFixed(2)} МБ (цвета: ${colors}, нормали: ${normals})`;
}

await MeshoptDecoder.ready;
const files = process.argv.slice(2).length ? process.argv.slice(2) : findModels(join('public', 'models'));
for (const file of files) console.log(`${file}: ${optimize(file)}`);
