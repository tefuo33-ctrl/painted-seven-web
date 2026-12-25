// Общие для браузера и сервера типы сообщений и «вид игрока» — состояние партии,
// в котором чужие карты скрыты. Правила исполняет сервер; браузер получает только свой вид.

import type { BotLevel, Card, GameState, ItemReveal, ItemRequest, ItemsState, JokerChoice, RuleSettings } from '../engine';
import { allowedBids, blindSlots, isBidHidden, isBlindPlay, isBlindfolded } from '../engine';
import type { Skin } from '../shared/skin';

export const PLAYER_COUNT = 4;

/** Одно место за столом — как его видят все. */
export interface SeatInfo {
  name: string;
  skin: Skin;
  bot: boolean;
  /** Человек на связи (для бота всегда true). */
  connected: boolean;
  /** Подтвердил готовность к следующему раунду (боты готовы всегда). */
  ready: boolean;
}

/** Сообщения от браузера серверу. */
export type ClientMessage =
  | { t: 'create'; clientId: string; name: string; skin: Skin; settings: Partial<RuleSettings> }
  /** `token` — секрет места из прошлого сообщения «room»: нужен, чтобы вернуться на своё место. */
  | { t: 'join'; clientId: string; code: string; name: string; skin: Skin; token?: string }
  | { t: 'start' }
  /** Создатель комнаты меняет сложность ботов до начала игры. */
  /** Настройки комнаты (только создатель, до начала): сложность и сколько ботов посадить. */
  | { t: 'config'; botLevel?: BotLevel; bots?: number }
  /** Игрок готов к следующему раунду. */
  | { t: 'ready' }
  | { t: 'bid'; bid: number }
  | { t: 'play'; card: Card; joker?: JokerChoice }
  /** Ход вслепую (повязка в «Минусах» и «Плюсах»): место карты в закрытой руке — самих карт у игрока нет. */
  | { t: 'playBlind'; slot: number }
  /** Применить предмет (проверяет и применяет сервер). */
  | { t: 'useItem'; request: ItemRequest }
  /** Выдать себе предмет — только на сервере, запущенном для разработки (P7_DEV_ITEMS=1). */
  | { t: 'devGiveItem'; item: string }
  /** Награда при полном запасе: отдать свой предмет `discard` за новый или отказаться (null). */
  | { t: 'itemOffer'; discard: string | null }
  /** Пропустить анимацию раздачи — у всех за столом. */
  | { t: 'skipDeal' }
  /** Сказать фразу всем за столом: до 80 знаков, не чаще раза в секунду. */
  | { t: 'say'; text: string }
  /** Сесть на место `seat` (0…3, номер места в комнате) или на случайное свободное (без номера) — до начала игры. */
  | { t: 'sit'; seat?: number }
  /** Проверка связи: сервер отвечает pong. */
  | { t: 'ping' }
  | { t: 'leave' };

/** Сообщения от сервера браузеру. */
export type ServerMessage =
  | {
      t: 'room';
      code: string;
      /** Места по порядку от получателя: 0 — он сам. Пустое место — null. */
      seats: (SeatInfo | null)[];
      /** Создатель комнаты — получатель? Только он может начать игру. */
      host: boolean;
      started: boolean;
      /** Сложность ботов и сколько ботов сядет за стол. */
      botLevel: BotLevel;
      bots: number;
      /** Сколько мест свободно (столько ботов можно посадить самое большее). */
      freeSeats: number;
      /** Секрет места получателя: сохранить и прислать при возвращении в комнату (join). */
      token?: string;
      /** Место получателя за столом (0…3, до начала игры): от него отсчитывается список `seats`. */
      slot?: number;
      /** Сервер передаёт разговоры за столом. */
      chat?: boolean;
    }
  /** `now` — время сервера: по нему браузер показывает общий для всех таймер хода. */
  | { t: 'state'; game: GameState; now: number }
  /** Кто-то нажал «Пропустить раздачу» — раздача у всех заканчивается сразу. `self` — это был получатель. */
  | { t: 'dealSkipped'; name: string; self: boolean }
  /** Фраза игрока `seat` — место по порядку от получателя (как в `seats`). */
  | { t: 'said'; seat: number; text: string }
  | { t: 'pong' }
  | { t: 'error'; message: string };

/** Заглушка вместо чужой карты: игроку виден только размер чужой руки. */
const HIDDEN_CARD: Card = { suit: 'clubs', rank: 6 };

function rotate<T>(list: T[], by: number): T[] {
  return list.map((_, i) => list[(i + by) % list.length]);
}

/**
 * Состояние партии глазами игрока `me`:
 *  - всё повёрнуто так, что он сам — игрок 0 (как в одиночной игре);
 *  - чужие карты заменены заглушками;
 *  - состояние генератора случайных чисел скрыто (по нему можно было бы вычислить раздачу).
 */
export function viewFor(game: GameState, me: number): GameState {
  const count = game.playerNames.length;
  const seatOf = (player: number) => (player - me + count) % count;
  return {
    ...game,
    rng: { seed: 0 },
    playerNames: rotate(game.playerNames, me),
    dealer: seatOf(game.dealer),
    turn: seatOf(game.turn),
    // Свои карты видны всегда, кроме повязки (до своего заказа, в «Минусах» и «Плюсах» — весь раунд): тогда и свои — заглушки.
    hands: rotate(game.hands, me).map((hand, seat) => (seat === 0 && !isBlindfolded(game, me) ? hand.slice() : hand.map(() => HIDDEN_CARD))),
    // Заказ под конвертом другим не виден до конца раунда (и пасы подряд его бы выдали).
    bids: rotate(game.bids.map((bid, p) => (p !== me && isBidHidden(game, p) ? null : bid)), me),
    taken: rotate(game.taken, me),
    passStreak: rotate(game.passStreak.map((streak, p) => (p !== me && isBidHidden(game, p) ? 0 : streak)), me),
    penalties: rotate(game.penalties, me),
    autoPlay: rotate(game.autoPlay, me),
    trick: game.trick.map((play) => ({ ...play, player: seatOf(play.player) })),
    trickWinner: game.trickWinner === null ? null : seatOf(game.trickWinner),
    layout: game.layout ? rotate(game.layout, me) : undefined,
    sheet: game.sheet.map((row) => ({
      ...row,
      dealer: seatOf(row.dealer),
      cells: rotate(row.cells, me),
    })),
    items: game.items ? itemsView(game, me, seatOf) : undefined,
  };
}

/**
 * Предметы глазами игрока `me`: предметы стоят на столе, их видят все; личные результаты — только свои;
 * все номера игроков повёрнуты. Если сейчас мой заказ — разрешённые заказы посчитаны по полному
 * состоянию (скрытые конвертом заказы влияют на запрет суммы, а у меня их нет).
 */
function itemsView(game: GameState, me: number, seatOf: (player: number) => number): ItemsState {
  const items = game.items!;
  const turn = <T>(list: T[]) => rotate(list, me);
  const reveals: ItemReveal[] = items.reveals
    .filter((reveal) => reveal.player === me)
    .map((reveal) => {
      if (reveal.item === 'ITEM_MONOCLE') return { ...reveal, player: 0, target: seatOf(reveal.target), card: { ...reveal.card } };
      if (reveal.item === 'ITEM_CHESS_KNIGHT') return { ...reveal, player: 0, owner: reveal.owner === null ? null : seatOf(reveal.owner) };
      return { ...reveal, player: 0, counts: turn(reveal.counts), most: reveal.most.map(seatOf) };
    });
  return {
    inventory: turn(items.inventory.map((list) => list.slice())),
    used: turn(items.used),
    pendingBlindfold: turn(items.pendingBlindfold),
    pendingPress: turn(items.pendingPress),
    blindfold: turn(items.blindfold),
    press: turn(items.press),
    envelope: turn(items.envelope),
    ...(items.dead ? { dead: turn(items.dead) } : {}),
    // Кто какой предмет применил и на кого — видят все; куда повернёт сигара, — только сам игрок.
    waiting: (items.waiting ?? []).map(({ player, item, target, option }) => ({
      player: seatOf(player),
      item,
      ...(target === undefined ? {} : { target: seatOf(target) }),
      ...(option === undefined || player !== me ? {} : { option }),
    })),
    reveals,
    log: items.log.map((entry) => ({ ...entry, player: seatOf(entry.player), ...(entry.target === undefined ? {} : { target: seatOf(entry.target) }) })),
    seq: items.seq,
    // Рецепты в руке — только свои; под повязкой до своего заказа — ничего (подсветка выдала бы карты).
    // Снимок рук и генератор предметов не уходят никому.
    combos: turn((items.combos ?? []).map((hits, p) => (p === me && !isBlindfolded(game, me) ? hits.map((hit) => ({ recipe: hit.recipe, cards: hit.cards.map((c) => ({ ...c })) })) : []))),
    offers: turn((items.offers ?? []).map((offer, p) => (p === me ? offer : null))),
    ...(isBlindPlay(game, me) ? { blindSlots: blindSlots(game, me) } : {}),
    ...(game.phase === 'bidding' && game.turn === me ? { allowedBids: allowedBids(game, me) } : {}),
  };
}

/** Короткий код комнаты: без похожих букв и цифр (O/0, I/1). */
export function makeRoomCode(random: () => number = Math.random): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) code += alphabet[Math.floor(random() * alphabet.length)];
  return code;
}
