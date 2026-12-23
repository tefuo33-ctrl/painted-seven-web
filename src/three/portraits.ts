// Пиксельные портреты персонажей для комнаты друзей: голова и плечи крупными точками на прозрачном фоне.
// Снимаются с настоящей 3D-модели (с цветами игрока) маленьким рендером один раз и хранятся как картинки.

import * as THREE from 'three';
import { type Skin, skinKey } from '../shared/skin';
import { Character } from './character';

/** Точек в портрете по стороне: крупные «пиксели», но глаза и очки ещё читаются. */
const PIXELS = 52;
/** Снимок во столько раз больше: каждая точка — средний цвет квадрата, без случайной ряби. */
const FINE = 6;
/** Столько портретов помним (в гардеробе цвет можно крутить бесконечно). */
const KEEP = 24;
/** Ступеней яркости на цвет — палитра бедная, как в старых играх. */
const LEVELS = 11;
/** Тёмная обводка. */
const EDGE = [28, 16, 10];

const portraits = new Map<string, string>();
const pending = new Set<string>();
let queue: Promise<void> = Promise.resolve();

/** Готовый портрет или null (тогда он снимается; `onReady` — когда готов). */
export function portrait(skin: Skin, onReady: () => void): string | null {
  const key = skinKey(skin);
  const ready = portraits.get(key);
  if (ready) return ready;
  if (!pending.has(key)) {
    pending.add(key);
    queue = queue
      .then(() => shoot(skin))
      .then((url) => {
        portraits.set(key, url);
        if (portraits.size > KEEP) portraits.delete(portraits.keys().next().value!);
        onReady();
      })
      .catch((error) => console.warn('Портрет не снят', error))
      .finally(() => pending.delete(key));
  }
  return null;
}

async function shoot(skin: Skin): Promise<string> {
  const character = new Character(skin, false);
  for (let i = 0; i < 200 && !character.mounted; i++) await new Promise((resolve) => setTimeout(resolve, 50));
  if (!character.mounted) throw new Error('модель не загрузилась');
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false, preserveDrawingBuffer: true });
  try {
    const size = PIXELS * FINE;
    renderer.setPixelRatio(1);
    renderer.setSize(size, size, false);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xfff1dc, 0x5a4a50, 2.4));
    const key = new THREE.DirectionalLight(0xffe8c8, 3.4);
    key.position.set(5, 8, 9);
    scene.add(key);
    scene.add(character.group);
    character.group.rotation.y = Math.PI + 0.38; // лицом к нам, чуть вполоборота
    for (let i = 0; i < 75; i++) character.update(i / 30, 1 / 30); // руки успевают встать в спокойную позу
    character.group.updateMatrixWorld(true);
    const box = character.headBox();
    const height = box.max.y - box.min.y;
    const middle = box.getCenter(new THREE.Vector3());
    // В кадре голова целиком и плечи.
    const view = height * 1.5;
    const camera = new THREE.PerspectiveCamera(20, 1, 0.1, 400);
    const away = view / 2 / Math.tan(THREE.MathUtils.degToRad(10));
    const y = box.max.y + height * 0.07 - view / 2;
    camera.position.set(middle.x, y + view * 0.1, middle.z + away);
    camera.lookAt(middle.x, y, middle.z);
    renderer.render(scene, camera);
    return pixelate(renderer.domElement);
  } finally {
    character.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}

/** Уменьшить снимок до крупных точек, обеднить палитру и обвести по краю. */
function pixelate(source: HTMLCanvasElement): string {
  const fine = document.createElement('canvas');
  fine.width = source.width;
  fine.height = source.height;
  const from = fine.getContext('2d', { willReadFrequently: true })!;
  from.drawImage(source, 0, 0);
  const input = from.getImageData(0, 0, fine.width, fine.height).data;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PIXELS;
  const to = canvas.getContext('2d')!;
  const image = to.createImageData(PIXELS, PIXELS);
  const solid = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < PIXELS && y < PIXELS && image.data[(y * PIXELS + x) * 4 + 3] === 255;
  for (let y = 0; y < PIXELS; y++) {
    for (let x = 0; x < PIXELS; x++) {
      const sum = [0, 0, 0];
      let count = 0;
      for (let dy = 0; dy < FINE; dy++) {
        for (let dx = 0; dx < FINE; dx++) {
          const at = ((y * FINE + dy) * fine.width + x * FINE + dx) * 4;
          if (input[at + 3] < 128) continue;
          count++;
          for (let c = 0; c < 3; c++) sum[c] += input[at + c];
        }
      }
      if (count < (FINE * FINE) / 2) continue;
      const out = (y * PIXELS + x) * 4;
      for (let c = 0; c < 3; c++) image.data[out + c] = Math.round((Math.round((sum[c] / count / 255) * LEVELS) / LEVELS) * 255);
      image.data[out + 3] = 255;
    }
  }
  const edge: number[] = [];
  for (let y = 0; y < PIXELS; y++) {
    for (let x = 0; x < PIXELS; x++) if (!solid(x, y) && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) edge.push((y * PIXELS + x) * 4);
  }
  for (const at of edge) image.data.set([...EDGE, 255], at);
  to.putImageData(image, 0, 0);
  return canvas.toDataURL('image/png');
}

let table: string | null = null;

/** Пиксельный стол сверху: деревянный бортик, золотая кайма, сукно, места для взяток и колода. */
export function tablePicture(): string {
  if (table) return table;
  const [w, h] = [132, 96];
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d')!;
  const far = (x: number, y: number): number => Math.hypot((x + 0.5 - w / 2) / (w / 2), (y + 0.5 - h / 2) / (h / 2));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const r = far(x, y);
      if (r > 1) continue;
      const checker = (x + y) % 2 === 0;
      g.fillStyle = r > 0.965 ? '#2a1209' : r > 0.89 ? (y < h / 2 ? '#8a4a2a' : '#6f371d') : r > 0.865 ? '#d9962f' : r > 0.62 && (r > 0.74 || checker) ? '#2f6b34' : '#397a3d';
      g.fillRect(x, y, 1, 1);
    }
  }
  const zone = (x: number, y: number, zw: number, zh: number): void => {
    g.fillStyle = '#d9962f';
    g.fillRect(x, y, zw, zh);
    g.fillStyle = '#8c3f24';
    g.fillRect(x + 1, y + 1, zw - 2, zh - 2);
  };
  zone(w / 2 - 7, 15, 14, 8);
  zone(w / 2 - 7, h - 23, 14, 8);
  zone(17, h / 2 - 7, 8, 14);
  zone(w - 25, h / 2 - 7, 8, 14);
  // Колода посередине.
  for (let i = 0; i < 4; i++) {
    g.fillStyle = i === 3 ? '#f4e7c8' : '#b9a888';
    g.fillRect(w / 2 - 8 + i, h / 2 - 10 - i, 15, 21);
  }
  g.fillStyle = '#a5202b';
  g.fillRect(w / 2 - 3.5 - 0.5, h / 2 - 12, 13, 19);
  g.fillStyle = '#e0a23c';
  for (let y = 0; y < 15; y++) for (let x = 0; x < 9; x++) if ((x + y) % 4 === 0 || (x - y + 40) % 4 === 0) g.fillRect(w / 2 - 2 + x, h / 2 - 10 + y, 1, 1);
  table = canvas.toDataURL('image/png');
  return table;
}
