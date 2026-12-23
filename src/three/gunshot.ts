// Выстрел из револьвера (ITEM_PISTOL): расписание одно для руки персонажа, моей руки и пистолета на столе.
// Модель без клипов: курок, барабан и вспышку двигает этот файл.

import * as THREE from 'three';

/** Секунды от начала показа: рука берёт пистолет, целится, взводит курок, выстрел, опускает, убирает. */
export const GUN = { take: 0.35, aim: 0.95, cock: 1.15, fire: 1.6, lower: 2.35, end: 3 } as const;

/** Насколько ствол подброшен отдачей (рад) через `t` секунд показа. */
export function recoil(t: number): number {
  const p = t - GUN.fire;
  if (p < 0) return 0;
  return 0.55 * Math.min(1, p / 0.05) * Math.exp(-p * 5.5);
}

/** Копия модели, готовая к выстрелу: двигает курок и барабан, на миг показывает вспышку у ствола. */
export class Revolver {
  readonly muzzle: THREE.Object3D;
  /** Точка хвата в осях модели (м). */
  readonly grip = new THREE.Vector3();
  private hammer: THREE.Object3D | undefined;
  private cylinder: THREE.Object3D | undefined;
  private blaze = new THREE.Group();
  private material = new THREE.MeshBasicMaterial({ color: 0xffc46a });
  private geometry = new THREE.BoxGeometry(0.02, 0.02, 0.02);

  constructor(readonly model: THREE.Object3D) {
    this.muzzle = model.getObjectByName('Pistol_Muzzle') ?? model;
    this.hammer = model.getObjectByName('Pistol_Hammer');
    this.cylinder = model.getObjectByName('Pistol_Cylinder');
    const grip = model.getObjectByName('Pistol_Grip');
    if (grip) this.grip.copy(grip.position);
    // Вспышка — несколько кубиков перед стволом, крестом.
    for (const [x, y, z] of [[1, 0, 0], [2, 0, 0], [3, 0, 0], [1, 1, 0], [1, -1, 0], [1, 0, 1], [1, 0, -1], [2, 1, 0], [2, 0, -1]]) {
      const cube = new THREE.Mesh(this.geometry, this.material);
      cube.position.set(x * 0.02, y * 0.02, z * 0.02);
      this.blaze.add(cube);
    }
    this.blaze.visible = false;
    this.muzzle.add(this.blaze);
  }

  pose(t: number): void {
    const cocked = THREE.MathUtils.smoothstep(t, GUN.cock, GUN.cock + 0.22);
    const back = t < GUN.fire ? cocked : 0;
    if (this.hammer) this.hammer.rotation.z = 0.7 * back;
    if (this.cylinder) this.cylinder.rotation.x = (cocked * Math.PI) / 3;
    this.blaze.visible = t >= GUN.fire && t < GUN.fire + 0.075;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
