// Кандидаты комбинаций для получения предметов (ТЗ Тима, этап 1, часть 3). НЕ утверждённые рецепты:
// только то, что считает симуляция. Список легко менять: каждая комбинация — проверка начальной руки.
//
// Соглашения (записаны в отчёте):
//  - «Фигуры» — валет, дама, король (В, Д, К). Туз — не фигура.
//  - Семёрка пик (джокер) в группах A–D считается обычной картой: ранг 7, масть пики.
//    Отдельно её комбинации — группа E.
//  - «Есть комбинация» — в руке есть нужные карты (лишние карты не мешают).

import type { Card } from '../../src/engine';

/** Рука в удобном для проверок виде: сколько карт каждого ранга и какие ранги есть в каждой масти. */
export interface HandInfo {
  size: number;
  /** rankCount[r] — сколько карт ранга r (6…14). */
  rankCount: number[];
  /** suitRanks[s] — битовая маска рангов масти s (бит r). */
  suitRanks: number[];
  /** anyRanks — маска рангов, которые есть хоть в какой-то масти. */
  anyRanks: number;
  hasJoker: boolean;
}

const SUIT_INDEX: Record<Card['suit'], number> = { spades: 0, clubs: 1, diamonds: 2, hearts: 3 };
const J = 11, Q = 12, K = 13, A = 14;
const FACES = [J, Q, K];

export function handInfo(hand: Card[]): HandInfo {
  const rankCount = new Array(15).fill(0);
  const suitRanks = [0, 0, 0, 0];
  let anyRanks = 0;
  let hasJoker = false;
  for (const card of hand) {
    rankCount[card.rank]++;
    suitRanks[SUIT_INDEX[card.suit]] |= 1 << card.rank;
    anyRanks |= 1 << card.rank;
    if (card.suit === 'spades' && card.rank === 7) hasJoker = true;
  }
  return { size: hand.length, rankCount, suitRanks, anyRanks, hasJoker };
}

const mask = (...ranks: number[]) => ranks.reduce((m, r) => m | (1 << r), 0);
const has = (bits: number, need: number) => (bits & need) === need;
/** В одной масти есть все эти ранги. */
const sameSuit = (h: HandInfo, need: number) => h.suitRanks.some((bits) => has(bits, need));
/** Ранги есть (масти любые). */
const anySuits = (h: HandInfo, need: number) => has(h.anyRanks, need);
/** Все ранги есть в объединении не больше чем двух мастей. */
const twoSuits = (h: HandInfo, need: number) => {
  for (let i = 0; i < 4; i++) for (let j = i; j < 4; j++) if (has(h.suitRanks[i] | h.suitRanks[j], need)) return true;
  return false;
};
/** Все ранги есть в одной масти или в паре пики+черви / трефы+бубны (индексы: ♠0 ♣1 ♦2 ♥3). */
const pairSuits = (h: HandInfo, need: number) =>
  h.suitRanks.some((bits) => has(bits, need)) || has(h.suitRanks[0] | h.suitRanks[3], need) || has(h.suitRanks[1] | h.suitRanks[2], need);
/** Есть `length` последовательных рангов одной масти (6…14). */
function suitedRun(h: HandInfo, length: number): boolean {
  for (let low = 6; low + length - 1 <= 14; low++) {
    const need = mask(...Array.from({ length }, (_, i) => low + i));
    if (sameSuit(h, need)) return true;
  }
  return false;
}
/** Сколько фигур одной масти (максимум по мастям). */
const facesInSuit = (bits: number) => FACES.filter((r) => bits & (1 << r)).length;
const faceCount = (h: HandInfo) => FACES.reduce((n, r) => n + h.rankCount[r], 0);
/** Есть три фигуры трёх разных мастей. */
function facesThreeSuits(h: HandInfo): boolean {
  const suitsWithFace = h.suitRanks.filter((bits) => facesInSuit(bits) > 0).length;
  return suitsWithFace >= 3;
}
const maxOfRank = (h: HandInfo) => Math.max(...h.rankCount);

export interface Combo {
  id: string;
  group: 'A' | 'B' | 'C' | 'D' | 'E';
  name: string;
  /** Меньше карт в руке — комбинация невозможна. */
  minCards: number;
  test: (h: HandInfo) => boolean;
}

export const COMBOS: Combo[] = [
  // A. Пары
  { id: 'A1', group: 'A', name: 'Два валета', minCards: 2, test: (h) => h.rankCount[J] >= 2 },
  { id: 'A2', group: 'A', name: 'Две дамы', minCards: 2, test: (h) => h.rankCount[Q] >= 2 },
  { id: 'A3', group: 'A', name: 'Два короля', minCards: 2, test: (h) => h.rankCount[K] >= 2 },
  { id: 'A4', group: 'A', name: 'Два туза', minCards: 2, test: (h) => h.rankCount[A] >= 2 },
  { id: 'A5', group: 'A', name: 'Две фигуры одной масти', minCards: 2, test: (h) => h.suitRanks.some((b) => facesInSuit(b) >= 2) },
  { id: 'A6', group: 'A', name: 'В+Д одной масти', minCards: 2, test: (h) => sameSuit(h, mask(J, Q)) },
  { id: 'A7', group: 'A', name: 'Д+К одной масти', minCards: 2, test: (h) => sameSuit(h, mask(Q, K)) },
  { id: 'A8', group: 'A', name: 'К+Т одной масти', minCards: 2, test: (h) => sameSuit(h, mask(K, A)) },
  // B. Три карты
  { id: 'B1', group: 'B', name: 'В-Д-К одной масти', minCards: 3, test: (h) => sameSuit(h, mask(J, Q, K)) },
  { id: 'B2', group: 'B', name: 'Д-К-Т одной масти', minCards: 3, test: (h) => sameSuit(h, mask(Q, K, A)) },
  { id: 'B3', group: 'B', name: 'Три фигуры разных мастей', minCards: 3, test: facesThreeSuits },
  { id: 'B4', group: 'B', name: 'Три карты одного ранга', minCards: 3, test: (h) => maxOfRank(h) >= 3 },
  { id: 'B5', group: 'B', name: 'Три подряд одной масти', minCards: 3, test: (h) => suitedRun(h, 3) },
  // C. Четыре карты
  { id: 'C1', group: 'C', name: 'В-Д-К-Т одной масти', minCards: 4, test: (h) => sameSuit(h, mask(J, Q, K, A)) },
  { id: 'C2', group: 'C', name: 'Четыре карты одного ранга', minCards: 4, test: (h) => maxOfRank(h) >= 4 },
  { id: 'C3', group: 'C', name: 'Четыре подряд одной масти', minCards: 4, test: (h) => suitedRun(h, 4) },
  { id: 'C4', group: 'C', name: 'Четыре фигуры (любые масти)', minCards: 4, test: (h) => faceCount(h) >= 4 },
  { id: 'C5', group: 'C', name: 'Четыре туза', minCards: 4, test: (h) => h.rankCount[A] >= 4 },
  // D. Последовательности: одной масти и разных мастей (ранги есть, масти любые)
  { id: 'D1s', group: 'D', name: '6-7-8 одной масти', minCards: 3, test: (h) => sameSuit(h, mask(6, 7, 8)) },
  { id: 'D2s', group: 'D', name: '7-8-9 одной масти', minCards: 3, test: (h) => sameSuit(h, mask(7, 8, 9)) },
  { id: 'D3s', group: 'D', name: '8-9-10 одной масти', minCards: 3, test: (h) => sameSuit(h, mask(8, 9, 10)) },
  { id: 'D4s', group: 'D', name: '6-7-8-9 одной масти', minCards: 4, test: (h) => sameSuit(h, mask(6, 7, 8, 9)) },
  { id: 'D5s', group: 'D', name: '7-8-9-10 одной масти', minCards: 4, test: (h) => sameSuit(h, mask(7, 8, 9, 10)) },
  { id: 'D1m', group: 'D', name: '6-7-8 любые масти', minCards: 3, test: (h) => anySuits(h, mask(6, 7, 8)) },
  { id: 'D2m', group: 'D', name: '7-8-9 любые масти', minCards: 3, test: (h) => anySuits(h, mask(7, 8, 9)) },
  { id: 'D3m', group: 'D', name: '8-9-10 любые масти', minCards: 3, test: (h) => anySuits(h, mask(8, 9, 10)) },
  { id: 'D4m', group: 'D', name: '6-7-8-9 любые масти', minCards: 4, test: (h) => anySuits(h, mask(6, 7, 8, 9)) },
  { id: 'D5m', group: 'D', name: '7-8-9-10 любые масти', minCards: 4, test: (h) => anySuits(h, mask(7, 8, 9, 10)) },
  // Те же тройки, но картами не больше двух мастей (решение Тима 21.12.2026 для рецептов в игре)
  { id: 'B1t', group: 'B', name: 'В-Д-К, до двух мастей', minCards: 3, test: (h) => twoSuits(h, mask(J, Q, K)) },
  { id: 'B2t', group: 'B', name: 'Д-К-Т, до двух мастей', minCards: 3, test: (h) => twoSuits(h, mask(Q, K, A)) },
  { id: 'D1t', group: 'D', name: '6-7-8, до двух мастей', minCards: 3, test: (h) => twoSuits(h, mask(6, 7, 8)) },
  { id: 'D2t', group: 'D', name: '7-8-9, до двух мастей', minCards: 3, test: (h) => twoSuits(h, mask(7, 8, 9)) },
  { id: 'D3t', group: 'D', name: '8-9-10, до двух мастей', minCards: 3, test: (h) => twoSuits(h, mask(8, 9, 10)) },
  // Тройки: одна масть или пара ♠+♥ / ♣+♦ (решение Тима 21.12.2026, рецепты в игре)
  { id: 'B1p', group: 'B', name: 'В-Д-К, масть или пара ♠♥/♣♦', minCards: 3, test: (h) => pairSuits(h, mask(J, Q, K)) },
  { id: 'B2p', group: 'B', name: 'Д-К-Т, масть или пара ♠♥/♣♦', minCards: 3, test: (h) => pairSuits(h, mask(Q, K, A)) },
  { id: 'D1p', group: 'D', name: '6-7-8, масть или пара ♠♥/♣♦', minCards: 3, test: (h) => pairSuits(h, mask(6, 7, 8)) },
  { id: 'D2p', group: 'D', name: '7-8-9, масть или пара ♠♥/♣♦', minCards: 3, test: (h) => pairSuits(h, mask(7, 8, 9)) },
  { id: 'D3p', group: 'D', name: '8-9-10, масть или пара ♠♥/♣♦', minCards: 3, test: (h) => pairSuits(h, mask(8, 9, 10)) },
  // E. С семёркой пик (не основной источник — есть «Шахматный конь»)
  { id: 'E1', group: 'E', name: '7♠ в руке', minCards: 1, test: (h) => h.hasJoker },
  { id: 'E2', group: 'E', name: '7♠ + любой туз', minCards: 2, test: (h) => h.hasJoker && h.rankCount[A] >= 1 },
  { id: 'E3', group: 'E', name: '6♠-7♠-8♠', minCards: 3, test: (h) => has(h.suitRanks[0], mask(6, 7, 8)) },
];

/** Объединения (верхняя оценка «если рецептом будет любая из»): по группам и все кандидаты. */
export const UNIONS: { id: string; name: string; members: number[] }[] = [
  ...(['A', 'B', 'C', 'D', 'E'] as const).map((group) => ({
    id: `ANY_${group}`,
    name: `Любая из группы ${group}`,
    members: COMBOS.map((c, i) => (c.group === group ? i : -1)).filter((i) => i >= 0),
  })),
  { id: 'ANY_ALL', name: 'Любой кандидат (все группы)', members: COMBOS.map((_, i) => i) },
  // Набор рецептов, включённый в игру (src/engine/recipes.ts): B1, B2, D1s, D2s, D3s, C2.
  { id: 'RECIPES_V3', name: 'Рецепты в игре, масть или пара ♠♥/♣♦ (B1p+B2p+D1p+D2p+D3p+C2)', members: ['B1p', 'B2p', 'D1p', 'D2p', 'D3p', 'C2'].map((id) => COMBOS.findIndex((c) => c.id === id)) },
  { id: 'RECIPES_V2', name: 'Рецепты в игре, до двух мастей (B1t+B2t+D1t+D2t+D3t+C2)', members: ['B1t', 'B2t', 'D1t', 'D2t', 'D3t', 'C2'].map((id) => COMBOS.findIndex((c) => c.id === id)) },
  { id: 'RECIPES_V1', name: 'Рецепты в игре (B1+B2+D1s+D2s+D3s+C2)', members: ['B1', 'B2', 'D1s', 'D2s', 'D3s', 'C2'].map((id) => COMBOS.findIndex((c) => c.id === id)) },
];
