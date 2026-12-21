// Мягкий свет на кубиках: контур остаётся пиксельным, а освещается предмет как одно округлое тело.
// У каждого кубика свои шесть граней, и ступеньки рябили тёмными полосками («каждый пиксель кидает тень»).
// Здесь нормаль вершины поворачивается к средней нормали поверхности вокруг неё.

import * as THREE from 'three';

/**
 * `radius` — размер окрестности (в единицах геометрии), `amount` — 0 (как было) … 1 (полностью общий свет).
 * Меняет нормали геометрии на месте.
 */
export function softenNormals(geometry: THREE.BufferGeometry, radius: number, amount: number): THREE.BufferGeometry {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  if (!position || !normal) return geometry;
  const count = position.count;
  const cells = new Map<number, [number, number, number]>();
  const at = (v: number) => Math.floor(v / radius) + 512;
  const key = (x: number, y: number, z: number) => (x * 1024 + y) * 1024 + z;
  // Сумма площадей граней по направлениям в каждой клетке пространства.
  const index = geometry.index;
  const triangles = (index ? index.count : count) / 3;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let t = 0; t < triangles; t++) {
    const i = index ? index.getX(t * 3) : t * 3;
    const j = index ? index.getX(t * 3 + 1) : t * 3 + 1;
    const k = index ? index.getX(t * 3 + 2) : t * 3 + 2;
    a.fromBufferAttribute(position, i);
    b.fromBufferAttribute(position, j).sub(a);
    c.fromBufferAttribute(position, k).sub(a);
    const area = b.cross(c).length();
    for (const v of [i, j, k]) {
      const id = key(at(position.getX(v)), at(position.getY(v)), at(position.getZ(v)));
      let sum = cells.get(id);
      if (!sum) cells.set(id, (sum = [0, 0, 0]));
      sum[0] += normal.getX(v) * area;
      sum[1] += normal.getY(v) * area;
      sum[2] += normal.getZ(v) * area;
    }
  }
  const out = new Float32Array(count * 3);
  for (let v = 0; v < count; v++) {
    const [px, py, pz] = [position.getX(v), position.getY(v), position.getZ(v)];
    const [x, y, z] = [at(px), at(py), at(pz)];
    a.set(0, 0, 0);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++) {
          const sum = cells.get(key(x + dx, y + dy, z + dz));
          if (!sum) continue;
          // Ближние клетки важнее — нормаль меняется плавно, без границ между клетками.
          const mx = (x + dx - 511.5) * radius - px;
          const my = (y + dy - 511.5) * radius - py;
          const mz = (z + dz - 511.5) * radius - pz;
          const w = Math.max(0, 1 - (mx * mx + my * my + mz * mz) / (2.6 * radius * radius));
          a.x += sum[0] * w;
          a.y += sum[1] * w;
          a.z += sum[2] * w;
        }
    b.set(normal.getX(v), normal.getY(v), normal.getZ(v));
    if (a.lengthSq() > 1e-16) b.lerp(a.normalize(), amount).normalize();
    b.toArray(out, v * 3);
  }
  geometry.setAttribute('normal', new THREE.BufferAttribute(out, 3));
  return geometry;
}
