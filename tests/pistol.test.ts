// Пистолет, конверт в «Минусах» и «Плюсах», бесплатные предметы и возвращение за стол (список Тима, 23.12.2026).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Room } from '../server/room';
import { chooseBid, chooseMove } from '../src/ai/bot';
import {
  type GameState,
  type ItemId,
  ITEM_IDS,
  PISTOL_CHANCE,
  allowedBids,
  createGame,
  currentRound,
  dealCards,
  finishTrick,
  giveItem,
  hasBidding,
  isDead,
  itemBlock,
  legalCardsFor,
  nextRound,
  placeBid,
  playCard,
  respondOffer,
  useItem,
} from '../src/engine';
import type { RoundSpec } from '../src/engine/rounds';
import { type ServerMessage, viewFor } from '../src/net/protocol';
import { DEFAULT_SKIN } from '../src/shared/skin';

const FIVE: RoundSpec = { mode: 'normal', cards: 5 };
const MINUS: RoundSpec = { mode: 'minus', cards: 5 };
const PLUS: RoundSpec = { mode: 'plus', cards: 5 };

function game(rounds: RoundSpec[], players = 4, seed = 3): GameState {
  const state = createGame({ seed, firstDealer: 0, playerNames: ['A', 'B', 'C', 'D'].slice(0, players) });
  state.rounds = rounds.map((r) => ({ ...r }));
  return state;
}

/** Один шаг ботов. */
function step(state: GameState): void {
  if (state.phase === 'deal') dealCards(state);
  else if (state.phase === 'bidding') placeBid(state, state.turn, chooseBid(state, state.turn, 'easy'));
  else if (state.phase === 'playing') {
    const move = chooseMove(state, state.turn, 'easy');
    playCard(state, state.turn, move.card, move.joker);
  } else if (state.phase === 'trickEnd') finishTrick(state);
  else if (state.phase === 'roundEnd') nextRound(state);
}

function until(state: GameState, ...phases: GameState['phase'][]): void {
  for (let guard = 0; !phases.includes(state.phase); guard++) {
    if (guard > 400) throw new Error(`зависла: ${state.phase}`);
    step(state);
  }
}

describe('Пистолет', () => {
  it('убитый до конца раунда не заказывает и не ходит, карты у него остаются, очков нет', () => {
    const state = game([FIVE, FIVE]);
    dealCards(state);
    giveItem(state, 1, 'ITEM_PISTOL');
    useItem(state, 1, { item: 'ITEM_PISTOL', target: 2 });
    expect(isDead(state, 2)).toBe(true);
    const turns: number[] = [];
    while (state.phase !== 'roundEnd') {
      if (state.phase === 'bidding' || state.phase === 'playing') turns.push(state.turn);
      step(state);
    }
    expect(turns).not.toContain(2);
    expect(state.hands[2]).toHaveLength(5);
    const cells = state.sheet[0].cells;
    expect(cells[2]).toMatchObject({ dead: true, points: 0, bid: null, tricks: 0 });
    expect(cells.reduce((sum, cell) => sum + cell.tricks, 0)).toBe(5);
    nextRound(state);
    expect(isDead(state, 2)).toBe(false);
  });

  it('застрелили того, чей сейчас заказ, — заказывает следующий', () => {
    const state = game([FIVE, FIVE]);
    dealCards(state);
    const target = state.turn;
    const shooter = (target + 2) % 4;
    giveItem(state, shooter, 'ITEM_PISTOL');
    useItem(state, shooter, { item: 'ITEM_PISTOL', target });
    expect(state.turn).toBe((target + 1) % 4);
    until(state, 'roundEnd');
  });

  it('первая карта уже сыграна — выстрелит в начале следующего раунда, до раздачи', () => {
    const state = game([FIVE, FIVE]);
    until(state, 'playing');
    step(state);
    giveItem(state, 1, 'ITEM_PISTOL');
    useItem(state, 1, { item: 'ITEM_PISTOL', target: 0 }); // 0 — раздающий этого раунда
    expect(isDead(state, 0)).toBe(false);
    until(state, 'roundEnd');
    nextRound(state);
    expect(state.phase).toBe('deal');
    expect(isDead(state, 0)).toBe(true);
    expect(state.items!.log.some((e) => e.type === 'ITEM_USE_STARTED' && e.item === 'ITEM_PISTOL')).toBe(true);
    until(state, 'gameOver');
  });

  it('убит раздающий: запрет суммы — у последнего живого', () => {
    const state = game([FIVE, FIVE]);
    dealCards(state);
    giveItem(state, 1, 'ITEM_PISTOL');
    useItem(state, 1, { item: 'ITEM_PISTOL', target: 0 });
    placeBid(state, 1, 1);
    placeBid(state, 2, 1);
    expect(state.turn).toBe(3);
    expect(allowedBids(state, 3)).not.toContain(3);
    placeBid(state, 3, 2);
    expect(state.phase).toBe('playing');
  });

  it('вдвоём: оставшийся доигрывает один', () => {
    for (const target of [0, 1]) {
      const state = game([FIVE, MINUS, PLUS], 2);
      dealCards(state);
      giveItem(state, 1 - target, 'ITEM_PISTOL');
      useItem(state, 1 - target, { item: 'ITEM_PISTOL', target });
      until(state, 'roundEnd');
      expect(state.sheet[0].cells[1 - target].tricks).toBe(5);
      until(state, 'gameOver');
    }
  });

  it('мёртвый не применяет предметы, в мёртвого не стреляют', () => {
    const state = game([FIVE, FIVE]);
    dealCards(state);
    for (const p of [1, 2, 3]) giveItem(state, p, 'ITEM_PISTOL');
    useItem(state, 1, { item: 'ITEM_PISTOL', target: 2 });
    expect(itemBlock(state, 2, { item: 'ITEM_PISTOL', target: 1 })).toBe('item.youDead');
    expect(itemBlock(state, 3, { item: 'ITEM_PISTOL', target: 2 })).toBe('item.targetDead');
  });

  it('суперредкий: выпадает примерно в 5 случаях из 100', () => {
    expect(PISTOL_CHANCE).toBe(0.05);
    const got: Partial<Record<ItemId, number>> = {};
    let all = 0;
    for (let seed = 1; seed <= 2500; seed++) {
      const state = game([MINUS], 4, seed);
      dealCards(state);
      for (const item of state.items!.inventory.flat()) {
        got[item] = (got[item] ?? 0) + 1;
        all++;
      }
    }
    expect(got.ITEM_PISTOL! / all).toBeGreaterThan(0.042);
    expect(got.ITEM_PISTOL! / all).toBeLessThan(0.058);
    for (const item of ITEM_IDS) if (item !== 'ITEM_PISTOL') expect(got[item]! / all).toBeGreaterThan(0.1);
  });
});

describe('Конверт в «Минусах» и «Плюсах»', () => {
  it('«Минуса»: карта ушла, последнюю взятку играют без него', () => {
    const state = game([MINUS, FIVE]);
    dealCards(state);
    state.items!.inventory[2] = ['ITEM_ENVELOPE'];
    const card = state.hands[2][1];
    useItem(state, 2, { item: 'ITEM_ENVELOPE', card });
    expect(state.hands[2]).toHaveLength(4);
    expect(state.hands[2]).not.toContainEqual(card);
    const sizes: number[] = [];
    while (state.phase !== 'roundEnd') {
      step(state);
      if (state.phase === 'trickEnd') sizes.push(state.trick.length);
    }
    expect(sizes).toEqual([4, 4, 4, 4, 3]);
  });

  it('«Минуса»: можно убрать несколько карт несколькими конвертами', () => {
    const state = game([{ mode: 'minus', cards: 2 }, FIVE]);
    dealCards(state);
    state.items!.inventory[1] = ['ITEM_ENVELOPE', 'ITEM_ENVELOPE'];
    expect(state.turn).toBe(1);
    for (let i = 0; i < 2; i++) useItem(state, 1, { item: 'ITEM_ENVELOPE', card: state.hands[1][0] });
    expect(state.turn).toBe(2); // карт нет — ходит следующий
    until(state, 'roundEnd');
    expect(state.sheet[0].cells[1].tricks).toBe(0);
  });

  it('«Плюса»: вместо карты — козырная пятёрка, она бьёт не козырь и слабее шестёрки', () => {
    const state = game([PLUS, FIVE]);
    dealCards(state);
    state.items!.inventory[2] = ['ITEM_ENVELOPE', 'ITEM_ENVELOPE'];
    const card = state.hands[2][0];
    useItem(state, 2, { item: 'ITEM_ENVELOPE', card });
    expect(state.hands[2]).toHaveLength(5);
    expect(state.hands[2]).toContainEqual({ suit: state.trump, rank: 5 });
    expect(itemBlock(state, 2, { item: 'ITEM_ENVELOPE', card: state.hands[2][0] })).toBe('item.already');
    until(state, 'roundEnd');
    expect(state.sheet[0].cells.reduce((sum, cell) => sum + cell.tricks, 0)).toBe(5);
  });

  it('карту надо выбрать, чужую не убрать; соперники не видят, что убрано', () => {
    const state = game([MINUS, FIVE]);
    dealCards(state);
    state.items!.inventory[2] = ['ITEM_ENVELOPE'];
    expect(() => useItem(state, 2, { item: 'ITEM_ENVELOPE' })).toThrow('item.chooseCard');
    expect(itemBlock(state, 2, { item: 'ITEM_ENVELOPE', card: state.hands[1][0] })).toBe('item.noCards');
    const card = state.hands[2][0];
    useItem(state, 2, { item: 'ITEM_ENVELOPE', card });
    expect(JSON.stringify(viewFor(state, 0).items!.log)).not.toContain(`"rank":${card.rank}`);
  });
});

describe('Запас полон в начале «Минусов»', () => {
  it('применил предмет — предложенные берутся сами', () => {
    const state = game([MINUS, FIVE]);
    state.items!.inventory[1] = ['ITEM_MONOCLE', 'ITEM_CIGAR', 'ITEM_ENVELOPE'];
    dealCards(state);
    const offer = state.items!.offers![1]!;
    const second = state.items!.nextOffers![1]!;
    expect(offer).toBeTruthy();
    useItem(state, 1, { item: 'ITEM_ENVELOPE', card: state.hands[1][0] });
    expect(state.items!.inventory[1]).toEqual(['ITEM_MONOCLE', 'ITEM_CIGAR', offer]);
    expect(state.items!.offers![1]).toBe(second);
  });
});

describe('Целые партии со всеми предметами подряд', () => {
  // Каждый на каждом шаге может применить любой предмет: партия всегда доходит до конца.
  for (const players of [2, 3, 4]) {
    it(`${players} игрока`, () => {
      let shots = 0;
      for (let seed = 1; seed <= 25; seed++) {
        const state = createGame({ seed, firstDealer: seed % players, playerNames: ['A', 'B', 'C', 'D'].slice(0, players), settings: { gameLength: seed % 2 ? 'full' : 'short' } as never });
        let r = seed * 7919;
        const random = (n: number): number => ((r = (r * 1103515245 + 12345) % 2147483648) >> 8) % n;
        for (let guard = 0; state.phase !== 'gameOver'; guard++) {
          if (guard > 6000) throw new Error(`зависла: раунд ${state.roundIndex}, ${state.phase}`);
          if (random(4) === 0) {
            const p = random(players);
            const item = ITEM_IDS[random(ITEM_IDS.length)];
            if (state.items!.offers?.[p]) respondOffer(state, p, null);
            if (state.items!.inventory[p].length < 3) giveItem(state, p, random(3) ? item : 'ITEM_PISTOL');
            const use = state.items!.inventory[p][0];
            const request = { item: use, target: (p + 1 + random(players - 1)) % players, option: random(2) ? 1 : -1, card: state.hands[p]?.[0] } as const;
            if (itemBlock(state, p, request) === null) {
              useItem(state, p, request);
              if (use === 'ITEM_PISTOL') shots++;
            }
          }
          // Ход всегда у живого и с картами.
          if (state.phase === 'bidding' || state.phase === 'playing') expect(isDead(state, state.turn)).toBe(false);
          if (state.phase === 'playing') expect(legalCardsFor(state, state.turn).length).toBeGreaterThan(0);
          if (state.phase === 'roundEnd') {
            const alive = state.playerNames.filter((_, p) => !isDead(state, p)).length;
            expect(alive).toBeGreaterThan(0);
            if (hasBidding(currentRound(state).mode)) for (const cell of state.sheet[state.sheet.length - 1].cells) if (!cell.dead) expect(cell.bid).not.toBeNull();
          }
          step(state);
        }
        expect(state.sheet).toHaveLength(state.rounds.length);
      }
      expect(shots).toBeGreaterThan(20);
    });
  }
});

describe('Сеть', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function connection() {
    const messages: ServerMessage[] = [];
    let open = true;
    return {
      messages,
      send: (m: ServerMessage) => void messages.push(m),
      isOpen: () => open,
      close: () => void (open = false),
      last: (): GameState => (messages.filter((m) => m.t === 'state').pop() as { game: GameState }).game,
    };
  }

  function table() {
    Room.pickSlot = (free) => free[0];
    const room = new Room('ABCDE', 'p0', { onlineItems: true } as never);
    const people = [0, 1, 2, 3].map(() => connection());
    people.forEach((c, i) => room.join(`p${i}`, `N${i}`, DEFAULT_SKIN, c));
    room.start('p0');
    while (people[0].last().phase !== 'bidding') vi.advanceTimersByTime(500);
    return { room, people, game: (room as unknown as { game: GameState }).game };
  }

  it('предмет попадает в того, на кого нажали, с любого места', () => {
    for (let me = 0; me < 4; me++) {
      const { room, people, game: state } = table();
      const seen = people[me].last();
      const target = 2; // на моём экране я — 0
      state.items!.inventory[me] = ['ITEM_PISTOL'];
      room.useItem(`p${me}`, { item: 'ITEM_PISTOL', target });
      const dead = state.items!.dead!.indexOf(true);
      expect(state.playerNames[dead]).toBe(seen.playerNames[target]);
      expect(people[me].last().items!.dead![target]).toBe(true);
      room.dispose?.();
    }
  });

  it('связь моргнула: место ждёт человека, бот не ходит за него сразу, игрок возвращается', () => {
    const { room, people, game: state } = table();
    const turn = state.turn;
    people[turn].close();
    room.leave(`p${turn}`, people[turn], false);
    vi.advanceTimersByTime(8000);
    expect(state.turn).toBe(turn);
    const back = connection();
    const token = (people[turn].messages.find((m) => m.t === 'room' && 'token' in m && m.token) as { token: string }).token;
    room.join(`p${turn}`, `N${turn}`, DEFAULT_SKIN, back, token);
    vi.advanceTimersByTime(8000);
    expect(state.turn).toBe(turn);
    expect(back.last().turn).toBe(0);
    room.dispose?.();
  });
});
