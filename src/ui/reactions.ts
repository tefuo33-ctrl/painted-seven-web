// Реакции персонажей на игру: удивление, радость, досада, самодовольство. Следит за тем, что
// изменилось в партии между двумя кадрами состояния, и подсказывает персонажам, что показать.

import { type Card, type GameState, isJoker } from '../engine';
import type { Emotion, Mood } from '../three/character';

export interface Reactor {
  /** Показать эмоцию персонажу на месте `seat` (0 — я сам, он обычно не виден). */
  emote(seat: number, emotion: Emotion, seconds: number, mood?: Mood): void;
}

interface Snapshot {
  roundIndex: number;
  phase: GameState['phase'];
  trickLength: number;
  bids: (number | null)[];
  trickWinner: number | null;
  penalties: number[];
  autoPlay: boolean[];
  sheetLength: number;
}

function snapshot(game: GameState): Snapshot {
  return {
    roundIndex: game.roundIndex,
    phase: game.phase,
    trickLength: game.trick.length,
    bids: game.bids.slice(),
    trickWinner: game.trickWinner,
    penalties: game.penalties.slice(),
    autoPlay: game.autoPlay.slice(),
    sheetLength: game.sheet.length,
  };
}

function pick<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

/**
 * Реакции на события партии. `seatOf(player)` — на каком месте за столом сидит игрок.
 * Вызывать при каждом новом состоянии партии: что произошло, понимаем по разнице с прошлым.
 */
export function createReactions(reactor: Reactor, seatOf: (game: GameState, player: number) => number) {
  let previous: Snapshot | null = null;

  /** «Сильная» карта: джокер, козырь старше десятки, туз. */
  const isBig = (game: GameState, card: Card): boolean => isJoker(card) || card.rank === 14 || (card.suit === game.trump && card.rank >= 11);

  return {
    /** Забыть прошлое состояние (новая партия). */
    reset(): void {
      previous = null;
    },

    observe(game: GameState): void {
      const before = previous;
      previous = snapshot(game);
      if (!before || before.roundIndex !== game.roundIndex && game.phase !== 'roundEnd') return;
      const all = game.playerNames.map((_, player) => player);

      // Кто-то заказал: много взяток — уверенная ухмылка, пас — недовольство, середина — спокойно.
      if (game.phase === 'bidding' || game.phase === 'playing') {
        const cards = game.rounds[game.roundIndex]?.cards ?? 0;
        game.bids.forEach((bid, player) => {
          if (bid === null || bid === undefined || before.bids[player] === bid || before.roundIndex !== game.roundIndex) return;
          const seat = seatOf(game, player);
          if (bid === 0) reactor.emote(seat, 'unimpressed', 1.4);
          else if (bid * 2 > cards) reactor.emote(seat, pick<Emotion>(['smirk', 'smile', 'confident']), 1.6, 'proud');
          else reactor.emote(seat, 'smile', 1.0);
        });
      }

      // Сыграна карта: джокер всех удивляет, сильная карта — самодовольство того, кто сыграл.
      if (game.trick.length > before.trickLength && game.phase !== 'deal') {
        const play = game.trick[game.trick.length - 1];
        const seat = seatOf(game, play.player);
        if (isJoker(play.card)) {
          reactor.emote(seat, 'laugh', 1.6, 'cheer');
          for (const player of all) {
            if (player !== play.player) reactor.emote(seatOf(game, player), pick<Emotion>(['surprised', 'shocked']), 1.8, 'shock');
          }
        } else if (isBig(game, play.card)) {
          reactor.emote(seat, pick<Emotion>(['smirk', 'confident']), 1.6, 'proud');
        }
      }

      // Взятка забрана: победитель радуется, один из остальных досадует.
      if (game.phase === 'trickEnd' && before.phase !== 'trickEnd' && game.trickWinner !== null) {
        const winner = game.trickWinner;
        reactor.emote(seatOf(game, winner), pick<Emotion>(['smile', 'smile', 'laugh']), 2, 'proud');
        const losers = all.filter((player) => player !== winner);
        if (losers.length > 0) reactor.emote(seatOf(game, pick(losers)), pick<Emotion>(['sad', 'unimpressed', 'angry', 'squint']), 1.8, 'sulk');
      }

      // Раунд закончен: кто набрал очков — радуется, кто потерял — огорчён.
      if (game.phase === 'roundEnd' && before.phase !== 'roundEnd' && game.sheet.length > 0) {
        const row = game.sheet[game.sheet.length - 1];
        row.cells.forEach((cell, player) => {
          const seat = seatOf(game, player);
          if (cell.star || cell.points >= 20) reactor.emote(seat, 'laugh', 3, 'cheer');
          else if (cell.points > 0) reactor.emote(seat, 'smile', 2.5, 'proud');
          else if (cell.points <= -30) reactor.emote(seat, 'furious', 3, 'sulk');
          else if (cell.points < 0) reactor.emote(seat, pick<Emotion>(['sad', 'angry']), 3, 'sulk');
          else reactor.emote(seat, 'unimpressed', 2);
        });
      }

      // Просрочил ход — штраф: сердится; выбыл из раунда — расстроен.
      game.penalties.forEach((penalty, player) => {
        if (penalty < (before.penalties[player] ?? 0) && game.roundIndex === before.roundIndex) {
          reactor.emote(seatOf(game, player), 'furious', 2, 'sulk');
        }
      });
      game.autoPlay.forEach((auto, player) => {
        if (auto && !before.autoPlay[player]) reactor.emote(seatOf(game, player), 'sad', 3, 'sulk');
      });
    },
  };
}
