// Локация: каменный игровой зал у моря (см. sunset.ts) и люстра над столом.
//
// Пока модели грузятся, вокруг стола — только тёплый закатный фон (без прежней «кодовой» террасы:
// её старые текстуры мелькали при запуске, а сама она строилась долго и зря).

import * as THREE from 'three';
import { createLoader } from './loader';
import { gfx, smooth } from './gfx';
import { type Hall, LANTERN_POSITIONS, SKY, type Sky, URL_SKY, lightingFor, loadPanorama, loadSunsetScene, mergeStatic } from './sunset';
import { METRE } from './table';

/** Потолок зала в координатах игры: (3.6 м − 0.72 м) · METRE; до него доходит цепь люстры. */
const CEILING_Y = 21;
/** Лампа включена: свет тёплый и ярче. */
const LAMP_COLOR = new THREE.Color(0xffb35a);
const LAMP_LIGHT = 64;
/** Лампа выключена: мягкий тёплый свет над столом (карты при этом не желтеют). */
const PLAIN_COLOR = new THREE.Color(0xffe0bc);
const PLAIN_LIGHT = 38;
/** Свет сцены заката: солнце, общий свет, небо и фонари на балюстраде. */
const SUN_LIGHT = 2.2;
const AMBIENT_LIGHT = 1.6;
const SKY_LIGHT = 0.9;
const LANTERN_LIGHT = 30;

export interface Location {
  group: THREE.Group;
  /** Сцена заката загрузилась (или не загрузилась — тогда остаётся закатный фон). */
  ready: Promise<void>;
  /** Вызывать каждый кадр: мерцание света. `time` — в секундах. */
  update(time: number): void;
  /** Сменить время суток за окнами (закат / ночь) и свет под него; «?sky=» в адресе важнее. */
  setSky(sky: Sky): void;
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
        });
        chandelier.add(part);
      }
    },
    undefined,
    (error) => console.warn('Люстра не загрузилась', error),
  );

  // Главный свет — точка в люстре над столом: чем выше, тем мягче пятно на сукне.
  const light = new THREE.PointLight(0xffb35a, 1, 70, 1.0);
  light.position.set(0, attachY - 0.5 * metre, 0);
  group.add(light);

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
    for (const sun of suns) {
      sun.color.copy(light.sunColor);
      sun.intensity = SUN_LIGHT * light.sunStrength;
      sun.position.copy(light.sunDirection).multiplyScalar(60);
    }
    for (const ambient of ambients) ambient.color.copy(light.ambient);
    for (const hemi of hemis) {
      hemi.color.copy(light.skyTop);
      hemi.groundColor.copy(light.skyGround);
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
  };
  const ready = loadSunsetScene(sky)
    .then(({ near, far: first }) => {
      group.remove(loadingLight);
      scene.background = null; // небо теперь рисуется дальним фоном
      group.add(near.group);
      hall = near;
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
      // Мерцание пламени: несколько волн разной частоты.
      const flicker = 1 + Math.sin(time * 9.1) * 0.04 + Math.sin(time * 23.7) * 0.03 + Math.sin(time * 3.3) * 0.05;
      // Лампа выключена — ровный мягкий свет без мерцания; включена — тёплый, ярче, мерцает.
      light.color.copy(gfx.lamp ? LAMP_COLOR : PLAIN_COLOR);
      light.intensity = gfx.lamp ? LAMP_LIGHT * flicker : PLAIN_LIGHT;
      lanterns.forEach((lantern, i) => {
        lantern.intensity = LANTERN_LIGHT * (1 + Math.sin(time * (6 + i) + i * 3) * 0.06);
      });
    },
  };
}
