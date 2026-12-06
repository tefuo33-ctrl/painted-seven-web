import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { bakePart } from '../src/three/character';

describe('детали персонажа утапливаются без щелей', () => {
  it('грани кубика после утапливания сходятся в углах и рёбрах', () => {
    const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
    const baked = bakePart(box, 0.05);
    const before = box.geometry.getAttribute('position');
    const after = baked.getAttribute('position');
    // Одна и та же точка кубика (у нескольких граней) должна оказаться в одном месте.
    const moved = new Map<string, string>();
    for (let i = 0; i < before.count; i++) {
      const key = [before.getX(i), before.getY(i), before.getZ(i)].map((v) => v.toFixed(3)).join(',');
      const to = [after.getX(i), after.getY(i), after.getZ(i)].map((v) => v.toFixed(4)).join(',');
      if (moved.has(key)) expect(to).toBe(moved.get(key));
      else moved.set(key, to);
    }
    // И каждая грань ушла внутрь ровно на 0.05: угол (0.5, 0.5, 0.5) → (0.45, 0.45, 0.45).
    expect(moved.get('0.500,0.500,0.500')).toBe('0.4500,0.4500,0.4500');
  });
});
