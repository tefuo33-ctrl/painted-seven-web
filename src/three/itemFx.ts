// Анимации предметов на столе (модели из 3D-сессии: public/models/items/<id>.glb, кубики 0,5 см в настоящую
// величину, Actions по ТЗ). Что и когда случилось, решает партия (события предметов в TableState);
// здесь — только показ: предмет появляется у нужного места, играет свою анимацию и исчезает.
// Конверт остаётся закрытым на столе, пока заказ скрыт, и открывается, когда заказ раскрыт.

import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ItemId } from '../engine';
import { createLoader } from './loader';
import { loadTemplate as loadGoldBar } from './goldBars';
import { FELT_RADIUS, METRE, seatPoint } from './table';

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
  /** Конверт: слитки, которые падают внутрь, и когда закрывать клапан (с от начала показа). */
  bars?: THREE.Mesh[];
  barsFrom?: number;
  closeAt?: number;
  closeClip?: THREE.AnimationClip | null;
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
      if (standard.transparent && /glass|crystal/i.test(source.name)) standard.depthWrite = false;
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

export class ItemFx {
  readonly group = new THREE.Group();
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
  play(show: ItemShow): void {
    void this.load(show.item).then((gltf) => {
      if (!gltf) return;
      const at = (show.item === 'ITEM_BLINDFOLD' || show.item === 'ITEM_CARD_PRESS') && show.targetSeat !== undefined ? show.targetSeat : show.seat;
      let position = this.spotFor(at);
      // Виски — между двумя игроками.
      if (show.item === 'ITEM_WHISKEY' && show.targetSeat !== undefined) position = position.lerp(this.spotFor(show.targetSeat), 0.5);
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
      const clips = (USE_SEQUENCE[show.item] ?? [USE_ACTION[show.item]])
        .map((name) => THREE.AnimationClip.findByName(gltf.animations, name))
        .filter((clip): clip is THREE.AnimationClip => !!clip);
      const queue: { at: number; run: () => void }[] = [];
      const running: THREE.AnimationAction[] = [];
      const owned: THREE.Material[] = [];
      let duration = 0;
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
        }
        duration += clip.duration;
      }
      queue.sort((a, b) => a.at - b.at);
      if (clips.length === 0) duration = 2;
      const live: Live = { root, mixer, left: show.item === 'ITEM_ENVELOPE' ? Infinity : duration + HOLD, age: 0, leaving: 0, queue, owned };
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
      if (live.left <= 0) live.leaving += delta;
      const vanish = 1 - Math.min(1, live.leaving / FADE);
      live.root.scale.setScalar(METRE * ITEM_SCALE * Math.max(0.0001, appear * vanish));
    }
    this.live = this.live.filter((live) => {
      if (live.leaving < FADE) return true;
      live.mixer.stopAllAction();
      live.root.removeFromParent();
      for (const material of live.owned ?? []) material.dispose();
      return false;
    });
  }
}
