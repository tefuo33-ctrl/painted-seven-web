// Золотые слитки — игровая валюта на столе (public/models/gold_bar.glb, assets/3d/scripts/environment/parts/gold_bar_v2.py).
//
// Что показывают: заказ и взятки каждого игрока в его ячейке на столе. Заказал N взяток — N тусклых слитков
// перелетают у него из рук и встают пирамидкой (4 + 3 + 2, до девяти). Каждая взятая взятка «зажигает» один
// слиток; взял больше, чем заказал, — лишние ложатся сверху. В раундах без заказа слиток приходит за каждую взятку.
// В новом раунде слитки уходят со стола.

import * as THREE from 'three';
import { createLoader } from './loader';
import { flash, shiny } from './shine';
import { playGoldSound } from '../ui/sound';
import { METRE, SEATS, TRICK_TRAY, seatPoint } from './table';

const MODEL_URL = `${import.meta.env.BASE_URL}models/gold_bar.glb`;
const BAR_SCALE = METRE;
/** Размеры слитка в метрах: ширина низа и высота (длина 12 см). */
const BAR_WIDTH = 0.055;
const BAR_HEIGHT = 0.035;
/** Ещё не взятая взятка — тёмное старое золото, взятая — полированное. */
const WAITING_TINT = new THREE.Color(0.42, 0.42, 0.2);
/** Под тёплой лампой золото рыжело — возвращаем ему желтизну. */
const LIT_TINT = new THREE.Color(0.95, 1.16, 0.75);
const LIT = { metalness: 0.88, roughness: 0.32, reflect: 2.6, headroom: 0.6 };
const WAITING = { metalness: 0.75, roughness: 0.5, reflect: 0.8 };
/** Собственное тепло взятого слитка: чтобы в тени он не гас до коричневого. */
const GLOW = 0xffa020;
/** Пирамидка: сколько слитков в каждом слое снизу вверх. */
const LAYERS = [4, 3, 2];
const FLIGHT = 0.6;
const STAGGER = 0.13;

/** Пирамидка каждого места стоит в его ячейке под взятки, слитки — длинной стороной к игроку. */
const STACKS: { x: number; z: number; yaw: number }[] = SEATS.map((seat, index) => {
  const point = seatPoint(index, TRICK_TRAY[0], 0, TRICK_TRAY[1]);
  return { x: point.x, z: point.z, yaw: seat.angle + Math.PI / 2 };
});

interface Bar {
  mesh: THREE.Mesh;
  /** Откуда и куда летит, 0…1 — сколько пролетел; delay — сколько ждать до вылета. */
  from: THREE.Vector3;
  to: THREE.Vector3;
  yaw: number;
  spin: number;
  progress: number;
  delay: number;
  leaving: boolean;
  landed: boolean;
}

let template: Promise<THREE.Mesh | null> | null = null;

/** Модель слитка (общая; клонировать). Нужна и конверту: слитки кладут внутрь. */
export function loadTemplate(): Promise<THREE.Mesh | null> {
  if (!template) {
    template = createLoader()
      .loadAsync(MODEL_URL)
      .then((gltf) => {
        let found: THREE.Mesh | null = null;
        gltf.scene.traverse((object) => {
          const mesh = object as THREE.Mesh;
          if (mesh.isMesh && !found) found = mesh;
        });
        const mesh = found as THREE.Mesh | null;
        if (!mesh) return null;
        shiny(mesh.material as THREE.MeshStandardMaterial, LIT);
        return mesh;
      })
      .catch((error) => {
        console.warn('Слиток не загрузился — слитков на столе не будет', error);
        return null;
      });
  }
  return template;
}

function ease(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export class GoldBars {
  private group = new THREE.Group();
  private bars: Bar[][] = [[], [], [], []];
  private model: THREE.Mesh | null = null;
  private litMaterial: THREE.MeshStandardMaterial | null = null;
  private waitingMaterial: THREE.MeshStandardMaterial | null = null;
  private pending: { bids: (number | null)[]; taken: number[] } | null = null;
  /** Слиток лёг на стол (для искр). */
  onLand: (at: THREE.Vector3) => void = () => {};
  /** Откуда вылетают слитки места (кисти игрока; для меня — низ экрана). */
  private origin: (seat: number) => THREE.Vector3;

  constructor(scene: THREE.Scene, origin: (seat: number) => THREE.Vector3) {
    this.origin = origin;
    scene.add(this.group);
    void loadTemplate().then((model) => {
      if (!model) return;
      this.model = model;
      const lit = shiny((model.material as THREE.MeshStandardMaterial).clone(), LIT);
      lit.color.copy(LIT_TINT);
      lit.emissive.set(GLOW);
      lit.emissiveIntensity = 0.12;
      this.waitingMaterial = shiny((model.material as THREE.MeshStandardMaterial).clone(), WAITING);
      this.waitingMaterial.color.copy(WAITING_TINT);
      this.litMaterial = lit;
      if (this.pending) this.sync(this.pending.bids, this.pending.taken);
    });
  }

  /** Место слитка номер `index` в пирамидке места `seat` (координаты сцены). */
  private slot(seat: number, index: number): THREE.Vector3 {
    let layer = 0;
    let rest = index;
    while (layer < LAYERS.length - 1 && rest >= LAYERS[layer]) {
      rest -= LAYERS[layer];
      layer++;
    }
    const inLayer = LAYERS[layer];
    const pitch = BAR_WIDTH * BAR_SCALE * 1.04;
    const along = (rest - (inLayer - 1) / 2) * pitch;
    const stack = STACKS[seat];
    // Слитки лежат рядом поперёк длинной стороны; ряд идёт перпендикулярно yaw.
    const across = new THREE.Vector3(Math.sin(stack.yaw), 0, Math.cos(stack.yaw));
    return new THREE.Vector3(stack.x, 0.02 + layer * BAR_HEIGHT * BAR_SCALE * 0.98, stack.z).addScaledVector(across, along);
  }

  /** Привести слитки к заказам (по местам; null — заказа нет) и взятым взяткам. */
  sync(bids: (number | null)[], taken: number[]): void {
    this.pending = { bids, taken };
    if (!this.model) return;
    for (let seat = 0; seat < 4; seat++) {
      // Заказанные взятки ждут тусклыми; каждая взятая загорается, а взятая сверх заказа ложится ещё одним слитком.
      const want = Math.min(9, Math.max(bids[seat] ?? 0, taken[seat] ?? 0));
      const bars = this.bars[seat].filter((bar) => !bar.leaving);
      // Лишние уходят со стола (новый раунд).
      for (let i = want; i < bars.length; i++) this.leave(bars[i]);
      // Недостающие прилетают из рук.
      for (let i = bars.length; i < want; i++) this.arrive(seat, i, i - bars.length);
      // Взятые взятки зажигают слитки снизу вверх.
      const active = this.bars[seat].filter((bar) => !bar.leaving);
      active.forEach((bar, i) => {
        const material = (i < (taken[seat] ?? 0) ? this.litMaterial : this.waitingMaterial) ?? this.model!.material;
        // Взятка взята — слиток загорается с отблеском.
        if (bar.landed && bar.mesh.material !== material && material === this.litMaterial) flash(bar.to, 0.75, 1.1);
        bar.mesh.material = material;
      });
    }
  }

  /** Слитки, которые спокойно лежат: по ним изредка проходит блик. */
  resting(): THREE.Object3D[] {
    return this.bars.flatMap((bars) => bars.filter((bar) => bar.landed && !bar.leaving).map((bar) => bar.mesh));
  }

  /** Слитки, лежащие у места `seat` в нижнем ряду. */
  private bottom(seat: number): Bar[] {
    return this.bars[seat].slice(0, LAYERS[0]).filter((bar) => bar.landed && !bar.leaving);
  }

  /** Сколько слитков лежит у места `seat` в нижнем ряду — для тени под ними. */
  spread(seat: number): number {
    return this.bottom(seat).length;
  }

  /** Середина лежащих слитков нижнего ряда (ряд растёт от края ячейки) и поворот ряда. */
  place(seat: number): { x: number; z: number; yaw: number } {
    const bars = this.bottom(seat);
    const { x, z, yaw } = STACKS[seat];
    if (bars.length === 0) return { x, z, yaw };
    const mean = (axis: 'x' | 'z') => bars.reduce((sum, bar) => sum + bar.to[axis], 0) / bars.length;
    return { x: mean('x'), z: mean('z'), yaw };
  }

  private arrive(seat: number, index: number, order: number): void {
    const mesh = this.model!.clone();
    mesh.scale.setScalar(BAR_SCALE);
    mesh.castShadow = true;
    const from = this.origin(seat);
    mesh.position.copy(from);
    mesh.visible = false;
    this.group.add(mesh);
    this.bars[seat].push({
      mesh,
      from,
      to: this.slot(seat, index),
      yaw: STACKS[seat].yaw + (Math.random() - 0.5) * 0.08,
      spin: (Math.random() - 0.5) * 0.7,
      progress: 0,
      delay: order * STAGGER,
      leaving: false,
      landed: false,
    });
  }

  private leave(bar: Bar): void {
    bar.leaving = true;
    bar.from = bar.mesh.position.clone();
    bar.to = bar.from.clone().setY(-0.4);
    bar.progress = 0;
    bar.delay = Math.random() * 0.15;
  }

  update(delta: number): void {
    for (const seatBars of this.bars) {
      for (let i = seatBars.length - 1; i >= 0; i--) {
        const bar = seatBars[i];
        if (bar.delay > 0) {
          bar.delay -= delta;
          continue;
        }
        bar.mesh.visible = true;
        if (bar.progress >= 1) continue;
        bar.progress = Math.min(1, bar.progress + delta / (bar.leaving ? 0.35 : FLIGHT));
        const t = ease(bar.progress);
        if (bar.leaving) {
          // Уходит: тонет в сукно и исчезает.
          bar.mesh.position.lerpVectors(bar.from, bar.to, t);
          bar.mesh.scale.setScalar(BAR_SCALE * (1 - t));
          if (bar.progress >= 1) {
            this.group.remove(bar.mesh);
            seatBars.splice(i, 1);
          }
          continue;
        }
        // Летит дугой из рук на стол, вращаясь, и плавно останавливается.
        bar.mesh.position.lerpVectors(bar.from, bar.to, t);
        // Низкая спокойная дуга, без кувырков: слиток просто кладут на стол.
        bar.mesh.position.y += Math.sin(Math.PI * t) * 0.45;
        bar.mesh.rotation.set(0, bar.yaw + bar.spin * (1 - t), 0);
        if (bar.progress >= 1 && !bar.landed) {
          bar.landed = true;
          bar.mesh.position.copy(bar.to);
          playGoldSound();
          flash(bar.to, 0.75, 1.1); // лёг — поймал свет, соседние слитки чуть отразили
          this.onLand(bar.to);
        }
      }
    }
  }
}
