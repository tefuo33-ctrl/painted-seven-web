// Предметы (docs/gameplay/ITEM_CATALOG.md): механика каждого предмета, скрытая информация, боты.

import { describe, expect, it } from 'vitest';
import { chooseBid, chooseMove } from '../src/ai/bot';
import {
  type Card,
  type GameState,
  type ItemId,
  allowedBids,
  createGame,
  dealCards,
  finishTrick,
  giveItem,
  blindHand,
  blindSlots,
  isBlindPlay,
  isJoker,
  playBlind,
  itemBlock,
  legalCardsFor,
  nextRound,
  placeBid,
  playCard,
  useItem,
  ITEM_INVENTORY_CAPACITY,
} from '../src/engine';
import { viewFor } from '../src/net/protocol';
import type { RoundSpec } from '../src/engine/rounds';

const MINUS: RoundSpec = { mode: 'minus', cards: 5 };
const PLUS: RoundSpec = { mode: 'plus', cards: 5 };
const FIVE: RoundSpec = { mode: 'normal', cards: 5 };

/** Партия из раундов по 5 карт с козырем; раздающий — игрок 0. */
function game(seed = 1, rounds: RoundSpec[] = [FIVE, FIVE, FIVE]): GameState {
  const state = createGame({ seed, firstDealer: 0, playerNames: ['A', 'B', 'C', 'D'] });
  state.rounds = rounds.map((r) => ({ ...r }));
  return state;
}

/** Заказать всем по очереди: первый разрешённый заказ (или `wanted`, если он разрешён). */
function bidAll(state: GameState, wanted: Partial<Record<number, number>> = {}): void {
  while (state.phase === 'bidding') {
    const allowed = allowedBids(state, state.turn);
    const want = wanted[state.turn];
    placeBid(state, state.turn, want !== undefined && allowed.includes(want) ? want : allowed[0]);
  }
}

/** Доиграть раунд первыми разрешёнными картами. */
function playOut(state: GameState): void {
  for (let guard = 0; guard < 100 && (state.phase === 'playing' || state.phase === 'trickEnd'); guard++) {
    if (state.phase === 'trickEnd') finishTrick(state);
    else {
      const card = legalCardsFor(state, state.turn)[0];
      playCard(state, state.turn, card, isJoker(card) ? { mode: 'low' } : undefined);
    }
  }
}

function give(state: GameState, player: number, item: ItemId): void {
  giveItem(state, player, item);
}

const same = (a: Card, b: Card) => a.suit === b.suit && a.rank === b.rank;

describe('Предметы: общее', () => {
  it('нельзя применить предмет, которого нет; предметы можно применять подряд', () => {
    const state = game();
    dealCards(state);
    expect(itemBlock(state, 0, { item: 'ITEM_CHESS_KNIGHT' })).toBe('item.notOwned');
    give(state, 0, 'ITEM_CHESS_KNIGHT');
    give(state, 0, 'ITEM_MONOCLE');
    useItem(state, 0, { item: 'ITEM_CHESS_KNIGHT' });
    expect(itemBlock(state, 0, { item: 'ITEM_MONOCLE', target: 1 })).toBeNull();
    useItem(state, 0, { item: 'ITEM_MONOCLE', target: 1 });
    expect(state.items!.inventory[0]).toEqual([]);
    expect(itemBlock(state, 0, { item: 'ITEM_MONOCLE', target: 1 })).toBe('item.notOwned');
  });

  it('две сигары подряд: заказ меняется дважды, но за границу не уходит', () => {
    const state = game(10);
    dealCards(state);
    bidAll(state, { 1: 0 });
    const bid = state.bids[1]!;
    give(state, 1, 'ITEM_CIGAR');
    give(state, 1, 'ITEM_CIGAR');
    useItem(state, 1, { item: 'ITEM_CIGAR', option: 1 });
    useItem(state, 1, { item: 'ITEM_CIGAR', option: 1 });
    expect(state.bids[1]).toBe(bid + 2);
    expect(state.items!.log.filter((e) => e.type === 'ITEM_USE_STARTED' && e.player === 1)).toHaveLength(2);
  });

  it('два монокля подряд на одного соперника показывают разные карты', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const state = game(seed);
      dealCards(state);
      if (state.hands[2].length < 2) continue;
      give(state, 0, 'ITEM_MONOCLE');
      give(state, 0, 'ITEM_MONOCLE');
      useItem(state, 0, { item: 'ITEM_MONOCLE', target: 2 });
      useItem(state, 0, { item: 'ITEM_MONOCLE', target: 2 });
      const cards = state.items!.reveals.flatMap((r) => (r.item === 'ITEM_MONOCLE' ? [`${r.card.rank}${r.card.suit}`] : []));
      expect(new Set(cards).size).toBe(2);
    }
  });

  it('старое сохранение, где предмет в этом раунде уже применяли, больше не мешает', () => {
    const state = game();
    dealCards(state);
    give(state, 0, 'ITEM_CHESS_KNIGHT');
    state.items!.used[0] = true;
    expect(itemBlock(state, 0, { item: 'ITEM_CHESS_KNIGHT' })).toBeNull();
  });

  it('предмет на противника — только на противника', () => {
    const state = game();
    dealCards(state);
    give(state, 0, 'ITEM_MONOCLE');
    expect(itemBlock(state, 0, { item: 'ITEM_MONOCLE', target: 0 })).toBe('item.badTarget');
    expect(itemBlock(state, 0, { item: 'ITEM_MONOCLE' })).toBe('item.badTarget');
    expect(itemBlock(state, 0, { item: 'ITEM_MONOCLE', target: 7 })).toBe('item.badTarget');
  });

  it('предметы стоят на столе — их видят все, каждый на своём месте', () => {
    const state = game();
    give(state, 0, 'ITEM_CIGAR');
    expect(viewFor(state, 0).items!.inventory[0]).toEqual(['ITEM_CIGAR']);
    expect(viewFor(state, 1).items!.inventory).toEqual([[], [], [], ['ITEM_CIGAR']]);
  });
});

describe('Шёлковая повязка', () => {
  it('цель в следующем раунде не получает значения своих карт до своего заказа (пакет viewFor)', () => {
    const state = game(3);
    dealCards(state);
    give(state, 0, 'ITEM_BLINDFOLD');
    useItem(state, 0, { item: 'ITEM_BLINDFOLD', target: 2 });
    // В текущем раунде ещё не действует.
    expect(viewFor(state, 2).hands[0]).toEqual(state.hands[2]);
    bidAll(state);
    playOut(state);
    nextRound(state);
    dealCards(state);
    const real = state.hands[2].map((c) => ({ ...c }));
    // Пока цель не заказала — в пакете для неё её руки нет: только заглушки.
    while (state.turn !== 2) placeBid(state, state.turn, allowedBids(state, state.turn)[0]);
    const view = viewFor(state, 2);
    expect(view.hands[0]).toHaveLength(real.length);
    const placeholder = view.hands[0][0];
    expect(view.hands[0].every((c) => same(c, placeholder))).toBe(true);
    // Ни одна настоящая карта цели (кроме случайно совпавшей с заглушкой и открытого козыря) не попала в пакет.
    const packet = JSON.stringify({ ...view, trumpCard: null, sheet: [] });
    for (const card of real) {
      if (same(card, placeholder)) continue;
      expect(packet.includes(JSON.stringify(card))).toBe(false);
    }
    // Другие свои карты видят, как обычно.
    expect(viewFor(state, 1).hands[0]).toEqual(state.hands[1]);
    // После заказа карты приходят.
    placeBid(state, 2, allowedBids(state, 2)[0]);
    expect(viewFor(state, 2).hands[0]).toEqual(state.hands[2]);
  });

  it('бот под повязкой заказывает вслепую: заказ не зависит от его карт', () => {
    const make = (seed: number) => {
      const state = game(seed);
      dealCards(state);
      give(state, 0, 'ITEM_BLINDFOLD');
      useItem(state, 0, { item: 'ITEM_BLINDFOLD', target: 1 });
      bidAll(state);
      playOut(state);
      nextRound(state);
      dealCards(state);
      while (state.turn !== 1) placeBid(state, state.turn, 0 in allowedBids(state, state.turn) ? allowedBids(state, state.turn)[0] : allowedBids(state, state.turn)[0]);
      return state;
    };
    const a = make(11);
    const b = make(12);
    // Руки разные, а заказ «слепой» одинаков при одинаковых заказах до него и одном и том же генераторе.
    a.bids = [null, null, 0, 0];
    b.bids = [null, null, 0, 0];
    const fixed = () => 0.5;
    expect(chooseBid(a, 1, 'easy', fixed)).toBe(chooseBid(b, 1, 'easy', fixed));
  });

  it('эффект снимается после раунда', () => {
    const state = game(4, [FIVE, FIVE, FIVE]);
    dealCards(state);
    give(state, 0, 'ITEM_BLINDFOLD');
    useItem(state, 0, { item: 'ITEM_BLINDFOLD', target: 1 });
    for (let round = 0; round < 2; round++) {
      bidAll(state);
      playOut(state);
      nextRound(state);
      dealCards(state);
    }
    expect(state.items!.blindfold[1]).toBe(false);
  });

  it('через «Тёмную» переносится на следующий раунд', () => {
    const state = game(5, [FIVE, { mode: 'dark', cards: 5 }, FIVE]);
    dealCards(state);
    give(state, 0, 'ITEM_BLINDFOLD');
    useItem(state, 0, { item: 'ITEM_BLINDFOLD', target: 3 });
    bidAll(state);
    playOut(state);
    nextRound(state); // «Тёмная»
    expect(state.items!.blindfold[3]).toBe(false);
    bidAll(state);
    dealCards(state);
    playOut(state);
    nextRound(state); // обычный
    expect(state.items!.blindfold[3]).toBe(true);
  });
});

describe('Конверт', () => {
  it('заказ скрыт от других до последней карты раунда, сам игрок его видит', () => {
    const state = game(6);
    dealCards(state);
    give(state, 1, 'ITEM_ENVELOPE');
    while (state.turn !== 1) placeBid(state, state.turn, allowedBids(state, state.turn)[0]);
    placeBid(state, 1, allowedBids(state, 1)[allowedBids(state, 1).length - 1]);
    useItem(state, 1, { item: 'ITEM_ENVELOPE' });
    const bid = state.bids[1];
    bidAll(state);
    expect(state.phase).toBe('playing');
    // Игрок 2 видит игрока 1 на месте 3 (по часовой от себя): заказ скрыт.
    expect(viewFor(state, 2).bids[3]).toBeNull();
    expect(viewFor(state, 1).bids[0]).toBe(bid);
    while (state.hands.some((hand) => hand.length > 0)) {
      expect(viewFor(state, 2).bids[3]).toBeNull();
      if (state.phase === 'trickEnd') finishTrick(state);
      else {
        const card = legalCardsFor(state, state.turn)[0];
        playCard(state, state.turn, card, isJoker(card) ? { mode: 'low' } : undefined);
      }
    }
    // Последняя карта на столе — конверт открыт, и в итогах раунда заказ виден.
    expect(viewFor(state, 2).bids[3]).toBe(bid);
    finishTrick(state);
    expect(viewFor(state, 2).bids[3]).toBe(bid);
  });

  it('разрешённые заказы последнему считает сервер (скрытый заказ учитывается в запрете суммы)', () => {
    const state = game(7);
    dealCards(state);
    give(state, 1, 'ITEM_ENVELOPE');
    useItem(state, 1, { item: 'ITEM_ENVELOPE' });
    while (state.turn !== 0) placeBid(state, state.turn, allowedBids(state, state.turn)[0]);
    expect(viewFor(state, 0).items!.allowedBids).toEqual(allowedBids(state, 0));
  });
});

describe('Бутылка виски', () => {
  it('заказы меняются местами одной операцией; второй раз в раунде нельзя', () => {
    const state = game(8);
    dealCards(state);
    bidAll(state, { 1: 3, 2: 0, 3: 1, 0: 0 });
    const before = state.bids.slice();
    give(state, 1, 'ITEM_WHISKEY');
    give(state, 1, 'ITEM_WHISKEY');
    useItem(state, 1, { item: 'ITEM_WHISKEY', target: 3 });
    expect(state.bids[1]).toBe(before[3]);
    expect(state.bids[3]).toBe(before[1]);
    expect(state.bids[0]).toBe(before[0]);
    expect(state.bids.reduce<number>((s, b) => s + b!, 0)).toBe(before.reduce<number>((s, b) => s + b!, 0));
    // Вторая бутылка подряд меняет заказы обратно.
    useItem(state, 1, { item: 'ITEM_WHISKEY', target: 3 });
    expect(state.bids).toEqual(before);
  });

  it('обмен возможен в любой момент раунда, и с владельцем конверта тоже', () => {
    const state = game(9);
    dealCards(state);
    give(state, 2, 'ITEM_ENVELOPE');
    useItem(state, 2, { item: 'ITEM_ENVELOPE' });
    bidAll(state);
    give(state, 1, 'ITEM_WHISKEY');
    expect(itemBlock(state, 1, { item: 'ITEM_WHISKEY', target: 2 })).toBeNull();
    const card = legalCardsFor(state, state.turn)[0];
    playCard(state, state.turn, card, isJoker(card) ? { mode: 'low' } : undefined);
    expect(itemBlock(state, 1, { item: 'ITEM_WHISKEY', target: 2 })).toBeNull();
    // Игрок чужой заказ под конвертом не видит: слишком большую разницу назовёт сервер.
    state.bids[1] = 0;
    state.bids[2] = 5;
    const mine = viewFor(state, 1);
    expect(itemBlock(mine, 0, { item: 'ITEM_WHISKEY', target: 1 })).toBeNull();
    expect(itemBlock(state, 1, { item: 'ITEM_WHISKEY', target: 2 })).toBe('item.bidsTooFar');
    expect(itemBlock(state, 1, { item: 'ITEM_WHISKEY', target: 3 })).toBeNull();
  });

  it('заказы, которые отличаются больше чем на 3, не меняются', () => {
    const state = game(8);
    dealCards(state);
    bidAll(state, { 1: 3, 2: 0, 3: 1, 0: 0 });
    give(state, 1, 'ITEM_WHISKEY');
    state.bids[1] = 5;
    state.bids[3] = 1;
    expect(itemBlock(state, 1, { item: 'ITEM_WHISKEY', target: 3 })).toBe('item.bidsTooFar');
    state.bids[3] = 2; // разница ровно 3 — можно
    expect(itemBlock(state, 1, { item: 'ITEM_WHISKEY', target: 3 })).toBeNull();
  });

  it('обмен посреди раунда: недобор уходит к противнику, взятые взятки остаются у каждого свои', () => {
    const state = game(8);
    dealCards(state);
    bidAll(state, { 1: 3, 2: 0, 3: 1, 0: 0 });
    state.taken = [0, 1, 0, 1];
    const [mine, his] = [state.bids[1], state.bids[3]];
    const card = legalCardsFor(state, state.turn)[0];
    playCard(state, state.turn, card, isJoker(card) ? { mode: 'low' } : undefined);
    give(state, 1, 'ITEM_WHISKEY');
    useItem(state, 1, { item: 'ITEM_WHISKEY', target: 3 });
    expect([state.bids[1], state.bids[3]]).toEqual([his, mine]);
    expect(state.taken).toEqual([0, 1, 0, 1]);
    // Последняя взятка ещё на столе — меняться можно: очки не посчитаны.
    give(state, 1, 'ITEM_WHISKEY');
    state.hands = state.hands.map(() => []);
    expect(itemBlock(state, 1, { item: 'ITEM_WHISKEY', target: 3 })).toBeNull();
  });
});

describe('Сигара', () => {
  it('±1 в границах заказа, в любой момент раунда', () => {
    const state = game(10);
    dealCards(state);
    bidAll(state, { 1: 0, 2: 5 });
    give(state, 1, 'ITEM_CIGAR');
    give(state, 2, 'ITEM_CIGAR');
    give(state, 3, 'ITEM_CIGAR');
    if (state.bids[1] === 0) expect(itemBlock(state, 1, { item: 'ITEM_CIGAR', option: -1 })).toBe('item.outOfRange');
    if (state.bids[2] === 5) expect(itemBlock(state, 2, { item: 'ITEM_CIGAR', option: 1 })).toBe('item.outOfRange');
    expect(itemBlock(state, 1, { item: 'ITEM_CIGAR' })).toBe('item.badOption');
    const was = state.bids[1]!;
    useItem(state, 1, { item: 'ITEM_CIGAR', option: 1 });
    expect(state.bids[1]).toBe(was + 1);
    const card = legalCardsFor(state, state.turn)[0];
    playCard(state, state.turn, card, isJoker(card) ? { mode: 'low' } : undefined);
    expect(itemBlock(state, 3, { item: 'ITEM_CIGAR', option: 1 })).toBeNull();
  });
});

describe('Монокль', () => {
  it('карта из руки цели, рука не меняется, видит только применивший', () => {
    const state = game(13);
    dealCards(state);
    give(state, 0, 'ITEM_MONOCLE');
    const hand = state.hands[2].map((c) => ({ ...c }));
    useItem(state, 0, { item: 'ITEM_MONOCLE', target: 2 });
    const reveal = state.items!.reveals[0];
    expect(reveal.item).toBe('ITEM_MONOCLE');
    if (reveal.item !== 'ITEM_MONOCLE') return;
    expect(hand.some((c) => same(c, reveal.card))).toBe(true);
    expect(state.hands[2]).toEqual(hand);
    const mine = viewFor(state, 0).items!.reveals;
    expect(mine).toHaveLength(1);
    for (const other of [1, 2, 3]) expect(viewFor(state, other).items!.reveals).toEqual([]);
  });

  it('карта случайная: при разных раздачах — разные позиции в руке', () => {
    const positions = new Set<number>();
    for (let seed = 0; seed < 30; seed++) {
      const state = game(seed);
      dealCards(state);
      give(state, 0, 'ITEM_MONOCLE');
      useItem(state, 0, { item: 'ITEM_MONOCLE', target: 1 });
      const reveal = state.items!.reveals[0];
      if (reveal.item === 'ITEM_MONOCLE') positions.add(state.hands[1].findIndex((c) => same(c, reveal.card)));
    }
    expect(positions.size).toBeGreaterThan(2);
  });
});

describe('Шахматный конь', () => {
  it('показывает настоящего владельца 7♠ при разных раздачах; «ни у кого», если её нет на руках', () => {
    let nobody = false;
    for (let seed = 0; seed < 40; seed++) {
      const state = game(seed, [{ mode: 'normal', cards: 1 }]);
      dealCards(state);
      give(state, 0, 'ITEM_CHESS_KNIGHT');
      useItem(state, 0, { item: 'ITEM_CHESS_KNIGHT' });
      const reveal = state.items!.reveals[0];
      if (reveal.item !== 'ITEM_CHESS_KNIGHT') throw new Error('нет результата');
      const owner = state.hands.findIndex((h) => h.some(isJoker));
      expect(reveal.owner).toBe(owner >= 0 ? owner : null);
      if (owner < 0) nobody = true;
      for (const other of [1, 2, 3]) expect(viewFor(state, other).items!.reveals).toEqual([]);
    }
    expect(nobody).toBe(true);
  });

  it('в пакете для применившего номер владельца — в его счёте мест', () => {
    for (let seed = 0; seed < 20; seed++) {
      const state = game(seed);
      dealCards(state);
      give(state, 2, 'ITEM_CHESS_KNIGHT');
      useItem(state, 2, { item: 'ITEM_CHESS_KNIGHT' });
      const owner = state.hands.findIndex((h) => h.some(isJoker));
      const reveal = viewFor(state, 2).items!.reveals[0];
      if (reveal.item !== 'ITEM_CHESS_KNIGHT') throw new Error('нет результата');
      expect(reveal.owner).toBe(owner >= 0 ? (owner - 2 + 4) % 4 : null);
    }
  });
});

describe('Розовые очки', () => {
  it('считают козыри у противников, 7♠ не считают, ничья — все с наибольшим', () => {
    let tie = false;
    for (let seed = 0; seed < 60; seed++) {
      const state = game(seed);
      dealCards(state);
      if (state.trump === null) continue;
      give(state, 0, 'ITEM_PINK_GLASSES');
      useItem(state, 0, { item: 'ITEM_PINK_GLASSES' });
      const reveal = state.items!.reveals[0];
      if (reveal.item !== 'ITEM_PINK_GLASSES') throw new Error('нет результата');
      const expected = state.hands.map((h, p) => (p === 0 ? null : h.filter((c) => c.suit === state.trump && !isJoker(c)).length));
      expect(reveal.counts).toEqual(expected);
      const best = Math.max(...expected.map((c) => c ?? -1));
      expect(reveal.most).toEqual(expected.flatMap((c, p) => (c === best ? [p] : [])));
      if (reveal.most.length > 1) tie = true;
    }
    expect(tie).toBe(true);
  });

  it('без козыря ждут раунда с козырем; его больше не будет — не применить', () => {
    const state = game(1, [{ mode: 'noTrump', cards: 5 }]);
    dealCards(state);
    give(state, 0, 'ITEM_PINK_GLASSES');
    expect(itemBlock(state, 0, { item: 'ITEM_PINK_GLASSES' })).toBe('item.tooLate');
  });
});

describe('Предмет можно применить в любой момент', () => {
  it('виски до раздачи: ждёт заказов и меняет заказы, как только все заказали', () => {
    const state = game(8, [FIVE, FIVE]);
    give(state, 1, 'ITEM_WHISKEY');
    useItem(state, 1, { item: 'ITEM_WHISKEY', target: 3 });
    expect(state.items!.inventory[1]).toEqual([]);
    expect(state.items!.waiting).toEqual([{ player: 1, item: 'ITEM_WHISKEY', target: 3 }]);
    expect(viewFor(state, 3).items!.waiting).toEqual([{ player: 2, item: 'ITEM_WHISKEY', target: 0 }]);
    dealCards(state);
    const placed: number[] = [];
    while (state.phase === 'bidding') {
      const [player, bid] = [state.turn, allowedBids(state, state.turn)[state.turn === 1 ? 2 : 0]];
      placed[player] = bid;
      placeBid(state, player, bid);
    }
    expect([state.bids[1], state.bids[3]]).toEqual([placed[3], placed[1]]);
    expect(state.items!.waiting).toEqual([]);
    expect(state.items!.log.filter((e) => e.type === 'ITEM_USE_STARTED')).toHaveLength(1);
  });

  it('заказы разошлись больше чем на 3 — виски не пропадает, а ждёт следующего раунда', () => {
    const state = game(8, [FIVE, FIVE]);
    give(state, 1, 'ITEM_WHISKEY');
    useItem(state, 1, { item: 'ITEM_WHISKEY', target: 2 }); // до раздачи
    dealCards(state);
    bidAll(state, { 1: 5, 2: 0 });
    expect([state.bids[1], state.bids[2]]).toEqual([5, 0]);
    expect(state.items!.waiting).toHaveLength(1);
  });

  it('сигара во время заказов меняет свой заказ после всех; куда — другим не видно', () => {
    const state = game(10);
    dealCards(state);
    give(state, 2, 'ITEM_CIGAR');
    useItem(state, 2, { item: 'ITEM_CIGAR', option: 1 });
    expect(JSON.stringify(viewFor(state, 0).items!.waiting)).not.toContain('option');
    bidAll(state, { 2: 1 });
    expect(state.bids[2]).toBe(2);
  });

  it('монокль, конь и очки до раздачи срабатывают сразу после неё', () => {
    const state = game(1);
    (['ITEM_MONOCLE', 'ITEM_CHESS_KNIGHT', 'ITEM_PINK_GLASSES'] as const).forEach((item, player) => {
      give(state, player, item);
      useItem(state, player, { item, target: item === 'ITEM_MONOCLE' ? 3 : undefined });
    });
    expect(state.items!.reveals).toEqual([]);
    dealCards(state);
    expect(state.items!.reveals.map((r) => r.item)).toEqual(state.trump ? ['ITEM_MONOCLE', 'ITEM_CHESS_KNIGHT', 'ITEM_PINK_GLASSES'] : ['ITEM_MONOCLE', 'ITEM_CHESS_KNIGHT']);
  });

  it('конверт посреди раунда прячет заказ следующего', () => {
    const state = game(6);
    dealCards(state);
    bidAll(state);
    const card = legalCardsFor(state, state.turn)[0];
    playCard(state, state.turn, card, isJoker(card) ? { mode: 'low' } : undefined);
    give(state, 1, 'ITEM_ENVELOPE');
    useItem(state, 1, { item: 'ITEM_ENVELOPE' });
    expect(viewFor(state, 0).bids[1]).toBe(state.bids[1]);
    playOut(state);
    nextRound(state);
    expect(state.items!.envelope[1]).toBe(true);
    expect(state.items!.waiting).toEqual([]);
  });
});

describe('Карточный пресс', () => {
  /** Найти раздачу, где у цели в следующем раунде есть 7♠, и довести до её хода с 7♠ на руке. */
  function pressedWithJoker(): GameState | null {
    for (let seed = 0; seed < 200; seed++) {
      const state = game(seed, [FIVE, { mode: 'normal', cards: 9 }, FIVE]);
      dealCards(state);
      give(state, 0, 'ITEM_CARD_PRESS');
      useItem(state, 0, { item: 'ITEM_CARD_PRESS', target: 2 });
      bidAll(state);
      playOut(state);
      nextRound(state);
      dealCards(state);
      if (!state.hands[2].some(isJoker)) continue;
      bidAll(state);
      // Доиграть до хода игрока 2, когда 7♠ ему разрешена.
      for (let guard = 0; guard < 100 && state.phase !== 'roundEnd'; guard++) {
        if (state.phase === 'trickEnd') {
          finishTrick(state);
          continue;
        }
        if (state.turn === 2 && legalCardsFor(state, 2).some(isJoker)) return state;
        const legal = legalCardsFor(state, state.turn).filter((c) => !isJoker(c));
        const card = legal[0] ?? legalCardsFor(state, state.turn)[0];
        playCard(state, state.turn, card, isJoker(card) ? { mode: 'low' } : undefined);
      }
    }
    return null;
  }

  it('запрещает только «самую сильную» 7♠; «самую слабую» можно', () => {
    const state = pressedWithJoker();
    expect(state).not.toBeNull();
    const joker = state!.hands[2].find(isJoker)!;
    expect(() => playCard(state!, 2, joker, { mode: 'high' })).toThrow('item.pressed');
    playCard(state!, 2, joker, { mode: 'low' });
    expect(state!.trick.some((p) => p.player === 2 && isJoker(p.card))).toBe(true);
  });

  it('в текущем раунде не действует, после следующего — снимается', () => {
    const state = game(2, [FIVE, FIVE, FIVE]);
    dealCards(state);
    give(state, 0, 'ITEM_CARD_PRESS');
    useItem(state, 0, { item: 'ITEM_CARD_PRESS', target: 1 });
    expect(state.items!.press[1]).toBe(false);
    bidAll(state);
    playOut(state);
    nextRound(state);
    expect(state.items!.press[1]).toBe(true);
    dealCards(state);
    bidAll(state);
    playOut(state);
    nextRound(state);
    expect(state.items!.press[1]).toBe(false);
  });
});

describe('«Минуса» и «Плюса»: предметы меняют взятки', () => {
  it('виски: взятки меняются местами, только если разница — одна', () => {
    const state = game(8, [MINUS, FIVE]);
    dealCards(state);
    state.items!.inventory[1] = ['ITEM_WHISKEY', 'ITEM_WHISKEY', 'ITEM_WHISKEY'];
    state.taken = [0, 2, 1, 0];
    expect(itemBlock(state, 1, { item: 'ITEM_WHISKEY', target: 3 })).toBe('item.tricksTooFar');
    useItem(state, 1, { item: 'ITEM_WHISKEY', target: 2 });
    expect(state.taken).toEqual([0, 1, 2, 0]);
    expect(state.items!.waiting ?? []).toEqual([]);
    state.taken = [0, 1, 1, 0];
    expect(itemBlock(state, 1, { item: 'ITEM_WHISKEY', target: 2 })).toBe('item.sameTricks');
  });

  it('сигара: взятка +1 или −1, не меньше нуля; в очки идёт новое число', () => {
    const state = game(8, [PLUS, FIVE]);
    dealCards(state);
    give(state, 1, 'ITEM_CIGAR');
    expect(itemBlock(state, 1, { item: 'ITEM_CIGAR', option: -1 })).toBe('item.outOfRange');
    useItem(state, 1, { item: 'ITEM_CIGAR', option: 1 });
    expect(state.taken[1]).toBe(1);
    playOut(state);
    expect(state.sheet[0].cells.reduce((sum, cell) => sum + cell.tricks, 0)).toBe(6);
    expect(Math.max(...state.sheet[0].cells.map((cell) => cell.tricks))).toBeLessThanOrEqual(5);
  });

  it('виски и сигара, которые ждали заказов, взятки «Минусов» не трогают', () => {
    const state = game(8, [FIVE, MINUS, FIVE]);
    give(state, 1, 'ITEM_WHISKEY');
    useItem(state, 1, { item: 'ITEM_WHISKEY', target: 2 });
    dealCards(state);
    bidAll(state, { 1: 5, 2: 0 });
    playOut(state);
    nextRound(state);
    dealCards(state);
    playOut(state);
    expect(state.items!.waiting).toHaveLength(1);
  });
});

describe('Повязка в «Минусах» и «Плюсах»: игра вслепую', () => {
  const blind = (seed: number, round: RoundSpec) => {
    const state = game(seed, [FIVE, round, FIVE]);
    dealCards(state);
    give(state, 0, 'ITEM_BLINDFOLD');
    useItem(state, 0, { item: 'ITEM_BLINDFOLD', target: 1 });
    bidAll(state);
    playOut(state);
    nextRound(state);
    dealCards(state);
    return state;
  };

  it('пакет не выдаёт карт и порядка; светятся ровно разрешённые, и ход по месту — всегда законный', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const state = blind(seed, seed % 2 ? MINUS : PLUS);
      for (let guard = 0; guard < 60 && state.phase !== 'roundEnd'; guard++) {
        if (state.phase === 'trickEnd') {
          finishTrick(state);
          continue;
        }
        if (state.turn !== 1) {
          const card = legalCardsFor(state, state.turn)[0];
          playCard(state, state.turn, card, isJoker(card) ? { mode: 'low' } : undefined);
          continue;
        }
        const view = viewFor(state, 1);
        expect(isBlindPlay(view, 0)).toBe(true);
        expect(new Set(view.hands[0].map((c) => `${c.suit}${c.rank}`)).size).toBe(1);
        expect(JSON.stringify(view.items)).not.toContain('blindSeed');
        const slots = blindSlots(view, 0);
        expect(slots).toEqual(blindSlots(state, 1));
        expect(slots.filter(Boolean)).toHaveLength(legalCardsFor(state, 1).length);
        const dark = slots.indexOf(false);
        if (dark >= 0) expect(() => playBlind(state, 1, dark)).toThrow();
        const slot = slots.lastIndexOf(true);
        const card = blindHand(state, 1)[slot];
        playBlind(state, 1, slot);
        expect(same(state.trick[state.trick.length - 1].card, card)).toBe(true);
      }
      expect(state.phase).toBe('roundEnd');
      nextRound(state);
      expect(state.items!.blindfold[1]).toBe(false);
    }
  });

  it('карты перемешаны, другие игроки своё видят, чужие места мне не сообщают', () => {
    let moved = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const state = blind(seed, MINUS);
      if (JSON.stringify(blindHand(state, 1)) !== JSON.stringify(state.hands[1])) moved++;
      expect(viewFor(state, 2).hands[0]).toEqual(state.hands[2]);
      expect(viewFor(state, 2).items!.blindSlots).toBeUndefined();
    }
    expect(moved).toBeGreaterThan(7);
  });

  it('бот под повязкой тянет любую из разрешённых карт', () => {
    const state = blind(3, MINUS);
    state.turn = 1;
    state.trick = [];
    const picks = new Set([0.01, 0.3, 0.5, 0.7, 0.99].map((r) => JSON.stringify(chooseMove(state, 1, 'expert', () => r).card)));
    expect(picks.size).toBe(legalCardsFor(state, 1).length);
  });
});

describe('Ячейки предметов', () => {
  it('больше ITEM_INVENTORY_CAPACITY (сейчас 3) предметов у игрока быть не может', () => {
    const state = game();
    give(state, 0, 'ITEM_CIGAR');
    give(state, 0, 'ITEM_MONOCLE');
    give(state, 0, 'ITEM_WHISKEY');
    expect(() => give(state, 0, 'ITEM_ENVELOPE')).toThrow('item.inventoryFull');
    expect(state.items!.inventory[0]).toHaveLength(ITEM_INVENTORY_CAPACITY);
  });
});
