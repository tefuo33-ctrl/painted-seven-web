// Проверка достоверности: быстрые проверки комбинаций (combos.ts) сравниваются с простой независимой
// реализацией «в лоб» по спискам карт — на руках из настоящих раздач движка и на ручных примерах.
// Запуск: npx tsx tools/item-sim/verifyCombos.ts

import { type Card, createDeck, deal, parseCards, shuffle } from '../../src/engine';
import { COMBOS, handInfo } from './combos';

const FACE = [11, 12, 13];
const hasCard = (hand: Card[], suit: string, rank: number) => hand.some((c) => c.suit === suit && c.rank === rank);
const SUITS = ['spades', 'clubs', 'diamonds', 'hearts'];
const ofRank = (hand: Card[], rank: number) => hand.filter((c) => c.rank === rank).length;
const suitedAll = (hand: Card[], ranks: number[]) => SUITS.some((s) => ranks.every((r) => hasCard(hand, s, r)));
const anyAll = (hand: Card[], ranks: number[]) => ranks.every((r) => hand.some((c) => c.rank === r));
/** Каждый ранг есть хотя бы в одной из двух мастей (перебор пар, в лоб). */
function twoAll(hand: Card[], ranks: number[]): boolean {
  return SUITS.some((a) => SUITS.some((b) => ranks.every((r) => hasCard(hand, a, r) || hasCard(hand, b, r))));
}
/** Одна масть или пара пики+черви / трефы+бубны (в лоб). */
function pairAll(hand: Card[], ranks: number[]): boolean {
  const pairs = [['spades', 'spades'], ['clubs', 'clubs'], ['diamonds', 'diamonds'], ['hearts', 'hearts'], ['spades', 'hearts'], ['clubs', 'diamonds']];
  return pairs.some(([a, b]) => ranks.every((r) => hasCard(hand, a, r) || hasCard(hand, b, r)));
}
function suitedRun(hand: Card[], length: number): boolean {
  for (let low = 6; low + length - 1 <= 14; low++) if (suitedAll(hand, Array.from({ length }, (_, i) => low + i))) return true;
  return false;
}
function maxRank(hand: Card[]): number {
  let best = 0;
  for (let r = 6; r <= 14; r++) best = Math.max(best, ofRank(hand, r));
  return best;
}

/** Независимая реализация: id → проверка по списку карт. */
const NAIVE: Record<string, (hand: Card[]) => boolean> = {
  A1: (h) => ofRank(h, 11) >= 2,
  A2: (h) => ofRank(h, 12) >= 2,
  A3: (h) => ofRank(h, 13) >= 2,
  A4: (h) => ofRank(h, 14) >= 2,
  A5: (h) => SUITS.some((s) => h.filter((c) => c.suit === s && FACE.includes(c.rank)).length >= 2),
  A6: (h) => suitedAll(h, [11, 12]),
  A7: (h) => suitedAll(h, [12, 13]),
  A8: (h) => suitedAll(h, [13, 14]),
  B1: (h) => suitedAll(h, [11, 12, 13]),
  B2: (h) => suitedAll(h, [12, 13, 14]),
  B3: (h) => new Set(h.filter((c) => FACE.includes(c.rank)).map((c) => c.suit)).size >= 3,
  B4: (h) => maxRank(h) >= 3,
  B5: (h) => suitedRun(h, 3),
  C1: (h) => suitedAll(h, [11, 12, 13, 14]),
  C2: (h) => maxRank(h) >= 4,
  C3: (h) => suitedRun(h, 4),
  C4: (h) => h.filter((c) => FACE.includes(c.rank)).length >= 4,
  C5: (h) => ofRank(h, 14) >= 4,
  D1s: (h) => suitedAll(h, [6, 7, 8]),
  D2s: (h) => suitedAll(h, [7, 8, 9]),
  D3s: (h) => suitedAll(h, [8, 9, 10]),
  D4s: (h) => suitedAll(h, [6, 7, 8, 9]),
  D5s: (h) => suitedAll(h, [7, 8, 9, 10]),
  D1m: (h) => anyAll(h, [6, 7, 8]),
  D2m: (h) => anyAll(h, [7, 8, 9]),
  D3m: (h) => anyAll(h, [8, 9, 10]),
  D4m: (h) => anyAll(h, [6, 7, 8, 9]),
  D5m: (h) => anyAll(h, [7, 8, 9, 10]),
  B1t: (h) => twoAll(h, [11, 12, 13]),
  B2t: (h) => twoAll(h, [12, 13, 14]),
  D1t: (h) => twoAll(h, [6, 7, 8]),
  D2t: (h) => twoAll(h, [7, 8, 9]),
  D3t: (h) => twoAll(h, [8, 9, 10]),
  B1p: (h) => pairAll(h, [11, 12, 13]),
  B2p: (h) => pairAll(h, [12, 13, 14]),
  D1p: (h) => pairAll(h, [6, 7, 8]),
  D2p: (h) => pairAll(h, [7, 8, 9]),
  D3p: (h) => pairAll(h, [8, 9, 10]),
  E1: (h) => hasCard(h, 'spades', 7),
  E2: (h) => hasCard(h, 'spades', 7) && ofRank(h, 14) >= 1,
  E3: (h) => hasCard(h, 'spades', 6) && hasCard(h, 'spades', 7) && hasCard(h, 'spades', 8),
};

let errors = 0;
let checked = 0;
const rng = { seed: 424242 };
for (let n = 0; n < 50000; n++) {
  const deck = shuffle(createDeck(), rng);
  const size = 1 + (n % 9);
  const { hands } = deal(deck, 4, size, n % 4);
  for (const hand of hands) {
    const info = handInfo(hand);
    for (const combo of COMBOS) {
      const fast = hand.length >= combo.minCards && combo.test(info);
      const naive = NAIVE[combo.id](hand);
      checked++;
      if (fast !== naive) {
        errors++;
        if (errors < 10) console.log('расхождение', combo.id, JSON.stringify(hand), fast, naive);
      }
    }
  }
}

// Ручные примеры: [рука, какие комбинации должны быть].
const manual: [string, string[]][] = [
  ['♥В ♣В', ['A1']],
  ['♥В ♥Д ♥К', ['A5', 'A6', 'A7', 'B1', 'B5', 'B1t', 'B1p']],
  ['♠7 ♠6 ♠8', ['B5', 'D1s', 'D1m', 'D1t', 'D1p', 'E1', 'E3']],
  ['♥Т ♣Т ♦Т ♠Т', ['A4', 'B4', 'C2', 'C5']],
  ['♥В ♣Д ♦К', ['B3']],
  ['♠7 ♥Т', ['E1', 'E2']],
  ['♥7 ♣8 ♦9 ♠10', ['D2m', 'D3m', 'D5m']],
];
for (const [text, expected] of manual) {
  const hand = parseCards(text);
  const info = handInfo(hand);
  const got = COMBOS.filter((c) => hand.length >= c.minCards && c.test(info)).map((c) => c.id);
  const ok = got.length === expected.length && got.every((id) => expected.includes(id));
  if (!ok) {
    errors++;
    console.log('ручной пример не сошёлся:', text, 'ожидали', expected.join(','), 'получили', got.join(','));
  }
}

console.log(`проверено ${checked} пар «рука × комбинация» + ${manual.length} ручных примеров; расхождений: ${errors}`);
process.exit(errors === 0 ? 0 : 1);
