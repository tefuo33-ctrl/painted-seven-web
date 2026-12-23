// Покерный стол, кресла и фишки. Единица длины — ширина одной карты.
// Сукно лежит на высоте y = 0, пол террасы — на FLOOR_Y.

import * as THREE from 'three';
import { createLoader } from './loader';
import { shiny } from './shine';
import { softenNormals } from './softNormals';
import { PALETTE, hex, paintedTexture, smooth } from './gfx';

/**
 * Воксельный стол (assets/3d/scripts/environment/parts/poker_table_v2.py). Он в метрах и в настоящую величину:
 * в игре его только ставят сукном на высоту 0, не растягивая — кубики остаются ровными.
 */
const TABLE_MODEL_URL = `${import.meta.env.BASE_URL}models/poker_table.glb`;
/** Тот же стол без кругов под предметы (SLOTS = [] в poker_table_v2.py): партия без предметов. */
const PLAIN_TABLE_URL = `${import.meta.env.BASE_URL}models/poker_table_plain.glb`;
const MODEL_FELT_HEIGHT = 0.72;
/** Сколько единиц игры в одном метре 3D-сцены. */
export const METRE = 7.3125;
/** Край стола и край сукна (м → единицы игры): 1.005 и 0.95 м. */
export const TABLE_RADIUS = 1.005 * METRE;
export const FELT_RADIUS = 0.95 * METRE;
/** Во сколько раз стол шире нарисованного кодом (5.85): на это число умножаются ракурсы камеры и раскладка. */
const TABLE_SCALE = TABLE_RADIUS / 5.85;
export const TABLE_GROWTH = TABLE_SCALE / 1.4;
/**
 * Места на сукне у каждого игрока, [вправо от него, от центра стола к нему] — те же, что вырезаны в модели стола
 * (SLOTS, TRAY в poker_table_v2.py). Справа — три круга под предметы треугольником, слева — ячейка под взятки.
 */
export const ITEM_SLOTS: readonly (readonly [number, number])[] = [[0.271 * METRE, 0.649 * METRE], [0.427 * METRE, 0.559 * METRE], [0.4275 * METRE, 0.74 * METRE]];
/** Радиус круга под предмет, м. */
export const ITEM_SLOT_RADIUS = 0.083;
export const TRICK_TRAY: readonly [number, number] = [-0.28 * METRE, 0.74 * METRE];
/** Пол террасы: сукно на 0.72 м выше пола. */
export const FLOOR_Y = -MODEL_FELT_HEIGHT * METRE;
/**
 * На сколько опустить сидящих персонажей, чтобы они сели на воксельный стул
 * (его сиденье на 0.48 м выше пола — ниже, чем у прежнего кресла).
 */
export const CHARACTER_SEAT_Y = -0.75;
const CHAIR_MODEL_URL = `${import.meta.env.BASE_URL}models/chair.glb`;
/** Расстояние от центра стола до кресла. */
export const SEAT_DISTANCE = 8.0 + (TABLE_RADIUS - 5.85);

const SEGMENTS = 56;

/** Тело вращения: из него сделаны борт, царга и ножка стола. */
function turned(profile: [number, number][], material: THREE.Material, segments = SEGMENTS): THREE.Mesh {
  const points = profile.map(([radius, y]) => new THREE.Vector2(radius, y));
  const mesh = new THREE.Mesh(new THREE.LatheGeometry(points, segments), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Стол. Сразу ставится нарисованный кодом (чтобы сцена не была пустой), а когда загрузится
 * воксельная модель — она его заменяет. Если модель не загрузилась, остаётся прежний стол.
 */
export function buildTable(): THREE.Group {
  const group = new THREE.Group();
  tableGroup = group;
  const fallback = buildProceduralTable();
  fallback.scale.set(TABLE_SCALE, 1, TABLE_SCALE);
  group.add(fallback);
  tableFallback = fallback;
  showTable();
  return group;
}

let tableGroup: THREE.Group | null = null;
let tableFallback: THREE.Group | null = null;
let circles = true;
const tables = new Map<boolean, THREE.Group>();

/** Есть ли на сукне круги под предметы: в партии без предметов остаётся только ячейка для взяток. */
export function setItemCircles(on: boolean): void {
  if (on === circles) return;
  circles = on;
  showTable();
}

/** Поставить нужный стол; прежний стоит, пока новый грузится. */
function showTable(): void {
  const ready = tables.get(circles);
  if (ready) {
    tableFallback?.removeFromParent();
    for (const [kind, model] of tables) model.visible = kind === circles;
    return;
  }
  const kind = circles;
  createLoader().load(
    kind ? TABLE_MODEL_URL : PLAIN_TABLE_URL,
    (gltf) => {
      if (tables.has(kind)) return;
      const model = gltf.scene;
      model.scale.setScalar(METRE);
      model.position.y = -MODEL_FELT_HEIGHT * METRE;
      model.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = true;
        // Тени ложатся только на сукно: на бортике каждый кубик затенял соседний.
        const felt = /Felt/.test((mesh.material as THREE.Material).name);
        mesh.receiveShadow = felt;
        if (!felt) softenNormals(mesh.geometry, 0.03, 0.85);
        // Латунная разметка ячеек — металл: слегка ловит свет люстры.
        if (/Brass/.test((mesh.material as THREE.Material).name)) shiny(mesh.material as THREE.MeshStandardMaterial, { metalness: 0.6, roughness: 0.45, reflect: 1.1 });
      });
      model.visible = false;
      tables.set(kind, model);
      tableGroup?.add(model);
      showTable();
    },
    undefined,
    (error) => console.warn('Модель стола не загрузилась — остаётся прежний стол', error),
  );
}

/** Прежний стол, собранный кодом: запасной вариант. */
function buildProceduralTable(): THREE.Group {
  const group = new THREE.Group();

  // Сукно: мягкая ткань с ворсом, светлее к центру (свет фонаря), золотая линия-разметка.
  const feltTexture = paintedTexture(512, 512, (ctx, w, h) => {
    const gradient = ctx.createRadialGradient(w / 2, h / 2, 20, w / 2, h / 2, w / 2);
    gradient.addColorStop(0, '#2f6a48');
    gradient.addColorStop(0.6, '#235238');
    gradient.addColorStop(1, '#183a28');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
    // Ворс ткани.
    for (let i = 0; i < 9000; i++) {
      const x = (i * 7919) % w;
      const y = (i * 104729) % h;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.05)';
      ctx.fillRect(x, y, 1, 2);
    }
    ctx.strokeStyle = 'rgba(217,180,74,0.55)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, w * 0.375, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, w * 0.36, 0, Math.PI * 2);
    ctx.stroke();
  });
  const felt = new THREE.Mesh(
    new THREE.CircleGeometry(4.85, SEGMENTS),
    new THREE.MeshLambertMaterial({ map: feltTexture }),
  );
  felt.rotation.x = -Math.PI / 2;
  felt.receiveShadow = true;
  group.add(felt);

  // Золотая окантовка сукна, мягкий кожаный борт, царга из полированного дерева.
  const wood = smooth(0x4a2a18, 40);
  const darkWood = smooth(0x321c10, 40);
  group.add(turned([[4.8, 0.0], [4.84, 0.035], [5.0, 0.035]], smooth(PALETTE.goldDark, 60)));
  group.add(
    turned(
      [[5.0, 0.035], [5.01, 0.2], [5.1, 0.33], [5.3, 0.4], [5.55, 0.37], [5.75, 0.24], [5.85, 0.05]],
      smooth(0x47201a, 26),
    ),
  );
  group.add(
    turned(
      [[5.85, 0.05], [5.82, -0.22], [5.72, -0.34], [5.74, -0.44], [5.5, -0.56], [5.0, -0.68], [0.01, -0.68]],
      wood,
    ),
  );
  // Точёная ножка-тумба с кольцами.
  group.add(
    turned(
      [
        [1.0, -0.68], [1.5, -0.92], [1.55, -1.05], [1.05, -1.3], [0.82, -1.9], [0.8, -2.5], [0.95, -2.75],
        [0.9, -2.9], [1.25, -3.2], [2.1, -3.62], [2.55, -3.8], [2.7, -3.98], [2.72, FLOOR_Y + 0.02], [0.01, FLOOR_Y + 0.02],
      ],
      darkWood,
      32,
    ),
  );
  return group;
}

/** Фигура спинки кресла: прямоугольник с округлым верхом. */
function backShape(width: number, height: number): THREE.Shape {
  const half = width / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-half, 0);
  shape.lineTo(half, 0);
  shape.lineTo(half, height - half * 0.9);
  shape.quadraticCurveTo(half, height, 0, height);
  shape.quadraticCurveTo(-half, height, -half, height - half * 0.9);
  shape.closePath();
  return shape;
}

function extruded(shape: THREE.Shape, depth: number, bevel: number, material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 16 }),
    material,
  );
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Классическое кресло: резная деревянная рама, бордовая обивка. Сидящий смотрит в сторону -z. */
export function buildChair(): THREE.Group {
  const group = new THREE.Group();
  const wood = smooth(0x8a5a2a, 36); // тёплое золотистое дерево, как на референсе
  const woodDark = smooth(0x5a3418, 30);
  const cushion = smooth(0x7a1c24, 6);
  const seatY = -1.7;
  const add = <T extends THREE.Mesh>(mesh: T) => {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  // Сиденье: рама и мягкая подушка со скруглёнными краями.
  const seatShape = new THREE.Shape();
  const sw = 1.65;
  seatShape.moveTo(-sw + 0.3, -1.55);
  seatShape.lineTo(sw - 0.3, -1.55);
  seatShape.quadraticCurveTo(sw, -1.55, sw, -1.25);
  seatShape.lineTo(sw, 1.45);
  seatShape.lineTo(-sw, 1.45);
  seatShape.lineTo(-sw, -1.25);
  seatShape.quadraticCurveTo(-sw, -1.55, -sw + 0.3, -1.55);
  const frame = add(extruded(seatShape, 0.3, 0.04, wood));
  frame.rotation.x = Math.PI / 2;
  frame.position.y = seatY + 0.15;
  const pad = add(extruded(seatShape, 0.22, 0.12, cushion));
  pad.rotation.x = Math.PI / 2;
  pad.scale.set(0.86, 0.86, 1);
  pad.position.y = seatY + 0.5;

  // Спинка: рама с округлым верхом и обивка, утопленная в раму.
  const back = add(extruded(backShape(3.3, 5.2), 0.34, 0.05, wood));
  back.position.set(0, seatY + 0.1, 1.3);
  const backPad = add(extruded(backShape(2.6, 4.3), 0.2, 0.1, cushion));
  backPad.position.set(0, seatY + 0.55, 1.16);
  // Резное навершие.
  const finial = add(new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), smooth(PALETTE.gold, 70)));
  finial.position.set(0, seatY + 5.45, 1.47);

  // Подлокотники: изогнутая планка на точёной стойке.
  for (const side of [-1, 1]) {
    const arm = add(new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 2.5, 4, 10), wood));
    arm.rotation.x = Math.PI / 2 - 0.1;
    arm.position.set(side * 1.68, seatY + 1.42, 0.1);
    const armPad = add(new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 1.2, 4, 10), cushion));
    armPad.rotation.x = Math.PI / 2 - 0.1;
    armPad.position.set(side * 1.68, seatY + 1.55, 0.1);
    const post = add(new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 1.2, 10), woodDark));
    post.position.set(side * 1.68, seatY + 0.75, -1.1);
  }

  // Ножки: передние точёные, задние чуть отклонены назад.
  const legHeight = seatY - FLOOR_Y;
  for (const x of [-1.42, 1.42]) {
    const front = add(new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.1, legHeight, 10), woodDark));
    front.position.set(x, FLOOR_Y + legHeight / 2, -1.3);
    const rear = add(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.11, legHeight + 0.1, 10), woodDark));
    rear.position.set(x, FLOOR_Y + legHeight / 2, 1.38);
    rear.rotation.x = 0.08;
  }
  return group;
}

/**
 * Места игроков вокруг стола. 0 — я (у камеры), дальше по часовой стрелке,
 * если смотреть сверху: 1 — слева, 2 — напротив, 3 — справа.
 */
export const SEATS: { x: number; z: number; angle: number }[] = [
  { x: 0, z: SEAT_DISTANCE, angle: 0 },
  { x: -SEAT_DISTANCE, z: 0, angle: -Math.PI / 2 },
  { x: 0, z: -SEAT_DISTANCE, angle: Math.PI },
  { x: SEAT_DISTANCE, z: 0, angle: Math.PI / 2 },
];

/** Перевести точку из координат места (right — вправо от игрока, fromCenter — от центра стола) в координаты сцены. */
export function seatPoint(seat: number, right: number, y: number, fromCenter: number): THREE.Vector3 {
  const spot = SEATS[seat];
  const length = Math.hypot(spot.x, spot.z);
  const dx = spot.x / length;
  const dz = spot.z / length;
  // «Вправо от игрока»: игрок смотрит в центр стола.
  return new THREE.Vector3(dx * fromCenter + dz * right, y, dz * fromCenter - dx * right);
}

/** Четыре кресла. Своё (`own`) показывается, только когда камера смотрит со стороны. */
export function buildChairs(): { group: THREE.Group; own: THREE.Group } {
  const group = new THREE.Group();
  let own = new THREE.Group();
  const places: THREE.Group[] = [];
  SEATS.forEach((seat, index) => {
    // В каждом месте — прежнее кресло, пока не загрузится воксельный стул.
    const place = new THREE.Group();
    place.position.set(seat.x, 0, seat.z);
    place.rotation.y = seat.angle;
    place.add(buildChair());
    group.add(place);
    places.push(place);
    if (index === 0) own = place;
  });
  createLoader().load(
    CHAIR_MODEL_URL,
    (gltf) => {
      gltf.scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      });
      for (const place of places) {
        // Стул в метрах, пол на y = 0, сиденьем к +Z — разворачиваем его к столу.
        const chair = gltf.scene.clone();
        chair.scale.setScalar(METRE);
        chair.position.y = FLOOR_Y;
        chair.rotation.y = Math.PI;
        place.clear();
        place.add(chair);
      }
    },
    undefined,
    (error) => console.warn('Стул не загрузился — остаются прежние кресла', error),
  );
  return { group, own };
}

// ---------- Покерные фишки ----------

const CHIP_RADIUS = 0.27;
export const CHIP_HEIGHT = 0.075;
const chipMaterials = new Map<number, THREE.Material[]>();

function chipMaterial(color: number): THREE.Material[] {
  let materials = chipMaterials.get(color);
  if (!materials) {
    // Ребро: чередование цвета и светлых вставок. Верх: кольцо со вставками и середина.
    const side = paintedTexture(128, 16, (ctx, w, h) => {
      ctx.fillStyle = hex(color);
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#f2ecdc';
      for (let x = 0; x < w; x += 32) ctx.fillRect(x, 0, 13, h);
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(0, 0, w, 2);
      ctx.fillRect(0, h - 2, w, 2);
    });
    const top = paintedTexture(128, 128, (ctx, w, h) => {
      const c = w / 2;
      ctx.fillStyle = hex(color);
      ctx.fillRect(0, 0, w, h);
      // Светлые вставки по краю.
      ctx.fillStyle = '#f2ecdc';
      for (let i = 0; i < 8; i++) {
        ctx.beginPath();
        ctx.moveTo(c, c);
        ctx.arc(c, c, c, (i * Math.PI) / 4 - 0.16, (i * Math.PI) / 4 + 0.16);
        ctx.fill();
      }
      ctx.fillStyle = hex(color);
      ctx.beginPath();
      ctx.arc(c, c, c * 0.72, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#f2ecdc';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(c, c, c * 0.56, 0, Math.PI * 2);
      ctx.stroke();
    });
    const sideMaterial = new THREE.MeshPhongMaterial({ map: side, shininess: 30, specular: 0x222222 });
    const topMaterial = new THREE.MeshPhongMaterial({ map: top, shininess: 30, specular: 0x222222 });
    materials = [sideMaterial, topMaterial, topMaterial];
    chipMaterials.set(color, materials);
  }
  return materials;
}

const chipGeometry = new THREE.CylinderGeometry(CHIP_RADIUS, CHIP_RADIUS, CHIP_HEIGHT, 24);

export function buildChip(color: number): THREE.Mesh {
  const chip = new THREE.Mesh(chipGeometry, chipMaterial(color));
  chip.castShadow = true;
  chip.receiveShadow = true;
  return chip;
}

export const CHIP_COLORS = [0x9a1c2b, 0x1c2f6a, 0x1a1a22, 0x1f6a4a];

/** Декоративные стопки фишек у каждого игрока. */
export function buildChipStacks(): THREE.Group {
  const group = new THREE.Group();
  const heights = [5, 3, 6, 4, 7, 2];
  SEATS.forEach((_, seat) => {
    for (let stack = 0; stack < 3; stack++) {
      const count = heights[(seat * 2 + stack) % heights.length];
      const base = seatPoint(seat, 2.15 + stack * 0.62 - (stack === 2 ? 0.9 : 0), 0, 3.95 - (stack === 2 ? 0.6 : 0));
      for (let i = 0; i < count; i++) {
        const chip = buildChip(CHIP_COLORS[(seat + stack) % CHIP_COLORS.length]);
        chip.position.set(base.x + ((i * 7) % 3) * 0.012, CHIP_HEIGHT / 2 + i * CHIP_HEIGHT, base.z + ((i * 5) % 3) * 0.012);
        chip.rotation.y = i * 0.7;
        group.add(chip);
      }
    }
  });
  return group;
}
