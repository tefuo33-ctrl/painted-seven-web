// Предметы (docs/gameplay/ITEM_CATALOG.md): определения, проверка применения и эффекты.
// Чистые функции над GameState — их вызывает тот, кто ведёт партию (сервер или браузер в игре с ботами).
// Скрытая информация (свои карты под повязкой, скрытый конвертом заказ, личные результаты) режется
// в viewFor (src/net/protocol.ts) — здесь только сами данные.

import { type Card, isJoker } from './cards';
import { type GameState, currentRound, playerCount } from './game';
import { bidsBeforeDeal, hasBidding } from './rounds';
import { type Rng, randomInt } from './deck';
import { type RecipeHit, findRecipes } from './recipes';
import { bidFulfilled } from './scoring';

export const ITEM_IDS = [
  'ITEM_BLINDFOLD',
  'ITEM_ENVELOPE',
  'ITEM_WHISKEY',
  'ITEM_CIGAR',
  'ITEM_MONOCLE',
  'ITEM_CHESS_KNIGHT',
  'ITEM_PINK_GLASSES',
  'ITEM_CARD_PRESS',
] as const;
export type ItemId = (typeof ITEM_IDS)[number];

/**
 * ВРЕМЕННАЯ НАСТРОЙКА (Тим, 21.12.2026, вместимость не утверждена): сколько предметов может лежать
 * у игрока одновременно. Меняется здесь — интерфейс показывает по ячейке на предмет.
 */
export const ITEM_INVENTORY_CAPACITY = 2;
/** Старое имя той же настройки. */
export const MAX_ITEMS = ITEM_INVENTORY_CAPACITY;

/** Предметы, которые применяются на противника. */
const TARGETED: ReadonlySet<ItemId> = new Set(['ITEM_BLINDFOLD', 'ITEM_WHISKEY', 'ITEM_MONOCLE', 'ITEM_CARD_PRESS']);

export function needsTarget(item: ItemId): boolean {
  return TARGETED.has(item);
}

/** Просьба применить предмет. `option` — направление сигары: +1 или −1. */
export interface ItemRequest {
  item: ItemId;
  target?: number;
  option?: 1 | -1;
}

/** Личный результат предмета — видит только применивший (`player`). */
export type ItemReveal =
  | { player: number; item: 'ITEM_MONOCLE'; target: number; card: Card }
  | { player: number; item: 'ITEM_CHESS_KNIGHT'; owner: number | null }
  | { player: number; item: 'ITEM_PINK_GLASSES'; counts: (number | null)[]; most: number[] };

/** Событие предмета (публичное: кто, что, на кого) — по нему играются анимации у всех. */
export interface ItemEvent {
  seq: number;
  /**
   * ITEM_AWARDED — игрок получил предмет (в конце раунда или забрал награду, отдав свой);
   * ITEM_OFFERED — награда есть, но запас полон: игрок решает (публично — только факт);
   * ITEM_REFUSED — отказался от награды (или не решил до следующего раунда).
   */
  type: 'ITEM_USE_STARTED' | 'ITEM_EFFECT_APPLIED' | 'ITEM_EFFECT_EXPIRED' | 'ITEM_AWARDED' | 'ITEM_OFFERED' | 'ITEM_REFUSED';
  player: number;
  item: ItemId;
  target?: number;
}

export interface ItemsState {
  /** Что есть у каждого игрока (пока только выдача для разработки). */
  inventory: ItemId[][];
  /** Применял ли игрок предмет в этом раунде (не больше одного за раунд). */
  used: boolean[];
  /** Повязка и пресс, применённые в этом раунде, — подействуют в следующем. */
  pendingBlindfold: boolean[];
  pendingPress: boolean[];
  /** Действуют в этом раунде. */
  blindfold: boolean[];
  press: boolean[];
  /** Заказ скрыт конвертом до первой карты раунда. */
  envelope: boolean[];
  /** Личные результаты этого раунда. */
  reveals: ItemReveal[];
  /** События этого раунда. */
  log: ItemEvent[];
  seq: number;
  /** Только в состоянии для игрока (viewFor): разрешённые ему сейчас заказы, посчитанные по полному состоянию. */
  allowedBids?: number[];
  /**
   * Снимок первоначальных рук этого раунда (сразу после раздачи; дальше не меняется). Личное: в viewFor
   * не уходит вовсе.
   */
  initialHands?: Card[][];
  /** Рецепты в первоначальной руке каждого игрока. В viewFor — только свои и не под повязкой до заказа. */
  combos?: RecipeHit[][];
  /** Награда ждёт решения (запас полон): какой предмет. В viewFor — только своя. */
  offers?: (ItemId | null)[];
  /** Вторая награда того же раунда: спросим о ней после ответа на первую. В viewFor не уходит. */
  nextOffers?: (ItemId | null)[];
  /**
   * Свой генератор предметов (награды, монокль) — отдельно от тасовки: применение предметов не сдвигает
   * раздачи. На сервере — криптографический источник. В viewFor не уходит.
   */
  rng?: Rng;
}

/** Предметы в этой партии включены (настройка «Предметы»; у старых сохранений поля нет — включены). */
export function itemsEnabled(state: GameState): boolean {
  return state.settings.items !== false;
}

function filled<T>(state: GameState, value: T): T[] {
  return Array.from({ length: playerCount(state) }, () => value);
}

/** Предметы партии (создаются при первом обращении: у старых сохранений их нет). */
export function itemsOf(state: GameState): ItemsState {
  if (!state.items) {
    state.items = {
      inventory: Array.from({ length: playerCount(state) }, () => []),
      used: filled(state, false),
      pendingBlindfold: filled(state, false),
      pendingPress: filled(state, false),
      blindfold: filled(state, false),
      press: filled(state, false),
      envelope: filled(state, false),
      reveals: [],
      log: [],
      seq: 0,
    };
  }
  const items = state.items;
  // Поля получения предметов (у старых сохранений их нет).
  items.initialHands ??= [];
  items.combos ??= [];
  items.offers ??= filled(state, null);
  items.nextOffers ??= filled(state, null);
  items.rng ??= {
    // Своё зерно из зерна партии (тасовку не трогает: число не берётся из её генератора).
    seed: (state.rng.seed ^ 0x5f3759df) | 0,
    ...(state.rng.source ? { source: state.rng.source } : {}),
  };
  return items;
}

/** Выдать предмет (только для разработки и тестов: получения предметов в игре пока нет). */
export function giveItem(state: GameState, player: number, item: ItemId): void {
  if (!ITEM_IDS.includes(item)) throw new Error('item.unknown');
  if (!Number.isInteger(player) || player < 0 || player >= playerCount(state)) throw new Error('item.badPlayer');
  const inventory = itemsOf(state).inventory[player];
  if (inventory.length >= ITEM_INVENTORY_CAPACITY) throw new Error('item.inventoryFull');
  inventory.push(item);
}

/** Повязка действует на игрока сейчас: он ещё не заказал, свои карты ему не показываются. */
export function isBlindfolded(state: GameState, player: number): boolean {
  return !!state.items?.blindfold[player] && state.phase === 'bidding' && state.dealt && state.bids[player] === null;
}

/** Пресс: игрок в этом раунде не может сыграть 7♠ как «самую сильную». */
export function isPressed(state: GameState, player: number): boolean {
  return !!state.items?.press[player];
}

/** Заказ игрока сейчас скрыт конвертом (до первой карты раунда). */
export function isBidHidden(state: GameState, player: number): boolean {
  return !!state.items?.envelope[player] && beforeFirstCard(state);
}

/** Ещё не сыграно ни одной карты в этом раунде. */
function beforeFirstCard(state: GameState): boolean {
  return state.seen.length === 0 && state.trick.length === 0;
}

/** На сколько самое большее могут отличаться заказы, чтобы за виски их можно было поменять (решение Тима). */
export const WHISKEY_MAX_GAP = 3;

/**
 * Когда можно обменяться заказами за виски: с момента, как все заказали, и пока у кого-то есть карты —
 * хоть посреди взятки. Последняя взятка собрана — раунд решён, меняться поздно.
 */
function whileRoundUndecided(state: GameState): boolean {
  return (state.phase === 'playing' || state.phase === 'trickEnd') && hasBidding(currentRound(state).mode) && state.hands.some((hand) => hand.length > 0);
}

/** Окно «после заказов, до первой карты»: тут работает сигара. */
function afterBidsBeforePlay(state: GameState): boolean {
  return state.phase === 'playing' && hasBidding(currentRound(state).mode) && beforeFirstCard(state);
}

function event(state: GameState, type: ItemEvent['type'], player: number, item: ItemId, target?: number): void {
  const items = itemsOf(state);
  items.log.push({ seq: ++items.seq, type, player, item, ...(target === undefined ? {} : { target }) });
}

/**
 * Почему предмет сейчас нельзя применить (ключ перевода) или null — можно.
 * Те же проверки делает сервер перед применением, а интерфейс — чтобы не показывать недоступное.
 */
export function itemBlock(state: GameState, player: number, request: ItemRequest): string | null {
  const { item } = request;
  if (!ITEM_IDS.includes(item)) return 'item.unknown';
  if (!itemsEnabled(state)) return 'item.disabled';
  const items = state.items;
  if (!items || !items.inventory[player]?.includes(item)) return 'item.notOwned';
  if (state.phase === 'gameOver') return 'item.notNow';
  if (items.used[player]) return 'item.onePerRound';
  const target = request.target;
  if (needsTarget(item)) {
    if (target === undefined || !Number.isInteger(target) || target < 0 || target >= playerCount(state) || target === player) return 'item.badTarget';
  }
  const dealt = state.dealt && (state.phase === 'bidding' || state.phase === 'playing' || state.phase === 'trickEnd');
  switch (item) {
    case 'ITEM_BLINDFOLD':
      return items.pendingBlindfold[target!] ? 'item.already' : null;
    case 'ITEM_CARD_PRESS':
      return items.pendingPress[target!] ? 'item.already' : null;
    case 'ITEM_ENVELOPE':
      if (!hasBidding(currentRound(state).mode)) return 'item.noBidding';
      if (state.phase !== 'bidding' && !afterBidsBeforePlay(state)) return 'item.notNow';
      return items.envelope[player] ? 'item.already' : null;
    case 'ITEM_WHISKEY':
      if (!whileRoundUndecided(state)) return 'item.notNow';
      if (state.bids[player] === null || state.bids[target!] === null) return 'item.notNow';
      // Обмен раскрыл бы скрытый конвертом заказ — в таком сочетании виски недоступен.
      // С первой картой раунда конверты раскрываются — и обмен снова возможен.
      if (isBidHidden(state, player) || isBidHidden(state, target!)) return 'item.envelopeBlocks';
      // Слишком разные заказы не меняем: иначе с заказом 9 можно было просто подставить соперника с заказом 1.
      if (Math.abs(state.bids[player]! - state.bids[target!]!) > WHISKEY_MAX_GAP) return 'item.bidsTooFar';
      return null;
    case 'ITEM_CIGAR': {
      if (!afterBidsBeforePlay(state)) return 'item.notNow';
      const bid = state.bids[player];
      if (bid === null || (request.option !== 1 && request.option !== -1)) return 'item.badOption';
      const value = bid + request.option;
      return value < 0 || value > currentRound(state).cards ? 'item.outOfRange' : null;
    }
    case 'ITEM_MONOCLE':
      if (!dealt) return 'item.notNow';
      return state.hands[target!].length === 0 ? 'item.emptyHand' : null;
    case 'ITEM_CHESS_KNIGHT':
      return dealt ? null : 'item.notNow';
    case 'ITEM_PINK_GLASSES':
      if (!dealt) return 'item.notNow';
      return state.trump === null ? 'item.noTrump' : null;
  }
}

/** Применить предмет. Ошибка (ключ перевода) — если нельзя; тогда состояние не меняется. */
export function useItem(state: GameState, player: number, request: ItemRequest): void {
  const block = itemBlock(state, player, request);
  if (block) throw new Error(block);
  const items = itemsOf(state);
  const { item, target } = request;
  items.inventory[player].splice(items.inventory[player].indexOf(item), 1);
  items.used[player] = true;
  event(state, 'ITEM_USE_STARTED', player, item, target);
  switch (item) {
    case 'ITEM_BLINDFOLD':
      items.pendingBlindfold[target!] = true;
      break;
    case 'ITEM_CARD_PRESS':
      items.pendingPress[target!] = true;
      break;
    case 'ITEM_ENVELOPE':
      items.envelope[player] = true;
      break;
    case 'ITEM_WHISKEY': {
      // Обмен — одной операцией: оба заказа меняются одновременно.
      const mine = state.bids[player];
      state.bids[player] = state.bids[target!];
      state.bids[target!] = mine;
      break;
    }
    case 'ITEM_CIGAR':
      state.bids[player] = state.bids[player]! + request.option!;
      break;
    case 'ITEM_MONOCLE': {
      const hand = state.hands[target!];
      // Случайная карта — из генератора предметов, не из тасовки: дальнейшие раздачи не сдвигаются.
      const card = hand[randomInt(items.rng!, 0, hand.length - 1)];
      items.reveals.push({ player, item, target: target!, card: { ...card } });
      break;
    }
    case 'ITEM_CHESS_KNIGHT': {
      const owner = state.hands.findIndex((hand) => hand.some(isJoker));
      items.reveals.push({ player, item, owner: owner >= 0 ? owner : null });
      break;
    }
    case 'ITEM_PINK_GLASSES': {
      // Козыри у противников; семёрка пик — не козырь для очков (даже если козырь пики).
      const counts = state.hands.map((hand, p) => (p === player ? null : hand.filter((c) => c.suit === state.trump && !isJoker(c)).length));
      const best = Math.max(...counts.map((c) => c ?? -1));
      const most = counts.flatMap((c, p) => (c !== null && c === best ? [p] : []));
      items.reveals.push({ player, item, counts, most });
      break;
    }
  }
  event(state, 'ITEM_EFFECT_APPLIED', player, item, target);
}

/**
 * Начало раунда: прошлый раунд закончился — его эффекты снимаются, отложенные вступают в силу.
 * Повязка ждёт раунда, где заказывают после раздачи (в «Минусах», «Плюсах» и «Тёмной» — переносится).
 * Пресс — в следующем раунде, каким бы он ни был.
 */
export function startRoundItems(state: GameState): void {
  if (!state.items) return;
  const items = state.items;
  const mode = currentRound(state).mode;
  const blindRound = hasBidding(mode) && !bidsBeforeDeal(mode);
  for (let p = 0; p < playerCount(state); p++) {
    if (items.blindfold[p]) event(state, 'ITEM_EFFECT_EXPIRED', p, 'ITEM_BLINDFOLD');
    if (items.press[p]) event(state, 'ITEM_EFFECT_EXPIRED', p, 'ITEM_CARD_PRESS');
    items.blindfold[p] = blindRound && items.pendingBlindfold[p];
    if (blindRound) items.pendingBlindfold[p] = false;
    items.press[p] = items.pendingPress[p];
    items.pendingPress[p] = false;
    items.envelope[p] = false;
    items.used[p] = false;
  }
  // Награда прошлого раунда, о которой игрок не успел решить, — отказ (предметы у него остаются).
  items.offers = filled(state, null);
  items.nextOffers = filled(state, null);
  items.initialHands = [];
  items.combos = [];
  items.reveals = [];
  items.log = [];
}

/**
 * Сразу после раздачи: снимок первоначальных рук и рецепты в них. Боты — та же проверка, что у людей.
 * Комбинация сама по себе ничего не даёт: награда — в конце раунда, если заказ выполнен.
 */
export function dealtItems(state: GameState): void {
  if (!itemsEnabled(state)) return;
  const items = itemsOf(state);
  items.initialHands = state.hands.map((hand) => hand.map((card) => ({ ...card })));
  // В «Минусах» и «Плюсах» заказа нет — награды не бывает, и подсвечивать нечего.
  items.combos = hasBidding(currentRound(state).mode) ? items.initialHands.map((hand) => findRecipes(hand)) : state.hands.map(() => []);
}

/** Сколько предметов даёт выполненный заказ (решение Тима, 22.12.2026): 1–2 комбинации — один, 3 и больше — два. */
export function rewardCount(combos: number): number {
  return combos >= 3 ? 2 : combos >= 1 ? 1 : 0;
}

/**
 * Конец раунда (таблица уже посчитана): у кого в первоначальной руке был рецепт и кто выполнил заказ —
 * получает случайные предметы (сколько — rewardCount). Заказ берётся из таблицы раунда: это заказ после виски и сигары,
 * и «выполнен» решает то же правило, что и очки (bidFulfilled). Режимы без заказа наград не дают.
 * Запас полон — награда ждёт решения игрока (respondOffer), вторая — после первой; имеющиеся предметы
 * сами не выбрасываются.
 */
export function awardRoundItems(state: GameState): void {
  if (!itemsEnabled(state) || !hasBidding(currentRound(state).mode)) return;
  // Только в конце раунда и только по строке таблицы этого раунда — и только один раз за раунд.
  if (state.phase !== 'roundEnd' || state.sheet.length !== state.roundIndex + 1) return;
  const items = itemsOf(state);
  if (items.log.some((e) => e.type === 'ITEM_AWARDED' || e.type === 'ITEM_OFFERED')) return;
  const row = state.sheet[state.sheet.length - 1];
  if (!row) return;
  for (let p = 0; p < playerCount(state); p++) {
    const hand = items.initialHands?.[p];
    const rewards = hand ? rewardCount(findRecipes(hand).length) : 0;
    if (rewards === 0) continue;
    const cell = row.cells[p];
    if (cell.bid === null || !bidFulfilled(cell.bid, cell.tricks)) continue;
    for (let n = 0; n < rewards; n++) {
      const item = ITEM_IDS[randomInt(items.rng!, 0, ITEM_IDS.length - 1)];
      if (items.inventory[p].length < ITEM_INVENTORY_CAPACITY) {
        items.inventory[p].push(item);
        event(state, 'ITEM_AWARDED', p, item);
      } else {
        if (items.offers![p] === null) items.offers![p] = item;
        else items.nextOffers![p] = item;
        event(state, 'ITEM_OFFERED', p, item);
      }
    }
  }
}

/**
 * Ответ на награду при полном запасе: `discard` — какой свой предмет отдать за новый; null — отказаться.
 * Ошибка (ключ перевода), если награды нет или такого предмета у игрока нет.
 */
export function respondOffer(state: GameState, player: number, discard: ItemId | null): void {
  const items = state.items;
  const offer = items?.offers?.[player] ?? null;
  if (!items || offer === null) throw new Error('item.noOffer');
  const next = items.nextOffers?.[player] ?? null;
  if (discard === null) {
    items.offers![player] = next;
    if (items.nextOffers) items.nextOffers[player] = null;
    event(state, 'ITEM_REFUSED', player, offer);
    return;
  }
  const index = items.inventory[player].indexOf(discard);
  if (index < 0) throw new Error('item.notOwned');
  items.inventory[player].splice(index, 1);
  items.inventory[player].push(offer);
  items.offers![player] = next;
  if (items.nextOffers) items.nextOffers[player] = null;
  event(state, 'ITEM_AWARDED', player, offer);
}
