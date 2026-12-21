// Персонаж в «Гардеробе»: стоит во весь рост в отдельном окошке со своим светом. Его можно крутить
// пальцем или мышью; если не трогать — медленно поворачивается сам.

import * as THREE from 'three';
import { Character, type Skin } from './character';
import { METRE } from './table';

/** Рост персонажа в единицах игры (модель 1.75 м, уменьшена до 0.85). */
const HEIGHT = 1.75 * 0.85 * METRE;

export class WardrobePreview {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(32, 1, 0.5, 200);
  private character: Character;
  private turn = 0.35;
  private spin = 0;
  private dragX: number | null = null;
  private idle = 0;
  private frame = 0;
  private clock = new THREE.Clock();

  constructor(skin: Skin) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.canvas = this.renderer.domElement;
    this.canvas.className = 'wardrobe-canvas';
    this.canvas.style.touchAction = 'none';

    // Мягкий общий свет, тёплый ключевой спереди-сбоку и холодный контровой сзади.
    this.scene.add(new THREE.HemisphereLight(0xfff1dc, 0x5a4a50, 2.6));
    const key = new THREE.DirectionalLight(0xffe8c8, 3.2);
    key.position.set(4, 8, 10);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xb8c8ff, 1.2);
    rim.position.set(-6, 6, -8);
    this.scene.add(rim);

    this.character = new Character({ ...skin, glasses: false }, false);
    this.scene.add(this.character.group);
    // Персонаж стоит лицом к камере (за столом «вперёд» — это -Z, камера смотрит с +Z).
    this.camera.position.set(0, HEIGHT * 0.55, HEIGHT * 2.7);
    this.camera.lookAt(0, HEIGHT * 0.5, 0);

    this.canvas.addEventListener('pointerdown', (event) => {
      this.dragX = event.clientX;
      this.canvas.setPointerCapture(event.pointerId);
    });
    this.canvas.addEventListener('pointermove', (event) => {
      if (this.dragX === null) return;
      this.turn += (event.clientX - this.dragX) * 0.012;
      this.dragX = event.clientX;
      this.idle = 0;
    });
    const release = () => (this.dragX = null);
    this.canvas.addEventListener('pointerup', release);
    this.canvas.addEventListener('pointercancel', release);

    const loop = () => {
      this.frame = requestAnimationFrame(loop);
      this.draw();
    };
    this.frame = requestAnimationFrame(loop);
    // Только при разработке: доступ к окошку из консоли (для проверки поз).
    if (import.meta.env.DEV) (window as unknown as { __wardrobe?: WardrobePreview }).__wardrobe = this;
  }

  setSkin(skin: Skin): void {
    this.character.setSkin({ ...skin, glasses: false }); // очки — только у ботов
  }

  private draw(): void {
    const delta = Math.min(this.clock.getDelta(), 0.1);
    const time = this.clock.elapsedTime;
    // Размер окошка задаёт страница (оно бывает переставлено при перерисовке меню).
    const host = this.canvas.parentElement;
    if (!host) return;
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (width < 2 || height < 2) return;
    const size = this.renderer.getSize(new THREE.Vector2());
    if (size.x !== width || size.y !== height) {
      this.renderer.setSize(width, height);
      this.camera.aspect = width / height;
      // В узком окошке отходим дальше, чтобы персонаж помещался целиком.
      const fit = Math.max(1, 0.75 / this.camera.aspect);
      this.camera.position.set(0, HEIGHT * 0.55, HEIGHT * 2.7 * fit);
      this.camera.updateProjectionMatrix();
    }
    this.idle += delta;
    if (this.dragX === null && this.idle > 2) this.spin = Math.min(this.spin + delta * 0.3, 0.35);
    else this.spin = 0;
    this.turn += this.spin * delta;
    this.character.group.rotation.y = Math.PI + this.turn;
    this.character.update(time, delta);
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.canvas.remove();
    // Геометрию персонажа не освобождаем: она общая с персонажами за столом.
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
