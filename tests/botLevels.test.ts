import { describe, expect, it } from 'vitest';
import { chooseBid, chooseMove } from '../src/ai/bot';
import { type BotLevel, createGame, currentRound, dealCards, finishTrick, hasBidding, nextRandom, nextRound, placeBid, playCard, totals } from '../src/engine';
import { Room } from '../server/room';
import { DEFAULT_SKIN } from '../src/shared/skin';

/** Партии «один против трёх»: доля побед одиночки и доля точных заказов у троих. */
function duel(one: BotLevel, three: BotLevel, games: number) {
  let wins = 0;
  let bids = 0;
  let exact = 0;
  for (let g = 0; g < games; g++) {
    const game = createGame({ seed: 500 + g, playerNames: ['А', 'Б', 'В', 'Г'], settings: { items: false } });
    const hero = g % 4;
    const rng = { seed: g * 31 + 5 };
    const random = () => nextRandom(rng);
    const level = (p: number) => (p === hero ? one : three);
    while (game.phase !== 'gameOver') {
      if (game.phase === 'deal') dealCards(game);
      else if (game.phase === 'bidding') placeBid(game, game.turn, chooseBid(game, game.turn, level(game.turn), random));
      else if (game.phase === 'playing') {
        const move = chooseMove(game, game.turn, level(game.turn), random);
        playCard(game, game.turn, move.card, move.joker);
      } else if (game.phase === 'trickEnd') finishTrick(game);
      else {
        if (hasBidding(currentRound(game).mode)) {
          for (let p = 0; p < 4; p++) {
            if (p === hero) continue;
            bids++;
            if (game.bids[p] === game.taken[p]) exact++;
          }
        }
        nextRound(game);
      }
    }
    const score = totals(game);
    if (score[hero] > Math.max(...score.filter((_, p) => p !== hero))) wins++;
  }
  return { wins: wins / games, exact: exact / bids };
}

describe('сложность ботов', () => {
  it('лёгкие боты — новички: обычный игрок обыгрывает троих почти всегда, заказ у них сходится редко', () => {
    const result = duel('normal', 'easy', 60);
    expect(result.wins).toBeGreaterThan(0.65);
    expect(result.exact).toBeLessThan(0.34);
  });

  it('обычные боты заметно сильнее лёгких', () => {
    expect(duel('easy', 'normal', 60).wins).toBeLessThan(0.1);
  });

  it('комната с друзьями начинается со сложности, выбранной в меню', () => {
    const level = (settings: unknown) => {
      const room = new Room('ABCDE', 'host', settings);
      const levels: BotLevel[] = [];
      room.join('host', 'host', DEFAULT_SKIN, { send: (m) => void (m.t === 'room' && levels.push(m.botLevel)) });
      room.dispose();
      return levels.pop();
    };
    expect(level({ botLevel: 'easy' })).toBe('easy');
    expect(level({ botLevel: 'чит' })).toBe('normal');
    expect(level({})).toBe('normal');
  });
});
