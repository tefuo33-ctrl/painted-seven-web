// Значки предметов для ячеек интерфейса: снимки 3D-моделей (public/models/items/<id>.glb) с тёплым светом
// на прозрачном фоне. Снимаются один раз отдельным маленьким рендером и хранятся как картинки (data URL).

import * as THREE from 'three';
import type { ItemId } from '../engine';
import { loadItemModel } from './itemModels';

/** Размер снимка (px): значок в ячейке показывается пиксельно, без сглаживания. */
const SIZE = 96;

const icons = new Map<ItemId, string>();
const pending = new Map<ItemId, Promise<void>>();
let renderer: THREE.WebGLRenderer | null = null;
/** Сколько снимков сейчас делается. */
let shooting = 0;

/** Готовый значок предмета или null (тогда запускается снимок; `onReady` — когда готов). */
export function itemIcon(item: ItemId, onReady: () => void): string | null {
  const icon = icons.get(item);
  if (icon) return icon;
  if (!pending.has(item)) pending.set(item, shoot(item).then(onReady, (error) => {
    pending.delete(item);
    console.warn(`Значок ${item} не снят`, error);
  }));
  return null;
}

async function shoot(item: ItemId): Promise<void> {
  const gltf = await loadItemModel(item);
  if (!gltf) throw new Error('модель не загрузилась');
  shooting++;
  renderer ??= new THREE.WebGLRenderer({ alpha: true, antialias: false, preserveDrawingBuffer: true });
  renderer.setSize(SIZE, SIZE, false);
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xfff1dc, 0x6a4a36, 4.2));
  scene.add(new THREE.AmbientLight(0xffffff, 0.9));
  const key = new THREE.DirectionalLight(0xffedd6, 4.5);
  key.position.set(1.5, 3, 2.5);
  scene.add(key);
  const model = gltf.scene.clone(true); // сама модель нужна на столе
  scene.add(model);
  // Кадр — по рамке модели, вид спереди-сверху в три четверти.
  const box = new THREE.Box3().setFromObject(model);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3()).length();
  const camera = new THREE.PerspectiveCamera(28, 1, size / 100, size * 10);
  const direction = new THREE.Vector3(0.8, 0.65, 1).normalize();
  camera.position.copy(center).addScaledVector(direction, size * 1.45);
  camera.lookAt(center);
  renderer.render(scene, camera);
  icons.set(item, renderer.domElement.toDataURL('image/png'));
  // Второй контекст видеокарты держать незачем (на телефоне это лишняя память): сняли — отпустили.
  if (--shooting === 0) {
    window.setTimeout(() => {
      if (shooting > 0 || !renderer) return;
      renderer.dispose();
      renderer.forceContextLoss();
      renderer = null;
    }, 4000);
  }
}
