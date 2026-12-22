// Облёт комнаты за меню: камера медленно летит по кругу и показывает зал, камин и море.
// Точки — в метрах комнаты (x вправо, y вверх, z от моря вглубь), как в моделях; комната может быть
// повёрнута под место игрока, поэтому переводим их в мир через её группу.

import * as THREE from 'three';
import { fromScene } from './sunset';

/** Полный круг, секунд: медленно, чтобы фон не отвлекал от кнопок. */
const LAP = 110;
export const MENU_FOV = 58;

/** Где камера и куда смотрит. Высота — над мебелью и ниже балок, путь обходит бильярдную лампу и люстру. */
const STOPS: { eye: [number, number, number]; look: [number, number, number] }[] = [
  { eye: [2.3, 1.95, 9.0], look: [-0.9, 1.2, 0] }, // стол и море
  { eye: [2.9, 1.9, 6.2], look: [-2.6, 1.2, 0.6] }, // море и подзорная труба
  { eye: [2.2, 1.9, 2.9], look: [-4.6, 1.3, 4.6] }, // окна в сад
  { eye: [-0.6, 2.0, 1.6], look: [-0.8, 1.1, 9.5] }, // вдоль зала
  { eye: [-3.3, 1.9, 2.8], look: [4.4, 1.2, 5.2] }, // камин через стол
  { eye: [-3.4, 1.9, 6.0], look: [4.6, 1.2, 8.4] }, // книги и диван
  { eye: [-3.0, 1.95, 8.8], look: [1.6, 1.1, 13.6] }, // бильярд и награды
  { eye: [-2.3, 2.0, 11.8], look: [4.4, 1.1, 8.6] }, // диван и камин
  { eye: [0.2, 2.15, 13.2], look: [0.2, 1.2, 3.0] }, // весь зал до моря
  { eye: [2.4, 2.05, 11.9], look: [-1.4, 1.2, 1.0] },
];

export interface MenuFlight {
  /** Идёт ли облёт (открыто меню). */
  active: boolean;
  /** Время от начала круга, секунды. */
  time: number;
  update(camera: THREE.PerspectiveCamera, delta: number): void;
}

export function createMenuFlight(room: THREE.Object3D): MenuFlight {
  const path = (key: 'eye' | 'look') => new THREE.CatmullRomCurve3(STOPS.map((stop) => fromScene(...stop[key])), true, 'centripetal');
  const eyes = path('eye');
  const looks = path('look');
  const target = new THREE.Vector3();
  // Просьба системы «меньше движения»: камера стоит на первом виде.
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return {
    active: false,
    time: 0,
    update(camera, delta) {
      if (!still) this.time += delta;
      const t = (this.time / LAP) % 1;
      room.updateWorldMatrix(true, false);
      camera.position.copy(room.localToWorld(eyes.getPoint(t, camera.position)));
      camera.up.set(0, 1, 0);
      camera.lookAt(room.localToWorld(looks.getPoint(t, target)));
      camera.updateMatrixWorld();
    },
  };
}
