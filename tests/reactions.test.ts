// Реакции персонажей на события партии: радость — от выгодного по счёту, досада — от вредного.

import { describe, expect, it } from 'vitest';
import { type GameState, createGame, dealCards } from '../src/engine';
import { createReactions } from '../src/ui/reactions';

function fresh(mode: 'normal' | 'minus' = 'normal'): GameState {
  const game = createGame({ seed: 5, firstDealer: 0 });
  game.rounds = [{ mode, cards: 3 }];
  dealCards(game);
  game.phase = 'playing';
  return game;
}

/** Реакции без случайности: всегда случаются, из вариантов берётся первый; время задаём сами. */
function setup() {
  const events: string[] = [];
  let clock = 0;
  const reactions = createReactions(
    { emote: (seat, emotion) => events.push(`${seat}:${emotion}`) },
    (_game, player) => player,
    { random: () => 0, now: () => clock },
  );
  return { events, reactions, wait: (ms: number) => (clock += ms) };
}

function endTrick(game: GameState, winner: number) {
  game.phase = 'trickEnd';
  game.trickWinner = winner;
}

describe('Реакции персонажей', () => {
  it('джокер: сыгравший уверен, остальные удивлены; повтор того же состояния ничего не добавляет', () => {
    const { events, reactions } = setup();
    const game = fresh();
    reactions.observe(game);
    game.trick.push({ player: 1, card: { suit: 'spades', rank: 7 }, joker: { mode: 'high' } });
    reactions.observe(game);
    expect(events).toContain('1:confident');
    for (const seat of [0, 2, 3]) expect(events).toContain(`${seat}:surprised`);
    const count = events.length;
    reactions.observe(game);
    expect(events).toHaveLength(count);
  });

  it('набрал ровно свой заказ — радуется', () => {
    const { events, reactions } = setup();
    const game = fresh();
    game.bids = [1, 1, 1, 1];
    reactions.observe(game);
    endTrick(game, 2);
    reactions.observe(game);
    expect(events).toContain('2:laugh');
  });

  it('взял лишнюю взятку (перебор) — злится, а не радуется', () => {
    const { events, reactions } = setup();
    const game = fresh();
    game.bids = [0, 1, 1, 1];
    reactions.observe(game);
    endTrick(game, 0);
    reactions.observe(game);
    expect(events).toContain('0:angry');
    expect(events.some((e) => e.startsWith('0:') && ['smile', 'laugh'].includes(e.split(':')[1]))).toBe(false);
  });

  it('в «минусах» любая взятка огорчает', () => {
    const { events, reactions } = setup();
    const game = fresh('minus');
    reactions.observe(game);
    endTrick(game, 3);
    reactions.observe(game);
    expect(events).toContain('3:angry');
  });

  it('понял, что заказ уже не набрать, — огорчается', () => {
    const { events, reactions } = setup();
    const game = fresh();
    // У всех по 3 карты; после этой взятки останется 2, а игроку 1 нужно ещё 3.
    game.hands = game.hands.map((hand) => hand.slice(0, 2));
    game.bids = [0, 3, 0, 0];
    reactions.observe(game);
    endTrick(game, 0);
    reactions.observe(game);
    expect(events).toContain('1:sad');
  });

  it('итог раунда: ровно — рад, перебор — недоволен, недобор — расстроен', () => {
    const { events, reactions } = setup();
    const game = fresh();
    game.bids = [1, 0, 3, 2];
    game.taken = [1, 2, 0, 1];
    reactions.observe(game);
    game.phase = 'roundEnd';
    game.sheet.push({ dealer: 0, cells: [0, 1, 2, 3].map(() => ({ points: 0, total: 0, star: false })) } as never);
    reactions.observe(game);
    expect(events).toContain('0:smile');
    expect(events).toContain('1:unimpressed');
    expect(events).toContain('2:furious');
    expect(events).toContain('3:sad');
  });

  it('эмоции нечастые: сразу после одной вторая у того же персонажа не появляется', () => {
    const { events, reactions, wait } = setup();
    const game = fresh();
    game.bids = [1, 1, 1, 1];
    reactions.observe(game);
    endTrick(game, 2);
    reactions.observe(game);
    const count = events.length;
    // Через секунду — новая взятка тому же игроку: он ещё «отдыхает» от прошлой эмоции.
    wait(1000);
    game.phase = 'playing';
    game.trickWinner = null;
    game.taken[2] = 1;
    reactions.observe(game);
    endTrick(game, 2);
    reactions.observe(game);
    expect(events.filter((e) => e.startsWith('2:'))).toHaveLength(events.slice(0, count).filter((e) => e.startsWith('2:')).length);
  });
});
