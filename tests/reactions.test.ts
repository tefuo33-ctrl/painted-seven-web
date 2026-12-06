// События партии для персонажей: что именно произошло с каждым (реакцию выбирает характер).

import { describe, expect, it } from 'vitest';
import { type GameState, createGame, dealCards } from '../src/engine';
import type { CharacterEvent } from '../src/three/behavior';
import { createReactions } from '../src/ui/reactions';

function fresh(mode: 'normal' | 'minus' = 'normal'): GameState {
  const game = createGame({ seed: 5, firstDealer: 0 });
  game.rounds = [{ mode, cards: 3 }];
  dealCards(game);
  game.phase = 'playing';
  return game;
}

function setup() {
  const events: { seat: number; event: CharacterEvent }[] = [];
  const reactions = createReactions({ event: (seat, event) => events.push({ seat, event }) }, (_game, player) => player);
  const of = (seat: number, type: CharacterEvent['type']) => events.filter((e) => e.seat === seat && e.event.type === type);
  return { events, reactions, of };
}

function endTrick(game: GameState, winner: number) {
  game.phase = 'trickEnd';
  game.trickWinner = winner;
}

describe('События партии для персонажей', () => {
  it('джокер: сыгравшему — joker_played, остальным — joker_seen с местом сыгравшего; повтор ничего не добавляет', () => {
    const { events, reactions, of } = setup();
    const game = fresh();
    reactions.observe(game);
    game.trick.push({ player: 1, card: { suit: 'spades', rank: 7 }, joker: { mode: 'high' } });
    reactions.observe(game);
    expect(of(1, 'joker_played')[0].event).toEqual({ type: 'joker_played', high: true });
    for (const seat of [0, 2, 3]) expect(of(seat, 'joker_seen')[0].event).toEqual({ type: 'joker_seen', seat: 1 });
    const count = events.length;
    reactions.observe(game);
    expect(events).toHaveLength(count);
  });

  it('сыгранная карта: сообщает место того, кто ходит следующим', () => {
    const { reactions, of } = setup();
    const game = fresh();
    reactions.observe(game);
    game.trick.push({ player: 1, card: { suit: 'clubs', rank: 8 } });
    game.turn = 2;
    reactions.observe(game);
    expect(of(1, 'card_played')[0].event).toMatchObject({ type: 'card_played', next: 2 });
  });

  it('набрал ровно свой заказ — trick_won с madeBid', () => {
    const { reactions, of } = setup();
    const game = fresh();
    game.bids = [1, 1, 1, 1];
    reactions.observe(game);
    endTrick(game, 2);
    reactions.observe(game);
    expect(of(2, 'trick_won')[0].event).toEqual({ type: 'trick_won', good: true, madeBid: true });
  });

  it('взял лишнюю взятку — busted, а не выигрыш', () => {
    const { reactions, of } = setup();
    const game = fresh();
    game.bids = [0, 1, 1, 1];
    reactions.observe(game);
    endTrick(game, 0);
    reactions.observe(game);
    expect(of(0, 'busted')).toHaveLength(1);
    expect(of(0, 'trick_won')).toHaveLength(0);
  });

  it('в «минусах» взятка — невыгодный выигрыш', () => {
    const { reactions, of } = setup();
    const game = fresh('minus');
    reactions.observe(game);
    endTrick(game, 3);
    reactions.observe(game);
    expect(of(3, 'trick_won')[0].event).toEqual({ type: 'trick_won', good: false, madeBid: false });
  });

  it('понял, что заказ уже не набрать, — undershot; остальным — trick_lost с местом победителя', () => {
    const { reactions, of } = setup();
    const game = fresh();
    game.hands = game.hands.map((hand) => hand.slice(0, 2));
    game.bids = [0, 3, 0, 0];
    reactions.observe(game);
    endTrick(game, 0);
    reactions.observe(game);
    expect(of(1, 'undershot')[0].event).toEqual({ type: 'undershot', winner: 0 });
    expect(of(2, 'trick_lost')[0].event).toEqual({ type: 'trick_lost', winner: 0, hurt: false });
  });

  it('итог раунда: выполнил, перебор, недобор', () => {
    const { reactions, of } = setup();
    const game = fresh();
    game.bids = [1, 0, 3, 2];
    game.taken = [1, 2, 0, 1];
    reactions.observe(game);
    game.phase = 'roundEnd';
    game.sheet.push({ dealer: 0, cells: [0, 1, 2, 3].map(() => ({ points: 0, total: 0, star: false })) } as never);
    reactions.observe(game);
    expect(of(0, 'round_finished')[0].event).toMatchObject({ result: 'made' });
    expect(of(1, 'round_finished')[0].event).toMatchObject({ result: 'bust' });
    expect(of(2, 'round_finished')[0].event).toMatchObject({ result: 'under', big: true });
    expect(of(3, 'round_finished')[0].event).toMatchObject({ result: 'under', big: false });
  });

  it('карты получены — раз на раунд; чужие скрытые карты силу не выдают', () => {
    const { reactions, of } = setup();
    const game = fresh();
    game.hands[2] = game.hands[2].map(() => ({ suit: 'clubs', rank: 6 }) as const);
    reactions.cardsReceived(game);
    reactions.cardsReceived(game);
    expect(of(1, 'cards_received')).toHaveLength(1);
    expect((of(2, 'cards_received')[0].event as { strength: number | null }).strength).toBeNull();
    expect(typeof (of(1, 'cards_received')[0].event as { strength: number | null }).strength).toBe('number');
  });

  it('конец партии: у лучшего — match_won, у остальных — match_lost', () => {
    const { reactions, of } = setup();
    const game = fresh();
    game.phase = 'roundEnd';
    reactions.observe(game);
    game.phase = 'gameOver';
    game.sheet.push({ dealer: 0, cells: [50, 10, 0, -10].map((points) => ({ points, total: points, star: false })) } as never);
    reactions.observe(game);
    expect(of(0, 'match_won')).toHaveLength(1);
    for (const seat of [1, 2, 3]) expect(of(seat, 'match_lost')).toHaveLength(1);
  });
});
