// «Плюса» и «Минуса»: в начале раунда по краям экрана секунду мигают зелёные плюсы или красные минусы —
// вместе со светом в комнате (src/three/roundMood.ts). Середину, где стол и карты, знаки не закрывают.

import { BLINKS, BLINK_SECONDS, calmMotion } from '../three/roundMood';

/** Где стоят знаки: проценты экрана и размер (доля меньшей стороны экрана, %). Справа — зеркально. */
const LEFT: [number, number, number][] = [
  [7, 20, 11],
  [18, 38, 7],
  [6, 54, 8],
  [15, 70, 12],
  [27, 17, 6],
];

export function showRoundSigns(parent: HTMLElement, mode: 'plus' | 'minus'): void {
  parent.querySelector('.round-signs')?.remove();
  const box = document.createElement('div');
  box.className = `round-signs ${mode}`;
  box.setAttribute('aria-hidden', 'true');
  const calm = calmMotion();
  box.style.setProperty('--blink', `${calm ? BLINKS * BLINK_SECONDS : BLINK_SECONDS}s`);
  box.style.setProperty('--blinks', String(calm ? 1 : BLINKS));
  for (const [x, y, size] of LEFT) {
    for (const left of [x, 100 - x]) {
      const sign = document.createElement('i');
      sign.style.cssText = `left:${left}%;top:${y}%;--size:${size}vmin`;
      box.append(sign);
    }
  }
  parent.append(box);
  window.setTimeout(() => box.remove(), BLINKS * BLINK_SECONDS * 1000 + 100);
}
