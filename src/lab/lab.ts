// Лаборатория анимаций (lab.html, только при разработке: npm run dev → /lab.html).
//
// Один персонаж за столом при игровом свете. Можно:
//  - смотреть спереди, сбоку и сверху (переход камеры — с длительностью из панели таймингов);
//  - выбрать любой клип, играть, ставить на паузу и перематывать по кадрам (полоса кадров);
//  - автоматически проверить клип: в каких кадрах кисть или карта (точка ладони) уходит в стол или
//    в бортик, а кисть и предплечье — в тело (корпус, таз, голову, бёдра, голени);
//  - подобрать тайминги ползунками и скопировать числа, чтобы потом вписать их в код.
//
// Проверка тела работает по самой модели: у склеенного персонажа (SkinnedMesh) каждая вершина
// пришита к одной кости — для каждой кости считается её коробка в своих координатах, и вершины
// кистей проверяются на попадание внутрь чужих коробок. Стол — по карте высот, снятой лучами сверху.

import '../ui/style.css';
import './lab.css';
import * as THREE from 'three';
import { Card3D } from '../three/card3d';
import { loadCardSheet } from '../three/cardAtlas';
import { type CharacterEvent, FEELINGS, type Feeling, PERSONALITIES } from '../three/behavior';
import { Character, DEFAULT_SKIN } from '../three/character';
import { loadGfx } from '../three/gfx';
import { createStage, type Stage } from '../three/stage';
import { FLOOR_Y, METRE, SEATS, TABLE_RADIUS, seatPoint } from '../three/table';
import { DEAL_TIMING } from '../shared/dealTiming';

/** Частота кадров клипов из Blender. */
const FPS = 24;
/** Насколько можно «утонуть» (м), прежде чем это считается проходом насквозь (как в Blender: 1.2 см). */
const LIMIT = 0.012;
/** Глубже этого под верхом стола (ед. игры) точку не проверяем: там ноги и пол. */
const TABLE_DEPTH = 3;
/** Место персонажа: 2 — напротив обычной камеры игрока («как в игре» он виден лицом). */
const SEAT = 2;
/** Где персонаж сидит относительно центра кресла (как в players.ts). */
const SIT_OFFSET = 0.15;

const BODY_BONES = /^M_(torso|pelvis|head|neck|chest|thigh_[LR]|shin_[LR])$/;
/** Что проверяем: кисти и пальцы — в стол и в тело, предплечья — только в стол (локоть у бока — не проход). */
const TESTED_BONES = /^M_(hand|finger|thumb|index|middle|ring|pinky|forearm)/;
const HAND_BONES = /^M_(hand|finger|thumb|index|middle|ring|pinky)/;

/** Внутренности персонажа, которые лаборатории нужны напрямую (в игре они закрыты). */
interface CharacterInside {
  model: THREE.Object3D | null;
  mixer: THREE.AnimationMixer | null;
  actions: Map<string, THREE.AnimationAction>;
  joints: Map<string, THREE.Object3D>;
}

interface Issue {
  frame: number;
  text: string;
}

const root = document.getElementById('lab')!;
const stageRoot = document.getElementById('stage')!;

loadGfx();
void loadCardSheet().then(() => start(createStage(stageRoot)));

function start(stage: Stage): void {
  // ---------- Персонаж ----------
  const character = new Character(DEFAULT_SKIN);
  const inside = character as unknown as CharacterInside;
  const spot = SEATS[SEAT];
  const distance = Math.hypot(spot.x, spot.z);
  const scale = (distance + SIT_OFFSET) / distance;
  character.group.position.set(spot.x * scale, FLOOR_Y, spot.z * scale);
  character.group.rotation.y = spot.angle;
  stage.scene.add(character.group);

  // ---------- Интерфейс ----------
  root.innerHTML = `
    <div class="lab-panel">
      <h1>Лаборатория анимаций</h1>
      <div class="lab-row lab-cams">
        <button data-cam="front">Спереди</button>
        <button data-cam="side">Сбоку</button>
        <button data-cam="top">Сверху</button>
        <button data-cam="game">Как в игре</button>
        <button data-cam="face">Лицо</button>
      </div>
      <h2>Эмоции</h2>
      <label class="lab-row"><input type="checkbox" class="lab-live" /> Живой персонаж (поведение, моргание, взгляд)</label>
      <label class="lab-row">Характер <select class="lab-person"></select></label>
      <label class="lab-row">Эмоция <select class="lab-feeling"></select> <button class="lab-feel">Показать</button></label>
      <div class="lab-row lab-events"></div>
      <label class="lab-row">Клип <select class="lab-clip"></select></label>
      <label class="lab-row"><input type="checkbox" class="lab-fan" checked /> Карты в руке, штук <select class="lab-fan-count"><option>1</option><option>3</option><option>5</option><option selected>9</option></select></label>
      <div class="lab-row">
        <button class="lab-play">▶ Играть</button>
        <button class="lab-prev">◀ кадр</button>
        <button class="lab-next">кадр ▶</button>
        <span class="lab-time"></span>
      </div>
      <input class="lab-scrub" type="range" min="0" max="1" step="0.001" value="0" />
      <div class="lab-strip"></div>
      <div class="lab-row">
        <button class="lab-check">Проверить клип</button>
        <button class="lab-check-all">Проверить все</button>
      </div>
      <pre class="lab-report">Выберите клип и нажмите «Проверить клип».</pre>
      <h2>Тайминги</h2>
      <div class="lab-timing"></div>
      <div class="lab-row">
        <button class="lab-deal">Показать раздачу</button>
        <button class="lab-throw">Показать бросок</button>
      </div>
      <div class="lab-row"><button class="lab-copy">Скопировать числа</button></div>
      <textarea class="lab-out" rows="7" readonly></textarea>
    </div>`;
  const $ = <T extends HTMLElement>(selector: string) => root.querySelector(selector) as T;
  const clipSelect = $<HTMLSelectElement>('.lab-clip');
  const playButton = $<HTMLButtonElement>('.lab-play');
  const scrub = $<HTMLInputElement>('.lab-scrub');
  const timeLabel = $<HTMLSpanElement>('.lab-time');
  const strip = $<HTMLDivElement>('.lab-strip');
  const report = $<HTMLPreElement>('.lab-report');

  // ---------- Клипы ----------
  let clip: string | null = null;
  let clipTime = 0;
  let playing = false;
  let issues: Issue[] = [];

  const duration = () => (clip ? inside.actions.get(clip)?.getClip().duration ?? 0 : 0);
  const frameCount = () => Math.max(1, Math.round(duration() * FPS) + 1);

  /** Поставить персонажа в кадр клипа: у выбранного клипа вес 1, у остальных 0. */
  function pose(name: string, time: number): void {
    const mixer = inside.mixer;
    if (!mixer) return;
    for (const [other, action] of inside.actions) {
      action.enabled = true;
      action.paused = true;
      action.setEffectiveWeight(other === name ? 1 : 0);
      if (other === name) action.time = Math.min(time, action.getClip().duration);
    }
    mixer.update(0);
    character.group.updateMatrixWorld(true);
  }

  function selectClip(name: string): void {
    clip = name;
    clipTime = 0;
    issues = [];
    buildStrip();
    report.textContent = `Клип ${name}: ${duration().toFixed(2)} с, ${frameCount()} кадров. Нажмите «Проверить клип».`;
  }

  function buildStrip(): void {
    strip.innerHTML = '';
    const bad = new Set(issues.map((issue) => issue.frame));
    for (let f = 0; f < frameCount(); f++) {
      const cell = document.createElement('button');
      cell.className = `lab-frame${bad.has(f) ? ' bad' : ''}`;
      cell.title = `кадр ${f}`;
      cell.onclick = () => {
        playing = false;
        clipTime = f / FPS;
      };
      strip.appendChild(cell);
    }
  }

  playButton.onclick = () => {
    playing = !playing;
    if (playing && clipTime >= duration()) clipTime = 0;
  };
  $<HTMLButtonElement>('.lab-prev').onclick = () => {
    playing = false;
    clipTime = Math.max(0, (Math.round(clipTime * FPS) - 1) / FPS);
  };
  $<HTMLButtonElement>('.lab-next').onclick = () => {
    playing = false;
    clipTime = Math.min(duration(), (Math.round(clipTime * FPS) + 1) / FPS);
  };
  scrub.oninput = () => {
    playing = false;
    clipTime = Number(scrub.value) * duration();
  };
  clipSelect.onchange = () => selectClip(clipSelect.value);

  // ---------- Проверка проходов насквозь ----------
  /** Коробка каждой кости в её координатах (метры модели) и вершины кистей и предплечий. */
  let anatomy: {
    bones: THREE.Object3D[];
    boxes: Map<number, THREE.Box3>;
    /** Сама поверхность кости (в её координатах) — для точной проверки лучами. */
    shells: Map<number, THREE.Mesh>;
    tested: { bone: number; local: THREE.Vector3 }[];
  } | null = null;

  function buildAnatomy(): typeof anatomy {
    const body = inside.model?.getObjectByName('M_body__skinned') as THREE.SkinnedMesh | undefined;
    if (!body) return null;
    const position = body.geometry.getAttribute('position');
    const skinIndex = body.geometry.getAttribute('skinIndex');
    const bones = body.skeleton.bones as THREE.Object3D[];
    const boxes = new Map<number, THREE.Box3>();
    const tested: { bone: number; local: THREE.Vector3 }[] = [];
    const seen = new Set<string>();
    const v = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      const bone = skinIndex.getX(i);
      // Вершина в координатах своей кости (в позе, в которой собран скелет).
      v.fromBufferAttribute(position, i).applyMatrix4(body.bindMatrix).applyMatrix4(body.skeleton.boneInverses[bone]);
      const name = bones[bone].name;
      if (BODY_BONES.test(name)) {
        const box = boxes.get(bone) ?? new THREE.Box3();
        box.expandByPoint(v);
        boxes.set(bone, box);
      }
      if (TESTED_BONES.test(name)) {
        // Одинаковые вершины (углы кубиков) проверяем один раз.
        const key = `${bone}:${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
        if (!seen.has(key)) {
          seen.add(key);
          tested.push({ bone, local: v.clone() });
        }
      }
    }
    // Треугольники каждой кости тела — в координатах этой кости.
    const shells = new Map<number, THREE.Mesh>();
    const index = body.geometry.index;
    const corners = new Map<number, number[]>();
    const triangles = index ? index.count / 3 : position.count / 3;
    for (let t = 0; t < triangles; t++) {
      const a = index ? index.getX(t * 3) : t * 3;
      const bone = skinIndex.getX(a);
      if (!boxes.has(bone)) continue;
      const list = corners.get(bone) ?? [];
      for (let k = 0; k < 3; k++) {
        const vi = index ? index.getX(t * 3 + k) : t * 3 + k;
        v.fromBufferAttribute(position, vi).applyMatrix4(body.bindMatrix).applyMatrix4(body.skeleton.boneInverses[bone]);
        list.push(v.x, v.y, v.z);
      }
      corners.set(bone, list);
    }
    for (const [bone, list] of corners) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(list, 3));
      shells.set(bone, new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })));
    }
    return { bones, boxes, shells, tested };
  }

  /**
   * Высота стола (ед. игры) в точке: верх столешницы или бортика, NaN — стола там нет. Считается
   * лучом сверху только там, куда попадают руки (сетка 0.1), и запоминается.
   */
  let table: THREE.Object3D | null | undefined;
  const heights = new Map<number, number>();
  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  const rayFrom = new THREE.Vector3();
  const STEP = 0.1;

  function findTable(): THREE.Object3D | null {
    // Стол — группа сцены размером со столешницу (комната и кресла заметно больше).
    const box = new THREE.Box3();
    return (
      stage.scene.children.find((child) => {
        if (child === character.group) return false;
        box.setFromObject(child);
        const width = box.max.x - box.min.x;
        return !box.isEmpty() && width > TABLE_RADIUS * 1.8 && width < TABLE_RADIUS * 2.4;
      }) ?? null
    );
  }

  function tableHeight(x: number, z: number): number {
    if (table === undefined) table = findTable();
    if (!table || Math.hypot(x, z) > TABLE_RADIUS + 0.5) return NaN;
    const i = Math.round(x / STEP);
    const j = Math.round(z / STEP);
    const key = i * 100000 + j;
    let height = heights.get(key);
    if (height === undefined) {
      ray.set(rayFrom.set(i * STEP, 4, j * STEP), down);
      ray.far = 8;
      height = ray.intersectObject(table, true)[0]?.point.y ?? NaN;
      heights.set(key, height);
    }
    return height;
  }

  const up = new THREE.Vector3(0, 1, 0);
  const normal = new THREE.Vector3();
  /**
   * Точка внутри столешницы или бортика (а не просто под нависающим краем): луч вверх из неё первым
   * делом выходит наружу через поверхность стола (видит её изнутри). Под столом луч упирается в низ
   * столешницы снаружи — это не проход.
   */
  function insideTable(point: THREE.Vector3, top: number, limit: number): boolean {
    if (!table || Number.isNaN(top) || point.y > top - limit - STEP || point.y < top - TABLE_DEPTH) return false;
    // Сетка грубая (0.1): у самого края стола уточняем высоту лучом сверху ровно над точкой.
    ray.set(rayFrom.set(point.x, 4, point.z), down);
    ray.far = 8;
    const exact = ray.intersectObject(table, true)[0]?.point.y;
    if (exact === undefined || point.y > exact - limit) return false;
    ray.set(point, up);
    ray.far = exact - point.y + 0.05;
    const hit = ray.intersectObject(table, true)[0];
    // Односторонний материал не видит грань изнутри — значит, точка внутри.
    if (!hit || !hit.face) return true;
    normal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
    return normal.dot(up) > 0;
  }

  const world = new THREE.Vector3();
  const local = new THREE.Vector3();
  const inverse = new THREE.Matrix4();
  const palm = new THREE.Vector3();

  const AXES = [
    new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1),
  ];
  const probe = new THREE.Raycaster();
  function enclosedDepth(shell: THREE.Mesh | undefined, point: THREE.Vector3): number {
    if (!shell) return 0;
    let depth = Infinity;
    for (const axis of AXES) {
      probe.set(point, axis);
      probe.far = 1;
      const hit = probe.intersectObject(shell, false)[0];
      if (!hit) return 0;
      depth = Math.min(depth, hit.distance);
    }
    return depth;
  }

  /** Проблемы в одном кадре клипа (персонаж уже стоит в этом кадре). */
  function checkFrame(frame: number): Issue[] {
    if (!anatomy) return [];
    const found = new Map<string, { count: number; depth: number }>();
    const note = (what: string, depth: number) => {
      const entry = found.get(what) ?? { count: 0, depth: 0 };
      entry.count++;
      entry.depth = Math.max(entry.depth, depth);
      found.set(what, entry);
    };
    const limitGame = LIMIT * METRE;
    const bodyInverses = [...anatomy.boxes.keys()].map((bone) => ({
      bone,
      name: anatomy!.bones[bone].name.slice(2),
      box: anatomy!.boxes.get(bone)!,
      inverse: inverse.clone().copy(anatomy!.bones[bone].matrixWorld).invert(),
    }));
    for (const { bone, local: point } of anatomy.tested) {
      const boneObject = anatomy.bones[bone];
      world.copy(point).applyMatrix4(boneObject.matrixWorld);
      const part = boneObject.name.slice(2);
      // Стол и бортик.
      const top = tableHeight(world.x, world.z);
      if (insideTable(world, top, limitGame)) note(`${part} в столе`, (top - world.y) / METRE);
      if (!HAND_BONES.test(boneObject.name)) continue;
      // Тело: точка внутри коробки чужой кости глубже допуска.
      for (const other of bodyInverses) {
        local.copy(world).applyMatrix4(other.inverse);
        const { min, max } = other.box;
        const depth = Math.min(local.x - min.x, max.x - local.x, local.y - min.y, max.y - local.y, local.z - min.z, max.z - local.z);
        // Обратная матрица кости убирает и масштаб персонажа: глубина сразу в метрах модели.
        if (depth <= LIMIT) continue;
        // Внутри коробки — проверяем по самой поверхности: точка внутри, если лучи во все шесть
        // сторон упираются в кость; глубина — до ближайшей стенки.
        const inner = enclosedDepth(anatomy.shells.get(other.bone), local);
        if (inner > LIMIT) note(`${part} в ${other.name}`, inner);
      }
    }
    // Карта: точка середины ладони (там карта при броске и колода при раздаче).
    for (const side of ['L', 'R'] as const) {
      character.palm(side, palm);
      const top = tableHeight(palm.x, palm.z);
      if (insideTable(palm, top, limitGame)) note(`карта (ладонь ${side}) в столе`, (top - palm.y) / METRE);
    }
    return [...found].map(([what, { count, depth }]) => ({
      frame,
      text: `кадр ${frame}: ${what} — ${count} точ., до ${(depth * 100).toFixed(1)} см`,
    }));
  }

  function checkClip(name: string): Issue[] {
    anatomy ??= buildAnatomy();
    const result: Issue[] = [];
    const frames = Math.max(1, Math.round((inside.actions.get(name)?.getClip().duration ?? 0) * FPS) + 1);
    for (let f = 0; f < frames; f++) {
      pose(name, f / FPS);
      result.push(...checkFrame(f));
    }
    return result;
  }

  function reportText(name: string, found: Issue[]): string {
    if (!anatomy) return 'Модель ещё не загрузилась.';
    const note = table ? '' : '\n(стол не найден — проверено только тело)';
    if (found.length === 0) return `${name}: чисто — ни одного прохода насквозь.${note}`;
    const frames = new Set(found.map((issue) => issue.frame)).size;
    return `${name}: проблемы в ${frames} кадр.\n${found.map((issue) => issue.text).join('\n')}${note}`;
  }

  $<HTMLButtonElement>('.lab-check').onclick = () => {
    if (!clip) return;
    playing = false;
    issues = checkClip(clip);
    buildStrip();
    report.textContent = reportText(clip, issues);
    (window as unknown as { __labReport: unknown }).__labReport = { clip, issues };
  };
  $<HTMLButtonElement>('.lab-check-all').onclick = () => {
    playing = false;
    const all: Record<string, Issue[]> = {};
    const lines: string[] = [];
    for (const name of inside.actions.keys()) {
      all[name] = checkClip(name);
      const frames = new Set(all[name].map((issue) => issue.frame)).size;
      lines.push(`${frames === 0 ? '✓' : '✗'} ${name}${frames ? ` — ${frames} кадр. с проблемами` : ''}`);
    }
    if (clip) {
      issues = all[clip] ?? [];
      buildStrip();
    }
    report.textContent = lines.join('\n');
    (window as unknown as { __labReport: unknown }).__labReport = all;
  };

  // ---------- Эмоции ----------
  // «Живой» персонаж: работает его поведение (как за столом) — характер, эмоции, моргание, взгляд.
  const live = $<HTMLInputElement>('.lab-live');
  const personSelect = $<HTMLSelectElement>('.lab-person');
  const feelingSelect = $<HTMLSelectElement>('.lab-feeling');
  PERSONALITIES.forEach((p, i) => personSelect.add(new Option(p.name, String(i))));
  for (const name of Object.keys(FEELINGS)) feelingSelect.add(new Option(name, name));
  personSelect.onchange = () => {
    character.setPersonality(PERSONALITIES[Number(personSelect.value)]);
    character.behavior.others = [0, 1, 3];
  };
  character.behavior.others = [0, 1, 3];
  const liveOn = () => {
    live.checked = true;
    clip = null; // клип из списка больше не держит позу — её ведёт персонаж
  };
  $<HTMLButtonElement>('.lab-feel').onclick = () => {
    liveOn();
    character.feel(feelingSelect.value as Feeling, 4);
  };
  const EVENTS: [string, CharacterEvent][] = [
    ['Раздача', { type: 'deal_started' }],
    ['Карты: сильные', { type: 'cards_received', strength: 0.9 }],
    ['Карты: слабые', { type: 'cards_received', strength: 0.1 }],
    ['Заказ большой', { type: 'bet_placed', big: true }],
    ['Ход', { type: 'card_played', strong: false, next: 1 }],
    ['Взял взятку', { type: 'trick_won', good: true, madeBid: false }],
    ['Добрал заказ', { type: 'trick_won', good: true, madeBid: true }],
    ['Взятку отняли', { type: 'trick_lost', winner: 1, hurt: true }],
    ['Перебор', { type: 'busted' }],
    ['Недобор', { type: 'undershot', winner: 1 }],
    ['Свой джокер', { type: 'joker_played', high: true }],
    ['Чужой джокер', { type: 'joker_seen', seat: 1 }],
    ['Раунд: выполнил', { type: 'round_finished', result: 'made', big: false }],
    ['Раунд: недобор', { type: 'round_finished', result: 'under', big: true }],
    ['Победа', { type: 'match_won' }],
    ['Поражение', { type: 'match_lost' }],
  ];
  const events = $<HTMLDivElement>('.lab-events');
  for (const [label, event] of EVENTS) {
    const button = document.createElement('button');
    button.textContent = label;
    button.onclick = () => {
      liveOn();
      character.event(event);
    };
    events.append(button);
  }
  (window as unknown as { __labCharacter: Character }).__labCharacter = character;

  // ---------- Камеры ----------
  type CameraName = 'front' | 'side' | 'top' | 'game' | 'face';
  let cameraName: CameraName = 'front';
  const head = new THREE.Vector3();
  const from = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), fov: 40 };
  let transition = 1; // 0…1, 1 — переход закончен
  const shot = new THREE.PerspectiveCamera();

  /** Где камера для ракурса `name`: смотрит на середину между головой и кистями («как в игре» — обычная камера). */
  const handsPoint = new THREE.Vector3();
  function placeShot(name: CameraName, target: THREE.PerspectiveCamera): boolean {
    const headJoint = inside.joints.get('M_head');
    if (name === 'game' || !headJoint) return false;
    headJoint.getWorldPosition(head);
    character.palm('L', handsPoint);
    handsPoint.add(character.palm('R', palm)).multiplyScalar(0.5);
    const look = head.clone().lerp(handsPoint, 0.55);
    const out = new THREE.Vector3(spot.x, 0, spot.z).normalize(); // от центра стола к персонажу
    const right = new THREE.Vector3(out.z, 0, -out.x);
    if (name === 'face') {
      // Крупный план лица: прямо спереди, чуть выше глаз.
      // Голова в правой половине кадра (слева — панель лаборатории).
      const face = head.clone().add(new THREE.Vector3(0, 1.1, 0));
      target.position.copy(face).addScaledVector(out, -13).add(new THREE.Vector3(0, 0.6, 0));
      target.fov = 24;
      target.up.set(0, 1, 0);
      target.lookAt(face.clone().addScaledVector(right, 1.6));
      return true;
    }
    if (name === 'front') target.position.copy(look).addScaledVector(out, -15).add(new THREE.Vector3(0, 5, 0));
    if (name === 'side') target.position.copy(look).addScaledVector(right, 15).addScaledVector(out, -2).add(new THREE.Vector3(0, 1.5, 0));
    if (name === 'top') target.position.copy(look).addScaledVector(out, -0.5).add(new THREE.Vector3(0, 15, 0));
    target.fov = 40;
    // Сверху «верх кадра» — в сторону стола, иначе lookAt строго вниз не знает, куда повернуть кадр.
    target.up.copy(name === 'top' ? out.clone().negate() : new THREE.Vector3(0, 1, 0));
    target.lookAt(look);
    return true;
  }

  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-cam]')) {
    button.onclick = () => {
      const camera = stage.camera;
      from.position.copy(camera.position);
      from.quaternion.copy(camera.quaternion);
      from.fov = camera.fov;
      cameraName = button.dataset.cam as CameraName;
      transition = 0;
    };
  }

  const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  stage.setCameraOverride((camera, delta) => {
    const hasShot = placeShot(cameraName, shot);
    if (!hasShot) {
      shot.position.copy(camera.position);
      shot.quaternion.copy(camera.quaternion);
      shot.fov = camera.fov;
    }
    transition = Math.min(1, transition + delta / Math.max(0.01, timing.cameraBack / timing.speed));
    const k = ease(transition);
    camera.position.lerpVectors(from.position, shot.position, k);
    camera.quaternion.slerpQuaternions(from.quaternion, shot.quaternion, k);
    camera.fov = THREE.MathUtils.lerp(from.fov, shot.fov, k);
    camera.updateProjectionMatrix();
  });

  // ---------- Тайминги ----------
  const timing = {
    speed: 1,
    flight: DEAL_TIMING.flight,
    interval: DEAL_TIMING.interval,
    cameraBack: DEAL_TIMING.cameraBack,
    dealArc: 0.55,
    throwArc: 0.3,
  };
  const sliders: { key: keyof typeof timing; label: string; min: number; max: number; step: number }[] = [
    { key: 'speed', label: 'Скорость анимаций, ×', min: 0.25, max: 3, step: 0.05 },
    { key: 'flight', label: 'Полёт карты при раздаче, с', min: 0.08, max: 0.8, step: 0.01 },
    { key: 'interval', label: 'Пауза между картами, с', min: 0.05, max: 1, step: 0.01 },
    { key: 'cameraBack', label: 'Переход камеры, с', min: 0.2, max: 4, step: 0.05 },
    { key: 'dealArc', label: 'Высота дуги при раздаче', min: 0, max: 2, step: 0.05 },
    { key: 'throwArc', label: 'Высота броска', min: 0, max: 2, step: 0.05 },
  ];
  const timingRoot = $<HTMLDivElement>('.lab-timing');
  for (const slider of sliders) {
    const row = document.createElement('label');
    row.className = 'lab-slider';
    row.innerHTML = `<span>${slider.label}</span><input type="range" min="${slider.min}" max="${slider.max}" step="${slider.step}" value="${timing[slider.key]}" /><b>${timing[slider.key]}</b>`;
    const input = row.querySelector('input')!;
    const value = row.querySelector('b')!;
    input.oninput = () => {
      timing[slider.key] = Number(input.value);
      value.textContent = input.value;
      writeOut();
    };
    timingRoot.appendChild(row);
  }
  const out = $<HTMLTextAreaElement>('.lab-out');
  function writeOut(): void {
    out.value = [
      '// Из лаборатории анимаций (lab.html):',
      `// src/shared/dealTiming.ts — DEAL_TIMING`,
      `flight: ${timing.flight},`,
      `interval: ${timing.interval},`,
      `cameraBack: ${timing.cameraBack},`,
      `// src/three/tableView.ts — дуга полёта при раздаче (arc) ${timing.dealArc}, при броске (arc) ${timing.throwArc}`,
      `// скорость анимаций в настройках: ${timing.speed}`,
    ].join('\n');
  }
  writeOut();
  $<HTMLButtonElement>('.lab-copy').onclick = () => {
    out.select();
    void navigator.clipboard?.writeText(out.value).catch(() => undefined);
  };

  // Показ раздачи и броска: настоящие карты игры летят с теми же параметрами.
  const cards: Card3D[] = [];
  function cardsFor(count: number): Card3D[] {
    while (cards.length < count) {
      const card = new Card3D();
      cards.push(card);
      stage.scene.add(card.mesh);
    }
    for (const card of cards) card.mesh.visible = false;
    return cards.slice(0, count);
  }
  const flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
  $<HTMLButtonElement>('.lab-deal').onclick = () => {
    const deal = cardsFor(12);
    const deck = seatPoint(SEAT, 0.8, 0.1, 4.4);
    deal.forEach((card, i) => {
      const seat = i % 4;
      card.mesh.visible = true;
      card.place({ position: deck.clone().setY(0.1 + (12 - i) * 0.03), quaternion: flat });
      const target = seatPoint(seat, (Math.floor(i / 4) - 1) * 1.1, 0.05 + Math.floor(i / 4) * 0.03, 4.6);
      void card.moveTo(
        { position: target, quaternion: flat },
        { delay: (i * timing.interval) / timing.speed, duration: (DEAL_TIMING.lift + timing.flight) / timing.speed, arc: timing.dealArc, spin: 0.35 },
      );
    });
  };
  $<HTMLButtonElement>('.lab-throw').onclick = () => {
    const [card] = cardsFor(1);
    card.mesh.visible = true;
    card.place({ position: character.palm('R', new THREE.Vector3()), quaternion: flat });
    void card.moveTo({ position: seatPoint(SEAT, 0.3, 0.06, 2.0), quaternion: flat }, { duration: 0.34 / timing.speed, arc: timing.throwArc, spin: 0.6 });
  };

  // Карты в руке во время клипа: веер в держащей руке (как за столом), при броске — карта в бросающей.
  const fanBox = $<HTMLInputElement>('.lab-fan');
  const fanCount = $<HTMLSelectElement>('.lab-fan-count');
  const held: Card3D[] = [];
  function holdingSide(name: string): { side: 'L' | 'R'; count: number } | null {
    const n = Number(fanCount.value);
    if (name.startsWith('pose_l_')) return { side: 'L', count: n };
    if (name.startsWith('pose_') || name === 'gesture_scratch') return { side: 'R', count: n };
    if (name === 'throw_r') return { side: 'R', count: 1 };
    if (name === 'throw_l') return { side: 'L', count: 1 };
    if (name === 'throwfree_l') return { side: 'R', count: n };
    if (name === 'throwfree_r') return { side: 'L', count: n };
    return null;
  }
  function showHeld(name: string | null): void {
    const hold = fanBox.checked && name ? holdingSide(name) : null;
    while (held.length < 9) {
      const card = new Card3D();
      card.shadows = false;
      held.push(card);
      stage.scene.add(card.mesh);
    }
    held.forEach((card, i) => (card.mesh.visible = !!hold && i < hold.count));
    if (!hold) return;
    character.group.updateMatrixWorld(true);
    (inside as unknown as { fanSide: 'L' | 'R' }).fanSide = hold.side;
    for (let i = 0; i < hold.count; i++) {
      const pose = character.fanPose(i, hold.count);
      if (pose) held[i].place(pose);
      else held[i].mesh.visible = false;
    }
  }

  // ---------- Каждый кадр ----------
  stage.onFrame((time, delta) => {
    for (const card of cards) card.update(delta);
    if (inside.actions.size === 0) return; // модель ещё грузится
    if (live.checked) {
      // Персонаж живёт сам: его поведение ведёт позу, лицо и взгляд (как за столом).
      for (const action of inside.actions.values()) action.paused = false;
      character.lookAt(new THREE.Vector3(0, 1, 0));
      character.update(time, delta);
      return;
    }
    if (clipSelect.options.length === 0) {
      for (const name of [...inside.actions.keys()].sort()) clipSelect.add(new Option(name, name));
      selectClip(clipSelect.value);
    }
    if (!clip) return;
    if (playing) {
      clipTime += delta * timing.speed;
      if (clipTime > duration()) clipTime = 0;
    }
    pose(clip, clipTime);
    showHeld(clip);
    const frame = Math.round(clipTime * FPS);
    scrub.value = String(duration() > 0 ? clipTime / duration() : 0);
    timeLabel.textContent = `${clipTime.toFixed(2)} с · кадр ${frame}/${frameCount() - 1}`;
    playButton.textContent = playing ? '⏸ Пауза' : '▶ Играть';
    strip.querySelectorAll('.lab-frame').forEach((cell, i) => cell.classList.toggle('now', i === frame));
  });
}
