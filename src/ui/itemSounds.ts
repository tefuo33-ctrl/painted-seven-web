// Звуки предметов: у каждого свой набор (стекло, железо, дерево, бумага, ткань, огонь).
// Как и остальные звуки игры, они синтезируются кодом, без файлов. Когда какой звучит — itemCues.ts.

import { noiseHit, tone } from './sound';

const vary = (spread = 0.08): number => 1 - spread + Math.random() * spread * 2;

/** Стеклянный звон: несколько негармоничных тонов, высокие гаснут быстрее. */
function glass(base: number, volume: number, length = 0.5, delay = 0): void {
  const pitch = base * vary(0.03);
  [1, 2.32, 3.86, 5.4].forEach((k, i) => tone(pitch * k, length / (1 + i * 0.6), volume / (1 + i * 1.3), delay));
  noiseHit(5200, 0.02, volume * 0.8, delay, 'highpass');
}

/** Глухой удар о сукно. */
function thud(frequency: number, volume: number, delay = 0): void {
  noiseHit(frequency * 3, 0.1, volume, delay, 'lowpass');
  tone(frequency, 0.14, volume * 0.55, delay, 'sine', frequency * 0.6);
}

/** Щелчок металла. */
function click(frequency: number, volume: number, delay = 0): void {
  noiseHit(frequency, 0.03, volume * 2.4, delay, 'bandpass', 2.5);
  tone(frequency * 1.3, 0.05, volume * 0.25, delay, 'triangle');
}

/** Шорох (ткань — глуше, бумага — суше). */
function rustle(frequency: number, volume: number, count: number, step: number, delay = 0): void {
  for (let i = 0; i < count; i++) noiseHit(frequency * vary(0.25), 0.07 + Math.random() * 0.05, volume * 2.4 * (0.6 + Math.random() * 0.4), delay + i * step, 'bandpass', 0.8);
}

const SOUNDS = {
  // Виски
  'bottle-set': () => { thud(150, 0.2); glass(980, 0.03, 0.25, 0.01); },
  cork: () => { rustle(1500, 0.05, 3, 0.06); tone(320, 0.09, 0.22, 0.2, 'sine', 720); noiseHit(1100, 0.06, 0.3, 0.2, 'bandpass', 2); },
  pour: () => {
    // Льётся чуть больше секунды: тон наполняющегося бокала ползёт вверх.
    for (let i = 0; i < 22; i++) {
      const at = i * 0.055 + Math.random() * 0.02;
      tone((380 + i * 22) * vary(0.18), 0.06, 0.05, at, 'sine', (560 + i * 26) * vary(0.1));
      noiseHit(1700 + i * 40, 0.07, 0.035, at, 'bandpass', 1.2);
    }
  },
  clink: () => { glass(1950, 0.09, 0.9); glass(2210, 0.06, 0.8, 0.015); },
  gulp: () => { for (let i = 0; i < 3; i++) { tone(210, 0.1, 0.16, i * 0.26, 'sine', 95); noiseHit(420, 0.06, 0.09, i * 0.26 + 0.03, 'lowpass'); } },
  // Сигара
  'cigar-take': () => rustle(1900, 0.05, 2, 0.06),
  'lighter-open': () => { click(3600, 0.3); click(2700, 0.12, 0.045); },
  flint: () => { rustle(4600, 0.14, 2, 0.05); noiseHit(520, 0.35, 0.12, 0.1, 'lowpass'); for (let i = 0; i < 5; i++) noiseHit(2600, 0.02, 0.035, 0.3 + i * 0.13 + Math.random() * 0.05, 'highpass'); },
  'lighter-close': () => { click(2300, 0.34); thud(240, 0.07, 0.005); },
  inhale: () => { noiseHit(1300, 0.5, 0.09, 0, 'bandpass', 0.7); for (let i = 0; i < 7; i++) noiseHit(3400 * vary(0.2), 0.02, 0.05, i * 0.08 + Math.random() * 0.04, 'highpass'); },
  exhale: () => { noiseHit(760, 1.1, 0.17, 0, 'bandpass', 0.6); noiseHit(1500, 0.7, 0.07, 0.08, 'bandpass', 0.6); },
  'cigar-set': () => { noiseHit(900, 0.05, 0.1, 0, 'lowpass'); glass(1300, 0.012, 0.15); },
  // Повязка
  'cloth-set': () => rustle(700, 0.12, 2, 0.05),
  cloth: () => rustle(850, 0.1, 5, 0.12),
  knot: () => { rustle(1300, 0.13, 2, 0.13); noiseHit(300, 0.1, 0.16, 0.24, 'lowpass'); },
  // Конь
  'knight-set': () => { thud(190, 0.22); noiseHit(1400, 0.03, 0.2, 0, 'bandpass', 3); },
  hoof: () => { noiseHit(1150 * vary(), 0.035, 0.4, 0, 'bandpass', 3.5); noiseHit(1350 * vary(), 0.03, 0.26, 0.055, 'bandpass', 3.5); thud(170, 0.18); },
  // Монокль
  chain: () => { for (let i = 0; i < 6; i++) tone(4200 * vary(0.2), 0.06, 0.035, i * 0.045 + Math.random() * 0.02); },
  lens: () => { glass(2600, 0.035, 0.7); tone(1300, 0.5, 0.012, 0.03); },
  // Конверт
  'paper-set': () => rustle(2600, 0.08, 2, 0.04),
  seal: () => { noiseHit(1900, 0.03, 0.3, 0, 'bandpass', 2); rustle(3000, 0.07, 2, 0.05, 0.03); },
  paper: () => rustle(3100, 0.1, 5, 0.075),
  coin: () => { const p = vary(0.08); tone(2350 * p, 0.2, 0.05); tone(3480 * p, 0.14, 0.028); noiseHit(1400, 0.05, 0.08, 0, 'lowpass'); },
  stamp: () => { thud(130, 0.24); noiseHit(700, 0.05, 0.1, 0.02, 'lowpass'); },
  // Розовые очки
  temples: () => { click(2900, 0.13); click(3200, 0.13, 0.07); },
  rosy: () => [659.25, 830.6, 987.8, 1244.5].forEach((f, i) => tone(f, 1.1, 0.03, i * 0.11, 'sine')),
  // Пистолет
  'gun-set': () => { thud(140, 0.26); click(1900, 0.08, 0.02); },
  'gun-cock': () => { click(1700, 0.3); click(2500, 0.26, 0.11); },
  shot: () => {
    noiseHit(3200, 0.05, 0.75, 0, 'highpass');
    noiseHit(900, 0.28, 0.85, 0, 'lowpass');
    noiseHit(320, 0.7, 0.5, 0.03, 'lowpass');
    tone(120, 0.3, 0.5, 0, 'sine', 42);
    for (let i = 1; i <= 3; i++) noiseHit(650 / i, 0.35, 0.13 / i, 0.16 * i, 'lowpass'); // эхо каменного зала
  },
  // Пресс
  'iron-set': () => { thud(95, 0.36); tone(430, 0.25, 0.03, 0, 'triangle'); },
  'card-in': () => noiseHit(2600, 0.14, 0.09, 0, 'highpass'),
  gears: () => { for (let i = 0; i < 9; i++) click(1500 + (i % 2) * 350, 0.15, i * 0.125); tone(150, 1.1, 0.02, 0, 'sawtooth', 110); },
  press: () => { thud(70, 0.5); tone(310, 0.35, 0.05, 0, 'triangle', 280); tone(467, 0.25, 0.03); noiseHit(2400, 0.08, 0.14, 0.02, 'highpass'); },
  unscrew: () => { for (let i = 0; i < 6; i++) click(1700 + (i % 2) * 300, 0.09, i * 0.12); },
} as const;

export type ItemSound = keyof typeof SOUNDS;

export function playItemSound(name: ItemSound): void {
  SOUNDS[name]();
}
