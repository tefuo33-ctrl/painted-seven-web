// Проверка воспроизводимости раздач по зерну (ТЗ Тима, этап 1, часть 4).
// Запуск: npx tsx tools/item-sim/seedCheck.ts
import { chooseBid, chooseMove } from '../../src/ai/bot';
import { type BotLevel, type GameState, createGame, dealCards, finishTrick, nextRound, placeBid, playCard } from '../../src/engine';
import { nextRandom } from '../../src/engine/deck';

/** Все начальные раздачи партии (руки сразу после dealCards) — строкой. */
function dealsOf(seed: number, level: BotLevel, botSeed: number): string {
  const game: GameState = createGame({ seed, settings: { botLevel: level } });
  const botRng = { seed: botSeed };
  const random = () => nextRandom(botRng);
  const out: string[] = [`dealer0=${game.dealer}`];
  while (game.phase !== 'gameOver') {
    if (game.phase === 'deal') {
      dealCards(game);
      out.push(JSON.stringify([game.roundIndex, game.dealer, game.hands, game.trumpCard]));
    } else if (game.phase === 'bidding') placeBid(game, game.turn, chooseBid(game, game.turn, level, random));
    else if (game.phase === 'playing') {
      const move = chooseMove(game, game.turn, level, random);
      playCard(game, game.turn, move.card, move.joker);
    } else if (game.phase === 'trickEnd') finishTrick(game);
    else if (game.phase === 'roundEnd') nextRound(game);
  }
  return out.join('\n');
}

let ok = true;
for (const seed of [1, 2, 12345, 987654321, 2 ** 31 - 1]) {
  const a = dealsOf(seed, 'normal', 7);
  const b = dealsOf(seed, 'normal', 7);
  const c = dealsOf(seed, 'easy', 99); // другие боты, другие ходы — раздачи должны совпасть
  const d = dealsOf(seed + 1, 'normal', 7);
  const same = a === b;
  const independent = a === c;
  const differs = a !== d;
  ok &&= same && independent && differs;
  console.log(`seed ${seed}: повтор=${same} независимо_от_ботов=${independent} другое_зерно_другие_раздачи=${differs} раздач=${a.split('\n').length - 1}`);
}
console.log(ok ? 'OK: раздачи воспроизводимы по зерну' : 'ОШИБКА воспроизводимости');
process.exit(ok ? 0 : 1);
