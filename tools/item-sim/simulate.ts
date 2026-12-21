// Симуляция комбинаций карт через НАСТОЯЩИЙ движок (ТЗ Тима, этап 1, часть 4–5).
// Партия идёт функциями движка: createGame (зерно, первый раздающий), dealCards (тасовка и раздача
// движка), placeBid/playCard/finishTrick/nextRound; ходят существующие боты (chooseBid/chooseMove).
// Комбинации проверяются по НАЧАЛЬНОЙ руке сразу после dealCards; «выполнил заказ» — по итогу раунда
// в таблице движка (взял ровно столько, сколько заказал).
//
// Запуск части: npx tsx tools/item-sim/simulate.ts <первое зерно> <число партий> <файл.json> [уровень ботов]
// Зерно партии g — само число g; случайность ботов — своё зерно из g (воспроизводимо).

import { writeFileSync } from 'node:fs';
import { chooseBid, chooseMove } from '../../src/ai/bot';
import {
  type BotLevel,
  type GameState,
  createGame,
  dealCards,
  finishTrick,
  hasBidding,
  nextRound,
  placeBid,
  playCard,
} from '../../src/engine';
import { nextRandom } from '../../src/engine/deck';
import { COMBOS, UNIONS, handInfo } from './combos';

const [firstArg, countArg, outArg, levelArg] = process.argv.slice(2);
const FIRST = Number(firstArg ?? 1);
const COUNT = Number(countArg ?? 100);
const OUT = outArg ?? 'part.json';
const LEVEL = (levelArg ?? 'normal') as BotLevel;

const C = COMBOS.length;
const T = C + UNIONS.length; // отслеживаемые: комбинации + объединения
const PLAYERS = 4;
const ROUNDS = 28;
const MAX_SIZE = 9;

const zeros = (n: number) => new Array(n).fill(0);
const grid = (a: number, b: number) => Array.from({ length: a }, () => zeros(b));
const cube = (a: number, b: number, c: number) => Array.from({ length: a }, () => grid(b, c));

/** Счётчики. Индексы: r — раунд 0…27, t — комбинация/объединение, s — размер руки 1…9. */
const stats = {
  games: 0,
  level: LEVEL,
  firstSeed: FIRST,
  /** Описание раундов (из движка): режим, карт, сколько раз козырь не назначен (7♠ или «Без козыря»). */
  roundMode: [] as string[],
  roundCards: [] as number[],
  noTrumpDeals: zeros(ROUNDS),
  /** Рук с комбинацией в раунде. */
  cnt: grid(ROUNDS, T),
  /** Сколько игроков в одной раздаче имеют комбинацию: 0…4. */
  simul: cube(ROUNDS, T, PLAYERS + 1),
  /** Рук с комбинацией и выполненным заказом (только режимы с заказом). */
  ful: grid(ROUNDS, T),
  /** Всех рук с выполненным заказом (база для сравнения). */
  fulAll: zeros(ROUNDS),
  /** По размеру руки: по месту (номер игрока 0…3) и по очереди получения карт (1 — сосед раздающего … 4 — раздающий). */
  seatCnt: cube(MAX_SIZE + 1, T, PLAYERS),
  posCnt: cube(MAX_SIZE + 1, T, PLAYERS),
  /** По режиму (все размеры): рук с комбинацией и с выполненным заказом по месту. */
  seatFul: grid(T, PLAYERS),
  posFul: grid(T, PLAYERS),
  /** Пересечения в одной руке по размеру: сколько разных комбинаций (из C) сразу; пары i&j. */
  overlapHist: grid(MAX_SIZE + 1, C + 1),
  pair: cube(MAX_SIZE + 1, C, C),
  /** За партию на игрока: в скольких раундах была комбинация / была и заказ выполнен (0…28). */
  occHist: grid(T, ROUNDS + 1),
  potHist: grid(T, ROUNDS + 1),
  /** Партий, где комбинация была хоть у кого-то / потенциальная награда хоть у кого-то. */
  gamesAny: zeros(T),
  gamesAnyPot: zeros(T),
  /** Партий, где комбинация была у игрока 0 (конкретного) хоть раз. */
  gamesSeat0: zeros(T),
  /** Потенциальных наград за партию (все игроки): сумма и сумма квадратов; партий, где у одного ≥2, ≥3. */
  potSum: zeros(T),
  potSumSq: zeros(T),
  games2plus: zeros(T),
  games3plus: zeros(T),
  /** Потенциальных наград по месту за все партии. */
  potBySeat: grid(T, PLAYERS),
  /** Время счёта (мс). */
  ms: 0,
};

const started = Date.now();
const present = new Uint8Array(T);

for (let g = 0; g < COUNT; g++) {
  const seed = FIRST + g;
  const game: GameState = createGame({ seed, settings: { botLevel: LEVEL } });
  const botRng = { seed: (seed * 2654435761) | 0 };
  const random = () => nextRandom(botRng);
  /** has[r][p][t] — была ли комбинация у игрока p в раунде r. */
  const had: Uint8Array[][] = [];
  while (game.phase !== 'gameOver') {
    if (game.phase === 'deal') {
      dealCards(game);
      const r = game.roundIndex;
      const round = game.rounds[r];
      if (stats.games === 0 && g === 0) {
        stats.roundMode[r] = round.mode;
        stats.roundCards[r] = round.cards;
      }
      if (game.trump === null) stats.noTrumpDeals[r]++;
      const size = round.cards;
      const perDeal = zeros(T);
      had[r] = [];
      for (let p = 0; p < PLAYERS; p++) {
        const info = handInfo(game.hands[p]);
        const pos = (p - game.dealer + PLAYERS) % PLAYERS || PLAYERS; // 1…4, 4 — раздающий
        let many = 0;
        for (let i = 0; i < C; i++) {
          present[i] = size >= COMBOS[i].minCards && COMBOS[i].test(info) ? 1 : 0;
          many += present[i];
        }
        for (let u = 0; u < UNIONS.length; u++) present[C + u] = UNIONS[u].members.some((i) => present[i]) ? 1 : 0;
        stats.overlapHist[size][many]++;
        for (let i = 0; i < C; i++) {
          if (!present[i]) continue;
          for (let j = i; j < C; j++) if (present[j]) stats.pair[size][i][j]++;
        }
        for (let t = 0; t < T; t++) {
          if (!present[t]) continue;
          stats.cnt[r][t]++;
          perDeal[t]++;
          stats.seatCnt[size][t][p]++;
          stats.posCnt[size][t][pos - 1]++;
        }
        had[r][p] = Uint8Array.from(present);
      }
      for (let t = 0; t < T; t++) stats.simul[r][t][perDeal[t]]++;
    } else if (game.phase === 'bidding') {
      placeBid(game, game.turn, chooseBid(game, game.turn, LEVEL, random));
    } else if (game.phase === 'playing') {
      const move = chooseMove(game, game.turn, LEVEL, random);
      playCard(game, game.turn, move.card, move.joker);
    } else if (game.phase === 'trickEnd') {
      finishTrick(game);
    } else if (game.phase === 'roundEnd') {
      nextRound(game);
    }
  }

  // Итоги партии: заказ выполнен — по таблице движка.
  const occ = grid(T, PLAYERS);
  const pot = grid(T, PLAYERS);
  game.sheet.forEach((row, r) => {
    const bidding = hasBidding(row.round.mode);
    const dealer = row.dealer;
    for (let p = 0; p < PLAYERS; p++) {
      const cell = row.cells[p];
      const fulfilled = bidding && cell.bid !== null && cell.tricks === cell.bid;
      if (fulfilled) stats.fulAll[r]++;
      const pos = (p - dealer + PLAYERS) % PLAYERS || PLAYERS;
      for (let t = 0; t < T; t++) {
        if (!had[r][p][t]) continue;
        occ[t][p]++;
        if (fulfilled) {
          stats.ful[r][t]++;
          stats.seatFul[t][p]++;
          stats.posFul[t][pos - 1]++;
          pot[t][p]++; // не больше одного нового предмета на игрока за раунд: по одной на раунд
        }
      }
    }
  });
  for (let t = 0; t < T; t++) {
    let anyOcc = false;
    let anyPot = false;
    let total = 0;
    let max = 0;
    for (let p = 0; p < PLAYERS; p++) {
      stats.occHist[t][occ[t][p]]++;
      stats.potHist[t][pot[t][p]]++;
      stats.potBySeat[t][p] += pot[t][p];
      if (occ[t][p] > 0) anyOcc = true;
      if (pot[t][p] > 0) anyPot = true;
      total += pot[t][p];
      max = Math.max(max, pot[t][p]);
    }
    if (anyOcc) stats.gamesAny[t]++;
    if (anyPot) stats.gamesAnyPot[t]++;
    if (occ[t][0] > 0) stats.gamesSeat0[t]++;
    stats.potSum[t] += total;
    stats.potSumSq[t] += total * total;
    if (max >= 2) stats.games2plus[t]++;
    if (max >= 3) stats.games3plus[t]++;
  }
  stats.games++;
}

stats.ms = Date.now() - started;
writeFileSync(OUT, JSON.stringify(stats));
console.log(`готово: ${stats.games} партий (зерна ${FIRST}…${FIRST + COUNT - 1}), ${(stats.ms / 1000).toFixed(1)} с → ${OUT}`);
