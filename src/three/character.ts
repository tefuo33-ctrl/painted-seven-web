// Персонаж за столом: кубическая модель
// public/models/characters/male_base.glb (метры, рост ≈ 1.75 м, смотрит на +Z; описание частей и вещей —
// male_base.json рядом). Части тела — «пустышки»-шарниры M_pelvis, M_torso, M_head, M_thigh_R … :
// чтобы посадить персонажа, бёдра поворачиваются вперёд, голени — вниз. Лицо — один из наборов
// деталей M_face_<эмоция>__head: переключаем их, и персонаж улыбается, хмурится, удивляется.

import * as THREE from 'three';
import { HABITS, type Habit, type HabitFingers, habitFor, habitPoint, habitTrack } from './habits';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MALE_MODEL } from '../shared/skin';
import { createLoader } from './loader';
import { addRim, matte } from './shine';
import { softenNormals } from './softNormals';
import { METRE } from './table';
import { Behavior, type BehaviorOutput, type CharacterEvent, type FaceSet, type Feeling, type Gaze, type Personality, PERSONALITIES, Priority } from './behavior';

import { BLOOD_COLORS } from './blood';
import { GUN, recoil } from './gunshot';
export * from '../shared/skin';
import { type Skin, DEFAULT_SKIN, HAIRS, OUTFITS_MALE, SKIN_TONES, lipColorFor, lookOf, skinKey } from '../shared/skin';

/**
 * Модели персонажей (public/models/characters/<модель>.glb + .json): у каждого персонажа за столом
 * своя (Skin.model). Без неё — DEFAULT_MODEL. Адрес с «?model=male_base» сажает всех в одну модель —
 * для сравнения.
 */
const DEFAULT_MODEL = 'purple_suit';
const FORCED_MODEL = (() => {
  try {
    const wanted = new URLSearchParams(window.location.search).get('model');
    return wanted && /^[a-z0-9_]+$/.test(wanted) ? wanted : null;
  } catch {
    return null;
  }
})();
const modelBase = (model: string) => `${import.meta.env.BASE_URL}models/characters/${model}`;
function modelOf(skin: Skin): string {
  return FORCED_MODEL ?? (skin.model && /^[a-z0-9_]+$/.test(skin.model) ? skin.model : DEFAULT_MODEL);
}

/** Посадка предмета на голову (pink_glasses_fit.json): позиция, поворот (рад), масштаб в пространстве шарнира. */
export interface HeadFit {
  parent: string;
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
  /** Приставка к именам клипов под эту голову (повязка: «__male_base»). */
  clips?: string;
  /** Свои вещи персонажа, которые на это время прячутся; не задано — его очки. */
  hide?: string[];
}
export interface HeadFits {
  socket: string;
  default: HeadFit;
  characters: Record<string, HeadFit>;
}

/** Высота бёдер над полом, когда персонаж сидит (м): на сиденье стула с небольшим утоплением. */
const HIP_HEIGHT = 0.5;
/** Высота шарнира бёдер у стоящего персонажа (м), если в описании модели нет hip_m. */
const STANDING_HIP = 0.56;
/** Персонаж чуть меньше натуральной величины: за столом шириной 2.2 м четверо в полный рост тесны. */
const SCALE = 0.85;

interface Template {
  /** Модель как есть (детали не склеены): из неё собирается персонаж в нужном костюме. */
  scene: THREE.Object3D;
  /** Анимации рук (сделаны в Blender): hold, think, shuffle, deal. */
  clips: THREE.AnimationClip[];
  /** Средний цвет кожи в самой модели (линейный): от него пересчитывается выбранный цвет кожи. */
  skinBase: THREE.Color;
  /** Готовые персонажи из male_base.json: какие вещи надеты, цвета вещей и кожи. */
  characters: Record<string, CharacterPreset>;
  /**
   * Персонаж для всех, у кого свой не задан: в модели «настоящих вокселей» нет общего тела и костюмов,
   * только готовые персонажи. null — собирать из костюма, кожи и причёски (male_base).
   */
  defaultCharacter: string | null;
  /** Высота шарнира бёдер у стоящего персонажа (м). */
  hip: number;
  /** Вещи — одна сплошная поверхность (настоящие воксели): слои не утапливаем, иначе щели на стыках. */
  solid: boolean;
  /** Вещи только для одной позы (вещь → 'standing' | 'seated'). */
  posed: Record<string, 'standing' | 'seated'>;
  /** Хват карт этой модели (null — не загрузился). */
  grip: Grip | null;
  /**
   * Кисть-«кольцо» (как у человечка из конструктора): середина кольца, локально к M_hand_L / M_hand_R
   * (glTF, метры модели), ось кольца — z кисти. null — у модели обычная кисть, веер держит grip.
   */
  socket: { L: number[]; R: number[] } | null;
  model: string;
}

/** Перекраска материала модели: `tint` заменяет его цвет, `scale` умножает цвета вершин. */
type Paint = Map<string, { tint?: THREE.Color; scale?: THREE.Color }>;

/** Материалы кожи: само тело, веки и ямочки на лице. */
const SKIN_MATERIALS = ['Vox_BlockSkin', 'Vox_BlockLid', 'Vox_BlockDimple', 'Vox_BlockFold'];

/**
 * Слои одежды: чем больше число, тем «снаружи» вещь. Внутренние слои чуть утапливаются внутрь,
 * иначе совпадающие грани тела, рубашки и пиджака мерцали, просвечивая друг через друга.
 */
const LAYERS: Record<string, number> = {
  body: 0,
  shirt_body: 1,
  shirt_sleeves: 1,
  trousers_plain: 1,
  shoes_oxford: 1,
  hair_curly: 3,
  collar: 2,
  tie: 2,
  glasses_sunglasses: 3,
};
const OUTER_LAYER = 3;
/** На сколько метров утапливается каждый слой под следующим. */
const LAYER_GAP = 0.0015;
/** Части тела, целиком закрытые одеждой: их не рисуем (меньше работы и нет мерцания). */
const COVERED_BODY = /^M_body__(torso|pelvis|upperarm_[LR]|forearm_[LR]|thigh_[LR]|shin_[LR]|foot_[LR])$/;

/** Части лица по материалу деталей: их можно показывать из разных эмоций. */
type FaceFeature = 'brow' | 'eyes' | 'mouth';
const FEATURE_OF: Record<string, FaceFeature> = {
  Vox_BlockBrow: 'brow',
  Vox_BlockBrowHair: 'brow', // брови и усы цвета волос
  Vox_BlockFold: 'brow', // складки кожи у бровей
  Vox_BlockLid: 'eyes',
  Vox_BlockEyeWhite: 'eyes',
  Vox_BlockPupil: 'eyes',
  Vox_BlockLash: 'eyes', // ресницы: не меняются вместе с радужкой
  Vox_BlockMouth: 'mouth',
  Vox_BlockMouthIn: 'mouth',
  Vox_BlockTeeth: 'mouth',
  Vox_BlockDimple: 'mouth',
};

/** Один материал на всё тело: цвет каждой детали записан в её вершины. */
// Совсем матовый: с бликами (roughness < 1) под лампой персонажи блестели, будто стеклянные.
const BODY_MATERIAL = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, side: THREE.DoubleSide });
// Тень от персонажа считаем по задним граням: иначе на его же лице и волосах появлялись полосы («тень на себе»).
BODY_MATERIAL.shadowSide = THREE.BackSide;
/**
 * Потолок яркости персонажа (0…1). Белый костюм и лицо под лампой и фонарями становились ярче порога свечения
 * картинки (bloom 0.9) и «горели» белым пятном. Приглушаем плавно, начиная с BODY_SOFT_FROM, и сохраняя оттенок:
 * при жёстком потолке вся светлая кожа получалась одной яркости, и нос сливался с лицом.
 */
const BODY_MAX_LIGHT = 0.88;
const BODY_SOFT_FROM = 0.55;
BODY_MATERIAL.onBeforeCompile = (shader) => {
  addRim(shader); // контурный свет — до потолка яркости (shine.ts)
  const from = BODY_SOFT_FROM.toFixed(2);
  const room = (BODY_MAX_LIGHT - BODY_SOFT_FROM).toFixed(2);
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <opaque_fragment>',
    `{
      float peak = max(max(outgoingLight.r, outgoingLight.g), outgoingLight.b);
      if (peak > ${from}) outgoingLight *= (${from} + ${room} * (1.0 - exp((${from} - peak) / ${room}))) / peak;
    }
    #include <opaque_fragment>`,
  );
};
BODY_MATERIAL.customProgramCacheKey = () => 'character-matte';

/** Геометрия детали в координатах её шарнира, с цветом в вершинах (цвет вершин × цвет материала). */
export function bakePart(mesh: THREE.Mesh, inset: number, paint: Paint = new Map()): THREE.BufferGeometry {
  const source = mesh.geometry;
  const position = source.getAttribute('position');
  const normal = source.getAttribute('normal');
  const color = source.getAttribute('color');
  const material = mesh.material as THREE.MeshStandardMaterial;
  const recolor = paint.get(material.name);
  const tint = (recolor?.tint ?? material.color ?? new THREE.Color(1, 1, 1)).clone();
  // Оттенки вещи в вершинах поделены на `shade` (extras материала): основной цвет вещи — ровно выбранный,
  // а лацканы и полоски светлее его. Нет такого числа — оттенки как есть.
  if (recolor?.tint) tint.multiplyScalar((material.userData.shade as number | undefined) ?? 1);
  if (recolor?.scale) tint.multiply(recolor.scale);
  const count = position.count;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  // Утапливаем вершины не вдоль нормали своей грани, а вдоль средней нормали всех граней в этой
  // точке: иначе на каждом ребре кубика соседние грани расходились и в щель было видно насквозь.
  const shift = new Map<string, THREE.Vector3>();
  const keyOf = (i: number) => `${Math.round(position.getX(i) * 2000)},${Math.round(position.getY(i) * 2000)},${Math.round(position.getZ(i) * 2000)}`;
  if (inset > 0 && normal) {
    for (let i = 0; i < count; i++) {
      const key = keyOf(i);
      const sum = shift.get(key) ?? new THREE.Vector3();
      sum.x += normal.getX(i);
      sum.y += normal.getY(i);
      sum.z += normal.getZ(i);
      shift.set(key, sum);
    }
    for (const sum of shift.values()) {
      const length = sum.length();
      if (length < 1e-6) sum.set(0, 0, 0);
      else sum.divideScalar(length);
    }
    // Длина сдвига в точке — одна для всех её граней (иначе снова щель): такая, чтобы грань,
    // повёрнутая к средней нормали сильнее всех вбок, ушла внутрь на inset (у угла кубика — ×√3).
    const facing = new Map<string, number>();
    for (let i = 0; i < count; i++) {
      const key = keyOf(i);
      const along = shift.get(key)!;
      const dot = along.x * normal.getX(i) + along.y * normal.getY(i) + along.z * normal.getZ(i);
      facing.set(key, Math.min(facing.get(key) ?? 1, dot));
    }
    for (const [key, along] of shift) along.divideScalar(Math.max(0.5, facing.get(key) ?? 1));
  }
  for (let i = 0; i < count; i++) {
    // Значения читаем через getX…: в сжатых моделях они хранятся целыми числами.
    const nx = normal ? normal.getX(i) : 0;
    const ny = normal ? normal.getY(i) : 1;
    const nz = normal ? normal.getZ(i) : 0;
    const along = shift.get(keyOf(i));
    const dx = along ? along.x : nx;
    const dy = along ? along.y : ny;
    const dz = along ? along.z : nz;
    positions[i * 3] = position.getX(i) - dx * inset;
    positions[i * 3 + 1] = position.getY(i) - dy * inset;
    positions[i * 3 + 2] = position.getZ(i) - dz * inset;
    normals[i * 3] = nx;
    normals[i * 3 + 1] = ny;
    normals[i * 3 + 2] = nz;
    const r = (color ? color.getX(i) : 1) * tint.r;
    const g = (color ? color.getY(i) : 1) * tint.g;
    const b = (color ? color.getZ(i) : 1) * tint.b;
    // Не ярче 1 — уменьшаем цвет целиком, а не по каналам: иначе светлые полоски уходили в желтизну.
    const peak = Math.max(1, r, g, b);
    colors[i * 3] = r / peak;
    colors[i * 3 + 1] = g / peak;
    colors[i * 3 + 2] = b / peak;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (source.index) geometry.setIndex(Array.from(source.index.array as ArrayLike<number>));
  return geometry;
}

/** Меши вещи (деталь бывает одним мешем или группой из нескольких — по материалу на каждый). */
function itemMeshes(node: THREE.Object3D): { mesh: THREE.Mesh; matrix: THREE.Matrix4 }[] {
  node.updateMatrix();
  if ((node as THREE.Mesh).isMesh) return [{ mesh: node as THREE.Mesh, matrix: node.matrix.clone() }];
  return node.children.flatMap((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return [];
    mesh.updateMatrix();
    return [{ mesh, matrix: node.matrix.clone().multiply(mesh.matrix) }];
  });
}

/** Склеить детали в один меш с общим материалом. */
function mergeParts(parts: THREE.BufferGeometry[], name: string): THREE.Mesh | null {
  if (parts.length === 0) return null;
  const geometry = parts.length === 1 ? parts[0] : mergeGeometries(parts, false);
  if (!geometry) return null;
  const merged = new THREE.Mesh(geometry, BODY_MATERIAL);
  merged.name = name;
  merged.castShadow = true;
  // Свои тени на персонаже не нужны: на мелких кубиках лица они давали полосы.
  merged.receiveShadow = false;
  return merged;
}

/**
 * Все надетые детали у каждого шарнира — в один меш: было ~120 отдельных отрисовок на персонажа
 * (каждая пуговица, палец, кусок пиджака), с тремя персонажами игра заметно тормозила. Ненадетые вещи
 * удаляются; каждое лицо (эмоция) склеивается в свой меш — их переключаем.
 */
/** Цвет губ (спокойное лицо) и рта-черты (эмоции), линейные. */
interface Lips {
  lip: THREE.Color;
  line: THREE.Color;
}

/**
 * Перекраска рта одного лица: средний цвет его вершин становится цветом губ (светлый рот — губы,
 * тёмный — черта рта), оттенки внутри сохраняются. Нет губ или это не рот — `paint` как есть.
 */
function mouthPaint(mesh: THREE.Mesh, paint: Paint, lips: Lips | undefined): Paint {
  if (!lips || (mesh.material as THREE.Material).name !== 'Vox_BlockMouth') return paint;
  const color = mesh.geometry.getAttribute('color');
  if (!color || color.count === 0) return paint;
  const avg = new THREE.Color(0, 0, 0);
  for (let i = 0; i < color.count; i++) {
    avg.r += color.getX(i);
    avg.g += color.getY(i);
    avg.b += color.getZ(i);
  }
  avg.multiplyScalar(1 / color.count);
  const target = avg.r + avg.g + avg.b > 0.45 ? lips.lip : lips.line;
  const scale = new THREE.Color(target.r / Math.max(avg.r, 1e-4), target.g / Math.max(avg.g, 1e-4), target.b / Math.max(avg.b, 1e-4));
  return new Map(paint).set('Vox_BlockMouth', { scale });
}

/**
 * Соседние части тела (фаланги и кисть, рукав и кисть) одной толщины: их стенки лежали в одной плоскости,
 * и картинка мерцала. Каждая следующая часть чуть тоньше предыдущей — доли миллиметра, глазом не видно.
 */
const PART_RANK: [RegExp, number][] = [
  [/upperarm|thigh|pelvis/, 1],
  [/forearm|shin/, 2],
  [/hand|foot/, 3],
  [/thumbb/, 9],
  [/thumb/, 8],
  [/finger[13]b/, 6],
  [/finger[24]b/, 7],
  [/finger[13]/, 4],
  [/finger[24]/, 5],
];
const PART_INSET = 0.0003; // м модели на ступень
function insetPart(geometry: THREE.BufferGeometry, joint: string): void {
  const rank = PART_RANK.find(([pattern]) => pattern.test(joint))?.[1] ?? 0;
  if (rank === 0) return;
  geometry.computeBoundingBox();
  const center = geometry.boundingBox!.getCenter(new THREE.Vector3());
  const size = geometry.boundingBox!.getSize(new THREE.Vector3());
  const shrink = (length: number) => Math.max(0.9, 1 - (2 * rank * PART_INSET) / Math.max(length, 1e-3));
  geometry.translate(-center.x, -center.y, -center.z);
  geometry.scale(shrink(size.x), shrink(size.y), shrink(size.z));
  geometry.translate(center.x, center.y, center.z);
}

function mergeJoints(scene: THREE.Object3D, paint: Paint, solid = false, lips?: Lips): void {
  // Шарниры — «пустышки» M_<часть>; вещи на них называются M_<вещь>__<часть>.
  const joints: THREE.Object3D[] = [];
  scene.traverse((object) => {
    if (object.name.startsWith('M_') && !object.name.includes('__') && !(object as THREE.Mesh).isMesh) joints.push(object);
  });
  for (const joint of joints) {
    const parts: THREE.BufferGeometry[] = [];
    for (const node of [...joint.children]) {
      if (!node.name.includes('__')) continue; // вложенный шарнир
      if (node.name.startsWith('M_face_')) {
        // Лицо: детали раскладываем на брови, глаза и рот — их можно брать из разных эмоций
        // (так 11 нарисованных лиц дают все выражения), моргать и поднимать брови.
        // Черты лица — чуть под очками и волосами (иначе они просвечивали сквозь них).
        const features = new Map<FaceFeature, THREE.BufferGeometry[]>();
        for (const { mesh, matrix } of itemMeshes(node)) {
          const feature = FEATURE_OF[(mesh.material as THREE.Material).name] ?? 'mouth';
          const list = features.get(feature) ?? [];
          list.push(bakePart(mesh, LAYER_GAP, mouthPaint(mesh, paint, lips)).applyMatrix4(matrix));
          features.set(feature, list);
        }
        joint.remove(node);
        const group = new THREE.Group();
        group.name = node.name;
        for (const [feature, parts] of features) {
          const part = mergeParts(parts, `${node.name}__${feature}`);
          if (!part) continue;
          // Геометрия — вокруг своей середины: так глаза моргают и брови поднимаются на месте.
          part.geometry.computeBoundingBox();
          const center = part.geometry.boundingBox!.getCenter(new THREE.Vector3());
          part.geometry.translate(-center.x, -center.y, -center.z);
          part.position.copy(center);
          part.visible = false;
          group.add(part);
        }
        joint.add(group);
        continue;
      }
      joint.remove(node);
      if (!node.visible || COVERED_BODY.test(node.name)) continue;
      const item = node.name.slice(2, node.name.indexOf('__'));
      if (item.includes('glasses')) {
        // Свои очки — отдельным мешем (не в общий скелетный): их прячут, когда надеты розовые очки.
        const own = mergeParts(
          itemMeshes(node).map(({ mesh, matrix }) => bakePart(mesh, 0, paint).applyMatrix4(matrix)),
          node.name,
        );
        if (own) joint.add(own);
        continue;
      }
      const layer = item.startsWith('jacket') || item.startsWith('hair') ? OUTER_LAYER : LAYERS[item] ?? 1;
      for (const { mesh, matrix } of itemMeshes(node)) {
        parts.push(bakePart(mesh, solid ? 0 : (OUTER_LAYER - layer) * LAYER_GAP, paint).applyMatrix4(matrix));
      }
    }
    const merged = mergeParts(parts, `${joint.name}__merged`);
    if (merged) {
      // Свет — общий на всю деталь: ступеньки кубиков на рукавах и волосах больше не рябят.
      softenNormals(merged.geometry, 0.05, 0.7);
      insetPart(merged.geometry, joint.name);
      joint.add(merged);
    }
  }
}

/**
 * Склеенные куски тела у всех шарниров — в один SkinnedMesh, где каждая вершина целиком «пришита»
 * к своему шарниру (шарниры и есть кости скелета). Было ~26 отрисовок на персонажа (и ещё столько же
 * в проходе теней), стала одна. Лица остаются отдельными мешами — их видимость переключает эмоции.
 */
function skinJoints(scene: THREE.Object3D): void {
  scene.updateMatrixWorld(true);
  const toScene = scene.matrixWorld.clone().invert();
  const bones: THREE.Object3D[] = [];
  const parts: THREE.BufferGeometry[] = [];
  const merged: THREE.Mesh[] = [];
  scene.traverse((object) => {
    if (object.name.endsWith('__merged') && !object.name.startsWith('M_face_') && (object as THREE.Mesh).isMesh) merged.push(object as THREE.Mesh);
  });
  for (const mesh of merged) {
    const joint = mesh.parent!;
    let bone = bones.indexOf(joint);
    if (bone < 0) bone = bones.push(joint) - 1;
    const geometry = mesh.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(toScene, mesh.matrixWorld));
    const count = geometry.getAttribute('position').count;
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(count * 4).map((_, i) => (i % 4 === 0 ? bone : 0)), 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(count * 4).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
    parts.push(geometry);
  }
  if (parts.length === 0) return;
  // Склеивать можно только одинаково устроенные геометрии: либо все с индексами, либо все без.
  const indexed = parts.every((geometry) => geometry.index);
  const geometry = mergeGeometries(indexed ? parts : parts.map((part) => (part.index ? part.toNonIndexed() : part)), false);
  if (!geometry) return;
  for (const mesh of merged) {
    mesh.removeFromParent();
    mesh.geometry.dispose();
  }
  const body = new THREE.SkinnedMesh(geometry, BODY_MATERIAL);
  body.name = 'M_body__skinned';
  body.castShadow = true;
  body.receiveShadow = false;
  // Руки двигаются далеко от позы, в которой посчитана рамка меша: не отсекаем по ней.
  body.frustumCulled = false;
  scene.add(body);
  body.updateMatrixWorld(true);
  // Кости — шарниры модели; обратные матрицы считаются из их нынешнего (исходного) положения.
  body.bind(new THREE.Skeleton(bones as THREE.Bone[]), body.matrixWorld);
}

/**
 * Хват карт из Blender (assets/3d/scripts/characters/fit_grip.py → grip.json): как веер сидит в кулаке
 * и как колода лежит на левой ладони при раздаче. Координаты — glTF, локально к кисти, метры модели.
 */
interface Grip {
  fan: {
    base: { R: number[]; L: number[] };
    eyes: number[];
    front: number;
    tilt_in: number;
    step: number;
    max_spread: number;
    bury: number;
    gap: number;
    cardScale: number;
    /**
     * Карты зажаты поперёк ладони, как у людей: согнутые пальцы — на рубашках, большой палец — на лицах.
     * `at` — нижний угол карт в левой кисти (м; у правой x с обратным знаком).
     */
    pinch?: number[];
  };
  deck: { axisX: number[]; axisY: number[]; axisZ: number[]; origin: number[]; step: number[]; cardScale: number };
}
/**
 * Свой хват у модели (<модель>_grip.json: глаза и ладонь у персонажей разные), иначе общий grip.json.
 * Нет файла — сервер разработки отдаёт index.html с кодом 200, поэтому смотрим и на тип ответа.
 */
function loadGrip(model: string): Promise<Grip | null> {
  return fetch(`${modelBase(model)}_grip.json`)
    .then((response) => (response.ok && response.headers.get('content-type')?.includes('json') ? response : fetch(`${import.meta.env.BASE_URL}models/characters/grip.json`)))
    .then((response) => (response.ok ? (response.json() as Promise<Grip>) : null))
    .catch(() => null);
}

/** Поза карты в мире (как Pose в card3d.ts). */
export interface CardPose {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  scale: number;
}

const UP = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);
const AXIS_X = new THREE.Vector3(1, 0, 0);
const DEG = Math.PI / 180;
/** Веер в кисти-кольце (ringPose): низ карт ниже середины кольца, шаг стопки, раскрытие (градусы). */
const RING_BURY = 0.012; // м модели: кольцо 4 см вдоль оси — низ веера внутри него
const RING_GAP = 0.0018; // м модели: 9 карт — 1.6 см, отверстие кольца 2 см
const RING_INSET = 0.008; // м модели: угол карты чуть внутри отверстия (2 × 2 см)
const RING_STEP = 9;
const RING_SPREAD = 45;
/** Глаза держащего (glTF, локально к корню), если у модели нет своего grip.json. */
const RING_EYES = [0, 1.4, 0.1];

/** Готовый персонаж (male_base.json → characters): вещи, цвета по материалам Vox_Tint_<ключ>, кожа. */
interface CharacterPreset {
  items: string[];
  colors?: Record<string, string>;
  skin?: string;
}

/** Описание модели (<модель>.json рядом с .glb). */
interface ModelInfo {
  kind?: string;
  hip_m?: number;
  /** pose — вещь только для этой позы (юбка стоя и сидя): за столом — seated, в гардеробе — standing. */
  items: { item: string; objects: string[]; default: boolean; pose?: 'standing' | 'seated' }[];
  characters?: Record<string, CharacterPreset>;
  /** Середина кольца кисти (см. Template.socket). */
  hand_socket?: { L: number[]; R: number[] };
}

const templates = new Map<string, Promise<Template | null>>();

/** Загрузить модель один раз: скрыть вещи, которые не надеты по умолчанию (другие пиджаки, эмоции…). */
function loadTemplate(model: string): Promise<Template | null> {
  let template = templates.get(model);
  if (!template) {
    const base = modelBase(model);
    template = Promise.all([
      createLoader().loadAsync(`${base}.glb`),
      fetch(`${base}.json`).then((response) => response.json() as Promise<ModelInfo>),
      loadGrip(model),
      BOT_GLASSES[model] ? loadTemplate(MALE_MODEL) : null, // очки — с мужской модели
    ])
      .then(([gltf, info, grip, man]) => {
        if (man) fitGlasses(gltf.scene, model, man.scene);
        const hidden = new Set<string>();
        for (const item of info.items) if (!item.default) for (const name of item.objects) hidden.add(name);
        gltf.scene.traverse((object) => {
          if (hidden.has(object.name)) object.visible = false;
          const mesh = object as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          const material = mesh.material as THREE.MeshStandardMaterial;
          // Матовые материалы: полированные давали бы слепящие блики от лампы над столом.
          if (material.isMeshStandardMaterial) {
            material.roughness = Math.max(material.roughness, 0.7);
            material.metalness = 0;
          }
        });
        // Средний цвет кожи модели — чтобы перекрашивать её в выбранный оттенок.
        const sum = new THREE.Color(0, 0, 0);
        let count = 0;
        gltf.scene.traverse((object) => {
          const mesh = object as THREE.Mesh;
          if (!mesh.isMesh || (mesh.material as THREE.Material).name !== 'Vox_BlockSkin') return;
          const color = mesh.geometry.getAttribute('color');
          if (!color) return;
          for (let i = 0; i < color.count; i++) {
            sum.r += color.getX(i);
            sum.g += color.getY(i);
            sum.b += color.getZ(i);
            count++;
          }
        });
        const skinBase = count > 0 ? sum.multiplyScalar(1 / count) : new THREE.Color(0.7, 0.45, 0.3);

        const characters = info.characters ?? {};
        const hasBody = info.items.some((item) => item.item === 'body');
        return {
          scene: gltf.scene,
          skinBase,
          clips: gltf.animations,
          characters,
          defaultCharacter: hasBody ? null : Object.keys(characters)[0] ?? null,
          hip: typeof info.hip_m === 'number' ? info.hip_m : STANDING_HIP,
          solid: info.kind === 'truevox',
          posed: Object.fromEntries(info.items.flatMap((item) => (item.pose ? [[item.item, item.pose]] : []))),
          grip,
          socket: info.hand_socket ?? null,
          model,
        };
      })
      .catch((error) => {
        console.warn('Персонаж не загрузился — за столом никого не будет', error);
        return null;
      });
    templates.set(model, template);
  }
  return template;
}

/** Собранные модели по внешности (ключ — skinKey): одинаково одетые персонажи делят геометрию. */
const outfits = new Map<string, THREE.Object3D>();

/** Модель в нужном костюме, с нужным цветом кожи и с очками или без: детали склеены по шарнирам. */
function outfitKeyOf(loaded: Template, skin: Skin, seated: boolean): string {
  return `${loaded.model}:${seated ? 's' : 'u'}:${skinKey(skin)}`;
}

/** Сколько персонажей сейчас пользуется каждой собранной моделью. */
const outfitUsers = new Map<string, number>();
/** Сколько неиспользуемых собранных моделей держать про запас (вдруг внешность вернут). */
const SPARE_OUTFITS = 4;

function acquireOutfit(key: string): void {
  outfitUsers.set(key, (outfitUsers.get(key) ?? 0) + 1);
}

/**
 * Персонаж больше не пользуется моделью. Неиспользуемые модели сверх запаса освобождаются (геометрия
 * в видеокарте): у ботов в каждой партии новые цвета — без этого кэш рос бы всю игру.
 */
function releaseOutfit(key: string): void {
  outfitUsers.set(key, Math.max(0, (outfitUsers.get(key) ?? 1) - 1));
  const unused = [...outfits.keys()].filter((k) => (outfitUsers.get(k) ?? 0) === 0);
  for (const k of unused.slice(0, Math.max(0, unused.length - SPARE_OUTFITS))) {
    outfits.get(k)?.traverse((object) => (object as THREE.Mesh).isMesh && (object as THREE.Mesh).geometry.dispose());
    outfits.delete(k);
    outfitUsers.delete(k);
  }
}

function outfitModel(loaded: Template, skin: Skin, seated: boolean): THREE.Object3D {
  const key = outfitKeyOf(loaded, skin, seated);
  const ready = outfits.get(key);
  if (ready) return ready;
  const scene = assembleOutfit(loaded, skin, seated);
  skinJoints(scene);
  outfits.set(key, scene);
  return scene;
}

/** Как тёмные очки бота сидят на модели, где их нет: ширина, высота глаз и передняя сторона в системе головы (м). */
const BOT_GLASSES: Record<string, { width: number; y: number; front: number }> = {
  young_woman_cubes: { width: 0.262, y: 0.158, front: 0.158 },
  man_01: { width: 0.31, y: 0.193, front: 0.228 },
  man_02: { width: 0.31, y: 0.248, front: 0.23 },
  man_03: { width: 0.325, y: 0.17, front: 0.205 },
  man_04: { width: 0.34, y: 0.215, front: 0.23 },
  man_05: { width: 0.42, y: 0.12, front: 0.235 },
  woman_01: { width: 0.36, y: 0.12, front: 0.225 },
  woman_02: { width: 0.36, y: 0.185, front: 0.225 },
};
const GLASSES_NODE = 'M_glasses_sunglasses__head';

/** Те же очки, что у мужчины, уменьшенные под лицо этой модели. */
function fitGlasses(scene: THREE.Object3D, model: string, man: THREE.Object3D): void {
  const place = BOT_GLASSES[model];
  const head = scene.getObjectByName('M_head');
  const source = man.getObjectByName(GLASSES_NODE);
  if (!place || !head || !source) return;
  const inner = source.clone(true);
  inner.visible = true;
  inner.traverse((object) => {
    object.visible = true;
    object.name = 'glasses_part'; // имя вещи «M_…» — только у внешней группы, иначе часть примут за шарнир
  });
  inner.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(inner);
  const scale = place.width / (box.max.x - box.min.x);
  const holder = new THREE.Group();
  holder.name = GLASSES_NODE;
  holder.scale.setScalar(scale);
  holder.position.set((-(box.min.x + box.max.x) / 2) * scale, place.y - ((box.min.y + box.max.y) / 2) * scale, place.front - box.max.z * scale);
  // Детали — прямо в держатель: сборка модели видит только один уровень вложенности.
  for (const { mesh, matrix } of itemMeshes(inner)) {
    const part = new THREE.Mesh(mesh.geometry, mesh.material);
    part.applyMatrix4(matrix);
    holder.add(part);
  }
  head.add(holder);
}

/** Модель в нужном костюме, детали склеены по шарнирам (ещё без общего скелетного меша). */
function assembleOutfit(loaded: Template, skin: Skin, seated: boolean): THREE.Object3D {
  const preset =
    (skin.character ? loaded.characters[skin.character] : undefined) ??
    (loaded.defaultCharacter ? loaded.characters[loaded.defaultCharacter] : undefined);
  const outfit = OUTFITS_MALE[skin.suit] ?? OUTFITS_MALE[0];
  const hair = `hair_${(HAIRS[skin.hair] ?? HAIRS[0]).item}`;
  // Готовый персонаж надевает ровно свои вещи (например, рубашку без пиджака); иначе — костюм.
  const wear = new Set(preset ? preset.items : ['body', 'shirt_body', 'collar', outfit.jacket, 'trousers_plain', 'shoes_oxford', hair]);
  // Вещи для другой позы снимаем (за столом — юбка «сидя», в гардеробе — «стоя»).
  for (const [item, pose] of Object.entries(loaded.posed)) if (pose !== (seated ? 'seated' : 'standing')) wear.delete(item);
  if (!preset && outfit.tie !== null) wear.add('tie');
  // Тёмные очки — знак бота (skin.glasses ставит app.ts), они у любого бота. У игрока остаются только
  // свои очки персонажа, если они есть.
  const look = lookOf(loaded.model);
  const own = look.model === loaded.model ? look.ownGlasses : undefined;
  for (const item of [...wear]) if (item.includes('glasses') && (skin.glasses || item !== own)) wear.delete(item);
  if (skin.glasses) wear.add('glasses_sunglasses');
  const scene = loaded.scene.clone(true);
  scene.traverse((object) => {
    // Вещи называются M_<вещь>__<часть>; лица (эмоции) переключаются отдельно.
    if (!object.name.startsWith('M_') || !object.name.includes('__') || object.name.startsWith('M_face_')) return;
    object.visible = wear.has(object.name.slice(2, object.name.indexOf('__')));
  });
  const paint: Paint = new Map();
  if (preset) {
    for (const [name, color] of Object.entries(preset.colors ?? {})) paint.set(`Vox_Tint_${name}`, { tint: new THREE.Color(color) });
    // Цвета, выбранные игроком, — поверх цветов персонажа: костюм — пиджак и брюки, глаза — радужка
    // в чертах лица, кожа — ниже (как цвет кожи).
    for (const [name, color] of Object.entries(skin.colors ?? {})) {
      if (name === 'skin') continue;
      const tint = { tint: new THREE.Color(color) };
      if (name === 'suit') {
        paint.set('Vox_Tint_jacket', tint);
        paint.set('Vox_Tint_trousers', tint);
      } else paint.set(name === 'eyes' ? 'Vox_BlockPupil' : `Vox_Tint_${name}`, tint);
    }
    // Брови и усы (у моделей, где они цвета волос) красятся вместе с волосами.
    const hairPaint = paint.get('Vox_Tint_hair');
    if (hairPaint) paint.set('Vox_BlockBrowHair', hairPaint);
  } else {
    const suit = new THREE.Color(outfit.color);
    paint.set('Vox_Tint_jacket', { tint: suit });
    paint.set('Vox_Tint_trousers', { tint: suit });
    paint.set('Vox_Tint_shirt', { tint: new THREE.Color(outfit.shirt) });
    paint.set('Vox_Tint_shoes', { tint: new THREE.Color(outfit.shoes) });
    if (outfit.tie !== null) paint.set('Vox_Tint_tie', { tint: new THREE.Color(outfit.tie) });
  }
  // У готового персонажа кожа своя (или уже в цветах вершин) — цвет кожи игрока не применяем.
  const tone = skin.colors?.skin ?? (preset ? preset.skin : SKIN_TONES[skin.tone]?.color);
  if (tone !== undefined) {
    const target = new THREE.Color(tone);
    const scale = new THREE.Color(target.r / loaded.skinBase.r, target.g / loaded.skinBase.g, target.b / loaded.skinBase.b);
    for (const name of SKIN_MATERIALS) paint.set(name, { scale });
  }
  // Девушка: губы — по цвету кожи (на тёмной коже розовые губы сливались с лицом).
  let lips: Lips | undefined;
  if (look.gender === 'female' && look.model === loaded.model && !look.lipstick) {
    const skinColor = new THREE.Color(tone !== undefined ? tone : loaded.skinBase.getHex());
    const lip = new THREE.Color(lipColorFor(skinColor.getHex()));
    // Рот-черта (в эмоциях) темнее губ на светлой коже; на тёмной коже темнее — не видно, там он цвета губ.
    const line = skinColor.getHSL({ h: 0, s: 0, l: 0 }).l > 0.45 ? lip.clone().multiplyScalar(0.3) : lip.clone();
    lips = { lip, line };
  }
  mergeJoints(scene, paint, loaded.solid, lips);
  return scene;
}

/** Мои руки от первого лица (firstPerson.ts): рукав и кисть моего персонажа, точка хвата — в начале координат. */
export interface ArmPair {
  L: THREE.Object3D;
  R: THREE.Object3D;
  dispose(): void;
}

/** Как рука идёт к предмету в кадре: локоть снизу и сбоку, ладонь — к предмету, большой палец — ко мне. */
const ARM_DOWN = new THREE.Vector3(0.42, -0.9, 0.12);
const ARM_THUMB = new THREE.Vector3(0.1, 0.25, 1);

/** Собрать руки по внешности: пальцы согнуты хватом сигары (большой палец против указательного). */
export async function loadArms(skin: Skin): Promise<ArmPair | null> {
  const loaded = await loadTemplate(modelOf(skin));
  if (!loaded) return null;
  const scene = assembleOutfit(loaded, skin, true);
  const spec = CIGAR_GRIPS[loaded.model] ?? CIGAR_GRIPS.male_base;
  const make = (side: 'L' | 'R'): THREE.Object3D => {
    const mirror = side === 'R' ? -1 : 1;
    const root = new THREE.Group();
    const arm = scene.getObjectByName(`M_upperarm_${side}`);
    if (!arm) return root;
    arm.removeFromParent();
    arm.position.set(0, 0, 0);
    arm.quaternion.identity();
    for (const name of [`M_forearm_${side}`, `M_hand_${side}`]) arm.getObjectByName(name)?.quaternion.identity();
    for (const [name, e] of spec.fingers) arm.getObjectByName(`M_${name}_${side}`)?.rotation.set(e[0], e[1] * mirror, e[2] * mirror);
    // Оси кисти: пальцы — к −y, большой палец — к +z; у левой руки всё зеркально по x кадра.
    const y = ARM_DOWN.clone().multiply(new THREE.Vector3(-mirror, 1, 1)).normalize();
    const z = ARM_THUMB.clone().multiply(new THREE.Vector3(-mirror, 1, 1));
    const x = new THREE.Vector3().crossVectors(y, z).normalize();
    z.crossVectors(x, y);
    const holder = new THREE.Group();
    holder.add(arm);
    holder.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    const grip = new THREE.Vector3(spec.center[0] * mirror, spec.center[1], spec.center[2]);
    arm.getObjectByName(`M_hand_${side}`)?.localToWorld(grip);
    holder.position.copy(grip).negate(); // holder ещё в начале координат: grip уже с его поворотом
    root.add(holder);
    root.traverse((object) => (object.frustumCulled = false));
    return root;
  };
  const pair = { L: make('L'), R: make('R') };
  const free = (object: THREE.Object3D) => object.traverse((child) => (child as THREE.Mesh).isMesh && (child as THREE.Mesh).geometry.dispose());
  free(scene); // остальное тело не нужно
  return { ...pair, dispose: () => [pair.L, pair.R].forEach(free) };
}

/** Выражения лица, нарисованные в модели (наборы деталей M_face_<имя>__head). */
export type Emotion = FaceSet;
export type { CharacterEvent, Feeling, Gaze, Personality } from './behavior';

/** Чем заняты руки: тасует колоду, раздаёт или ничего особенного. */
/** Как тасует: рифл на столе, «из руки в руку» на весу или пачками на стол (strip). */
export type ShuffleStyle = 'riffle' | 'overhand' | 'strip';
export type Activity = `shuffle_${ShuffleStyle}` | 'deal' | null;

/** Анимации рук из модели: держит карты, задумался (рука у подбородка), тасует, раздаёт. */
type Clip = SitPose | Gesture | Throw | Empty | Exclude<Activity, null>;

/**
 * Как персонаж сидит (анимации pose_* из Blender) и в какой руке держит карты. Каждый сидит
 * по-своему и время от времени меняет позу; задумавшись — подпирает подбородок кулаком.
 */
type SitPose =
  | 'pose_r_thigh'
  | 'pose_r_rail'
  | 'pose_r_chin'
  | 'pose_r_slouch'
  | 'pose_r_drum'
  | 'pose_l_thigh'
  | 'pose_l_rail'
  | 'pose_l_chin'
  | 'pose_loser';
/** В какой руке карты. Свободная рука — на бедре, на бортике стола, под подбородком или на колене. */
const SIT_POSES: Record<SitPose, 'both' | 'L' | 'R'> = {
  pose_r_thigh: 'R', // карты в правой, левая лежит на бедре
  pose_r_rail: 'R', // карты в правой, левая на бортике стола
  pose_r_chin: 'R', // карты в правой, левым кулаком подпирает подбородок
  pose_r_slouch: 'R', // развалился: карты в правой, левая на колене
  pose_r_drum: 'R', // карты в правой, пальцами левой стучит по бортику
  pose_l_thigh: 'L',
  pose_l_rail: 'L',
  pose_l_chin: 'L',
  pose_loser: 'both', // проигрывает: обеими руками держит карты перед собой, локти согнуты
};
/** Обычные позы (по очереди меняются); «проигрывает» — только у того, у кого меньше всех очков. */
const POSE_NAMES = (Object.keys(SIT_POSES) as SitPose[]).filter((name) => name !== 'pose_loser');
/** Жест на пару секунд: почесать затылок левой рукой (карты в правой). */
type Gesture = 'gesture_scratch';
const GESTURE_SECONDS = 3.25;
/**
 * Бросок карты сверху вниз.
 * throwfree_l / throwfree_r (основные) — свободной рукой: веер остаётся в держащей руке, свободная
 * тянется к нему, берёт карту пальцами за верх веера (THROW_PICK), вытягивает, замахивается и бросает
 * (THROW_RELEASE), потом возвращается. Клип 40 кадров при 24 к/с; позы проверены в Blender без касаний.
 * throw_l / throw_r — прежний бросок той же рукой, что держит веер (если в модели нет новых клипов).
 */
type Throw = 'throw_r' | 'throw_l' | 'throwfree_r' | 'throwfree_l';
const THROW_SECONDS: Record<Throw, number> = { throw_r: 1, throw_l: 1, throwfree_r: 40 / 24, throwfree_l: 40 / 24 };
/** Свободная рука взяла карту из веера (с этого момента карта у неё в пальцах), секунды от начала клипа. */
const THROW_PICK = 11 / 24;
/** Карта вылетает из руки (секунды от начала броска свободной рукой). */
export const THROW_RELEASE = 24 / 24;
/** Насколько веер отклонён от вертикали: синус самого большого наклона назад (к глазам). */
const FAN_LEAN = 0.5;
/** Когда карты зажаты поперёк ладони, их держат ещё ровнее; кисть доворачивается к предплечью не больше чем на столько (рад). */
const PINCH_LEAN = 0.32;
const PINCH_FLEX = 0.5;
/** Угол карты: на столько (м) он заходит за складку ладони; середина веера чуть отклонена от большого пальца (рад). */
const PINCH_INSET = 0.012;
const PINCH_TILT = 0.3;
/** Пальцы в этом хвате (левая кисть, поворот вокруг z): согнуты поперёк ладони, большой прижимает карты спереди. */
const PINCH_FINGERS: readonly (readonly [string, number])[] = [
  ...[1, 2, 3, 4].flatMap((i) => [[`finger${i}`, -1.5] as const, [`finger${i}b`, -0.12] as const]),
  ['thumb', -1.45],
  ['thumbb', 0],
];
/**
 * Карты на столе, как в покере: пачка рубашкой вверх у края сукна, на ней ладонь; посмотреть — приподнять ближний
 * край большим пальцем. Середина пачки — от центра стола (ед. игры), шаг карт обычно и когда смотрит, наклон (рад).
 */
const POKER = { fromCenter: 6.05, step: 0.1, peekStep: 0.17, lift: 0.62, lean: 0.2 };
const POKER_FINGERS: readonly (readonly [string, number])[] = [1, 2, 3, 4].flatMap((i) => [[`finger${i}`, -0.12] as const, [`finger${i}b`, -0.2] as const]);
/** Пальцы в жестах-привычках (левая кисть, поворот вокруг z) и где их кончики в кисти (м). */
const HABIT_FINGERS: Record<HabitFingers, { bend: readonly (readonly [string, number])[]; tip: readonly [number, number, number] }> = {
  pinch: {
    bend: [...[1, 2, 3].flatMap((i) => [[`finger${i}`, -0.9] as const, [`finger${i}b`, -0.9] as const]), ['finger4', -0.55], ['finger4b', -0.35], ['thumb', -0.75], ['thumbb', 0.2]],
    tip: [-0.055, -0.1, 0.03],
  },
  point: {
    bend: [...[1, 2, 3].flatMap((i) => [[`finger${i}`, -1.35] as const, [`finger${i}b`, -1.4] as const]), ['finger4', -0.1], ['finger4b', -0.1], ['thumb', -1.1], ['thumbb', 0]],
    tip: [-0.01, -0.125, 0.035],
  },
  soft: { bend: [...[1, 2, 3, 4].flatMap((i) => [[`finger${i}`, -0.25] as const, [`finger${i}b`, -0.2] as const]), ['thumb', -0.3], ['thumbb', 0]], tip: [-0.03, -0.1, 0] },
};
const FREE_THROWS = new Set<Throw>(['throwfree_r', 'throwfree_l']);
/** Во сколько раз быстрее клипа играем бросок: персонаж бросает резко, без долгого замаха. */
export const THROW_SPEED = 1.8;
/** Карт на руках не осталось: руки убраны со стола — на бёдрах или сцеплены на животе. */
type Empty = 'empty_lap' | 'empty_belly';
const EMPTY_POSES: Empty[] = ['empty_lap', 'empty_belly'];
/** Разовые движения: играются один раз и держат последний кадр, пока гаснут. */
const ONE_SHOT = new Set<Clip>(['throw_r', 'throw_l', 'throwfree_r', 'throwfree_l', 'gesture_scratch']);
/** Клипы шаблона, у которых уже убраны лишние ключи (шаблон один на всех персонажей). */
const OPTIMIZED = new WeakSet<THREE.AnimationClip>();
/**
 * Скорость смены веса клипа (1/с, для плавного затухания): чем больше, тем быстрее переход.
 * ≈ 3 / длительность перехода. Человек меняет позу на стуле не спеша (~0.9 с), за дело берётся
 * быстрее (~0.35 с), а бросок — резкое движение (вход ~0.15 с, выход ~0.25 с).
 */
const FADE_RATE = { pose: 3.3, empty: 5, activity: 8.5, gesture: 8.5, throwIn: 20, throwOut: 12 };
const CLIPS: Clip[] = [...POSE_NAMES, 'pose_loser', 'gesture_scratch', 'throw_r', 'throw_l', 'throwfree_r', 'throwfree_l', ...EMPTY_POSES, 'shuffle_riffle', 'shuffle_overhand', 'shuffle_strip', 'deal'];
/** Голова за делом опускается — смотрит на руки (рад). */
/**
 * Середина ладони в координатах кисти (метры модели, ось y модели — вверх): чуть ниже запястья
 * и на 2 см перед ладонью — там лежат карты. Ладонь правой смотрит на +x, левой — на −x.
 */
const PALM_R = new THREE.Vector3(0.02, -0.045, 0.01);
const PALM_L = new THREE.Vector3(-0.02, -0.045, 0.01);

/** Суставы, к которым код добавляет поворот поверх анимации (корпус, IK рук) — каждый кадр от позы клипа. */
const ARM_RESTORE = [
  'M_torso',
  ...(['L', 'R'] as const).flatMap((s) => [
    `M_upperarm_${s}`,
    `M_forearm_${s}`,
    `M_hand_${s}`,
    `M_thumb_${s}`,
    `M_thumbb_${s}`,
    ...[1, 2, 3, 4].flatMap((i) => [`M_finger${i}_${s}`, `M_finger${i}b_${s}`]),
  ]),
];

/**
 * Как персонаж держит сигару: где середина сигары в кисти и как согнуты пальцы. Записано для левой
 * кисти (метры модели, оси кисти: пальцы — к −y, ладонь — к −x, большой палец — к +z); у правой x и
 * повороты вокруг y и z — с обратным знаком. Сигара лежит вдоль оси z кисти, мундштук — со стороны
 * большого пальца. Положение и пальцы подобраны перебором по кубикам модели: сигара зажата между
 * большим и указательным (и средним) пальцами — они касаются её, но ни один кубик руки не заходит внутрь.
 */
interface CigarGrip {
  center: readonly [number, number, number];
  /** Откуда сигара входит в хват (направление в кисти): с открытой стороны, мимо пальцев. */
  approach: readonly [number, number, number];
  fingers: readonly (readonly [string, readonly [number, number, number]])[];
}
/** Убит: за сколько падает и замирает (с). */
const DEAD_FALL = 1.15;
/** Убит: как голова лежит на столе — наклон от вертикали (рад), поворот щекой и крен. */
const DEAD_HEAD = { pitch: 1.42, yaw: 0.3, roll: 0.12 };
/** Убит: куда смотрят части руки — наружу, вверх, вперёд (в осях персонажа, для левой руки). */
const DEAD_ARMS: readonly (readonly [string, number, number, number])[] = [['M_upperarm', 0.75, -0.4, 0.5], ['M_forearm', -0.1, -0.12, 1], ['M_hand', -0.25, -0.02, 1]];

const CIGAR_GRIPS: Record<string, CigarGrip> = {
  male_solid: {
    center: [-0.09, -0.12, -0.011],
    approach: [-1, 0, 0],
    fingers: [
      ['finger4', [0, 0, -0.4]],
      ['finger3', [0, 0, -0.4]],
      ['finger2', [0, 0, -1.6]],
      ['finger1', [0, 0, -1.6]],
      ['thumb', [-0.6, 0, 0.2]],
    ],
  },
  young_woman_cubes: {
    center: [-0.035, -0.135, -0.011],
    approach: [-1, 0, 0],
    fingers: [
      ['finger4', [0, 0, -1.0]],
      ['finger4b', [0, 0, -0.4]],
      ['finger3', [0, 0, -1.0]],
      ['finger3b', [0, 0, -0.4]],
      ['finger2', [0, 0, -1.4]],
      ['finger2b', [0, 0, -1.61]],
      ['finger1', [0, 0, -1.4]],
      ['finger1b', [0, 0, -1.61]],
      ['thumb', [-0.2, 0, 0.2]],
      ['thumbb', [0, 0, 0]],
    ],
  },
  // Пальцы короткие и толстые, сигару не обхватывают: она зажата между средними пальцами снизу и большим
  // сверху. Посчитано по кубикам кисти: зазоры до миллиметра, внутрь ничего не заходит.
  man_01: {
    center: [-0.0564, -0.0687, 0.01],
    approach: [-1, 0, 0],
    fingers: [
      ...['finger1', 'finger2', 'finger3', 'finger4'].flatMap((name) => [
        [name, [0, 0, -0.915]] as const,
        [`${name}b`, [0, 0, -0.23]] as const,
      ]),
      ['thumb', [0, 0, -2.054]],
      ['thumbb', [0, 0, 0.602]],
    ],
  },
  // Сигара лежит на согнутых пальцах, у ладони, большой палец прижимает её сверху. Посчитано по кубикам
  // кисти: до ладони, пальцев и большого пальца — по полмиллиметра, внутрь ничего не заходит.
  man_03: {
    center: [-0.055, -0.061, 0],
    approach: [-1, 0, 0],
    fingers: [
      ...['finger1', 'finger2', 'finger3', 'finger4'].flatMap((name) => [
        [name, [0, 0, -0.46]] as const,
        [`${name}b`, [0, 0, -1.627]] as const,
      ]),
      ['thumb', [0, 0, -1.6]],
      ['thumbb', [0, 0, 0]],
    ],
  },
};
// male_base — тот же скелет, но кубики кисти чуть другие: сигара на 6 мм ближе к ладони и на 2,5 мм выше.
CIGAR_GRIPS.male_base = { ...CIGAR_GRIPS.male_solid, center: [-0.084, -0.1175, -0.011] };
CIGAR_GRIPS.man_02 = CIGAR_GRIPS.man_01; // кисти одинаковые
CIGAR_GRIPS.man_04 = CIGAR_GRIPS.man_01;
CIGAR_GRIPS.man_05 = CIGAR_GRIPS.man_01;
CIGAR_GRIPS.woman_01 = CIGAR_GRIPS.man_01;
CIGAR_GRIPS.woman_02 = CIGAR_GRIPS.man_01;
/**
 * Кисть-«лего» (кольцо «C», пальцы не гнутся, отверстие 2 см — сигара толщиной 4,7 см в него не входит):
 * сигара прижата снаружи к прорези кольца, под его серединой (сдвиг от середины кольца, левая кисть).
 */
const LEGO_CIGAR = [-0.01, -0.0925, 0] as const;
const LEGO_APPROACH = [-1, -1, 0] as const;
/** Сигара в кисти: её ось x — вдоль −z кисти (мундштук −x к большому пальцу), y сигары — y кисти. */
const CIGAR_IN_HAND = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
/** Откуда сигара входит в хват (м модели персонажа, от точки хвата прочь от запястья). */
const CIGAR_APPROACH = 0.1;
/** Сигара (м модели предмета): мундштук — на x = −0.12 от её середины, толщина 4 см. */
const CIGAR_MOUTH_END = 0.12;
const CIGAR_HALF_WIDTH = 0.02;
/**
 * Затяжка (секунды от того мига, когда рука берёт сигару): сигара поднимается навстречу руке (take),
 * рука подносит её ко рту (raise), затяжка, рука опускается к груди (lower → chest), выдох изо рта
 * (exhale), рука протягивает сигару обратно (give) и отпускает (release) — дальше её кладут.
 * Клип Cigar_Puff (вспышка огонька на 1.1 с) начинается на puffClip — вспышка приходится на затяжку.
 */
export const CIGAR_SMOKE = {
  take: 0.8,
  raise: 1.5,
  lower: 2.4,
  chest: 3.0,
  give: 3.6,
  release: 4.3,
  inhale: [1.55, 2.4],
  exhale: 2.55,
  puffClip: 0.9,
} as const;
/**
 * Куда персонаж подносит сигару (м модели предмета, от середины рта): огонёк смотрит вперёд (aimFace),
 * вниз (aimDown) и наружу (aimOut); мундштук на gap впереди губ. Опущенная рука — сигара на chest*
 * ниже, впереди и снаружи от позы у рта.
 */
export const CIGAR_POSE = {
  gap: 0.003,
  aimFace: 0.9,
  aimDown: 0.15,
  aimOut: 0.2,
  chestDown: 0.12,
  chestForward: 0.2,
  chestOut: 0.15,
  /** Насколько вперёд выгибается путь ко рту и от рта. */
  arc: 0.1,
  arcOut: 0.12,
  arcUp: 0.04,
  /** Насколько выше сигары тянется рука, когда берёт её. */
  takeLift: 0.06,
  /** Насколько выше точки захвата рука отдаёт сигару обратно. */
  giveLift: 0.18,
};
const smoothstep = (k: number): number => {
  const x = Math.min(1, Math.max(0, k));
  return x * x * (3 - 2 * x);
};
const CIGAR_ROLLS = [0, 1, 2, 3].map((i) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (i * Math.PI) / 2));
/** Кубики крови на груди убитого (общие на всех). */
let woundBox: THREE.BoxGeometry | null = null;
let woundMaterials: THREE.Material[] | null = null;
/** Общая геометрия румянца (одна на всех). */
let blushBox: THREE.BoxGeometry | null = null;

const WORK_HEAD: Record<Exclude<Activity, null>, number> = {
  shuffle_riffle: 0.3,
  shuffle_overhand: 0.2,
  shuffle_strip: 0.3,
  deal: 0.15,
};

const EMOTIONS: Emotion[] = [
  'neutral',
  'smile',
  'laugh',
  'angry',
  'sad',
  'surprised',
  'smirk',
  'unimpressed',
  'furious',
  'shocked',
  'confident',
];

export class Character {
  readonly group = new THREE.Group();
  /** Точка у кистей: отсюда расходится веер карт. */
  readonly handAnchor = new THREE.Object3D();
  /** Модель в метрах → в единицах игры; развёрнута лицом к столу. */
  private root = new THREE.Group();
  private joints = new Map<string, THREE.Object3D>();
  /** Части лица каждой нарисованной эмоции: брови, глаза, рот (показываются независимо). */
  private faces = new Map<Emotion, Partial<Record<FaceFeature, THREE.Mesh>>>();
  /** Какие части лица видны сейчас и их исходное место (брови поднимаются, глаза моргают от него). */
  private shownFace: Partial<Record<FaceFeature, THREE.Mesh>> = {};
  private faceHome = new Map<THREE.Mesh, THREE.Vector3>();
  /** Лицо меняется не всё разом: брови, через мгновение глаза, потом рот. */
  private faceSince = 0;
  private faceFeeling: Feeling | null = null;
  private browLift = 0;
  /** Характер, эмоции, взгляд, моргание — решает Behavior, модель только показывает. */
  behavior: Behavior;
  /** Что поведение решило на этот кадр. */
  private mind: BehaviorOutput | null = null;
  private rest = new Map<string, THREE.Euler>();
  private torsoY = 0;
  private targetYaw = 0;
  private phase = Math.random() * 10;
  private anchorTemp = new THREE.Vector3();
  /** Чем заняты руки. */
  private activity: Activity = null;
  /** Анимации рук и их вес (0…1): между ними плавный переход. */
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<Clip, THREE.AnimationAction>();
  private weights = new Map<Clip, number>();
  /** Наклоны корпуса и головы сейчас (плавно догоняют нужные). */
  private lean = { torso: 0, head: 0, tilt: 0 };
  private anchorTemp2 = new THREE.Vector3();
  /** В каком кулаке веер сейчас (считается в update). */
  private fanSide: 'L' | 'R' = 'R';
  // Временные объекты для fanPose / deckPose: каждый кадр ничего не создаём, кроме результата.
  private scaleTemp = new THREE.Vector3();
  private fanPivot = new THREE.Vector3();
  private fanEyes = new THREE.Vector3();
  private fanAxis = new THREE.Vector3();
  private fanNormal = new THREE.Vector3();
  private fanAcross = new THREE.Vector3();
  private fanBasis = new THREE.Matrix4();
  private fanTwist = new THREE.Quaternion();
  /**
   * Поворот суставов, к которым код добавляет движение поверх анимации, — каким его сделала анимация.
   * three.js переписывает сустав, только когда значение анимации меняется; без возврата к нему наши
   * добавки копились бы кадр за кадром (корпус уезжал вбок и назад, персонаж «сползал» под стол).
   */
  private animated = new Map<string, THREE.Quaternion>();
  /** Как сидит сейчас и через сколько секунд сменит позу. */
  private sitPose: SitPose = POSE_NAMES[Math.floor(Math.random() * POSE_NAMES.length)];
  /** Проигрывает (меньше всех очков) — сидит, держа карты обеими руками перед собой. */
  private losing = false;
  /** Идёт жест (почесать затылок) и сколько секунд ему осталось. */
  private gestureClip: Gesture | null = null;
  private gestureLeft = 0;
  /** Идёт бросок карты (какой рукой) и сколько секунд ему осталось. */
  private throwClip: Throw | null = null;
  private throwLeft = 0;
  /** В какой руке веер во время броска (при броске свободной рукой он там и остаётся). */
  private throwHolder: 'L' | 'R' = 'R';
  /** Карт на руках нет — сидит без них, в своей позе «без карт». */
  private empty = false;
  private emptyPose: Empty = EMPTY_POSES[Math.floor(Math.random() * EMPTY_POSES.length)];
  private poseLeft = 18 + Math.random() * 22;
  /** Играет «по-покерному»: карты лежат на столе. Доли: карты на столе, рука на них, край приподнят, хват веера. */
  private poker = false;
  private pokerCards = 0;
  private pokerHand = 0;
  private pokerPeek = 0;
  private pinch = 0;
  private pinchFace = new THREE.Vector3();
  private pkFar = new THREE.Vector3();
  private pkAlong = new THREE.Vector3();
  private pkFace = new THREE.Vector3();
  private pkAcross = new THREE.Vector3();
  private pkWrist = new THREE.Vector3();
  private pkTurn = new THREE.Quaternion();
  /**
   * Предмет в руке (сигара): свободная от карт рука тянется к точке `reach` (мир) — плечо и локоть
   * поворачиваются поверх анимации (IK из двух костей). Вес плавно растёт и гаснет.
   */
  private reachSide: 'L' | 'R' = 'L';
  private reachTarget = new THREE.Vector3();
  /** Как повернуть кисть (мир) — или null: поворот кисти остаётся из анимации. */
  private reachTurn: THREE.Quaternion | null = null;
  private reachQuat = new THREE.Quaternion();
  private reachWant = false;
  private reachWeight = 0;
  /** Доля пути руки к цели без сглаживания (0…1); reachWeight — она же с плавным разгоном и торможением. */
  private reachLinear = 0;
  /** Сигара в руке: какая рука, сам предмет (Cigar_Body) и секунды затяжки (CIGAR_SMOKE). */
  private cigar: { side: 'L' | 'R'; object: THREE.Object3D; phase: number } | null = null;
  /** Хват сигары этой модели для каждой руки: середина сигары в кисти и пальцы → их поворот. */
  private cigarGrips: Record<'L' | 'R', { center: THREE.Vector3; approach: THREE.Vector3; fingers: [THREE.Object3D, THREE.Quaternion][] }> | null = null;
  /** Насколько сигара в руке (0 — там, где её поставила анимация предмета, 1 — зажата в пальцах). */
  private cigarHold = 0;
  /** Поза, в которой он взял сигару (пока сигара в руке, поза не меняется), и поза прошлого кадра. */
  private cigarSit: SitPose | null = null;
  private lastSit: SitPose = 'pose_r_thigh';
  private cgPos = new THREE.Vector3();
  private cgPos2 = new THREE.Vector3();
  private cgQuat = new THREE.Quaternion();
  private cgQuat2 = new THREE.Quaternion();
  private cgParent = new THREE.Quaternion();
  private cgMouth = new THREE.Vector3();
  private cgFace = new THREE.Vector3();
  private cgOut = new THREE.Vector3();
  private cgAim = new THREE.Vector3();
  private cgUp = new THREE.Vector3();
  private cgMat = new THREE.Matrix4();
  private hgTakePos = new THREE.Vector3();
  private hgTakeQuat = new THREE.Quaternion();
  private hgMouthPos = new THREE.Vector3();
  private hgMouthQuat = new THREE.Quaternion();
  private hgChestPos = new THREE.Vector3();
  private hgA = new THREE.Vector3();
  private hgB = new THREE.Vector3();
  private hgC = new THREE.Vector3();
  private hgD = new THREE.Vector3();
  /** Затяжка: глаза прикрыты (0…1, плавно). */
  private inhaleWant = false;
  private inhale = 0;
  /** «Навеселе» после виски: сколько секунд осталось и на сколько всего. */
  private drunkLeft = 0;
  private drunkTotal = 0;
  /** Румянец на щеках (два розовых плоских кубика у головы), создаётся при первом виски. */
  private blush: THREE.Mesh[] = [];
  private blushMaterial: THREE.MeshBasicMaterial | null = null;
  /** Рот: деталь «рот» спокойного лица и середина её кубиков (в её системе координат). */
  private mouthMesh: THREE.Mesh | null = null;
  private mouthLocal = new THREE.Vector3();
  /**
   * Рот на поверхности лица (в системе головы, лицо смотрит на +z головы): середина детали «рот» по
   * высоте и ширине, а по глубине — её передний край (середина детали лежит под поверхностью лица).
   */
  private mouthHead = new THREE.Vector3();
  // Временные объекты IK и рта (каждый кадр ничего не создаём).
  private ikA = new THREE.Vector3();
  private ikB = new THREE.Vector3();
  private ikC = new THREE.Vector3();
  private ikT = new THREE.Vector3();
  private ikDir = new THREE.Vector3();
  private ikPole = new THREE.Vector3();
  private ikWant = new THREE.Vector3();
  private ikQ = new THREE.Quaternion();
  private ikQ2 = new THREE.Quaternion();
  private ikParent = new THREE.Quaternion();
  private ikFrom = new THREE.Quaternion();

  /** Привычка, которую он сейчас делает: какой рукой, секунда, началось ли лицо; через сколько следующая сама. */
  private habit: { act: Habit; side: 'L' | 'R'; time: number; mood: boolean } | null = null;
  private habitWait = 25 + Math.random() * 50;
  private habitWeight = 0;
  private habitShape: HabitFingers = 'soft';
  /** Очки на лице (мировые или тёмные) и их исходное место: жест их сдвигает. */
  private faceGlasses: { node: THREE.Object3D; home: THREE.Vector3 }[] = [];
  private hbTip = new THREE.Vector3();
  private hbTurn = new THREE.Quaternion();
  private hbX = new THREE.Vector3();
  private hbY = new THREE.Vector3();
  private hbZ = new THREE.Vector3();
  private hbMat = new THREE.Matrix4();

  private seated: boolean;
  private skin: Skin;
  private model: THREE.Object3D | null = null;
  /** Хват карт модели этого персонажа. */
  private grip: Grip | null = null;
  private socket: { L: number[]; R: number[] } | null = null;

  /** `skin` — костюм, цвет кожи и очки; `seated` — сидит за столом (иначе стоит, как в гардеробе). */
  constructor(skin: Skin = DEFAULT_SKIN, seated = true, personality: Personality = PERSONALITIES[0]) {
    this.behavior = new Behavior(personality);
    this.seated = seated;
    this.skin = skin;
    this.root.scale.setScalar(METRE * SCALE);
    // Модель смотрит на +Z, а за столом «вперёд» — это -Z.
    this.root.rotation.y = Math.PI;
    this.root.position.y = seated ? (HIP_HEIGHT - STANDING_HIP * SCALE) * METRE : 0;
    this.group.add(this.root);
    // Веер — перед грудью, у кистей (в метрах модели).
    this.handAnchor.position.set(-0.12, 0.8, 0.34);
    this.root.add(this.handAnchor);
    this.mount();
  }

  /** Пустышка с предметом на голове (розовые очки) и спрятанные на это время свои очки. */
  private headSocket: THREE.Object3D | null = null;
  private hiddenForHead: THREE.Object3D[] = [];

  /** Ключ собранной модели, которой сейчас пользуется персонаж (для освобождения кэша). */
  private outfitKey: string | null = null;

  /**
   * Персонаж больше не нужен (новая рассадка): освободить его скелет (текстура костей в видеокарте)
   * и отпустить собранную модель — её геометрия общая с кэшем, кэш сам решает, когда её освободить.
   */
  dispose(): void {
    this.skin = { ...this.skin }; // недогруженная модель уже не встанет (mount проверяет внешность)
    this.mixer?.stopAllAction();
    if (this.model) {
      this.mixer?.uncacheRoot(this.model);
      this.model.traverse((object) => (object as THREE.SkinnedMesh).isSkinnedMesh && (object as THREE.SkinnedMesh).skeleton.dispose());
      this.model.removeFromParent();
      this.model = null;
    }
    if (this.outfitKey) releaseOutfit(this.outfitKey);
    this.outfitKey = null;
    this.blushMaterial?.dispose();
    this.blushMaterial = null;
    this.blush = [];
  }

  /** Поставить модель с текущей внешностью (после загрузки или смены костюма). */
  private mount(): void {
    const skin = this.skin;
    void loadTemplate(modelOf(skin)).then((loaded) => {
      if (!loaded || skin !== this.skin) return; // пока грузилось, внешность уже сменили
      const previous = this.model;
      if (previous) {
        this.root.remove(previous);
        // У клона свой скелет с текстурой костей — её надо освободить, иначе каждая смена внешности
        // (у ботов — каждая новая партия) оставляла текстуру в видеокарте.
        previous.traverse((object) => (object as THREE.SkinnedMesh).isSkinnedMesh && (object as THREE.SkinnedMesh).skeleton.dispose());
      }
      if (this.outfitKey) releaseOutfit(this.outfitKey);
      // Высота бёдер у каждой модели своя: иначе персонаж тонул бы в стуле или висел над ним.
      if (this.seated) this.root.position.y = (HIP_HEIGHT - loaded.hip * SCALE) * METRE;
      // Клон со своим скелетом: кости нового персонажа — его собственные шарниры.
      this.outfitKey = outfitKeyOf(loaded, skin, this.seated);
      const model = cloneSkinned(outfitModel(loaded, skin, this.seated));
      acquireOutfit(this.outfitKey);
      this.grip = loaded.grip;
      this.socket = loaded.socket;
      this.model = model;
      this.joints.clear();
      this.faces.clear();
      this.rest.clear();
      this.root.add(model);
      model.traverse((object) => {
        if (object.name.startsWith('M_') && !object.name.includes('__') && !(object as THREE.Mesh).isMesh) this.joints.set(object.name, object);
        for (const emotion of EMOTIONS) {
          if (object.name !== `M_face_${emotion}__head`) continue;
          object.visible = true; // видимость — у частей лица
          const parts: Partial<Record<FaceFeature, THREE.Mesh>> = {};
          for (const child of object.children) {
            const feature = child.name.slice(child.name.lastIndexOf('__') + 2) as FaceFeature;
            parts[feature] = child as THREE.Mesh;
            child.visible = false;
            this.faceHome.set(child as THREE.Mesh, child.position.clone());
          }
          this.faces.set(emotion, parts);
        }
      });
      this.habit = null;
      this.faceGlasses = [];
      model.traverse((object) => {
        if (/^M_[a-z0-9_]*glasses/.test(object.name)) this.faceGlasses.push({ node: object, home: object.position.clone() });
      });
      if (this.seated) {
        this.joint('M_thigh_L').rotation.x = -1.3;
        this.joint('M_thigh_R').rotation.x = -1.3;
        this.joint('M_shin_L').rotation.x = 1.22;
        this.joint('M_shin_R').rotation.x = 1.22;
      }
      // Исходная поза каждого шарнира: от неё отсчитываются все движения.
      for (const [name, joint] of this.joints) this.rest.set(name, joint.rotation.clone());
      // Анимации рук: все играют всё время, видна та, у которой вес 1 (переходы — плавной сменой весов).
      // Прежняя модель (до смены костюма) больше не анимируется — освобождаем её кэш в mixer.
      if (this.mixer) {
        this.mixer.stopAllAction();
        if (previous) this.mixer.uncacheRoot(previous);
      }
      this.mixer = new THREE.AnimationMixer(model);
      this.animated.clear();
      this.actions.clear();
      for (const clip of loaded.clips) {
        const name = clip.name as Clip;
        if (!CLIPS.includes(name)) continue;
        // Лишние ключи (одинаковые подряд) убираем один раз на весь шаблон: меньше работы каждый кадр.
        if (!OPTIMIZED.has(clip)) {
          clip.optimize();
          OPTIMIZED.add(clip);
        }
        const action = this.mixer.clipAction(clip);
        if (ONE_SHOT.has(name)) {
          // Бросок и жест — один раз и замереть в конце: пока клип плавно гаснет, рука не начинает
          // движение заново (раньше после броска она ещё раз дёргалась вверх).
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = true;
        } else {
          action.setLoop(THREE.LoopRepeat, Infinity);
        }
        action.play();
        const weight = this.weights.get(name) ?? (name === this.sitPose ? 1 : 0);
        this.weights.set(name, weight);
        action.setEffectiveWeight(weight);
        if (name.startsWith('pose_') || name.startsWith('empty_')) {
          // У разных персонажей «дыхание» рук не синхронно: своя фаза и чуть свой темп.
          action.time = Math.random() * clip.duration;
          action.setEffectiveTimeScale(0.9 + Math.random() * 0.2);
        }
        this.actions.set(name, action);
      }
      this.torsoY = this.joint('M_torso').position.y;
      // Рот — середина детали «рот» спокойного лица (дым выдоха выходит отсюда).
      this.mouthMesh = this.faces.get('neutral')?.mouth ?? null;
      if (this.mouthMesh) {
        this.mouthMesh.geometry.computeBoundingBox();
        const box = this.mouthMesh.geometry.boundingBox!;
        box.getCenter(this.mouthLocal);
        const head = this.joint('M_head');
        model.updateMatrixWorld(true);
        this.mouthHead.copy(head.worldToLocal(this.mouthMesh.localToWorld(this.mouthLocal.clone())));
        let front = -Infinity;
        for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
          front = Math.max(front, head.worldToLocal(this.mouthMesh.localToWorld(new THREE.Vector3(x, y, z))).z);
        }
        this.mouthHead.z = front;
      }
      this.cigarGrips = this.makeCigarGrips(modelOf(skin), loaded.socket);
      for (const cheek of this.blush) cheek.removeFromParent();
      this.blush = [];
      this.shownFace = {};
      this.faceFeeling = null;
    });
  }

  /** Отмечает, что игрок сейчас проигрывает (у него меньше всех очков). */
  setLosing(losing: boolean): void {
    this.losing = losing;
  }

  /** Короткий жест: почесать затылок (если руки не заняты делом). */
  gesture(): void {
    if (this.activity || this.gestureClip || this.cigar || this.poker) return; // свободная рука занята сигарой
    this.gestureClip = 'gesture_scratch';
    this.gestureLeft = GESTURE_SECONDS;
    this.actions.get(this.gestureClip)?.reset().play();
  }

  /** Руки берутся за дело: тасовать, раздавать — или возвращаются к обычной позе (null). */
  setActivity(activity: Activity): void {
    if (activity === this.activity) return;
    if (activity) this.stopHabit();
    this.activity = activity;
    // Тасовка и раздача начинаются с начала цикла (деление колоды, первый бросок).
    if (activity) this.actions.get(activity)?.reset().play();
  }

  /** Сменить костюм, цвет кожи или очки (гардероб). */
  setSkin(skin: Skin): void {
    if (skinKey(skin) === skinKey(this.skin)) return;
    this.skin = skin;
    this.mount();
  }

  /** Модель загрузилась и собрана. */
  get mounted(): boolean {
    return this.joints.has('M_head');
  }

  /** Рамка головы с волосами (мир) — чтобы снять портрет. */
  headBox(): THREE.Box3 {
    this.root.updateMatrixWorld(true);
    const matrix = this.joint('M_head').matrixWorld;
    return new THREE.Box3().setFromPoints(this.headPoints().map((point) => point.applyMatrix4(matrix)));
  }

  /** Запасной «шарнир», пока модель грузится: с ним можно работать, он ни на что не влияет. */
  private dummy = new THREE.Object3D();

  private joint(name: string): THREE.Object3D {
    return this.joints.get(name) ?? this.dummy;
  }

  /** Показать часть лица `feature` из нарисованной эмоции `from` (если её там нет — из спокойного лица). */
  private showFeature(feature: FaceFeature, from: Emotion): THREE.Mesh | undefined {
    const part = this.faces.get(from)?.[feature] ?? this.faces.get('neutral')?.[feature];
    const shown = this.shownFace[feature];
    if (part === shown) return part;
    if (shown) {
      shown.visible = false;
      shown.position.copy(this.faceHome.get(shown)!);
      shown.scale.set(1, 1, 1);
    }
    if (part) part.visible = true;
    this.shownFace[feature] = part;
    return part;
  }

  /**
   * Лицо по решению поведения: брови, глаза и рот — из своих нарисованных эмоций; брови чуть выше
   * или ниже, глаза щурятся и моргают. При смене эмоции части меняются не разом (брови → глаза → рот),
   * как у живого лица.
   */
  private updateFace(mind: BehaviorOutput, delta: number): void {
    if (this.faces.size === 0) return;
    const look = mind.look;
    if (mind.feeling !== this.faceFeeling) {
      this.faceFeeling = mind.feeling;
      this.faceSince = 0;
    } else this.faceSince += delta;
    const brow = this.faceSince >= 0 ? this.showFeature('brow', look.brow) : this.shownFace.brow;
    const eyes = this.faceSince >= 0.07 ? this.showFeature('eyes', look.eyes) : this.shownFace.eyes;
    if (this.faceSince >= 0.14) this.showFeature('mouth', look.mouth);
    // Брови: сдвиг вверх-вниз до 1 см (модель в метрах), плавно.
    this.browLift += (look.browRaise - this.browLift) * (1 - Math.exp(-10 * delta));
    if (brow) brow.position.y = this.faceHome.get(brow)!.y + this.browLift * 0.01;
    // Глаза: прищур и моргание — сжимаем по высоте вокруг середины глаз.
    if (eyes) eyes.scale.y = 1 - 0.85 * Math.max(mind.blink, look.squint * 0.6, this.lids);
  }

  /** Веки: прикрыты при затяжке; навеселе — тяжёлые и медленно моргают. */
  private lidsNow = 0;
  private get lids(): number {
    return this.lidsNow;
  }

  /** Повернуть голову к точке (в координатах сцены). */
  lookAt(point: THREE.Vector3): void {
    const local = this.group.worldToLocal(point.clone());
    this.targetYaw = THREE.MathUtils.clamp(Math.atan2(-local.x, -local.z), -1.1, 1.1);
  }

  /**
   * Бросок карты сверху вниз — свободной рукой: веер остаётся в руке, что его держит (если веер в обеих —
   * его держит правая), свободная берёт из него карту и бросает. Нет нового клипа в модели — прежний
   * бросок рукой с веером.
   */
  throwCard(): void {
    const holds = SIT_POSES[this.cigarSit ?? (this.losing ? 'pose_loser' : this.sitPose)];
    this.throwHolder = holds === 'L' ? 'L' : 'R';
    const free: Throw = this.throwHolder === 'L' ? 'throwfree_r' : 'throwfree_l';
    this.stopHabit(); // свободная рука нужна для броска
    // Свободная рука держит сигару — бросает рука с веером (прежний бросок той же рукой).
    const freeBusy = this.cigar !== null && this.cigar.side !== this.throwHolder;
    this.throwClip = this.actions.has(free) && !freeBusy && !this.poker ? free : this.throwHolder === 'L' ? 'throw_l' : 'throw_r';
    this.throwLeft = THROW_SECONDS[this.throwClip];
    this.actions.get(this.throwClip)?.reset().setEffectiveTimeScale(THROW_SPEED).play();
  }

  /**
   * Через сколько секунд (по времени анимации, а не по часам) карта вылетит из руки; null — не бросает
   * или уже бросил. По нему стол держит карту в руке: на телефоне кадров меньше, анимация отстаёт от
   * часов, и по часам карта улетала раньше замаха.
   */
  get throwReleaseIn(): number | null {
    if (!this.throwClip) return null;
    const left = (THROW_RELEASE - this.throwElapsed) / THROW_SPEED;
    return left > 0 ? left : null;
  }

  /** Сколько секунд клипа прошло с начала броска (время клипа, не часов). */
  private get throwElapsed(): number {
    return this.throwClip ? THROW_SECONDS[this.throwClip] - this.throwLeft : 0;
  }

  /** Карт на руках не осталось (или ещё нет): руки убираются со стола. */
  /** Держит карты в руке или кладёт на стол и только приподнимает край. */
  setPoker(on: boolean): void {
    this.poker = on;
    if (this.empty) this.pokerCards = on ? 1 : 0;
  }

  setEmpty(empty: boolean): void {
    if (empty && !this.empty) this.emptyPose = EMPTY_POSES[Math.floor(Math.random() * EMPTY_POSES.length)];
    this.empty = empty;
  }

  /** Середина ладони (правой или левой) в координатах сцены: там карта при броске, колода при раздаче. */
  palm(side: 'L' | 'R', target: THREE.Vector3): THREE.Vector3 {
    const hand = this.joint(side === 'L' ? 'M_hand_L' : 'M_hand_R');
    // Кисть-кольцо: карта и веер — в середине кольца.
    if (this.socket) return hand.localToWorld(target.fromArray(this.socket[side]));
    return hand.localToWorld(target.copy(side === 'L' ? PALM_L : PALM_R));
  }

  /** Бросаемая карта в руке (замах до броска): стоит в кольце бросающей кисти. null — кольца нет. */
  throwCardPose(): CardPose | null {
    const side = this.throwingSide;
    if (!side || !this.socket) return null;
    return this.ringPose(side, 0, 1);
  }

  /** Рука, которая бросает (или null — не бросают). */
  private get throwHand(): 'L' | 'R' | null {
    if (!this.throwClip) return null;
    return this.throwClip.endsWith('_l') ? 'L' : 'R';
  }

  /**
   * Рука, в которой сейчас бросаемая карта (или null — не бросают): при броске свободной рукой карта
   * сначала в веере (в держащей руке), а взяв её (THROW_PICK) — в пальцах бросающей.
   */
  get throwingSide(): 'L' | 'R' | null {
    if (!this.throwClip) return null;
    if (FREE_THROWS.has(this.throwClip) && this.throwElapsed < THROW_PICK) return this.throwHolder;
    return this.throwHand;
  }

  /**
   * Карта `index` из `count` в веере у кулака руки, что держит карты (как на фото Тима): лицо веера
   * смотрит прямо на глаза держащего, веер прижат к кулаку с его стороны, низ уходит в кулак; пальцы
   * сквозь карты не проходят. Повторяет fit_grip.py → fan_matrices (там проверено без касаний во всех
   * позах, при 1–9 картах). null — модель или хват ещё не загрузились.
   */
  fanPose(index: number, count: number): CardPose | null {
    const held = this.heldPose(index, count);
    if (!held || this.pokerCards <= 0) return held;
    // Со стола в руку и обратно — невысокой дугой.
    const table = this.pokerPose(index, count);
    const k = smoothstep(this.pokerCards);
    held.position.lerp(table.position, k).y += Math.sin(Math.PI * k) * 0.25;
    held.quaternion.slerp(table.quaternion, k);
    return held;
  }

  /** Плоскость пачки на столе: дальний край, направление от игрока вдоль карт и куда смотрят лица. */
  private pokerPlane(): void {
    const forward = this.pkAlong.copy(this.group.position).setY(0).normalize().negate();
    this.pkFar.copy(forward).multiplyScalar(-POKER.fromCenter + 0.69).setY(0.03);
    this.pkAcross.crossVectors(forward, UP);
    const angle = POKER.lift * smoothstep(this.pokerPeek);
    this.pkFace.copy(UP).multiplyScalar(-Math.cos(angle)).addScaledVector(forward, -Math.sin(angle));
    forward.multiplyScalar(Math.cos(angle)).addScaledVector(UP, -Math.sin(angle));
  }

  private pokerPose(index: number, count: number): CardPose {
    this.pokerPlane();
    const step = THREE.MathUtils.lerp(POKER.step, POKER.peekStep, smoothstep(this.pokerPeek));
    const x = this.fanAcross.crossVectors(this.pkAlong, this.pkFace);
    const quaternion = new THREE.Quaternion().setFromRotationMatrix(this.fanBasis.makeBasis(x, this.pkAlong, this.pkFace));
    const position = this.pkFar
      .clone()
      .addScaledVector(this.pkAlong, -0.69)
      .addScaledVector(this.pkAcross, (index - (count - 1) / 2) * step)
      .addScaledVector(this.pkFace, -index * 0.012);
    return { position, quaternion, scale: 0.92 };
  }

  /** Рука на картах, лежащих на столе; приподнимает ближний край большим пальцем. */
  private holdPoker(side: 'L' | 'R', delta: number, looking: boolean): void {
    const step = (now: number, on: boolean, up: number, down: number) => THREE.MathUtils.clamp(now + (on ? delta / up : -delta / down), 0, 1);
    this.pokerCards = step(this.pokerCards, this.poker, 0.7, 0.7);
    const rests = this.poker && !this.empty && !this.activity && !this.throwClip;
    this.pokerHand = step(this.pokerHand, rests, 0.5, this.throwClip ? 0.16 : 0.5);
    this.pokerPeek = step(this.pokerPeek, rests && looking && this.pokerHand >= 1 && this.pokerCards >= 1, 0.45, 0.4);
    const weight = smoothstep(this.pokerHand);
    if (weight <= 0.005) return;
    this.pokerPlane();
    const metre = this.root.getWorldScale(this.scaleTemp).x;
    const out = side === 'L' ? -1 : 1; // pkAcross — вправо от игрока
    const wrist = this.pkWrist
      .copy(this.pkFar)
      .addScaledVector(this.pkAlong, -1.38 - 0.035 * metre)
      .addScaledVector(this.pkFace, -0.045 * metre)
      .addScaledVector(this.pkAcross, out * 0.03 * metre);
    // Пальцы — вдоль карт, ладонь — на рубашках.
    const x = this.fanAcross.copy(this.pkFace).multiplyScalar(side === 'L' ? -1 : 1);
    const y = this.fanAxis.copy(this.pkAlong).negate();
    const turn = this.pkTurn.setFromRotationMatrix(this.fanBasis.makeBasis(x, y, this.fanNormal.crossVectors(x, y)));
    this.solveReach(side, wrist, weight, turn);
    this.bendFingers(side, POKER_FINGERS, weight);
    this.bendFingers(side, [['thumb', -0.15 - 0.6 * smoothstep(this.pokerPeek)], ['thumbb', 0]], weight);
  }

  /** Согнуть пальцы (углы — для левой кисти) поверх анимации, с долей `weight`. */
  private bendFingers(side: 'L' | 'R', fingers: readonly (readonly [string, number])[], weight: number): void {
    for (const [name, angle] of fingers) {
      this.joints.get(`M_${name}_${side}`)?.quaternion.slerp(this.ikQ.setFromAxisAngle(AXIS_Z, side === 'L' ? angle : -angle), weight);
    }
  }

  /**
   * Карты поперёк ладони: кисть поворачивается ребром — большой палец вверх, пальцы вперёд и согнуты перед рубашками, —
   * а лица карт смотрят на держащего. Вокруг поперечной оси кисть доворачивается к предплечью, чтобы запястье не ломалось.
   */
  private holdFan(side: 'L' | 'R', delta: number): void {
    const g = this.grip?.fan;
    const busy = !!this.activity || this.empty || (!!this.throwClip && !FREE_THROWS.has(this.throwClip)) || this.poker;
    this.pinch = THREE.MathUtils.clamp(this.pinch + (busy ? -delta / 0.2 : delta / 0.4), 0, 1);
    if (!g?.pinch || this.pinch <= 0) return;
    this.root.updateMatrixWorld(true);
    const hand = this.joint(`M_hand_${side}`);
    const wrist = hand.getWorldPosition(this.ikC);
    const face = this.root.localToWorld(this.pinchFace.fromArray(g.eyes)).sub(wrist).normalize();
    if (face.y > PINCH_LEAN) face.setY(0).setLength(Math.sqrt(1 - PINCH_LEAN * PINCH_LEAN)).setY(PINCH_LEAN);
    const x = this.fanAcross.set(1, 0, 0).transformDirection(this.root.matrixWorld);
    x.addScaledVector(face, -x.dot(face)).normalize();
    const elbow = this.joint(`M_forearm_${side}`).getWorldPosition(this.ikB).sub(wrist);
    elbow.addScaledVector(x, -elbow.dot(x)).normalize();
    const flex = Math.atan2(this.ikT.crossVectors(face, elbow).dot(x), face.dot(elbow));
    const y = this.fanAxis.copy(face).applyAxisAngle(x, THREE.MathUtils.clamp(flex, -PINCH_FLEX, PINCH_FLEX));
    const want = this.pkTurn.setFromRotationMatrix(this.fanBasis.makeBasis(x, y, this.ikT.crossVectors(x, y)));
    const weight = smoothstep(this.pinch);
    hand.quaternion.slerp(want.premultiply(hand.parent!.getWorldQuaternion(this.ikParent).invert()), weight);
    this.bendFingers(side, PINCH_FINGERS, weight);
    hand.updateWorldMatrix(false, true);
  }

  /** Карта веера, зажатого поперёк ладони (holdFan): нижний угол — в кулаке, веер раскрыт вверх. */
  private pinchPose(index: number, count: number): CardPose {
    const g = this.grip!.fan;
    const side = this.fanSide;
    const inner = side === 'L' ? 1 : -1; // к середине тела (x карты — вправо для держащего)
    const hand = this.joint(`M_hand_${side}`);
    const metre = this.root.getWorldScale(this.scaleTemp).x;
    const [px, py, pz] = g.pinch!;
    const pivot = hand.localToWorld(this.fanPivot.set(side === 'L' ? px : -px, py, pz));
    const normal = this.fanNormal.copy(this.pinchFace);
    const across = this.fanAcross.set(-1, 0, 0).transformDirection(this.root.matrixWorld);
    across.addScaledVector(normal, -across.dot(normal)).normalize();
    const axis = this.fanAxis.crossVectors(normal, across);
    const quaternion = new THREE.Quaternion().setFromRotationMatrix(this.fanBasis.makeBasis(across, axis, normal));
    const spread = (count > 1 ? Math.min(g.max_spread, g.step * (count - 1)) : 0) * DEG;
    const angle = (count > 1 ? -spread / 2 + (spread * index) / (count - 1) : 0) + inner * PINCH_TILT;
    quaternion.multiply(this.fanTwist.setFromAxisAngle(AXIS_Z, angle));
    const offset = new THREE.Vector3(
      inner * (g.cardScale / 2 - PINCH_INSET * metre),
      (1.5 * g.cardScale) / 2,
      (index - (count - 1) / 2) * g.gap * metre,
    ).applyQuaternion(quaternion);
    return { position: offset.add(pivot), quaternion, scale: g.cardScale };
  }

  private heldPose(index: number, count: number): CardPose | null {
    if (this.grip?.fan.pinch && !this.socket && this.joints.size > 0) return this.pinchPose(index, count);
    if (this.socket && this.joints.size > 0) return this.ringPose(this.fanSide, index, count);
    const grip = this.grip;
    if (!grip || this.joints.size === 0) return null;
    const g = grip.fan;
    const side = this.fanSide;
    const hand = this.joint(side === 'L' ? 'M_hand_L' : 'M_hand_R');
    const metre = this.root.getWorldScale(this.scaleTemp).x; // единиц игры в метре модели
    const base = hand.localToWorld(this.fanPivot.fromArray(g.base[side]));
    const eyes = this.root.localToWorld(this.fanEyes.fromArray(g.eyes));
    // Лицом прямо к глазам держащего; точка хвата — у кулака, со стороны глаз.
    const normal = this.fanNormal.subVectors(eyes, base).normalize();
    // Но не лёжа: кисть низко, глаза высоко — веер ложился бы плашмя, как поднос. Карты держат почти стоя.
    if (normal.y > FAN_LEAN) {
      const flat = Math.sqrt((1 - FAN_LEAN * FAN_LEAN) / Math.max(1e-6, 1 - normal.y * normal.y));
      normal.set(normal.x * flat, FAN_LEAN, normal.z * flat);
    }
    const pivot = base.addScaledVector(normal, g.front * metre);
    // Веер стоит вертикально в плоскости лица и чуть наклонён к середине тела.
    const axis = this.fanAxis
      .copy(UP)
      .addScaledVector(normal, -UP.dot(normal))
      .normalize()
      .applyAxisAngle(normal, g.tilt_in * DEG * (side === 'R' ? 1 : -1));
    const across = this.fanAcross.crossVectors(axis, normal);
    const basis = this.fanBasis.makeBasis(across, axis, normal);
    const spread = count > 1 ? Math.min(g.max_spread, g.step * (count - 1)) : 0;
    const angle = count > 1 ? (-spread / 2 + (spread * index) / (count - 1)) * DEG : 0;
    const quaternion = new THREE.Quaternion().setFromRotationMatrix(basis).multiply(this.fanTwist.setFromAxisAngle(AXIS_Z, angle));
    const height = 1.5 * g.cardScale; // высота карты в единицах игры (CARD_H × размер)
    const offset = new THREE.Vector3(0, height / 2 - g.bury * metre, (index - (count - 1) / 2) * g.gap * metre).applyQuaternion(quaternion);
    return { position: offset.add(pivot), quaternion, scale: g.cardScale };
  }

  /**
   * Веер в кисти-кольце (как у человечка из конструктора): нижние углы карт собраны в середине кольца,
   * а сами карты выходят наружу через прорезь «C» (она — на −y кисти) и вверх по оси кольца (z кисти).
   * Веер повёрнут вместе с кистью — к глазам его разворачивает поворот кисти в клипах (pose_*.py).
   * Всё считается от кисти каждый кадр, поэтому веер не отстаёт от руки и не висит в воздухе.
   */
  private ringPose(side: 'L' | 'R', index: number, count: number): CardPose {
    const g = this.grip?.fan;
    const hand = this.joint(side === 'L' ? 'M_hand_L' : 'M_hand_R');
    const metre = this.root.getWorldScale(this.scaleTemp).x; // единиц игры в метре модели
    const pivot = hand.localToWorld(this.fanPivot.fromArray(this.socket![side])).clone();
    hand.getWorldQuaternion(this.fanTwist);
    // Ось кольца — «вверх» по картам (та её сторона, что ближе к верху).
    const axis = this.fanAxis.copy(AXIS_Z).applyQuaternion(this.fanTwist);
    if (axis.dot(UP) < 0) axis.negate();
    // Лицо веера — вдоль x кисти (поперёк прорези), той стороной, что смотрит на глаза держащего.
    const eyes = this.root.localToWorld(this.fanEyes.fromArray(g?.eyes ?? RING_EYES));
    const normal = this.fanNormal.set(1, 0, 0).applyQuaternion(this.fanTwist);
    if (normal.dot(eyes.sub(pivot)) < 0) normal.negate();
    const across = this.fanAcross.crossVectors(axis, normal);
    const basis = this.fanBasis.makeBasis(across, axis, normal);
    // Карта лежит от угла к прорези: в какую сторону по x карты это −y кисти.
    const slot = this.fanEyes.set(0, -1, 0).applyQuaternion(this.fanTwist);
    const toSlot = across.dot(slot) >= 0 ? 1 : -1;
    const cardScale = g?.cardScale ?? 0.92;
    const width = cardScale;
    const height = 1.5 * cardScale;
    const spread = count > 1 ? Math.min(RING_SPREAD, RING_STEP * (count - 1)) : 0;
    // Веер раскрывается от вертикали в сторону прорези: первая карта стоит прямо, последняя наклонена.
    const angle = count > 1 ? -((spread * index) / (count - 1)) * DEG * toSlot : 0;
    const quaternion = new THREE.Quaternion().setFromRotationMatrix(basis).multiply(new THREE.Quaternion().setFromAxisAngle(AXIS_Z, angle));
    // Нижний угол карты — в кольце (на RING_BURY ниже середины, в RING_INSET от края), стопка тоньше отверстия.
    const offset = new THREE.Vector3(
      toSlot * (width / 2 - RING_INSET * metre),
      height / 2 - RING_BURY * metre,
      (index - (count - 1) / 2) * RING_GAP * metre,
    ).applyQuaternion(quaternion);
    return { position: offset.add(pivot), quaternion, scale: cardScale };
  }

  /**
   * Карта `index` колоды при раздаче — лежит на левой ладони, длинной стороной к пальцам (хват раскрыт:
   * пальцы под колодой, большой палец сбоку). Из fit_grip.py → deck_local. null — не загружено.
   */
  deckPose(index: number): CardPose | null {
    const grip = this.grip;
    if (!grip || this.joints.size === 0) return null;
    const g = grip.deck;
    const hand = this.joint('M_hand_L');
    const local = this.fanBasis.makeBasis(
      this.fanAcross.fromArray(g.axisX),
      this.fanAxis.fromArray(g.axisY),
      this.fanNormal.fromArray(g.axisZ),
    );
    hand.getWorldQuaternion(this.fanTwist);
    const quaternion = this.fanTwist.clone().multiply(new THREE.Quaternion().setFromRotationMatrix(local));
    const position = hand.localToWorld(
      this.fanPivot.fromArray(g.origin).addScaledVector(this.fanEyes.fromArray(g.step), index + 0.5),
    ).clone();
    return { position, quaternion, scale: g.cardScale };
  }

  /** Рука, свободная от карт в нынешней позе (ею берут сигару). */
  get freeSide(): 'L' | 'R' {
    return SIT_POSES[this.losing ? 'pose_loser' : this.sitPose] === 'L' ? 'R' : 'L';
  }

  /**
   * Рука `side` тянется кистью к точке `target` (мир), кисть повёрнута как `turn` (мир; null — как в
   * анимации) — или возвращается в позу (target null).
   */
  private reach(side: 'L' | 'R', target: THREE.Vector3 | null, turn: THREE.Quaternion | null = null): void {
    this.reachWant = target !== null;
    if (!target) return;
    if (side !== this.reachSide && this.reachWeight > 0.02) return; // другая рука ещё не вернулась
    this.reachSide = side;
    this.reachTarget.copy(target);
    this.reachTurn = turn ? this.reachQuat.copy(turn) : null;
  }

  /**
   * Сигара в руке `side`: `object` — сама сигара (Cigar_Body модели предмета), `phase` — секунды затяжки
   * (CIGAR_SMOKE). Звать каждый кадр после анимации предмета; null — сигары больше нет. Рука берёт её,
   * пальцы зажимают, подносит ко рту, опускает и отдаёт обратно — сигару ставит сам персонаж, после
   * своих рук, поэтому она не отстаёт от пальцев ни на кадр.
   */
  smokeCigar(side: 'L' | 'R', object: THREE.Object3D | null, phase: number): void {
    if (!object) {
      if (this.cigar) this.reach(this.cigar.side, null);
      this.cigar = null;
      this.inhaleWant = false;
      return;
    }
    this.cigar ??= { side, object, phase };
    this.cigar.side = side;
    this.cigar.object = object;
    this.cigar.phase = phase;
  }

  /** Хват сигары для этой модели (см. CIGAR_GRIPS): правая кисть — зеркало левой. */
  private makeCigarGrips(model: string, socket: { L: number[]; R: number[] } | null): Character['cigarGrips'] {
    const spec = CIGAR_GRIPS[model];
    const make = (side: 'L' | 'R') => {
      const mirror = side === 'R' ? -1 : 1;
      let center: THREE.Vector3;
      if (spec) center = new THREE.Vector3(spec.center[0] * mirror, spec.center[1], spec.center[2]);
      else if (socket) center = new THREE.Vector3().fromArray(socket[side]).add(new THREE.Vector3(LEGO_CIGAR[0] * mirror, LEGO_CIGAR[1], LEGO_CIGAR[2]));
      else center = new THREE.Vector3(-0.07 * mirror, -0.12, 0);
      const a = spec?.approach ?? LEGO_APPROACH;
      const approach = new THREE.Vector3(a[0] * mirror, a[1], a[2]).normalize();
      const fingers: [THREE.Object3D, THREE.Quaternion][] = [];
      for (const [name, e] of spec?.fingers ?? []) {
        const joint = this.joints.get(`M_${name}_${side}`);
        if (joint) fingers.push([joint, new THREE.Quaternion().setFromEuler(new THREE.Euler(e[0], e[1] * mirror, e[2] * mirror))]);
      }
      return { center, approach, fingers };
    };
    return { L: make('L'), R: make('R') };
  }

  /**
   * Затяжка — до IK: куда кисти прийти и как повернуться. Сначала рука тянется ладонью к сигаре (та
   * подлетает со стола), потом подносит её ко рту, опускает к груди и протягивает обратно. У рта кисть
   * считается от сигары: кисть = поза сигары × хват⁻¹ (сигара держится пальцами).
   */
  private planCigar(): void {
    const cigar = this.cigar;
    const grips = this.cigarGrips;
    if (!cigar || !grips || this.activity) {
      // Дело (тасовка, раздача) важнее: сигару сразу отпускаем — она остаётся там, где её держит предмет.
      this.cigarHold = 0;
      this.inhaleWant = false;
      if (cigar) this.reach(cigar.side, null);
      return;
    }
    const S = CIGAR_SMOKE;
    const p = cigar.phase;
    this.cigarHold = p < S.take ? smoothstep((p - 0.25) / (S.take - 0.25)) : p < S.give + 0.2 ? 1 : 1 - smoothstep((p - S.give - 0.2) / (S.release - S.give - 0.2));
    this.inhaleWant = p >= S.inhale[0] && p < S.inhale[1];
    if (p >= S.release) {
      this.reach(cigar.side, null);
      return;
    }
    const object = cigar.object;
    const parent = object.parent!;
    parent.updateWorldMatrix(true, false);
    // Голова в этом кадре уже повернулась — рот и лицо берём из свежих матриц, а не прошлого кадра.
    this.root.updateMatrixWorld(true);
    const scale = parent.getWorldScale(this.scaleTemp).x; // единиц игры в метре предмета
    const metre = this.root.getWorldScale(this.ikC).x; // единиц игры в метре персонажа
    const center = grips[cigar.side].center;
    // Сигара по анимации предмета (мир). Рука тянется к ней ладонью: со стола до неё не дотянуться,
    // поэтому сигара подлетает к ладони сама — со стороны ладони, не задевая руку.
    const clipPos = this.cgPos.copy(object.position).applyMatrix4(parent.matrixWorld);
    // Тянется чуть выше сигары: кисть с отвесной сигарой — над столом и над рукой с картами.
    const takePos = this.hgTakePos.copy(clipPos).addScaledVector(UP, CIGAR_POSE.takeLift * scale);
    // До сигары на столе рука не дотягивается: тянется к ней, насколько хватает руки (так и путь ко рту
    // начинается от вытянутой руки, а не от недосягаемой точки — без рывка).
    this.clampToReach(cigar.side, takePos);
    const takeQuat = this.palmToward(cigar.side, clipPos, this.hgTakeQuat);
    const goalPos = this.cgPos2;
    const goalQuat = this.cgQuat2;
    if (!this.mouth(this.cgMouth, this.cgFace)) {
      goalPos.copy(takePos);
      goalQuat.copy(takeQuat);
    } else {
      // Лицо — +z головы (с наклоном головы), а не только по горизонтали.
      const face = this.cgFace.set(0, 0, 1).applyQuaternion(this.joint('M_head').getWorldQuaternion(this.cgParent)).normalize();
      const out = this.cgOut.crossVectors(face, UP).normalize().multiplyScalar(cigar.side === 'R' ? 1 : -1);
      // У рта: огонёк смотрит вперёд, чуть вниз и наружу; кисть под сигарой (y сигары — вниз).
      const P = CIGAR_POSE;
      const aim = this.cgAim.copy(face).multiplyScalar(P.aimFace).addScaledVector(UP, -P.aimDown).addScaledVector(out, P.aimOut).normalize();
      const down = this.cgUp.set(0, -1, 0).addScaledVector(aim, aim.y).normalize();
      const cigarQuat = this.ikQ.setFromRotationMatrix(this.cgMat.makeBasis(aim, down, this.ikT.crossVectors(aim, down)));
      // Мундштук у губ: торец сигары наклонён к лицу, поэтому ближний к лицу угол торца выдаётся на
      // полутолщину × √2 × sin(наклона) — на столько (и ещё gap) мундштук отодвинут от лица.
      const tilt = Math.sqrt(Math.max(0, 1 - aim.dot(face) ** 2));
      const away = P.gap + CIGAR_HALF_WIDTH * Math.SQRT2 * tilt;
      const cigarAtMouth = this.ikA.copy(this.cgMouth).addScaledVector(face, away * scale).addScaledVector(aim, CIGAR_MOUTH_END * scale);
      // Кисть = поза сигары × хват⁻¹ (у рта и у груди поворот один).
      const handQuat = this.hgMouthQuat.copy(cigarQuat).multiply(this.ikQ2.copy(CIGAR_IN_HAND).invert());
      const toWrist = this.ikB.copy(center).multiplyScalar(metre).applyQuaternion(handQuat);
      const mouthPos = this.hgMouthPos.copy(cigarAtMouth).sub(toWrist);
      // Опущенная рука: сигара ниже рта, впереди и снаружи.
      const chestPos = this.hgChestPos.copy(mouthPos).addScaledVector(UP, -P.chestDown * scale).addScaledVector(face, P.chestForward * scale).addScaledVector(out, P.chestOut * scale);
      const arc = P.arc * scale;
      // И наружу, в сторону руки с сигарой: путь не проходит перед грудью, где другая рука держит карты.
      const arcOut = P.arcOut * scale;
      if (p < S.take) {
        goalPos.copy(takePos);
        goalQuat.copy(takeQuat);
      } else if (p < S.raise) {
        // Ко рту — дугой спереди: последние сантиметры сигара подходит к губам спереди, а не снизу сквозь подбородок.
        const k = smoothstep((p - S.take) / (S.raise - S.take));
        // Наружу и вверх — сразу (√sin в начале): с первых кадров подъёма сигара уходит от руки с картами,
        // а к губам подходит уже без этого сдвига (sin² в конце).
        const early = k < 0.5 ? Math.sqrt(Math.sin(Math.PI * k)) : Math.sin(Math.PI * k) ** 2;
        goalPos
          // От позы захвата (она дальше, чем дотягивается рука, — IK держит руку вытянутой, пока путь не
          // войдёт в досягаемость): без скачка в первом кадре подъёма.
          .lerpVectors(takePos, mouthPos, k)
          .addScaledVector(face, arc * Math.sin(Math.PI * k))
          .addScaledVector(out, arcOut * early)
          .addScaledVector(UP, P.arcUp * scale * early);
        goalQuat.slerpQuaternions(takeQuat, handQuat, k);
      } else if (p < S.lower) {
        goalPos.copy(mouthPos);
        goalQuat.copy(handQuat);
      } else if (p < S.give) {
        // От рта — сначала вперёд, потом вниз (дугой), чтобы сигара не прошла сквозь подбородок.
        const k = smoothstep((p - S.lower) / (S.chest - S.lower));
        goalPos.lerpVectors(mouthPos, chestPos, k).addScaledVector(face, arc * Math.sin(Math.PI * k)).addScaledVector(out, arcOut * Math.sin(Math.PI * k));
        goalQuat.copy(handQuat);
      } else {
        // Отдаёт — к столу, но выше, чем брал: сигара в пальцах стоит почти отвесно и иначе ушла бы
        // нижним концом в бортик.
        const k = smoothstep((p - S.give) / (S.release - S.give));
        const givePos = this.hgA.copy(takePos).addScaledVector(UP, P.giveLift * scale);
        goalPos.lerpVectors(chestPos, givePos, k).addScaledVector(out, arcOut * Math.sin(Math.PI * k));
        goalQuat.slerpQuaternions(handQuat, takeQuat, k);
      }
    }
    this.reach(cigar.side, goalPos, goalQuat);
  }

  /** Точку `target` (мир) — не дальше, чем дотягивается кисть `side` от плеча (98% длины руки). */
  private clampToReach(side: 'L' | 'R', target: THREE.Vector3): void {
    const shoulder = this.joint(`M_upperarm_${side}`).getWorldPosition(this.hgA);
    const elbow = this.joint(`M_forearm_${side}`).getWorldPosition(this.hgB);
    const wrist = this.joint(`M_hand_${side}`).getWorldPosition(this.hgC);
    const arm = (shoulder.distanceTo(elbow) + elbow.distanceTo(wrist)) * 0.98;
    const away = this.hgD.subVectors(target, shoulder);
    if (away.length() > arm) target.copy(shoulder).addScaledVector(away.normalize(), arm);
  }

  /**
   * Поворот кисти `side` (мир), когда рука тянется к точке `target`: пальцы — к ней, вдоль руки (кисть
   * не выгнута в запястье), ладонь — внутрь, к середине тела, большой палец сверху. Так сигара в пальцах
   * стоит почти отвесно и не тянется поперёк к другой руке с картами. Ладонь — −x кисти у левой, +x у
   * правой; пальцы — −y.
   */
  private palmToward(side: 'L' | 'R', target: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
    const shoulder = this.joint(`M_upperarm_${side}`).getWorldPosition(this.hgA);
    const fingers = this.hgB.subVectors(target, shoulder).normalize();
    // Внутрь — от плеча к середине тела (по горизонтали), без составляющей вдоль пальцев.
    const palm = this.joint('M_torso').getWorldPosition(this.hgC).sub(shoulder).setY(0);
    palm.addScaledVector(fingers, -palm.dot(fingers)).normalize();
    const x = palm.multiplyScalar(side === 'L' ? -1 : 1);
    const y = fingers.negate();
    return out.setFromRotationMatrix(this.cgMat.makeBasis(x, y, this.hgD.crossVectors(x, y)));
  }

  /** После IK: пальцы зажимают сигару, сама сигара — в пальцах (с долей cigarHold от позы предмета). */
  private holdCigar(): void {
    const cigar = this.cigar;
    const grips = this.cigarGrips;
    if (!cigar || !grips || this.cigarHold <= 0) return;
    const w = this.cigarHold;
    const grip = grips[cigar.side];
    // Пальцы встают в хват раньше, чем подлетит сигара (к половине пути): место для неё уже свободно.
    const fingers = smoothstep(w / 0.6);
    for (const [joint, quat] of grip.fingers) joint.quaternion.slerp(quat, fingers);
    const hand = this.joint(`M_hand_${cigar.side}`);
    hand.updateWorldMatrix(true, true);
    const object = cigar.object;
    const parent = object.parent!;
    parent.updateWorldMatrix(true, false);
    // Сигара в кисти (мир) → в систему её родителя. Последние сантиметры она входит в хват с открытой
    // стороны (grip.approach — мимо пальцев), а не сквозь них.
    const approach = 1 - smoothstep((w - 0.5) / 0.5);
    const pos = hand.localToWorld(this.cgPos.copy(grip.center).addScaledVector(grip.approach, CIGAR_APPROACH * approach));
    parent.worldToLocal(pos);
    hand.getWorldQuaternion(this.cgQuat).multiply(CIGAR_IN_HAND);
    const local = this.cgQuat.premultiply(parent.getWorldQuaternion(this.cgParent).invert());
    // Из четырёх одинаковых на вид поворотов вокруг оси — ближайший к позе предмета (без лишнего вращения).
    let best = -1;
    for (const roll of CIGAR_ROLLS) {
      const dot = Math.abs(this.ikQ2.copy(local).multiply(roll).dot(object.quaternion));
      if (dot > best) {
        best = dot;
        this.ikFrom.copy(this.ikQ2);
      }
    }
    // Первую половину пути сигара летит к точке входа и поворачивается как в хвате, вторую — входит в хват.
    // Подлёт — дугой (кривая Безье через точку ещё дальше со стороны входа): к руке сигара подходит
    // с открытой стороны, а не по прямой сквозь кисть и предплечье. Повернуться как в хвате — ещё раньше,
    // вдали от руки: у руки сигара уже лежит вдоль хвата и не метёт по пальцам.
    const k = smoothstep(w / 0.5);
    if (k < 1) {
      const via = parent.worldToLocal(hand.localToWorld(this.cgPos2.copy(grip.center).addScaledVector(grip.approach, CIGAR_APPROACH * 3)));
      const u = 1 - k;
      object.position.multiplyScalar(u * u).addScaledVector(via, 2 * u * k).addScaledVector(pos, k * k);
    } else object.position.copy(pos);
    object.quaternion.slerp(this.ikFrom, smoothstep(w / 0.3));
    object.updateMatrixWorld(true);
  }

  /** Середина рта (мир) в `mouth` и куда смотрит лицо (мир, по горизонтали) в `forward`. false — модели нет. */
  mouth(mouth: THREE.Vector3, forward: THREE.Vector3): boolean {
    if (!this.mouthMesh) return false;
    const head = this.joint('M_head');
    head.localToWorld(mouth.copy(this.mouthHead));
    // Лицо смотрит на +z головы; по горизонтали.
    forward.set(0, 0, 1).applyQuaternion(head.getWorldQuaternion(this.cgParent)).setY(0);
    if (forward.lengthSq() < 1e-8) forward.set(0, 0, -1).applyQuaternion(this.group.quaternion);
    forward.normalize();
    return true;
  }

  /**
   * Надеть предмет на голову (розовые очки): в пустышку HEAD_GLASSES_SOCKET на M_head, посадка — из
   * `fits` по модели персонажа (pink_glasses_fit.json); свои очки персонажа на это время прячутся.
   * null — снять. false — модели нет.
   */
  wearOnHead(object: THREE.Object3D | null, fits: HeadFits | null): boolean {
    if (this.headSocket) {
      this.headSocket.removeFromParent();
      this.headSocket = null;
    }
    for (const mesh of this.hiddenForHead) mesh.visible = true;
    this.hiddenForHead = [];
    if (!object || !fits || !this.model) return object === null;
    const fit = fits.characters[modelOf(this.skin)] ?? fits.default;
    const parent = this.joints.get(fit.parent) ?? this.joints.get('M_head');
    if (!parent) return false;
    const socket = new THREE.Object3D();
    socket.name = fits.socket || 'HEAD_GLASSES_SOCKET';
    socket.position.fromArray(fit.position);
    socket.rotation.set(fit.rotation[0], fit.rotation[1], fit.rotation[2]);
    socket.scale.fromArray(fit.scale);
    socket.add(object);
    parent.add(socket);
    this.headSocket = socket;
    // Прячем то, что сказано в посадке, и любые очки: у бота тёмные, их в посадке модели может не быть.
    this.model.traverse((mesh) => {
      if (!mesh.visible || !(fit.hide?.includes(mesh.name) || /^M_[a-z0-9_]*glasses/.test(mesh.name))) return;
      mesh.visible = false;
      this.hiddenForHead.push(mesh);
    });
    return true;
  }


  /** Какая посадка головных предметов у этого персонажа. */
  headFit(fits: HeadFits): HeadFit {
    return fits.characters[modelOf(this.skin)] ?? fits.default;
  }

  /** Выпил виски: на `seconds` секунд «навеселе» — покачивается, веки тяжёлые, румянец. Проходит сам. */
  drunk(seconds: number): void {
    this.drunkTotal = Math.max(seconds, this.drunkLeft);
    this.drunkLeft = this.drunkTotal;
    if (this.blush.length === 0) this.makeBlush();
  }

  /** Насколько сейчас навеселе (0…1): быстро набирается, к концу плавно проходит. */
  private get tipsy(): number {
    if (this.drunkLeft <= 0) return 0;
    const passed = this.drunkTotal - this.drunkLeft;
    const k = Math.min(1, passed / 1.2, this.drunkLeft / 2.5);
    return k * k * (3 - 2 * k);
  }

  /** Два розовых плоских кубика на щеках: дети головы, повёрнуты лицом вперёд. */
  private makeBlush(): void {
    const head = this.joints.get('M_head');
    if (!head || !this.mouthMesh) return;
    this.root.updateMatrixWorld(true);
    blushBox ??= new THREE.BoxGeometry(0.03, 0.016, 0.006);
    this.blushMaterial ??= new THREE.MeshBasicMaterial({ color: 0xe0606a, transparent: true, opacity: 0, depthWrite: false });
    const mouth = this.mouthMesh.localToWorld(this.ikA.copy(this.mouthLocal));
    // Оси модели в мире: вправо (x), вверх (y), вперёд (z) — у модели метры, масштаб root.
    const metre = this.root.getWorldScale(this.scaleTemp).x;
    this.root.getWorldQuaternion(this.ikQ);
    head.getWorldQuaternion(this.ikQ2);
    for (const sign of [-1, 1]) {
      const cheek = new THREE.Mesh(blushBox, this.blushMaterial);
      const world = this.ikB.set(sign * 0.034, 0.02, 0.004).multiplyScalar(metre).applyQuaternion(this.ikQ).add(mouth);
      cheek.position.copy(head.worldToLocal(world));
      cheek.quaternion.copy(this.ikQ2).invert().multiply(this.ikQ);
      cheek.renderOrder = 2;
      cheek.visible = false;
      head.add(cheek);
      this.blush.push(cheek);
    }
  }

  /**
   * IK из двух костей: плечо и локоть поворачиваются так, чтобы кисть пришла в `target` (мир), локоть
   * смотрит вниз и наружу. Вес — доля поворота поверх анимации (0 — поза клипа, 1 — точно к цели).
   */
  private solveReach(side: 'L' | 'R', target: THREE.Vector3, weight: number, turn: THREE.Quaternion | null = null): void {
    const upper = this.joints.get(`M_upperarm_${side}`);
    const fore = this.joints.get(`M_forearm_${side}`);
    const hand = this.joints.get(`M_hand_${side}`);
    if (!upper || !fore || !hand) return;
    this.root.updateMatrixWorld(true);
    const a = upper.getWorldPosition(this.ikA);
    const b = fore.getWorldPosition(this.ikB);
    const c = hand.getWorldPosition(this.ikC);
    const l1 = a.distanceTo(b);
    const l2 = b.distanceTo(c);
    const t = this.ikT.copy(target);
    const dir = this.ikDir.subVectors(t, a);
    const d = THREE.MathUtils.clamp(dir.length(), Math.abs(l1 - l2) + 1e-4, (l1 + l2) * 0.995);
    dir.normalize();
    // Локоть — вниз и наружу (от середины корпуса).
    this.joint('M_torso').getWorldPosition(this.ikPole);
    const pole = this.ikPole.subVectors(a, this.ikPole).setY(0).normalize().multiplyScalar(0.6);
    pole.y -= 1;
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const cos = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
    const elbow = this.ikWant.copy(a).addScaledVector(dir, l1 * cos).addScaledVector(pole, l1 * Math.sqrt(1 - cos * cos));
    // Плечо: локоть — в нужную точку.
    this.turnBone(upper, b.sub(a).normalize(), elbow.sub(a).normalize(), weight);
    upper.updateMatrixWorld(true);
    // Локоть: кисть — в цель (на нужном расстоянии от плеча).
    fore.getWorldPosition(this.ikB);
    hand.getWorldPosition(this.ikC);
    const wrist = this.ikWant.copy(a).addScaledVector(dir, d);
    this.turnBone(fore, this.ikC.sub(this.ikB).normalize(), wrist.sub(this.ikB).normalize(), weight);
    // Кисть: повернуть как велено (мир → система предплечья).
    if (turn) {
      fore.updateMatrixWorld(true);
      const local = this.ikQ.copy(fore.getWorldQuaternion(this.ikParent).invert()).multiply(turn);
      hand.quaternion.slerp(local, weight);
    }
  }

  /** Повернуть кость так, чтобы её направление `from` (мир) стало `to`, с долей `weight`. */
  private turnBone(bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3, weight: number): void {
    const turn = this.ikQ.setFromUnitVectors(from, to);
    bone.parent!.getWorldQuaternion(this.ikParent);
    bone.getWorldQuaternion(this.ikQ2);
    // Новый мировой поворот → в систему родителя.
    const local = this.ikQ2.premultiply(turn).premultiply(this.ikParent.invert());
    this.ikFrom.copy(bone.quaternion);
    bone.quaternion.copy(this.ikFrom.slerp(local, weight));
  }

  // ---------- Пистолет ----------

  /** Пистолет в руке: сам предмет, секунды показа (GUN) и куда целится (мир). */
  private gun: { side: 'L' | 'R'; object: THREE.Object3D; grip: THREE.Vector3; phase: number; at: THREE.Vector3 } | null = null;

  /**
   * Пистолет в руке `side`: `phase` — секунды показа (GUN), `at` — в кого целится (мир), `grip` — рукоять в осях
   * модели. Звать каждый кадр; null — убрал. Рука берёт его с сукна, вытягивается к цели и опускает.
   */
  holdGun(side: 'L' | 'R', object: THREE.Object3D | null, grip: THREE.Vector3, phase: number, at: THREE.Vector3): void {
    if (!object) {
      if (this.gun) this.reach(this.gun.side, null);
      this.gun = null;
      return;
    }
    this.stopHabit();
    this.gun = { side, object, grip, phase, at };
  }

  /** До IK: рука тянется к цели. */
  private planGun(): void {
    const gun = this.gun;
    if (!gun) return;
    if (this.activity || gun.phase >= GUN.lower) return this.reach(gun.side, null);
    this.root.updateMatrixWorld(true);
    const shoulder = this.joint(`M_upperarm_${gun.side}`).getWorldPosition(this.cgPos);
    const aim = this.cgAim.subVectors(gun.at, shoulder).normalize();
    const goal = this.cgPos2.copy(shoulder).addScaledVector(aim, 100);
    this.clampToReach(gun.side, goal);
    goal.lerp(shoulder, 0.16 + 0.1 * recoil(gun.phase)); // локоть чуть согнут, от отдачи — сильнее
    this.reach(gun.side, goal, this.palmToward(gun.side, gun.at, this.cgQuat2));
  }

  /** После IK: пистолет в кисти, ствол — на цель; пока рука не дошла, он лежит там, где его взяли. */
  private placeGun(): void {
    const gun = this.gun;
    if (!gun) return;
    const grips = this.cigarGrips;
    const w = this.reachSide === gun.side ? this.reachWeight : 0;
    for (const [joint, quat] of grips?.[gun.side].fingers ?? []) joint.quaternion.slerp(quat, w);
    const hand = this.joint(`M_hand_${gun.side}`);
    hand.updateWorldMatrix(true, true);
    // Ствол — вдоль пальцев (−y кисти), верх пистолета — к большому пальцу (+z).
    const y = this.cgUp.set(0, 0, 1).transformDirection(hand.matrixWorld);
    const x = this.cgAim.set(0, -1, 0).transformDirection(hand.matrixWorld);
    y.addScaledVector(x, -y.dot(x)).normalize();
    const turn = this.cgQuat.setFromRotationMatrix(this.cgMat.makeBasis(x, y, this.cgOut.crossVectors(x, y)));
    turn.multiply(this.ikQ.setFromAxisAngle(AXIS_Z, recoil(gun.phase)));
    const parent = gun.object.parent!;
    parent.updateWorldMatrix(true, false);
    const scale = parent.getWorldScale(this.scaleTemp).x;
    const at = this.socket ? this.palm(gun.side, this.cgPos) : hand.localToWorld(this.cgPos.copy(grips?.[gun.side].center ?? PALM_R).multiplyScalar(0.75));
    const held = 1 + 0.45 * w; // кисти крупные: в руке пистолет больше, чем на сукне
    at.sub(this.cgPos2.copy(gun.grip).multiplyScalar(scale * held).applyQuaternion(turn));
    gun.object.scale.setScalar(held);
    gun.object.position.copy(parent.worldToLocal(at));
    gun.object.quaternion.copy(turn.premultiply(parent.getWorldQuaternion(this.cgParent).invert()));
  }

  /** Убит: 0 — живой, 1 — упал головой на стол; толчок от пули гаснет сам. */
  private dead = 0;
  private deadWant = false;
  private jolt = 0;
  private wound: THREE.Mesh[] = [];
  /** Наклон корпуса, при котором голова лежит на сукне (у каждой модели свой); null — ещё не посчитан. */
  private slump: number | null = null;

  /** Застрелили (или новый раунд — снова за столом). `quiet` — уже был убит: без толчка и сразу. */
  setDead(on: boolean, quiet = false): void {
    if (on === this.deadWant) return;
    this.deadWant = on;
    this.slump = null;
    this.stopHabit();
    if (on) {
      if (quiet) this.dead = 1;
      else this.jolt = 1;
      this.makeWound();
    } else {
      for (const cube of this.wound) cube.removeFromParent();
      this.wound = [];
    }
  }

  /** Точки головы (с волосами) в осях её шарнира — чтобы положить её ровно на сукно. */
  private headPoints(): THREE.Vector3[] {
    const body = this.model?.getObjectByName('M_body__skinned') as THREE.SkinnedMesh | undefined;
    const bone = body?.skeleton.bones.indexOf(this.joint('M_head') as THREE.Bone) ?? -1;
    if (!body || bone < 0) return [];
    const position = body.geometry.getAttribute('position');
    const index = body.geometry.getAttribute('skinIndex');
    const toBone = body.skeleton.boneInverses[bone].clone().multiply(body.bindMatrix);
    const points: THREE.Vector3[] = [];
    for (let i = 0; i < position.count; i++) if (index.getX(i) === bone) points.push(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(toBone));
    return points;
  }

  /** Насколько наклонить корпус, чтобы самая нижняя точка головы легла на сукно (высота 0 мира). */
  private findSlump(): number {
    const points = this.headPoints();
    const torso = this.joint('M_torso');
    const head = this.joint('M_head');
    const rest = this.rest.get('M_head');
    if (!points.length || !torso.parent || !rest) return 0.95;
    this.root.updateMatrixWorld(true);
    const base = torso.parent.matrixWorld;
    const one = new THREE.Vector3(1, 1, 1);
    const at = new THREE.Vector3();
    const lowest = (angle: number): number => {
      const bend = new THREE.Matrix4().compose(torso.position, new THREE.Quaternion().setFromAxisAngle(AXIS_X, angle), one);
      const turn = new THREE.Matrix4().compose(head.position, new THREE.Quaternion().setFromEuler(new THREE.Euler(DEAD_HEAD.pitch - angle, DEAD_HEAD.yaw, DEAD_HEAD.roll)), one);
      const matrix = base.clone().multiply(bend).multiply(turn);
      return points.reduce((low, point) => Math.min(low, at.copy(point).applyMatrix4(matrix).y), Infinity);
    };
    let from = 0.3;
    let to = 1.4;
    for (let i = 0; i < 14; i++) {
      const middle = (from + to) / 2;
      if (lowest(middle) > 0) from = middle;
      else to = middle;
    }
    return from;
  }

  /** Убит: руки безвольно лежат на столе по бокам от головы ладонями вниз. */
  private dropArms(weight: number): void {
    this.root.updateMatrixWorld(true);
    const rootTurn = this.root.getWorldQuaternion(new THREE.Quaternion());
    const parentTurn = new THREE.Quaternion();
    const turn = new THREE.Quaternion();
    for (const side of ['L', 'R'] as const) {
      const out = side === 'L' ? 1 : -1;
      const parent = this.joint(`M_upperarm_${side}`).parent!;
      parentTurn.copy(rootTurn).invert().multiply(parent.getWorldQuaternion(turn));
      for (const [name, x, y, z] of DEAD_ARMS) {
        // Кость смотрит в −y, ладонь правой — +x, левой — −x: ладонь вниз.
        const yAxis = new THREE.Vector3(-x * out, -y, -z).normalize();
        const xAxis = new THREE.Vector3(0, out, 0);
        xAxis.addScaledVector(yAxis, -xAxis.dot(yAxis)).normalize();
        const want = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, yAxis, new THREE.Vector3().crossVectors(xAxis, yAxis)));
        this.joint(`${name}_${side}`).quaternion.slerp(parentTurn.invert().multiply(want), weight);
        parentTurn.copy(want);
      }
    }
  }

  /** Середина груди (мир): туда целятся и оттуда летят брызги. */
  chest(target: THREE.Vector3): THREE.Vector3 {
    this.root.updateMatrixWorld(true);
    this.joint('M_torso').getWorldPosition(target);
    const head = this.joint('M_head').getWorldPosition(this.ikA);
    return target.lerp(head, 0.62);
  }

  /** Красные кубики на груди: лежат на самой одежде (точку даёт луч спереди), вниз — потёк. */
  private makeWound(): void {
    const torso = this.joints.get('M_torso');
    if (!torso || !this.model || this.wound.length) return;
    const middle = this.chest(new THREE.Vector3());
    const metre = this.root.getWorldScale(new THREE.Vector3()).x;
    const quat = this.root.getWorldQuaternion(new THREE.Quaternion());
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(quat);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(quat);
    woundBox ??= new THREE.BoxGeometry(0.02, 0.02, 0.012);
    woundMaterials ??= BLOOD_COLORS.map((color) => matte(new THREE.MeshStandardMaterial({ color, roughness: 1 })));
    const arms = [this.joints.get('M_upperarm_L'), this.joints.get('M_upperarm_R'), this.joints.get('M_head')];
    const body: THREE.Object3D[] = [];
    const collect = (object: THREE.Object3D): void => {
      if (arms.includes(object) || !object.visible) return;
      if ((object as THREE.Mesh).isMesh) body.push(object);
      object.children.forEach(collect);
    };
    collect(torso);
    const ray = new THREE.Raycaster();
    const cells = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, -1], [1, 1], [2, 0], [0, -2], [-1, -2], [0, -3], [-1, -4], [-2, 1], [0, -5]];
    cells.forEach(([x, y], i) => {
      const from = middle.clone().addScaledVector(right, x * 0.02 * metre).addScaledVector(forward, 1.2 * metre);
      from.y += y * 0.02 * metre;
      ray.set(from, forward.clone().negate());
      const hit = ray.intersectObjects(body, false)[0];
      if (!hit) return;
      const cube = new THREE.Mesh(woundBox!, woundMaterials![(i * 3) % woundMaterials!.length]);
      cube.position.copy(torso.worldToLocal(hit.point));
      cube.quaternion.copy(torso.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(quat));
      torso.add(cube);
      this.wound.push(cube);
    });
  }

  /** Кивок (взял взятку). */
  nod(): void {
    this.behavior.nod();
  }

  /** Жест, который начнётся чуть позже (после события партии). */
  private habitNext: { act: Habit; wait: number } | null = null;

  /** Сделать свой жест сейчас (по имени; без имени — главный). false — рука занята. */
  doHabit(name?: string): boolean {
    const all = HABITS[modelOf(this.skin)] ?? [];
    const act = name ? all.find((habit) => habit.name === name) : all[0];
    return !!act && this.startHabit(act);
  }

  private startHabit(act: Habit): boolean {
    const side = this.fanSide === 'L' ? 'R' : 'L'; // рука без карт
    const busy = this.activity || this.throwClip || this.gestureClip || this.cigar || this.habit || this.reachWeight > 0 || !this.seated;
    // Вещь на голове (повязка, монокль, розовые очки) или повязка — лицо трогать нельзя.
    if (busy || (act.side && act.side !== side) || (act.anchor === 'head' && this.headSocket)) return false;
    if (act.glasses && this.faceGlasses.every(({ node }) => !node.visible)) return false;
    this.habit = { act, side, time: 0, mood: false };
    return true;
  }

  private stopHabit(): void {
    this.habit = null;
    this.habitNext = null;
  }

  /** Жест-привычка: рука идёт к лицу поверх позы, очки — за рукой. Зовётся после позы и головы. */
  private updateHabit(delta: number): void {
    this.habitWait -= delta;
    if (this.habitNext && (this.habitNext.wait -= delta) <= 0) {
      this.startHabit(this.habitNext.act);
      this.habitNext = null;
    }
    if (this.habitWait <= 0) {
      this.habitWait = 45 + Math.random() * 60;
      const all = HABITS[modelOf(this.skin)] ?? [];
      const act = all[Math.random() < 0.65 ? 0 : Math.floor(Math.random() * all.length)];
      if (act) this.startHabit(act);
    }
    const now = this.habit;
    if (now) {
      now.time += delta;
      const { act } = now;
      if (!now.mood && now.time >= act.mood.at) {
        now.mood = true;
        this.behavior.feel(act.mood.feelings[Math.floor(Math.random() * act.mood.feelings.length)], Priority.Social, act.mood.hold);
        if (act.mood.gaze) this.behavior.glance(act.mood.gaze, act.mood.hold);
      }
      // Рука занята другим делом (сигара, жест, карты перешли в неё) — бросает на полпути.
      if (this.cigar || this.gestureClip || now.side === this.fanSide || now.time >= act.seconds) this.habit = null;
    }
    const lift = now && now.act.glasses ? habitTrack(now.act.glasses, now.time) : 0;
    const follow = 1 - Math.exp(-(now ? 30 : 10) * delta);
    for (const { node, home } of this.faceGlasses) node.position.y += (home.y + lift - node.position.y) * follow;
    if (this.habit) {
      const { act, side, time } = this.habit;
      const sign = side === 'L' ? 1 : -1;
      const anchor = this.joint(act.anchor === 'head' ? 'M_head' : 'M_torso');
      anchor.updateWorldMatrix(true, false);
      // Кисть в системе головы: пальцы (−y) — вдоль point, ладонь (−x у левой, +x у правой) — вдоль palm.
      const y = this.hbY.set(act.point[0] * sign, act.point[1], act.point[2]).normalize().negate();
      const x = this.hbX.set(act.palm[0] * sign, act.palm[1], act.palm[2]).multiplyScalar(-sign);
      x.addScaledVector(y, -x.dot(y)).normalize();
      this.hbTurn.setFromRotationMatrix(this.hbMat.makeBasis(x, y, this.hbZ.crossVectors(x, y)));
      habitPoint(act, time, this.cgPos);
      this.cgPos.x *= sign;
      const tip = HABIT_FINGERS[act.fingers].tip;
      this.cgPos.sub(this.hbTip.set(tip[0] * sign, tip[1], tip[2]).applyQuaternion(this.hbTurn));
      anchor.localToWorld(this.cgPos);
      this.hbTurn.premultiply(anchor.getWorldQuaternion(this.cgParent));
      this.habitShape = act.fingers;
      // Последние полсекунды рука уже возвращается в позу.
      this.reach(side, time < act.seconds - 0.55 ? this.cgPos : null, this.hbTurn);
      this.habitWeight = this.reachWeight;
    } else if (this.habitWeight > 0) {
      if (!this.cigar) this.reach(this.reachSide, null);
      this.habitWeight = this.reachWeight;
    }
  }

  /** Событие партии для этого персонажа: реакцию выбирает его характер. */
  event(event: CharacterEvent): void {
    this.behavior.onEvent(event);
    const act = habitFor(modelOf(this.skin), event.type);
    // Не в ту же секунду, а чуть погодя: сначала сам ход или карты.
    if (act) this.habitNext = { act, wait: 0.9 + Math.random() * 1.2 };
  }

  /** Показать эмоцию на `seconds` секунд (как игровое событие). */
  feel(feeling: Feeling, seconds: number): void {
    this.behavior.feel(feeling, Priority.Game, seconds);
  }

  /** Сменить характер (за столом он закреплён за игроком). */
  setPersonality(personality: Personality): void {
    if (personality !== this.behavior.personality) this.behavior = new Behavior(personality);
  }

  /** Куда он сейчас хочет смотреть (решает поведение; точку на столе находит Players). */
  get gaze(): Gaze {
    return this.mind?.gaze ?? { kind: 'active' };
  }

  /** Его ход: через пару секунд он задумывается и смотрит в карты. Выключить — когда ход сделан. */
  setWaiting(on: boolean): void {
    this.behavior.setTurn(on);
  }

  /** Скорость перехода к клипу `want` (1/с): см. FADE_RATE. */
  private fadeRate(want: Clip): number {
    if (want === 'throw_r' || want === 'throw_l' || want === 'throwfree_r' || want === 'throwfree_l') return FADE_RATE.throwIn;
    // Бросок закончился, но ещё не погас — выходим из него быстро, как из резкого движения.
    const throwWeight = Math.max(
      ...(['throw_r', 'throw_l', 'throwfree_r', 'throwfree_l'] as Clip[]).map((clip) => this.weights.get(clip) ?? 0),
    );
    if (throwWeight > 0.02) return FADE_RATE.throwOut;
    if (want === 'gesture_scratch') return FADE_RATE.gesture;
    if (want === this.activity) return FADE_RATE.activity;
    if (want === 'empty_lap' || want === 'empty_belly') return FADE_RATE.empty;
    // Только что закончилось дело или жест — руки возвращаются в позу так же быстро.
    for (const clip of ['gesture_scratch', 'shuffle_riffle', 'shuffle_overhand', 'shuffle_strip', 'deal'] as Clip[]) {
      if ((this.weights.get(clip) ?? 0) > 0.02) return FADE_RATE.activity;
    }
    return FADE_RATE.pose;
  }

  update(time: number, delta: number): void {
    if (this.joints.size === 0) return;
    const t = time + this.phase;
    // Плавное приближение к цели, одинаковое при 30 и 144 кадрах в секунду (экспоненциальное
    // затухание по времени, а не «долю пути за кадр»).
    const k = 1 - Math.exp(-6 * delta);

    // Что он чувствует и куда смотрит — решает поведение (характер, события, покой).
    this.behavior.hasCards = this.seated && !this.empty;
    const mind = this.behavior.update(delta);
    this.mind = mind;
    const thinking = mind.feeling === 'thinking' && mind.gaze.kind === 'cards';
    if (this.drunkLeft > 0) this.drunkLeft = Math.max(0, this.drunkLeft - delta);
    const tipsy = this.tipsy;
    this.inhale += ((this.inhaleWant ? 1 : 0) - this.inhale) * (1 - Math.exp(-8 * delta));
    // Навеселе: веки наполовину опущены и раз в ~2.6 с медленно закрываются почти до конца.
    const slowBlink = tipsy > 0 ? Math.max(0, Math.sin(t * 2.4) - 0.75) * 4 * 0.45 : 0;
    this.lidsNow = Math.max(this.inhale * 0.7, tipsy * (0.45 + slowBlink), this.dead);
    this.updateFace(mind, delta);

    // Руки и пальцы — анимации из Blender; какая из них сейчас нужна — плавно набирает вес.
    // Поза меняется сама время от времени (не во время дела и не когда думает).
    this.poseLeft -= delta;
    // С сигарой в руке позу не меняет: рука с картами при смене позы прошла бы рядом с сигарой.
    if (this.poseLeft <= 0 && !this.activity && !this.cigar && !(this.poker && !this.empty)) {
      this.poseLeft = 18 + Math.random() * 22;
      const others = POSE_NAMES.filter((name) => name !== this.sitPose);
      this.sitPose = others[Math.floor(Math.random() * others.length)];
    }
    if (this.gestureClip) {
      this.gestureLeft -= delta;
      if (this.gestureLeft <= 0) this.gestureClip = null;
    }
    if (this.throwClip) {
      this.throwLeft -= delta * THROW_SPEED;
      if (this.throwLeft <= 0) this.throwClip = null;
    }
    // Задумался — подпирает подбородок (рукой, свободной от карт в этой позе).
    const chin: SitPose = SIT_POSES[this.sitPose] === 'L' ? 'pose_l_chin' : 'pose_r_chin';
    // С сигарой в руке поза замирает (та, в которой он её взял): не подпирает подбородок, не начинает
    // проигрывать — рука с картами не проходит мимо лица и сигары.
    const sit: SitPose = this.cigar ? (this.cigarSit ??= this.lastSit) : this.losing && !this.poker ? 'pose_loser' : thinking ? chin : this.sitPose;
    if (!this.cigar) this.cigarSit = null;
    this.lastSit = sit;
    const want: Clip = this.deadWant ? this.emptyPose : this.activity ?? this.throwClip ?? this.gestureClip ?? (this.empty ? this.emptyPose : sit);
    // У каждого вида движения своё время перехода: позу на стуле меняют не спеша, за дело берутся
    // быстрее, бросок — резкий. Скорость не зависит от частоты кадров.
    const fade = 1 - Math.exp(-this.fadeRate(want) * delta);
    for (const [name, action] of this.actions) {
      let weight = (this.weights.get(name) ?? 0) + ((name === want ? 1 : 0) - (this.weights.get(name) ?? 0)) * fade;
      // Погасший клип — ровно ноль: иначе mixer вечно считал бы все двадцать клипов с весом в миллионные доли.
      if (name !== want && weight < 0.002) weight = 0;
      this.weights.set(name, weight);
      action.setEffectiveWeight(weight);
    }
    for (const [name, quaternion] of this.animated) this.joint(name).quaternion.copy(quaternion);
    this.mixer?.update(delta);
    for (const name of ARM_RESTORE) {
      const saved = this.animated.get(name) ?? new THREE.Quaternion();
      this.animated.set(name, saved.copy(this.joint(name).quaternion));
    }

    // Наклоны корпуса и головы от эмоции (поверх анимации), в темпе характера.
    const look = mind.look;
    const tempo = this.behavior.personality.tempo;
    const kk = 1 - Math.exp(-4.5 * tempo * delta);
    // Затягивается — голова прямо (не смотрит в карты и на стол): иначе лицо наклонилось бы к руке с сигарой.
    const smoking = !!this.cigar && this.cigar.phase > 0.3 && this.cigar.phase < CIGAR_SMOKE.chest + 0.4;
    const gazeDown = smoking ? 0 : mind.gaze.kind === 'cards' ? (this.poker ? 0.55 : 0.42) : mind.gaze.kind === 'table' ? 0.26 : 0;
    this.lean.torso += (look.lean + (this.poker && !this.empty && !this.activity ? POKER.lean : 0) - mind.leanBack * 0.12 - this.lean.torso) * kk;
    this.lean.head += ((smoking ? 0 : look.headDown) + gazeDown + (this.activity ? WORK_HEAD[this.activity] : 0) - this.lean.head) * kk;
    this.lean.tilt += (look.headTilt - this.lean.tilt) * kk;

    // Дыхание и лёгкое покачивание корпуса.
    const torso = this.joint('M_torso');
    torso.position.y = this.torsoY + Math.sin(t * 1.3) * 0.004;
    torso.rotation.x += this.lean.torso;
    torso.rotation.y += Math.sin(t * 0.31) * 0.03;

    // Голова: куда смотрит (на ходящего, соперника, в карты, на стол), кивок, «нет», наклон.
    const head = this.joint('M_head');
    const headRest = this.rest.get('M_head') ?? new THREE.Euler();
    // Свои карты — в руке сбоку: голова чуть поворачивается к ней; стол и дело — прямо перед собой.
    const cardsYaw = this.poker ? 0 : this.fanSide === 'R' ? 0.12 : -0.12;
    // Затягивается — голова прямо, чуть к руке с сигарой: иначе, глядя на соседа, он не донёс бы её до рта.
    const yaw = smoking
      ? this.cigar!.side === 'R' ? -0.1 : 0.1
      : this.activity || mind.gaze.kind === 'table' ? 0 : mind.gaze.kind === 'cards' ? cardsYaw : this.targetYaw;
    const bow = this.habit?.act.bow ? habitTrack(this.habit.act.bow, this.habit.time) : 0;
    const nod = mind.nod + Math.sin(t * 0.7) * 0.02 + bow;
    const turn = this.habit?.act.turn ? habitTrack(this.habit.act.turn, this.habit.time) * (this.habit.side === 'L' ? 1 : -1) : 0;
    head.rotation.y += (headRest.y + yaw + turn + mind.shake - head.rotation.y) * (1 - Math.exp(-3.2 * tempo * delta));
    // Навеселе: голова качается вслед за корпусом (с отставанием, сильнее) и чуть свешивается вперёд.
    // Это цель плавного движения головы, а не добавка за кадр — иначе наклон копился бы.
    const drunkRoll = tipsy > 0 ? Math.sin(t * 1.15 - 0.9) * 0.14 * tipsy : 0;
    const drunkDroop = tipsy > 0 ? (0.12 + Math.sin(t * 0.6) * 0.04) * tipsy : 0;
    head.rotation.x += (headRest.x + this.lean.head + nod + drunkDroop - head.rotation.x) * k;
    head.rotation.z += (headRest.z + this.lean.tilt + Math.sin(t * 0.43) * 0.02 + drunkRoll - head.rotation.z) * k;
    // Убит: от пули дёрнулся назад, потом рухнул головой на стол и лежит.
    this.dead = THREE.MathUtils.clamp(this.dead + (this.deadWant ? delta / DEAD_FALL : -delta / 0.6), 0, 1);
    this.jolt = Math.max(0, this.jolt - delta / 0.45);
    if (this.dead > 0) {
      const kick = this.jolt * this.jolt;
      torso.rotation.x -= 0.25 * kick;
      head.rotation.x -= 0.35 * kick;
      this.slump ??= this.findSlump();
      // Падает с разгоном; коснувшись стола, голова чуть подскакивает и замирает.
      const fall = THREE.MathUtils.clamp((this.dead - 0.2) / 0.5, 0, 1);
      const limp = fall * fall;
      const bounce = fall < 1 || !this.deadWant ? 0 : Math.sin(Math.PI * THREE.MathUtils.clamp((this.dead - 0.7) / 0.18, 0, 1)) * 0.05;
      torso.rotation.set(
        THREE.MathUtils.lerp(torso.rotation.x, this.slump - bounce, limp),
        THREE.MathUtils.lerp(torso.rotation.y, 0, limp),
        THREE.MathUtils.lerp(torso.rotation.z, 0, limp),
      );
      head.rotation.set(
        THREE.MathUtils.lerp(head.rotation.x, DEAD_HEAD.pitch - this.slump, limp),
        THREE.MathUtils.lerp(head.rotation.y, DEAD_HEAD.yaw, limp),
        THREE.MathUtils.lerp(head.rotation.z, DEAD_HEAD.roll, limp),
      );
      this.dropArms(limp);
    }
    if (tipsy > 0) {
      // Навеселе: корпус медленно качается из стороны в сторону (корпус каждый кадр от позы клипа).
      torso.rotation.z += Math.sin(t * 1.15) * 0.075 * tipsy;
      torso.rotation.x += Math.sin(t * 0.8 + 1) * 0.025 * tipsy;
    }
    if (this.blushMaterial) {
      this.blushMaterial.opacity = 0.6 * tipsy;
      for (const cheek of this.blush) cheek.visible = tipsy > 0.01;
    }

    // Веер карт — в ладони той руки, что держит карты (в жесте — в правой), или между ладонями.
    // При броске свободной рукой веер остаётся в держащей руке; при прежнем броске — в бросающей.
    const holds = this.throwClip
      ? FREE_THROWS.has(this.throwClip)
        ? this.throwHolder
        : this.throwHand!
      : this.gestureClip
        ? 'R'
        : SIT_POSES[sit];
    const left = this.root.worldToLocal(this.palm('L', this.anchorTemp));
    const right = this.root.worldToLocal(this.palm('R', this.anchorTemp2));
    // Веер всегда в одном кулаке; кто держит обеими (проигрывающий) — в правом, левая рядом.
    this.fanSide = holds === 'L' ? 'L' : 'R';
    this.handAnchor.position.copy(this.fanSide === 'L' ? left : right);

    // Предмет в руке: рука тянется к нему поверх позы (вход ~0.35 с, выход ~0.5 с).
    this.planCigar();
    this.planGun();
    if (!this.cigar && !this.gun && !this.deadWant) this.updateHabit(delta);
    else this.habit = null;
    // Рука тянется и возвращается с плавным разгоном и торможением (за ~0.45 с и ~0.6 с), без рывка в первом кадре.
    this.reachLinear = THREE.MathUtils.clamp(this.reachLinear + (this.reachWant ? delta / 0.45 : -delta / (this.throwClip || this.activity ? 0.16 : 0.6)), 0, 1);
    this.reachWeight = smoothstep(this.reachLinear);
    if (this.reachWeight > 0.005) this.solveReach(this.reachSide, this.reachTarget, this.reachWeight, this.reachTurn);
    else this.reachWeight = 0;
    if (this.habitWeight > 0) this.bendFingers(this.reachSide, HABIT_FINGERS[this.habitShape].bend, this.reachWeight);
    this.holdPoker(this.fanSide, delta, mind.gaze.kind === 'cards' && !smoking);
    this.holdFan(this.fanSide, delta);
    this.holdCigar();
    this.placeGun();
  }
}
