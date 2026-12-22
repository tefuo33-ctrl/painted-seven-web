import { describe, expect, it } from 'vitest';
import { HABITS, habitFor, habitPoint, habitTrack } from '../src/three/habits';
import { LOOKS } from '../src/shared/skin';

describe('Свои жесты персонажей', () => {
  it('у каждой модели гардероба есть хотя бы один жест', () => {
    for (const { model } of LOOKS) expect(HABITS[model]?.length, model).toBeGreaterThan(0);
  });

  it('дорожки идут по времени и укладываются в длину жеста', () => {
    for (const habit of Object.values(HABITS).flat()) {
      for (const track of [habit.path, habit.bow, habit.turn, habit.glasses]) {
        if (!track) continue;
        const times = (track as readonly (readonly [number, unknown])[]).map(([t]) => t);
        expect(times, habit.name).toEqual([...times].sort((a, b) => a - b));
        expect(times[times.length - 1], habit.name).toBeLessThanOrEqual(habit.seconds);
      }
    }
  });

  it('рука движется плавно, без скачков', () => {
    const point = { x: 0, y: 0, z: 0, set(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; } };
    for (const habit of Object.values(HABITS).flat()) {
      habitPoint(habit, 0, point);
      for (let t = 1 / 60; t <= habit.seconds; t += 1 / 60) {
        const { x, y, z } = point;
        habitPoint(habit, t, point);
        expect(Math.hypot(point.x - x, point.y - y, point.z - z), `${habit.name} ${t.toFixed(2)}`).toBeLessThan(0.03);
      }
    }
  });

  it('выбор жеста зависит от случая; у чужой модели жестов нет', () => {
    expect(habitFor('man_02', 'trick_won', () => 0.999)).toBeNull();
    expect(habitFor('nobody', 'trick_won', () => 0)).toBeNull();
    expect(habitTrack([[0, 0], [1, 2]], 0.5)).toBeCloseTo(1);
  });
});
