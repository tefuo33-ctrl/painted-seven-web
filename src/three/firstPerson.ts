// Предметы от первого лица: моя рука (рукав и кожа — моего персонажа) достаёт предмет снизу кадра и
// что-то с ним делает — подносит монокль к глазу, надевает очки, курит, пьёт или ставит предмет на стол.
//
// Рисуется отдельным проходом поверх сцены (stage.viewmodel): у него своя камера с тем же углом обзора,
// стоящая в начале координат. Поэтому координаты здесь — «от моих глаз» в единицах игры (x вправо, y вверх,
// −z вперёд), рука не режется о стол и карты, а пока предметов в руках нет, проход выключен и не стоит ничего.

import { type ItemSound, playItemSound } from '../ui/itemSounds';
import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Card, ItemId } from '../engine';
import { Card3D } from './card3d';
import { type ArmPair, type Skin, loadArms } from './character';
import { GUN, Revolver, recoil } from './gunshot';
import { dressItem } from './itemModels';
import type { Stage } from './stage';
import { METRE } from './table';

/** На каком расстоянии от глаз держим предмет (единицы игры). */
const DEPTH = 3;
/** Сколько метров предмета помещается в кадр по высоте и по ширине — меньшее решает (телефон — ширина). */
const FRAME_HEIGHT = 0.62;
const FRAME_WIDTH = 0.44;

/** Ключевая поза предмета: место в долях кадра (−1…1), размер, поворот (рад), расстояние (доля DEPTH). */
interface Key {
  t: number;
  x: number;
  y: number;
  size?: number;
  rx?: number;
  ry?: number;
  rz?: number;
  far?: number;
}
const FIELDS = ['x', 'y', 'size', 'rx', 'ry', 'rz', 'far'] as const;
type Pose = Record<(typeof FIELDS)[number], number>;
const DEFAULTS: Pose = { x: 0, y: 0, size: 1, rx: 0, ry: 0, rz: 0, far: 1 };

const smooth = (k: number): number => {
  const c = Math.min(1, Math.max(0, k));
  return c * c * c * (c * (6 * c - 15) + 10);
};

/** Поза на секунде `t` по ключам: между соседними — плавно, скорость на ключах гаснет. */
export function sampleKeys(keys: readonly Key[], t: number, out: Pose): Pose {
  let i = 0;
  while (i < keys.length - 1 && t >= keys[i + 1].t) i++;
  const a = keys[i];
  const b = keys[Math.min(i + 1, keys.length - 1)];
  const k = b.t > a.t ? smooth((t - a.t) / (b.t - a.t)) : 0;
  for (const field of FIELDS) {
    const from = a[field] ?? DEFAULTS[field];
    out[field] = from + ((b[field] ?? DEFAULTS[field]) - from) * k;
  }
  return out;
}

/** Одна рука с предметом: предмет — в точке хвата, рука приставлена к нему. */
interface Hold {
  holder: THREE.Group;
  arm: THREE.Object3D | null;
  keys: Key[];
}

interface Scene {
  age: number;
  duration: number;
  holds: Hold[];
  /** Что происходит по ходу (раз, в свой момент). */
  cues: { at: number; run: () => void }[];
  /** Каждый кадр: `t` — секунды сцены. */
  tick?: (t: number, delta: number) => void;
  end: () => void;
  dispose: () => void;
}

/** Рука с пистолетом: предплечье идёт от меня вперёд, ладонь — сбоку рукояти, пальцы — в кулак вокруг неё. */
const GUN_ARM = { down: [0.3, -0.75, 0.6], thumb: [0, 1, 0.5], palm: [0.055, -0.095, 0], scale: 1.6, bend: [1.5, 1.5, 1.5, 0.9], tips: [1.2, 1.2, 1.2, 0.6], rest: [-0.3, 0, 0.5] } as const;
function gripGun(arm: THREE.Object3D): () => void {
  const y = new THREE.Vector3().fromArray(GUN_ARM.down).normalize();
  const z = new THREE.Vector3().fromArray(GUN_ARM.thumb);
  const x = new THREE.Vector3().crossVectors(y, z).normalize();
  z.crossVectors(x, y);
  const holder = arm.children[0];
  const hand = arm.getObjectByName('M_hand_R');
  if (!holder || !hand) return () => {};
  const quat = holder.quaternion.clone();
  const position = holder.position.clone();
  const fingers = hand.children.filter((child) => /M_(finger|index|middle|ring|pinky|thumb)/.test(child.name)).map((joint) => ({ joint, rest: joint.quaternion.clone() }));
  const seconds: typeof fingers = [];
  holder.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  holder.position.set(0, 0, 0);
  for (const { joint } of fingers) {
    const n = Number(/finger(\d)/.exec(joint.name)?.[1] ?? 0);
    if (n) joint.rotation.set(0, 0, GUN_ARM.bend[n - 1]);
    else joint.rotation.fromArray(GUN_ARM.rest as unknown as [number, number, number]);
    const second = n ? joint.children.find((child) => /^M_finger\db/.test(child.name)) : undefined;
    if (second) {
      seconds.push({ joint: second, rest: second.quaternion.clone() });
      second.rotation.set(0, 0, GUN_ARM.tips[n - 1]);
    }
  }
  arm.updateMatrixWorld(true);
  holder.position.copy(arm.worldToLocal(hand.localToWorld(new THREE.Vector3().fromArray(GUN_ARM.palm)))).negate();
  return () => {
    holder.quaternion.copy(quat);
    holder.position.copy(position);
    for (const { joint, rest } of [...fingers, ...seconds]) joint.quaternion.copy(rest);
  };
}

/** Как рука держит предмет: точка хвата в осях модели предмета (м) и поворот предмета в руке. */
interface Carry {
  grip: [number, number, number];
  turn: [number, number, number];
}
/** Предметы, которые рука ставит на стол: взять за край, показать себе и отнести на место. */
const CARRY: Partial<Record<ItemId, Carry>> = {
  ITEM_ENVELOPE: { grip: [0.115, 0.015, 0.02], turn: [1.25, 0, 0] },
  ITEM_CHESS_KNIGHT: { grip: [0.075, 0.06, 0], turn: [0.15, -0.5, 0] },
  ITEM_CARD_PRESS: { grip: [0.14, 0.12, -0.12], turn: [0.25, -0.35, 0] },
  ITEM_BLINDFOLD: { grip: [0.06, 0, 0], turn: [0.2, -0.2, 0.1] },
  ITEM_WHISKEY: { grip: [0.06, 0.09, 0], turn: [0.1, -0.2, 0] },
};
/** Сколько рука поднимает предмет, показывает его и несёт к месту (с). */
const CARRY_SHOW = 0.95;
export const CARRY_SECONDS = 1.6;

/** Звук предмета на секунде `at` сцены. */
const sound = (at: number, name: ItemSound): { at: number; run: () => void } => ({ at, run: () => playItemSound(name) });

export class FirstPerson {
  /** Началось / закончилось: интерфейс на это время уходит в тень. */
  onActive: (active: boolean) => void = () => {};
  private arms: ArmPair | null = null;
  private armsKey = '';
  private current: Scene | null = null;
  private root = new THREE.Group();
  private pose: Pose = { ...DEFAULTS };
  private euler = new THREE.Euler();
  private temp = new THREE.Vector3();
  private quat = new THREE.Quaternion();
  private quat2 = new THREE.Quaternion();
  /** Навеселе после виски: сколько осталось и сколько всего (с). */
  private drunkLeft = 0;
  private drunkTotal = 1;

  constructor(private readonly stage: Stage) {
    const scene = stage.viewmodel.scene;
    scene.add(this.root);
    scene.add(new THREE.HemisphereLight(0xffe6cc, 0x7a4a3a, 2.1));
    const key = new THREE.DirectionalLight(0xffd2a0, 1.7);
    key.position.set(-2, 4, 3);
    scene.add(key);
    stage.viewmodel.active = false;
  }

  /** Можно ли показывать от первого лица: камера — у моих глаз и ничего другого в руках нет. */
  get ready(): boolean {
    return this.arms !== null && this.current === null && this.stage.director.mode === 'gameplay';
  }

  get busy(): boolean {
    return this.current !== null;
  }

  /** Подготовить руки моего персонажа (рукав и кожа — его цвета). Повтор с той же внешностью — ничего. */
  setSkin(skin: Skin, key: string): void {
    if (key === this.armsKey) return;
    this.armsKey = key;
    void loadArms(skin).then((arms) => {
      if (key !== this.armsKey) {
        arms?.dispose();
        return;
      }
      this.arms?.dispose();
      this.arms = arms;
    });
  }

  /** Единиц игры в метре предмета, чтобы он занимал задуманную долю кадра при любом экране. */
  private unit(): number {
    const camera = this.stage.camera;
    const halfHeight = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * DEPTH;
    return Math.min((2 * halfHeight) / FRAME_HEIGHT, (2 * halfHeight * camera.aspect) / FRAME_WIDTH);
  }

  private apply(hold: Hold, t: number): void {
    const camera = this.stage.camera;
    const p = sampleKeys(hold.keys, t, this.pose);
    const depth = DEPTH * p.far;
    const halfHeight = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * depth;
    // Живая рука чуть «дышит».
    const breath = Math.sin(t * 2.3) * 0.006;
    hold.holder.position.set(p.x * halfHeight * camera.aspect, (p.y + breath) * halfHeight, -depth);
    hold.holder.scale.setScalar(this.unit() * p.size);
    hold.holder.rotation.set(p.rx + breath, p.ry, p.rz + breath * 0.6);
  }

  /** Пустой держатель с рукой `side`, приставленной хватом к его началу координат. */
  private makeHold(side: 'L' | 'R' | null, keys: Key[]): Hold {
    const holder = new THREE.Group();
    const arm = side ? this.arms?.[side] ?? null : null;
    if (arm) holder.add(arm);
    this.root.add(holder);
    return { holder, arm, keys };
  }

  private start(scene: Omit<Scene, 'age' | 'end'>): Promise<void> {
    return new Promise((end) => {
      scene.cues.sort((a, b) => a.at - b.at);
      this.current = { ...scene, age: 0, end };
      for (const hold of scene.holds) if (hold.keys.length) this.apply(hold, 0);
      this.stage.viewmodel.active = true;
      this.onActive(true);
    });
  }

  private finish(): void {
    const scene = this.current;
    if (!scene) return;
    this.current = null;
    for (const hold of scene.holds) {
      hold.arm?.removeFromParent(); // рука общая — переживает сцену
      hold.holder.removeFromParent();
    }
    scene.dispose();
    this.stage.viewmodel.active = false;
    this.onActive(false);
    scene.end();
  }

  /** Убрать руки сейчас же (вышли из партии, началась раздача). */
  cancel(): void {
    this.finish();
    this.drunkLeft = 0;
  }

  // ---------- Сцены ----------

  /**
   * Монокль: рука подносит его к глазу, вокруг темнеет, в линзе проступает подсмотренная карта; потом рука
   * опускается.
   */
  monocle(gltf: GLTF, card: Card | null): Promise<void> {
    const model = gltf.scene.clone(true);
    dressItem(model, 'ITEM_MONOCLE', false);
    const hold = this.makeHold('R', [
      { t: 0, x: 0.55, y: -1.7, size: 0.8, rz: -0.5, rx: 0.5 },
      { t: 0.75, x: 0.3, y: -0.3, size: 1, rz: -0.12, rx: 0.15 },
      { t: 1.35, x: 0.42, y: 0.1, size: 1.95 },
      { t: 3.55, x: 0.42, y: 0.1, size: 2 },
      { t: 4.2, x: 0.6, y: -1.9, size: 1, rz: -0.5, rx: 0.4 },
    ]);
    // Держим за край у переносицы: хват — в начале координат, линза — левее.
    model.position.set(-0.075, 0.0, -0.01);
    hold.holder.add(model);
    // Затемнение вокруг линзы: большая тёмная плоскость с круглой дырой сразу за оправой.
    const hole = new THREE.Shape([new THREE.Vector2(-3, -3), new THREE.Vector2(3, -3), new THREE.Vector2(3, 3), new THREE.Vector2(-3, 3)]);
    hole.holes.push(new THREE.Path().absarc(0, 0, 0.058, 0, Math.PI * 2, true));
    const shade = new THREE.Mesh(new THREE.ShapeGeometry(hole, 20), new THREE.MeshBasicMaterial({ color: 0x0b0604, transparent: true, opacity: 0, depthWrite: false }));
    shade.position.set(0, 0, -0.03);
    shade.renderOrder = -1;
    model.add(shade);
    // Карта — в круге линзы, сразу перед стеклом: за ним она выглядела мутной.
    const shown = new Card3D();
    shown.setFace(card);
    shown.setLook('normal');
    shown.shadows = false;
    shown.mesh.position.set(0, 0, 0.013);
    shown.mesh.visible = false;
    if (card) model.add(shown.mesh);
    // Блик пробегает по стеклу, когда монокль у глаза.
    const glint = new THREE.Mesh(new THREE.PlaneGeometry(0.016, 0.1), new THREE.MeshBasicMaterial({ color: 0xfff6e0, transparent: true, opacity: 0, depthWrite: false }));
    glint.position.z = 0.02;
    glint.rotation.z = -0.5;
    glint.renderOrder = 5;
    model.add(glint);
    return this.start({
      duration: 4.2,
      holds: [hold],
      cues: [sound(0.25, 'chain'), sound(1.3, 'lens'), sound(3.7, 'chain')],
      tick: (t) => {
        const near = smooth((t - 1) / 0.4) * (1 - smooth((t - 3.5) / 0.3));
        (shade.material as THREE.MeshBasicMaterial).opacity = 0.72 * near;
        const appear = smooth((t - 1.45) / 0.35) * (1 - smooth((t - 3.45) / 0.2));
        shown.mesh.visible = card !== null && appear > 0.01;
        // Карта 1×1,5 единицы → 5×7,5 см: помещается в линзу радиусом 5 см.
        shown.mesh.scale.setScalar(0.052 * (0.6 + 0.4 * appear));
        const g = (t - 1.3) / 0.45;
        glint.position.x = -0.06 + 0.12 * g;
        (glint.material as THREE.MeshBasicMaterial).opacity = g > 0 && g < 1 ? 0.5 * Math.sin(g * Math.PI) : 0;
      },
      dispose: () => {
        shade.geometry.dispose();
        (shade.material as THREE.Material).dispose();
        glint.geometry.dispose();
        (glint.material as THREE.Material).dispose();
      },
    });
  }

  /** Розовые очки: обе руки подносят их к лицу, оправа проходит мимо глаз — дальше всё розовое. */
  glasses(gltf: GLTF, onWorn: () => void): Promise<void> {
    const model = gltf.scene.clone(true);
    dressItem(model, 'ITEM_PINK_GLASSES', false);
    // Смотрим с изнанки: дужки — ко мне.
    model.rotation.y = Math.PI;
    const keys: Key[] = [
      { t: 0, x: 0, y: -1.7, size: 0.85, rx: 0.9 },
      { t: 0.75, x: 0, y: -0.35, size: 0.95, rx: 0.35 },
      { t: 1.05, x: 0, y: -0.3, size: 0.97, rx: 0.3 },
      { t: 1.7, x: 0, y: 0.0, size: 1, far: 0.16 },
    ];
    const center = this.makeHold(null, keys);
    center.holder.add(model);
    // Руки держат оправу за петли; у лица отпускают и уходят вниз.
    const right = this.arms?.R ?? null;
    const left = this.arms?.L ?? null;
    const holdR = new THREE.Group();
    const holdL = new THREE.Group();
    holdR.position.set(0.165, 0, 0.01);
    holdL.position.set(-0.165, 0, 0.01);
    if (right) holdR.add(right);
    if (left) holdL.add(left);
    center.holder.add(holdR, holdL);
    return this.start({
      duration: 1.75,
      holds: [center, { holder: holdR, arm: right, keys: [] }, { holder: holdL, arm: left, keys: [] }],
      cues: [sound(0.7, 'temples'), sound(1.45, 'rosy'), { at: 1.5, run: onWorn }],
      dispose: () => {},
    });
  }

  /** Сигара: правая рука держит её, левая подносит зажигалку; затяжка, огонёк вспыхивает, выдох. */
  cigar(gltf: GLTF, onExhale: () => void): Promise<void> {
    const source = gltf.scene.clone(true);
    dressItem(source, 'ITEM_CIGAR', false);
    const body = source.getObjectByName('Cigar_Body');
    const lighter = source.getObjectByName('Cigar_Lighter_Body');
    const lid = source.getObjectByName('Cigar_Lighter_Lid');
    const flame = source.getObjectByName('Cigar_Lighter_Flame');
    source.getObjectByName('Cigar_Smoke')?.removeFromParent();
    // Свой материал огонька: разгорается только у этой сигары.
    let ember: THREE.MeshStandardMaterial | null = null;
    body?.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || (mesh.material as THREE.Material).name !== 'Cigar_EmberOrange') return;
      ember ??= (mesh.material as THREE.MeshStandardMaterial).clone();
      ember.emissiveIntensity = 0;
      mesh.material = ember;
    });
    const cigarHold = this.makeHold('R', [
      { t: 0, x: 0.5, y: -1.8, size: 1.1, rx: 0.4 },
      { t: 0.7, x: 0.24, y: -0.42, size: 1.25, ry: -0.2 },
      { t: 1.9, x: 0.24, y: -0.42, size: 1.25, ry: -0.2 },
      { t: 2.45, x: 0.1, y: -0.62, size: 1.75, rx: 0.1 },
      { t: 3.3, x: 0.1, y: -0.62, size: 1.8, rx: 0.12 },
      { t: 3.9, x: 0.42, y: -0.7, size: 1.2, ry: -0.25 },
      { t: 4.9, x: 0.42, y: -0.72, size: 1.2, ry: -0.25 },
      { t: 5.5, x: 0.6, y: -2, size: 1.1, rx: 0.3 },
    ]);
    if (body) {
      body.removeFromParent();
      // Огонёк — от меня и чуть влево-вверх, мундштук — ко мне.
      body.position.set(0, 0, 0);
      body.rotation.set(0, Math.PI / 2 + 0.35, 0.12, 'YXZ');
      cigarHold.holder.add(body);
    }
    const lighterHold = this.makeHold('L', [
      { t: 0, x: -0.7, y: -1.9, size: 1 },
      { t: 0.75, x: -0.6, y: -1.6, size: 1 },
      { t: 1.2, x: 0.05, y: -0.4, size: 1.05, rz: -0.12 },
      { t: 1.85, x: 0.05, y: -0.38, size: 1.05, rz: -0.12 },
      { t: 2.35, x: -0.8, y: -1.9, size: 1 },
    ]);
    if (lighter) {
      lighter.removeFromParent();
      lighter.position.set(0.0, -0.07, 0.0);
      lighterHold.holder.add(lighter);
      if (lid) lid.rotation.x = -1.9;
    }
    return this.start({
      duration: 5.5,
      holds: [cigarHold, lighterHold],
      cues: [sound(0.35, 'cigar-take'), sound(0.95, 'lighter-open'), sound(1.15, 'flint'), sound(2.02, 'lighter-close'), sound(2.5, 'inhale'), { at: 3.75, run: onExhale }],
      tick: (t) => {
        const burning = t > 1.15 && t < 2;
        if (flame) {
          flame.visible = burning;
          flame.scale.setScalar(burning ? 1.25 + 0.25 * Math.sin(t * 38) : 0.001);
        }
        if (ember) {
          const lit = smooth((t - 1.4) / 0.3) * 0.7;
          const drag = smooth((t - 2.5) / 0.3) * (1 - smooth((t - 3.2) / 0.4));
          ember.emissiveIntensity = lit + drag * 2.4;
        }
      },
      dispose: () => ember?.dispose(),
    });
  }

  /** Насколько точка `point` (мир) левее середины взгляда (рад) — не больше, чем рука повернёт пистолет. */
  yawTo(point: THREE.Vector3): number {
    this.stage.camera.updateMatrixWorld();
    const at = this.temp.copy(point).applyMatrix4(this.stage.camera.matrixWorldInverse);
    return THREE.MathUtils.clamp(Math.atan2(-at.x, -at.z), -0.85, 0.85);
  }

  /** Выстрел: рука поднимает револьвер и целится в соперника (`yaw` — влево от взгляда, рад); отдача, рука опускается. */
  shoot(gltf: GLTF, yaw: number, onFire: () => void): Promise<void> {
    const model = gltf.scene.clone(true);
    dressItem(model, 'ITEM_PISTOL', false);
    const gun = new Revolver(model);
    // Пистолет справа от взгляда, поэтому ствол довёрнут влево — к цели (и виден сбоку, а не в затылок).
    const x = THREE.MathUtils.clamp(0.38 - yaw * 0.45, 0.05, 0.5);
    const turned = yaw + 0.42 + (yaw < 0 ? 0.28 : -0.12) * yaw;
    const hold = this.makeHold('R', [
      { t: 0, x: 0.5, y: -1.9, size: 1.25, rx: -0.5 },
      { t: GUN.take, x: 0.4, y: -1.2, size: 1.25, rx: -0.3 },
      { t: GUN.aim, x, y: -0.3, size: 1.15 },
      { t: GUN.lower, x, y: -0.3, size: 1.15 },
      { t: GUN.end, x: 0.5, y: -1.9, size: 1.2, rx: -0.4 },
    ]);
    // Держим за рукоять; ствол (+x модели) — вперёд, от меня.
    const kick = new THREE.Group();
    const turn = new THREE.Group();
    turn.rotation.y = Math.PI / 2;
    model.scale.setScalar(GUN_ARM.scale);
    model.position.copy(gun.grip).multiplyScalar(-GUN_ARM.scale);
    turn.add(model);
    kick.add(turn);
    const letGo = hold.arm ? gripGun(hold.arm) : () => {};
    if (hold.arm) kick.add(hold.arm);
    hold.holder.add(kick);
    return this.start({
      duration: GUN.end,
      holds: [hold],
      cues: [sound(GUN.cock, 'gun-cock'), sound(GUN.fire, 'shot'), { at: GUN.fire, run: onFire }],
      tick: (t) => {
        gun.pose(t);
        kick.rotation.set(recoil(t), turned, 0, 'YXZ');
        kick.position.z = recoil(t) * 0.09;
      },
      dispose: () => {
        letGo();
        gun.dispose();
      },
    });
  }

  /** Выпить: рука подносит бокал ко рту, запрокидывает и опускает; дальше — навеселе `seconds` секунд. */
  drink(gltf: GLTF, seconds: number): Promise<void> {
    const source = gltf.scene.clone(true);
    dressItem(source, 'ITEM_WHISKEY', false);
    const glass = source.getObjectByName('Whiskey_Glass_Right');
    const liquid = source.getObjectByName('Whiskey_Liquid_Right');
    const hold = this.makeHold('R', [
      { t: 0, x: 0.5, y: -1.8, size: 1.2 },
      { t: 0.65, x: 0.26, y: -0.45, size: 1.5 },
      { t: 1.0, x: 0.2, y: -0.42, size: 1.55, rx: 0.1 },
      { t: 1.5, x: 0.1, y: -0.45, size: 2.3, rx: 0.95 },
      { t: 2.2, x: 0.1, y: -0.38, size: 2.4, rx: 1.35 },
      { t: 2.65, x: 0.3, y: -0.55, size: 1.5, rx: 0.1 },
      { t: 3.2, x: 0.6, y: -1.9, size: 1.2 },
    ]);
    if (glass) {
      glass.removeFromParent();
      glass.position.set(-0.045, -0.05, 0);
      hold.holder.add(glass);
    }
    if (liquid) {
      liquid.visible = true;
      liquid.scale.set(1, 1, 1);
    }
    return this.start({
      duration: 3.2,
      holds: [hold],
      cues: [sound(1.45, 'gulp'), { at: 2.3, run: () => this.drunk(seconds) }],
      tick: (t) => {
        if (!liquid) return;
        const level = 1 - smooth((t - 1.5) / 0.8);
        liquid.visible = level > 0.04;
        liquid.scale.y = Math.max(0.04, level);
      },
      dispose: () => {},
    });
  }

  /**
   * Достать предмет и поставить на стол: рука показывает его и несёт к точке `spot` (мир), где предмет
   * стоял бы повёрнутым на `turn`. Последний кадр совпадает с настоящим предметом на столе — подмена
   * не видна. `prepare` — поза частей модели, в которой он лежит в руке (повязка сложена, а не вытянута).
   */
  carry(item: ItemId, gltf: GLTF, spot: THREE.Vector3, turn: THREE.Quaternion, prepare?: (model: THREE.Object3D) => void): Promise<void> {
    const model = gltf.scene.clone(true);
    dressItem(model, item, false);
    prepare?.(model);
    const spec = CARRY[item] ?? { grip: [0, 0, 0], turn: [0, 0, 0] };
    const inHand = new THREE.Quaternion().setFromEuler(this.euler.set(spec.turn[0], spec.turn[1], spec.turn[2]));
    const grip = new THREE.Vector3().fromArray(spec.grip);
    const big = item === 'ITEM_CARD_PRESS' || item === 'ITEM_WHISKEY';
    const size = big ? 0.8 : 1.05;
    const show: Key[] = [
      { t: 0, x: 0.55, y: -1.9, size: size * 0.9, rx: 0.3 },
      { t: 0.55, x: 0.34, y: -0.42, size },
      { t: CARRY_SHOW, x: 0.32, y: -0.36, size: size * 1.03 },
    ];
    // Предмет — отдельным держателем: рука, отпустив его, уходит вниз.
    const arm = this.makeHold('R', [...show, { t: CARRY_SHOW + 0.3, x: 0.2, y: -0.2, size: size * 0.85 }, { t: CARRY_SECONDS, x: 0.55, y: -1.9, size: size * 0.8 }]);
    const thing = this.makeHold(null, show);
    thing.holder.add(model);
    const offset = grip.clone().applyQuaternion(inHand).negate();
    const fromPos = new THREE.Vector3();
    const fromQuat = new THREE.Quaternion();
    const toPos = new THREE.Vector3();
    const toQuat = new THREE.Quaternion();
    let fromScale = 0;
    return this.start({
      duration: CARRY_SECONDS,
      holds: [arm, thing],
      cues: [],
      tick: (t) => {
        const h = thing.holder;
        if (t < CARRY_SHOW || fromScale === 0) {
          model.position.copy(offset);
          model.quaternion.copy(inHand);
          // Отсюда предмет полетит к столу: та же поза, но уже без руки.
          h.updateMatrix();
          fromPos.copy(offset).applyMatrix4(h.matrix);
          fromQuat.copy(h.quaternion).multiply(inHand);
          fromScale = h.scale.x;
          return;
        }
        model.position.set(0, 0, 0);
        model.quaternion.identity();
        // Куда: место на столе в координатах моих глаз (камера могла повернуться — считаем каждый кадр).
        const camera = this.stage.camera;
        toPos.copy(spot).applyMatrix4(camera.matrixWorldInverse);
        this.quat.copy(camera.quaternion).invert();
        toQuat.copy(this.quat).multiply(turn);
        const k = smooth((t - CARRY_SHOW) / (CARRY_SECONDS - CARRY_SHOW));
        // Дуга вверх — в мире (вверх от стола), а не вверх экрана.
        this.temp.set(0, Math.sin(k * Math.PI) * 0.7, 0).applyQuaternion(this.quat);
        h.position.lerpVectors(fromPos, toPos, k).add(this.temp);
        h.quaternion.slerpQuaternions(fromQuat, toQuat, k);
        h.scale.setScalar(fromScale + (METRE - fromScale) * k);
      },
      dispose: () => {},
    });
  }

  /** Откуда я выдыхаю (мир): чуть ниже глаз и впереди, `forward` — куда смотрю. */
  eyes(mouth: THREE.Vector3, forward: THREE.Vector3): void {
    const camera = this.stage.camera;
    camera.getWorldDirection(forward);
    mouth.copy(camera.position).addScaledVector(forward, 2.4);
    mouth.y -= 0.9;
  }

  /** Навеселе: мир мягко покачивается (наклон головы) и сам приходит в норму. */
  drunk(seconds: number): void {
    this.drunkTotal = Math.max(seconds, this.drunkLeft);
    this.drunkLeft = this.drunkTotal;
  }

  /** До отрисовки, после обычной камеры: покачать голову, если навеселе. */
  sway(camera: THREE.PerspectiveCamera, time: number, delta: number): void {
    if (this.drunkLeft <= 0) return;
    this.drunkLeft = Math.max(0, this.drunkLeft - delta);
    const k = smooth(Math.min(1, (this.drunkTotal - this.drunkLeft) / 1.5, this.drunkLeft / 3));
    this.euler.set(Math.sin(time * 0.9) * 0.012 * k, Math.sin(time * 0.63 + 1) * 0.018 * k, Math.sin(time * 1.15) * 0.038 * k);
    camera.quaternion.multiply(this.quat2.setFromEuler(this.euler));
    camera.updateMatrixWorld();
  }

  update(delta: number): void {
    const scene = this.current;
    if (!scene) return;
    // Камера ушла наверх (или началась раздача) — руки убираем сразу.
    if (this.stage.director.mode !== 'gameplay') {
      this.finish();
      return;
    }
    scene.age += delta;
    for (const hold of scene.holds) if (hold.keys.length) this.apply(hold, scene.age);
    scene.tick?.(scene.age, delta);
    while (scene.cues.length && scene.age >= scene.cues[0].at) scene.cues.shift()!.run();
    if (scene.age >= scene.duration) this.finish();
  }
}
