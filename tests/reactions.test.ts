// Реакции персонажей на события партии.

import { describe, expect, it } from 'vitest';
import { type GameState, createGame, dealCards } from '../src/engine';
import { createReactions } from '../src/ui/reactions';

function fresh(): GameState {
  const game = createGame({ seed: 5, firstDealer: 0 });
  game.rounds = [{ mode: 'normal', cards: 3 }];
  dealCards(game);
  return game;
}

describe('Реакции персонажей', () => {
  it('джокер удивляет всех, а сыгравший радуется', () => {
    const events: string[] = [];
    const reactions = createReactions({ emote: (seat, emotion) => events.push(`${seat}:${emotion}`) }, (_game, player) => player);
    const game = fresh();
    game.phase = 'playing';
    reactions.observe(game);
    game.trick.push({ player: 1, card: { suit: 'spades', rank: 7 } });
    reactions.observe(game);
    expect(events).toContain('1:laugh');
    // Остальные удивлены или в шоке.
    for (const seat of [0, 2, 3]) expect(events.some((e) => e === `${seat}:surprised` || e === `${seat}:shocked`)).toBe(true);
    // Повторный вызов с тем же состоянием ничего не добавляет.
    const count = events.length;
    reactions.observe(game);
    expect(events).toHaveLength(count);
  });

  it('взятку забрали — победитель доволен, кто-то огорчён', () => {
    const events: string[] = [];
    const reactions = createReactions({ emote: (seat, emotion) => events.push(`${seat}:${emotion}`) }, (_game, player) => player);
    const game = fresh();
    game.phase = 'playing';
    reactions.observe(game);
    game.phase = 'trickEnd';
    game.trickWinner = 2;
    reactions.observe(game);
    expect(events.some((e) => e.startsWith('2:') && ['smile', 'laugh'].includes(e.split(':')[1]))).toBe(true);
    expect(events.length).toBeGreaterThanOrEqual(2);
  });
});
