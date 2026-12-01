// Реакции персонажей на игру. Следит за тем, что изменилось в партии между двумя состояниями,
// и подсказывает персонажам, что показать.
//
// Главное правило: персонаж радуется тому, что ему ВЫГОДНО по счёту, и злится на то, что вредит.
//  - Заказ: нужно взять ровно столько взяток, сколько заказал. Взятка, пока заказ не набран, —
//    радость; лишняя взятка (перебор, всего по 1 очку) — досада; понял, что заказ уже не набрать
//    (осталось меньше взяток, чем не хватает) — огорчение.
//  - «Минуса»: каждая взятка −20 — любая взятка огорчает. «Плюса»: каждая +20 — радует.
//  - Конец раунда — по тому, выполнил ли заказ (а не просто «очки больше нуля»: перебор — это мало).
// Эмоции нечастые: у каждого персонажа пауза между ними, мелкие события вызывают реакцию не всегда.

import { type Card, type GameState, currentRound, hasBidding, isJoker } from '../engine';
import type { Emotion, Mood } from '../three/character';

export interface Reactor {
  /** Показать эмоцию персонажу на месте `seat` (0 — я сам, он обычно не виден). */
  emote(seat: number, emotion: Emotion, seconds: number, mood?: Mood): void;
}

export interface ReactionOptions {
  /** Случайность 0…1 (в тестах подменяется). */
  random?: () => number;
  /** Текущее время, мс (в тестах подменяется). */
  now?: () => number;
}

/** Сколько мс персонаж молчит после эмоции (важные события — конец раунда, штраф — паузу не ждут). */
const COOLDOWN = 6000;

interface Snapshot {
  roundIndex: number;
  phase: GameState['phase'];
  trickLength: number;
  bids: (number | null)[];
  penalties: number[];
  autoPlay: boolean[];
}

function snapshot(game: GameState): Snapshot {
  return {
    roundIndex: game.roundIndex,
    phase: game.phase,
    trickLength: game.trick.length,
    bids: game.bids.slice(),
    penalties: game.penalties.slice(),
    autoPlay: game.autoPlay.slice(),
  };
}

/** Хочет ли игрок сейчас брать взятки. */
function wantsTricks(game: GameState, player: number): boolean {
  const mode = currentRound(game).mode;
  if (mode === 'minus') return false;
  if (mode === 'plus') return true;
  const bid = game.bids[player];
  return bid !== null && bid !== undefined && game.taken[player] < bid;
}

/**
 * Реакции на события партии. `seatOf(player)` — на каком месте за столом сидит игрок.
 * Вызывать при каждом новом состоянии партии: что произошло, понимаем по разнице с прошлым.
 */
export function createReactions(
  reactor: Reactor,
  seatOf: (game: GameState, player: number) => number,
  options: ReactionOptions = {},
) {
  const random = options.random ?? Math.random;
  const now = options.now ?? Date.now;
  let previous: Snapshot | null = null;
  /** Когда каждое место последний раз показывало эмоцию. */
  const lastShown = new Map<number, number>();

  const pick = <T>(items: T[]): T => items[Math.floor(random() * items.length)];

  /** Показать эмоцию с вероятностью `chance`. `important` — не ждать паузы (итог раунда, штраф). */
  const react = (
    game: GameState,
    player: number,
    emotion: Emotion,
    seconds: number,
    mood: Mood = 'idle',
    chance = 1,
    important = false,
  ): void => {
    const seat = seatOf(game, player);
    const time = now();
    if (!important && time - (lastShown.get(seat) ?? -Infinity) < COOLDOWN) return;
    if (random() >= chance) return;
    lastShown.set(seat, time);
    reactor.emote(seat, emotion, seconds, mood);
  };

  /** «Сильная» карта: туз или старший козырь (джокер — отдельно). */
  const isBig = (game: GameState, card: Card): boolean => card.rank === 14 || (card.suit === game.trump && card.rank >= 12);

  return {
    /** Забыть прошлое состояние (новая партия). */
    reset(): void {
      previous = null;
      lastShown.clear();
    },

    observe(game: GameState): void {
      const before = previous;
      previous = snapshot(game);
      if (!before) return;
      const sameRound = before.roundIndex === game.roundIndex;
      const players = game.playerNames.map((_, player) => player);
      const round = currentRound(game);

      // Заказ: большой (больше половины карт) — уверенность; остальные заказы обычно без эмоций.
      if (sameRound && (game.phase === 'bidding' || game.phase === 'playing')) {
        game.bids.forEach((bid, player) => {
          if (bid === null || bid === undefined || before.bids[player] === bid) return;
          if (bid * 2 > round.cards) react(game, player, pick<Emotion>(['confident', 'smirk']), 1.6, 'proud', 0.5);
        });
      }

      // Сыграна карта.
      if (sameRound && game.trick.length > before.trickLength && game.phase !== 'deal') {
        const play = game.trick[game.trick.length - 1];
        if (isJoker(play.card)) {
          // Джокер «самой слабой» — хитрая ухмылка (сбросил взятку), «самой сильной» — уверенность.
          const low = play.joker?.mode === 'low';
          react(game, play.player, low ? 'smirk' : pick<Emotion>(['confident', 'laugh']), 1.6, low ? 'idle' : 'proud', 0.9);
          // Остальные удивлены — но не все сразу.
          for (const player of players) {
            if (player !== play.player) react(game, player, pick<Emotion>(['surprised', 'shocked']), 1.6, 'shock', 0.5);
          }
        } else if (isBig(game, play.card) && wantsTricks(game, play.player)) {
          // Сильной картой ходят, когда взятка нужна, — довольная ухмылка (иногда).
          react(game, play.player, 'smirk', 1.4, 'idle', 0.3);
        }
      }

      // Взятка сыграна (взятки ещё не засчитаны: game.taken — до этой взятки).
      if (game.phase === 'trickEnd' && before.phase !== 'trickEnd' && game.trickWinner !== null) {
        const winner = game.trickWinner;
        const mode = round.mode;
        const bid = game.bids[winner];
        if (mode === 'plus') {
          react(game, winner, 'smile', 1.6, 'proud', 0.6);
        } else if (mode === 'minus') {
          react(game, winner, pick<Emotion>(['angry', 'sad']), 1.8, 'sulk', 0.8);
        } else if (hasBidding(mode) && bid !== null && bid !== undefined) {
          const taken = game.taken[winner];
          if (taken + 1 === bid) {
            // Ровно набрал заказ — главная радость раунда.
            react(game, winner, pick<Emotion>(['laugh', 'confident']), 2, 'cheer', 0.9);
          } else if (taken < bid) {
            react(game, winner, 'smile', 1.4, 'idle', 0.4);
          } else if (taken === bid) {
            // Первая лишняя взятка: перебор, заказ сорван — злится.
            react(game, winner, pick<Emotion>(['angry', 'furious']), 2, 'sulk', 0.95);
          } else {
            react(game, winner, pick<Emotion>(['unimpressed', 'sad']), 1.6, 'sulk', 0.5);
          }
        }

        // Остальные: кто именно сейчас понял, что заказ уже не набрать, — огорчается.
        if (hasBidding(mode)) {
          const left = game.hands[winner]?.length ?? 0; // столько взяток ещё осталось в раунде
          for (const player of players) {
            if (player === winner) continue;
            const need = (game.bids[player] ?? 0) - game.taken[player];
            if (need > left && need <= left + 1) react(game, player, pick<Emotion>(['sad', 'angry']), 2, 'sulk', 0.85);
          }
        }
      }

      // Раунд закончен: по выполнению заказа (а в «минусах» и «плюсах» — по очкам).
      if (game.phase === 'roundEnd' && before.phase !== 'roundEnd' && game.sheet.length > 0) {
        const row = game.sheet[game.sheet.length - 1];
        const bidding = hasBidding(round.mode);
        row.cells.forEach((cell, player) => {
          const bid = game.bids[player];
          const taken = game.taken[player];
          let emotion: Emotion;
          let mood: Mood;
          if (cell.star) {
            emotion = cell.points > 0 ? 'laugh' : 'furious';
            mood = cell.points > 0 ? 'cheer' : 'sulk';
          } else if (!bidding || bid === null || bid === undefined) {
            emotion = cell.points > 0 ? 'smile' : cell.points < 0 ? 'sad' : 'unimpressed';
            mood = cell.points > 0 ? 'proud' : 'sulk';
          } else if (taken === bid) {
            emotion = bid >= 3 ? 'laugh' : 'smile';
            mood = bid >= 3 ? 'cheer' : 'proud';
          } else if (taken > bid) {
            emotion = 'unimpressed'; // перебор — очков почти нет
            mood = 'sulk';
          } else {
            emotion = bid - taken >= 2 ? 'furious' : pick<Emotion>(['sad', 'angry']);
            mood = 'sulk';
          }
          react(game, player, emotion, 3, mood, 1, true);
        });
      }

      // Просрочил ход — штраф: сердится; выбыл из раунда — расстроен.
      game.penalties.forEach((penalty, player) => {
        if (sameRound && penalty < (before.penalties[player] ?? 0)) react(game, player, 'angry', 2, 'sulk', 1, true);
      });
      game.autoPlay.forEach((auto, player) => {
        if (auto && !before.autoPlay[player]) react(game, player, 'sad', 3, 'sulk', 1, true);
      });
    },
  };
}
