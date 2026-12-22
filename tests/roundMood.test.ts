import { describe, expect, it } from 'vitest';
import { RoundMood } from '../src/three/roundMood';

/** Прогнать `seconds` секунд кадрами по 1/30 и вернуть наибольший скачок силы за кадр. */
function run(mood: RoundMood, seconds: number): number {
  let jump = 0;
  for (let i = 0; i < Math.round(seconds * 30); i++) {
    const { darkness, tint } = mood;
    mood.update(1 / 30);
    jump = Math.max(jump, Math.abs(mood.darkness - darkness), Math.abs(mood.tint - tint));
  }
  return jump;
}

describe('Свет раунда', () => {
  it('обычный раунд и бескозырка света не меняют', () => {
    const mood = new RoundMood(false);
    for (const mode of ['normal', 'noTrump'] as const) {
      mood.set(mode, true);
      run(mood, 5);
      expect([mood.darkness, mood.tint]).toEqual([0, 0]);
    }
  });

  it('«Тёмная» темнеет плавно, держится весь раунд и потом возвращает свет', () => {
    const mood = new RoundMood(false);
    mood.set('dark', false);
    expect(run(mood, 3)).toBeLessThan(0.05);
    run(mood, 600);
    expect(mood.darkness).toBe(1);
    mood.set('normal', false);
    expect(run(mood, 3)).toBeLessThan(0.05);
    expect(mood.darkness).toBe(0);
  });

  it('«Плюса» дважды мигают зелёным и остаются с едва заметным оттенком, «Минуса» — красным', () => {
    const mood = new RoundMood(false);
    mood.set('plus', true);
    const seen: number[] = [];
    for (let i = 0; i < 90; i++) {
      mood.update(1 / 60);
      seen.push(mood.tint);
    }
    const peaks = seen.filter((v, i) => v > 0.9 && v >= (seen[i - 1] ?? 0) && v > (seen[i + 1] ?? 0));
    expect(peaks).toHaveLength(2);
    expect(mood.color.g).toBeGreaterThan(mood.color.r);
    run(mood, 5);
    expect(mood.tint).toBeLessThan(0.1);
    mood.set('minus', true);
    run(mood, 1);
    expect(mood.color.r).toBeGreaterThan(mood.color.g);
  });

  it('продолжили партию с середины «Плюсов» — без цветной волны', () => {
    const mood = new RoundMood(false);
    mood.set('plus', false);
    let top = 0;
    for (let i = 0; i < 150; i++) {
      mood.update(1 / 30);
      top = Math.max(top, mood.tint);
    }
    expect(top).toBeLessThan(0.1);
  });

  it('раунды сменились быстро — свет не скачет', () => {
    const mood = new RoundMood(false);
    for (const mode of ['dark', 'plus', 'minus', 'dark', 'normal', 'plus', 'normal'] as const) {
      mood.set(mode, true);
      expect(run(mood, 0.4)).toBeLessThan(0.3);
    }
    run(mood, 4);
    expect([mood.darkness, mood.tint]).toEqual([0, 0]);
  });

  it('«уменьшить движение»: цветная волна вдвое слабее', () => {
    const mood = new RoundMood(true);
    mood.set('minus', true);
    let top = 0;
    for (let i = 0; i < 60; i++) {
      mood.update(1 / 30);
      top = Math.max(top, mood.tint);
    }
    expect(top).toBeGreaterThan(0.3);
    expect(top).toBeLessThan(0.6);
  });
});
