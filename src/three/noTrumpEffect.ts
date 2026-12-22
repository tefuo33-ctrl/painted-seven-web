// Бескозырка: перед раздачей над серединой стола вылетает большой значок масти и крутится, как барабан в казино:
// масти мелькают, всё медленнее, последняя замирает — и разбивается на кубики. Они падают на сукно и исчезают.
// Потом идёт обычная раздача (порядок — dealIntro в ui/app.ts).

import * as THREE from 'three';
import type { Suit } from '../engine';
import { QUALITY, gfx } from './gfx';
import { calmMotion } from './roundMood';
import { matte } from './shine';
import { SUIT_HEIGHT } from './suitEffect';

const SUITS: Suit[] = ['spades', 'hearts', 'clubs', 'diamonds'];
/** Сколько длится каждый полуоборот (с): сначала быстро, к концу медленнее — барабан останавливается. */
const TURNS = [0.2, 0.2, 0.2, 0.21, 0.23, 0.27, 0.33, 0.42, 0.54];
/** Почти вдвое больше масти над покером (SUIT_HEIGHT). */
const HEIGHT = SUIT_HEIGHT * 1.9;
/** Середина значка над сукном. */
const CENTER_Y = 0.55 + HEIGHT / 2;
/** Вылетает из середины стола (с). */
const APPEAR = 0.45;
/** Последняя масть замерла и чуть дрожит перед тем, как разбиться. */
const PAUSE = 0.45;
/** Сетка осколков по высоте значка: каждый — 2 × 2 кубика модели. */
const CELLS = 11;
const POOL = CELLS * CELLS;
const GRAVITY = 11;
const LIE = 0.7;
const SHRINK = 0.45;

const UP = new THREE.Vector3(0, 1, 0);
/** Значок стоит лицом к игроку, а свет сверху: без запаса яркости пики и трефы казались чёрными. */
const BRIGHT = new THREE.Color(2.1, 2.1, 2.1);

interface Shard {
  /** Место в значке (высота значка — 1). */
  home: THREE.Vector3;
  color: THREE.Color;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  turn: THREE.Quaternion;
  axis: THREE.Vector3;
  spin: number;
  landed: number;
}

export class NoTrumpEffect {
  readonly group = new THREE.Group();
  private readonly holder = new THREE.Group();
  private readonly mesh: THREE.InstancedMesh;
  private readonly size = new THREE.Vector3();
  private shards: Shard[] = [];
  private shown: Suit | null = null;
  private age = Infinity;
  private broken = false;
  private speed = 1;
  private onBreak: (() => void) | null = null;
  private readonly material = matte(new THREE.MeshLambertMaterial({ vertexColors: true, color: BRIGHT }));
  private readonly dummy = new THREE.Object3D();
  private readonly step = new THREE.Quaternion();

  /** `model` — модель масти (её грузит SuitEffect); null — ещё не загрузилась. */
  constructor(private readonly model: (suit: Suit) => THREE.Object3D | null) {
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), matte(new THREE.MeshLambertMaterial({ color: BRIGHT })), POOL);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    for (let i = 0; i < POOL; i++) this.mesh.setColorAt(i, new THREE.Color(1, 1, 1)); // цвет осколков — сразу в шейдере
    this.holder.visible = false;
    this.group.add(this.holder, this.mesh);
  }

  /** Идёт ли эффект (телефону стоит рисовать плавнее). */
  get playing(): boolean {
    return this.age !== Infinity;
  }

  /** Начать; обещание — когда значок разбился (или показ прервали). `speed` — скорость раздачи из настроек. */
  play(speed = 1): Promise<void> {
    this.clear();
    if (!SUITS.every((suit) => this.model(suit))) return Promise.resolve(); // модели не загрузились — просто без эффекта
    this.age = 0;
    this.speed = THREE.MathUtils.clamp(speed, 0.8, 1.6);
    return new Promise((resolve) => (this.onBreak = resolve));
  }

  clear(): void {
    this.age = Infinity;
    this.broken = false;
    this.shown = null;
    this.holder.visible = this.mesh.visible = false;
    this.holder.clear();
    this.done();
  }

  private done(): void {
    const { onBreak } = this;
    this.onBreak = null;
    onBreak?.();
  }

  update(elapsed: number, camera: THREE.Camera): void {
    if (!this.playing) return;
    const delta = this.broken ? elapsed : elapsed * this.speed;
    this.age += delta;
    if (this.broken) this.fall(delta);
    else if (calmMotion()) this.calm(camera);
    else this.spin(camera);
  }

  private pick(suit: Suit): void {
    if (suit === this.shown) return;
    this.shown = suit;
    this.holder.clear();
    const icon = this.model(suit)!.clone();
    icon.traverse((object) => ((object as THREE.Mesh).material = this.material));
    this.holder.add(icon);
  }

  /** Значок лицом к камере: виден и из-за стола, и сверху. */
  private place(camera: THREE.Camera, angle: number, scale: number, rise = 1): void {
    this.holder.position.set(0, CENTER_Y * rise, 0);
    this.holder.quaternion.copy(camera.quaternion).multiply(this.step.setFromAxisAngle(UP, angle));
    this.holder.scale.setScalar(Math.max(1e-3, HEIGHT * scale));
    this.holder.visible = true;
  }

  private spin(camera: THREE.Camera): void {
    let left = this.age;
    let turn = 0;
    while (turn < TURNS.length && left >= TURNS[turn]) left -= TURNS[turn++];
    const k = turn < TURNS.length ? left / TURNS[turn] : 0;
    // Масть меняется, когда значок повёрнут ребром: подмены не видно.
    this.pick(SUITS[(turn + (k >= 0.5 ? 1 : 0)) % SUITS.length]);
    const angle = turn < TURNS.length ? (k - (k >= 0.5 ? 1 : 0)) * Math.PI : 0;
    const t = Math.min(1, this.age / APPEAR);
    const wait = turn < TURNS.length ? 0 : left / PAUSE;
    // Вылет с лёгким перелётом: чуть выше и крупнее, чем надо, и назад.
    const pop = 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;
    this.place(camera, angle + Math.sin(left * 60) * 0.05 * wait, pop * (1 + 0.08 * wait), pop);
    if (wait >= 1) this.shatter();
  }

  /** Спокойный вариант: масти сменяются без вращения, последняя просто тает. */
  private calm(camera: THREE.Camera): void {
    const k = this.age / 0.7;
    if (k >= 5) return this.clear();
    this.pick(SUITS[Math.min(3, Math.floor(k))]);
    this.place(camera, 0, Math.min(1, k * 2) * Math.min(1, 5 - k));
  }

  private shatter(): void {
    this.shards = this.cut(this.holder.children[0]);
    this.holder.updateWorldMatrix(true, false);
    // Осколки живут в координатах группы (она стоит в центре стола без поворота).
    const many = QUALITY[gfx.quality].sparkles;
    this.shards.forEach((shard, i) => {
      const out = shard.home.clone().applyQuaternion(this.holder.quaternion);
      shard.position.copy(shard.home).applyMatrix4(this.holder.matrix);
      shard.velocity.set(out.x * 3.4 + (Math.random() - 0.5) * 1.3, 0.8 + out.y * 2 + Math.random() * 1.4, out.z * 3.4 + (Math.random() - 0.5) * 2.6);
      shard.turn.copy(this.holder.quaternion);
      shard.axis.randomDirection();
      shard.spin = 3 + Math.random() * 6;
      shard.landed = -1;
      // На слабом качестве часть осколков пропадает сразу: движущихся кубиков меньше.
      if (many < 1 && i % 5 >= Math.ceil(many * 5)) shard.landed = LIE + SHRINK;
      this.mesh.setColorAt(i, shard.color);
    });
    this.mesh.count = this.shards.length;
    this.mesh.instanceColor!.needsUpdate = true;
    this.holder.visible = false;
    this.broken = this.mesh.visible = true;
    this.fall(0);
    this.done();
  }

  private fall(delta: number): void {
    let alive = false;
    this.shards.forEach((shard, i) => {
      let size = 1;
      const floor = 0.03 + this.size.x / 2;
      if (shard.landed < 0) {
        shard.velocity.y -= GRAVITY * delta;
        shard.position.addScaledVector(shard.velocity, delta);
        shard.turn.premultiply(this.step.setFromAxisAngle(shard.axis, shard.spin * delta));
        if (shard.position.y < floor) {
          shard.position.y = floor;
          if (shard.velocity.y < -2.2) {
            shard.velocity.set(shard.velocity.x * 0.5, -shard.velocity.y * 0.24, shard.velocity.z * 0.5);
            shard.spin *= 0.5;
          } else shard.landed = 0;
        }
      } else {
        shard.landed += delta;
        size = 1 - THREE.MathUtils.clamp((shard.landed - LIE) / SHRINK, 0, 1);
      }
      if (size > 0) alive = true;
      this.dummy.position.copy(shard.position);
      this.dummy.quaternion.copy(shard.turn);
      this.dummy.scale.copy(this.size).multiplyScalar(size);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    if (!alive) this.clear();
  }

  /** Разрезать значок на кубики: по сетке смотрим, где у модели есть лицо и какого оно цвета. */
  private cut(model: THREE.Object3D): Shard[] {
    const copy = model.clone();
    copy.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(copy);
    const cell = (box.max.y - box.min.y) / CELLS;
    this.size.set(cell, cell, box.max.z - box.min.z).multiplyScalar(HEIGHT);
    const ray = new THREE.Raycaster();
    const back = new THREE.Vector3(0, 0, -1);
    const shards: Shard[] = [];
    const columns = Math.min(CELLS, Math.ceil((box.max.x - box.min.x) / cell));
    for (let row = 0; row < CELLS; row++) {
      for (let column = 0; column < columns; column++) {
        const x = (column + 0.5 - columns / 2) * cell;
        const y = box.min.y + (row + 0.5) * cell;
        ray.set(new THREE.Vector3(x + cell * 0.07, y + cell * 0.07, box.max.z + 1), back);
        const hit = ray.intersectObject(copy, true)[0];
        if (!hit?.face) continue;
        const colors = (hit.object as THREE.Mesh).geometry.getAttribute('color');
        const color = colors ? new THREE.Color().fromBufferAttribute(colors as THREE.BufferAttribute, hit.face.a) : new THREE.Color(0x8a1c2b);
        shards.push({ home: new THREE.Vector3(x, y, 0), color, position: new THREE.Vector3(), velocity: new THREE.Vector3(), turn: new THREE.Quaternion(), axis: new THREE.Vector3(), spin: 0, landed: -1 });
      }
    }
    return shards;
  }
}


