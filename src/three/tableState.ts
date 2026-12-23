// Переводит состояние партии из движка в то, что видит один игрок за 3D-столом.

import { type Card, type GameState, type ItemId, currentRound, hasBidding, isBidHidden, isBlindPlay, isBlindfolded, isDead, stashesCard, blindSlots, jokerEffect, legalCardsFor } from '../engine';
import type { TableState } from './tableView';

/** `me` — номер игрока, глазами которого смотрим. Его место — 0, остальные по часовой стрелке. */
/**
 * Какое кресло занимает игрок. Кресел всегда четыре; вдвоём садятся друг напротив друга,
 * втроём — я и соседи слева и справа (дальнее кресло пустует). Порядок хода — по часовой.
 */
const SEAT_LAYOUT: Record<number, number[]> = { 2: [0, 2], 3: [0, 1, 3], 4: [0, 1, 2, 3] };

type SeatedGame = Pick<GameState, 'layout' | 'playerNames'>;

/** Места за столом (0…3 по часовой) всех игроков партии: из `game.layout` или «как обычно». */
function layoutOf(game: SeatedGame): number[] {
  const count = game.playerNames.length;
  return game.layout ?? SEAT_LAYOUT[count] ?? SEAT_LAYOUT[4];
}

/**
 * Кресло игрока `player` в моей картинке: 0 — моё (внизу), дальше по часовой. `me` — игрок, глазами
 * которого смотрим (в «виде игрока» это 0).
 */
export function seatOfPlayer(game: SeatedGame, player: number, me = 0): number {
  const layout = layoutOf(game);
  return (((layout[player] ?? player) - (layout[me] ?? 0)) % 4 + 4) % 4;
}

/** Где в комнате сидит игрок `me` (0…3): комната повёрнута так, чтобы он смотрел со своего места. */
export function roomSeatOf(game: SeatedGame, me = 0): number {
  return layoutOf(game)[me] ?? 0;
}

/** Какие из четырёх кресел за столом заняты игроками (в моей картинке). */
export function occupiedSeats(game: SeatedGame, me = 0): boolean[] {
  const result = [false, false, false, false];
  for (let player = 0; player < game.playerNames.length; player++) result[seatOfPlayer(game, player, me)] = true;
  return result;
}

/** Кто тасует и сдаёт на экране: раздающий, а если он убит — следующий живой. На правила не влияет. */
export function dealerShown(game: GameState): number {
  const count = game.playerNames.length;
  for (let i = 0; i < count; i++) if (!isDead(game, (game.dealer + i) % count)) return (game.dealer + i) % count;
  return game.dealer;
}

export function tableStateFromGame(game: GameState, me: number): TableState {
  const count = game.playerNames.length;
  const seatOf = (player: number) => seatOfPlayer(game, player, me);
  const myTurn = game.phase === 'playing' && game.turn === me;
  const bySeat = <T>(value: (player: number) => T, empty: T): T[] => {
    const result: T[] = [empty, empty, empty, empty];
    for (let player = 0; player < count; player++) result[seatOf(player)] = value(player);
    return result;
  };

  return {
    hands: bySeat((player) => {
      const hand = game.hands[player] ?? [];
      // Чужие карты игроку неизвестны.
      return player === me ? hand.slice() : hand.map(() => null);
    }, [] as (Card | null)[]),
    trick: game.trick.map((play) => ({ seat: seatOf(play.player), card: play.card })),
    // Эффект покера на столе — из ходов партии (у всех игроков одинаково, по данным сервера).
    jokerEffect: jokerEffect(game.trick, game.trump),
    // Предметы: применения этого раунда (для анимаций) и закрытые конверты.
    itemShows: (game.items?.log ?? [])
      .filter((entry) => entry.type === 'ITEM_USE_STARTED')
      .map((entry, _, uses) => {
        // Который по счёту такой предмет я применил в этом раунде: у каждого применения свой результат.
        const nth = uses.filter((e) => e.item === entry.item && e.player === me && e.seq < entry.seq).length;
        const knight = entry.item === 'ITEM_CHESS_KNIGHT' && entry.player === me ? game.items!.reveals.filter((r) => r.item === 'ITEM_CHESS_KNIGHT' && r.player === me)[nth] : undefined;
        // Монокль: какую карту я подсмотрел (по порядку применений).
        const monocle = entry.item === 'ITEM_MONOCLE' && entry.player === me ? game.items!.reveals.filter((r) => r.item === 'ITEM_MONOCLE' && r.player === me)[nth] : undefined;
        const owner = knight && knight.item === 'ITEM_CHESS_KNIGHT' ? knight.owner : undefined;
        return {
          seq: entry.seq,
          item: entry.item,
          seat: seatOf(entry.player),
          ...(entry.target === undefined ? {} : { targetSeat: seatOf(entry.target) }),
          ...(owner === undefined ? {} : { ownerSeat: owner === null ? null : seatOf(owner) }),
          ...(monocle && monocle.item === 'ITEM_MONOCLE' ? { card: monocle.card } : {}),
          ...(entry.item === 'ITEM_ENVELOPE' && stashesCard(game) ? { stash: true } : {}),
        };
      }),
    items: bySeat((player) => (game.items?.inventory[player] ?? []).slice(), [] as ItemId[]),
    envelopeSeats: game.playerNames.flatMap((_, player) => (isBidHidden(game, player) || (game.items?.envelope[player] && game.bids[player] === null) ? [seatOf(player)] : [])),
    // Кто сейчас заказывает вслепую: у них глаза завязаны, пока не сделан заказ.
    blindSeats: game.playerNames.flatMap((_, player) => (isBlindfolded(game, player) ? [seatOf(player)] : [])),
    deadSeats: game.playerNames.flatMap((_, player) => (isDead(game, player) ? [seatOf(player)] : [])),
    // До раздачи колода целая; после — остаток (в раундах по 9 карт вчетвером он пуст).
    deckCount: game.dealt ? 36 - currentRoundCards(game) * count : 36,
    trumpCard: game.trumpCard,
    // В раундах по 9 карт козырь — последняя карта раздающего, она остаётся у него в руке.
    trumpSeat: game.trumpCard && game.dealt && currentRoundCards(game) * count >= 36 ? seatOf(game.dealer) : null,
    trump: game.trump,
    playable: myTurn && !isBlindPlay(game, me) ? legalCardsFor(game, me) : [],
    // Повязка в «Минусах» и «Плюсах»: моя рука рубашкой вверх, светятся те карты, которыми можно пойти.
    blind: isBlindPlay(game, me) ? blindSlots(game, me) : null,
    bidding: game.phase === 'bidding' && game.turn === me,
    taken: bySeat((player) => game.taken[player] ?? 0, 0),
    deckSeat: seatOf(game.dealt ? (game.dealer + 1) % count : dealerShown(game)),
    // Свои карты видны всегда — и пока ходят другие.
    handAway: false,
    // Карты моих комбинаций (рецепты предметов) — только мои: чужих viewFor не присылает.
    // Под повязкой до своего заказа — ничего (в игре с ботами состояние полное, не через viewFor).
    combos: isBlindfolded(game, me) ? [] : (game.items?.combos?.[me] ?? []).map((hit) => ({ recipe: hit.recipe, cards: hit.cards })),
    dealerSeat: seatOf(dealerShown(game)),
    // В «Минусах» и «Плюсах» заказа нет — и слитков тоже.
    bids: bySeat((player) => (hasBidding(currentRound(game).mode) ? (game.bids[player] ?? null) : null), null as number | null),
  };
}

function currentRoundCards(game: GameState): number {
  return game.rounds[game.roundIndex].cards;
}
