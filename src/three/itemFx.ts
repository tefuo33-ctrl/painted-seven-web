// Анимации предметов на столе (модели из 3D-сессии: public/models/items/<id>.glb, кубики 0,5 см в настоящую
// величину, Actions по ТЗ). Что и когда случилось, решает партия (события предметов в TableState);
// здесь — только показ: предмет появляется у нужного места, играет свою анимацию и исчезает.
// Конверт остаётся закрытым на столе, пока заказ скрыт, и открывается, когда заказ раскрыт.

import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ItemId } from '../engine';
import type { HeadFits } from './character';
import { createLoader } from './loader';
import { loadTemplate as loadGoldBar } from './goldBars';
import { FELT_RADIUS, METRE, seatPoint } from './table';
import { CigarSmoke } from './cigarSmoke';
import { MouthSmoke } from './mouthSmoke';

/**
 * Персонажи за столом — для предметов, которые они берут в руки (сигара) или пьют (виски). Задаёт стол
 * (TableView.itemActors), без него предметы играются сами по себе, как раньше.
 */
export interface ItemActors {
  /** Рука персонажа, свободная от карт; null — на месте никого. */
  freeSide(seat: number): 'L' | 'R' | null;
  /** Рука тянется к точке (мир) — каждый кадр, пока держит предмет; null — вернуть руку в позу. */
  reach(seat: number, side: 'L' | 'R', target: THREE.Vector3 | null): void;
  /** Середина рта и куда смотрит лицо (мир); false — модели нет. */
  mouth(seat: number, mouth: THREE.Vector3, forward: THREE.Vector3): boolean;
  /** Затягивается: глаза прикрыты. */
  inhale(seat: number, on: boolean): void;
  /** Выпил: навеселе на `seconds` секунд. */
  drunk(seat: number, seconds: number): void;
  /** Надеть предмет на голову персонажа (розовые очки); null — снять. false — персонажа нет. */
  wearOnHead(seat: number, object: THREE.Object3D | null, fits: HeadFits | null): boolean;
}

/** Событие для показа: кто применил (место за столом), на кого, где 7♠ (конь — только применившему). */
export interface ItemShow {
  seq: number;
  item: ItemId;
  seat: number;
  targetSeat?: number;
  /** Шахматный конь: место владельца 7♠ (только у применившего); null — ни у кого или неизвестно. */
  ownerSeat?: number | null;
}

const FILES: Record<ItemId, string> = {
  ITEM_BLINDFOLD: 'blindfold',
  ITEM_ENVELOPE: 'envelope',
  ITEM_WHISKEY: 'whiskey',
  ITEM_CIGAR: 'cigar',
  ITEM_MONOCLE: 'monocle',
  ITEM_CHESS_KNIGHT: 'chess_knight',
  ITEM_PINK_GLASSES: 'pink_glasses',
  ITEM_CARD_PRESS: 'card_press',
};

/** Какая анимация играется при применении. */
const USE_ACTION: Record<ItemId, string> = {
  ITEM_BLINDFOLD: 'Blindfold_Use',
  ITEM_ENVELOPE: 'Envelope_Open',
  ITEM_WHISKEY: 'Whiskey_Pour',
  ITEM_CIGAR: 'Cigar_PickUp',
  ITEM_MONOCLE: 'Monocle_Inspect',
  ITEM_CHESS_KNIGHT: 'ChessKnight_Jump',
  ITEM_PINK_GLASSES: 'PinkGlasses_Inspect',
  ITEM_CARD_PRESS: 'CardPress_Activate',
};

/**
 * Предметы, у которых применение — несколько анимаций подряд (каждая двигает свои части, поэтому
 * прошлые остаются в последнем кадре: пробка лежит на столе, пока наливают и чокаются).
 */
const USE_SEQUENCE: Partial<Record<ItemId, string[]>> = {
  ITEM_WHISKEY: ['Whiskey_Uncork', 'Whiskey_Pour', 'Whiskey_Toast'],
  ITEM_CIGAR: ['Cigar_PickUp', 'Cigar_Light', 'Cigar_Puff', 'Cigar_PutDown'],
};

/** Сигара: огонёк не светится, пока не зажгли; зажигалка касается его на этой секунде Cigar_Light. */
const CIGAR_LIT_AT = 1.5;
/** Сигара: на этой секунде Cigar_Puff огонёк вспыхивает при затяжке — выходит группа дыма. */
const CIGAR_PUFF_AT = 1.1;
/**
 * Сигара в руке персонажа: за время Cigar_Puff (≈3 с) рука подносит её ко рту, он затягивается
 * (огонёк вспыхивает на CIGAR_PUFF_AT), опускает руку к груди и выдыхает дым изо рта, потом
 * возвращает сигару туда, откуда её положат (Cigar_PutDown). Секунды от начала Cigar_Puff.
 */
const PUFF_RAISE = 0.7;
const PUFF_LOWER = 1.5;
const PUFF_CHEST = 2.1;
const PUFF_BACK = 2.9;
const PUFF_INHALE = [0.55, 1.5] as const;
const PUFF_EXHALE = 1.6;
/** Сигару, которую возьмёт персонаж, кладём ближе к его руке: у края сукна, сбоку от свободной руки. */
const CIGAR_REACH_SPOT = 0.93;
const CIGAR_REACH_SIDE = 1.3;
/** Навеселе после виски (с). */
const DRUNK_SECONDS = 11;

/**
 * Во сколько раз предмет крупнее настоящего. Модели и так крупные (конь 32 см, виски 41 см) и читаются
 * с обычной камеры; у своего места предмет ближе к камере и кажется больше.
 */
const ITEM_SCALE = 1;
/** Где предмет стоит: на сукне между игроком и центром (доля радиуса сукна от центра). */
const SPOT = 0.42;
/** Появление и исчезание (с). */
const FADE = 0.3;
/** Сколько предмет стоит после конца анимации (с). */
const HOLD = 0.8;
/** Розовые очки на голове соперника: взять → надеть → осмотреться, потом ещё столько секунд в очках. */
const GLASSES_SEQUENCE = ['PinkGlasses_PickUp', 'PinkGlasses_Wear', 'PinkGlasses_Inspect'];
const GLASSES_WORN = 2.5;
/** Конверт: сколько слитков кладут внутрь, с каким промежутком и за сколько каждый опускается (с). */
const ENVELOPE_BARS = 3;
const BAR_STAGGER = 0.3;
const BAR_DROP = 0.45;
/** Слиток в конверте — той же величины, что на столе (9,3 см); модель конверта в метрах. */
const BAR_IN_ENVELOPE = 1.2;

interface Live {
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  /** Секунд до конца показа (Infinity — пока не скажут убрать). */
  left: number;
  age: number;
  leaving: number;
  /** Анимации, которые ещё ждут своей очереди: когда начать (с от начала показа). */
  queue?: { at: number; run: () => void }[];
  /** Материалы только этой копии (освободить, когда предмет уйдёт). */
  owned?: THREE.Material[];
  /** Что сделать, когда показ закончился (снять очки с головы). */
  onEnd?: () => void;
  /** Конверт: слитки, которые падают внутрь, и когда закрывать клапан (с от начала показа). */
  bars?: THREE.Mesh[];
  barsFrom?: number;
  closeAt?: number;
  closeClip?: THREE.AnimationClip | null;
  /** Сигара: дым из огонька. */
  smoke?: CigarSmoke;
  /** Сигара в руке персонажа: место, рука, части модели, когда началась затяжка. */
  hand?: { seat: number; side: 'L' | 'R'; body: THREE.Object3D; grip: THREE.Object3D; puffAt: number; exhaled: boolean };
  /** Конь: куда перебраться к концу прыжков. */
  from?: THREE.Vector3;
  to?: THREE.Vector3;
  travel?: number;
}

/** Общий матовый материал на каждый материал модели (цвет — в вершинах). */
const MATERIALS = new Map<string, THREE.Material>();
/** Предметы и так тёмные — их не затемняем (конь почти чёрный, затемнённый терялся на сукне). */
const NO_DARKEN = new Set<ItemId>(['ITEM_CHESS_KNIGHT']);
function itemMaterial(source: THREE.Material, item: ItemId): THREE.Material {
  let material = MATERIALS.get(source.uuid);
  if (!material) {
    const standard = source.clone() as THREE.MeshStandardMaterial;
    if (standard.isMeshStandardMaterial) {
      // Стекло и жидкость (прозрачные) не затемняем — иначе мутнеют; блик лампы приглушён меньше.
      standard.roughness = Math.max(standard.roughness, standard.transparent ? 0.6 : 0.85);
      standard.metalness = 0;
      if (!NO_DARKEN.has(item) && !standard.transparent) standard.color.multiplyScalar(0.8);
      // Стекло не пишет глубину: стенки бокала не закрывают друг друга и жидкость внутри.
      if (standard.transparent && /glass|crystal|transparentpink/i.test(source.name)) standard.depthWrite = false;
      // Хрусталь бокалов прозрачнее: при 0,38 бокал был молочным и виски внутри не было видно.
      if (/crystal/i.test(source.name)) standard.opacity = Math.min(standard.opacity, 0.22);
    }
    material = standard;
    MATERIALS.set(source.uuid, material);
  }
  return material;
}

/** Свой материал огонька сигары у этой копии модели (общий светился бы у всех сразу). */
function emberMaterial(model: THREE.Object3D): THREE.MeshStandardMaterial | null {
  let found: THREE.MeshStandardMaterial | null = null;
  model.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || (mesh.material as THREE.Material).name !== 'Cigar_EmberOrange') return;
    found ??= (mesh.material as THREE.MeshStandardMaterial).clone();
    mesh.material = found;
  });
  return found;
}

// Временные объекты для сигары в руке (каждый кадр ничего не создаём).
const MOUTH = new THREE.Vector3();
const FACE = new THREE.Vector3();
const SIDE = new THREE.Vector3();
const AIM = new THREE.Vector3();
const AT = new THREE.Vector3();
const CHEST = new THREE.Vector3();
const TEMP = new THREE.Vector3();
const GRIP = new THREE.Vector3();
const TURN = new THREE.Quaternion();
const PARENT = new THREE.Quaternion();
const AXIS_X = new THREE.Vector3(1, 0, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const smooth = (k: number): number => {
  const x = Math.min(1, Math.max(0, k));
  return x * x * (3 - 2 * x);
};

export class ItemFx {
  readonly group = new THREE.Group();
  /** Персонажи за столом (задаёт стол); null — предметы без персонажей. */
  actors: ItemActors | null = null;
  /** Дым изо рта после затяжки (один пул на стол). */
  private mouthSmoke = new MouthSmoke();

  constructor() {
    this.group.add(this.mouthSmoke.group);
  }
  private models = new Map<ItemId, Promise<GLTF | null>>();
  private live: Live[] = [];
  /** Закрытые конверты на столе: место → показ. */
  private envelopes = new Map<number, Live>();

  private load(item: ItemId): Promise<GLTF | null> {
    let model = this.models.get(item);
    if (!model) {
      model = createLoader()
        .loadAsync(`${import.meta.env.BASE_URL}models/items/${FILES[item]}.glb`)
        .catch((error) => {
          console.warn(`Модель предмета ${item} не загрузилась`, error);
          return null;
        });
      this.models.set(item, model);
    }
    return model;
  }

  /** Точка на сукне у места `seat` (между игроком и центром). */
  private spotFor(seat: number): THREE.Vector3 {
    return seatPoint(seat, 0, 0, FELT_RADIUS * SPOT);
  }

  /** Показать применение предмета. */
  /** Посадка розовых очков на голову каждой модели персонажа (из 3D-сессии). */
  private glassesFits: Promise<HeadFits | null> | null = null;

  private loadGlassesFits(): Promise<HeadFits | null> {
    this.glassesFits ??= fetch(`${import.meta.env.BASE_URL}models/items/pink_glasses_fit.json`)
      .then((response) => (response.ok ? (response.json() as Promise<HeadFits>) : null))
      .catch(() => null);
    return this.glassesFits;
  }

  /**
   * Розовые очки на голове соперника: модель в пустышке на M_head, анимации — относительно надетых очков.
   * false — не вышло (персонажа или посадки нет): тогда очки показываются на столе, как раньше.
   */
  private async wearGlasses(show: ItemShow, gltf: GLTF): Promise<boolean> {
    const fits = await this.loadGlassesFits();
    const actors = this.actors;
    if (!fits || !actors) return false;
    const glasses = gltf.scene.getObjectByName('PinkGlasses_Root')?.clone(true);
    if (!glasses) return false;
    glasses.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = false;
      mesh.material = itemMaterial(mesh.material as THREE.Material, show.item);
      if ((mesh.material as THREE.Material).transparent) mesh.renderOrder = 2;
    });
    if (!actors.wearOnHead(show.seat, glasses, fits)) return false;
    const mixer = new THREE.AnimationMixer(glasses);
    const queue: { at: number; run: () => void }[] = [];
    let duration = 0;
    for (const name of GLASSES_SEQUENCE) {
      const clip = THREE.AnimationClip.findByName(gltf.animations, name);
      if (!clip) continue;
      const action = mixer.clipAction(clip);
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
      // Клипы двигают одни и те же части — каждый сменяет прошлый.
      const start = (): void => {
        mixer.stopAllAction();
        action.play();
      };
      if (duration === 0) start();
      else queue.push({ at: duration, run: start });
      duration += clip.duration;
    }
    this.live.push({
      root: new THREE.Group(), // на столе ничего нет: очки на голове
      mixer,
      left: duration + GLASSES_WORN,
      age: 0,
      leaving: 0,
      queue,
      onEnd: () => actors.wearOnHead(show.seat, null, null),
    });
    return true;
  }

  play(show: ItemShow): void {
    void this.load(show.item).then(async (gltf) => {
      if (!gltf) return;
      if (show.item === 'ITEM_PINK_GLASSES') {
        // Мой персонаж не виден (вид из-за стола): у меня — розовый оттенок экрана и цифры козырей.
        if (show.seat === 0) return;
        if (await this.wearGlasses(show, gltf)) return;
      }
      const at = (show.item === 'ITEM_BLINDFOLD' || show.item === 'ITEM_CARD_PRESS') && show.targetSeat !== undefined ? show.targetSeat : show.seat;
      let position = this.spotFor(at);
      // Виски — между двумя игроками.
      if (show.item === 'ITEM_WHISKEY' && show.targetSeat !== undefined) position = position.lerp(this.spotFor(show.targetSeat), 0.5);
      // Сигара, которую возьмёт персонаж, — у края сукна со стороны его свободной руки (иначе не дотянуться).
      const handSide = show.item === 'ITEM_CIGAR' ? this.actors?.freeSide(show.seat) ?? null : null;
      if (handSide) position = seatPoint(show.seat, handSide === 'R' ? CIGAR_REACH_SIDE : -CIGAR_REACH_SIDE, 0, FELT_RADIUS * CIGAR_REACH_SPOT);
      const root = new THREE.Group();
      const model = gltf.scene.clone(true);
      model.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = true;
        mesh.receiveShadow = false;
        // Матово и чуть темнее: светлые кубики (стекло, золото, ткань) под лампой над столом
        // засвечивались в слепящее пятно.
        mesh.material = itemMaterial(mesh.material as THREE.Material, show.item);
        // Прозрачные: сначала жидкость, потом стекло вокруг неё.
        if ((mesh.material as THREE.Material).transparent) mesh.renderOrder = /liquid|stream/i.test((mesh.material as THREE.Material).name) ? 1 : 2;
      });
      root.add(model);
      root.position.copy(position);
      root.scale.setScalar(0.0001);
      // Лицом к центру стола.
      root.lookAt(new THREE.Vector3(0, position.y, 0));
      this.group.add(root);
      const mixer = new THREE.AnimationMixer(model);
      // Сигара: свой дым (кубики в Three.js); кубики дыма из модели прячем — они ехали одной колонной.
      let smoke: CigarSmoke | undefined;
      if (show.item === 'ITEM_CIGAR') {
        const ember = model.getObjectByName('Cigar_Ember');
        const gltfSmoke = model.getObjectByName('Cigar_Smoke');
        if (gltfSmoke) gltfSmoke.visible = false;
        if (ember) smoke = new CigarSmoke(model, ember);
      }
      const clips = (USE_SEQUENCE[show.item] ?? [USE_ACTION[show.item]])
        .map((name) => THREE.AnimationClip.findByName(gltf.animations, name))
        .filter((clip): clip is THREE.AnimationClip => !!clip);
      const queue: { at: number; run: () => void }[] = [];
      const running: THREE.AnimationAction[] = [];
      const owned: THREE.Material[] = [];
      let duration = 0;
      let puffAt = -1;
      for (const clip of clips) {
        const action = mixer.clipAction(clip);
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
        // Следующая анимация сменяет прошлые, если двигает те же части (сигару берут, а потом
        // подносят ко рту); прошлые с другими частями остаются в последнем кадре (пробка на столе).
        const start = (): void => {
          const tracks = new Set(clip.tracks.map((track) => track.name));
          for (let i = running.length - 1; i >= 0; i--) {
            if (!running[i].getClip().tracks.some((track) => tracks.has(track.name))) continue;
            running[i].stop();
            running.splice(i, 1);
          }
          action.play();
          running.push(action);
        };
        if (duration === 0) start();
        else queue.push({ at: duration, run: start });
        if (clip.name === 'Cigar_Light') {
          // Огонёк загорается, когда к нему поднесли зажигалку, и дальше тлеет.
          const ember = emberMaterial(model);
          if (ember) {
            owned.push(ember);
            ember.emissiveIntensity = 0;
            queue.push({ at: duration + CIGAR_LIT_AT, run: () => (ember.emissiveIntensity = 1) });
          }
          if (smoke) queue.push({ at: duration + CIGAR_LIT_AT, run: () => smoke.setLit(true) });
        }
        if (clip.name === 'Cigar_Puff' && smoke) queue.push({ at: duration + CIGAR_PUFF_AT, run: () => smoke.puff() });
        if (clip.name === 'Cigar_Puff') puffAt = duration;
        duration += clip.duration;
      }
      // Виски: оба, кто чокнулся, выпили — навеселе.
      if (show.item === 'ITEM_WHISKEY') {
        const drinkers = [show.seat, show.targetSeat].filter((seat, i, all): seat is number => seat !== undefined && all.indexOf(seat) === i);
        queue.push({ at: duration, run: () => drinkers.forEach((seat) => this.actors?.drunk(seat, DRUNK_SECONDS)) });
      }
      queue.sort((a, b) => a.at - b.at);
      if (clips.length === 0) duration = 2;
      const live: Live = { root, mixer, left: show.item === 'ITEM_ENVELOPE' ? Infinity : duration + HOLD, age: 0, leaving: 0, queue, owned, smoke };
      const body = model.getObjectByName('Cigar_Body');
      const grip = model.getObjectByName('Cigar_Grip');
      if (handSide && body && grip && puffAt >= 0) live.hand = { seat: show.seat, side: handSide, body, grip, puffAt, exhaled: false };
      if (show.item === 'ITEM_CHESS_KNIGHT' && show.ownerSeat !== undefined && show.ownerSeat !== null && show.ownerSeat !== show.seat) {
        live.from = position.clone();
        live.to = this.spotFor(show.ownerSeat);
        live.travel = duration;
      }
      if (show.item === 'ITEM_ENVELOPE') {
        this.envelopes.get(show.seat)?.root.removeFromParent();
        this.envelopes.set(show.seat, live);
        // Открыть → положить слитки → закрыть. Слитков всегда три: настоящее число выдало бы скрытый заказ.
        live.barsFrom = duration;
        live.closeAt = duration + ENVELOPE_BARS * BAR_STAGGER + BAR_DROP;
        live.closeClip = THREE.AnimationClip.findByName(gltf.animations, 'Envelope_Close');
        void loadGoldBar().then((template) => {
          if (!template) return;
          live.bars = Array.from({ length: ENVELOPE_BARS }, () => {
            const bar = template.clone();
            bar.scale.setScalar(BAR_IN_ENVELOPE);
            bar.visible = false;
            model.add(bar);
            return bar;
          });
        });
      }
      this.live.push(live);
    });
  }

  /** Заказы раскрыты: закрытые конверты на этих местах открываются и уходят. */
  revealEnvelopes(stillHidden: number[]): void {
    for (const [seat, live] of this.envelopes) {
      if (stillHidden.includes(seat)) continue;
      this.envelopes.delete(seat);
      live.closeAt = undefined; // раскрыли раньше, чем конверт закрылся — сразу открываем
      void this.load('ITEM_ENVELOPE').then((gltf) => {
        const clip = gltf && THREE.AnimationClip.findByName(gltf.animations, 'Envelope_Reveal');
        live.mixer.stopAllAction();
        if (clip) {
          const action = live.mixer.clipAction(clip);
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = true;
          action.play();
        }
        live.left = (clip?.duration ?? 1.5) + HOLD;
      });
    }
  }

  update(delta: number): void {
    for (const live of this.live) {
      live.mixer.update(delta);
      live.age += delta;
      while (live.queue?.length && live.age >= live.queue[0].at) live.queue.shift()!.run();
      live.left -= delta;
      if (live.bars && live.barsFrom !== undefined) {
        // Слитки сверху опускаются в открытый конверт и пропадают в кармане.
        live.bars.forEach((bar, i) => {
          const k = (live.age - live.barsFrom! - i * BAR_STAGGER) / BAR_DROP;
          bar.visible = k > 0 && k < 1;
          if (!bar.visible) return;
          const t = k * k;
          bar.position.set((i - 1) * 0.025, 0.14 - 0.12 * t, 0.01);
          bar.rotation.set(0, (i - 1) * 0.3, 0);
          bar.scale.setScalar(BAR_IN_ENVELOPE * (k < 0.75 ? 1 : 1 - (k - 0.75) / 0.25));
        });
      }
      if (live.closeAt !== undefined && live.age >= live.closeAt) {
        live.closeAt = undefined;
        if (live.closeClip) {
          live.mixer.stopAllAction();
          const action = live.mixer.clipAction(live.closeClip);
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = true;
          action.play();
        }
      }
      if (live.from && live.to && live.travel) {
        // Конь перебирается к владельцу 7♠ за время своих прыжков.
        const k = Math.min(1, live.age / live.travel);
        live.root.position.lerpVectors(live.from, live.to, k * k * (3 - 2 * k));
      }
      const appear = Math.min(1, live.age / FADE);
      if (live.smoke) {
        // Сигару убирают — гаснет: новых кубиков нет, летящие дотаивают.
        if (live.left <= 0) live.smoke.setLit(false);
        live.smoke.update(delta);
      }
      if (live.hand) this.holdCigar(live, live.hand);
      if (live.left <= 0) live.leaving += delta;
      const vanish = 1 - Math.min(1, live.leaving / FADE);
      live.root.scale.setScalar(METRE * ITEM_SCALE * Math.max(0.0001, appear * vanish));
    }
    this.live = this.live.filter((live) => {
      if (live.leaving < FADE) return true;
      live.mixer.stopAllAction();
      live.root.removeFromParent();
      for (const material of live.owned ?? []) material.dispose();
      live.onEnd?.();
      live.smoke?.dispose();
      if (live.hand) {
        this.actors?.reach(live.hand.seat, live.hand.side, null);
        this.actors?.inhale(live.hand.seat, false);
      }
      return false;
    });
    this.mouthSmoke.update(delta);
  }

  /**
   * Сигара в руке персонажа (после mixer.update): рука следует за точкой хвата Cigar_Grip; во время
   * затяжки сигара (Cigar_Body) уходит ко рту — поверх клипа, — потом к груди и обратно.
   */
  private holdCigar(live: Live, hand: NonNullable<Live['hand']>): void {
    const actors = this.actors;
    if (!actors) return;
    const p = live.age - hand.puffAt;
    const body = hand.body;
    if (p > 0 && p < PUFF_BACK && actors.mouth(hand.seat, MOUTH, FACE)) {
      const parent = body.parent!;
      parent.updateMatrixWorld();
      const s = parent.getWorldScale(TEMP).x; // единиц игры в метре модели предмета
      SIDE.crossVectors(FACE, DOWN).multiplyScalar(hand.side === 'R' ? -1 : 1); // наружу, в сторону руки
      // Огонёк смотрит вперёд, чуть вниз и наружу; мундштук — у губ.
      AIM.copy(FACE).multiplyScalar(0.85).addScaledVector(DOWN, 0.3).addScaledVector(SIDE, 0.35).normalize();
      AT.copy(MOUTH).addScaledVector(AIM, 0.12 * s).addScaledVector(FACE, 0.006 * s);
      CHEST.copy(AT).addScaledVector(DOWN, 0.17 * s).addScaledVector(FACE, 0.07 * s).addScaledVector(SIDE, 0.05 * s);
      let weight = 1;
      if (p < PUFF_RAISE) weight = smooth(p / PUFF_RAISE);
      else if (p >= PUFF_CHEST) weight = 1 - smooth((p - PUFF_CHEST) / (PUFF_BACK - PUFF_CHEST));
      if (p >= PUFF_LOWER) AT.lerp(CHEST, smooth((p - PUFF_LOWER) / (PUFF_CHEST - PUFF_LOWER)));
      // Мировые положение и поворот → в систему родителя, с долей `weight` от позы клипа.
      parent.worldToLocal(AT);
      TURN.setFromUnitVectors(AXIS_X, AIM).premultiply(parent.getWorldQuaternion(PARENT).invert());
      body.position.lerp(AT, weight);
      body.quaternion.slerp(TURN, weight);
      body.updateMatrixWorld(true);
      actors.inhale(hand.seat, p >= PUFF_INHALE[0] && p < PUFF_INHALE[1]);
      if (!hand.exhaled && p >= PUFF_EXHALE) {
        hand.exhaled = true;
        this.mouthSmoke.exhale(this.toGroup(MOUTH, FACE), FACE);
      } else if (hand.exhaled) this.mouthSmoke.follow(this.toGroup(MOUTH, FACE), FACE);
    } else if (p >= PUFF_BACK) actors.inhale(hand.seat, false);
    // Рука берёт сигару только на затяжку: со стола до неё не дотянуться (стол широкий), поэтому
    // сигара сама поднимается навстречу руке, рука подхватывает её и подносит ко рту, потом отпускает.
    if (live.left > 0 && p > 0 && p < PUFF_BACK + 0.1) {
      live.root.updateMatrixWorld(true);
      actors.reach(hand.seat, hand.side, hand.grip.getWorldPosition(GRIP));
    } else actors.reach(hand.seat, hand.side, null);
  }

  /** Точка `point` и направление `dir` из мира — в систему группы предметов (на месте). */
  private toGroup(point: THREE.Vector3, dir: THREE.Vector3): THREE.Vector3 {
    TEMP.copy(point).add(dir);
    this.group.worldToLocal(point);
    this.group.worldToLocal(TEMP);
    dir.subVectors(TEMP, point).normalize();
    return point;
  }
}
