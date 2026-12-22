// Светящиеся кубики-искры важных событий: слиток лёг, получен предмет, найдена комбинация, вышла семёрка пик.
// Немного, на секунду-полторы: поднимаются, чуть меняя направление, и тают. Постоянно в воздухе ничего не летает.
// Пул один, все кубики — одна отрисовка; пока искр нет, update ничего не делает, а меш скрыт.

import * as THREE from 'three';
import { QUALITY, gfx } from './gfx';

export type SparkleKind = 'gold' | 'rose' | 'spade';

/** Цвета ярче единицы — их подхватывает свечение (bloom), если оно включено. */
const COLORS: Record<SparkleKind, THREE.Color[]> = {
  gold: [new THREE.Color(2.2, 1.35, 0.4), new THREE.Color(1.8, 1.0, 0.25)],
  rose: [new THREE.Color(1.9, 0.55, 1.35), new THREE.Color(1.25, 0.6, 2.0)],
  spade: [new THREE.Color(0.55, 0.65, 2.2), new THREE.Color(1.0, 0.6, 2.1)],
};
const POOL = 32;

interface Sparkle {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  phase: number;
  size: number;
  age: number;
  life: number;
}

export class Sparkles {
  readonly mesh: THREE.InstancedMesh;
  private readonly sparkles: Sparkle[] = Array.from({ length: POOL }, () => ({
    position: new THREE.Vector3(),
    velocity: new THREE.Vector3(),
    phase: 0,
    size: 0,
    age: 1,
    life: 0,
  }));
  private next = 0;
  private active = false;
  private readonly dummy = new THREE.Object3D();

  constructor() {
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ fog: false }), POOL);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    for (let i = 0; i < POOL; i++) this.mesh.setColorAt(i, COLORS.gold[0]);
  }

  /** `count` искр из точки `at`; `spread` — разброс, `scale` — во сколько раз всё мельче (искры у моих карт — у самых глаз). */
  burst(kind: SparkleKind, at: THREE.Vector3, count: number, spread = 0.25, scale = 1): void {
    const amount = Math.max(1, Math.round(count * QUALITY[gfx.quality].sparkles));
    for (let i = 0; i < amount; i++) {
      const s = this.sparkles[this.next];
      const angle = Math.random() * Math.PI * 2;
      const radius = spread * Math.sqrt(Math.random());
      s.position.set(at.x + Math.cos(angle) * radius, at.y, at.z + Math.sin(angle) * radius);
      s.velocity.set(Math.cos(angle) * 0.25, 0.7 + Math.random() * 0.7, Math.sin(angle) * 0.25).multiplyScalar(scale);
      s.phase = angle;
      s.size = (0.035 + Math.random() * 0.03) * scale;
      s.age = 0;
      s.life = 0.8 + Math.random() * 0.6;
      this.mesh.setColorAt(this.next, COLORS[kind][i % COLORS[kind].length]);
      this.next = (this.next + 1) % POOL;
    }
    this.mesh.instanceColor!.needsUpdate = true;
    this.active = this.mesh.visible = true;
  }

  update(delta: number): void {
    if (!this.active) return;
    this.active = false;
    for (let i = 0; i < POOL; i++) {
      const s = this.sparkles[i];
      let size = 0;
      if (s.age < s.life) {
        s.age += delta;
        const k = Math.min(1, s.age / s.life);
        s.velocity.multiplyScalar(Math.max(0, 1 - 1.3 * delta)); // подъём затихает
        s.position.addScaledVector(s.velocity, delta);
        const sway = Math.sin(s.phase + s.age * 4) * s.size * 2 * delta;
        s.position.x += sway;
        s.position.z -= sway;
        size = s.size * Math.min(1, k / 0.1) * (1 - k * k);
        this.active = true;
      }
      this.dummy.position.copy(s.position);
      this.dummy.rotation.set(s.phase, s.phase + s.age * 1.5, 0);
      this.dummy.scale.setScalar(size);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = this.active;
  }

  clear(): void {
    for (const s of this.sparkles) s.age = s.life;
    this.active = this.mesh.visible = false;
  }
}
