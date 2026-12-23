// Мелкие кубики от предметов: пыль из-под копыт и пресса, капли виски, искры зажигалки, крошки сургуча.
// Ничего не парит и не светится: кубик вылетает, падает по дуге на сукно, лежит долю секунды и пропадает.
// Пул один на стол, все кубики — одна отрисовка. Пока ничего не летит, update ничего не делает.

import * as THREE from 'three';
import { BLOOD_COLORS } from './blood';
import { matte } from './shine';
import { FLOOR_Y, TABLE_RADIUS } from './table';

export type CrumbKind = 'dust' | 'drops' | 'sparks' | 'wax' | 'blood';

interface Look {
  colors: number[];
  count: number;
  size: number;
  /** Кубики появляются по кругу такого радиуса (пыль — из-под края предмета). */
  ring: number;
  /** Скорость в стороны и вверх (единиц игры в секунду). */
  out: number;
  up: number;
  gravity: number;
  life: number;
}

const LOOKS: Record<CrumbKind, Look> = {
  dust: { colors: [0xb3a283, 0x948467, 0xcabb9a], count: 18, size: 0.1, ring: 0.7, out: 2.2, up: 1.2, gravity: 5, life: 0.8 },
  drops: { colors: [0xa85a18, 0xc27a2a, 0x8a4310], count: 8, size: 0.07, ring: 0.1, out: 0.9, up: 1.7, gravity: 9, life: 0.8 },
  sparks: { colors: [0xffb347, 0xffd98a, 0xe8792a], count: 6, size: 0.05, ring: 0.02, out: 0.8, up: 1.0, gravity: 7, life: 0.4 },
  wax: { colors: [0x8a1a1c, 0xa82a28, 0x6d1214], count: 7, size: 0.07, ring: 0.08, out: 0.8, up: 1.2, gravity: 9, life: 0.9 },
  blood: { colors: BLOOD_COLORS, count: 44, size: 0.13, ring: 0.14, out: 1.9, up: 2.3, gravity: 9, life: 2.4 },
};
const POOL = 120;
/** Высота сукна в группе предметов. */
const FLOOR = 0.03;

interface Crumb {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  spin: number;
  size: number;
  age: number;
  life: number;
  gravity: number;
}

export class Crumbs {
  readonly mesh: THREE.InstancedMesh;
  private crumbs: (Crumb | null)[] = Array.from({ length: POOL }, () => null);
  private next = 0;
  private active = 0;
  private readonly dummy = new THREE.Object3D();
  private readonly color = new THREE.Color();

  constructor() {
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), matte(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 })), POOL);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = 0; i < POOL; i++) {
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.mesh.setColorAt(i, this.color.set(0xffffff));
    }
  }

  /** Рассыпать кубики из точки `at` (в системе группы предметов); `push` — куда их ещё несёт (единиц в секунду). */
  burst(kind: CrumbKind, at: THREE.Vector3, push?: THREE.Vector3): void {
    const look = LOOKS[kind];
    for (let i = 0; i < look.count; i++) {
      const slot = this.next;
      this.next = (this.next + 1) % POOL;
      if (!this.crumbs[slot]) this.active++;
      const angle = ((i + Math.random()) / look.count) * Math.PI * 2;
      const speed = look.out * (0.5 + Math.random() * 0.7);
      this.crumbs[slot] = {
        position: new THREE.Vector3(at.x + Math.cos(angle) * look.ring, at.y, at.z + Math.sin(angle) * look.ring),
        velocity: new THREE.Vector3(Math.cos(angle) * speed, look.up * (0.5 + Math.random() * 0.8), Math.sin(angle) * speed),
        spin: angle,
        size: look.size * (0.7 + Math.random() * 0.6),
        age: 0,
        life: look.life * (0.8 + Math.random() * 0.4),
        gravity: look.gravity,
      };
      if (push) this.crumbs[slot]!.velocity.addScaledVector(push, 0.3 + Math.random());
      this.mesh.setColorAt(slot, this.color.set(look.colors[i % look.colors.length]));
    }
    this.mesh.instanceColor!.needsUpdate = true;
    this.mesh.visible = true;
  }

  update(delta: number): void {
    if (this.active === 0) return;
    for (let i = 0; i < POOL; i++) {
      const crumb = this.crumbs[i];
      if (!crumb) continue;
      crumb.age += delta;
      crumb.velocity.y -= crumb.gravity * delta;
      crumb.position.addScaledVector(crumb.velocity, delta);
      // Мимо стола — до пола.
      const floor = (Math.hypot(crumb.position.x, crumb.position.z) < TABLE_RADIUS ? FLOOR : FLOOR_Y) + crumb.size / 2;
      if (crumb.position.y < floor) {
        crumb.position.y = floor;
        crumb.velocity.set(crumb.velocity.x * 0.3, 0, crumb.velocity.z * 0.3);
      }
      const left = 1 - crumb.age / crumb.life;
      if (left <= 0) {
        this.crumbs[i] = null;
        this.active--;
      }
      this.dummy.position.copy(crumb.position);
      this.dummy.rotation.set(0, crumb.spin, 0);
      this.dummy.scale.setScalar(left <= 0 ? 0 : crumb.size * Math.min(1, left * 3));
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = this.active > 0;
  }

  clear(): void {
    this.crumbs.fill(null);
    this.active = 0;
    this.mesh.visible = false;
  }
}
