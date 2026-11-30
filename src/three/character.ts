// Персонаж за столом: один и тот же для всех игроков и ботов — кубическая модель
// public/models/characters/male_base.glb (метры, рост ≈ 1.75 м, смотрит на +Z; описание частей и вещей —
// male_base.json рядом). Части тела — «пустышки»-шарниры M_pelvis, M_torso, M_head, M_thigh_R … :
// чтобы посадить персонажа, бёдра поворачиваются вперёд, голени — вниз. Лицо — один из наборов
// деталей M_face_<эмоция>__head: переключаем их, и персонаж улыбается, хмурится, удивляется.

import * as THREE from 'three';
import { createLoader } from './loader';
import { METRE } from './table';

export * from '../shared/skin';
import type { Skin } from '../shared/skin';

const BASE = `${import.meta.env.BASE_URL}models/characters/male_base`;

/** Высота бёдер над полом, когда персонаж сидит (м): на сиденье стула с небольшим утоплением. */
const HIP_HEIGHT = 0.5;
/** Высота шарнира бёдер у стоящего персонажа (м). */
const STANDING_HIP = 0.56;
/** Персонаж чуть меньше натуральной величины: за столом шириной 2.2 м четверо в полный рост тесны. */
const SCALE = 0.85;

interface Template {
  scene: THREE.Object3D;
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
        return { scene: gltf.scene };
      })
      .catch((error) => {
        console.warn('Персонаж не загрузился — за столом никого не будет', error);
        return null;
      });
  }
  return template;
}

/** Выражения лица: у модели для каждого есть набор деталей лица (M_face_<имя>__head). */
export type Emotion = 'neutral' | 'smile' | 'laugh' | 'angry' | 'sad' | 'surprised' | 'smirk' | 'unimpressed';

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
 * Основная поза: обе кисти сведены перед грудью по центру и держат веер карт (подобрано так, чтобы кисти
 * оказались в точках x = ±0.08, y = 0.92, z = 0.30 м от центра тела). Позы, где руки заняты чем-то другим,
 * переопределяют нужные суставы.
 */
const HOLD: Pose = {
  M_upperarm_L: [-0.65, 0.1, -0.7],
  M_forearm_L: [-0.7, 0, 0],
  M_upperarm_R: [-0.5, -0.3, 0.8],
  M_forearm_R: [0.6, 0, 0],
};

const EMOTIONS: Emotion[] = ['neutral', 'smile', 'laugh', 'angry', 'sad', 'surprised', 'smirk', 'unimpressed'];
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
  private microLeft = 3 + Math.random() * 6;
  /** 1 — обе руки держат карты по центру, 0 — левая занята (подбородок, радость…): веер идёт за правой. */
  private holdWeight = 1;
  private anchorTemp = new THREE.Vector3();

  /** `skin` больше не влияет на внешность: персонаж один на всех (параметр оставлен для совместимости). */
  constructor(_skin?: Skin, seated = true) {
    this.root.scale.setScalar(METRE * SCALE);
    // Модель смотрит на +Z, а за столом «вперёд» — это -Z.
    this.root.rotation.y = Math.PI;
    this.root.position.y = seated ? (HIP_HEIGHT - STANDING_HIP * SCALE) * METRE : 0;
    this.group.add(this.root);
    // Веер — перед грудью, у кистей (в метрах модели).
    this.handAnchor.position.set(-0.12, 0.8, 0.34);
    this.root.add(this.handAnchor);
    void loadTemplate().then((loaded) => {
      if (!loaded) return;
      const model = loaded.scene.clone(true);
      this.root.add(model);
      model.traverse((object) => {
        if (object.name.startsWith('M_') && !(object as THREE.Mesh).isMesh) this.joints.set(object.name, object);
        for (const emotion of EMOTIONS) if (object.name === `M_face_${emotion}__head`) this.faces.set(emotion, object);
      });
      if (seated) {
        this.joint('M_thigh_L').rotation.x = -1.3;
        this.joint('M_thigh_R').rotation.x = -1.3;
        this.joint('M_shin_L').rotation.x = 1.22;
        this.joint('M_shin_R').rotation.x = 1.22;
      }
      // Исходная поза каждого шарнира: от неё отсчитываются все движения.
      for (const [name, joint] of this.joints) this.rest.set(name, joint.rotation.clone());
      this.torsoY = this.joint('M_torso').position.y;
      this.applyFace('neutral');
    });
  }

  /** Внешность больше не меняется (гардероба нет): метод оставлен, чтобы не ломать вызовы. */
  setSkin(_skin: Skin): void {}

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
        this.microLeft = 6 + Math.random() * 10;
        const pool: Emotion[] = ['smile', 'smirk', 'unimpressed', 'surprised', 'smile'];
        this.emote(pool[Math.floor(Math.random() * pool.length)], 1.1 + Math.random() * 0.9, 'idle');
      }
    }
    if (face !== this.shown) this.applyFace(face);

    // Суставы плавно приходят к позе (бёдра, голени и таз — «как сидит»).
    const pose = POSES[mood];
    for (const [name, joint] of this.joints) {
      const rest = this.rest.get(name);
      if (!rest) continue;
      if (name.startsWith('M_thigh') || name.startsWith('M_shin') || name === 'M_pelvis' || name.startsWith('M_finger') || name === 'M_head') continue;
      const target = pose[name] ?? HOLD[name] ?? [0, 0, 0];
      joint.rotation.x += (rest.x + target[0] - joint.rotation.x) * k;
      joint.rotation.y += (rest.y + target[1] - joint.rotation.y) * k;
      joint.rotation.z += (rest.z + target[2] - joint.rotation.z) * k;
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
    head.rotation.x += (headRest.x + headPose[0] + nod - head.rotation.x) * k;
    head.rotation.z += (headRest.z + headPose[2] + Math.sin(t * 0.43) * 0.02 - head.rotation.z) * k;

    // Рука с картами: бросок. Пальцы левой руки постукивают, когда он думает.
    this.throwTime = Math.min(1, this.throwTime + delta / 0.45);
    this.joint('M_upperarm_R').rotation.x -= Math.sin(this.throwTime * Math.PI) * 0.55 * k;
    const tap = mood === 'think' ? 1 : 0.15;
    FINGERS.forEach((name, i) => {
      const finger = this.joint(`M_${name}_L`);
      const base = this.rest.get(`M_${name}_L`)?.x ?? 0;
      finger.rotation.x = base + Math.max(0, Math.sin(t * 7 + i * 1.3)) * 0.35 * tap;
    });
    // Веер карт — там, где кисти: по центру между ними, пока обе руки держат карты, иначе — у правой.
    this.holdWeight += ((mood === 'idle' || mood === 'proud' ? 1 : 0.15) - this.holdWeight) * k;
    this.root.updateMatrixWorld(true);
    const right = this.root.worldToLocal(this.joint('M_hand_R').getWorldPosition(this.anchorTemp)).clone();
    const left = this.root.worldToLocal(this.joint('M_hand_L').getWorldPosition(this.anchorTemp)).clone();
    const centre = right.clone().lerp(left, 0.5 * this.holdWeight);
    this.handAnchor.position.set(centre.x, centre.y + 0.01, centre.z + 0.02);
    // Правая кисть с картами слегка «играет» веером.
    this.joint('M_hand_R').rotation.z = (this.rest.get('M_hand_R')?.z ?? 0) + Math.sin(t * 0.9) * 0.05;
  }
}
