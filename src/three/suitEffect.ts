// Эффект масти над картой: большая 3D-масть (модели Тима из кубиков), а при особом ходе покером —
// стрелка снизу сбоку («младший») или корона над мастью («старший» на заходе).
// Что показать, решает игра (см. SuitEffectKind); здесь — только картинка: появление, вращение, исчезновение.
// Масть, стрелка и корона — одна группа: вращаются вместе и не расходятся.

import * as THREE from 'three';
import type { Suit } from '../engine';
import { createLoader } from './loader';

/** Дополнительный значок к масти: нет, стрелка («младший покер»), корона («старший покер» на заходе). */
export type SuitBadge = 'none' | 'arrow' | 'crown';

/**
 * Высота масти в единицах игры. Старый жёлтый ромб на столе был высотой 0.16 × 2 × 1.5 × 1.4 ≈ 0.67;
 * Тим просил масть примерно в 3 раза больше.
 */
export const SUIT_HEIGHT = 1.35;
/** Сколько длится появление и исчезновение (с). */
const FADE = 0.35;
/** Скорость вращения: ровно, без ускорений, оборот за 5 с — как на видео-примере Тима (72°/с). */
const SPIN = (2 * Math.PI) / 9;

/** Положение значков относительно масти высотой 1 (как в композиции 3D-сессии по картинке Тима). */
const CROWN = { position: new THREE.Vector3(0, 0.78, 0), scale: 0.42 };
/** Стрелка — снизу справа (как на картинке Тима), чуть впереди, остриём вниз. */
const ARROW = { position: new THREE.Vector3(0.52, -0.3, 0.06), scale: 0.3 };

const MODELS = ['suit_spades', 'suit_hearts', 'suit_diamonds', 'suit_clubs', 'arrow', 'crown'] as const;
type ModelName = (typeof MODELS)[number];

/** Модели из кубиков: цвет в вершинах, свет — матовый с тёплой подсветкой (как на картинке Тима). */
function prepare(scene: THREE.Object3D): THREE.Object3D {
  scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.material = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x2a1a0c });
    mesh.castShadow = false;
    mesh.receiveShadow = false;
  });
  return scene;
}

export class SuitEffect {
  /** Корень эффекта: ставится над картой. */
  readonly group = new THREE.Group();
  /** Вращается вместе со значками. */
  private spin = new THREE.Group();
  private models = new Map<ModelName, THREE.Object3D>();
  private shown: { suit: Suit; badge: SuitBadge } | null = null;
  /** 0 — не виден, 1 — виден полностью. */
  private amount = 0;
  private visible = false;
  private angle = 0;

  constructor() {
    this.group.visible = false;
    this.group.add(this.spin);
    const base = `${import.meta.env.BASE_URL}models/effects/`;
    const loader = createLoader();
    for (const name of MODELS) {
      loader
        .loadAsync(`${base}${name}.glb`)
        .then((gltf) => {
          this.models.set(name, prepare(gltf.scene));
          if (this.shown) this.build();
        })
        .catch((error) => console.warn(`Модель эффекта ${name} не загрузилась`, error));
    }
  }

  /** Показать масть `suit` со значком `badge` в точке `position` (низ масти — над точкой). */
  show(suit: Suit, badge: SuitBadge, position: THREE.Vector3): void {
    const same = this.shown && this.shown.suit === suit && this.shown.badge === badge;
    this.shown = { suit, badge };
    this.group.position.copy(position).y += SUIT_HEIGHT / 2;
    if (!same) {
      this.build();
      // Новый ход — эффект появляется заново (а не меняется на лету в уже видном).
      this.amount = 0;
      this.angle = 0;
    }
    this.visible = true;
  }

  /** Плавно убрать. */
  hide(): void {
    this.visible = false;
  }

  /** Готовая модель масти (для бескозырки, noTrumpEffect.ts); null — ещё не загрузилась. */
  suitModel(suit: Suit): THREE.Object3D | null {
    return this.models.get(`suit_${suit}` as ModelName) ?? null;
  }

  /** Сейчас показано (для проверки из консоли и тестов). */
  get current(): { suit: Suit; badge: SuitBadge } | null {
    return this.visible ? this.shown : null;
  }

  update(delta: number): void {
    const target = this.visible ? 1 : 0;
    this.amount = THREE.MathUtils.clamp(this.amount + (target > this.amount ? 1 : -1) * (delta / FADE), 0, 1);
    this.group.visible = this.amount > 0.001;
    if (!this.group.visible) return;
    this.angle += delta * SPIN;
    this.spin.rotation.y = this.angle;
    // Появление — с лёгким «пружинным» дотягом, исчезновение — плавно в ноль.
    const t = this.amount;
    const ease = t * t * (3 - 2 * t);
    this.group.scale.setScalar(SUIT_HEIGHT * Math.max(0, ease));
  }

  /** Собрать композицию: масть + значок (копии загруженных моделей). */
  private build(): void {
    this.spin.clear();
    if (!this.shown) return;
    const suit = this.models.get(`suit_${this.shown.suit}` as ModelName);
    if (suit) this.spin.add(suit.clone());
    if (this.shown.badge === 'crown') this.spin.add(this.badge('crown', CROWN));
    if (this.shown.badge === 'arrow') this.spin.add(this.badge('arrow', ARROW));
  }

  private badge(name: 'arrow' | 'crown', place: { position: THREE.Vector3; scale: number }): THREE.Object3D {
    const holder = new THREE.Group();
    const model = this.models.get(name);
    if (model) holder.add(model.clone());
    holder.position.copy(place.position);
    holder.scale.setScalar(place.scale);
    return holder;
  }
}
