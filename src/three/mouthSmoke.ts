// Дым изо рта после затяжки: серые кубики (тот же стиль, что дым огонька в cigarSmoke.ts) вылетают
// изо рта вперёд и чуть вверх, замедляются, расходятся, растут и тают. Пул кубиков создаётся один раз;
// пока выдоха нет, update ничего не делает и ничего не создаёт.
// Координаты — мировые (сцена): дым — дети группы, которая стоит в начале координат сцены.

import * as THREE from 'three';

/** Размер кубика, в единицах игры (≈ 2 см, чуть крупнее дыма огонька: дым изо рта гуще). */
const CUBE = 0.15;
const POOL = 14;
const COLORS = [0x77726e, 0x938e89, 0xb0aaa3, 0x968878];
/** Выдох: столько кубиков, с таким промежутком (с), живут столько (с). */
const EXHALE_COUNT = 11;
const EXHALE_STAGGER = 0.09;
const LIFE = 2.4;
const ALPHA = 0.8;

interface Cube {
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  age: number;
  life: number;
  from: THREE.Vector3;
  velocity: THREE.Vector3;
  grow: number;
  phase: number;
  alive: boolean;
}

export class MouthSmoke {
  readonly group = new THREE.Group();
  private cubes: Cube[] = [];
  private active = 0;
  private left = 0;
  private timer = 0;
  private readonly mouth = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();

  constructor() {
    const box = new THREE.BoxGeometry(CUBE, CUBE, CUBE);
    for (let i = 0; i < POOL; i++) {
      const material = new THREE.MeshStandardMaterial({
        color: COLORS[i % COLORS.length],
        roughness: 1,
        metalness: 0,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(box, material);
      mesh.visible = false;
      mesh.renderOrder = 3;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.cubes.push({ mesh, material, age: 0, life: 1, from: new THREE.Vector3(), velocity: new THREE.Vector3(), grow: 0, phase: 0, alive: false });
    }
  }

  /** Выдохнуть: из точки рта `mouth` в сторону `forward` (мир; forward — куда смотрит лицо). */
  exhale(mouth: THREE.Vector3, forward: THREE.Vector3): void {
    this.mouth.copy(mouth);
    this.forward.copy(forward).setY(0).normalize();
    this.left = EXHALE_COUNT;
    this.timer = 0;
  }

  /** Рот сдвинулся (голова качнулась) — следующие кубики вылетают из нового места. */
  follow(mouth: THREE.Vector3, forward: THREE.Vector3): void {
    if (this.left <= 0) return;
    this.mouth.copy(mouth);
    this.forward.copy(forward).setY(0).normalize();
  }

  get busy(): boolean {
    return this.left > 0 || this.active > 0;
  }

  private spawn(index: number): void {
    const c = this.cubes.find((q) => !q.alive);
    if (!c) return;
    const r = Math.random;
    c.alive = true;
    this.active++;
    c.age = 0;
    c.life = LIFE * (0.8 + r() * 0.4);
    c.from.copy(this.mouth);
    // Первые кубики — плотной струёй вперёд, последние — слабее, сразу вверх.
    const strength = 1 - index / EXHALE_COUNT;
    const speed = 0.3 + strength * 0.6 + r() * 0.15;
    const side = (r() - 0.5) * 0.5;
    c.velocity
      .copy(this.forward)
      .multiplyScalar(speed)
      .add(this.tmp.set(-this.forward.z * side, 0.15 + r() * 0.15, this.forward.x * side));
    c.grow = 0.6 + r() * 0.6;
    c.phase = r() * Math.PI * 2;
    c.mesh.rotation.set(0, r() * Math.PI, 0);
    c.mesh.visible = true;
  }

  update(delta: number): void {
    if (this.left <= 0 && this.active === 0) return;
    if (this.left > 0) {
      this.timer -= delta;
      if (this.timer <= 0) {
        this.spawn(EXHALE_COUNT - this.left);
        this.left--;
        this.timer = EXHALE_STAGGER * (0.7 + Math.random() * 0.6);
      }
    }
    for (const c of this.cubes) {
      if (!c.alive) continue;
      c.age += delta;
      const k = c.age / c.life;
      if (k >= 1) {
        c.alive = false;
        this.active--;
        c.mesh.visible = false;
        c.material.opacity = 0;
        continue;
      }
      // Вперёд — с затуханием (воздух тормозит струю), вверх — всё время, тёплый дым поднимается.
      const t = c.age;
      const pushed = (1 - Math.exp(-1.6 * t)) / 1.6;
      const wobble = Math.sin(c.phase + t * 2.4) * 0.05;
      c.mesh.position.set(
        c.from.x + c.velocity.x * pushed + wobble * this.forward.z,
        c.from.y + c.velocity.y * pushed + 0.3 * t,
        c.from.z + c.velocity.z * pushed - wobble * this.forward.x,
      );
      c.mesh.scale.setScalar(1 + c.grow * k);
      const fadeIn = Math.min(1, k / 0.08);
      c.material.opacity = ALPHA * fadeIn * (1 - k) * (1 - k * 0.3);
    }
  }

  dispose(): void {
    for (const c of this.cubes) c.material.dispose();
    (this.cubes[0]?.mesh.geometry as THREE.BufferGeometry | undefined)?.dispose();
    this.cubes = [];
    this.group.removeFromParent();
  }
}
