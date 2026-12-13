// Сцена целиком: рендер, камера с вращением и зумом, свет с тенями, эффекты поверх картинки.

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { CameraDirector } from './cameraDirector';
import { gfx, updateSnap } from './gfx';
import { buildLocation } from './location';
import { type Obstacle, type OrbitView, OrbitCamera } from './orbit';
import { FLOOR_Y, SEATS, SEAT_DISTANCE, buildChairs, buildTable } from './table';

/** Виньетка: края кадра слегка темнеют. */
const VignetteShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uStrength: { value: 0.5 },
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
    varying vec2 vUv;
    void main() {
      vec4 color = texture2D(tDiffuse, vUv);
      float d = distance(vUv, vec2(0.5));
      color.rgb *= 1.0 - uStrength * smoothstep(0.35, 0.85, d);
      gl_FragColor = color;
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
  /** Время суток за окнами (закат / ночь) — по партии. */
  setSky(sky: 'sunset' | 'night'): void;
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
const PHONE_EYE_DISTANCE = 15.0 + SEAT_SHIFT;
const LOOK_HEIGHT = 0.5;
/** Выше этой высоты камера оказывается над потолком комнаты (низ потолка — 21 в координатах игры). */
const CEILING_HIDE_Y = 19;
const VIEW_TURN = THREE.MathUtils.degToRad(18);

export function createStage(container: HTMLElement): Stage {
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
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
    roomSeat = seat;
  };
  let roomSeat = 0;
  turnRoom(0);
  scene.add(location.group);
  const table = buildTable();
  scene.add(table);
  const chairs = buildChairs();
  scene.add(chairs.group);

  // Главный свет с тенями: сверху и чуть со стороны заката.
  const key = new THREE.DirectionalLight(0xffc890, 1.25);
  key.position.set(-7, 17, -10);
  key.target.position.set(0, 0, 1);
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -15;
  key.shadow.camera.right = 15;
  key.shadow.camera.top = 15;
  key.shadow.camera.bottom = -15;
  key.shadow.camera.near = 2;
  key.shadow.camera.far = 50;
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
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), gfx.bloomStrength, 0.5, 0.9);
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
    // Композиция как в эталоне (Buckshot Roulette): глаза сидящего игрока чуть выше стола,
    // взгляд через стол. В кадре все три соперника: напротив — на 40 % высоты, соседи — у краёв
    // кадра; стол занимает нижнюю половину, ближний край уходит за низ экрана.
    // На вертикальном телефоне садимся дальше и выше, чтобы соседи всё равно попадали в кадр.
    const eye = new THREE.Vector3(0, THREE.MathUtils.lerp(EYE_HEIGHT, PHONE_EYE_HEIGHT, narrow), THREE.MathUtils.lerp(EYE_DISTANCE, PHONE_EYE_DISTANCE, narrow));
    const look = new THREE.Vector3(0, THREE.MathUtils.lerp(LOOK_HEIGHT, 0.2, narrow), -0.4);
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
  let backRoom: THREE.Object3D | null = null;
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
    const ratio = gfx.quality === 'low' ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    const density = ratio / gfx.pixelScale;
    renderer.domElement.style.imageRendering = gfx.pixelScale > 1.5 ? 'pixelated' : 'auto';
    const renderWidth = Math.max(200, Math.round(width * density));
    const renderHeight = Math.max(150, Math.round(height * density));
    renderer.setSize(renderWidth, renderHeight, false);
    composer.setSize(renderWidth, renderHeight);
    updateSnap(renderWidth, renderHeight);

    const aspect = width / height;
    const aspectChanged = Math.abs(camera.aspect - aspect) > 0.01;
    camera.aspect = aspect;
    // Чем уже экран, тем шире угол обзора — чтобы боковые игроки оставались в кадре.
    const neededFov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(46)) / aspect));
    // На вертикальном телефоне угол шире, чтобы были видны игроки по бокам.
    tableFov = THREE.MathUtils.clamp(neededFov, 56, aspect < 1 ? 100 : 80);
    // На широком экране обзор чуть уже (в 1.2 раза) — стол и соперник напротив крупнее.
    // Обзор не сужаем: в кадре должны быть все три соперника.
    const tighten = 1;
    tableFov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(tableFov) / 2) / tighten));
    camera.fov = zoomedFov();
    if (aspectChanged) applyView(true);
    camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }

  function applySettings(): void {
    const high = gfx.quality === 'high';
    // Свечение — самый «горячий» эффект; на телефоне выключено.
    bloom.enabled = gfx.bloom && high && !mobile;
    bloom.strength = gfx.bloomStrength;
    vignette.enabled = gfx.vignette > 0 && high;
    vignette.uniforms.uStrength.value = gfx.vignette;
    renderer.shadowMap.enabled = high && !mobile;
    key.castShadow = high && !mobile;
    resize();
  }

  const callbacks: ((time: number, delta: number) => void)[] = [];
  const clock = new THREE.Clock();

  let lastFrame = 0;

  // Замеры (в разработке или с ?perf в адресе; window.__perf): вызовы отрисовки и треугольники за весь кадр
  // (все проходы композитора и тени), время кадра на процессоре, время загрузки сцены.
  const perf = import.meta.env.DEV || new URLSearchParams(window.location.search).has('perf')
    ? { frames: 0, cpu: 0, calls: 0, triangles: 0, last: { calls: 0, triangles: 0 }, readyAt: 0, renderer, scene, background, key, composer }
    : null;
  if (perf) {
    renderer.info.autoReset = false;
    void location.ready.then(() => (perf.readyAt = performance.now()));
    (window as unknown as { __perf: typeof perf }).__perf = perf;
  }

  let cameraOverride: ((camera: THREE.PerspectiveCamera, delta: number) => void) | null = null;

  function frame(now: number): void {
    if (mobile && now - lastFrame < 1000 / 31) return;
    const started = perf ? performance.now() : 0;
    lastFrame = now;
    const delta = Math.min(clock.getDelta(), 0.1);
    const time = clock.elapsedTime;
    orbit.update(delta);
    {
      // Приближение за столом — сужением угла обзора.
      const fov = zoomedFov();
      if (Math.abs(camera.fov - fov) > 1e-3) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
      // Раздача: режиссёр уводит камеру наверх и обратно (в обычном виде ничего не делает).
      director.apply(camera, delta, fov);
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
      if (!backRoom && sceneReady) backRoom = scene.getObjectByName('back_room') ?? null;
      if (backRoom) backRoom.visible = roomSeat !== 0; // на место 0 комната за спиной не видна
      const showChandelier = director.height < 0.35;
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
    chairs.own.visible = awayFromSeat();
    for (const callback of callbacks) callback(time, delta);
    composer.render(delta);
    if (perf) {
      perf.frames++;
      perf.cpu += performance.now() - started;
      perf.last = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
      perf.calls += perf.last.calls;
      perf.triangles += perf.last.triangles;
      renderer.info.reset();
    }
  }

  function awayFromSeat(): boolean {
    // За столом игрок никогда не встаёт с места — своего персонажа и кресло не видно.
    return false;
  }

  // Следим за размером контейнера (а не только окна): так сцена не растягивается при любом изменении.
  new ResizeObserver(resize).observe(container);
  applySettings();
  applyView(true);
  renderer.setAnimationLoop(frame);

  const projected = new THREE.Vector3();

  return {
    scene,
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
    setSky: (sky) => location.setSky(sky),
    ready: location.ready,
  };
}
