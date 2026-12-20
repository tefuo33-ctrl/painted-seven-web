// Дым сигары: несколько кубиков (пул, без создания геометрии каждый кадр) выходят из тлеющего конца
// (узел Cigar_Ember модели), поднимаются с разной скоростью, слегка расходятся в стороны, чуть растут
// и тают. Дым целиком привязан к огоньку: позиция кубика = где огонёк сейчас + его собственный путь,
// поэтому дым идёт вместе с сигарой, когда её берут, подносят ко рту и кладут.
//
// Состояния: погашена (дыма нет) → тлеет (1–2 лёгких кубика) → затяжка (группа из 6 кубиков) → снова тлеет.
// Координаты — в системе модели (метры, ось Y вверх), как у GLB предмета.

import * as THREE from 'three';

/** Размер кубика дыма, м (чуть крупнее кубика модели — иначе с игровой камеры не видно). */
const CUBE = 0.016;
const POOL = 12;
/** Оттенки: тёмно-серый, серый, светло-серый, тёплый серо-коричневый (не белый). */
const COLORS = [0x77726e, 0x938e89, 0xb0aaa3, 0x968878];
/** Тлеет: новый кубик раз в столько секунд, живёт столько. */
const IDLE_EVERY = 0.75;
const IDLE_LIFE = 2.2;
const IDLE_ALPHA = 0.6;
/** Затяжка: столько кубиков с таким промежутком. */
const PUFF_COUNT = 6;
const PUFF_STAGGER = 0.13;
const PUFF_LIFE = 2.0;
const PUFF_ALPHA = 0.85;

/** Одна геометрия на все кубики всех сигар (не освобождается — она одна). */
let sharedBox: THREE.BoxGeometry | null = null;

interface Puff {
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  age: number;
  life: number;
  alpha: number;
  rise: number;
  drift: THREE.Vector2;
  wobble: number;
  phase: number;
  grow: number;
  alive: boolean;
}

export class CigarSmoke {
  private puffs: Puff[] = [];
  private lit = false;
  private idleTimer = 0;
  private burst = 0;
  private burstTimer = 0;
  private readonly at = new THREE.Vector3();

  /**
   * @param model — корень модели предмета (дым — его дети, в той же системе координат);
   * @param ember — узел огонька (Cigar_Ember), откуда выходит дым.
   */
  constructor(private readonly model: THREE.Object3D, private readonly ember: THREE.Object3D) {
    sharedBox ??= new THREE.BoxGeometry(CUBE, CUBE, CUBE);
    for (let i = 0; i < POOL; i++) {
      const material = new THREE.MeshStandardMaterial({
        color: COLORS[i % COLORS.length],
        roughness: 1,
        metalness: 0,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(sharedBox, material);
      mesh.visible = false;
      mesh.renderOrder = 3;
      mesh.castShadow = false;
      model.add(mesh);
      this.puffs.push({ mesh, material, age: 0, life: 1, alpha: 0, rise: 0, drift: new THREE.Vector2(), wobble: 0, phase: 0, grow: 0, alive: false });
    }
  }

  /** Зажгли / погасили. Погашенная — новых кубиков нет, летящие дотаивают. */
  setLit(lit: boolean): void {
    this.lit = lit;
    if (!lit) this.burst = 0;
  }

  /** Затяжка: заметная группа кубиков. */
  puff(): void {
    if (!this.lit) return;
    this.burst = PUFF_COUNT;
    this.burstTimer = 0;
  }

  private spawn(strong: boolean): void {
    const p = this.puffs.find((q) => !q.alive);
    if (!p) return;
    const r = Math.random;
    p.alive = true;
    p.age = 0;
    p.life = (strong ? PUFF_LIFE : IDLE_LIFE) * (0.8 + r() * 0.4);
    p.alpha = strong ? PUFF_ALPHA : IDLE_ALPHA;
    p.rise = (strong ? 0.07 : 0.045) * (0.75 + r() * 0.5);
    const a = r() * Math.PI * 2;
    const spread = (strong ? 0.04 : 0.014) * (0.4 + r() * 0.6);
    p.drift.set(Math.cos(a) * spread, Math.sin(a) * spread);
    p.wobble = 0.005 + r() * 0.008;
    p.phase = r() * Math.PI * 2;
    p.grow = strong ? 0.35 + r() * 0.2 : 0.15 + r() * 0.15;
    p.mesh.rotation.set(0, r() * Math.PI, 0);
    p.mesh.visible = true;
  }

  update(delta: number): void {
    if (this.lit) {
      this.idleTimer += delta;
      if (this.idleTimer >= IDLE_EVERY) {
        this.idleTimer = 0;
        if (this.puffs.filter((q) => q.alive).length < 2 || this.burst > 0) this.spawn(false);
      }
    }
    if (this.burst > 0) {
      this.burstTimer -= delta;
      if (this.burstTimer <= 0) {
        this.spawn(true);
        this.burst--;
        this.burstTimer = PUFF_STAGGER * (0.7 + Math.random() * 0.6);
      }
    }
    // Где сейчас огонёк — в системе модели; дым начинается чуть над ним.
    this.model.updateMatrixWorld();
    this.ember.getWorldPosition(this.at);
    this.model.worldToLocal(this.at);
    this.at.y += 0.012;
    for (const p of this.puffs) {
      if (!p.alive) continue;
      p.age += delta;
      const k = p.age / p.life;
      if (k >= 1) {
        p.alive = false;
        p.mesh.visible = false;
        p.material.opacity = 0;
        continue;
      }
      const t = p.age;
      const sway = Math.sin(p.phase + t * 2.3) * p.wobble;
      p.mesh.position.set(
        this.at.x + p.drift.x * t + sway,
        this.at.y + p.rise * t,
        this.at.z + p.drift.y * t + Math.cos(p.phase + t * 1.9) * p.wobble * 0.6,
      );
      p.mesh.scale.setScalar(1 + p.grow * k);
      // Быстро проявляется, потом медленно тает.
      const fadeIn = Math.min(1, k / 0.12);
      p.material.opacity = p.alpha * fadeIn * (1 - k) * (1 - k * 0.3);
    }
  }

  /** Освободить материалы (геометрия общая). */
  dispose(): void {
    for (const p of this.puffs) {
      p.mesh.removeFromParent();
      p.material.dispose();
    }
    this.puffs = [];
  }
}
