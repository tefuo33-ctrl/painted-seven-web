// Рецепты предметов — комбинации карт в ПЕРВОНАЧАЛЬНОЙ руке (docs/gameplay/ITEM_CATALOG.md, «Получение»).
// Выбраны по статистике docs/gameplay/ITEM_SIMULATION_REPORT.md (100 000 партий через движок):
// умеренная частота, не почти в каждой большой руке, не почти никогда; цель — 1–2 предмета на игрока
// за партию. Частоты в комментариях — доля рук из 9 карт и потенциальных наград за партию на весь стол
// (боты «Обычный»), из docs/gameplay/item-sim/by_hand_size.csv и awards.csv.
//
// Набор настраивается: ACTIVE_RECIPES. Проверка — по игровым картам (масть + ранг), без DOM.

import type { Card, Rank, Suit } from './cards';
import { SUITS } from './cards';

export type RecipeId = 'RECIPE_COURT' | 'RECIPE_CROWN' | 'RECIPE_LOW_STAIR' | 'RECIPE_MID_STAIR' | 'RECIPE_HIGH_STAIR' | 'RECIPE_FOUR_KIND';

export interface Recipe {
  id: RecipeId;
  /** Ключ названия в переводах (`recipe.<id>`). */
  name: string;
  /** Меньше карт в руке — рецепт невозможен. */
  minCards: number;
  /** Карты руки, из которых сложен рецепт (все варианты сразу), или null — рецепта нет. */
  find(hand: Card[]): Card[] | null;
}

/**
 * Пары мастей, из которых можно собрать тройку (решение Тима 21.12.2026): пики с червами и трефы
 * с бубнами. Например, Д♠ К♥ Т♥ — «Корона»; Д♠ К♣ Т♣ — нет.
 */
export const SUIT_PAIRS: readonly (readonly [Suit, Suit])[] = [
  ['spades', 'hearts'],
  ['clubs', 'diamonds'],
];

/**
 * Все ранги — картами одной масти или одной пары мастей из SUIT_PAIRS.
 * Подсветка: если ранги есть целиком в одной масти — карты всех таких мастей (как раньше);
 * иначе — подходящая пара, по одной карте на ранг (больше из той масти, где их больше).
 */
function twoSuits(ranks: Rank[]): (hand: Card[]) => Card[] | null {
  return (hand) => {
    const has = (suit: Suit, rank: Rank) => hand.find((c) => c.suit === suit && c.rank === rank);
    const found: Card[] = [];
    for (const suit of SUITS) {
      const cards = ranks.map((rank) => has(suit, rank));
      if (cards.every(Boolean)) found.push(...(cards as Card[]));
    }
    if (found.length > 0) return found;
    let best: Card[] | null = null;
    let bestMain = -1;
    for (const [a, b] of SUIT_PAIRS) {
      for (const [main, other] of [[a, b], [b, a]] as [Suit, Suit][]) {
        const cards = ranks.map((rank) => has(main, rank) ?? has(other, rank));
        if (!cards.every(Boolean)) continue;
        const inMain = cards.filter((c) => c!.suit === main).length;
        if (inMain > bestMain) {
          bestMain = inMain;
          best = cards as Card[];
        }
      }
    }
    return best;
  };
}

/** Четыре карты одного ранга — все такие ранги. */
function fourOfAKind(hand: Card[]): Card[] | null {
  const found: Card[] = [];
  for (let rank = 6; rank <= 14; rank++) {
    const cards = hand.filter((c) => c.rank === rank);
    if (cards.length === 4) found.push(...cards);
  }
  return found.length > 0 ? found : null;
}

export const RECIPES: Record<RecipeId, Recipe> = {
  // В-Д-К, одна масть или пара ♠+♥ / ♣+♦.
  RECIPE_COURT: { id: 'RECIPE_COURT', name: 'recipe.RECIPE_COURT', minCards: 3, find: twoSuits([11, 12, 13]) },
  // Д-К-Т, одна масть или пара ♠+♥ / ♣+♦.
  RECIPE_CROWN: { id: 'RECIPE_CROWN', name: 'recipe.RECIPE_CROWN', minCards: 3, find: twoSuits([12, 13, 14]) },
  // 6-7-8, одна масть или пара ♠+♥ / ♣+♦. Семёрка пик здесь — обычная семёрка пик.
  RECIPE_LOW_STAIR: { id: 'RECIPE_LOW_STAIR', name: 'recipe.RECIPE_LOW_STAIR', minCards: 3, find: twoSuits([6, 7, 8]) },
  // 7-8-9, одна масть или пара ♠+♥ / ♣+♦.
  RECIPE_MID_STAIR: { id: 'RECIPE_MID_STAIR', name: 'recipe.RECIPE_MID_STAIR', minCards: 3, find: twoSuits([7, 8, 9]) },
  // 8-9-10, одна масть или пара ♠+♥ / ♣+♦.
  RECIPE_HIGH_STAIR: { id: 'RECIPE_HIGH_STAIR', name: 'recipe.RECIPE_HIGH_STAIR', minCards: 3, find: twoSuits([8, 9, 10]) },
  // Четыре карты одного ранга (C2): 1,913%, 0,399.
  RECIPE_FOUR_KIND: { id: 'RECIPE_FOUR_KIND', name: 'recipe.RECIPE_FOUR_KIND', minCards: 4, find: fourOfAKind },
};

/** Активные рецепты (настройка набора). */
export const ACTIVE_RECIPES: RecipeId[] = [
  'RECIPE_COURT',
  'RECIPE_CROWN',
  'RECIPE_LOW_STAIR',
  'RECIPE_MID_STAIR',
  'RECIPE_HIGH_STAIR',
  'RECIPE_FOUR_KIND',
];

/** Найденный рецепт: какой и из каких карт. */
export interface RecipeHit {
  recipe: RecipeId;
  cards: Card[];
}

/** Рецепты в руке (по первоначальной руке, порядок — как в ACTIVE_RECIPES). */
export function findRecipes(hand: readonly Card[], active: readonly RecipeId[] = ACTIVE_RECIPES): RecipeHit[] {
  const cards = hand.map((c) => ({ suit: c.suit as Suit, rank: c.rank }));
  const hits: RecipeHit[] = [];
  for (const id of active) {
    const recipe = RECIPES[id];
    if (cards.length < recipe.minCards) continue;
    const found = recipe.find(cards);
    if (found) hits.push({ recipe: id, cards: found.map((c) => ({ ...c })) });
  }
  return hits;
}
