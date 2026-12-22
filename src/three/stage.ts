// Сцена целиком: рендер, камера с вращением и зумом, свет с тенями, эффекты поверх картинки.

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { CameraDirector } from './cameraDirector';
import { QUALITY, gfx, updateSnap } from './gfx';
import { buildLocation } from './location';
import { MENU_FOV, type MenuFlight, createMenuFlight } from './menuFlight';
import { type Obstacle, type OrbitView, OrbitCamera } from './orbit';
import type { RoundMode } from '../engine';
import { SKY } from './sunset';
import { setCardLight } from './card3d';
import { RoundMood } from './roundMood';
import { initShine, setShineTurn } from './shine';
import { FLOOR_Y, SEATS, SEAT_DISTANCE, buildChairs, buildTable } from './table';

/**
 * Цветокоррекция, резкость и виньетка — один проход, до тонирования, в линейном цвете:
 *  - лёгкая резкость: возвращает чёткость граням кубиков, когда картинка растянута на экран телефона;
 *  - мягкий контраст вокруг среднего серого;
 *  - насыщенность по-умному: спокойным цветам чуть больше, а кричащим (бортик стола на закате) — меньше;
 *  - сплит-тон: тени чуть прохладнее, света почти нейтральные, чтобы белое оставалось белым;
 *  - края кадра слегка темнеют.
 *  - пересветы мягко сворачиваются с сохранением оттенка: обрезка по каналам превращала яркое оранжевое
 *    в плоское красное пятно. Тени и средние тона при этом не меняются (готовые тонирования three.js
 *    уводили их: сукно и чёрные волосы становились оливковыми).
 */
const GRADE = `
    vec3 gradeColor(vec3 color, float sunset) {
      // Контраст вокруг среднего серого (0.18 в линейном цвете).
      vec3 c = 0.18 * pow(max(color, vec3(0.0)) / 0.18 + 1e-5, vec3(1.05));
      float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
      float top = max(c.r, max(c.g, c.b));
      float purity = top > 1e-4 ? (top - min(c.r, min(c.g, c.b))) / top : 0.0;
      // Кричащее — и чистое, и яркое: тёмное дерево и ночное небо не трогаем.
      // Только красно-оранжевое: золото, пламя и сукно остаются своего цвета.
      float loud = smoothstep(0.7, 1.0, purity) * smoothstep(0.12, 0.5, top) * step(c.b, c.r) * (1.0 - smoothstep(0.2, 0.34, c.g / max(c.r, 1e-4)));
      // Кричащее приглушаем к тёплому дереву, а не к серому: от серого бортик стола розовел.
      vec3 calm = luma * mix(vec3(1.0), vec3(1.25, 0.95, 0.5), loud);
      c = max(mix(calm, c, mix(1.04, 0.78, loud)), vec3(0.0)) * (1.0 - 0.22 * loud);
      // Тени чуть прохладнее (на закате — сиреневые), света почти нейтральные (на закате — розоватые).
      vec3 cool = mix(vec3(0.97, 0.99, 1.05), vec3(1.02, 0.95, 1.12), sunset);
      vec3 warm = mix(vec3(1.0, 1.0, 0.99), vec3(1.01, 0.965, 1.03), sunset);
      c *= mix(cool, warm, smoothstep(0.03, 0.4, luma));
      // Свёртка пересветов: выше 0.7 яркость плавно подходит к единице, оттенок тот же, у самых ярких — к белому.
      float peak = max(c.r, max(c.g, c.b));
      if (peak > 0.7) {
        float soft = 1.0 - 0.09 / (peak - 0.4);
        c = mix(c * soft / peak, vec3(soft), 1.0 - 1.0 / (0.12 * (peak - soft) + 1.0));
      }
      return c;
    }`;
/** Насколько темнеет точка экрана `uv` (0…1): края кадра. */
const VIGNETTE = `
    float edgeShade(vec2 uv, float strength) {
      return strength * smoothstep(0.35, 0.85, distance(uv, vec2(0.5)));
    }
    // Цветной свет раунда поверх картинки: сильнее у краёв кадра, в середине почти нет — карты читаются.
    float washShade(vec2 uv, float level) {
      return level * mix(0.05, 0.5, smoothstep(0.2, 0.75, distance(uv, vec2(0.5))));
    }`;

const VignetteShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uStrength: { value: 0.5 },
    uSunset: { value: 0 },
    uWash: { value: new THREE.Vector4() },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uStrength;
    uniform float uSunset;
    uniform vec4 uWash;
    varying vec2 vUv;
    ${GRADE}
    ${VIGNETTE}
    void main() {
      vec4 color = texture2D(tDiffuse, vUv);
      vec3 graded = gradeColor(color.rgb, uSunset) * (1.0 - edgeShade(vUv, uStrength));
      gl_FragColor = vec4(mix(graded, uWash.rgb, washShade(vUv, uWash.a)), color.a);
    }`,
};

export interface Stage {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** Холст, на котором рисуется сцена (для нажатий). */
  canvas: HTMLCanvasElement;
  /** Где на экране находится точка сцены: координаты в пикселях страницы. */
  toScreen(point: THREE.Vector3): { x: number; y: number; visible: boolean };
  /** Куда смотрит камера: на стол или на персонажа в «Гардеробе». */
  /** Вернуть камеру в исходное положение. */
  resetView(): void;
  /** Игрок повернул или приблизил камеру? (тогда показываем кнопку «вернуть вид») */
  viewChanged(): boolean;
  /** Камера далеко от моего места — можно показать моего персонажа со стороны. */
  awayFromSeat(): boolean;
  /** Последнее нажатие было вращением камеры, а не кликом? */
  consumeDrag(): boolean;
  /** Во сколько раз сейчас приближен вид за столом (1 — обычный). */
  zoom(): number;
  /** Управление камерой (нужно для проверки сцены). */
  orbit: OrbitCamera;
  /** Режиссёр камеры: вид игрока ⇄ вид сверху на раздачу (одна камера, одна машина состояний). */
  director: CameraDirector;
  /** Применить изменённые настройки из `gfx`. */
  applySettings(): void;
  /** Добавить функцию, которая вызывается каждый кадр (time и delta — в секундах). */
  onFrame(callback: (time: number, delta: number) => void): void;
  /**
   * Заранее подготовить для видеокарты (скомпилировать шейдеры, загрузить текстуры) предметы,
   * которые появятся позже: иначе первый кадр с ними подвисает на треть секунды.
   */
  warmUp(objects: THREE.Object3D[]): Promise<void>;
  /** Игрок сидит на месте `seat` (0…3 по часовой): комната поворачивается вокруг стола, и он смотрит со своего места. */
  setRoomSeat(seat: number): void;
  /** Открыто меню: камера медленно облетает комнату, картинка мягкая (мельче и размыта). */
  setMenu(open: boolean): void;
  /** Облёт комнаты за меню. */
  menuFlight: MenuFlight;
  /** Время суток за окнами (закат / ночь) — по партии. */
  setSky(sky: 'sunset' | 'night'): void;
  /** Какой идёт раунд — под него свет (roundMood.ts). `fresh` — раунд только что начался, а не продолжен с середины. */
  setRound(mode: RoundMode, fresh: boolean): void;
  /**
   * Мои руки с предметом — отдельным проходом поверх сцены (firstPerson.ts): своя камера в начале координат
   * с углом обзора основной. Пока active выключен, проход не рисуется.
   */
  viewmodel: { scene: THREE.Scene; active: boolean };
  /** Добавка к камере после режиссёра (покачивание после виски); null — нет. */
  /** Сейчас на экране быстрое движение (карты летят, руки, камера) — телефону стоит рисовать плавнее. */
  lively: () => boolean;
  cameraSway: ((camera: THREE.PerspectiveCamera, time: number, delta: number) => void) | null;
  /** Окружение (терраса, небо, люстра) загрузилось. */
  ready: Promise<void>;
  /**
   * Своя камера поверх обычной (лаборатория анимаций): вызывается каждый кадр после камеры игрока
   * и режиссёра и может переставить камеру как угодно. null — обычная камера.
   */
  setCameraOverride(override: ((camera: THREE.PerspectiveCamera, delta: number) => void) | null): void;
}

/** Точка, вокруг которой стоит персонаж в «Гардеробе». */
/** На сколько окружение повёрнуто вокруг стола (радианы; больше — сильнее на город). */
/** Вид из-за стола (компьютер): глаза выше и стол наклонён к игроку — карты на столе читаются, веер их не закрывает. */
// Глаза на 10 % ниже прежних (считая от пола), чтобы игрок сидел вровень с соперниками; место
// отодвинуто вместе с креслами, когда стол стал больше (на столько же, на сколько SEAT_DISTANCE).
const EYE_DROP = 0.9;
const eyeHeight = (height: number) => FLOOR_Y + (height - FLOOR_Y) * EYE_DROP;
const SEAT_SHIFT = SEAT_DISTANCE - 10.34;
const EYE_HEIGHT = eyeHeight(7.0);
const EYE_DISTANCE = 11.2 + SEAT_SHIFT;
/** То же на вертикальном телефоне: дальше и выше, чтобы соседи попадали в кадр. */
const PHONE_EYE_HEIGHT = eyeHeight(9.6);
const PHONE_EYE_DISTANCE = 18.5 + SEAT_SHIFT;
const LOOK_HEIGHT = 0.5;
/** Выше этой высоты камера оказывается над потолком комнаты (низ потолка — 21 в координатах игры). */
const CEILING_HIDE_Y = 19;
/** За меню картинка мельче: она всё равно размыта, а телефон меньше греется. */
const MENU_SCALE = 0.6;
const VIEW_TURN = THREE.MathUtils.degToRad(18);

/**
 * Та же цветокоррекция внутри материалов — для прямого пути (телефон, «Низкое»): картинка рисуется сразу на экран
 * в полном разрешении, без промежуточных буферов. Раньше телефон считал сцену мельче и растягивал — люди мылились.
 */
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  /vec3 CustomToneMapping\( vec3 color \) \{ return color; \}/,
  // toneMappingExposure здесь — не яркость, а время суток (1 — закат, 0 — ночь): готовое общее число для всех материалов.
  `${GRADE}
  vec3 CustomToneMapping( vec3 color ) { return gradeColor(color, toneMappingExposure); }`,
);

/** Главный свет с тенями; в «Тёмной» его почти нет: светит только лампа над столом. */
const KEY_COLOR = 0xffd2a0;
const KEY_LIGHT = 1.2;
const KEY_LIGHT_DARK = 0.16;
const WHITE = new THREE.Color(1, 1, 1);
/** Насколько темнеют края кадра в «Тёмной» (обычно — gfx.vignette). */
const VIGNETTE_DARK = 0.8;

/** Слой, который рисуется прямо на холст в полном разрешении (мои карты). */
export const CRISP_LAYER = 1;

export function createStage(container: HTMLElement): Stage {
  const renderer = new THREE.WebGLRenderer({
    // Сцена сглаживается в композиторе; прямо на холст рисуются только мои карты и руки. На экране с мелкими
    // точками лестниц на их краях не видно, а на обычном мониторе сглаживание нужно и здесь.
    antialias: (window.devicePixelRatio || 1) < 2 || window.matchMedia('(pointer: coarse)').matches, powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(1);
  // PCFSoftShadowMap в three r18x убран (подменялся этим же с предупреждением в консоли).
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.imageRendering = 'pixelated';
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.touchAction = 'none';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 1.2, 600);

  // Дальний фон (небо, море, город) — до 7 км: отдельная сцена и камера с большой дальностью,
  // рисуется первой; ближняя сцена — поверх, с очищенной глубиной.
  const background = new THREE.Scene();
  const backgroundCamera = new THREE.PerspectiveCamera(50, 1, 20, 60000);
  initShine(renderer, SKY); // отражения готовы раньше моделей: шейдеры не пересобираются
  const location = buildLocation(scene, background);
  // Пока грузится терраса — маленький крутящийся значок внизу экрана.
  const loading = document.createElement('div');
  loading.className = 'scene-loading';
  container.appendChild(loading);
  void location.ready.finally(() => loading.remove());
  // Стол со стульями стоит на террасе наискосок: всё окружение (терраса, небо, море, город)
  // повёрнуто вокруг стола, и с места игрока взгляд уходит чуть больше на город справа.
  const turnRoom = (seat: number): void => {
    // Место k — это поворот комнаты на k·90° вокруг стола (по часовой, если смотреть сверху).
    location.group.rotation.y = VIEW_TURN + (seat * Math.PI) / 2;
    background.rotation.y = VIEW_TURN + (seat * Math.PI) / 2;
    setShineTurn(VIEW_TURN + (seat * Math.PI) / 2);
  };
  /** Подстройка разрешения на ходу: 1 — как в настройках, меньше — если кадры долго не успевают. */
  let adaptiveScale = 1;
  const flight = createMenuFlight(location.group);
  turnRoom(0);
  scene.add(location.group);
  const table = buildTable();
  scene.add(table);
  const chairs = buildChairs();
  scene.add(chairs.group);

  // Главный свет с тенями: сверху и чуть со стороны заката.
  const key = new THREE.DirectionalLight(KEY_COLOR, KEY_LIGHT);
  // Почти отвесно, как от лампы: тени короткие и мягкие.
  key.position.set(-3, 18, 4);
  key.target.position.set(0, 0, 1);
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -15;
  key.shadow.camera.right = 15;
  key.shadow.camera.top = 15;
  key.shadow.camera.bottom = -15;
  key.shadow.camera.near = 2;
  key.shadow.camera.far = 50;
  key.shadow.radius = 5;
  key.shadow.intensity = 0.68;
  key.shadow.bias = -0.0025;
  key.shadow.normalBias = 0.04;
  scene.add(key, key.target);

  // Сглаживание краёв (MSAA): без «лесенок» на картах и силуэтах.
  const composer = new EffectComposer(
    renderer,
    new THREE.WebGLRenderTarget(1, 1, { samples: 4, type: THREE.HalfFloatType }),
  );
  composer.addPass(new RenderPass(background, backgroundCamera));
  const nearPass = new RenderPass(scene, camera);
  nearPass.clear = false; // поверх дальнего фона
  nearPass.clearDepth = true;
  composer.addPass(nearPass);
  const viewmodel = { scene: new THREE.Scene(), active: false };
  const viewCamera = new THREE.PerspectiveCamera(50, 1, 0.05, 60);

  /**
   * Чёткий слой: мои карты (слой CRISP_LAYER) и руки с предметом рисуются прямо на холст в полном разрешении
   * экрана, после всех эффектов. Сцену ради скорости считаем в меньшем разрешении и растягиваем — карты от
   * этого мылились; теперь их не трогают ни растягивание, ни подстройка разрешения, ни цветокоррекция.
   */
  /** Рисуем сразу на экран, без промежуточных картинок: на телефоне и на «Низком». */
  const direct = () => mobile || !QUALITY[gfx.quality].effects;
  /** Края кадра темнеют и на прямом пути: один прозрачный лист поверх картинки, до моих карт. */
  const edges = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: { uStrength: { value: gfx.vignette }, uWash: { value: new THREE.Vector4() } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `uniform float uStrength; uniform vec4 uWash; varying vec2 vUv; ${VIGNETTE}
        void main() {
          float shade = 1.0 - pow(1.0 - edgeShade(vUv, uStrength), 1.0 / 2.2);
          float wash = washShade(vUv, uWash.a);
          float alpha = 1.0 - (1.0 - shade) * (1.0 - wash);
          gl_FragColor = vec4(pow(uWash.rgb, vec3(1.0 / 2.2)) * wash / max(alpha, 1e-4), alpha);
        }`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  edges.frustumCulled = false;
  const edgeScene = new THREE.Scene();
  edgeScene.add(edges);
  function drawPlain(): void {
    renderer.setRenderTarget(null);
    renderer.render(background, backgroundCamera);
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(scene, camera);
    renderer.render(edgeScene, camera);
    renderer.autoClear = true;
  }
  function drawCrisp(): void {
    const { background: sky } = scene;
    scene.background = null; // иначе цвет неба (пока сцена грузится) закрасил бы готовую картинку
    renderer.autoClear = false;
    renderer.setRenderTarget(null);
    renderer.clearDepth();
    camera.layers.set(CRISP_LAYER);
    scene.matrixWorldAutoUpdate = false; // матрицы уже посчитаны для основной картинки
    renderer.render(scene, camera);
    scene.matrixWorldAutoUpdate = true;
    camera.layers.set(0);
    if (viewmodel.active) {
      renderer.clearDepth(); // рука не режется ни о стол, ни о карты
      renderer.render(viewmodel.scene, viewCamera);
    }
    renderer.autoClear = true;
    scene.background = sky;
  }
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), gfx.bloomStrength, 0.5, 0.9);
  // Свечение мягкое — считаем его в меньшем размере (QUALITY.bloomScale): вид тот же, а видеокарте легче.
  const bloomSize = bloom.setSize.bind(bloom);
  bloom.setSize = (width, height) => {
    const scale = QUALITY[gfx.quality].bloomScale || 1;
    bloomSize(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  };
  composer.addPass(bloom);
  const vignette = new ShaderPass(VignetteShader);
  composer.addPass(vignette);
  composer.addPass(new OutputPass());

  // Телефон греется от 60 кадров в секунду в полном разрешении: на сенсорных экранах
  // рисуем не чаще 30 раз в секунду и с плотностью пикселей не выше 1.5.
  const mobile = window.matchMedia('(pointer: coarse)').matches;

  // ---------- Камера ----------


  /** Угол обзора за столом без приближения. */
  let tableFov = 60;
  function zoomedFov(): number {
    const half = Math.atan(Math.tan(THREE.MathUtils.degToRad(tableFov) / 2) / orbit.zoom);
    return THREE.MathUtils.radToDeg(half * 2);
  }

  /** Обзор «за столом»: на уровне глаз сидящего игрока, стол — перед ним. */
  function tableView(aspect: number): OrbitView {
    const narrow = THREE.MathUtils.clamp((1.3 - aspect) / 0.8, 0, 1); // 1 — вертикальный телефон
    // Телефон на боку: сверху панель, экран низкий — смотрим чуть выше, чтобы лицо напротив было под панелью.
    const low = THREE.MathUtils.clamp((aspect - 1.8) / 0.3, 0, 1) * 1.1;
    // Композиция как в эталоне (Buckshot Roulette): глаза сидящего игрока чуть выше стола,
    // взгляд через стол. В кадре все три соперника: напротив — на 40 % высоты, соседи — у краёв
    // кадра; стол занимает нижнюю половину, ближний край уходит за низ экрана.
    // На вертикальном телефоне садимся дальше и выше, чтобы соседи всё равно попадали в кадр.
    const eye = new THREE.Vector3(0, THREE.MathUtils.lerp(EYE_HEIGHT, PHONE_EYE_HEIGHT, narrow), THREE.MathUtils.lerp(EYE_DISTANCE, PHONE_EYE_DISTANCE, narrow));
    const look = new THREE.Vector3(0, THREE.MathUtils.lerp(LOOK_HEIGHT, 1.2, narrow) + low, -0.4);
    const pitch = Math.atan2(look.y - eye.y, eye.z - look.z);
    return {
      target: look,
      eye,
      azimuth: 0,
      elevation: pitch,
      // Игрок не встаёт с места: только оглядывается (влево-вправо до соседей, чуть вверх-вниз)
      // и приближает вид.
      distance: 0,
      minDistance: -0.3,
      maxDistance: 1,
      minElevation: pitch - 0.2,
      maxElevation: pitch + 0.22,
      minAzimuth: -0.8,
      maxAzimuth: 0.8,
    };
  }

  const orbit = new OrbitCamera(camera, renderer.domElement, tableView(1.6));
  // Пока режиссёр ведёт камеру (раздача сверху), игрок её не крутит; уходя наверх — возвращаемся
  // к исходному виду, чтобы после раздачи камера пришла ровно на место игрока.
  const director = new CameraDirector();
  const chandeliers: THREE.Object3D[] = [];
  let ceiling: THREE.Object3D | null = null;
  let sceneReady = false;
  void location.ready.then(() => {
    sceneReady = true;
  });
  director.onModeChange = (mode) => {
    orbit.locked = mode !== 'gameplay';
    if (mode === 'toTop') orbit.reset();
    if (mode === 'gameplay') director.settings.zoom = 1; // вернувшись за стол, забываем приближение сверху
  };

  // Вид сверху: колесо мыши или два пальца приближают и отдаляют стол.
  const TOP_ZOOM_MAX = 2;
  const zoomTop = (factor: number) => {
    director.settings.zoom = THREE.MathUtils.clamp(director.settings.zoom * factor, 1, TOP_ZOOM_MAX);
  };
  renderer.domElement.addEventListener(
    'wheel',
    (event) => {
      if (director.mode !== 'top') return;
      event.preventDefault();
      zoomTop(Math.exp(-event.deltaY * 0.0015));
    },
    { passive: false },
  );
  const touches = new Map<number, { x: number; y: number }>();
  let spread = 0;
  const touchSpread = () => {
    const [a, b] = [...touches.values()];
    return Math.hypot(a.x - b.x, a.y - b.y) || 1;
  };
  renderer.domElement.addEventListener('pointerdown', (event) => {
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (touches.size === 2) spread = touchSpread();
  });
  renderer.domElement.addEventListener('pointermove', (event) => {
    if (!touches.has(event.pointerId)) return;
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (touches.size !== 2 || director.mode !== 'top') return;
    const now = touchSpread();
    if (spread > 0) zoomTop(now / spread);
    spread = now;
  });
  const lift = (event: PointerEvent) => {
    touches.delete(event.pointerId);
    spread = 0;
  };
  renderer.domElement.addEventListener('pointerup', lift);
  renderer.domElement.addEventListener('pointercancel', lift);

  /** Препятствия для камеры за столом: кресла соперников с сидящими в них игроками. */
  const tableObstacles: Obstacle[] = SEATS.slice(1).map((seat) => ({ x: seat.x, z: seat.z, radius: 3.3, top: 7.4 }));

  function applyView(instant: boolean): void {
    const aspect = camera.aspect;
    orbit.setView(tableView(aspect), instant);
    orbit.obstacles = tableObstacles;
    orbit.maxRadius = 12.2 + SEAT_SHIFT; // дальше — балюстрада и колонны
    orbit.minHeight = 0.9;
    orbit.maxHeight = 10.5;
    camera.clearViewOffset();
  }

  function resize(): void {
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    // Считаем в настоящих пикселях экрана: у телефонов их в 2–3 раза больше, чем «точек» в браузере.
    // На «низком» качестве плотность экрана не учитываем — картинка мельче, зато быстрее.
    // На телефоне — тоже до 2: при 1.5 мелкие индексы карт расплывались и глаза уставали.
    const profile = QUALITY[gfx.quality];
    const ratio = Math.min(window.devicePixelRatio || 1, direct() ? profile.directRatio : profile.maxRatio) * adaptiveScale * (flight.active ? MENU_SCALE : 1);
    const density = ratio / gfx.pixelScale;
    renderer.domElement.style.imageRendering = gfx.pixelScale > 1.5 ? 'pixelated' : 'auto';
    const renderWidth = Math.max(200, Math.round(width * density));
    const renderHeight = Math.max(150, Math.round(height * density));
    // Холст — в полном разрешении экрана (для карт и рук); «ретро»-пиксели — исключение: там крупно всё.
    const native = gfx.pixelScale > 1.5 || direct() || flight.active ? density : Math.max(density, Math.min(window.devicePixelRatio || 1, profile.crispRatio));
    renderer.setSize(Math.round(width * native), Math.round(height * native), false);
    // Прямому пути буферы эффектов не нужны — не держим их в памяти.
    composer.setSize(direct() ? 1 : renderWidth, direct() ? 1 : renderHeight);
    updateSnap(renderWidth, renderHeight);

    const aspect = width / height;
    const aspectChanged = Math.abs(camera.aspect - aspect) > 0.01;
    camera.aspect = aspect;
    // Чем уже экран, тем шире угол обзора — чтобы боковые игроки оставались в кадре.
    // На телефоне камера стоит дальше, поэтому угол умеренный: соседи в кадре, а края не тянет «рыбьим глазом».
    const narrow = THREE.MathUtils.clamp((1.3 - aspect) / 0.8, 0, 1);
    const neededFov = THREE.MathUtils.radToDeg(2 * Math.atan(THREE.MathUtils.lerp(1.0355, 0.5, narrow) / aspect));
    // На вертикальном телефоне угол шире, чтобы были видны игроки по бокам.
    tableFov = THREE.MathUtils.clamp(neededFov, 56, 90);
    // На широком экране обзор чуть уже (в 1.2 раза) — стол и соперник напротив крупнее.
    // Обзор не сужаем: в кадре должны быть все три соперника.
    const tighten = 1;
    tableFov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(tableFov) / 2) / tighten));
    camera.fov = zoomedFov();
    if (aspectChanged) applyView(true);
    camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }

  /** Свет раунда (roundMood.ts): лампа, комната, края кадра, поправка карт. */
  const mood = new RoundMood();
  function applyMood(): void {
    const { darkness, tint, color } = mood;
    location.setMood(mood);
    key.color.set(KEY_COLOR).lerp(WHITE, darkness);
    key.color.lerp(color, tint * 0.7);
    key.intensity = THREE.MathUtils.lerp(KEY_LIGHT, KEY_LIGHT_DARK, darkness);
    setCardLight(darkness);
    for (const { uStrength, uWash } of [vignette.uniforms, edges.material.uniforms]) {
      uStrength.value = THREE.MathUtils.lerp(gfx.vignette, VIGNETTE_DARK, darkness);
      (uWash.value as THREE.Vector4).set(color.r * 0.5, color.g * 0.5, color.b * 0.5, tint);
    }
  }

  function applySettings(): void {
    const profile = QUALITY[gfx.quality];
    renderer.toneMapping = direct() ? THREE.CustomToneMapping : THREE.NoToneMapping;
    // Свечение — самый «горячий» эффект; на телефоне выключено.
    bloom.enabled = gfx.bloom && profile.bloom && !mobile;
    bloom.strength = gfx.bloomStrength;
    // Виньетка и цветокоррекция — на любом качестве: здесь одним проходом, на прямом пути — в материалах и листом edges.
    applyMood();
    const shadows = profile.shadowMap > 0 && !mobile;
    renderer.shadowMap.enabled = shadows;
    key.castShadow = shadows;
    if (shadows && key.shadow.mapSize.x !== profile.shadowMap) {
      key.shadow.mapSize.set(profile.shadowMap, profile.shadowMap);
      key.shadow.map?.dispose();
      key.shadow.map = null;
    }
    // Сглаживание краёв: число отсчётов MSAA по качеству (цели пересоздаются).
    for (const target of [composer.renderTarget1, composer.renderTarget2]) {
      if (target.samples !== profile.samples) {
        target.samples = profile.samples;
        target.dispose();
      }
    }
    resize();
  }

  const callbacks: ((time: number, delta: number) => void)[] = [];
  const clock = new THREE.Clock();

  let lastFrame = 0;

  // Замеры (в разработке или с ?perf в адресе; window.__perf): вызовы отрисовки и треугольники за весь кадр
  // (все проходы композитора и тени), время кадра на процессоре, время загрузки сцены.
  const perf = import.meta.env.DEV || new URLSearchParams(window.location.search).has('perf')
    ? { frames: 0, cpu: 0, calls: 0, triangles: 0, last: { calls: 0, triangles: 0 }, readyAt: 0, adaptiveScale: 1, renderer, scene, background, key, composer }
    : null;
  if (perf) {
    renderer.info.autoReset = false;
    void location.ready.then(() => (perf.readyAt = performance.now()));
    (window as unknown as { __perf: typeof perf }).__perf = perf;
  }

  /**
   * Счётчик для разработки — только с «?perf» в адресе: кадры в секунду, средний и худший промежуток
   * между кадрами за секунду, время процессора, отрисовки, треугольники, ресурсы видеокарты, память
   * страницы, разрешение и подстройку. Время видеокарты из браузера точно не измеряется — его нет.
   */
  const perfHud = perf && new URLSearchParams(window.location.search).has('perf') ? createPerfHud() : null;
  function createPerfHud(): (now: number, cpu: number) => void {
    const box = document.createElement('pre');
    box.style.cssText = 'position:fixed;right:6px;top:60px;z-index:50;margin:0;padding:6px 8px;font:11px/1.35 monospace;color:#9f9;background:rgba(0,0,0,.72);pointer-events:none;white-space:pre';
    document.body.appendChild(box);
    let windowStart = 0;
    let frames = 0;
    let worst = 0;
    let cpuSum = 0;
    let previous = 0;
    return (now, cpu) => {
      const gap = previous ? now - previous : 0;
      previous = now;
      if (!windowStart) windowStart = now;
      frames++;
      cpuSum += cpu;
      worst = Math.max(worst, gap);
      if (now - windowStart < 1000) return;
      const span = now - windowStart;
      const memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
      box.textContent = [
        `FPS ${(frames / (span / 1000)).toFixed(0)}   кадр ${(span / frames).toFixed(1)} мс   худший ${worst.toFixed(0)} мс`,
        `CPU ${(cpuSum / frames).toFixed(2)} мс`,
        `отрисовки ${perf!.last.calls}   треуг. ${(perf!.last.triangles / 1000).toFixed(0)}k`,
        `геометрии ${renderer.info.memory.geometries}   текстуры ${renderer.info.memory.textures}   шейдеры ${renderer.info.programs?.length ?? 0}`,
        `холст ${renderer.domElement.width}×${renderer.domElement.height}   подстройка ×${adaptiveScale.toFixed(2)}   ${gfx.quality}`,
        memory ? `память JS ${(memory.usedJSHeapSize / 1e6).toFixed(0)} МБ` : '',
      ].join('\n');
      windowStart = now;
      frames = 0;
      worst = 0;
      cpuSum = 0;
    };
  }

  let cameraOverride: ((camera: THREE.PerspectiveCamera, delta: number) => void) | null = null;

  /**
   * Подстройка разрешения на ходу. Раз в 3 с смотрим средний промежуток между кадрами: если два окна
   * подряд кадры заметно не успевают (дольше цели в 1,35 раза) — плотность пикселей на ступень ниже
   * (×0,87, не ниже 0,75); если три окна подряд всё легко (быстрее цели в 1,1 раза) — ступень назад.
   * Решение не чаще раза в 3 с и с запасом (гистерезис): картинка не мигает. Скрытая вкладка не считается.
   */
  const ADAPT_WINDOW = 3000;
  const target = mobile ? 1000 / 30 : 1000 / 60;
  const adapt = { start: 0, frames: 0, slow: 0, fast: 0, last: 0 };
  function adaptResolution(now: number): void {
    const gap = adapt.last ? now - adapt.last : 0;
    adapt.last = now;
    if (document.hidden || gap > 250) {
      adapt.start = now; // вкладку прятали или кадр подвис на загрузке — окно заново
      adapt.frames = 0;
      return;
    }
    if (!adapt.start) adapt.start = now;
    adapt.frames++;
    const span = now - adapt.start;
    if (span < ADAPT_WINDOW) return;
    const average = span / adapt.frames;
    adapt.start = now;
    adapt.frames = 0;
    adapt.slow = average > target * 1.35 ? adapt.slow + 1 : 0;
    adapt.fast = average < target * 1.1 ? adapt.fast + 1 : 0;
    let next = adaptiveScale;
    if (adapt.slow >= 2 && adaptiveScale > 0.75) next = Math.max(0.75, adaptiveScale * 0.87);
    else if (adapt.fast >= 3 && adaptiveScale < 1) next = Math.min(1, adaptiveScale / 0.85);
    if (next !== adaptiveScale) {
      adaptiveScale = next;
      adapt.slow = 0;
      adapt.fast = 0;
      resize();
      if (perf) perf.adaptiveScale = adaptiveScale;
    }
  }

  let shadowFrame = 0;
  function frame(now: number): void {
    // Телефон греется от 60 кадров в секунду: в покое — 30, а пока что-то быстро движется (карты летят, рука с
    // предметом, переезд камеры, поворот пальцем) — столько, сколько даёт экран. Так движение плавное.
    const lively = mobile && (viewmodel.active || director.mode === 'toTop' || director.mode === 'toGameplay' || orbit.moving || api.lively());
    if (mobile && !lively && now - lastFrame < 1000 / 31) return;
    const started = perf ? performance.now() : 0;
    lastFrame = now;
    // Подстройка разрешения меряет покой: у плавных кусков на телефоне другая частота.
    if (lively) adapt.start = adapt.last = adapt.frames = 0;
    else adaptResolution(now);
    // Тени — через кадр: персонажи двигаются спокойно, разницы не видно, а это почти половина всей отрисовки.
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = shadowFrame++ % 2 === 0;
    const delta = Math.min(clock.getDelta(), 0.1);
    const time = clock.elapsedTime;
    orbit.update(delta);
    {
      // Приближение за столом — сужением угла обзора.
      const fov = flight.active ? MENU_FOV : zoomedFov();
      if (Math.abs(camera.fov - fov) > 1e-3) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
      // Раздача: режиссёр уводит камеру наверх и обратно (в обычном виде ничего не делает).
      director.apply(camera, delta, fov);
      if (director.mode === 'gameplay') api.cameraSway?.(camera, time, delta);
      if (flight.active) flight.update(camera, delta);
      cameraOverride?.(camera, delta);
      // Сверху люстра закрыла бы стол — пока камера наверху, её не рисуем (свет остаётся).
      if (!chandeliers.length) {
        for (const name of ['chandelier', 'chandelier-fallback']) {
          const object = scene.getObjectByName(name);
          if (object) chandeliers.push(object);
        }
      }
      // Потолок рисуется только снизу: камера над ним (вид сверху на вертикальном телефоне) смотрела бы
      // на его верх и не видела стола — тогда потолок прячем.
      if (!ceiling && sceneReady) ceiling = scene.getObjectByName('ceiling') ?? null;
      if (ceiling) ceiling.visible = camera.position.y < CEILING_HIDE_Y;
      const showChandelier = director.height < 0.35 || flight.active;
      // На вертикальном телефоне глаза игрока на 5 единиц выше, чем на компьютере, — люстру
      // поднимаем на столько же: она висит над столом так же, как на компьютере, и не закрывает обзор.
      const lift = THREE.MathUtils.clamp((1.3 - camera.aspect) / 0.8, 0, 1) * 5.0;
      for (const object of chandeliers) {
        object.visible = showChandelier;
        if (object.userData.baseY === undefined) object.userData.baseY = object.position.y;
        object.position.y = (object.userData.baseY as number) + lift;
      }
    }
    location.update(time);
    // Оттенок цветокоррекции — по времени суток за окнами.
    renderer.toneMappingExposure = vignette.uniforms.uSunset.value = (location.sky() === 'sunset' ? 1 : 0) * (1 - mood.darkness);
    if (mood.update(delta)) applyMood();
    // Камера дальнего фона смотрит так же, как основная.
    backgroundCamera.position.copy(camera.position);
    backgroundCamera.quaternion.copy(camera.quaternion);
    if (backgroundCamera.fov !== camera.fov || backgroundCamera.aspect !== camera.aspect || camera.view) {
      backgroundCamera.fov = camera.fov;
      backgroundCamera.aspect = camera.aspect;
      backgroundCamera.view = camera.view ? { ...camera.view } : null;
      backgroundCamera.updateProjectionMatrix();
    }
    // Своё кресло видно, только когда камера ушла со своего места.
    chairs.own.visible = awayFromSeat() || flight.active;
    for (const callback of callbacks) callback(time, delta);
    if (viewmodel.active && (viewCamera.fov !== camera.fov || viewCamera.aspect !== camera.aspect)) {
      viewCamera.fov = camera.fov;
      viewCamera.aspect = camera.aspect;
      viewCamera.updateProjectionMatrix();
    }
    if (!direct()) composer.render(delta);
    else drawPlain();
    if (!flight.active) drawCrisp(); // мои карты и руки в меню не нужны
    if (perf) {
      perf.frames++;
      perf.cpu += performance.now() - started;
      perf.last = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
      perf.calls += perf.last.calls;
      perf.triangles += perf.last.triangles;
      renderer.info.reset();
      perfHud?.(now, performance.now() - started);
    }
  }

  function setMenu(open: boolean): void {
    if (flight.active === open) return;
    flight.active = open;
    container.classList.toggle('menu-flight', open); // размытие — в style.css
    resize();
  }

  function awayFromSeat(): boolean {
    // За столом игрок никогда не встаёт с места — своего персонажа и кресло не видно.
    return false;
  }

  // Следим за размером контейнера (а не только окна): так сцена не растягивается при любом изменении.
  new ResizeObserver(resize).observe(container);
  applySettings();
  applyView(true);
  const projected = new THREE.Vector3();

  const api: Stage = {
    scene,
    viewmodel,
    cameraSway: null,
    lively: () => false,
    camera,
    canvas: renderer.domElement,
    toScreen(point) {
      projected.copy(point).project(camera);
      return {
        x: ((projected.x + 1) / 2) * container.clientWidth,
        y: ((1 - projected.y) / 2) * container.clientHeight,
        visible: projected.z < 1 && Math.abs(projected.x) < 1.15 && Math.abs(projected.y) < 1.15,
      };
    },
    applySettings,
    resetView: () => orbit.reset(),
    viewChanged: () => orbit.offset > 0.12,
    awayFromSeat,
    consumeDrag: () => orbit.consumeDrag(),
    zoom: () => orbit.zoom,
    orbit,
    director,
    setCameraOverride(override) {
      cameraOverride = override;
    },
    onFrame(callback) {
      callbacks.push(callback);
    },
    async warmUp(objects) {
      const holder = new THREE.Group();
      holder.add(...objects);
      scene.add(holder);
      try {
        await renderer.compileAsync(scene, camera);
        for (const object of objects) {
          object.traverse((child) => {
            const material = (child as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
            for (const m of Array.isArray(material) ? material : material ? [material] : []) {
              for (const value of Object.values(m)) if ((value as THREE.Texture)?.isTexture) renderer.initTexture(value as THREE.Texture);
            }
          });
        }
      } catch (error) {
        console.warn('Не удалось заранее подготовить шейдеры', error);
      } finally {
        scene.remove(holder);
      }
    },
    setRoomSeat: turnRoom,
    setMenu,
    menuFlight: flight,
    setSky: (sky) => location.setSky(sky),
    setRound: (mode, fresh) => mood.set(mode, fresh),
    ready: location.ready,
  };
  renderer.setAnimationLoop(frame);
  return api;
}
