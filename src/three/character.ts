// Персонаж за столом: кубическая модель
// public/models/characters/male_base.glb (метры, рост ≈ 1.75 м, смотрит на +Z; описание частей и вещей —
// male_base.json рядом). Части тела — «пустышки»-шарниры M_pelvis, M_torso, M_head, M_thigh_R … :
// чтобы посадить персонажа, бёдра поворачиваются вперёд, голени — вниз. Лицо — один из наборов
// деталей M_face_<эмоция>__head: переключаем их, и персонаж улыбается, хмурится, удивляется.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createLoader } from './loader';
import { METRE } from './table';

export * from '../shared/skin';
import { type Skin, DEFAULT_SKIN, HAIRS, OUTFITS_MALE, SKIN_TONES, skinKey } from '../shared/skin';

const BASE = `${import.meta.env.BASE_URL}models/characters/male_base`;

/** Высота бёдер над полом, когда персонаж сидит (м): на сиденье стула с небольшим утоплением. */
const HIP_HEIGHT = 0.5;
/** Высота шарнира бёдер у стоящего персонажа (м). */
const STANDING_HIP = 0.56;
/** Персонаж чуть меньше натуральной величины: за столом шириной 2.2 м четверо в полный рост тесны. */
const SCALE = 0.85;

interface Template {
  /** Модель как есть (детали не склеены): из неё собирается персонаж в нужном костюме. */
  scene: THREE.Object3D;
  /** Средний цвет кожи в самой модели (линейный): от него пересчитывается выбранный цвет кожи. */
  skinBase: THREE.Color;
}

/** Перекраска материала модели: `tint` заменяет его цвет, `scale` умножает цвета вершин. */
type Paint = Map<string, { tint?: THREE.Color; scale?: THREE.Color }>;

/** Материалы кожи: само тело, веки и ямочки на лице. */
const SKIN_MATERIALS = ['Vox_BlockSkin', 'Vox_BlockLid', 'Vox_BlockDimple'];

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

/** Один материал на всё тело: цвет каждой детали записан в её вершины. */
// Совсем матовый: с бликами (roughness < 1) под лампой персонажи блестели, будто стеклянные.
const BODY_MATERIAL = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, side: THREE.DoubleSide });
// Тень от персонажа считаем по задним граням: иначе на его же лице и волосах появлялись полосы («тень на себе»).
BODY_MATERIAL.shadowSide = THREE.BackSide;
/**
 * Самая большая яркость персонажа (0…1). Белый костюм и лицо под лампой и фонарями становились ярче
 * порога свечения картинки (bloom 0.9) и «горели» белым пятном. Яркость ограничиваем, сохраняя оттенок:
 * слишком яркий цвет целиком уменьшается до потолка, а не обрезается по каналам.
 */
const BODY_MAX_LIGHT = 0.82;
BODY_MATERIAL.onBeforeCompile = (shader) => {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <opaque_fragment>',
    `{
      float peak = max(max(outgoingLight.r, outgoingLight.g), outgoingLight.b);
      if (peak > ${BODY_MAX_LIGHT.toFixed(2)}) outgoingLight *= ${BODY_MAX_LIGHT.toFixed(2)} / peak;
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
    colors[i * 3] = (color ? color.getX(i) : 1) * tint.r;
    colors[i * 3 + 1] = (color ? color.getY(i) : 1) * tint.g;
    colors[i * 3 + 2] = (color ? color.getZ(i) : 1) * tint.b;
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
function mergeJoints(scene: THREE.Object3D, paint: Paint): void {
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
        // Лицо: свои детали — в один меш внутри группы лица (её видимость переключает эмоции).
        // Черты лица — чуть под очками и волосами (иначе они просвечивали сквозь них).
        const faceParts = itemMeshes(node).map(({ mesh, matrix }) => bakePart(mesh, LAYER_GAP, paint).applyMatrix4(matrix));
        const face = mergeParts(faceParts, `${node.name}__merged`);
        if (!face) continue;
        if ((node as THREE.Mesh).isMesh) {
          joint.remove(node);
          face.visible = node.visible;
          face.name = node.name;
          joint.add(face);
        } else {
          // Геометрия уже в координатах шарнира, а лицо лежит внутри группы — снимаем её сдвиг,
          // иначе он учитывался бы дважды и лицо оказывалось на полу.
          node.clear();
          face.applyMatrix4(node.matrix.clone().invert());
          node.add(face);
        }
        continue;
      }
      joint.remove(node);
      if (!node.visible || COVERED_BODY.test(node.name)) continue;
      const item = node.name.slice(2, node.name.indexOf('__'));
      const layer = item.startsWith('jacket') || item.startsWith('hair') ? OUTER_LAYER : LAYERS[item] ?? 1;
      for (const { mesh, matrix } of itemMeshes(node)) {
        parts.push(bakePart(mesh, (OUTER_LAYER - layer) * LAYER_GAP, paint).applyMatrix4(matrix));
      }
    }
    const merged = mergeParts(parts, `${joint.name}__merged`);
    if (merged) joint.add(merged);
  }
}

let template: Promise<Template | null> | null = null;

/** Загрузить модель один раз: скрыть вещи, которые не надеты по умолчанию (другие пиджаки, эмоции…). */
function loadTemplate(): Promise<Template | null> {
  if (!template) {
    template = Promise.all([
      createLoader().loadAsync(`${BASE}.glb`),
      fetch(`${BASE}.json`).then((response) => response.json() as Promise<{ items: { objects: string[]; default: boolean }[] }>),
    ])
      .then(([gltf, info]) => {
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
        return { scene: gltf.scene, skinBase };
      })
      .catch((error) => {
        console.warn('Персонаж не загрузился — за столом никого не будет', error);
        return null;
      });
  }
  return template;
}

/** Собранные модели по внешности (ключ — skinKey): одинаково одетые персонажи делят геометрию. */
const outfits = new Map<string, THREE.Object3D>();

/** Модель в нужном костюме, с нужным цветом кожи и с очками или без: детали склеены по шарнирам. */
function outfitModel(loaded: Template, skin: Skin): THREE.Object3D {
  const key = skinKey(skin);
  const ready = outfits.get(key);
  if (ready) return ready;
  const outfit = OUTFITS_MALE[skin.suit] ?? OUTFITS_MALE[0];
  const hair = `hair_${(HAIRS[skin.hair] ?? HAIRS[0]).item}`;
  const wear = new Set(['body', 'shirt_body', 'collar', outfit.jacket, 'trousers_plain', 'shoes_oxford', hair]);
  if (outfit.tie !== null) wear.add('tie');
  if (skin.glasses) wear.add('glasses_sunglasses');
  const scene = loaded.scene.clone(true);
  scene.traverse((object) => {
    // Вещи называются M_<вещь>__<часть>; лица (эмоции) переключаются отдельно.
    if (!object.name.startsWith('M_') || !object.name.includes('__') || object.name.startsWith('M_face_')) return;
    object.visible = wear.has(object.name.slice(2, object.name.indexOf('__')));
  });
  const paint: Paint = new Map();
  const suit = new THREE.Color(outfit.color);
  paint.set('Vox_Tint_jacket', { tint: suit });
  paint.set('Vox_Tint_trousers', { tint: suit });
  paint.set('Vox_Tint_shirt', { tint: new THREE.Color(outfit.shirt) });
  paint.set('Vox_Tint_shoes', { tint: new THREE.Color(outfit.shoes) });
  if (outfit.tie !== null) paint.set('Vox_Tint_tie', { tint: new THREE.Color(outfit.tie) });
  const tone = SKIN_TONES[skin.tone]?.color;
  if (tone !== undefined) {
    const target = new THREE.Color(tone);
    const scale = new THREE.Color(target.r / loaded.skinBase.r, target.g / loaded.skinBase.g, target.b / loaded.skinBase.b);
    for (const name of SKIN_MATERIALS) paint.set(name, { scale });
  }
  mergeJoints(scene, paint);
  outfits.set(key, scene);
  return scene;
}

/** Выражения лица: у модели для каждого есть набор деталей лица (M_face_<имя>__head). */
export type Emotion =
  | 'neutral'
  | 'smile'
  | 'laugh'
  | 'angry'
  | 'sad'
  | 'surprised'
  | 'smirk'
  | 'unimpressed'
  | 'furious'
  | 'shocked'
  | 'confident';

/** Поза тела: куда повёрнуты суставы. */
export type Mood = 'idle' | 'think' | 'cheer' | 'sulk' | 'shock' | 'proud';

type Pose = Record<string, [number, number, number]>;

// Повороты в радианах [по x, по y, по z] от исходной позы. Поворот по x с минусом поднимает опущенную
// конечность вперёд (так же сажают бёдра); по z левая рука (x > 0) уходит в сторону плюсом, правая — минусом.
const POSES: Record<Mood, Pose> = {
  idle: {},
  // Левая рука поднята к подбородку, голова чуть наклонена.
  think: {
    M_upperarm_L: [-0.75, 0, 0.1],
    M_forearm_L: [-1.85, 0, 0],
    M_head: [0.34, 0, 0.1],
    M_torso: [0.08, 0, 0],
  },
  // Руки вверх и в стороны — радость.
  cheer: {
    M_upperarm_L: [-0.5, 0, 2.2],
    M_upperarm_R: [-0.5, 0, -2.2],
    M_forearm_L: [-0.4, 0, 0],
    M_forearm_R: [-0.4, 0, 0],
    M_head: [-0.18, 0, 0],
    M_torso: [-0.08, 0, 0],
  },
  // Плечи опущены, взгляд вниз.
  sulk: {
    M_head: [0.38, 0, 0],
    M_torso: [0.12, 0, 0],
    M_upperarm_L: [0.12, 0, 0.1],
    M_upperarm_R: [0.12, 0, -0.1],
    M_forearm_L: [0, 0, 0],
    M_forearm_R: [0, 0, 0],
  },
  // Откинулся назад, руки чуть разошлись.
  shock: {
    M_torso: [-0.16, 0, 0],
    M_head: [-0.22, 0, 0],
    M_upperarm_L: [-0.3, 0, 0.7],
    M_upperarm_R: [-0.2, 0, -0.5],
    M_forearm_L: [-0.5, 0, 0],
    M_forearm_R: [0, 0, 0],
  },
  // Довольный: грудь вперёд, голова чуть набок.
  proud: {
    M_torso: [-0.07, 0, 0],
    M_head: [-0.08, 0, -0.1],
  },
};

/**
 * Основная поза, как держат карты: локти по бокам, предплечья вперёд, кисти перед собой на уровне груди
 * (≈ 0.35 м друг от друга), веер — между ними. Позы, где руки заняты другим, переопределяют нужные суставы.
 */
const HOLD: Pose = {
  // Левая — предплечье вперёд без скрутки: кисть стоит ребром, большим пальцем вверх (раньше
  // предплечье было повёрнуто вокруг своей оси, и кисть выглядела вывернутой).
  M_upperarm_L: [-0.35, 0, -0.08],
  M_forearm_L: [-1.25, 0, 0],
  M_upperarm_R: [-0.45, -0.1, 0.15],
  M_forearm_R: [0.3, 0.6, 0],
};

/** Чем заняты руки: тасует колоду, раздаёт или ничего особенного. */
export type Activity = 'shuffle' | 'deal' | null;

/**
 * Один цикл рифла на столе (с): деление → «домик» → карты слетают с больших пальцев → сведение → выравнивание.
 * Совпадает с тасовкой колоды на столе (TableView.shuffle): подход 0.3 с, два цикла, отход 0.3 с.
 */
const RIFFLE_CYCLE = 0.65;
/** Сколько секунд кисти едут к колоде, прежде чем начать рифл. */
const RIFFLE_START = 0.3;
/** Один бросок карты при раздаче (с): кисть хлёстко уходит к получателю и возвращается к колоде. */
const DEAL_FLICK = 0.42;

function smooth(edge0: number, edge1: number, x: number): number {
  const v = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return v * v * (3 - 2 * v);
}

/**
 * Поза рук за делом (по разбору видео: docs/hand-motion-reference.md). Руки низко у стола, перед
 * собой; каждое движение — подход, работа, отход. `time` — секунды с начала дела.
 * Возвращает позу и «дрожь» пальцев (0…1) — когда карты слетают с больших пальцев.
 */
function activityPose(activity: Exclude<Activity, null>, time: number): { pose: Pose; riffle: number } {
  if (activity === 'shuffle') {
    // Пока колода едет к раздающему — руки уже у края стола, цикл ещё не начался.
    const u = time < RIFFLE_START ? 0 : ((time - RIFFLE_START) / RIFFLE_CYCLE) % 1;
    // Половины расходятся «домиком» (0.15–0.3), держатся, пока карты слетают (до 0.68), сводятся (0.68–0.8).
    const apart = smooth(0.12, 0.3, u) * (1 - smooth(0.66, 0.8, u));
    const riffle = smooth(0.3, 0.36, u) * (1 - smooth(0.62, 0.68, u));
    // Выравнивание: короткое постукивание ладонями в конце цикла.
    const tap = u > 0.86 ? Math.sin(((u - 0.86) / 0.14) * Math.PI * 2) * 0.06 : 0;
    // Сидящий тянется к колоде у края стола: корпус наклонён, руки вытянуты, кисти — на сукне
    // по бокам колоды (углы подобраны по положению кистей над столом).
    return {
      riffle,
      pose: {
        M_torso: [0.4, 0, 0],
        M_head: [0.3, 0, 0],
        M_upperarm_L: [-1.6, 0, -0.6 + apart * 0.25 + tap],
        M_forearm_L: [0.1, 0, 0],
        M_hand_L: [0.15 + riffle * 0.15, -0.45 * apart, 0],
        M_upperarm_R: [-1.7, 0, 0.4 - apart * 0.25 - tap],
        M_forearm_R: [1.6, 0, 0],
        M_hand_R: [0.15 + riffle * 0.15, 0.45 * apart, 0],
      },
    };
  }
  // Раздача: колода в левой руке перед собой, правая — короткий хлёст кистью к получателю.
  const u = (time / DEAL_FLICK) % 1;
  const flick = Math.sin(Math.min(1, u / 0.6) * Math.PI); // 0 → 1 → 0 за первые 60 % цикла
  return {
    riffle: 0,
    pose: {
      M_torso: [0.2, 0, 0],
      M_head: [0.15, 0, 0],
      M_upperarm_L: [-1.6, 0, -0.6],
      M_forearm_L: [0.2, 0, 0],
      M_hand_L: [0.2, 0, 0],
      M_upperarm_R: [-1.1 - flick * 0.25, 0, 0.6 - flick * 0.2],
      M_forearm_R: [0.6 - flick * 0.4, flick * 0.35, 0],
      M_hand_R: [0, flick * 0.6, 0],
    },
  };
}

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
const FINGERS = ['finger1', 'finger2', 'finger3', 'finger4'];

export class Character {
  readonly group = new THREE.Group();
  /** Точка у кистей: отсюда расходится веер карт. */
  readonly handAnchor = new THREE.Object3D();
  /** Модель в метрах → в единицах игры; развёрнута лицом к столу. */
  private root = new THREE.Group();
  private joints = new Map<string, THREE.Object3D>();
  private faces = new Map<Emotion, THREE.Object3D>();
  private rest = new Map<string, THREE.Euler>();
  private torsoY = 0;
  private targetYaw = 0;
  private throwTime = 1;
  private nodTime = 1;
  private phase = Math.random() * 10;
  private emotion: Emotion = 'neutral';
  private shown: Emotion = 'neutral';
  private emoteLeft = 0;
  private mood: Mood = 'idle';
  /** Сколько секунд он уже ждёт своего хода (null — сейчас не его очередь). */
  private waiting: number | null = null;
  private glanceLeft = 2 + Math.random() * 4;
  private glanceYaw = 0;
  private lipTime = 0;
  /** Через сколько секунд в покое мелькнёт небольшая эмоция (улыбка, ухмылка, недовольство). */
  private microLeft = 8 + Math.random() * 12;
  private anchorTemp = new THREE.Vector3();
  /** Чем заняты руки, сколько секунд и насколько поза дела уже «включилась» (0…1). */
  private activity: Activity = null;
  private activityTime = 0;
  private activityBlend = 0;

  private seated: boolean;
  private skin: Skin;
  private model: THREE.Object3D | null = null;

  /** `skin` — костюм, цвет кожи и очки; `seated` — сидит за столом (иначе стоит, как в гардеробе). */
  constructor(skin: Skin = DEFAULT_SKIN, seated = true) {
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

  /** Поставить модель с текущей внешностью (после загрузки или смены костюма). */
  private mount(): void {
    const skin = this.skin;
    void loadTemplate().then((loaded) => {
      if (!loaded || skin !== this.skin) return; // пока грузилось, внешность уже сменили
      if (this.model) this.root.remove(this.model);
      const model = outfitModel(loaded, skin).clone(true);
      this.model = model;
      this.joints.clear();
      this.faces.clear();
      this.rest.clear();
      this.root.add(model);
      model.traverse((object) => {
        if (object.name.startsWith('M_') && !object.name.includes('__') && !(object as THREE.Mesh).isMesh) this.joints.set(object.name, object);
        for (const emotion of EMOTIONS) if (object.name === `M_face_${emotion}__head`) this.faces.set(emotion, object);
      });
      if (this.seated) {
        this.joint('M_thigh_L').rotation.x = -1.3;
        this.joint('M_thigh_R').rotation.x = -1.3;
        this.joint('M_shin_L').rotation.x = 1.22;
        this.joint('M_shin_R').rotation.x = 1.22;
      }
      // Исходная поза каждого шарнира: от неё отсчитываются все движения.
      for (const [name, joint] of this.joints) this.rest.set(name, joint.rotation.clone());
      this.torsoY = this.joint('M_torso').position.y;
      this.shown = 'neutral';
      this.applyFace(this.emotion);
    });
  }

  /** Руки берутся за дело: тасовать, раздавать — или возвращаются к обычной позе (null). */
  setActivity(activity: Activity): void {
    if (activity === this.activity) return;
    this.activity = activity;
    this.activityTime = 0;
  }

  /** Сменить костюм, цвет кожи или очки (гардероб). */
  setSkin(skin: Skin): void {
    if (skinKey(skin) === skinKey(this.skin)) return;
    this.skin = skin;
    this.mount();
  }

  /** Запасной «шарнир», пока модель грузится: с ним можно работать, он ни на что не влияет. */
  private dummy = new THREE.Object3D();

  private joint(name: string): THREE.Object3D {
    return this.joints.get(name) ?? this.dummy;
  }

  private applyFace(emotion: Emotion): void {
    if (this.faces.size === 0) return;
    this.shown = emotion;
    for (const [name, face] of this.faces) face.visible = name === emotion;
  }

  /** Повернуть голову к точке (в координатах сцены). */
  lookAt(point: THREE.Vector3): void {
    const local = this.group.worldToLocal(point.clone());
    this.targetYaw = THREE.MathUtils.clamp(Math.atan2(-local.x, -local.z), -1.1, 1.1);
  }

  /** Движение руки при броске карты. */
  throwCard(): void {
    this.throwTime = 0;
  }

  /** Кивок, когда персонаж берёт взятку. */
  nod(): void {
    this.nodTime = 0;
  }

  /** Показать эмоцию на `seconds` секунд (и позу тела, если она указана); потом лицо снова спокойное. */
  emote(emotion: Emotion, seconds: number, mood: Mood = 'idle'): void {
    this.emotion = emotion;
    this.emoteLeft = seconds;
    this.mood = mood;
    this.lipTime = 0;
  }

  /** Ждём его хода: через пару секунд он задумывается (рука у подбородка). Выключить — когда ход сделан. */
  setWaiting(on: boolean): void {
    if (on) this.waiting = this.waiting ?? 0;
    else this.waiting = null;
  }

  update(time: number, delta: number): void {
    if (this.joints.size === 0) return;
    const t = time + this.phase;
    const k = Math.min(1, delta * 6);

    // Эмоция заканчивается; задумавшийся продолжает думать, пока не его ход.
    if (this.emoteLeft > 0) {
      this.emoteLeft -= delta;
      if (this.emoteLeft <= 0) this.mood = 'idle';
    }
    if (this.waiting !== null) this.waiting += delta;
    const thinking = this.emoteLeft <= 0 && this.waiting !== null && this.waiting > 2.2;
    const mood: Mood = this.emoteLeft > 0 ? this.mood : thinking ? 'think' : 'idle';
    let face: Emotion = this.emoteLeft > 0 ? this.emotion : thinking ? 'unimpressed' : 'neutral';
    // Губы: смех — улыбка и смех быстро сменяют друг друга; в покое иногда мелькает ухмылка.
    this.lipTime += delta;
    if (face === 'laugh') face = Math.floor(this.lipTime * 6) % 2 === 0 ? 'laugh' : 'smile';
    else if (face === 'neutral' && Math.sin(t * 0.37) > 0.985) face = 'smirk';
    // В покое, пока никто не ждёт, время от времени мелькает небольшая эмоция.
    if (this.emoteLeft <= 0 && this.waiting === null) {
      this.microLeft -= delta;
      if (this.microLeft <= 0) {
        this.microLeft = 14 + Math.random() * 16; // реже: раз в 14–30 секунд
        const pool: Emotion[] = ['smile', 'smirk', 'unimpressed', 'surprised', 'smile', 'confident'];
        this.emote(pool[Math.floor(Math.random() * pool.length)], 1.1 + Math.random() * 0.9, 'idle');
      }
    }
    if (face !== this.shown) this.applyFace(face);

    // Дело рук (тасовка, раздача) плавно включается и выключается, а не прыгает.
    this.activityBlend += ((this.activity ? 1 : 0) - this.activityBlend) * Math.min(1, delta * 5);
    if (this.activity) this.activityTime += delta;
    const work = this.activity ? activityPose(this.activity, this.activityTime) : null;
    const blend = work ? this.activityBlend : 0;
    // За делом суставы следуют быстрее: движения рук короткие и чёткие.
    const armK = work ? Math.min(1, delta * 14) : k;

    // Суставы плавно приходят к позе (бёдра, голени и таз — «как сидит»).
    const pose = POSES[mood];
    for (const [name, joint] of this.joints) {
      const rest = this.rest.get(name);
      if (!rest) continue;
      if (name.startsWith('M_thigh') || name.startsWith('M_shin') || name === 'M_pelvis' || name.startsWith('M_finger') || name.startsWith('M_thumb') || name === 'M_head') continue;
      let target = pose[name] ?? HOLD[name] ?? [0, 0, 0];
      const busy = work?.pose[name];
      if (busy) target = [0, 1, 2].map((i) => target[i] + (busy[i] - target[i]) * blend) as [number, number, number];
      const step = busy ? armK : k;
      joint.rotation.x += (rest.x + target[0] - joint.rotation.x) * step;
      joint.rotation.y += (rest.y + target[1] - joint.rotation.y) * step;
      joint.rotation.z += (rest.z + target[2] - joint.rotation.z) * step;
    }

    // Дыхание и лёгкое покачивание корпуса.
    const torso = this.joint('M_torso');
    torso.position.y = this.torsoY + Math.sin(t * 1.3) * 0.004;
    torso.rotation.y = (this.rest.get('M_torso')?.y ?? 0) + Math.sin(t * 0.31) * 0.03;

    // Голова: смотрит на ходящего, иногда оглядывается, кивает; поза задаёт наклон.
    this.glanceLeft -= delta;
    if (this.glanceLeft <= 0) {
      this.glanceLeft = 2.5 + Math.random() * 5;
      this.glanceYaw = (Math.random() - 0.5) * 0.7;
    }
    const head = this.joint('M_head');
    const headRest = this.rest.get('M_head') ?? new THREE.Euler();
    const headPose = pose.M_head ?? [0, 0, 0];
    // Задумался — смотрит в свои карты (прямо перед собой и вниз), иначе — на ходящего и по сторонам.
    const yaw = thinking ? 0 : this.targetYaw + this.glanceYaw * (this.waiting === null ? 1 : 0.3);
    this.nodTime = Math.min(1, this.nodTime + delta / 0.6);
    const nod = Math.sin(this.nodTime * Math.PI) * 0.35 + Math.sin(t * 0.7) * 0.02;
    head.rotation.y += (headRest.y + yaw - head.rotation.y) * Math.min(1, delta * 4);
    // За делом голова опускается — смотрит на руки.
    const headWork = (work?.pose.M_head?.[0] ?? 0) * blend;
    head.rotation.x += (headRest.x + headPose[0] + headWork + nod - head.rotation.x) * k;
    head.rotation.z += (headRest.z + headPose[2] + Math.sin(t * 0.43) * 0.02 - head.rotation.z) * k;

    // Рука с картами: бросок. Пальцы левой руки постукивают, когда он думает.
    this.throwTime = Math.min(1, this.throwTime + delta / 0.45);
    this.joint('M_upperarm_R').rotation.x -= Math.sin(this.throwTime * Math.PI) * 0.55 * k;
    // Пальцы — каждый отдельно. В покое чуть шевелятся; задумавшись, левая постукивает;
    // при рифле пальцы выпрямляются (держат половины колоды), а большие дрожат — с них слетают карты.
    const tap = mood === 'think' ? 1 : 0.15;
    const riffle = (work?.riffle ?? 0) * blend;
    const holding = this.activity === 'shuffle' ? blend : 0;
    for (const side of ['L', 'R'] as const) {
      FINGERS.forEach((name, i) => {
        const finger = this.joint(`M_${name}_${side}`);
        const base = this.rest.get(`M_${name}_${side}`)?.x ?? 0;
        const idle = side === 'L' ? Math.max(0, Math.sin(t * 7 + i * 1.3)) * 0.35 * tap : Math.sin(t * 1.1 + i) * 0.04;
        // Хват колоды сверху: пальцы раскрыты (−), указательный (finger4) лежит на рубашке чуть согнутым.
        const grip = holding * (i === 3 ? -0.35 : -0.7);
        const flutter = riffle * Math.sin(t * 38 + i * 1.7) * 0.12;
        finger.rotation.x = base + idle * (1 - holding) + grip + flutter;
      });
      const thumb = this.joint(`M_thumb_${side}`);
      const thumbBase = this.rest.get(`M_thumb_${side}`)?.x ?? 0;
      // Большой палец приподнимает уголок половины и «отпускает» карты по одной.
      thumb.rotation.x = thumbBase - holding * 0.3 + riffle * (0.25 + Math.sin(t * 46) * 0.2);
    }
    // Веер карт — в согнутой правой руке: нижний край карт в ладони, чуть впереди запястья.
    const right = this.root.worldToLocal(this.joint('M_hand_R').getWorldPosition(this.anchorTemp));
    this.handAnchor.position.set(right.x, right.y + 0.02, right.z + 0.05);
    // Правая кисть с картами слегка «играет» веером.
    this.joint('M_hand_R').rotation.z = (this.rest.get('M_hand_R')?.z ?? 0) + Math.sin(t * 0.9) * 0.05;
  }
}
