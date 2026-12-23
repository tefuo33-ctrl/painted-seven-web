// Получение предметов (ТЗ Тима 21.12.2026, docs/gameplay/ITEM_ACQUISITION_TASK_FROM_TIM.md, часть 10).
import { describe, expect, it } from 'vitest';
import { chooseBid, chooseMove } from '../src/ai/bot';
import {
  type GameState,
  type ItemId,
  rewardCount,
  FREE_ITEMS,
  ITEM_IDS,
  ITEM_INVENTORY_CAPACITY,
  allowedBids,
  awardRoundItems,
  createGame,
  dealCards,
  dealtItems,
  finishTrick,
  findRecipes,
  giveItem,
  hasBidding,
  itemBlock,
  nextRandom,
  nextRound,
  parseCards,
  placeBid,
  playCard,
  respondOffer,
  useItem,
} from '../src/engine';
import { viewFor } from '../src/net/protocol';
import { cleanSettings } from '../server/validate';

const ids = (hand: string) => findRecipes(parseCards(hand)).map((h) => h.recipe);

/** Партия с ботами до конца; после каждого раунда — проверка награды по правилу. */
function playChecked(seed: number, check: (game: GameState, before: number[]) => void, settings = {}): GameState {
  const game = createGame({ seed, settings });
  const botRng = { seed: seed * 31 };
  const random = () => nextRandom(botRng);
  let before: number[] = [];
  while (game.phase !== 'gameOver') {
    if (game.phase === 'deal') dealCards(game);
    else if (game.phase === 'bidding') placeBid(game, game.turn, chooseBid(game, game.turn, 'normal', random));
    else if (game.phase === 'playing') {
      if (game.trick.length === 0 && game.hands.every((h) => h.length === game.rounds[game.roundIndex].cards)) {
        before = game.items ? game.items.inventory.map((inv) => inv.length) : [];
      }
      const move = chooseMove(game, game.turn, 'normal', random);
      playCard(game, game.turn, move.card, move.joker);
    } else if (game.phase === 'trickEnd') finishTrick(game);
    else if (game.phase === 'roundEnd') {
      check(game, before);
      // Решения о наградах при полном запасе не принимаем — как бот: отказ при следующем раунде.
      nextRound(game);
    }
  }
  return game;
}

describe('Рецепты в руке', () => {
  it('1: находятся по первоначальной руке, только нужные карты', () => {
    expect(ids('♥В ♥Д ♥К ♣6')).toEqual(['RECIPE_COURT']);
    expect(ids('♦Д ♦К ♦Т')).toEqual(['RECIPE_CROWN']);
    expect(ids('♠6 ♠7 ♠8')).toEqual(['RECIPE_LOW_STAIR']);
    expect(ids('♣7 ♣8 ♣9 ♣10')).toEqual(['RECIPE_MID_STAIR', 'RECIPE_HIGH_STAIR']);
    expect(ids('♥6 ♣6 ♦6 ♠6')).toEqual(['RECIPE_FOUR_KIND']);
    // Две масти — годится (решение Тима: Д♠ К♥ Т♥ — тоже «Корона»); три — нет.
    expect(ids('♠Д ♥К ♥Т')).toEqual(['RECIPE_CROWN']);
    expect(ids('♥В ♥Д ♣К')).toEqual(['RECIPE_COURT']);
    expect(ids('♦6 ♣7 ♦8')).toEqual(['RECIPE_LOW_STAIR']);
    expect(ids('♥В ♦Д ♣К')).toEqual([]); // три масти
    expect(ids('♠8 ♥9 ♣10')).toEqual([]); // три масти
    expect(ids('♥В ♥Д')).toEqual([]); // мало карт
  });

  it('3: подсвечиваются все карты комбинации; карта в двух рецептах — без копий в руке', () => {
    const hits = findRecipes(parseCards('♥В ♥Д ♥К ♥Т ♣6'));
    expect(hits.map((h) => h.recipe)).toEqual(['RECIPE_COURT', 'RECIPE_CROWN']);
    // Две масти: по одной карте на ранг, только карты рецепта.
    const two = findRecipes(parseCards('♠Д ♥К ♥Т ♣6 ♦9'));
    expect(two).toEqual([{ recipe: 'RECIPE_CROWN', cards: parseCards('♠Д ♥К ♥Т') }]);
    expect(hits[0].cards).toHaveLength(3);
    expect(hits[1].cards).toHaveLength(3);
    const union = new Set(hits.flatMap((h) => h.cards.map((c) => `${c.rank}${c.suit}`)));
    expect(union.size).toBe(4); // Д и К — в обоих, но это одни и те же карты
  });

  it('снимок руки не меняется, когда карты уходят в игру', () => {
    const game = createGame({ seed: 5 });
    dealCards(game);
    const snapshot = JSON.stringify(game.items!.initialHands);
    game.hands[0].pop();
    expect(JSON.stringify(game.items!.initialHands)).toBe(snapshot);
  });
});

describe('Скрытность', () => {
  it('2/15: рецепты видит только владелец; снимок рук и генератор предметов не уходят никому', () => {
    const game = createGame({ seed: 7 });
    dealCards(game);
    game.hands[1] = parseCards('♥В ♥Д ♥К ♣6 ♣7 ♣8 ♦9 ♦10 ♠Т');
    dealtItems(game);
    const mine = viewFor(game, 1);
    // Д-К-Т из двух мастей (♥Д ♥К ♠Т), 7-8-9 и 8-9-10 — тоже (трефы и бубны).
    expect(mine.items!.combos![0].map((h) => h.recipe)).toEqual(['RECIPE_COURT', 'RECIPE_CROWN', 'RECIPE_LOW_STAIR', 'RECIPE_MID_STAIR', 'RECIPE_HIGH_STAIR']);
    for (const me of [0, 2, 3]) {
      const other = viewFor(game, me);
      const text = JSON.stringify(other.items);
      expect(other.items!.combos!.every((hits, seat) => seat === 0 || hits.length === 0)).toBe(true);
      expect(text).not.toContain('RECIPE_COURT');
      expect(other.items!.initialHands).toBeUndefined();
      expect(other.items!.rng).toBeUndefined();
    }
  });

  it('под повязкой рецепты не показываются до своего заказа', () => {
    const game = createGame({ seed: 3, firstDealer: 0 });
    game.rounds = [{ mode: 'normal', cards: 5 }, { mode: 'normal', cards: 5 }];
    giveItem(game, 2, 'ITEM_BLINDFOLD');
    useItem(game, 2, { item: 'ITEM_BLINDFOLD', target: 1 });
    dealCards(game);
    while (game.phase === 'bidding') placeBid(game, game.turn, allowedBids(game, game.turn)[0]);
    while (game.phase !== 'roundEnd') {
      if (game.phase === 'trickEnd') finishTrick(game);
      else playCard(game, game.turn, chooseMove(game, game.turn, 'normal').card);
    }
    nextRound(game);
    dealCards(game);
    game.hands[1] = parseCards('♥В ♥Д ♥К ♣6 ♣9');
    dealtItems(game);
    expect(game.items!.blindfold[1]).toBe(true);
    expect(viewFor(game, 1).items!.combos![0]).toEqual([]);
    while (game.turn !== 1) placeBid(game, game.turn, allowedBids(game, game.turn)[0]);
    placeBid(game, 1, allowedBids(game, 1)[0]);
    expect(viewFor(game, 1).items!.combos![0].map((h) => h.recipe)).toEqual(['RECIPE_COURT']);
  });
});

describe('Награды', () => {
  /** Раунд, где у игрока 0 рецепт; таблица раунда — какую надо. */
  function endedRound(cells: { bid: number | null; tricks: number }[], mode: 'normal' | 'minus' = 'normal'): GameState {
    const game = createGame({ seed: 11, firstDealer: 3 });
    game.rounds = [{ mode, cards: 5 }, { mode, cards: 5 }];
    dealCards(game);
    game.hands[0] = parseCards('♥В ♥Д ♥К ♥Т ♣6'); // два рецепта сразу
    game.hands[2] = parseCards('♠6 ♠7 ♠8 ♦9 ♦10');
    dealtItems(game);
    game.phase = 'roundEnd';
    game.sheet.push({
      round: game.rounds[0],
      trump: null,
      dealer: 3,
      cells: cells.map((c) => ({ ...c, points: 0, star: false, penalty: 0, total: 0 })),
    });
    awardRoundItems(game);
    return game;
  }
  const none = { bid: 1, tricks: 0 };

  it('6: рецепт + выполненный заказ → один предмет', () => {
    const game = endedRound([{ bid: 2, tricks: 2 }, none, none, none]);
    expect(game.items!.inventory[0]).toHaveLength(1);
    expect(ITEM_IDS).toContain(game.items!.inventory[0][0]);
    expect(game.items!.log.some((e) => e.type === 'ITEM_AWARDED' && e.player === 0)).toBe(true);
  });

  it('5: не выполнил (недобор и перебор) → ничего', () => {
    expect(endedRound([{ bid: 2, tricks: 1 }, none, none, none]).items!.inventory[0]).toHaveLength(0);
    expect(endedRound([{ bid: 2, tricks: 3 }, none, none, none]).items!.inventory[0]).toHaveLength(0);
  });

  it('7: нулевой заказ и ни одной взятки — выполнен', () => {
    expect(endedRound([{ bid: 0, tricks: 0 }, none, none, none]).items!.inventory[0]).toHaveLength(1);
  });

  it('8: «Минуса» и «Плюса»: в конце раунда наград нет, зато в начале каждый получил по два предмета', () => {
    const game = createGame({ seed: 5, firstDealer: 3 });
    game.rounds = [{ mode: 'minus', cards: 5 }];
    dealCards(game);
    while (game.phase !== 'roundEnd') {
      if (game.phase === 'trickEnd') finishTrick(game);
      else playCard(game, game.turn, chooseMove(game, game.turn, 'normal').card);
    }
    const got = game.items!.log.filter((e) => e.type === 'ITEM_AWARDED' || e.type === 'ITEM_OFFERED');
    for (let p = 0; p < 4; p++) expect(got.filter((e) => e.player === p)).toHaveLength(FREE_ITEMS);
  });

  it('4/9: два рецепта в руке — всё равно одна награда за раунд', () => {
    const game = endedRound([{ bid: 2, tricks: 2 }, none, none, none]);
    expect(game.items!.inventory[0]).toHaveLength(1);
  });

  it('9: повторный вызов выдачи и вызов посреди раунда ничего не добавляют', () => {
    const game = endedRound([{ bid: 2, tricks: 2 }, none, none, none]);
    awardRoundItems(game);
    expect(game.items!.inventory[0]).toHaveLength(1);
    const early = createGame({ seed: 12, firstDealer: 3 });
    dealCards(early);
    early.hands[0] = parseCards(early.hands[0].length >= 3 ? '♥В ♥Д ♥К' : '♥В');
    dealtItems(early);
    awardRoundItems(early); // раунд не закончен
    expect(early.items!.inventory[0]).toHaveLength(0);
  });

  it('за 1–2 комбинации один предмет, за 3 и больше — два (и не больше)', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(rewardCount)).toEqual([0, 1, 1, 2, 2, 2, 2]);
    const three = (inventory: ItemId[]) => {
      const game = createGame({ seed: 11, firstDealer: 3 });
      for (const item of inventory) giveItem(game, 0, item);
      game.rounds = [{ mode: 'normal', cards: 6 }, { mode: 'normal', cards: 6 }];
      dealCards(game);
      game.hands[0] = parseCards('♥В ♥Д ♥К ♥Т ♣6 ♣7 ♣8'); // Двор, Корона, Нижняя лесенка
      dealtItems(game);
      game.phase = 'roundEnd';
      game.sheet.push({ round: game.rounds[0], trump: null, dealer: 3, cells: [{ bid: 1, tricks: 1 }, none, none, none].map((c) => ({ ...c, points: 0, star: false, penalty: 0, total: 0 })) });
      awardRoundItems(game);
      return game;
    };
    expect(three([]).items!.inventory[0]).toHaveLength(2);
    // Место на один: первый сразу в запас, второй — на выбор.
    const filler = (n: number) => Array.from({ length: n }, () => 'ITEM_CIGAR' as ItemId);
    const one = three(filler(ITEM_INVENTORY_CAPACITY - 1));
    expect(one.items!.inventory[0]).toHaveLength(ITEM_INVENTORY_CAPACITY);
    expect(one.items!.offers![0]).not.toBeNull();
    // Запас полон: спрашиваем о наградах по очереди; отказ от первой не отменяет вторую.
    const full = three(filler(ITEM_INVENTORY_CAPACITY));
    const second = full.items!.nextOffers![0]!;
    expect(second).not.toBeNull();
    expect(viewFor(full, 0).items!.nextOffers).toBeUndefined();
    respondOffer(full, 0, null);
    expect(full.items!.offers![0]).toBe(second);
    respondOffer(full, 0, 'ITEM_CIGAR');
    expect(full.items!.inventory[0]).toEqual([...filler(ITEM_INVENTORY_CAPACITY - 1), second]);
    expect(full.items!.offers![0]).toBeNull();
  });

  it('10: награды получают несколько игроков сразу (глобального лимита нет)', () => {
    const game = endedRound([{ bid: 2, tricks: 2 }, none, { bid: 3, tricks: 3 }, none]);
    expect(game.items!.inventory[0]).toHaveLength(1);
    expect(game.items!.inventory[2]).toHaveLength(2); // три лесенки в руке — два предмета
  });

  it('11/12: запас полон → награда ждёт решения; отказ или обмен на свой предмет; сам ничего не выбрасывается', () => {
    const game = createGame({ seed: 11, firstDealer: 3 });
    for (let i = 0; i < ITEM_INVENTORY_CAPACITY; i++) giveItem(game, 0, 'ITEM_CIGAR');
    game.rounds = [{ mode: 'normal', cards: 5 }, { mode: 'normal', cards: 5 }];
    dealCards(game);
    game.hands[0] = parseCards('♥В ♥Д ♥К ♣6 ♣9');
    dealtItems(game);
    game.phase = 'roundEnd';
    game.sheet.push({ round: game.rounds[0], trump: null, dealer: 3, cells: [{ bid: 1, tricks: 1 }, none, none, none].map((c) => ({ ...c, points: 0, star: false, penalty: 0, total: 0 })) });
    awardRoundItems(game);
    const offer = game.items!.offers![0];
    expect(offer).not.toBeNull();
    expect(game.items!.inventory[0]).toEqual(Array(ITEM_INVENTORY_CAPACITY).fill('ITEM_CIGAR'));
    // Награду видит только сам игрок.
    expect(viewFor(game, 1).items!.offers!.every((o) => o === null)).toBe(true);
    expect(() => respondOffer(game, 0, 'ITEM_MONOCLE')).toThrow('item.notOwned');
    respondOffer(game, 0, 'ITEM_CIGAR');
    expect(game.items!.inventory[0]).toEqual([...Array(ITEM_INVENTORY_CAPACITY - 1).fill('ITEM_CIGAR'), offer]);
    expect(() => respondOffer(game, 0, null)).toThrow('item.noOffer');
  });

  it('12: отказ — запас не меняется; не решил до следующего раунда — тоже отказ', () => {
    const game = createGame({ seed: 4 });
    giveItem(game, 1, 'ITEM_MONOCLE');
    giveItem(game, 1, 'ITEM_ENVELOPE');
    game.items!.offers![1] = 'ITEM_WHISKEY';
    respondOffer(game, 1, null);
    expect(game.items!.inventory[1]).toEqual(['ITEM_MONOCLE', 'ITEM_ENVELOPE']);
    expect(game.items!.offers![1]).toBeNull();
  });

  it('13/16: целые партии с ботами: награда ровно когда рецепт + заказ выполнен; запас переносится между раундами', () => {
    let awarded = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const end = playChecked(seed, (game, before) => {
        const row = game.sheet[game.sheet.length - 1];
        const items = game.items!;
        for (let p = 0; p < 4; p++) {
          const rewards = rewardCount(findRecipes(items.initialHands![p] ?? []).length);
          const cell = row.cells[p];
          const fulfilled = hasBidding(row.round.mode) && cell.bid !== null && cell.bid === cell.tricks;
          const got = items.log.filter((e) => (e.type === 'ITEM_AWARDED' || e.type === 'ITEM_OFFERED') && e.player === p).length;
          const free = hasBidding(row.round.mode) ? 0 : FREE_ITEMS;
          expect(got).toBe(fulfilled ? rewards : free);
          // Добавлено столько, сколько выдано, ничего не пропало.
          // (Бесплатные предметы «Минусов» и «Плюсов» уже лежали там до последней взятки.)
          if (free === 0 || fulfilled) expect(items.inventory[p].length - before[p]).toBe(items.log.filter((e) => e.type === 'ITEM_AWARDED' && e.player === p).length);
          awarded += got;
        }
      });
      expect(end.items!.inventory.every((inv) => inv.length <= ITEM_INVENTORY_CAPACITY)).toBe(true);
    }
    expect(awarded).toBeGreaterThan(0);
  });

  it('виски и сигара: «выполнен» считается по заказу после изменения', () => {
    const game = createGame({ seed: 21, firstDealer: 3 });
    game.rounds = [{ mode: 'normal', cards: 5 }, { mode: 'normal', cards: 5 }];
    giveItem(game, 0, 'ITEM_CIGAR');
    dealCards(game);
    game.hands[0] = parseCards('♥В ♥Д ♥К ♣6 ♣9');
    dealtItems(game);
    while (game.phase === 'bidding') placeBid(game, game.turn, allowedBids(game, game.turn).includes(1) ? 1 : allowedBids(game, game.turn)[0]);
    const original = game.bids[0]!;
    const option = original < 5 ? 1 : -1;
    useItem(game, 0, { item: 'ITEM_CIGAR', option });
    while (game.phase !== 'roundEnd') {
      if (game.phase === 'trickEnd') finishTrick(game);
      else playCard(game, game.turn, chooseMove(game, game.turn, 'normal').card);
    }
    const cell = game.sheet[0].cells[0];
    expect(cell.bid).toBe(original + option);
    const got = game.items!.log.some((e) => e.type === 'ITEM_AWARDED' && e.player === 0);
    expect(got).toBe(cell.bid === cell.tricks);
  });
});

describe('Настройка «Предметы»', () => {
  it('14: выключено — нет рецептов, наград и применения; правила те же', () => {
    const off = createGame({ seed: 9, settings: { items: false } });
    expect(off.items).toBeUndefined();
    dealCards(off);
    expect(off.items).toBeUndefined();
    giveItem(off, 0, 'ITEM_CHESS_KNIGHT'); // даже выданный для разработки — не применить
    expect(itemBlock(off, 0, { item: 'ITEM_CHESS_KNIGHT' })).toBe('item.disabled');
    // Раздачи те же, что с предметами: предметы не трогают тасовку.
    const on = createGame({ seed: 9 });
    dealCards(on);
    expect(JSON.stringify(on.hands)).toBe(JSON.stringify(off.hands));
    const end = playChecked(9, () => {}, { items: false });
    expect(end.items?.inventory.flat() ?? []).toEqual([]);
  });

  it('в сети по умолчанию выключено, включается отдельной настройкой', () => {
    expect(cleanSettings({}).items).toBe(false);
    expect(cleanSettings({ onlineItems: true }).items).toBe(true);
  });

  it('монокль берёт случайность не из тасовки: следующие раздачи не сдвигаются', () => {
    const a = createGame({ seed: 13, firstDealer: 0 });
    const b = createGame({ seed: 13, firstDealer: 0 });
    for (const g of [a, b]) dealCards(g);
    giveItem(a, 0, 'ITEM_MONOCLE');
    useItem(a, 0, { item: 'ITEM_MONOCLE', target: 1 });
    expect(a.rng.seed).toBe(b.rng.seed);
  });
});
