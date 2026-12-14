// Значки мастей — пиксельные картинки Тима (public/ui/suits, 1 пиксель = 1 кубик), те же, что на картах.
// Рисуются без сглаживания (image-rendering: pixelated); размер — по высоте, целым кратным картинки.
// Раньше были сетки 13×13 одного цвета: в пиксельном шрифте нет букв ♠♣♥♦, на мелком размере они сливались.

import type { Suit } from '../engine/cards';

const FILE: Record<Suit, string> = { spades: 'spade', hearts: 'heart', diamonds: 'diamond', clubs: 'club' };
/**
 * Базовая высота значка — картинка ×2 (картинки 13×14 и 13×12 — мелкие). Множители в стилях
 * (--suit-scale: козырь ×2, кнопки ×2, на телефоне ⅔ при плотности ×3) дают целые кратные — пиксели ровные.
 */
const HEIGHT: Record<Suit, number> = { spades: 28, hearts: 24, diamonds: 28, clubs: 28 };

export function suitIconSvg(suit: Suit): string {
  return `<img class="suit-icon" style="--h:${HEIGHT[suit]}px" src="${import.meta.env.BASE_URL}ui/suits/${FILE[suit]}.png" alt="" aria-hidden="true" draggable="false" />`;
}
