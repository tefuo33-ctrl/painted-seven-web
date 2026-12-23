// Предметы игроков на столе: у каждого справа три круга, и на них стоит то, что у него есть. Видно всем.
// Применил — предмет с круга уходит (его анимацию показывает itemFx.ts), получил новый — опускается на круг.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ItemId } from '../engine';
import { dressItem, loadItemModel } from './itemModels';
import { ITEM_SLOTS, ITEM_SLOT_RADIUS, METRE, seatPoint } from './table';

/** Лишнее для предмета, который просто стоит: бокалы, струя, дым, длинные ленты повязки. */
const HIDDEN: Partial<Record<ItemId, RegExp>> = {
  ITEM_WHISKEY: /Glass_Left|Glass_Right|Liquid_Left|Liquid_Right|Pour_Stream/,
  ITEM_CIGAR: /Smoke|Flame/,
  ITEM_BLINDFOLD: /Knot|_End|_Tie_/,
  ITEM_CARD_PRESS: /^CardPress_Card$/,
  ITEM_MONOCLE: /Chain_Link_(0[5-9]|1\d)|Chain_End/,
};
/** Поза на столе — первый кадр этого клипа (в самой модели они висят в воздухе или стоят на ребре). */
const REST_CLIP: Partial<Record<ItemId, string>> = {
  ITEM_WHISKEY: 'Whiskey_Uncork', // пробка ещё на бутылке
  ITEM_MONOCLE: 'Monocle_PickUp',
  ITEM_PINK_GLASSES: 'PinkGlasses_PickUp',
};
/**
 * Части, которые на круге лежат иначе, чем в модели: середина части — в точку `at` (м), `turn` — вокруг вертикали,
 * `tilt` — наклон. Сигара тлеющим концом в пепельнице, другим — на её краю; зажигалка стоит рядом.
 */
const REST_PARTS: Partial<Record<ItemId, { node: string; at: [number, number, number]; scale?: number; turn?: number; tilt?: number }[]>> = {
  ITEM_CIGAR: [
    { node: 'Cigar_Ashtray', at: [-0.025, 0.015, 0] },
    { node: 'Cigar_Body', at: [0.021, 0.038, 0], scale: 0.65, turn: Math.PI, tilt: 0.23 },
    { node: 'Cigar_Lighter_Body', at: [0.06, 0.036, 0.058], scale: 0.72 },
  ],
};
/** Плоские предметы чуть наклонены к игроку, иначе с его места они — тонкая полоска. Очки лежат стёклами вниз, дужки сложены сверху. */
const LEAN: Partial<Record<ItemId, number>> = { ITEM_BLINDFOLD: -Math.PI / 2, ITEM_MONOCLE: 0.5, ITEM_PINK_GLASSES: 1.72, ITEM_PISTOL: -Math.PI / 2 };
/**
 * На столе предметы сложены (просьба Тима): у очков дужки крест-накрест, у повязки крылья подвёрнуты на середину.
 * Часть → поворот вокруг вертикали модели, затем в плоскости предмета (`cross`), и сдвиг от своего места (м).
 */
const FOLDED: Partial<Record<ItemId, Record<string, { turn: number; cross?: number; shift: [number, number, number] }>>> = {
  ITEM_PINK_GLASSES: {
    PinkGlasses_Temple_Left: { turn: Math.PI / 2, cross: 0.2, shift: [0, 0, -0.004] },
    PinkGlasses_Temple_Right: { turn: -Math.PI / 2, cross: -0.2, shift: [0, 0, -0.016] },
  },
  ITEM_BLINDFOLD: {
    Blindfold_Left_Wing: { turn: Math.PI, shift: [0, 0, 0.031] },
    Blindfold_Right_Wing: { turn: Math.PI, shift: [0, 0, 0.031] },
  },
};
const APPEAR = 0.45;
const LEAVE = 0.3;

const templates = new Map<ItemId, Promise<THREE.Group | null>>();

/** Обычные числа вместо упакованных: иначе геометрии разных частей не склеить. */
function plain(source: THREE.BufferGeometry, name: string, size: number, fill: number): THREE.BufferAttribute {
  const from = source.getAttribute(name);
  const count = source.getAttribute('position').count;
  const out = new Float32Array(count * size).fill(fill);
  if (from) for (let i = 0; i < count; i++) for (let k = 0; k < Math.min(size, from.itemSize); k++) out[i * size + k] = from.getComponent(i, k);
  return new THREE.BufferAttribute(out, size);
}

/** Предмет «как стоит на столе»: части склеены по материалам, середина в нуле, низ на сукне, по размеру круга. */
function template(item: ItemId): Promise<THREE.Group | null> {
  let ready = templates.get(item);
  if (!ready) {
    ready = loadItemModel(item).then((gltf) => {
      if (!gltf) {
        templates.delete(item); // не загрузилась — в следующий раз попробуем снова
        return null;
      }
      const model = gltf.scene.clone(true);
      dressItem(model, item, false);
      const clip = REST_CLIP[item] && THREE.AnimationClip.findByName(gltf.animations, REST_CLIP[item]!);
      if (clip) {
        const mixer = new THREE.AnimationMixer(model);
        mixer.clipAction(clip).play();
        mixer.update(0);
      }
      for (const [name, fold] of Object.entries(FOLDED[item] ?? {})) {
        const node = model.getObjectByName(name);
        if (!node) continue;
        node.quaternion.setFromEuler(new THREE.Euler(0, fold.turn, 0)).premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, fold.cross ?? 0)));
        node.position.add(new THREE.Vector3(...fold.shift));
      }
      model.updateMatrixWorld(true);
      const moved = new Map<THREE.Object3D, THREE.Matrix4>();
      for (const rest of REST_PARTS[item] ?? []) {
        const node = model.getObjectByName(rest.node);
        if (!node) continue;
        const middle = new THREE.Box3();
        node.traverse((object) => {
          if ((object as THREE.Mesh).isMesh && !HIDDEN[item]?.test(object.name)) middle.expandByObject(object);
        });
        const c = middle.getCenter(new THREE.Vector3());
        const matrix = new THREE.Matrix4()
          .makeTranslation(...rest.at)
          .multiply(new THREE.Matrix4().makeRotationZ(rest.tilt ?? 0))
          .multiply(new THREE.Matrix4().makeRotationY(rest.turn ?? 0))
          .multiply(new THREE.Matrix4().makeScale(rest.scale ?? 1, rest.scale ?? 1, rest.scale ?? 1))
          .multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
        node.traverse((object) => moved.set(object, matrix));
      }
      const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
      model.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh || HIDDEN[item]?.test(mesh.name) || HIDDEN[item]?.test(mesh.parent?.name ?? '')) return;
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', plain(mesh.geometry, 'position', 3, 0));
        geometry.setAttribute('normal', plain(mesh.geometry, 'normal', 3, 0));
        geometry.setAttribute('color', plain(mesh.geometry, 'color', 4, 1));
        geometry.setAttribute('uv', plain(mesh.geometry, 'uv', 2, 0));
        if (mesh.geometry.index) geometry.setIndex(Array.from(mesh.geometry.index.array));
        else geometry.setIndex(Array.from({ length: geometry.getAttribute('position').count }, (_, i) => i));
        geometry.applyMatrix4(mesh.matrixWorld);
        if (LEAN[item]) geometry.rotateX(LEAN[item]!);
        const rest = moved.get(mesh);
        if (rest) geometry.applyMatrix4(rest);
        const material = mesh.material as THREE.Material;
        parts.set(material, [...(parts.get(material) ?? []), geometry]);
      });
      const group = new THREE.Group();
      for (const [material, list] of parts) {
        const merged = mergeGeometries(list);
        if (!merged) continue;
        const mesh = new THREE.Mesh(merged, material);
        mesh.castShadow = true;
        if (material.transparent) mesh.renderOrder = /liquid/i.test(material.name) ? 1 : 2;
        group.add(mesh);
      }
      const box = new THREE.Box3().setFromObject(group);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const fit = Math.min(1, (ITEM_SLOT_RADIUS * 1.9) / Math.max(size.x, size.z));
      for (const mesh of group.children) (mesh as THREE.Mesh).geometry.translate(-center.x, -box.min.y, -center.z).scale(fit, fit, fit);
      return group;
    });
    templates.set(item, ready);
  }
  return ready;
}

interface Standing {
  item: ItemId;
  root: THREE.Group;
  age: number;
  leaving: number;
  /** Только что получен (а не стоял при загрузке). */
  fresh: boolean;
}

export class ItemShelf {
  readonly group = new THREE.Group();
  /** Новый предмет опустился на круг (не при загрузке стола). */
  onLand: (at: THREE.Vector3) => void = () => {};
  private synced = false;
  private slots: (Standing | null)[][] = [0, 1, 2, 3].map(() => ITEM_SLOTS.map(() => null));
  private gone: Standing[] = [];

  /** Что у кого есть (по местам). Предмет не прыгает с круга на круг, когда соседний применили. */
  sync(items: ItemId[][]): void {
    this.slots.forEach((slots, seat) => {
      const left = (items[seat] ?? []).slice(0, slots.length);
      slots.forEach((standing, i) => {
        if (!standing) return;
        const at = left.indexOf(standing.item);
        if (at >= 0) left.splice(at, 1);
        else {
          this.gone.push(standing);
          slots[i] = null;
        }
      });
      for (const item of left) {
        const free = slots.indexOf(null);
        if (free >= 0) slots[free] = this.put(item, seat, free, this.synced);
      }
    });
    this.synced = true;
  }

  /** Новая партия: то, что на кругах с самого начала, — не награда. */
  restart(): void {
    this.synced = false;
  }

  /** Предметы, которые спокойно стоят: по ним изредка проходит блик. */
  resting(): THREE.Object3D[] {
    return this.slots.flatMap((slots) => slots.filter((s): s is Standing => !!s?.root.visible && s.age > APPEAR).map((s) => s.root));
  }

  /** Насколько стоит предмет на круге (0…1) — для тени под ним. */
  presence(seat: number, slot: number): number {
    const standing = this.slots[seat][slot];
    return standing?.root.visible ? Math.min(1, standing.age / APPEAR) : 0;
  }

  private put(item: ItemId, seat: number, slot: number, fresh: boolean): Standing {
    const root = new THREE.Group();
    const [right, fromCenter] = ITEM_SLOTS[slot];
    root.position.copy(seatPoint(seat, right, 0, fromCenter));
    root.visible = false;
    this.group.add(root);
    const standing: Standing = { item, root, age: 0, leaving: 0, fresh };
    void template(item).then((model) => {
      if (!model) return;
      root.add(model.clone());
      root.visible = true;
      standing.age = 0;
    });
    return standing;
  }

  update(delta: number): void {
    for (const slots of this.slots) {
      for (const standing of slots) {
        if (!standing?.root.visible || standing.age > APPEAR) continue;
        standing.age += delta;
        const k = Math.min(1, standing.age / APPEAR);
        const rest = (1 - k) ** 3;
        standing.root.position.y = rest * 1.2;
        standing.root.scale.setScalar(METRE * (1 - rest));
        if (k >= 1 && standing.fresh) {
          standing.fresh = false;
          this.onLand(standing.root.position);
        }
      }
    }
    this.gone = this.gone.filter((standing) => {
      standing.leaving += delta;
      standing.root.scale.setScalar(METRE * Math.max(0.0001, 1 - standing.leaving / LEAVE));
      if (standing.leaving < LEAVE) return true;
      standing.root.removeFromParent();
      return false;
    });
  }
}
