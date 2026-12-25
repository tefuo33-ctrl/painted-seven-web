// Комната: до четырёх мест, партия и её ход. Играть можно вдвоём, втроём и вчетвером. Правила исполняются здесь, на сервере, —
// браузеры получают только «вид игрока» без чужих карт.

import { randomBytes, randomInt as cryptoInt } from 'node:crypto';
import { chooseBid, chooseMove } from '../src/ai/bot';
import {
  type BotLevel,
  type Card,
  type GameState,
  type ItemId,
  type ItemRequest,
  type JokerChoice,
  type RuleSettings,
  createGame,
  giveItem,
  useItem,
  isBlindPlay,
  playBlind,
  respondOffer,
  currentRound,
  dealCards,
  finishTrick,
  nextRound,
  placeBid,
  playCard,
  timeoutStrike,
} from '../src/engine';
import { MIN_PLAYERS } from '../src/engine/rounds';
import { type SeatInfo, type ServerMessage, PLAYER_COUNT, viewFor } from '../src/net/protocol';
import { dealSeconds } from '../src/shared/dealTiming';
import { pickBotNames } from '../src/shared/names';
import { type Skin, botSkin } from '../src/shared/skin';
import { cleanSettings } from './validate';

/** Паузы (мс), чтобы игроки успевали следить за игрой и анимациями. */
const BOT_DELAY = 900;
/** Связь пропала — столько ждём, что игрок вернётся сам, и только потом за него ходит бот (мс). */
const RETURN_GRACE = 12000;
const TRICK_DELAY = 2300;
/** Говорить за столом можно не чаще (мс). */
const SPEECH_PAUSE = 1000;
const BEFORE_DEAL = 1400;
/** Выстрел из пистолета показывают столько (мс): раздача и ходы ботов ждут. */
const SHOT_TIME = 3200;
/** Раздачу пропустили: сколько ещё ждать, пока игроки возьмут карты в руки (мс). */
const SKIPPED_DEAL_PAUSE = 900;
/** Пауза перед следующим раундом, когда все готовы. */
const NEXT_ROUND_DELAY = 1200;
/**
 * Даже с выключенным таймером комната не может зависнуть навсегда: через 10 минут без хода
 * за игрока ходит бот, а через 5 минут ожидания готовности следующий раунд начинается сам.
 */
const MAX_TURN_WAIT = 10 * 60 * 1000;
const MAX_READY_WAIT = 5 * 60 * 1000;
/** Самая длинная пауза, которую умеет setTimeout (больше — Node превращает её в 1 мс). */
const MAX_TIMEOUT = 2 ** 31 - 1;

export interface Connection {
  send(message: ServerMessage): void;
  /** Соединение ещё открыто (у поддельных соединений в тестах метода нет — считаются открытыми). */
  isOpen?(): boolean;
  /** Закрыть соединение (например, когда тот же игрок зашёл с другой вкладки). */
  close?(): void;
}

function isOpen(connection: Connection | null): boolean {
  return connection !== null && (connection.isOpen ? connection.isOpen() : true);
}

interface Seat {
  clientId: string | null; // null — бот
  name: string;
  skin: Skin;
  connection: Connection | null;
  /** Готов к следующему раунду. */
  ready: boolean;
  /**
   * Секрет места: его знает только этот игрок (сервер выдаёт его при входе в комнату).
   * Вернуться на место после перезагрузки можно, только назвав его, — одного clientId мало.
   */
  token: string;
  /** Когда пропала связь (0 — на связи или ушёл сам): см. RETURN_GRACE. */
  lostAt?: number;
}

/**
 * Криптографическая случайность от 0 до 1 для тасовки на сервере. С обычным seed (31 бит) игрок
 * мог бы перебрать все seed по своим картам и узнать чужие руки и все будущие раздачи.
 */
function secureRandom(): number {
  return cryptoInt(0, 2 ** 47) / 2 ** 47; // randomInt принимает диапазон меньше 2^48
}

function newToken(): string {
  return randomBytes(16).toString('hex');
}

export class Room {
  /** Как выбрать место из свободных: случайно (в тестах подменяется, чтобы порядок был предсказуем). */
  static pickSlot: (free: number[]) => number = (free) => free[Math.floor(Math.random() * free.length)];
  readonly code: string;
  /** До начала — четыре места (null — свободно). После начала — только игроки партии, по порядку хода. */
  seats: (Seat | null)[] = [null, null, null, null];
  game: GameState | null = null;
  private settings: Partial<RuleSettings>;
  private hostId: string;
  private timer: ReturnType<typeof setTimeout> | null = null;
  lastActivity = Date.now();

  /** Когда началось ожидание готовности к следующему раунду (0 — не ждём). */
  private readySince = 0;

  constructor(code: string, hostId: string, settings: unknown) {
    this.code = code;
    this.hostId = hostId;
    // Только известные настройки в допустимых пределах (их присылает браузер создателя).
    this.settings = cleanSettings(settings);
    // Комната начинается с той сложности ботов, что хозяин выбрал в меню.
    this.botLevel = this.settings.botLevel ?? 'normal';
  }

  get started(): boolean {
    return this.game !== null;
  }

  /** Есть ли в комнате хоть один человек на связи. */
  get alive(): boolean {
    return this.seats.some((seat) => seat !== null && isOpen(seat.connection));
  }

  /** В комнате не осталось ни одного человека (до начала игры все ушли). */
  get empty(): boolean {
    return this.seats.every((seat) => seat === null || seat.clientId === null);
  }

  /** Секрет места игрока `clientId` (null — его нет в комнате). */
  tokenOf(clientId: string): string | null {
    const index = this.seatOf(clientId);
    return index < 0 ? null : this.seats[index]!.token;
  }

  seatOf(clientId: string): number {
    return this.seats.findIndex((seat) => seat?.clientId === clientId);
  }

  /** Посадить человека: вернуть на своё место при переподключении или занять свободное. */
  join(clientId: string, name: string, skin: Skin, connection: Connection, token: string | null = null): number {
    let index = this.seatOf(clientId);
    let returned = false;
    if (index < 0) {
      // Не говорим, почему нельзя войти (идёт игра или мест нет): одна и та же ошибка.
      if (this.started) throw new Error('err.cannotJoin');
      // Игроков рассаживают случайно; выбрать место можно самому (sit) до начала игры.
      index = this.randomFreeSlot();
      if (index < 0) throw new Error('err.cannotJoin');
      this.seats[index] = { clientId, name, skin, connection, ready: false, token: newToken() };
    } else {
      const seat = this.seats[index]!;
      // Вернуться на место можно только с его секретом — иначе по одному clientId его можно было бы занять.
      if (token !== seat.token) throw new Error('err.cannotJoin');
      returned = !isOpen(seat.connection);
      // На месте может сидеть только одно соединение: прежнее (другая вкладка) закрываем.
      if (seat.connection && seat.connection !== connection) {
        const old = seat.connection;
        seat.connection = null;
        try {
          old.send({ t: 'error', message: 'err.replaced' });
          old.close?.();
        } catch {
          // старое соединение уже закрыто
        }
      }
      seat.connection = connection;
      seat.lostAt = 0;
      if (!this.started) {
        seat.name = name;
        seat.skin = skin;
      }
    }
    this.lastActivity = Date.now();
    this.broadcastRoom();
    if (this.game) {
      this.sendTo(connection, { t: 'state', game: viewFor(this.game, index), now: Date.now() });
      // Человек вернулся — бот больше не ходит за него. Если он и так был на связи (просто
      // переподключился), ничего не перепланируем: иначе частые переподключения тормозили бы игру.
      if (returned) this.schedule();
    }
    return index;
  }

  /** Связь пропала или человек вышел. До начала игры место освобождается. */
  leave(clientId: string, connection?: Connection, gone = true): void {
    const index = this.seatOf(clientId);
    if (index < 0) return;
    // Закрылось старое соединение, а человек уже вернулся по новому — ничего не делаем.
    if (connection && this.seats[index]!.connection !== connection) return;
    if (this.started) {
      this.seats[index]!.connection = null;
      this.seats[index]!.lostAt = gone ? 0 : Date.now();
    } else {
      this.seats[index] = null;
      // Создатель ушёл до начала игры — права переходят к следующему человеку в комнате.
      if (clientId === this.hostId) {
        const next = this.seats.find((seat) => seat !== null && seat.clientId !== null);
        if (next?.clientId) this.hostId = next.clientId;
      }
    }
    this.broadcastRoom();
    if (this.game) this.schedule(); // за отсутствующего ходит бот
  }

  /** Сколько ботов сядет за стол: сколько выбрал создатель, но не больше свободных мест. */
  private plannedBots(): number {
    const free = this.seats.filter((seat) => seat === null).length;
    return Math.min(this.botCount ?? free, free);
  }

  /**
   * Начать партию. За стол садятся все люди и выбранное число ботов (со случайными именами
   * и внешностью). Лишние свободные места убираются: играют вдвоём, втроём или вчетвером.
   */
  start(clientId: string): void {
    if (clientId !== this.hostId) throw new Error('err.notHost');
    if (this.started) return;
    const humans = this.seats.filter((seat): seat is Seat => seat !== null);
    const botCount = this.plannedBots();
    if (humans.length + botCount < MIN_PLAYERS) throw new Error('err.needPlayers');
    // Внешность ботов — из палитр ботов; хранится в месте, все игроки видят одинаковые цвета.
    const skins = Array.from({ length: botCount }, () => botSkin());
    const names = pickBotNames(skins.map((skin) => skin.gender), humans.map((seat) => seat.name));
    const bots: Seat[] = skins.map((skin, n) => ({
      clientId: null,
      name: names[n],
      skin,
      connection: null,
      ready: true,
      token: '',
    }));
    // Боты садятся на случайные свободные места; порядок хода — по часовой стрелке, то есть по номеру места.
    const slots: { seat: Seat; slot: number }[] = this.seats.flatMap((seat, slot) => (seat ? [{ seat, slot }] : []));
    for (const bot of bots) {
      const slot = this.randomFreeSlot();
      this.seats[slot] = bot;
      slots.push({ seat: bot, slot });
    }
    slots.sort((a, b) => a.slot - b.slot);
    this.seats = slots.map((entry) => entry.seat);
    this.game = createGame({
      settings: { ...this.settings, botLevel: this.botLevel },
      playerNames: this.seats.map((seat) => seat!.name),
      layout: slots.map((entry) => entry.slot),
    });
    this.game.rng.source = secureRandom;
    // Генератор предметов (награды, монокль) — тоже непредсказуемый.
    if (this.game.items?.rng) this.game.items.rng.source = secureRandom;
    this.broadcastRoom();
    this.schedule();
  }

  // ---------- Действия игроков ----------

  bid(clientId: string, bid: number): void {
    const game = this.requireTurn(clientId);
    placeBid(game, game.turn, bid);
    this.schedule();
  }

  play(clientId: string, card: Card, joker?: JokerChoice): void {
    const game = this.requireTurn(clientId);
    // Под повязкой карту по имени не называют: иначе перебором узнавали бы, что в руке.
    if (isBlindPlay(game, game.turn)) throw new Error('err.badRequest');
    // Только масть и ранг: лишние поля из браузера в партию не попадают.
    playCard(game, game.turn, { suit: card.suit, rank: card.rank }, joker);
    this.schedule();
  }

  /** Ход вслепую: игрок называет место карты, какая она — знает только сервер. */
  playBlind(clientId: string, slot: number): void {
    const game = this.requireTurn(clientId);
    playBlind(game, game.turn, slot);
    this.schedule();
  }

  /** Применить предмет: проверяет и применяет сервер; всем уходит новое состояние (каждому — своё). */
  useItem(clientId: string, request: ItemRequest): void {
    const index = this.seatOf(clientId);
    if (!this.game || index < 0) throw new Error('err.notInGame');
    // У игрока на экране номера повёрнуты (он сам — 0, см. viewFor): возвращаем настоящий номер цели.
    const { target } = request;
    const real = target === undefined ? request : { ...request, target: (target + index) % this.game.playerNames.length };
    if (target !== undefined && target >= this.game.playerNames.length) throw new Error('item.badTarget');
    const { turn, phase } = this.game;
    useItem(this.game, index, real);
    if (this.game.turn === turn && this.game.phase === phase) this.broadcastState();
    else {
      // Пистолет или конверт сдвинули ход: таймер и ботов планируем заново (раздачу у игроков не обрываем).
      const shot = request.item === 'ITEM_PISTOL' && phase !== 'deal' ? SHOT_TIME : 0;
      this.dealPause = Math.max(this.dealPause, this.dealEndsAt - Date.now(), shot);
      this.schedule();
    }
  }

  /** Награда при полном запасе: отдать свой предмет за новый или отказаться. */
  respondOffer(clientId: string, discard: ItemId | null): void {
    const index = this.seatOf(clientId);
    if (!this.game || index < 0) throw new Error('err.notInGame');
    respondOffer(this.game, index, discard);
    this.broadcastState();
  }

  /** Выдать себе предмет — только на сервере для разработки (P7_DEV_ITEMS=1). */
  devGiveItem(clientId: string, item: ItemId): void {
    if (process.env.P7_DEV_ITEMS !== '1') throw new Error('err.badRequest');
    const index = this.seatOf(clientId);
    if (!this.game || index < 0) throw new Error('err.notInGame');
    giveItem(this.game, index, item);
    this.broadcastState();
  }

  /** Игрок подтвердил, что готов к следующему раунду. Раунд начнётся, когда готовы все люди на связи. */
  ready(clientId: string): void {
    const index = this.seatOf(clientId);
    if (index < 0 || !this.game || this.game.phase !== 'roundEnd') return;
    // Повторное «готов» ничего не меняет (и не откладывает следующий раунд).
    if (this.seats[index]!.ready) return;
    this.seats[index]!.ready = true;
    this.broadcastRoom();
    this.schedule();
  }

  /**
   * Игрок нажал «Пропустить раздачу»: раздача заканчивается у всех, все видят, кто пропустил.
   * Сервер больше не ждёт конца анимации — заказ начинается почти сразу.
   */
  skipDeal(clientId: string): void {
    const index = this.seatOf(clientId);
    const game = this.game;
    if (index < 0 || !game || this.dealSkipped) return;
    const dealing = game.phase === 'deal' || Date.now() < this.dealEndsAt;
    if (!dealing) return;
    this.dealSkipped = true;
    const name = this.seats[index]!.name;
    this.seats.forEach((seat, i) => {
      if (seat?.connection) this.sendTo(seat.connection, { t: 'dealSkipped', name, self: i === index });
    });
    if (game.phase === 'deal') return; // пауза после раздачи станет короткой (см. schedule)
    // Раздача уже идёт у игроков: укорачиваем ожидание.
    this.dealEndsAt = Date.now() + SKIPPED_DEAL_PAUSE;
    if (game.turnStartedAt > this.dealEndsAt) game.turnStartedAt = this.dealEndsAt;
    if (this.automatic(game.turn)) this.dealPause = SKIPPED_DEAL_PAUSE;
    this.schedule();
  }

  /** Когда каждый говорил в прошлый раз (по clientId). */
  private readonly spokeAt = new Map<string, number>();

  /** Фраза для всех за столом. Чаще раза в секунду — молча пропускаем. */
  say(clientId: string, text: string): void {
    const index = this.seatOf(clientId);
    const now = Date.now();
    if (index < 0 || now - (this.spokeAt.get(clientId) ?? 0) < SPEECH_PAUSE) return;
    this.spokeAt.set(clientId, now);
    const count = this.seats.length;
    this.seats.forEach((seat, i) => {
      if (seat?.connection && i !== index) this.sendTo(seat.connection, { t: 'said', seat: (index - i + count) % count, text });
    });
  }

  /** Случайное свободное место (-1 — все заняты). */
  private randomFreeSlot(): number {
    const free = this.seats.flatMap((seat, slot) => (seat === null ? [slot] : []));
    return free.length === 0 ? -1 : Room.pickSlot(free);
  }

  /**
   * Игрок пересаживается до начала игры: на место `slot` (0…3, если оно свободно) или на случайное
   * свободное. Можно сесть и на то же место — ничего не меняется.
   */
  sit(clientId: string, slot?: number): void {
    const index = this.seatOf(clientId);
    if (index < 0 || this.started) return;
    let target = slot;
    if (target === undefined) {
      // «Случайно»: любое свободное место, кроме своего (если есть другие).
      const free = this.seats.flatMap((seat, i) => (seat === null && i !== index ? [i] : []));
      if (free.length === 0) return;
      target = Room.pickSlot(free);
    }
    if (!Number.isInteger(target) || target < 0 || target >= this.seats.length) throw new Error('err.badRequest');
    if (target === index) return;
    if (this.seats[target] !== null) throw new Error('err.seatTaken');
    this.seats[target] = this.seats[index];
    this.seats[index] = null;
    this.lastActivity = Date.now();
    this.broadcastRoom();
  }

  /** Создатель комнаты выбирает сложность ботов и их число (только до начала игры). */
  configure(clientId: string, botLevel?: BotLevel, bots?: number): void {
    if (clientId !== this.hostId) throw new Error('err.notHost');
    if (this.started) return;
    if (botLevel !== undefined && ['easy', 'normal', 'hard', 'expert'].includes(botLevel)) this.botLevel = botLevel;
    if (Number.isInteger(bots) && bots! >= 0 && bots! <= PLAYER_COUNT) this.botCount = bots!;
    this.broadcastRoom();
  }

  /** Все люди на связи подтвердили готовность? Боты и отключившиеся раунд не задерживают. */
  private get everyoneReady(): boolean {
    return this.seats.every((seat) => !seat || seat.clientId === null || seat.connection === null || seat.ready);
  }

  private requireTurn(clientId: string): GameState {
    const index = this.seatOf(clientId);
    if (!this.game || index < 0) throw new Error('err.notInGame');
    if (this.game.turn !== index) throw new Error('err.notYourTurn');
    // Игрок выбыл из раунда за бездействие: до конца раунда за него ходит бот.
    if (this.game.autoPlay[index]) throw new Error('err.notYourTurn');
    return this.game;
  }

  // ---------- Ход партии ----------

  /** За это место сейчас действует сервер (бот или отключившийся человек)? */
  private automatic(index: number): boolean {
    const seat = this.seats[index];
    // Бот, отключившийся человек или игрок, выбывший из раунда за бездействие.
    return !seat || seat.clientId === null || seat.connection === null || this.game?.autoPlay[index] === true;
  }

  /** Разослать состояние и запланировать следующий автоматический шаг. */
  private schedule(): void {
    const game = this.game;
    if (!game) return;
    this.lastActivity = Date.now();
    // Сначала снимаем прежний таймер: что бы ни случилось дальше, двух таймеров не будет.
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.broadcastState();

    const after = (ms: number, action: () => void) => {
      this.timer = setTimeout(
        () => {
          this.timer = null;
          try {
            action();
          } catch (error) {
            console.error(`[${this.code}]`, error);
          }
          try {
            this.schedule();
          } catch (error) {
            console.error(`[${this.code}] reschedule`, error);
          }
        },
        Math.min(Math.max(0, ms), MAX_TIMEOUT),
      );
    };
    if (game.phase !== 'roundEnd') this.readySince = 0;
    // Новая раздача — никто ещё не пропускал (повторные schedule в той же раздаче флаг не сбрасывают).
    if (game.phase === 'deal' && this.dealRound !== game.roundIndex) {
      this.dealRound = game.roundIndex;
      this.dealSkipped = false;
      this.dealEndsAt = 0;
    }

    switch (game.phase) {
      case 'deal':
        // Пистолет, который ждал начала раунда, стреляет до раздачи.
        after(BEFORE_DEAL + SHOT_TIME * (game.items?.log.filter((e) => e.type === 'ITEM_USE_STARTED' && e.item === 'ITEM_PISTOL').length ?? 0), () => {
          dealCards(game);
          // Ждём, пока у игроков доиграет анимация раздачи.
          // Камера сверху, тасовка, карты по одной, возврат камеры (src/shared/dealTiming.ts);
          // подъём камеры и тасовка у игроков уже шли, пока сервер ждал BEFORE_DEAL.
          const total = currentRound(game).cards * game.playerNames.length;
          this.dealPause = this.dealSkipped ? SKIPPED_DEAL_PAUSE : Math.max(1600, dealSeconds(total, 1, currentRound(game).mode === 'noTrump') * 1000 - BEFORE_DEAL + 300);
        });
        break;
      case 'bidding':
      case 'playing': {
        const pause = this.takeDealPause();
        if (pause > 0) this.dealEndsAt = Date.now() + pause;
        if (this.automatic(game.turn)) {
          // За людей (отключившихся или выбывших) бот играет на обычном уровне.
          const level = this.seats[game.turn]?.clientId === null ? undefined : 'normal';
          const lostAt = this.seats[game.turn]?.lostAt || 0;
          const grace = lostAt > 0 ? lostAt + RETURN_GRACE - Date.now() : 0;
          after(Math.max(BOT_DELAY + pause, grace), () => {
            if (game.phase === 'bidding') {
              placeBid(game, game.turn, chooseBid(game, game.turn, level));
            } else {
              const move = chooseMove(game, game.turn, level);
              playCard(game, game.turn, move.card, move.joker);
            }
          });
        } else if (game.settings.turnSeconds > 0) {
          // Таймер хода живёт на сервере: переподключение его не сбрасывает.
          if (game.turnStartedAt === 0) {
            game.turnStartedAt = Date.now() + pause;
            this.broadcastState();
          }
          const deadline = game.turnStartedAt + game.settings.turnSeconds * 1000;
          after(Math.max(0, deadline - Date.now()), () => {
            timeoutStrike(game); // штраф; после третьего подряд игрок выбывает из раунда
            game.turnStartedAt = Date.now();
          });
        } else {
          // Таймер выключен, но бесконечно ждать нельзя: через 10 минут за игрока ходит бот.
          after(MAX_TURN_WAIT + pause, () => {
            if (game.phase === 'bidding') placeBid(game, game.turn, chooseBid(game, game.turn, 'normal'));
            else if (game.phase === 'playing') {
              const move = chooseMove(game, game.turn, 'normal');
              playCard(game, game.turn, move.card, move.joker);
            }
          });
        }
        break;
      }
      case 'trickEnd':
        after(TRICK_DELAY, () => finishTrick(game));
        break;
      case 'roundEnd':
        // Следующий раунд начинается, когда готовы все люди на связи
        // (или когда ждём уже 5 минут — один молчащий игрок не держит всех).
        if (this.readySince === 0) this.readySince = Date.now();
        {
          const startNext = () => {
            if (game.phase !== 'roundEnd') return;
            nextRound(game);
            this.readySince = 0;
            for (const seat of this.seats) if (seat && seat.clientId !== null) seat.ready = false;
            this.broadcastRoom();
          };
          if (this.everyoneReady) after(NEXT_ROUND_DELAY, startNext);
          else after(this.readySince + MAX_READY_WAIT - Date.now(), startNext);
        }
        break;
      default:
        break;
    }
  }

  private dealPause = 0;
  /** Когда у игроков закончится анимация раздачи (мс; 0 — раздачи сейчас нет). */
  private dealEndsAt = 0;
  /** В этой раздаче кто-то уже нажал «Пропустить». */
  private dealSkipped = false;
  private dealRound = -1;
  private botLevel: BotLevel = 'normal';
  /** Сколько ботов посадить (null — занять все свободные места). */
  private botCount: number | null = null;

  private takeDealPause(): number {
    const pause = this.dealPause;
    this.dealPause = 0;
    return pause;
  }

  // ---------- Рассылка ----------

  private seatInfo(index: number): SeatInfo | null {
    const seat = this.seats[index];
    if (!seat) return null;
    return {
      name: seat.name,
      skin: seat.skin,
      bot: seat.clientId === null,
      connected: seat.clientId === null || seat.connection !== null,
      ready: seat.clientId === null || seat.ready,
    };
  }

  /** Отправить одному игроку; ошибка одного соединения не ломает комнату. */
  private sendTo(connection: Connection, message: ServerMessage): void {
    try {
      connection.send(message);
    } catch (error) {
      console.error(`[${this.code}] send`, error);
    }
  }

  private broadcastRoom(): void {
    this.seats.forEach((seat, index) => {
      if (!seat?.connection) return;
      this.sendTo(seat.connection, {
        t: 'room',
        code: this.code,
        seats: Array.from({ length: this.seats.length }, (_, i) => this.seatInfo((index + i) % this.seats.length)),
        host: seat.clientId === this.hostId,
        started: this.started,
        botLevel: this.botLevel,
        bots: this.started ? this.seats.filter((s) => s?.clientId === null).length : this.plannedBots(),
        chat: true,
        freeSeats: this.started ? 0 : this.seats.filter((s) => s === null).length,
        token: seat.token,
        slot: this.started ? undefined : index,
      });
    });
  }

  private broadcastState(): void {
    const game = this.game;
    if (!game) return;
    this.seats.forEach((seat, index) => {
      if (seat?.connection) this.sendTo(seat.connection, { t: 'state', game: viewFor(game, index), now: Date.now() });
    });
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
