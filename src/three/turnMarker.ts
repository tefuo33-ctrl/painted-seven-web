// Подсветка «чей ход»: мягкий луч света, падающий строго сверху (от потолка) на самого игрока,
// и светящееся пятно на сукне перед ним. Без резких углов: и луч, и пятно плавно растворяются по краям.

import * as THREE from 'three';
import { PALETTE } from './gfx';
import type { Stage } from './stage';
import { SEAT_DISTANCE, seatPoint } from './table';

/** Откуда светит луч (у потолка) и радиусы: узко вверху, шире над сукном. */
const BEAM_TOP = 19;
const BEAM_TOP_RADIUS = 0.9;
const BEAM_BOTTOM_RADIUS = 3.1;
/** Где на сукне пятно: у края стола перед игроком (столько единиц от центра стола к нему). */
const SPOT_FROM_CENTER = 5.2;

/** Мягкий радиальный градиент для пятна: яркий центр, плавный спад к краю. */
function spotTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Градиент вдоль луча: у потолка заметнее, к столу плавно гаснет (v = 1 — верх). */
function beamTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createLinearGradient(0, 0, 0, 64);
  gradient.addColorStop(0, 'rgba(255,255,255,0.7)'); // верх луча (v = 1)
  gradient.addColorStop(0.7, 'rgba(255,255,255,0.28)');
  gradient.addColorStop(1, 'rgba(255,255,255,0.05)'); // у сукна
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 4, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class TurnMarker {
  private beam: THREE.Mesh;
  private spot: THREE.Mesh;
  private beamMaterial: THREE.MeshBasicMaterial;
  private spotMaterial: THREE.MeshBasicMaterial;
  private seat: number | null = null;
  /** Насколько подсветка сейчас «включена» (0…1): появляется и гаснет плавно. */
  private level = 0;
  private goal = 0;

  constructor(stage: Stage) {
    // Луч: полая воронка от потолка к столу, свет добавляется к картинке.
    this.beamMaterial = new THREE.MeshBasicMaterial({
      color: PALETTE.lantern,
      map: beamTexture(),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      // Только дальняя стенка луча — она позади персонажа, и он её закрывает собой. Ближняя
      // стенка ложилась светом прямо поверх персонажа, и он выглядел пересвеченным, «стеклянным».
      side: THREE.BackSide,
      fog: false,
    });
    const height = BEAM_TOP - 0.05;
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(BEAM_TOP_RADIUS, BEAM_BOTTOM_RADIUS, height, 32, 1, true), this.beamMaterial);
    this.beam.visible = false;
    this.beam.renderOrder = 2;
    stage.scene.add(this.beam);

    // Пятно света на сукне под лучом.
    this.spotMaterial = new THREE.MeshBasicMaterial({
      color: PALETTE.gold,
      map: spotTexture(),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    this.spot = new THREE.Mesh(new THREE.CircleGeometry(BEAM_BOTTOM_RADIUS * 1.15, 40), this.spotMaterial);
    this.spot.rotation.x = -Math.PI / 2;
    this.spot.visible = false;
    this.spot.renderOrder = 1;
    stage.scene.add(this.spot);

    stage.onFrame((time, delta) => {
      this.level += (this.goal - this.level) * Math.min(1, delta * 6);
      const pulse = 0.85 + Math.sin(time * 2.4) * 0.15; // еле заметное «дыхание»
      const mine = this.seat === 0 ? 0 : 1; // над моим местом луча нет: камера сидит прямо под ним
      this.spotMaterial.opacity = 0.65 * this.level * pulse;
      this.beamMaterial.opacity = 0.4 * this.level * pulse * mine;
      const visible = this.level > 0.01;
      this.spot.visible = visible;
      this.beam.visible = visible;
    });
  }

  /** Показать, чей ход (номер места), или убрать подсветку (null). */
  show(seat: number | null): void {
    if (seat === this.seat) return;
    this.seat = seat;
    this.goal = seat === null ? 0 : 1;
    if (seat === null) return;
    const point = seatPoint(seat, 0, 0.03, SPOT_FROM_CENTER);
    this.spot.position.copy(point);
    // Луч — прямо над персонажем, от потолка до пола под ним.
    const above = seatPoint(seat, 0, 0, SEAT_DISTANCE);
    this.beam.position.set(above.x, BEAM_TOP / 2, above.z);
  }
}
