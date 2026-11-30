// Персонаж за столом: один и тот же для всех игроков и ботов — кубическая модель
// public/models/characters/male_base.glb (метры, рост ≈ 1.75 м, смотрит на +Z; описание частей и вещей —
// male_base.json рядом). Части тела — «пустышки»-шарниры M_pelvis, M_torso, M_head, M_thigh_R … :
// чтобы посадить персонажа, бёдра поворачиваются вперёд, голени — вниз.

import * as THREE from 'three';
import { createLoader } from './loader';
import { METRE } from './table';

export * from '../shared/skin';
import type { Skin } from '../shared/skin';

const BASE = `${import.meta.env.BASE_URL}models/characters/male_base`;

/** Высота бёдер над полом, когда персонаж сидит (м): на сиденье стула с небольшим утоплением. */
const HIP_HEIGHT = 0.5;
/** Высота шарнира бёдер у стоящего персонажа (м). */
const STANDING_HIP = 0.56;
/** Персонаж чуть меньше натуральной величины: за столом шириной 2.2 м четверо в полный рост тесны. */
const SCALE = 0.85;

interface Template {
  scene: THREE.Object3D;
}

let template: Promise<Template | null> | null = null;

/** Загрузить модель один раз: скрыть вещи, которые не надеты по умолчанию (другие пиджаки, эмоции…). */
function loadTemplate(): Promise<Template | null> {
  if (!template) {
    template = Promise.all([
      createLoader().loadAsync(`${BASE}.glb`),
      fetch(`${BASE}.json`).then((response) => response.json() as Promise<{ items: { objects: string[]; default: boolean }[] }>),
    ])
      .then(([gltf, info]) => {
        const hidden = new Set<string>();
        for (const item of info.items) if (!item.default) for (const name of item.objects) hidden.add(name);
        gltf.scene.traverse((object) => {
          if (hidden.has(object.name)) object.visible = false;
          const mesh = object as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          const material = mesh.material as THREE.MeshStandardMaterial;
          // Матовые материалы: полированные давали бы слепящие блики от лампы над столом.
          if (material.isMeshStandardMaterial) {
            material.roughness = Math.max(material.roughness, 0.7);
            material.metalness = 0;
          }
        });
        return { scene: gltf.scene };
      })
      .catch((error) => {
        console.warn('Персонаж не загрузился — за столом никого не будет', error);
        return null;
      });
  }
  return template;
}

export class Character {
  readonly group = new THREE.Group();
  /** Точка у кистей: отсюда расходится веер карт. */
  readonly handAnchor = new THREE.Object3D();
  /** Модель в метрах → в единицах игры; развёрнута лицом к столу. */
  private root = new THREE.Group();
  private joints = new Map<string, THREE.Object3D>();
  private torsoY = 0;
  private targetYaw = 0;
  private throwTime = 1;
  private nodTime = 1;
  private phase = Math.random() * 10;

  /** `skin` больше не влияет на внешность: персонаж один на всех (параметр оставлен для совместимости). */
  constructor(_skin?: Skin, seated = true) {
    this.root.scale.setScalar(METRE * SCALE);
    // Модель смотрит на +Z, а за столом «вперёд» — это -Z.
    this.root.rotation.y = Math.PI;
    this.root.position.y = seated ? (HIP_HEIGHT - STANDING_HIP * SCALE) * METRE : 0;
    this.group.add(this.root);
    // Веер — перед грудью, у кистей (в метрах модели).
    this.handAnchor.position.set(-0.12, 0.8, 0.34);
    this.root.add(this.handAnchor);
    void loadTemplate().then((loaded) => {
      if (!loaded) return;
      const model = loaded.scene.clone(true);
      this.root.add(model);
      model.traverse((object) => {
        if (object.name.startsWith('M_') && !(object as THREE.Mesh).isMesh) this.joints.set(object.name, object);
      });
      this.torsoY = this.joint('M_torso').position.y;
      if (seated) {
        this.joint('M_thigh_L').rotation.x = -1.3;
        this.joint('M_thigh_R').rotation.x = -1.3;
        this.joint('M_shin_L').rotation.x = 1.22;
        this.joint('M_shin_R').rotation.x = 1.22;
      }
    });
  }

  /** Внешность больше не меняется (гардероба нет): метод оставлен, чтобы не ломать вызовы. */
  setSkin(_skin: Skin): void {}

  /** Запасной «шарнир», пока модель грузится: с ним можно работать, он ни на что не влияет. */
  private dummy = new THREE.Object3D();

  private joint(name: string): THREE.Object3D {
    return this.joints.get(name) ?? this.dummy;
  }

  /** Повернуть голову к точке (в координатах сцены). */
  lookAt(point: THREE.Vector3): void {
    const local = this.group.worldToLocal(point.clone());
    this.targetYaw = THREE.MathUtils.clamp(Math.atan2(-local.x, -local.z), -1.1, 1.1);
  }

  /** Движение руки при броске карты. */
  throwCard(): void {
    this.throwTime = 0;
  }

  /** Кивок, когда персонаж берёт взятку. */
  nod(): void {
    this.nodTime = 0;
  }

  update(time: number, delta: number): void {
    if (this.joints.size === 0) return;
    const t = time + this.phase;
    // Лёгкое дыхание и покачивание.
    const torso = this.joint('M_torso');
    torso.rotation.z = Math.sin(t * 0.5) * 0.012;
    torso.position.y = this.torsoY + Math.sin(t * 1.3) * 0.004;

    const head = this.joint('M_head');
    head.rotation.y += (this.targetYaw - head.rotation.y) * Math.min(1, delta * 5);
    this.nodTime = Math.min(1, this.nodTime + delta / 0.6);
    head.rotation.x = Math.sin(this.nodTime * Math.PI) * 0.35 + Math.sin(t * 0.7) * 0.02;

    this.throwTime = Math.min(1, this.throwTime + delta / 0.45);
    this.joint('M_upperarm_R').rotation.x = -Math.sin(this.throwTime * Math.PI) * 0.55;
  }
}
