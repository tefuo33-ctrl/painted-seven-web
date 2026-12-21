// События партии для персонажей. Следит за тем, что изменилось между двумя состояниями партии,
// и сообщает каждому персонажу, что с ним случилось. КАК реагировать (лицо, взгляд, поза), решает
// его характер (three/behavior.ts): этот модуль только находит реальные события.
//
// Главное правило: персонажу «хорошо» то, что ему выгодно по счёту, и «плохо» то, что вредит.
//  - Заказ: нужно взять ровно столько взяток, сколько заказал. Взятка, пока заказ не набран, — нужная;
//    лишняя взятка — перебор; понял, что заказ уже не набрать, — недобор.
//  - «Минуса»: каждая взятка −20 — любая взятка огорчает. «Плюса»: каждая +20 — радует.
//  - Конец раунда — по тому, выполнил ли заказ (а не просто «очки больше нуля»: перебор — это мало).
//
// Каждое событие сообщается один раз: повтор того же состояния (переподключение, перерисовка) ничего
// не добавляет. Все компьютеры видят одну и ту же партию, поэтому события у всех одинаковые; чужие
// скрытые карты в сетевой игре не известны — сила руки тогда не сообщается.

import { type Card, type GameState, type ItemId, currentRound, hasBidding, isJoker, totals, winners } from '../engine';
import { type CharacterEvent, type Feeling, handStrength } from '../three/behavior';

export interface Reactor {
  /** Событие для персонажа на месте `seat` (0 — я сам, он обычно не виден). */
  event(seat: number, event: CharacterEvent): void;
  /** Показать чувство на `seconds` секунд. */
  feel?(seat: number, feeling: Feeling, seconds: number): void;
}

interface Snapshot {
  roundIndex: number;
  phase: GameState['phase'];
  trickLength: number;
  bids: (number | null)[];
  penalties: number[];
  autoPlay: boolean[];
  turn: number;
  /** Номер последнего события предметов. */
  itemSeq: number;
}

/** Лица на предметы: что чувствует тот, на кого применили (сам применивший доволен). */
const ITEM_VICTIM: Partial<Record<ItemId, Feeling>> = {
  ITEM_BLINDFOLD: 'annoyed',
  ITEM_CARD_PRESS: 'frustrated',
  ITEM_WHISKEY: 'surprised',
  ITEM_MONOCLE: 'suspicious',
};

function snapshot(game: GameState): Snapshot {
  return {
    roundIndex: game.roundIndex,
    phase: game.phase,
    trickLength: game.trick.length,
    bids: game.bids.slice(),
    penalties: game.penalties.slice(),
    autoPlay: game.autoPlay.slice(),
    turn: game.turn,
    itemSeq: game.items?.seq ?? 0,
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

/** Так в сетевой игре выглядит чужая скрытая карта (net/protocol.ts → HIDDEN_CARD). */
const looksHidden = (card: { suit: string; rank: number }) => card.suit === 'clubs' && card.rank === 6;

/**
 * События партии для персонажей. `seatOf(player)` — на каком месте за столом сидит игрок.
 * Вызывать при каждом новом состоянии партии: что произошло, понимаем по разнице с прошлым.
 */
export function createReactions(reactor: Reactor, seatOf: (game: GameState, player: number) => number) {
  let previous: Snapshot | null = null;
  /** Раунд, для которого уже сообщили «карты получены» (раз на раунд). */
  let receivedRound = -1;

  const send = (game: GameState, player: number, event: CharacterEvent) => reactor.event(seatOf(game, player), event);

  /** «Сильная» карта: туз или старший козырь (джокер — отдельно). */
  const isBig = (game: GameState, card: Card): boolean => card.rank === 14 || (card.suit === game.trump && card.rank >= 12);

  return {
    /** Забыть прошлое состояние (новая партия). */
    reset(): void {
      previous = null;
      receivedRound = -1;
    },

    /**
     * Карты легли в руки (зовётся, когда игроки взяли розданные карты). Сила руки — только если этот
     * компьютер видит карты (в одиночной игре; в сетевой чужие карты скрыты).
     */
    cardsReceived(game: GameState): void {
      if (receivedRound === game.roundIndex) return;
      receivedRound = game.roundIndex;
      game.hands.forEach((hand, player) => {
        send(game, player, { type: 'cards_received', strength: handStrength(hand, game.trump, looksHidden) });
      });
    },

    observe(game: GameState): void {
      const before = previous;
      previous = snapshot(game);
      if (!before) return;
      const sameRound = before.roundIndex === game.roundIndex;
      const players = game.playerNames.map((_, player) => player);
      const round = currentRound(game);

      // Новый раунд: все возвращаются к покою.
      if (!sameRound) for (const player of players) send(game, player, { type: 'round_started' });

      // Предметы: кто применил — доволен, на кого — недоволен, кто получил награду — рад.
      for (const entry of game.items?.log ?? []) {
        if (entry.seq <= before.itemSeq) continue;
        if (entry.type === 'ITEM_USE_STARTED') {
          reactor.feel?.(seatOf(game, entry.player), 'smirk', 2.6);
          const feeling = ITEM_VICTIM[entry.item];
          if (entry.target !== undefined && feeling) reactor.feel?.(seatOf(game, entry.target), feeling, 3.4);
        } else if (entry.type === 'ITEM_AWARDED') reactor.feel?.(seatOf(game, entry.player), 'happy', 2.8);
      }

      // Начался заказ.
      if (game.phase === 'bidding' && (before.phase !== 'bidding' || !sameRound)) {
        for (const player of players) send(game, player, { type: 'betting_started' });
      }

      // Чей ход начался.
      if ((game.phase === 'bidding' || game.phase === 'playing') && (game.turn !== before.turn || game.phase !== before.phase || !sameRound)) {
        send(game, game.turn, { type: 'turn_started' });
      }

      // Заказ сделан.
      if (sameRound && (game.phase === 'bidding' || game.phase === 'playing')) {
        game.bids.forEach((bid, player) => {
          if (bid === null || bid === undefined || before.bids[player] === bid) return;
          send(game, player, { type: 'bet_placed', big: bid * 2 > round.cards });
        });
      }

      // Сыграна карта.
      if (sameRound && game.trick.length > before.trickLength && game.phase !== 'deal') {
        const play = game.trick[game.trick.length - 1];
        if (isJoker(play.card)) {
          send(game, play.player, { type: 'joker_played', high: play.joker?.mode !== 'low' });
          const seat = seatOf(game, play.player);
          for (const player of players) if (player !== play.player) send(game, player, { type: 'joker_seen', seat });
        } else {
          // Следующий ход — только если взятка ещё не собрана.
          const next = game.phase === 'playing' && game.turn !== play.player ? seatOf(game, game.turn) : null;
          send(game, play.player, { type: 'card_played', strong: isBig(game, play.card) && wantsTricks(game, play.player), next });
        }
      }

      // Взятка сыграна (взятки ещё не засчитаны: game.taken — до этой взятки).
      if (game.phase === 'trickEnd' && before.phase !== 'trickEnd' && game.trickWinner !== null) {
        const winner = game.trickWinner;
        const mode = round.mode;
        const bid = game.bids[winner];
        const taken = game.taken[winner];
        if (mode === 'plus') send(game, winner, { type: 'trick_won', good: true, madeBid: false });
        else if (mode === 'minus') send(game, winner, { type: 'trick_won', good: false, madeBid: false });
        else if (hasBidding(mode) && bid !== null && bid !== undefined) {
          if (taken + 1 === bid) send(game, winner, { type: 'trick_won', good: true, madeBid: true });
          else if (taken < bid) send(game, winner, { type: 'trick_won', good: true, madeBid: false });
          else if (taken === bid) send(game, winner, { type: 'busted' }); // первая лишняя взятка: перебор
          else send(game, winner, { type: 'trick_won', good: false, madeBid: false });
        }

        // Остальные: взятка ушла к другому. Кто именно сейчас понял, что заказ уже не набрать, — недобор.
        const winnerSeat = seatOf(game, winner);
        const left = game.hands[winner]?.length ?? 0; // столько взяток ещё осталось в раунде
        for (const player of players) {
          if (player === winner) continue;
          const need = (game.bids[player] ?? 0) - game.taken[player];
          if (hasBidding(mode) && need > left && need <= left + 1) send(game, player, { type: 'undershot', winner: winnerSeat });
          else send(game, player, { type: 'trick_lost', winner: winnerSeat, hurt: mode === 'plus' || (hasBidding(mode) && need > 0) });
        }
      }

      // Раунд закончен: по выполнению заказа (а в «минусах» и «плюсах» — по очкам).
      if (game.phase === 'roundEnd' && before.phase !== 'roundEnd' && game.sheet.length > 0) {
        const row = game.sheet[game.sheet.length - 1];
        const bidding = hasBidding(round.mode);
        row.cells.forEach((cell, player) => {
          const bid = game.bids[player];
          const taken = game.taken[player];
          let result: 'made' | 'bust' | 'under' | 'plus' | 'minus' | 'zero';
          if (!bidding || bid === null || bid === undefined) result = cell.points > 0 ? 'plus' : cell.points < 0 ? 'minus' : 'zero';
          else if (taken === bid) result = 'made';
          else if (taken > bid) result = 'bust';
          else result = 'under';
          const missed = bid !== null && bid !== undefined ? bid - taken : 0;
          const big = cell.star || (result === 'made' && (bid ?? 0) >= 3) || (result === 'under' && missed >= 2);
          send(game, player, { type: 'round_finished', result, big });
        });
      }

      // Партия окончена: победитель и остальные.
      if (game.phase === 'gameOver' && before.phase !== 'gameOver') {
        const best = new Set(winners(totals(game)));
        for (const player of players) send(game, player, { type: best.has(player) ? 'match_won' : 'match_lost' });
      }

      // Просрочил ход — штраф; выбыл (играет автомат) — расстроен.
      game.penalties.forEach((penalty, player) => {
        if (sameRound && penalty < (before.penalties[player] ?? 0)) send(game, player, { type: 'penalty' });
      });
      game.autoPlay.forEach((auto, player) => {
        if (auto && !before.autoPlay[player]) send(game, player, { type: 'auto_play' });
      });
    },
  };
}
