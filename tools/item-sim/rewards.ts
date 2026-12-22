// Сколько предметов получают игроки за партию по действующим правилам (рецепты, rewardCount) — через
// настоящий движок и ботов «Обычный». Считаются и выданные, и предложенные при полном запасе.
// Запуск: npx tsx tools/item-sim/rewards.ts [партий]
import { chooseBid, chooseMove } from '../../src/ai/bot';
import { createGame, dealCards, finishTrick, nextRandom, nextRound, placeBid, playCard } from '../../src/engine';

const GAMES = Number(process.argv[2] ?? 2000);
const perPlayer: number[] = [];
let double = 0;
let rounds = 0;
let old = 0;
for (let seed = 1; seed <= GAMES; seed++) {
  const game = createGame({ seed, settings: { items: true } });
  const rng = { seed: (seed * 2654435761) | 0 };
  const random = () => nextRandom(rng);
  const got = [0, 0, 0, 0];
  while (game.phase !== 'gameOver') {
    if (game.phase === 'deal') dealCards(game);
    else if (game.phase === 'bidding') placeBid(game, game.turn, chooseBid(game, game.turn, 'normal', random));
    else if (game.phase === 'playing') {
      const move = chooseMove(game, game.turn, 'normal', random);
      playCard(game, game.turn, move.card, move.joker);
    } else if (game.phase === 'trickEnd') finishTrick(game);
    else {
      const now = [0, 0, 0, 0];
      for (const e of game.items!.log) if (e.type === 'ITEM_AWARDED' || e.type === 'ITEM_OFFERED') now[e.player]++;
      now.forEach((n, p) => {
        got[p] += n;
        if (n > 0) old++;
        if (n > 1) double++;
      });
      rounds++;
      nextRound(game);
    }
  }
  perPlayer.push(...got);
}
const mean = perPlayer.reduce((a, b) => a + b, 0) / perPlayer.length;
const sd = Math.sqrt(perPlayer.reduce((a, b) => a + (b - mean) ** 2, 0) / perPlayer.length);
console.log(`партий ${GAMES}, раундов ${rounds}: на игрока за партию ${mean.toFixed(2)} ± ${((1.96 * sd) / Math.sqrt(perPlayer.length)).toFixed(2)} (по одному за раунд было бы ${(old / perPlayer.length).toFixed(2)}); две награды сразу — в ${((double / old) * 100).toFixed(1)}% выдач`);
