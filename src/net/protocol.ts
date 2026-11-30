// Общие для браузера и сервера типы сообщений и «вид игрока» — состояние партии,
// в котором чужие карты скрыты. Правила исполняет сервер; браузер получает только свой вид.

import type { BotLevel, Card, GameState, JokerChoice, RuleSettings } from '../engine';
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
  /** Пропустить анимацию раздачи — у всех за столом. */
  | { t: 'skipDeal' }
  /** Сесть на место `seat` (0…3, номер места в комнате) или на случайное свободное (без номера) — до начала игры. */
  | { t: 'sit'; seat?: number }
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
    }
  /** `now` — время сервера: по нему браузер показывает общий для всех таймер хода. */
  | { t: 'state'; game: GameState; now: number }
  /** Кто-то нажал «Пропустить раздачу» — раздача у всех заканчивается сразу. `self` — это был получатель. */
  | { t: 'dealSkipped'; name: string; self: boolean }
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
    hands: rotate(game.hands, me).map((hand, seat) => (seat === 0 ? hand.slice() : hand.map(() => HIDDEN_CARD))),
    bids: rotate(game.bids, me),
    taken: rotate(game.taken, me),
    passStreak: rotate(game.passStreak, me),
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
  };
}

/** Короткий код комнаты: без похожих букв и цифр (O/0, I/1). */
export function makeRoomCode(random: () => number = Math.random): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) code += alphabet[Math.floor(random() * alphabet.length)];
  return code;
}
