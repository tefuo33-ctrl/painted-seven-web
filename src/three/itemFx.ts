// Анимации предметов на столе (модели из 3D-сессии: public/models/items/<id>.glb, кубики 0,5 см в настоящую
// величину, Actions по ТЗ). Что и когда случилось, решает партия (события предметов в TableState);
// здесь — только показ: предмет появляется у нужного места, играет свою анимацию и исчезает.
// Конверт остаётся закрытым на столе, пока заказ скрыт, и открывается, когда заказ раскрыт.

import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ItemId } from '../engine';
import { createLoader } from './loader';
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
  ITEM_CIGAR: 'Cigar_Use',
  ITEM_MONOCLE: 'Monocle_Inspect',
  ITEM_CHESS_KNIGHT: 'ChessKnight_Jump',
  ITEM_PINK_GLASSES: 'PinkGlasses_Inspect',
  ITEM_CARD_PRESS: 'CardPress_Activate',
};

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

interface Live {
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  /** Секунд до конца показа (Infinity — пока не скажут убрать). */
  left: number;
  age: number;
  leaving: number;
  /** Конь: куда перебраться к концу прыжков. */
  from?: THREE.Vector3;
  to?: THREE.Vector3;
  travel?: number;
}

/** Общий матовый материал на каждый материал модели (цвет — в вершинах). */
const MATERIALS = new Map<string, THREE.Material>();
function itemMaterial(source: THREE.Material): THREE.Material {
  let material = MATERIALS.get(source.uuid);
  if (!material) {
    const standard = source.clone() as THREE.MeshStandardMaterial;
    if (standard.isMeshStandardMaterial) {
      standard.roughness = Math.max(standard.roughness, 0.85);
      standard.metalness = 0;
      standard.color.multiplyScalar(0.8);
    }
    material = standard;
    MATERIALS.set(source.uuid, material);
  }
  return material;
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
        mesh.material = itemMaterial(mesh.material as THREE.Material);
      });
      root.add(model);
      root.position.copy(position);
      root.scale.setScalar(0.0001);
      // Лицом к центру стола.
      root.lookAt(new THREE.Vector3(0, position.y, 0));
      this.group.add(root);
      const mixer = new THREE.AnimationMixer(model);
      const clip = THREE.AnimationClip.findByName(gltf.animations, USE_ACTION[show.item]);
      let duration = 2;
      if (clip) {
        const action = mixer.clipAction(clip);
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
        action.play();
        duration = clip.duration;
      }
      const live: Live = { root, mixer, left: show.item === 'ITEM_ENVELOPE' ? Infinity : duration + HOLD, age: 0, leaving: 0 };
      if (show.item === 'ITEM_CHESS_KNIGHT' && show.ownerSeat !== undefined && show.ownerSeat !== null && show.ownerSeat !== show.seat) {
        live.from = position.clone();
        live.to = this.spotFor(show.ownerSeat);
        live.travel = duration;
      }
      if (show.item === 'ITEM_ENVELOPE') {
        this.envelopes.get(show.seat)?.root.removeFromParent();
        this.envelopes.set(show.seat, live);
      }
      this.live.push(live);
    });
  }

  /** Заказы раскрыты: закрытые конверты на этих местах открываются и уходят. */
  revealEnvelopes(stillHidden: number[]): void {
    for (const [seat, live] of this.envelopes) {
      if (stillHidden.includes(seat)) continue;
      this.envelopes.delete(seat);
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
      live.left -= delta;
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
      return false;
    });
  }
}
