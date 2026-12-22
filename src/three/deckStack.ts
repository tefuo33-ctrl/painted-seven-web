// Колода на столе — один предмет в трёх размерах, как на картинках Тима: полная, средняя и последние карты.
// Крупные кремовые слои со ступенчатыми углами, сверху — обычная рубашка. Пока колоду тасуют, несут или раздают
// с руки, показываются сами карты (см. TableView.showDeck).

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CARD_H, CARD_T, CARD_W, Card3D } from './card3d';
import { retro } from './gfx';

/** Размеры колоды: сколько в ней слоёв и начиная с какого числа карт она такая. */
const SIZES = [
  { from: 25, layers: 9 },
  { from: 9, layers: 5 },
  { from: 1, layers: 2 },
];
const LAYER = 0.036;
/** Срезанный угол — один «пиксель» карты. */
const NOTCH = 0.045;
const CREAM = new THREE.Color(0xe6d6b6);
const TAN = new THREE.Color(0xb99f74);

function buildLayers(layers: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < layers; i++) {
    const tan = i % 2 === 1;
    const inset = tan ? 0.018 : 0; // тёмные слои чуть утоплены — бок колоды рельефный
    for (const [w, d] of [[CARD_W - inset, CARD_H - inset - NOTCH * 2], [CARD_W - inset - NOTCH * 2, CARD_H - inset]]) {
      const box = new THREE.BoxGeometry(w, LAYER, d);
      box.translate(0, (i + 0.5) * LAYER, 0);
      const color = tan ? TAN : CREAM;
      const colors = new Float32Array(box.getAttribute('position').count * 3);
      for (let k = 0; k < colors.length; k += 3) color.toArray(colors, k);
      box.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      parts.push(box);
    }
  }
  return mergeGeometries(parts);
}

export class DeckStack {
  readonly group = new THREE.Group();
  /** Высота верхней карты над столом (в координатах сцены). */
  top = 0;
  private sizes: THREE.Mesh[];
  private cover = new Card3D();

  constructor() {
    const material = retro(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    this.sizes = SIZES.map(({ layers }) => {
      const mesh = new THREE.Mesh(buildLayers(layers), material);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.visible = false;
      this.group.add(mesh);
      return mesh;
    });
    this.cover.mesh.castShadow = false;
    this.cover.mesh.rotation.x = Math.PI / 2; // рубашкой вверх
    this.group.add(this.cover.mesh);
    this.group.visible = false;
  }

  /** Показать колоду из `count` карт (0 — убрать). */
  show(count: number, position: THREE.Vector3, yaw: number, scale: number): void {
    const size = SIZES.findIndex(({ from }) => count >= from);
    this.group.visible = size >= 0;
    if (size < 0) return;
    this.sizes.forEach((mesh, i) => (mesh.visible = i === size));
    const height = SIZES[size].layers * LAYER;
    this.group.position.set(position.x, 0.012, position.z);
    this.group.rotation.y = yaw;
    this.group.scale.setScalar(scale);
    this.cover.mesh.position.y = height + CARD_T / 2;
    this.top = 0.012 + (height + CARD_T) * scale;
  }
}
