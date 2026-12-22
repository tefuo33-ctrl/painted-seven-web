// Блеск металла и стекла: отражения зала, редкие блики, отблески в момент действия и контурный свет.
//
// Отражать металлу раньше было нечего (карты окружения в игре не было), и золото выглядело пластиком. Здесь —
// маленькая нарисованная кодом картинка зала (тёмный камень, люстра, фонари, небо за арками): её видят только
// металл и стекло, остальная сцена освещается как прежде. Источников света эти эффекты не добавляют.
//
// Свечение (bloom) в игре выборочное по яркости: карты, люди и обычные предметы не ярче своего потолка, порог
// выше него. За порог здесь выходят только блики и отблески.

import * as THREE from 'three';
import type { Sky } from '../engine/settings';

const FLASHES = 4;
const SWEEPS = 2;
/** Сколько идёт блик по предмету и отблеск от действия (с). */
const SWEEP_SECONDS = 1.1;
const FLASH_SECONDS = 0.7;

const uniforms = {
  /** Отблески: точка (мир) и радиус; сила — отдельно. */
  uFlashAt: { value: Array.from({ length: FLASHES }, () => new THREE.Vector4()) },
  uFlashPower: { value: new Array<number>(FLASHES).fill(0) },
  /** Блики: начало координат предмета (мир) и сколько прошёл, 0…1; 0 — блика нет. */
  uSweepAt: { value: Array.from({ length: SWEEPS }, () => new THREE.Vector4()) },
};

/** Контурный свет: цвет (уже с силой) — общий для всех персонажей, меняется со временем суток. */
export const rimUniform = { value: new THREE.Color() };
const RIM: Record<Sky, THREE.Color> = {
  sunset: new THREE.Color(1.0, 0.5, 0.3).multiplyScalar(0.3),
  night: new THREE.Color(0.5, 0.62, 1.0).multiplyScalar(0.24),
};

/**
 * Контурный свет в материале персонажа: грани, уходящие от взгляда, чуть подсвечены небом. Нормали кубиков плоские,
 * поэтому светлеет целая грань — силуэт остаётся кубическим. Вставлять до потолка яркости персонажа.
 */
export function addRim(shader: THREE.WebGLProgramParametersWithUniforms): void {
  shader.uniforms.uRim = rimUniform;
  shader.fragmentShader = `uniform vec3 uRim;\n${shader.fragmentShader}`.replace(
    '#include <opaque_fragment>',
    `{
      float edge = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
      // Сверху и по самому краю, с оглядкой на цвет вещи: чёрный костюм остаётся чёрным.
      float rim = pow(edge, 4.0) * smoothstep(-0.1, 0.9, normal.y);
      outgoingLight += uRim * rim * (0.12 + diffuseColor.rgb);
    }
    #include <opaque_fragment>`,
  );
}

// ---------- Отражения зала ----------

const SKY_LOOK: Record<Sky, { horizon: number; sky: number }> = {
  sunset: { horizon: 0xff8a5c, sky: 0x8a4a78 },
  night: { horizon: 0x3a4a86, sky: 0x141a3c },
};

/** Зал глазами слитка: тёмный камень, тёплый верх, люстра, кольцо светильников и небо с одной стороны. */
function paintHall(sky: Sky): THREE.Scene {
  const scene = new THREE.Scene();
  const look = SKY_LOOK[sky];
  const room = new THREE.Mesh(
    new THREE.SphereGeometry(20, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: { uHorizon: { value: new THREE.Color(look.horizon) }, uSky: { value: new THREE.Color(look.sky) } },
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 uHorizon; uniform vec3 uSky; varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 stone = mix(vec3(0.05, 0.032, 0.022), vec3(1.25, 0.95, 0.62), smoothstep(-0.1, 0.8, d.y));
          vec3 sea = mix(uHorizon, uSky, smoothstep(0.02, 0.45, d.y)) * smoothstep(-0.12, 0.03, d.y);
          gl_FragColor = vec4(mix(stone, sea, smoothstep(0.35, 0.7, -d.z) * (1.0 - smoothstep(0.45, 0.6, d.y))), 1.0);
        }`,
    }),
  );
  scene.add(room);
  const lamp = (color: THREE.Color, size: number, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), new THREE.MeshBasicMaterial({ color }));
    mesh.position.set(x, y, z);
    scene.add(mesh);
  };
  const candle = new THREE.Color(1.0, 0.72, 0.42);
  lamp(candle.clone().multiplyScalar(9), 4.5, 0, 14, 0);
  // Светильники по кругу на разной высоте: камера поворачивается — на гранях сменяются свет и тень.
  for (let i = 0; i < 7; i++) {
    const angle = ((i + 0.3) / 7) * Math.PI * 2;
    lamp(candle.clone().multiplyScalar(7), 2.2, Math.cos(angle) * 11, 5 + (i % 3) * 3, Math.sin(angle) * 11);
  }
  return scene;
}

let current: Sky = 'sunset';
let generator: THREE.PMREMGenerator | null = null;
const halls = new Map<Sky, THREE.Texture>();
const reflective = new Set<THREE.MeshStandardMaterial>();
let roomTurn = 0;

function hallTexture(sky: Sky): THREE.Texture | null {
  let texture = halls.get(sky);
  if (!texture && generator) {
    const scene = paintHall(sky);
    texture = generator.fromScene(scene, 0.03, 0.1, 100, { size: 128 }).texture;
    halls.set(sky, texture);
    scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    });
  }
  return texture ?? null;
}

/** Подготовить отражения; звать один раз, до загрузки моделей. */
export function initShine(renderer: THREE.WebGLRenderer, sky: Sky): void {
  generator = new THREE.PMREMGenerator(renderer);
  setShineSky(sky);
}

/** Время суток сменилось: другое небо в отражениях и другой контурный свет. */
export function setShineSky(sky: Sky): void {
  current = sky;
  rimUniform.value.copy(RIM[sky]).multiplyScalar(reflectLevel);
  const texture = hallTexture(sky);
  for (const material of reflective) material.envMap = texture;
}

let reflectLevel = 1;
/** Свет в зале убавили («Тёмная»): отражения зала и контурный свет слабее. 1 — обычно. */
export function setShineLevel(level: number): void {
  reflectLevel = level;
  rimUniform.value.copy(RIM[current]).multiplyScalar(level);
  for (const material of reflective) material.envMapIntensity = (material.userData.reflect as number) * level;
}

/** Комната повёрнута вокруг стола — море в отражениях должно быть с той же стороны. */
export function setShineTurn(angle: number): void {
  roomTurn = angle;
  for (const material of reflective) material.envMapRotation.y = angle;
}

// ---------- Материалы ----------

export interface ShineLook {
  metalness: number;
  roughness: number;
  /** Сила отражений зала. */
  reflect: number;
  /** Стекло: у краёв плотнее и светлее, как настоящее. */
  glass?: boolean;
  /** Насколько ровный свет может подняться над SOFT_FROM (обычно SOFT_ROOM — ниже порога свечения). */
  headroom?: number;
}

/** Потолок ровного света на блестящем предмете: ниже порога свечения; выше — только блики и отблески. */
const SOFT_FROM = 0.6;
const SOFT_ROOM = 0.34;

/** Плавный потолок яркости с сохранением оттенка: выше `from` свет прибывает всё медленнее. */
const softCeiling = (from: string, room: string): string => `{
        float peak = max(max(outgoingLight.r, outgoingLight.g), outgoingLight.b);
        if (peak > ${from}) outgoingLight *= (${from} + ${room} * (1.0 - exp((${from} - peak) / ${room}))) / peak;
      }`;

/** Матовому материалу (дерево, бумага, ткань, крошки) — тот же потолок: под лампой не засвечивается. */
export function matte<T extends THREE.Material>(material: T): T {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `${softCeiling('0.50', '0.32')}\n#include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => 'matte-capped';
  return material;
}

/** Сделать материал блестящим (на месте). */
export function shiny<T extends THREE.MeshStandardMaterial>(material: T, look: ShineLook): T {
  material.metalness = look.metalness;
  material.roughness = look.roughness;
  material.userData.reflect = look.reflect;
  material.envMapIntensity = look.reflect * reflectLevel;
  material.envMap = hallTexture(current);
  material.envMapRotation.y = roomTurn;
  reflective.add(material);
  material.addEventListener('dispose', () => reflective.delete(material));
  const glass = look.glass === true;
  const from = SOFT_FROM.toFixed(2);
  const room = (look.headroom ?? SOFT_ROOM).toFixed(2);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `varying vec3 vShineAt;\nvarying vec3 vShineOrigin;\n${shader.vertexShader}`.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vShineAt = (modelMatrix * vec4(transformed, 1.0)).xyz;
      vShineOrigin = modelMatrix[3].xyz;`,
    );
    shader.fragmentShader = `
      uniform vec4 uFlashAt[${FLASHES}];
      uniform float uFlashPower[${FLASHES}];
      uniform vec4 uSweepAt[${SWEEPS}];
      varying vec3 vShineAt;
      varying vec3 vShineOrigin;
      ${shader.fragmentShader}`.replace(
      '#include <opaque_fragment>',
      `{
        ${softCeiling(from, room)}
        float up = 0.35 + 0.65 * max(inverseTransformDirection(normal, viewMatrix).y, 0.0);
        float gleam = 0.0;
        for (int i = 0; i < ${FLASHES}; i++) {
          gleam += uFlashPower[i] * (1.0 - smoothstep(0.35, 1.0, distance(vShineAt, uFlashAt[i].xyz) / max(uFlashAt[i].w, 1e-3)));
        }
        for (int i = 0; i < ${SWEEPS}; i++) {
          float t = uSweepAt[i].w;
          if (t <= 0.0 || distance(vShineOrigin, uSweepAt[i].xyz) > 0.02) continue;
          // Узкая полоса наискосок через предмет.
          float along = dot(vShineAt - vShineOrigin, vec3(0.66, 0.33, 0.66)) - mix(-0.75, 0.95, t);
          gleam += 1.5 * exp(-along * along * 130.0) * sin(t * 3.14159);
        }
        outgoingLight += (diffuseColor.rgb + 0.07) * gleam * up;
        ${glass ? 'float edge = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0); diffuseColor.a = min(1.0, diffuseColor.a + 0.35 * edge * edge * edge + 0.25 * gleam);' : ''}
      }
      #include <opaque_fragment>`,
    );
  };
  material.customProgramCacheKey = () => `shiny-${glass}-${room}`;
  return material;
}

// ---------- Блики и отблески ----------

const flashAges = new Array<number>(FLASHES).fill(Infinity);
const flashStrength = new Array<number>(FLASHES).fill(0);
let nextFlash = 0;

/** Отблеск от действия: блестящее вокруг точки `at` (мир) на мгновение ловит свет. */
export function flash(at: THREE.Vector3, radius: number, strength = 1): void {
  uniforms.uFlashAt.value[nextFlash].set(at.x, at.y, at.z, radius);
  flashAges[nextFlash] = 0;
  flashStrength[nextFlash] = strength;
  nextFlash = (nextFlash + 1) % FLASHES;
}

const sweepAges = new Array<number>(SWEEPS).fill(Infinity);
let untilSweep = 3;

/**
 * Каждый кадр. `resting` — предметы, которые спокойно лежат: раз в несколько секунд блик проходит по одному случайному.
 */
export function updateShine(delta: number, resting: () => readonly THREE.Object3D[]): void {
  for (let i = 0; i < FLASHES; i++) {
    if (flashAges[i] >= FLASH_SECONDS) continue;
    flashAges[i] += delta;
    const k = Math.min(1, flashAges[i] / FLASH_SECONDS);
    // Быстро вспыхнул, плавно погас.
    uniforms.uFlashPower.value[i] = flashStrength[i] * Math.min(1, k / 0.15) * (1 - k) * (1 - k);
  }
  for (let i = 0; i < SWEEPS; i++) {
    if (sweepAges[i] >= SWEEP_SECONDS) continue;
    sweepAges[i] += delta;
    const k = sweepAges[i] / SWEEP_SECONDS;
    uniforms.uSweepAt.value[i].w = k >= 1 ? 0 : k;
  }
  untilSweep -= delta;
  if (untilSweep > 0) return;
  untilSweep = 2.2 + Math.random() * 3.5;
  const free = sweepAges.findIndex((age) => age >= SWEEP_SECONDS);
  const objects = resting();
  if (free < 0 || objects.length === 0) return;
  const at = uniforms.uSweepAt.value[free];
  const { elements } = objects[Math.floor(Math.random() * objects.length)].matrixWorld;
  at.set(elements[12], elements[13], elements[14], 0.001);
  sweepAges[free] = 0;
}
