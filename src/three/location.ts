// Локация: каменный игровой зал у моря (см. sunset.ts) и люстра над столом.
//
// Пока модели грузятся, вокруг стола — только тёплый закатный фон (без прежней «кодовой» террасы:
// её старые текстуры мелькали при запуске, а сама она строилась долго и зря).

import * as THREE from 'three';
import { createLoader } from './loader';
import { smooth } from './gfx';
import { type Hall, LANTERN_POSITIONS, SKY, type Sky, URL_SKY, lightingFor, loadPanorama, loadSunsetScene, mergeStatic, tintPanorama } from './sunset';
import type { RoundMood } from './roundMood';
import { setShineLevel, setShineSky, shiny } from './shine';
import { METRE } from './table';

/** Потолок зала в координатах игры: (3.6 м − 0.72 м) · METRE; до него доходит цепь люстры. */
const CEILING_Y = 21;
/** Мягкий тёплый свет над столом (карты при этом не желтеют). */
const TABLE_COLOR = 0xffe0bc;
const TABLE_LIGHT = 52;
/** Свет сцены заката: солнце, общий свет, небо и фонари на балюстраде. */
const SUN_LIGHT = 2.2;
/** Общий свет слабее прежнего (1.6): тени и дальние стороны темнее, стол под люстрой выделяется. Чёрных теней нет. */
const AMBIENT_LIGHT = 1.1;
const SKY_LIGHT = 0.9;
const LANTERN_LIGHT = 30;
/** Обычно лампа светит на всё, что ниже неё; в «Тёмной» — ярким белым конусом на стол и на людей за ним. */
const LAMP_ANGLE = Math.PI / 2 - 0.01;
const LAMP_EDGE = 0.02;
const DARK_COLOR = new THREE.Color(0xfffaf4);
const DARK_LIGHT = 105;
const DARK_EDGE = 0.35;
const DARK_ANGLE = (76 * Math.PI) / 180;
/** Сколько остаётся в «Тёмной» от общего света на людях (зал — в sunset.ts, setNight). */
const DARK_AMBIENT = 0.3;
/** За балконом в «Тёмной» — глухая ночь: ни солнца, ни моря, ни огней. */
const DARK_OUTSIDE = new THREE.Color(0.004, 0.005, 0.009);
/** Отражённый от сукна белый свет: чуть подсвечивает людей снизу. */
const DARK_BOUNCE = new THREE.Color(0.75, 0.8, 0.78);

export interface Location {
  group: THREE.Group;
  /** Сцена заката загрузилась (или не загрузилась — тогда остаётся закатный фон). */
  ready: Promise<void>;
  /** Вызывать каждый кадр: мерцание фонарей. `time` — в секундах. */
  update(time: number): void;
  /** Сменить время суток за окнами (закат / ночь) и свет под него; «?sky=» в адресе важнее. */
  setSky(sky: Sky): void;
  /** Что сейчас за окнами. */
  sky(): Sky;
  /** Свет под настроение раунда («Тёмная», «Плюса», «Минуса»). */
  setMood(mood: RoundMood): void;
}

/**
 * Локация: ближняя часть сцены заката — в `scene`, дальний фон — в `background` (рисуется отдельно).
 */
export function buildLocation(scene: THREE.Scene, background: THREE.Scene): Location {
  const group = new THREE.Group();
  // На телефоне каждый точечный свет заметно греет: фонари на балюстраде — только на компьютере.
  const mobile = window.matchMedia('(pointer: coarse)').matches;

  // Над столом — воксельная люстра из 3D-сессии (public/models/chandelier_voxel.glb).
  // Люстра в метрах: точка крепления — начало координат, висит вниз на 0.80 м.
  // Масштаб сцены (METRE); крепление на 1.6 м выше сукна, низ — на 0.8 м.
  const metre = METRE;
  const attachY = 1.6 * metre;
  const chandelier = new THREE.Group();
  /** Свечи люстры: в «Тёмной» они тоже почти гаснут. */
  const candles: { material: THREE.MeshStandardMaterial; emissive: THREE.Color }[] = [];
  chandelier.position.set(0, attachY, 0);
  // По имени её прячет камера раздачи (вид сверху), чтобы люстра не закрывала стол.
  chandelier.name = 'chandelier';
  group.add(chandelier);
  createLoader().load(
    `${import.meta.env.BASE_URL}models/chandelier_voxel.glb`,
    (gltf) => {
      gltf.scene.scale.setScalar(metre);
      // Цепь от крепления люстры до потолка — одним куском (одна отрисовка вместо двадцати).
      const chain = new THREE.Group();
      const linkGeometry = new THREE.TorusGeometry(0.13, 0.035, 6, 10);
      const linkMaterial = smooth(0x3a2a16, 30);
      for (let y = attachY + 0.21; y < CEILING_Y; y += 0.42) {
        const link = new THREE.Mesh(linkGeometry, linkMaterial);
        link.position.set(0, y - attachY, 0);
        link.rotation.y = (Math.round(y / 0.42) % 2) * (Math.PI / 2);
        chain.add(link);
      }
      for (const part of [mergeStatic(gltf.scene), mergeStatic(chain)]) {
        part.traverse((object) => {
          const mesh = object as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.castShadow = false; // тень люстры легла бы пятном на сукно
          mesh.receiveShadow = false;
          const material = mesh.material as THREE.MeshStandardMaterial;
          if (material.emissive) candles.push({ material, emissive: material.emissive.clone() });
          if (/bronze/i.test(material.name)) shiny(material, { metalness: 0.8, roughness: 0.4, reflect: 1.3 });
        });
        chandelier.add(part);
      }
    },
    undefined,
    (error) => console.warn('Люстра не загрузилась', error),
  );

  // Главный свет — точка в люстре над столом: чем выше, тем мягче пятно на сукне.
  // Прожектор вместо точки: обычно он раскрыт на полсферы вниз (вид тот же), в «Тёмной» сужается до стола.
  // Так не нужен второй источник света, а телефону каждый из них заметен.
  const light = new THREE.SpotLight(TABLE_COLOR, TABLE_LIGHT, 70, LAMP_ANGLE, LAMP_EDGE, 1.0);
  const lampY = attachY - 0.5 * metre;
  light.position.set(0, lampY, 0);
  group.add(light, light.target);
  /** Настроение раунда: насколько темно, сила цветного света и его цвет. */
  const mood = { dark: 0, wash: 0, color: new THREE.Color() };
  const roomTint = new THREE.Color(1, 1, 1);
  /** Подкрасить цвет светом раунда, яркость та же. */
  const washed = (color: THREE.Color, amount: number) => {
    const strength = Math.max(color.r, color.g, color.b);
    return color.lerp(new THREE.Color().copy(mood.color).multiplyScalar(strength), amount * mood.wash);
  };

  // Пока сцена заката грузится — тёплое закатное небо и мягкий общий свет вокруг стола.
  let sky: Sky = SKY;
  scene.background = lightingFor(sky).loadingSky.clone();
  const loadingLight = new THREE.HemisphereLight(0xffd0b8, 0x4a3a58, 1.25);
  group.add(loadingLight);

  const lanterns: THREE.PointLight[] = [];
  // Свет неба (солнце или луна, общий, небесный) — в обеих сценах; меняется со временем суток.
  const suns: THREE.DirectionalLight[] = [];
  const ambients: THREE.AmbientLight[] = [];
  const hemis: THREE.HemisphereLight[] = [];
  const applyLight = (value: Sky) => {
    const light = lightingFor(value);
    const fade = THREE.MathUtils.lerp(1, DARK_AMBIENT, mood.dark);
    for (const sun of suns) {
      washed(sun.color.copy(light.sunColor), 0.8);
      sun.intensity = SUN_LIGHT * light.sunStrength * (1 - mood.dark); // в «Тёмной» солнце село
      sun.position.copy(light.sunDirection).multiplyScalar(60);
    }
    for (const ambient of ambients) {
      washed(ambient.color.copy(light.ambient).lerp(DARK_BOUNCE, mood.dark), 0.8);
      ambient.intensity = AMBIENT_LIGHT * fade;
    }
    for (const hemi of hemis) {
      washed(hemi.color.copy(light.skyTop).lerp(DARK_COLOR, mood.dark), 0.8);
      washed(hemi.groundColor.copy(light.skyGround).lerp(DARK_BOUNCE, mood.dark), 0.8);
      hemi.intensity = SKY_LIGHT * fade;
    }
  };
  // Панорамы — по одной на время суток, грузятся один раз.
  const panoramas = new Map<Sky, Promise<THREE.Group>>();
  let far: THREE.Group | null = null;
  let hall: Hall | null = null;
  const showPanorama = (value: Sky, group3d: THREE.Group) => {
    if (far) background.remove(far);
    far = group3d;
    background.add(far);
    hall?.setSky(value); // запечённый свет комнаты — под то же небо
    applyLight(value);
    setShineSky(value); // отражения в золоте и стекле, контурный свет
  };
  const ready = loadSunsetScene(sky)
    .then(({ near, far: first }) => {
      group.remove(loadingLight);
      scene.background = null; // небо теперь рисуется дальним фоном
      group.add(near.group);
      hall = near;
      hall.setTint(roomTint);
      panoramas.set(sky, Promise.resolve(first));
      for (const target of [group, background]) {
        const sun = new THREE.DirectionalLight();
        suns.push(sun);
        target.add(sun);
        const ambient = new THREE.AmbientLight(0xffffff, AMBIENT_LIGHT);
        ambients.push(ambient);
        target.add(ambient);
        const hemi = new THREE.HemisphereLight(0xffffff, 0x000000, SKY_LIGHT);
        hemis.push(hemi);
        target.add(hemi);
      }
      showPanorama(sky, first);
      if (!mobile) {
        for (const position of LANTERN_POSITIONS) {
          const lantern = new THREE.PointLight(0xffb35a, LANTERN_LIGHT, 45, 1.2);
          lantern.position.copy(position);
          lanterns.push(lantern);
          group.add(lantern);
        }
      }
    })
    .catch((error) => console.warn('Сцена заката не загрузилась — остаётся закатный фон', error));

  return {
    group,
    ready,
    sky: () => sky,
    setMood({ darkness, tint, color }) {
      mood.dark = darkness;
      mood.wash = tint;
      mood.color.copy(color);
      washed(light.color.set(TABLE_COLOR).lerp(DARK_COLOR, darkness), 0.7);
      light.intensity = THREE.MathUtils.lerp(TABLE_LIGHT, DARK_LIGHT, darkness);
      // Конус сужается плавно, от полсферы до стола.
      light.angle = THREE.MathUtils.lerp(LAMP_ANGLE, DARK_ANGLE, darkness);
      light.penumbra = THREE.MathUtils.lerp(LAMP_EDGE, DARK_EDGE, darkness);
      applyLight(sky);
      const room = washed(roomTint.setRGB(1, 1, 1), 0.75);
      hall?.setTint(room);
      hall?.setNight(darkness);
      setShineLevel(THREE.MathUtils.lerp(1, 0.35, darkness));
      for (const { material, emissive } of candles) material.emissive.copy(emissive).multiply(room).lerp(emissive.clone().multiplyScalar(0.5).lerp(DARK_COLOR, 0.5), darkness);
      tintPanorama(room.clone().lerp(DARK_OUTSIDE, darkness));
    },
    setSky(next) {
      const wanted = URL_SKY ?? next;
      if (wanted === sky) return;
      sky = wanted;
      if (!far) scene.background = lightingFor(sky).loadingSky.clone(); // комната ещё грузится
      void ready.then(() => {
        let panorama = panoramas.get(wanted);
        if (!panorama) {
          panorama = loadPanorama(wanted);
          panoramas.set(wanted, panorama);
        }
        panorama
          .then((loaded) => {
            if (sky === wanted) showPanorama(wanted, loaded); // пока грузилась, могли выбрать другое
          })
          .catch((error) => console.warn('Панорама не загрузилась', error));
      });
    },
    update(time) {
      lanterns.forEach((lantern, i) => {
        lantern.intensity = LANTERN_LIGHT * (1 - mood.dark) * (1 + Math.sin(time * (6 + i) + i * 3) * 0.06);
      });
    },
  };
}
