// Сцена с закатом из 3D-сессии (assets/3d/export/environment/background/, копия в public/models/scene/).
//
// Все модели — в метрах, в одной системе координат glTF (Y вверх, море — в сторону -Z).
// Стол в этой системе стоит в точке (0, 0, 2.3), сукно на высоте 0.72 м. В игре сукно на y = 0,
// центр стола — в начале координат, 1 метр = METRE единиц. Поэтому всё сдвигаем на (0, -0.72, -2.3)
// и масштабируем на METRE.
//
// Сцена делится на две части:
//  - ближняя (каменный зал с запечённым светом) — в основной сцене;
//  - дальняя (небо, море, солнце, облака, город, остров, горы, парусник) — до 7 км; её рисуем
//    отдельной сценой и отдельной камерой с большой дальностью, чтобы не потерять точность глубины.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createLoader } from './loader';
import { METRE } from './table';

const BASE = `${import.meta.env.BASE_URL}models/scene/`;
/**
 * На сколько метров стол со стульями стоит дальше от балюстрады, чем в сцене Blender:
 * так с места игрока видны колонны с аркой по бокам, без приближения.
 */
const SCENE_SHIFT = 2.4;
/** На сколько метров терраса сдвинута вправо: стол с игроками в кадре на 5 % левее. */
const SCENE_SIDE = 0.65;
/**
 * Каменный игровой зал: перед (стол, арки на море, камин), зад (бильярд, бар, диван) и потолок
 * (узел «ceiling» прячется в виде сверху). Свет и тени комнаты посчитаны заранее в Blender
 * (assets/3d/scripts/environment/hall) и лежат в цветах вершин: COLOR_0 — закат, COLOR_1 — ночь.
 */
const HALL_FILE = 'hall';
/**
 * Время суток за окнами («карта») — закат или ночь. Его задаёт партия (правила: случайно, закат, ночь);
 * до начала партии — случайно. «?sky=night» / «?sky=sunset» в адресе — выбрать явно (для проверки),
 * тогда правила партии на фон не влияют.
 */
export type { Sky } from '../engine/settings';
import type { Sky } from '../engine/settings';
export const URL_SKY: Sky | null = (() => {
  try {
    const wanted = new URLSearchParams(window.location.search).get('sky');
    if (wanted === 'night' || wanted === 'sunset') return wanted;
  } catch {
    // нет адресной строки (тесты)
  }
  return null;
})();
export const SKY: Sky = URL_SKY ?? (Math.random() < 0.5 ? 'night' : 'sunset');
/**
 * Всё за пределами комнаты (небо, солнце или луна, море, остров, город, горы, сад за окнами) —
 * одна запечённая панорама (models/scene/panorama_<время>.glb, описание — panorama.json):
 * полосы-картинки на R ≈ 4 км и запасной куб за ними. Раньше было восемь моделей.
 */
const panoramaFile = (sky: Sky) => `panorama_${sky}`;

/** Перевод из метров сцены в координаты игры. */
function sceneRoot(): { outer: THREE.Group; inner: THREE.Group } {
  const outer = new THREE.Group();
  outer.scale.setScalar(METRE);
  const inner = new THREE.Group();
  inner.position.set(SCENE_SIDE, -0.72, -2.3 - SCENE_SHIFT);
  outer.add(inner);
  return { outer, inner };
}

/** Точка из метров сцены (glTF) в координаты игры. */
export function fromScene(x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3((x + SCENE_SIDE) * METRE, (y - 0.72) * METRE, (z - 2.3 - SCENE_SHIFT) * METRE);
}

/** Общий свет зала для людей, стола и кресел: тёплый, как отражённый от камня. Сам зал им не освещается. */
const ROOM_AMBIENT = new THREE.Color(0x7c5a4c);
const ROOM_TOP = new THREE.Color(0xffd2b4);
const ROOM_GROUND = new THREE.Color(0x4a3028);
/** Свет по времени суток. Закат: солнце низко над морем; ночь: луна, холодный слабый свет. */
const LIGHTING: Record<Sky, { sunDirection: THREE.Vector3; sunColor: THREE.Color; sunStrength: number; ambient: THREE.Color; skyTop: THREE.Color; skyGround: THREE.Color; loadingSky: THREE.Color }> = {
  sunset: {
    sunDirection: new THREE.Vector3(0, 65.5, -3500).normalize(),
    // Не прямое солнце, а розово-оранжевое свечение неба: слабее и розовее.
    sunColor: new THREE.Color(0.98, 0.42, 0.36),
    sunStrength: 0.8,
    ambient: new THREE.Color(0x7c5a58),
    skyTop: new THREE.Color(0xffc8c0),
    skyGround: ROOM_GROUND,
    loadingSky: new THREE.Color('#5a2f55'),
  },
  night: {
    sunDirection: new THREE.Vector3(-0.0354, 0.0531, -0.998).normalize(),
    sunColor: new THREE.Color(0.55, 0.65, 1.0),
    sunStrength: 0.42,
    ambient: ROOM_AMBIENT,
    skyTop: ROOM_TOP,
    skyGround: ROOM_GROUND,
    loadingSky: new THREE.Color('#0d1230'),
  },
};
export type SkyLighting = (typeof LIGHTING)[Sky];
export function lightingFor(sky: Sky): SkyLighting {
  return LIGHTING[sky];
}
/** Тёплый свет фонарей в арках: подсвечивает людей и стол со стороны моря. */
export const LANTERN_POSITIONS = [fromScene(-2.74, 1.35, 0), fromScene(2.74, 1.35, 0)];

export interface SunsetScene {
  near: Hall;
  far: THREE.Group;
}

export interface Hall {
  group: THREE.Group;
  /** Показать запечённый свет заката или ночи. */
  setSky(sky: Sky): void;
  /** Настроение раунда: множитель запечённого света (1 — обычный). */
  setTint(tint: THREE.Color): void;
  /** «Тёмная»: 0 — обычно, 1 — видно только зал рядом со столом под белой лампой, к балкону и углам — темнота. */
  setNight(level: number): void;
}

/** «Тёмная» в шейдере зала: 0…1. */
const hallNight = { value: 0 };

/**
 * Материал зала: без освещения, цвет — готовый свет из вершин. В файле хранится корень из яркости
 * (в тенях так хватает 8 бит), здесь возводим его обратно в квадрат.
 */
function bakedMaterial(): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = hallNight;
    // Стол — в начале координат: от него считаем, далеко ли точка зала (в метрах).
    shader.vertexShader = `varying vec3 vHallAt;\n${shader.vertexShader}`
      .replace('#include <color_vertex>', '#include <color_vertex>\n\tvColor.rgb *= vColor.rgb;')
      .replace('#include <project_vertex>', `#include <project_vertex>\n\tvHallAt = (modelMatrix * vec4(transformed, 1.0)).xyz / ${METRE.toFixed(4)};`);
    // Глубже тени и живее свет: тёмные углы темнее, пятна света у ламп остаются, а сами лампы и свечи горят
    // ярче порога свечения — вокруг них мягкий ореол.
    shader.fragmentShader = `uniform float uNight;\nvarying vec3 vHallAt;\n${shader.fragmentShader}`.replace(
      '#include <opaque_fragment>',
      `float hallLuma = dot(vColor.rgb, vec3(0.3, 0.55, 0.15));
      outgoingLight *= mix(0.62, 1.12, smoothstep(0.02, 0.3, hallLuma)) + 1.1 * smoothstep(0.62, 0.95, hallLuma);
      // «Тёмная»: солнце и огни зала погасли, осталась белая лампа над столом — её свет слабеет с расстоянием.
      float hallFar = length(vHallAt.xz);
      vec3 lampLit = vec3(0.92, 0.96, 1.0) * min(dot(outgoingLight, vec3(0.3, 0.5, 0.2)), 0.5) * (0.75 * exp(-hallFar * hallFar / 7.0) + 0.05 * exp(-hallFar * hallFar / 40.0));
      outgoingLight = mix(outgoingLight, lampLit, uNight);
      #include <opaque_fragment>`,
    );
  };
  return material;
}

/** Оттенок запечённого света зала: на закате камень розовее и не такой яркий, ночью холоднее и темнее стола. */
const HALL_TINT: Record<Sky, THREE.Color> = { sunset: new THREE.Color(0.86, 0.74, 0.86), night: new THREE.Color(0.8, 0.84, 1.0) };

function buildHall(model: THREE.Object3D): Hall {
  const material = bakedMaterial();
  const sets: { geometry: THREE.BufferGeometry; colors: Record<Sky, THREE.BufferAttribute | THREE.InterleavedBufferAttribute> }[] = [];
  model.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const { geometry } = mesh;
    sets.push({ geometry, colors: { sunset: geometry.getAttribute('color') as THREE.BufferAttribute, night: geometry.getAttribute('color_1') as THREE.BufferAttribute } });
    geometry.deleteAttribute('color_1');
    mesh.material = material;
    mesh.castShadow = mesh.receiveShadow = false;
  });
  const root = sceneRoot();
  root.inner.add(model);
  let shown: Sky = 'sunset';
  const mood = new THREE.Color(1, 1, 1);
  return {
    group: root.outer,
    setTint(tint) {
      mood.copy(tint);
      material.color.copy(HALL_TINT[shown]).multiply(mood);
    },
    setNight(level) {
      hallNight.value = level;
    },
    setSky(sky) {
      shown = sky;
      material.color.copy(HALL_TINT[sky]).multiply(mood);
      for (const { geometry, colors } of sets) geometry.setAttribute('color', colors[sky]);
    },
  };
}

/** Общие материалы светящихся частей фона (небо — отдельно: его видно изнутри). */
const GLOW_MATERIALS: { sky?: THREE.MeshBasicMaterial; glow?: THREE.MeshBasicMaterial } = {};

/** Материалы панорамы: картинка без освещения (по одному на картинку). */
const PANORAMA_MATERIALS = new Map<string, THREE.MeshBasicMaterial>();

const panoramaTint = new THREE.Color(1, 1, 1);
/** Настроение раунда: множитель всей картинки за окнами. */
export function tintPanorama(tint: THREE.Color): void {
  panoramaTint.copy(tint);
  for (const material of PANORAMA_MATERIALS.values()) material.color.copy(tint);
}

/**
 * Закат мягче: жёлтое солнце и его дорожка на воде — розово-персиковые и не такие яркие, небо чуть розовее.
 * Окна города тоже теплеют, фиолетовая вода и горы почти не меняются.
 */
function softenSun(material: THREE.MeshBasicMaterial): void {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      float glare = smoothstep(0.22, 0.6, diffuseColor.g) * smoothstep(0.5, 0.8, diffuseColor.r);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.37, 0.25), glare * 0.9);
      diffuseColor.rgb *= vec3(0.94, 0.95, 1.06);`,
    );
  };
}

function prepare(model: THREE.Object3D): void {
  model.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const material = mesh.material as THREE.MeshStandardMaterial;
    if (material.name.startsWith('Pano_')) {
      // Панорама — готовая картинка: без света и тумана, видна изнутри. Цветокоррекция — общая со всей сценой.
      // Запасной куб (Pano_<время>_b…) — за полосами: рисуется первым.
      let basic = PANORAMA_MATERIALS.get(material.uuid);
      if (!basic) {
        if (material.map) material.map.colorSpace = THREE.SRGBColorSpace;
        basic = new THREE.MeshBasicMaterial({ map: material.map, color: panoramaTint, depthWrite: false, fog: false, side: THREE.DoubleSide });
        if (/sunset/i.test(material.name)) softenSun(basic);
        PANORAMA_MATERIALS.set(material.uuid, basic);
      }
      mesh.material = basic;
      mesh.renderOrder = /_b[pn][xyz]$/.test(material.name) ? -2 : -1;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      return;
    }
    const glowColors = mesh.geometry.getAttribute('color_1');
    if (glowColors) {
      // Небо, море с дорожкой, солнце и облака светятся сами: их цвет — во втором наборе
      // цветов вершин (COLOR_1), первый набор у них белый. Освещение на них не действует.
      mesh.geometry.setAttribute('color', glowColors);
      mesh.geometry.deleteAttribute('color_1');
      const sky = material.name.startsWith('PreviewSky');
      // Купол неба смотрит гранями наружу, а мы внутри него — рисуем обе стороны.
      // Материал общий на всех: тогда облака, море и солнце склеиваются в одну отрисовку.
      if (!GLOW_MATERIALS[sky ? 'sky' : 'glow']) {
        GLOW_MATERIALS[sky ? 'sky' : 'glow'] = new THREE.MeshBasicMaterial({
          vertexColors: true,
          fog: false,
          depthWrite: !sky,
          side: sky ? THREE.DoubleSide : THREE.FrontSide,
        });
      }
      mesh.material = GLOW_MATERIALS[sky ? 'sky' : 'glow']!;
      if (sky) mesh.renderOrder = -1;
    }
    // Полированный пол (шероховатость 0.08) в игре даёт слепящий блик от света над столом —
    // делаем поверхности чуть матовее.
    const standard = mesh.material as THREE.MeshStandardMaterial;
    if (standard.isMeshStandardMaterial && standard.roughness < 0.5) standard.roughness = 0.5;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
  });
}

/** Панорама за окнами для времени суток `sky` (в координатах игры). */
export async function loadPanorama(sky: Sky): Promise<THREE.Group> {
  const gltf = await createLoader().loadAsync(`${BASE}${panoramaFile(sky)}.glb`);
  const far = sceneRoot();
  prepare(gltf.scene);
  far.inner.add(mergeStatic(gltf.scene));
  return far.outer;
}

/** Загрузить комнату и панораму. Если хоть один файл не загрузился — ошибка (останется закатный фон). */
export async function loadSunsetScene(sky: Sky): Promise<SunsetScene> {
  const [model, far] = await Promise.all([createLoader().loadAsync(`${BASE}${HALL_FILE}.glb`), loadPanorama(sky)]);
  const near = buildHall(model.scene);
  near.setSky(sky);
  return { near, far };
}

/**
 * Ключ материала по его настройкам: в моделях из Blender у каждой детали свой материал (~135 штук),
 * хотя большинство отличаются разве что именем. Одинаковые по виду материалы склеиваются в одну
 * отрисовку — так отрисовок в кадре меньше в разы. Материал со своим шейдером сравниваем только сам с собой.
 */
function materialKey(material: THREE.Material): string {
  if (material.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return material.uuid;
  const m = material as THREE.MeshStandardMaterial;
  const hex = (color?: THREE.Color) => (color ? color.getHexString() : '-');
  const num = (value?: number) => (value === undefined ? '-' : value.toFixed(3));
  return [
    m.type, hex(m.color), num(m.roughness), num(m.metalness), hex(m.emissive), num(m.emissiveIntensity),
    m.side, m.transparent, num(m.opacity), m.vertexColors, m.depthWrite, m.depthTest, m.fog, num(m.alphaTest),
    m.flatShading, m.toneMapped, m.blending, m.map?.uuid ?? '-', m.emissiveMap?.uuid ?? '-', m.normalMap?.uuid ?? '-',
    m.roughnessMap?.uuid ?? '-', m.metalnessMap?.uuid ?? '-', m.aoMap?.uuid ?? '-', m.alphaMap?.uuid ?? '-',
  ].join('|');
}

/**
 * Склеить неподвижную модель: все её куски с одинаковым материалом (и настройками теней)
 * становятся одним мешем. Сотни отдельных домиков, облаков и звеньев цепи — это сотни отрисовок
 * в каждом кадре; после склейки их несколько десятков. Возвращает группу с тем же положением,
 * поворотом и масштабом, что у `root`.
 */
export function mergeStatic(root: THREE.Object3D): THREE.Group {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const buckets = new Map<string, { material: THREE.Material; mesh: THREE.Mesh; geometries: THREE.BufferGeometry[] }>();
  const keep: THREE.Object3D[] = [];
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    if ((mesh as THREE.SkinnedMesh).isSkinnedMesh || Array.isArray(mesh.material) || mesh.geometry.morphAttributes.position) {
      keep.push(mesh);
      return;
    }
    let geometry = mesh.geometry.clone();
    geometry.applyMatrix4(new THREE.Matrix4().multiplyMatrices(toRoot, mesh.matrixWorld));
    // Склеивать можно только одинаково устроенные геометрии: все с индексами и с теми же атрибутами.
    if (!geometry.index) {
      const count = geometry.attributes.position.count;
      const index = new (count > 65535 ? Uint32Array : Uint16Array)(count);
      for (let i = 0; i < count; i++) index[i] = i;
      geometry.setIndex(new THREE.BufferAttribute(index, 1));
    }
    for (const name of Object.keys(geometry.attributes)) {
      const attribute = geometry.attributes[name];
      if ((attribute as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) {
        geometry = geometry.toNonIndexed();
        break;
      }
    }
    const signature = Object.keys(geometry.attributes)
      .sort()
      .map((name) => {
        const attribute = geometry.attributes[name] as THREE.BufferAttribute;
        return `${name}:${attribute.itemSize}:${attribute.normalized}:${attribute.array.constructor.name}`;
      })
      .join(',');
    const key = `${materialKey(mesh.material)}|${signature}|${mesh.castShadow}|${mesh.receiveShadow}|${mesh.renderOrder}|${mesh.visible}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { material: mesh.material, mesh, geometries: [] };
      buckets.set(key, bucket);
    }
    bucket.geometries.push(geometry);
  });

  const group = new THREE.Group();
  group.position.copy(root.position);
  group.quaternion.copy(root.quaternion);
  group.scale.copy(root.scale);
  group.name = root.name;
  for (const { material, mesh, geometries } of buckets.values()) {
    const merged = geometries.length === 1 ? geometries[0] : mergeGeometries(geometries, false);
    // Не склеилось (такого быть не должно) — каждый кусок отдельным мешем, как было.
    for (const geometry of merged ? [merged] : geometries) {
      const result = new THREE.Mesh(geometry, material);
      result.castShadow = mesh.castShadow;
      result.receiveShadow = mesh.receiveShadow;
      result.renderOrder = mesh.renderOrder;
      result.visible = mesh.visible;
      result.name = mesh.name;
      group.add(result);
    }
  }
  // То, что склеить нельзя, переносим как есть (в координатах root).
  for (const object of keep) {
    const copy = object.clone();
    copy.matrixAutoUpdate = false;
    copy.matrix.multiplyMatrices(toRoot, object.matrixWorld);
    group.add(copy);
  }
  return group;
}
