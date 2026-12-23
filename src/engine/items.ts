// Предметы (docs/gameplay/ITEM_CATALOG.md): определения, проверка применения и эффекты.
// Чистые функции над GameState — их вызывает тот, кто ведёт партию (сервер или браузер в игре с ботами).
// Скрытая информация (свои карты под повязкой, скрытый конвертом заказ, личные результаты) режется
// в viewFor (src/net/protocol.ts) — здесь только сами данные.

import { type Card, createDeck, isJoker, sameCard } from './cards';
import { type GameState, currentRound, isDead, legalCardsFor, moveOn, playerCount } from './game';
import { bidsBeforeDeal, hasBidding, hasTrump } from './rounds';
import { type Rng, randomInt, shuffle } from './deck';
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
  'ITEM_PISTOL',
] as const;
export type ItemId = (typeof ITEM_IDS)[number];

/**
 * Сколько предметов может лежать у игрока одновременно (решение Тима, 22.12.2026): три — на столе у каждого три кружка
 * (ITEM_SLOTS в src/three/table.ts, SLOTS в poker_table_v2.py). Меняется здесь — интерфейс показывает по ячейке на предмет.
 */
export const ITEM_INVENTORY_CAPACITY = 3;
/** Старое имя той же настройки. */
export const MAX_ITEMS = ITEM_INVENTORY_CAPACITY;

/** Предметы, которые применяются на противника. */
const TARGETED: ReadonlySet<ItemId> = new Set(['ITEM_BLINDFOLD', 'ITEM_WHISKEY', 'ITEM_MONOCLE', 'ITEM_CARD_PRESS', 'ITEM_PISTOL']);

export function needsTarget(item: ItemId): boolean {
  return TARGETED.has(item);
}

/** Просьба применить предмет. `option` — направление сигары: +1 или −1. */
export interface ItemRequest {
  item: ItemId;
  target?: number;
  option?: 1 | -1;
  /** Конверт в «Минусах» и «Плюсах»: какую карту в него убрать. */
  card?: Card;
}

/** Применённый предмет, который ждёт, когда ему будет на что действовать (см. itemWaits). */
export interface WaitingItem extends ItemRequest {
  player: number;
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
  /**
   * Больше ничего не значит, всегда false: предметы можно применять подряд, сколько есть (решение Тима, 22.12.2026).
   * Поле осталось для открытых у игроков страниц прошлой версии — они его читают.
   */
  used: boolean[];
  /** Повязка и пресс, применённые в этом раунде, — подействуют в следующем. */
  pendingBlindfold: boolean[];
  pendingPress: boolean[];
  /** Действуют в этом раунде. */
  blindfold: boolean[];
  press: boolean[];
  /** Заказ скрыт конвертом до конца раунда. */
  envelope: boolean[];
  /** Застрелены: до конца раунда не заказывают и не ходят (у старых сохранений поля нет). Видят все. */
  dead?: boolean[];
  /** Применены, но ещё не сработали (у старых сохранений поля нет). Кто и какой предмет — видят все. */
  waiting?: WaitingItem[];
  /** «Минуса» и «Плюса» вслепую: число, которым перемешаны закрытые руки. В viewFor не уходит. */
  blindSeed?: number;
  /** Только в состоянии для игрока (viewFor): какими из его закрытых карт можно пойти сейчас (по месту в руке). */
  blindSlots?: boolean[];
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

/**
 * Повязка действует на игрока сейчас, свои карты ему не показываются: в раунде с заказом — пока он не заказал,
 * в «Минусах» и «Плюсах» — весь раунд (isBlindPlay).
 */
export function isBlindfolded(state: GameState, player: number): boolean {
  if (isBlindPlay(state, player)) return true;
  return !!state.items?.blindfold[player] && state.phase === 'bidding' && state.dealt && state.bids[player] === null;
}

/**
 * Игра вслепую (решение Тима, 22.12.2026): в «Минусах» и «Плюсах» заказа нет, поэтому повязка закрывает карты на весь
 * раунд. Они перемешаны и лежат рубашкой вверх; в свой ход светятся те, которыми можно пойти, и игрок выбирает наугад.
 */
export function isBlindPlay(state: GameState, player: number): boolean {
  return !!state.items?.blindfold[player] && !hasBidding(currentRound(state).mode) && state.dealt && (state.phase === 'playing' || state.phase === 'trickEnd');
}

/** Закрытая рука в том порядке, в каком она лежит перед игроком: перемешана заново к каждой взятке. */
export function blindHand(state: GameState, player: number): Card[] {
  const trick = Math.floor(state.seen.length / playerCount(state));
  const mixed = shuffle(createDeck(), { seed: ((state.items?.blindSeed ?? 0) ^ Math.imul(trick * 4 + player + 1, 0x9e3779b1)) | 0 });
  const place = (card: Card) => mixed.findIndex((c) => sameCard(c, card));
  return state.hands[player].slice().sort((a, b) => place(a) - place(b));
}

/** Какими из закрытых карт игрок может пойти прямо сейчас — по местам в руке. Не его ход — ни одной. */
export function blindSlots(state: GameState, player: number): boolean[] {
  if (state.items?.blindSlots) return state.items.blindSlots; // состояние от сервера: своих карт у меня нет
  const hand = blindHand(state, player);
  if (state.phase !== 'playing' || state.turn !== player) return hand.map(() => false);
  const legal = legalCardsFor(state, player);
  return hand.map((card) => legal.some((c) => sameCard(c, card)));
}

/** Пресс: игрок в этом раунде не может сыграть 7♠ как «самую сильную». */
export function isPressed(state: GameState, player: number): boolean {
  return !!state.items?.press[player];
}

/**
 * Заказ игрока сейчас скрыт конвертом: весь раунд, пока на столе не окажется самая последняя карта (решение Тима).
 * Размер рук знают все, поэтому и сервер, и каждый игрок считают это одинаково.
 */
export function isBidHidden(state: GameState, player: number): boolean {
  if (!state.items?.envelope[player] || !hasBidding(currentRound(state).mode) || state.phase === 'roundEnd' || state.phase === 'gameOver') return false;
  return !state.dealt || state.hands.some((hand) => hand.length > 0);
}

/** Ещё не сыграно ни одной карты в этом раунде. */
function beforeFirstCard(state: GameState): boolean {
  return state.seen.length === 0 && state.trick.length === 0;
}

/** На сколько самое большее могут отличаться заказы, чтобы за виски их можно было поменять (решение Тима). */
export const WHISKEY_MAX_GAP = 3;

/** На сколько самое большее могут отличаться взятки в «Минусах» и «Плюсах», чтобы за виски ими поменяться (решение Тима). */
export const WHISKEY_MAX_TRICKS_GAP = 1;

/** Виски и сигара в «Минусах» и «Плюсах» меняют не заказ, а взятки. */
export function changesTricks(state: GameState): boolean {
  return !hasBidding(currentRound(state).mode) && state.phase !== 'roundEnd' && state.phase !== 'gameOver';
}

/** Конверт в «Минусах» и «Плюсах» забирает карту: в «Минусах» её больше нет, в «Плюсах» вместо неё — козырная пятёрка. */
export function stashesCard(state: GameState): boolean {
  return changesTricks(state);
}

/** Раунд ещё впереди или только начинается: карты не розданы или идут заказы. */
function roundAhead(state: GameState): boolean {
  return state.phase === 'deal' || state.phase === 'bidding';
}

/**
 * Предмет применяют в любой момент (решение Тима, 22.12.2026). Но бывает, что действовать ему пока не на что: заказов
 * ещё нет (или раунд без заказа), карты не розданы, нет козыря. Тогда он ждёт (ItemsState.waiting) и срабатывает сам,
 * как только сможет, — в этом раунде или в одном из следующих.
 * В «Минусах» и «Плюсах» заказов нет: там виски и сигара сразу меняют взятки и ничего не ждут.
 */
export function itemWaits(state: GameState, request: ItemRequest): boolean {
  const bidding = hasBidding(currentRound(state).mode);
  const inPlay = state.phase === 'playing' || state.phase === 'trickEnd';
  const cards = state.dealt && (inPlay || state.phase === 'bidding');
  switch (request.item) {
    case 'ITEM_WHISKEY':
    case 'ITEM_CIGAR':
      return !changesTricks(state) && !(bidding && inPlay); // все заказали — и до подсчёта очков
    case 'ITEM_PISTOL':
      // Стреляет, пока в раунде не сыграна первая карта; позже — в начале следующего раунда.
      return !(roundAhead(state) || (inPlay && beforeFirstCard(state)));
    case 'ITEM_ENVELOPE':
      if (stashesCard(state)) return false; // «Минуса» и «Плюса»: в конверт убирают карту, сразу
      return !(bidding && (roundAhead(state) || (inPlay && beforeFirstCard(state)))); // открытый всем заказ прятать поздно
    case 'ITEM_MONOCLE':
      return !cards || state.hands[request.target!].length === 0;
    case 'ITEM_CHESS_KNIGHT':
      return !cards || state.hands.every((hand) => hand.length === 0);
    case 'ITEM_PINK_GLASSES':
      return !cards || state.trump === null || state.hands.every((hand) => hand.length === 0);
    default:
      return false; // повязка и пресс всегда действуют со следующего раунда
  }
}

/** Будет ли ещё раунд, где ждущий предмет сможет сработать. */
function hasFutureFor(state: GameState, item: ItemId): boolean {
  // Повязка и пресс действуют только со следующего раунда; «Тёмную» повязка пропускает.
  if (item === 'ITEM_CARD_PRESS' || item === 'ITEM_PISTOL') return state.roundIndex + 1 < state.rounds.length;
  if (item === 'ITEM_BLINDFOLD') return state.rounds.slice(state.roundIndex + 1).some(({ mode }) => !bidsBeforeDeal(mode));
  const from = state.roundIndex + (roundAhead(state) ? 0 : 1);
  const bids = item === 'ITEM_WHISKEY' || item === 'ITEM_CIGAR' || item === 'ITEM_ENVELOPE';
  return state.rounds.slice(from).some(({ mode }) => (bids ? hasBidding(mode) : item === 'ITEM_PINK_GLASSES' ? hasTrump(mode) : true));
}

/** Почему предмет не может сработать прямо сейчас, хотя уже есть на что (заказы слишком разные, заказ за границей). */
function effectBlock(state: GameState, player: number, { item, target, option, card }: ItemRequest): string | null {
  if (isDead(state, player)) return 'item.youDead';
  if (needsTarget(item) && isDead(state, target!)) return 'item.targetDead';
  if (item === 'ITEM_ENVELOPE' && stashesCard(state)) {
    if (!state.dealt) return 'item.notDealt';
    if (state.hands[player].length === 0) return 'item.noCards';
    if (card && !state.hands[player].some((c) => sameCard(c, card))) return 'item.noCards';
    if (currentRound(state).mode === 'plus') {
      if (state.trump === null) return 'item.noTrump';
      if (state.items?.envelope[player]) return 'item.already'; // вторая такая же пятёрка в одной руке ни к чему
    }
    return null;
  }
  if (item === 'ITEM_WHISKEY' && changesTricks(state)) {
    const gap = Math.abs(state.taken[player] - state.taken[target!]);
    return gap === 0 ? 'item.sameTricks' : gap > WHISKEY_MAX_TRICKS_GAP ? 'item.tricksTooFar' : null;
  }
  if (item === 'ITEM_CIGAR' && changesTricks(state)) {
    const value = state.taken[player] + option!;
    return value < 0 || value > currentRound(state).cards ? 'item.outOfRange' : null;
  }
  if (item === 'ITEM_WHISKEY') {
    // Слишком разные заказы не меняем: иначе с заказом 9 можно было просто подставить соперника с заказом 1.
    // Чужой заказ под конвертом игроку неизвестен (null) — о разнице скажет тот, кто ведёт партию.
    const [mine, his] = [state.bids[player], state.bids[target!]];
    return mine !== null && his !== null && Math.abs(mine - his) > WHISKEY_MAX_GAP ? 'item.bidsTooFar' : null;
  }
  if (item === 'ITEM_CIGAR') {
    const value = (state.bids[player] ?? 0) + option!;
    return value < 0 || value > currentRound(state).cards ? 'item.outOfRange' : null;
  }
  return null;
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
  // Мёртвый только смотрит (в таблице между раундами он уже снова может применять предметы).
  if (state.phase !== 'roundEnd' && isDead(state, player)) return 'item.youDead';
  const target = request.target;
  if (needsTarget(item)) {
    if (target === undefined || !Number.isInteger(target) || target < 0 || target >= playerCount(state) || target === player) return 'item.badTarget';
  }
  if (needsTarget(item) && state.phase !== 'roundEnd' && isDead(state, target!)) return 'item.targetDead';
  if (item === 'ITEM_PISTOL' && items.waiting?.some((wait) => wait.item === item && wait.target === target)) return 'item.already';
  if (item === 'ITEM_CIGAR' && request.option !== 1 && request.option !== -1) return 'item.badOption';
  if (item === 'ITEM_BLINDFOLD' && items.pendingBlindfold[target!]) return 'item.already';
  if (item === 'ITEM_CARD_PRESS' && items.pendingPress[target!]) return 'item.already';
  if (item === 'ITEM_ENVELOPE' && !stashesCard(state) && !itemWaits(state, request) && items.envelope[player]) return 'item.already';
  if ((item === 'ITEM_BLINDFOLD' || item === 'ITEM_CARD_PRESS') && !hasFutureFor(state, item)) return 'item.tooLate';
  if (itemWaits(state, request)) return hasFutureFor(state, item) ? null : 'item.tooLate';
  return effectBlock(state, player, request);
}

/** Применить предмет. Ошибка (ключ перевода) — если нельзя; тогда состояние не меняется. */
export function useItem(state: GameState, player: number, request: ItemRequest): void {
  const block = itemBlock(state, player, request);
  if (block) throw new Error(block);
  const items = itemsOf(state);
  const { item, target, option } = request;
  // Свою карту в конверт выбирает игрок; под повязкой он её не видит — берётся наугад.
  if (item === 'ITEM_ENVELOPE' && stashesCard(state) && !isBlindPlay(state, player) && !request.card) throw new Error('item.chooseCard');
  items.inventory[player].splice(items.inventory[player].indexOf(item), 1);
  if (itemWaits(state, request)) {
    (items.waiting ??= []).push({ player, item, ...(needsTarget(item) ? { target } : {}), ...(item === 'ITEM_CIGAR' ? { option } : {}) });
  } else applyItem(state, player, request);
  takeOffer(state, player);
}

/** Применил предмет — место в запасе освободилось: предложенный предмет берётся сам, отдавать ничего не надо. */
function takeOffer(state: GameState, player: number): void {
  const items = itemsOf(state);
  while (items.offers?.[player] && items.inventory[player].length < ITEM_INVENTORY_CAPACITY) {
    const offer = items.offers[player]!;
    items.inventory[player].push(offer);
    items.offers[player] = items.nextOffers?.[player] ?? null;
    if (items.nextOffers) items.nextOffers[player] = null;
    event(state, 'ITEM_AWARDED', player, offer);
  }
}

/** Ждущие предметы, которым теперь есть на что действовать, срабатывают — по очереди, как их применили. */
export function releaseWaiting(state: GameState): void {
  const items = state.items;
  if (!items?.waiting?.length) return;
  const left: WaitingItem[] = [];
  // Виски, сигару и конверт, которые ждали заказов, на «Минуса» и «Плюса» не тратим: просили не об этом.
  const forBids = (item: ItemId) => (item === 'ITEM_WHISKEY' || item === 'ITEM_CIGAR' || item === 'ITEM_ENVELOPE') && changesTricks(state);
  for (const wait of items.waiting) {
    // Заказы вышли слишком разными или заказ ушёл бы за границу — предмет не пропадает, ждёт следующего раунда.
    if (forBids(wait.item) || itemWaits(state, wait) || effectBlock(state, wait.player, wait) || (wait.item === 'ITEM_ENVELOPE' && items.envelope[wait.player])) left.push(wait);
    else applyItem(state, wait.player, wait);
  }
  items.waiting = left;
}

function applyItem(state: GameState, player: number, request: ItemRequest): void {
  const items = itemsOf(state);
  const { item, target } = request;
  event(state, 'ITEM_USE_STARTED', player, item, target);
  switch (item) {
    case 'ITEM_BLINDFOLD':
      items.pendingBlindfold[target!] = true;
      break;
    case 'ITEM_CARD_PRESS':
      items.pendingPress[target!] = true;
      break;
    case 'ITEM_ENVELOPE': {
      items.envelope[player] = true;
      if (!stashesCard(state)) break;
      const hand = state.hands[player];
      const index = isBlindPlay(state, player) ? randomInt(items.rng!, 0, hand.length - 1) : hand.findIndex((c) => sameCard(c, request.card!));
      hand.splice(index, 1);
      if (currentRound(state).mode === 'plus') hand.push({ suit: state.trump!, rank: 5 });
      break;
    }
    case 'ITEM_PISTOL':
      items.dead ??= filled(state, false);
      items.dead[target!] = true;
      state.bids[target!] = null;
      break;
    case 'ITEM_WHISKEY': {
      if (changesTricks(state)) {
        [state.taken[player], state.taken[target!]] = [state.taken[target!], state.taken[player]];
        break;
      }
      // Обмен — одной операцией: оба заказа меняются одновременно.
      const mine = state.bids[player];
      state.bids[player] = state.bids[target!];
      state.bids[target!] = mine;
      break;
    }
    case 'ITEM_CIGAR':
      if (changesTricks(state)) state.taken[player] += request.option!;
      else state.bids[player] = state.bids[player]! + request.option!;
      break;
    case 'ITEM_MONOCLE': {
      // Второй монокль на того же соперника показывает другую карту (пока есть непоказанные).
      const shown = items.reveals.flatMap((r) => (r.item === 'ITEM_MONOCLE' && r.player === player && r.target === target ? [r.card] : []));
      const all = state.hands[target!];
      const fresh = all.filter((c) => !shown.some((s) => s.suit === c.suit && s.rank === c.rank));
      const hand = fresh.length > 0 ? fresh : all;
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
  // Убитый или оставшийся без карт мог быть на ходу — ход переходит дальше.
  if (item === 'ITEM_PISTOL' || item === 'ITEM_ENVELOPE') moveOn(state);
}

/**
 * Начало раунда: прошлый раунд закончился — его эффекты снимаются, отложенные вступают в силу.
 * Повязка: в раунде с заказом его делают вслепую, в «Минусах» и «Плюсах» вслепую играют весь раунд; «Тёмная» — и так
 * вслепую, поэтому там повязка переносится на следующий раунд.
 * Пресс — в следующем раунде, каким бы он ни был.
 */
export function startRoundItems(state: GameState): void {
  if (!state.items) return;
  const items = state.items;
  const mode = currentRound(state).mode;
  const blindRound = !bidsBeforeDeal(mode);
  itemsOf(state);
  items.blindSeed = randomInt(items.rng!, 0, 2 ** 31 - 1);
  for (let p = 0; p < playerCount(state); p++) {
    if (items.blindfold[p]) event(state, 'ITEM_EFFECT_EXPIRED', p, 'ITEM_BLINDFOLD');
    if (items.press[p]) event(state, 'ITEM_EFFECT_EXPIRED', p, 'ITEM_CARD_PRESS');
    items.blindfold[p] = blindRound && items.pendingBlindfold[p];
    if (blindRound) items.pendingBlindfold[p] = false;
    items.press[p] = items.pendingPress[p];
    items.pendingPress[p] = false;
    items.envelope[p] = false;
    if (items.dead) items.dead[p] = false; // новый раунд — убитый снова за столом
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
  // Зато в каждом таком раунде предметы получают все (решение Тима, 23.12.2026).
  if (!hasBidding(currentRound(state).mode)) for (let p = 0; p < playerCount(state); p++) for (let n = 0; n < FREE_ITEMS; n++) award(state, p);
}

/** Сколько предметов получает каждый в начале «Минусов» и «Плюсов» (решение Тима, 23.12.2026). */
export const FREE_ITEMS = 2;
/** Пистолет — суперредкий: шанс, что выпадет именно он (решение Тима, 23.12.2026). Остальные предметы — поровну. */
export const PISTOL_CHANCE = 0.05;

function rollItem(state: GameState): ItemId {
  const rng = itemsOf(state).rng!;
  if (randomInt(rng, 1, 100) <= PISTOL_CHANCE * 100) return 'ITEM_PISTOL';
  const usual = ITEM_IDS.filter((item) => item !== 'ITEM_PISTOL');
  return usual[randomInt(rng, 0, usual.length - 1)];
}

/** Выдать игроку случайный предмет; запас полон — предложить обмен (respondOffer). */
function award(state: GameState, p: number): void {
  const items = itemsOf(state);
  const item = rollItem(state);
  if (items.inventory[p].length < ITEM_INVENTORY_CAPACITY) {
    items.inventory[p].push(item);
    event(state, 'ITEM_AWARDED', p, item);
    return;
  }
  if (items.offers![p] === null) items.offers![p] = item;
  else items.nextOffers![p] = item;
  event(state, 'ITEM_OFFERED', p, item);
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
    for (let n = 0; n < rewards; n++) award(state, p);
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
