// Кровь из кубиков (пистолет): лужа на сукне, вытекает из-под головы убитого. Лежит до конца раунда, ничего не светится.

import * as THREE from 'three';
import { matte } from './shine';
import { FELT_RADIUS, METRE, seatPoint } from './table';

export const BLOOD_COLORS = [0x9f0d13, 0x7d090f, 0xb3151b, 0x64070c];
/** Кубик крови — 2 см, как камень и мебель вокруг. */
const CELL = 0.02 * METRE;
/** Середина лужи: под головой убитого (доля радиуса сукна). */
const SPOT = 0.83;
/** Кровь потекла, когда голова уже на столе (с), и растекается, всё медленнее (с). */
const START = 0.75;
const SPREAD = 9;

/** Клетка лужи: место в клетках (z — к середине стола), когда до неё дотекло (0…1), сколько слоёв. */
interface Cell {
  x: number;
  z: number;
  at: number;
  tall: boolean;
}

/** Лужа: неровное пятно вокруг головы и три ручейка, которые текут дальше по сукну. */
function puddle(seed: number): Cell[] {
  const random = (n: number): number => {
    const v = Math.sin(seed * 91.7 + n * 12.9898) * 43758.5453;
    return v - Math.floor(v);
  };
  const cells = new Map<string, Cell>();
  const put = (x: number, z: number, at: number, tall = false): void => {
    const old = cells.get(`${x},${z}`);
    if (!old || old.at > at) cells.set(`${x},${z}`, { x, z, at, tall });
  };
  // Край пятна волнистый: радиус зависит от направления плавно, а не прыгает от клетки к клетке.
  const wave = (angle: number): number => 1 + 0.16 * Math.sin(angle * 2 + seed) + 0.12 * Math.sin(angle * 3 + seed * 2.3) + 0.06 * Math.sin(angle * 7 + seed * 5);
  for (let x = -24; x <= 24; x++) {
    for (let z = -12; z <= 18; z++) {
      const far = Math.hypot(x / 16.5, z / 12) / wave(Math.atan2(z, x));
      if (far < 1) put(x, z, 0.75 * far * far, far < 0.75 && random(x * 7 + z * 31) > 0.8);
    }
  }
  [-0.75, 0.15, 0.95].forEach((side, stream) => {
    let x = Math.round(side * 12);
    const length = 14 + Math.floor(random(stream + 50) * 8);
    for (let i = 0; i < length; i++) {
      const z = 7 + i;
      if (i % 2 && random(stream * 40 + i) > 0.45) x += random(stream * 60 + i) > 0.5 - side * 0.3 ? 1 : -1;
      const at = 0.3 + (0.7 * i) / length;
      put(x, z, at);
      put(x + 1, z, at);
      if (i > length - 4) put(x - 1, z, at); // капля на конце толще
    }
  });
  return [...cells.values()];
}

export class BloodStains {
  readonly group = new THREE.Group();
  private stains = new Map<number, { mesh: THREE.InstancedMesh; cells: Cell[]; age: number }>();
  private geometry = new THREE.BoxGeometry(1, 1, 1);
  private material = matte(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }));
  private dummy = new THREE.Object3D();

  /** Лужица у места `seat`; `ready` — уже растеклась (партию продолжили). */
  add(seat: number, ready: boolean): void {
    if (this.stains.has(seat)) return;
    // Только на сукне: под бортик кровь не затекает.
    const cells = puddle(seat + 1).filter((cell) => Math.hypot(cell.x * CELL, FELT_RADIUS * SPOT - cell.z * CELL) < FELT_RADIUS - CELL);
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, cells.length);
    const color = new THREE.Color();
    cells.forEach((_, i) => mesh.setColorAt(i, color.set(BLOOD_COLORS[(i * 7 + seat) % BLOOD_COLORS.length])));
    mesh.position.copy(seatPoint(seat, 0, 0, FELT_RADIUS * SPOT));
    mesh.lookAt(0, mesh.position.y, 0);
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    const stain = { mesh, cells, age: ready ? START + SPREAD : 0 };
    this.stains.set(seat, stain);
    this.place(stain);
  }

  remove(seat: number): void {
    const stain = this.stains.get(seat);
    if (!stain) return;
    stain.mesh.removeFromParent();
    stain.mesh.dispose();
    this.stains.delete(seat);
  }

  clear(): void {
    for (const seat of [...this.stains.keys()]) this.remove(seat);
  }

  update(delta: number): void {
    for (const stain of this.stains.values()) {
      if (stain.age >= START + SPREAD) continue;
      stain.age += delta;
      this.place(stain);
    }
  }

  private place({ mesh, cells, age }: { mesh: THREE.InstancedMesh; cells: Cell[]; age: number }): void {
    const time = Math.min(1, Math.max(0, (age - START) / SPREAD));
    const flow = 1.06 * (1 - (1 - time) ** 2.6); // сначала хлынула, потом еле течёт
    cells.forEach((cell, i) => {
      const k = Math.min(1, Math.max(0, (flow - cell.at) / 0.06));
      const height = CELL * (cell.tall ? 0.3 : 0.2);
      this.dummy.position.set(cell.x * CELL, height / 2, cell.z * CELL);
      this.dummy.scale.set(CELL * k, Math.max(1e-4, height * k), CELL * k);
      this.dummy.updateMatrix();
      mesh.setMatrixAt(i, this.dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }
}
