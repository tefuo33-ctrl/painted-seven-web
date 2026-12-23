// Модели предметов (public/models/items/<id>.glb): каждая загружается один раз — для показа на столе,
// в своей руке (firstPerson.ts) и для значков в ячейках (itemIcons.ts).

import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ItemId } from '../engine';
import { createLoader } from './loader';
import { type ShineLook, matte, shiny } from './shine';

const FILES: Record<ItemId, string> = {
  ITEM_BLINDFOLD: 'blindfold',
  ITEM_ENVELOPE: 'envelope',
  ITEM_WHISKEY: 'whiskey',
  ITEM_CIGAR: 'cigar',
  ITEM_MONOCLE: 'monocle',
  ITEM_CHESS_KNIGHT: 'chess_knight',
  ITEM_PINK_GLASSES: 'pink_glasses',
  ITEM_CARD_PRESS: 'card_press',
  ITEM_PISTOL: 'pistol',
};

const models = new Map<ItemId, Promise<GLTF | null>>();

/** Модель предмета; null — не загрузилась (следующий запрос попробует снова). */
export function loadItemModel(item: ItemId): Promise<GLTF | null> {
  let model = models.get(item);
  if (!model) {
    model = createLoader()
      .loadAsync(`${import.meta.env.BASE_URL}models/items/${FILES[item]}.glb`)
      .catch((error) => {
        console.warn(`Модель предмета ${item} не загрузилась`, error);
        models.delete(item);
        return null;
      });
    models.set(item, model);
  }
  return model;
}

/** Блестящие материалы моделей по названию (первое подходящее); остальное — матовое: дерево, бумага, ткань. */
const SHINY: [RegExp, ShineLook & { tint?: [number, number, number]; opacity?: number }][] = [
  // Хрусталь бокалов прозрачнее: при 0,38 бокал был молочным и виски внутри не было видно.
  [/crystal/i, { metalness: 0, roughness: 0.12, reflect: 1.5, glass: true, opacity: 0.2 }],
  [/clearglass/i, { metalness: 0, roughness: 0.1, reflect: 1.6, glass: true, opacity: 0.16 }],
  // Линзы очков: розовые, но глаза за ними видны.
  [/transparentpink/i, { metalness: 0, roughness: 0.12, reflect: 1.1, glass: true, opacity: 0.34 }],
  [/amberglass/i, { metalness: 0, roughness: 0.14, reflect: 1.5, glass: true, tint: [1, 0.9, 0.3] }],
  [/liquid/i, { metalness: 0, roughness: 0.25, reflect: 0.6, tint: [1.05, 0.9, 0.25] }],
  [/bronze/i, { metalness: 0.8, roughness: 0.42, reflect: 1.8 }],
  [/gold/i, { metalness: 0.86, roughness: 0.36, reflect: 2.2, tint: [0.95, 1.12, 0.75] }],
  [/silver/i, { metalness: 0.9, roughness: 0.32, reflect: 1.2 }],
  [/darkmetal|ashtray/i, { metalness: 0.7, roughness: 0.45, reflect: 1.6 }],
  [/wax|framematerial|temples/i, { metalness: 0, roughness: 0.4, reflect: 0.6 }],
];

/** Общий материал на каждый материал модели (цвет — в вершинах). */
const MATERIALS = new Map<string, THREE.Material>();
/** Предметы и так тёмные — их не затемняем (конь почти чёрный, затемнённый терялся на сукне). */
const NO_DARKEN = new Set<ItemId>(['ITEM_CHESS_KNIGHT']);
export function itemMaterial(source: THREE.Material, item: ItemId): THREE.Material {
  let material = MATERIALS.get(source.uuid);
  if (!material) {
    const standard = source.clone() as THREE.MeshStandardMaterial;
    if (standard.isMeshStandardMaterial) {
      const look = SHINY.find(([name]) => name.test(source.name))?.[1];
      if (look) {
        shiny(standard, look);
        if (look.tint) standard.color.multiply(new THREE.Color(...look.tint));
        if (look.opacity !== undefined) standard.opacity = look.opacity;
      } else {
        standard.roughness = Math.max(standard.roughness, 0.85);
        standard.metalness = 0;
        matte(standard);
      }
      // Карта под прессом — той же яркости, что настоящие карты на столе.
      // Стекло и жидкость (прозрачные) не затемняем — иначе мутнеют; металл держит в узде потолок яркости (shine.ts).
      if (!look && !NO_DARKEN.has(item) && !standard.transparent && !/cardsurface/i.test(source.name)) standard.color.multiplyScalar(0.8);
      if (/flame/i.test(source.name)) standard.emissiveIntensity = 3; // огонёк зажигалки — ярче всего вокруг
      // Стекло не пишет глубину: стенки бокала не закрывают друг друга и жидкость внутри.
      if (standard.transparent && /glass|crystal|transparentpink/i.test(source.name)) standard.depthWrite = false;
    }
    material = standard;
    MATERIALS.set(source.uuid, material);
  }
  return material;
}

/** Подготовить копию модели к показу: свои материалы, порядок прозрачных частей. */
export function dressItem(model: THREE.Object3D, item: ItemId, shadow: boolean): void {
  model.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = shadow;
    mesh.receiveShadow = false;
    mesh.material = itemMaterial(mesh.material as THREE.Material, item);
    // Прозрачные: сначала жидкость, потом стекло вокруг неё.
    if ((mesh.material as THREE.Material).transparent) mesh.renderOrder = /liquid|stream/i.test((mesh.material as THREE.Material).name) ? 1 : 2;
  });
}
