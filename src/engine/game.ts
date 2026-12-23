// Ход партии: раздача → заказ → взятки → подсчёт → следующий раунд.
//
// Состояние партии — обычный объект (GameState) без функций и без DOM.
// Его можно сохранить в JSON, отправить по сети (для будущего онлайна)
// или использовать в приложении для телефона и компьютера.
// Менять состояние можно только функциями этого файла — они проверяют правила.

import { type Card, type Suit, SUITS, createDeck, isJoker, sameCard } from './cards';
import { type Rng, deal, randomInt, shuffle } from './deck';
import { type ItemsState, awardRoundItems, blindHand, blindSlots, dealtItems, isBlindPlay, isPressed, itemsOf, releaseWaiting, startRoundItems } from './items';
import {
  type RoundSpec,
  MIN_PLAYERS,
  PLAYER_COUNT,
  bidsBeforeDeal,
  buildRoundSequence,
  hasBidding,
  hasTrump,
} from './rounds';
import {
  type JokerChoice,
  type JokerDemand,
  type Play,
  jokerDemands,
  legalCards,
  trickWinner,
} from './rules';
import { scoreRound } from './scoring';
import { DEFAULT_SETTINGS, type RuleSettings, type Sky } from './settings';

/**
 * Фаза игры — чего игра сейчас ждёт:
 * deal      — пора раздавать карты (dealCards);
 * bidding   — игрок `turn` должен сделать заказ;
 * playing   — игрок `turn` должен положить карту;
 * trickEnd  — взятка сыграна, её надо забрать (finishTrick);
 * roundEnd  — раунд подсчитан, можно начинать следующий (nextRound);
 * gameOver  — партия окончена.
 */
export type Phase = 'deal' | 'bidding' | 'playing' | 'trickEnd' | 'roundEnd' | 'gameOver';

/** Ячейка таблицы: один игрок в одном раунде. */
export interface SheetCell {
  bid: number | null;
  tricks: number;
  /** Очки за раунд (уже со штрафом). */
  points: number;
  star: boolean;
  /** Штраф за просроченные ходы (0 или отрицательное число). */
  penalty: number;
  /** Сумма очков с начала партии. */
  total: number;
  /** В этом раунде игрока застрелили: он не играл. */
  dead?: boolean;
}

/** Строка таблицы: один раунд. */
export interface SheetRow {
  round: RoundSpec;
  trump: Suit | null;
  dealer: number;
  cells: SheetCell[];
}

export interface GameState {
  settings: RuleSettings;
  /**
   * Карта этой партии — закат или ночь (выбрана при создании: по правилам или случайно). Одна на всех
   * игроков: в сети партию создаёт сервер. У старых сохранений поля нет — тогда как получится.
   */
  sky?: Sky;
  rng: Rng;
  playerNames: string[];
  rounds: RoundSpec[];
  roundIndex: number;
  dealer: number;
  phase: Phase;
  /** Чья очередь действовать (в фазах bidding и playing). */
  turn: number;
  dealt: boolean;
  hands: Card[][];
  trump: Suit | null;
  /** Карта, показавшая козырь. */
  trumpCard: Card | null;
  bids: (number | null)[];
  /** Сколько взяток взял каждый в этом раунде. */
  taken: number[];
  /** Карты текущей взятки. */
  trick: Play[];
  /** Кто забрал только что сыгранную взятку (в фазе trickEnd). */
  trickWinner: number | null;
  /** Карты, вышедшие в уже сыгранных взятках этого раунда (их видели все). */
  seen: Card[];
  /** Сколько раундов подряд каждый игрок заказывал пас (0 взяток). */
  passStreak: number[];
  /** Штрафы за просроченные ходы в этом раунде (отрицательные числа). */
  penalties: number[];
  /** Сколько раз подряд текущий игрок просрочил свой ход. */
  strikes: number;
  /** Кто выбыл из раунда за бездействие — за него доигрывает бот. */
  autoPlay: boolean[];
  /** Когда начался текущий ход (мс, часы того, кто ведёт партию). Нужно для таймера. */
  turnStartedAt: number;
  sheet: SheetRow[];
  /**
   * Где за круглым столом сидит каждый игрок: номер места 0…3 по часовой стрелке (по порядку игроков —
   * порядок хода тоже по часовой, поэтому номера растут). Нет поля — игроки сидят «как обычно»
   * (вдвоём напротив друг друга). Куда смотрит камера и где комната — определяет место игрока.
   */
  layout?: number[];
  /** Предметы (docs/gameplay/ITEM_CATALOG.md); нет поля — предметов в партии нет. */
  items?: ItemsState;
}

export interface NewGameOptions {
  /** Места игроков за столом (см. GameState.layout). */
  layout?: number[];
  settings?: Partial<RuleSettings>;
  seed?: number;
  playerNames?: string[];
  /** Кто раздаёт первым; по умолчанию — случайный игрок. */
  firstDealer?: number;
}

/** Сколько игроков в партии (2–4). */
export function playerCount(state: Pick<GameState, 'playerNames'>): number {
  return state.playerNames.length;
}

/** «Случайная» карта — из зерна партии (не трогает раздачу: зерно не сдвигается). */
export function skyFromSeed(seed: number): Sky {
  return ((seed >>> 3) & 1) === 1 ? 'night' : 'sunset';
}

function next(state: GameState, player: number): number {
  return (player + 1) % playerCount(state);
}

/** Игрока застрелили (пистолет): до конца раунда он не заказывает и не ходит, карты у него лежат. */
export function isDead(state: GameState, player: number): boolean {
  return !!state.items?.dead?.[player];
}

/** Следующий живой по часовой после `player` (в крайнем случае — он сам). */
function nextAlive(state: GameState, player: number): number {
  let p = next(state, player);
  for (let i = 0; i < playerCount(state) && isDead(state, p); i++) p = next(state, p);
  return p;
}

/**
 * Кто следующий кладёт карту в эту взятку: живой, с картами на руках и ещё не ходивший; null — больше некому.
 * Карт может не быть у того, кто убрал свою в конверт («Минуса»): последнюю взятку он пропускает.
 */
export function nextToPlay(state: GameState, player: number): number | null {
  for (let i = 1; i <= playerCount(state); i++) {
    const p = (player + i) % playerCount(state);
    if (!isDead(state, p) && state.hands[p].length > 0 && !state.trick.some((play) => play.player === p)) return p;
  }
  return null;
}

export function createGame(options: NewGameOptions = {}): GameState {
  const settings: RuleSettings = { ...DEFAULT_SETTINGS, ...options.settings };
  const rng: Rng = { seed: options.seed ?? Math.floor(Math.random() * 2 ** 31) };
  const playerNames = (options.playerNames ?? ['Вы', 'Аня', 'Борис', 'Вера']).slice(0, PLAYER_COUNT);
  if (playerNames.length < MIN_PLAYERS) throw new Error('Нужно хотя бы два игрока');
  const players = playerNames.length;
  const state: GameState = {
    settings,
    sky: settings.map === 'sunset' || settings.map === 'night' ? settings.map : skyFromSeed(rng.seed),
    rng,
    playerNames,
    rounds: buildRoundSequence(settings.gameLength, players),
    roundIndex: 0,
    dealer: options.firstDealer ?? randomInt(rng, 0, players - 1),
    phase: 'deal',
    turn: 0,
    dealt: false,
    hands: [],
    trump: null,
    trumpCard: null,
    bids: [],
    taken: [],
    trick: [],
    trickWinner: null,
    seen: [],
    passStreak: Array.from({ length: players }, () => 0),
    penalties: [],
    strikes: 0,
    autoPlay: [],
    turnStartedAt: 0,
    sheet: [],
  };
  const layout = options.layout;
  if (layout && layout.length === players && layout.every((seat, i) => Number.isInteger(seat) && seat >= 0 && seat < 4 && layout.indexOf(seat) === i)) {
    state.layout = layout.slice();
  }
  // Предметы включены — запас, генератор предметов и рецепты есть с начала партии.
  if (settings.items !== false) itemsOf(state);
  startRound(state);
  return state;
}

export function currentRound(state: GameState): RoundSpec {
  return state.rounds[state.roundIndex];
}

/** Сосед раздающего по часовой: ему первому сдают карту (мёртвому тоже: карты получают все). */
export function firstDealt(state: GameState): number {
  return next(state, state.dealer);
}

/**
 * Первый живой по часовой от раздающего: он первым заказывает и первым заходит.
 * Раздающий заказывает последним.
 */
export function firstPlayer(state: GameState): number {
  return nextAlive(state, state.dealer);
}

/** Кто заказывает последним: раздающий, а если он убит — живой перед ним. */
function lastBidder(state: GameState): number {
  let p = state.dealer;
  for (let i = 0; i < playerCount(state) && isDead(state, p); i++) p = (p + playerCount(state) - 1) % playerCount(state);
  return p;
}

/** Кто заказывает первым — тот же сосед раздающего по часовой. */
export function firstBidder(state: GameState): number {
  return firstPlayer(state);
}

/** Начался новый ход: сбрасываем счётчик просрочек. Время ставит тот, кто ведёт партию. */
function newTurn(state: GameState, player: number): void {
  state.turn = player;
  state.strikes = 0;
  state.turnStartedAt = 0;
}

function startRound(state: GameState): void {
  const round = currentRound(state);
  state.dealt = false;
  state.hands = Array.from({ length: playerCount(state) }, () => []);
  state.trump = null;
  state.trumpCard = null;
  state.bids = Array.from({ length: playerCount(state) }, () => null);
  state.taken = Array.from({ length: playerCount(state) }, () => 0);
  state.trick = [];
  state.trickWinner = null;
  state.seen = [];
  state.penalties = Array.from({ length: playerCount(state) }, () => 0);
  state.autoPlay = Array.from({ length: playerCount(state) }, () => false);
  startRoundItems(state); // эффекты прошлого раунда снимаются, отложенные (повязка, пресс) вступают в силу
  // В «Тёмной» сначала заказ, потом раздача.
  state.phase = bidsBeforeDeal(round.mode) ? 'bidding' : 'deal';
  newTurn(state, state.phase === 'bidding' ? firstBidder(state) : firstPlayer(state));
  releaseWaiting(state);
}

/** Раздача: колода тасуется, карты раздаются по одной по часовой стрелке. */
export function dealCards(state: GameState): void {
  if (state.phase !== 'deal') throw new Error('Сейчас нельзя раздавать');
  const round = currentRound(state);

  const deck = shuffle(createDeck(), state.rng);

  const result = deal(deck, playerCount(state), round.cards, state.dealer);
  state.hands = result.hands;
  state.dealt = true;
  dealtItems(state); // снимок первоначальных рук и рецепты в них

  if (hasTrump(round.mode)) {
    // Есть остаток колоды — козырь показывает его верхняя карта,
    // иначе — последняя карта раздающего (остаётся у него в руке).
    state.trumpCard = result.rest.length > 0 ? result.rest[0] : result.dealerLastCard;
    // Если козырь показала семёрка пик (джокер) — раунд играется без козыря.
    state.trump = isJoker(state.trumpCard) ? null : state.trumpCard.suit;
  }

  const needBids = hasBidding(round.mode) && state.bids.some((b, p) => b === null && !isDead(state, p));
  state.phase = needBids ? 'bidding' : 'playing';
  newTurn(state, needBids ? firstBidder(state) : firstPlayer(state));
  releaseWaiting(state); // предметы, которые ждали карт или козыря
}

/** Почему заказ запрещён: 'sum' — сумма заказов сравнялась бы с числом взяток, 'pass' — третий пас подряд. */
export type BidBan = 'sum' | 'pass';

/**
 * Запрещён ли такой заказ игроку (null — разрешён).
 *  - Последний заказывающий не может довести сумму заказов до числа взяток:
 *    кто-то обязательно недоберёт или переберёт.
 *  - Нельзя заказывать пас (0) слишком много раундов подряд.
 */
export function bidBan(state: GameState, player: number, bid: number): BidBan | null {
  const { settings } = state;
  const cards = currentRound(state).cards;
  const sumBanned = (value: number) => {
    // Ограничен последний заказывающий — раздающий.
    if (!settings.forbidSumEqualsCards || player !== lastBidder(state)) return false;
    const sum = state.bids.reduce<number>((s, b, i) => s + (i === player ? 0 : (b ?? 0)), 0);
    return sum + value === cards;
  };
  if (sumBanned(bid)) return 'sum';
  if (bid === 0 && settings.maxPassesInRow > 0 && state.passStreak[player] >= settings.maxPassesInRow) {
    // Если кроме паса заказать нечего (например, одна карта и запрет суммы), пас всё же разрешён.
    const hasOther = Array.from({ length: cards }, (_, i) => i + 1).some((value) => !sumBanned(value));
    if (hasOther) return 'pass';
  }
  return null;
}

/** Какие заказы сейчас разрешены игроку. */
export function allowedBids(state: GameState, player: number): number[] {
  const cards = currentRound(state).cards;
  const all = Array.from({ length: cards + 1 }, (_, i) => i);
  return all.filter((bid) => bidBan(state, player, bid) === null);
}

export function placeBid(state: GameState, player: number, bid: number): void {
  if (state.phase !== 'bidding') throw new Error('Сейчас не время заказа');
  if (player !== state.turn) throw new Error('Заказывает другой игрок');
  if (!allowedBids(state, player).includes(bid)) throw new Error(`Заказ ${bid} недопустим`);

  state.bids[player] = bid;
  state.passStreak[player] = bid === 0 ? state.passStreak[player] + 1 : 0;
  afterBid(state, player);
}

/** Заказ сделан (или заказывать стало некому): дальше — следующий живой без заказа, а если таких нет — игра. */
function afterBid(state: GameState, player: number): void {
  if (state.bids.every((b, p) => b !== null || isDead(state, p))) {
    state.phase = state.dealt ? 'playing' : 'deal';
    newTurn(state, firstPlayer(state));
    releaseWaiting(state); // виски и сигара, применённые до заказов
  } else {
    let turn = nextAlive(state, player);
    while (state.bids[turn] !== null) turn = nextAlive(state, turn);
    newTurn(state, turn);
  }
}

/** Взятка сыграна: решаем, чья она. */
function endTrick(state: GameState): void {
  // Одинокая «слабая» 7♠ никого не бьёт — взятку берёт тот, кто её положил.
  const winner = trickWinner(state.trick, state.trump);
  state.trickWinner = winner >= 0 ? winner : state.trick[0].player;
  state.phase = 'trickEnd';
  state.strikes = 0;
}

/** Предмет убрал игрока или его карту (пистолет, конверт): если ходить должен был он — ход идёт дальше. */
export function moveOn(state: GameState): void {
  const { turn } = state;
  if (state.phase === 'deal') state.turn = firstPlayer(state);
  else if (state.phase === 'bidding') {
    if (isDead(state, turn)) afterBid(state, turn);
  } else if (state.phase === 'playing' && (isDead(state, turn) || state.hands[turn].length === 0)) {
    const player = nextToPlay(state, turn);
    if (player !== null) newTurn(state, player);
    else if (state.trick.length > 0) endTrick(state);
    else finishRound(state);
  }
}

/** Карты, которыми игрок может пойти прямо сейчас. */
export function legalCardsFor(state: GameState, player: number): Card[] {
  return legalCards({
    hand: state.hands[player],
    plays: state.trick,
    trump: state.trump,
    settings: state.settings,
  });
}

/** Что можно потребовать у остальных, кладя джокер прямо сейчас (только на заходе). */
export function jokerDemandsFor(state: GameState): JokerDemand[] {
  return jokerDemands(state.trick, state.trump, state.settings);
}

/** Игрок кладёт карту. Для джокера нужно передать выбранный режим. */
export function playCard(
  state: GameState,
  player: number,
  card: Card,
  joker?: JokerChoice,
): void {
  if (state.phase !== 'playing') throw new Error('Сейчас нельзя ходить');
  if (player !== state.turn) throw new Error('Ходит другой игрок');
  if (!legalCardsFor(state, player).some((c) => sameCard(c, card))) {
    throw new Error('Этой картой сейчас ходить нельзя');
  }

  // В партию попадают только масть и ранг: лишние поля (например, из сообщения браузера) отбрасываются.
  const play: Play = { player, card: { suit: card.suit, rank: card.rank } };
  if (isJoker(card)) {
    const choice = joker ?? { mode: isPressed(state, player) ? 'low' : 'high' };
    if (choice.mode !== 'high' && choice.mode !== 'low') throw new Error('Неизвестный режим джокера');
    // Карточный пресс: в этом раунде игрок не может сыграть 7♠ как «самую сильную».
    if (choice.mode === 'high' && isPressed(state, player)) throw new Error('item.pressed');
    play.joker = { mode: choice.mode };
    // Масть для эффекта — только на заходе (при ответе масть эффекта — масть первой карты).
    if (state.trick.length === 0 && choice.show && SUITS.includes(choice.show)) play.joker.show = choice.show;
    if (choice.demand) {
      if (!jokerDemandsFor(state).includes(choice.demand)) {
        throw new Error('Требовать карту можно, только заходя с джокера');
      }
      play.joker.demand = choice.demand;
      if (choice.demand === 'suit') {
        if (!choice.suit || !SUITS.includes(choice.suit)) throw new Error('Для этого требования нужно назвать масть');
        play.joker.suit = choice.suit;
      }
    }
  }

  const hand = state.hands[player];
  const index = hand.findIndex((c) => sameCard(c, card));
  if (index < 0) throw new Error('Такой карты нет на руке');
  hand.splice(index, 1);
  state.trick.push(play);

  const following = nextToPlay(state, player);
  if (following === null) endTrick(state);
  else newTurn(state, following);
}

/**
 * Ход вслепую (повязка в «Минусах» и «Плюсах»): игрок называет только место карты в своей закрытой руке.
 * Вытянул 7♠ — она играется как выгоднее: в «Плюсах» самая сильная, в «Минусах» самая слабая.
 */
export function playBlind(state: GameState, player: number, slot: number): void {
  if (state.phase !== 'playing') throw new Error('Сейчас нельзя ходить');
  if (player !== state.turn) throw new Error('Ходит другой игрок');
  if (!isBlindPlay(state, player)) throw new Error('Игрок видит свои карты');
  if (!Number.isInteger(slot) || !blindSlots(state, player)[slot]) throw new Error('Этой картой сейчас ходить нельзя');
  const mode = currentRound(state).mode === 'plus' && !isPressed(state, player) ? 'high' : 'low';
  playCard(state, player, blindHand(state, player)[slot], { mode });
}

/** Забрать сыгранную взятку: победитель получает её и заходит следующим. */
export function finishTrick(state: GameState): void {
  if (state.phase !== 'trickEnd' || state.trickWinner === null) {
    throw new Error('Взятка ещё не сыграна');
  }
  const winner = state.trickWinner;
  if (!Number.isInteger(winner) || winner < 0 || winner >= playerCount(state)) throw new Error('Неизвестный победитель взятки');
  // Сигара в «Плюсах» могла уже прибавить взятку: больше, чем карт в раунде, их всё равно не бывает.
  state.taken[winner] = Math.min(state.taken[winner] + 1, Math.max(currentRound(state).cards, state.taken[winner]));
  state.seen.push(...state.trick.map((play) => play.card));
  state.trick = [];
  state.trickWinner = null;

  // Заходит победитель; карт у него больше нет (убрал одну в конверт) — следующий, у кого они есть.
  const lead = state.hands[winner].length > 0 ? winner : nextToPlay(state, winner);
  if (lead !== null) {
    newTurn(state, lead);
    state.phase = 'playing';
  } else {
    finishRound(state);
  }
}

function finishRound(state: GameState): void {
  const round = currentRound(state);
  const previous = state.sheet[state.sheet.length - 1];
  const cells: SheetCell[] = [];
  for (let player = 0; player < playerCount(state); player++) {
    const bid = hasBidding(round.mode) ? state.bids[player] : null;
    // Убитый в этом раунде не играл: ни очков, ни минуса.
    const dead = isDead(state, player);
    const score = dead ? { points: 0, star: false } : scoreRound(round.mode, bid, state.taken[player], state.settings);
    const penalty = state.penalties[player] ?? 0;
    const points = score.points + penalty;
    cells.push({
      bid,
      tricks: state.taken[player],
      points,
      star: score.star,
      penalty,
      total: (previous ? previous.cells[player].total : 0) + points,
      ...(dead ? { dead } : {}),
    });
  }
  state.sheet.push({ round, trump: state.trump, dealer: state.dealer, cells });
  state.phase = 'roundEnd';
  awardRoundItems(state); // награды за рецепт + выполненный заказ
}

/** Что случилось при просрочке хода: штраф или игрок выбыл из раунда. */
export type TimeoutResult = 'penalty' | 'kicked';

/**
 * Текущий игрок просрочил ход (прошло settings.turnSeconds без действия).
 * Каждая просрочка — штраф; после settings.maxTimeouts подряд игрок выбывает из раунда:
 * до конца раунда за него ходит бот.
 */
export function timeoutStrike(state: GameState): TimeoutResult {
  if (state.phase !== 'bidding' && state.phase !== 'playing') throw new Error('Сейчас никто не ходит');
  const player = state.turn;
  state.penalties[player] -= state.settings.timeoutPenalty;
  state.strikes++;
  if (state.strikes >= state.settings.maxTimeouts) {
    state.autoPlay[player] = true;
    return 'kicked';
  }
  return 'penalty';
}

/** Перейти к следующему раунду (или закончить партию). */
export function nextRound(state: GameState): void {
  if (state.phase !== 'roundEnd') throw new Error('Раунд ещё не закончен');
  if (state.roundIndex + 1 >= state.rounds.length) {
    state.phase = 'gameOver';
    return;
  }
  state.roundIndex++;
  state.dealer = next(state, state.dealer);
  startRound(state);
}

/** Текущие суммы очков игроков. */
export function totals(state: GameState): number[] {
  const last = state.sheet[state.sheet.length - 1];
  return last
    ? last.cells.map((c) => c.total)
    : Array.from({ length: playerCount(state) }, () => 0);
}

/** Победители — все, у кого максимум очков (при равенстве победу делят). */
export function winners(scores: number[]): number[] {
  // Только настоящие числа: «не число» в сумме не должно оставить партию без победителя.
  const valid = scores.filter((s) => Number.isFinite(s));
  if (valid.length === 0) return [];
  const best = Math.max(...valid);
  return scores.map((s, i) => (s === best ? i : -1)).filter((i) => i >= 0);
}
