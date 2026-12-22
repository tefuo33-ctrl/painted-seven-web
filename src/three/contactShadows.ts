// Мягкие тени там, где предметы и слитки касаются сукна. Одна отрисовка на весь стол, без карты теней — есть и на
// телефоне, и на «Низком», где настоящих теней нет: без них предметы будто висели над столом.

import * as THREE from 'three';

/** Чуть выше сукна, ниже карт. */
const LIFT = 0.012;

export class ContactShadows {
  readonly mesh: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();

  constructor(count: number) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    const gradient = ctx.createRadialGradient(32, 32, 6, 32, 32, 32);
    gradient.addColorStop(0, 'rgba(0,0,0,0.75)');
    gradient.addColorStop(0.55, 'rgba(0,0,0,0.42)');
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);
    const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const material = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false, fog: false });
    this.mesh = new THREE.InstancedMesh(geometry, material, count);
    this.mesh.frustumCulled = false;
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = 0; i < count; i++) this.mesh.setMatrixAt(i, this.dummy.matrix);
  }

  /** Тень номер `index`: середина, размеры и поворот; нулевой размер — тени нет. */
  set(index: number, x: number, z: number, width: number, depth: number, yaw = 0): void {
    this.dummy.position.set(x, LIFT, z);
    this.dummy.rotation.set(0, yaw, 0);
    this.dummy.scale.set(width, 1, depth);
    this.dummy.updateMatrix();
    this.mesh.setMatrixAt(index, this.dummy.matrix);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
