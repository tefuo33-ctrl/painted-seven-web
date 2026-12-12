// Значки мастей — пиксельные картинки Тима (public/ui/suits, 1 пиксель = 1 кубик, свои цвета с тенями).
// Рисуются без сглаживания (image-rendering: pixelated); размер — по высоте, лучше целым кратным 22 px.
// Раньше были сетки 13×13 одного цвета: в пиксельном шрифте нет букв ♠♣♥♦, на мелком размере они сливались.

import type { Suit } from '../engine/cards';

const FILE: Record<Suit, string> = { spades: 'spade', hearts: 'heart', diamonds: 'diamond', clubs: 'club' };
/** Высота картинки в пикселях: значок рисуется с целым множителем от неё (пиксели ровные). */
const HEIGHT: Record<Suit, number> = { spades: 24, hearts: 20, diamonds: 23, clubs: 24 };

export function suitIconSvg(suit: Suit): string {
  return `<img class="suit-icon" style="--h:${HEIGHT[suit]}px" src="${import.meta.env.BASE_URL}ui/suits/${FILE[suit]}.png" alt="" aria-hidden="true" draggable="false" />`;
}
