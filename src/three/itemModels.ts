// Модели предметов (public/models/items/<id>.glb): каждая загружается один раз — для показа на столе,
// в своей руке (firstPerson.ts) и для значков в ячейках (itemIcons.ts).

import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ItemId } from '../engine';
import { createLoader } from './loader';

const FILES: Record<ItemId, string> = {
  ITEM_BLINDFOLD: 'blindfold',
  ITEM_ENVELOPE: 'envelope',
  ITEM_WHISKEY: 'whiskey',
  ITEM_CIGAR: 'cigar',
  ITEM_MONOCLE: 'monocle',
  ITEM_CHESS_KNIGHT: 'chess_knight',
  ITEM_PINK_GLASSES: 'pink_glasses',
  ITEM_CARD_PRESS: 'card_press',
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

/** Общий матовый материал на каждый материал модели (цвет — в вершинах). */
const MATERIALS = new Map<string, THREE.Material>();
/** Предметы и так тёмные — их не затемняем (конь почти чёрный, затемнённый терялся на сукне). */
const NO_DARKEN = new Set<ItemId>(['ITEM_CHESS_KNIGHT']);
export function itemMaterial(source: THREE.Material, item: ItemId): THREE.Material {
  let material = MATERIALS.get(source.uuid);
  if (!material) {
    const standard = source.clone() as THREE.MeshStandardMaterial;
    if (standard.isMeshStandardMaterial) {
      // Стекло и жидкость (прозрачные) не затемняем — иначе мутнеют; блик лампы приглушён меньше.
      standard.roughness = Math.max(standard.roughness, standard.transparent ? 0.6 : 0.85);
      standard.metalness = 0;
      // Карта под прессом — той же яркости, что настоящие карты на столе.
      if (!NO_DARKEN.has(item) && !standard.transparent && !/cardsurface/i.test(source.name)) standard.color.multiplyScalar(0.8);
      // Стекло не пишет глубину: стенки бокала не закрывают друг друга и жидкость внутри.
      if (standard.transparent && /glass|crystal|transparentpink/i.test(source.name)) standard.depthWrite = false;
      // Хрусталь бокалов прозрачнее: при 0,38 бокал был молочным и виски внутри не было видно.
      if (/crystal/i.test(source.name)) standard.opacity = Math.min(standard.opacity, 0.22);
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
    // Матово и чуть темнее: светлые кубики (стекло, золото, ткань) под лампой над столом
    // засвечивались в слепящее пятно.
    mesh.material = itemMaterial(mesh.material as THREE.Material, item);
    // Прозрачные: сначала жидкость, потом стекло вокруг неё.
    if ((mesh.material as THREE.Material).transparent) mesh.renderOrder = /liquid|stream/i.test((mesh.material as THREE.Material).name) ? 1 : 2;
  });
}
