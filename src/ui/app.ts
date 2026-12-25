// Управление игрой в браузере: нажатия человека, ходы ботов, игра с друзьями через сервер,
// анимации 3D-стола, таймер хода, звук, сохранение.
// Правила здесь не проверяются — это делает движок (src/engine).

import { startDebugLog } from './debugLog';
import * as THREE from 'three';
import { chooseBid, chooseMove } from '../ai/bot';
import {
  type BotLevel,
  type GameState,
  type ItemId,
  type ItemRequest,
  giveItem,
  respondOffer,
  isBlindfolded,
  isBlindPlay,
  blindSlots,
  playBlind,
  needsTarget,
  isDead,
  itemsEnabled,
  stashesCard,
  firstDealt,
  useItem,
  type JokerDemand,
  type JokerMode,
  type RuleSettings,
  type Suit,
  DEFAULT_SETTINGS,
  cardLabel,
  createGame,
  currentRound,
  dealCards,
  finishTrick,
  isJoker,
  jokerDemandsFor,
  legalCardsFor,
  nextRound,
  placeBid,
  playCard,
  timeoutStrike,
  totals,
} from '../engine';
import { type Language, getLanguage, onLanguageChange, personName, setLanguage, t, tKey } from '../i18n';
import { type Net, clientId, connect, serverUrl } from '../net/client';
import type { ServerMessage } from '../net/protocol';
import { DEAL_TIMING, dealSpread } from '../shared/dealTiming';
import { pickBotNames } from '../shared/names';
import { showRoundSigns } from './roundSigns';
import { repaintCardAtlas } from '../three/cardAtlas';
import { type Skin, DEFAULT_SKIN, botTable, lookOf, sanitizeSkin, skinAt, skinKey } from '../three/character';
import type { Shot, ShotName } from '../three/cameraDirector';
import { gfx, saveGfx } from '../three/gfx';
import { Players, type ShuffleStyle } from '../three/players';
import { Card3D } from '../three/card3d';
import type { Stage } from '../three/stage';
import { FELT_RADIUS, SEATS, TABLE_RADIUS, setItemCircles } from '../three/table';
import { dealerShown, roomSeatOf, seatOfPlayer, tableStateFromGame } from '../three/tableState';
import { TableView } from '../three/tableView';
import { TurnMarker } from '../three/turnMarker';
import { displayName, loadProfile, saveProfile, withLook } from './profile';
import { WardrobePreview } from '../three/wardrobePreview';
import { createReactions } from './reactions';
import {
  applySoundSettings,
  playCardSound,
  playBackSound,
  playBidSound,
  playClickSound,
  playJokerSound,
  playPenaltySound,
  playShuffleSound,
  playSlideSound,
  playTickSound,
  playTrickSound,
  setMuffled,
  setSoundScene,
  unlockSound,
} from './sound';
import { type UiState, DEV_ITEMS, HUMAN, PINK_TINT_MS, COMBO_TOAST_MS, REVEAL_DELAY, appHtml, myCombos, escapeHtml, roundTitle, setItemIconListener, setPortraitListener } from './view';

/** Сохранённая партия: состояние движка и внешний вид игроков за столом. */
interface SavedTable {
  game: GameState;
  skins: (Skin | null)[];
}

const SAVE_KEY = 'painted-seven-save-v4';
const SETTINGS_KEY = 'painted-seven-settings-v3';

// Паузы, чтобы человек успевал следить за игрой (в миллисекундах).
const BOT_DELAY = 800;
const TRICK_DELAY = 1500;

function load<T>(key: string): T | null {
  try {
    const text = localStorage.getItem(key);
    return text ? (JSON.parse(text) as T) : null;
  } catch {
    return null; // хранилище недоступно (например, приватный режим) — играем без сохранения
  }
}

function store(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // не страшно: просто не сохранится
  }
}

/**
 * Ракурсы во время тасовки и раздачи: склейки, как в кино — строго сверху, сверху сбоку,
 * низкий по диагонали — и снова по кругу. Сколько секунд держим каждый (при скорости 1).
 */
const DEAL_SHOTS: ShotName[] = ['top', 'highSide', 'lowFar'];
const DEAL_SHOT_SECONDS = 2.4;
/** Бескозырка: середина стола с моей стороны, невысоко — крутящаяся масть крупно, за ней игроки. */
const NO_TRUMP_SHOT: Shot = { elevation: 27 * (Math.PI / 180), azimuth: 0, frameRadius: 5.6, fov: 42, center: new THREE.Vector3(0, 1.5, 0) };
/** Сколько секунд камера плавно переходит между видом сверху и своими картами (при скорости 1). */
const VIEW_TRANSITION = 0.8;
/** Первый раз за партию камера «садится» за стол медленнее. */
const FIRST_SIT_TRANSITION = 1.6;
/** Сколько мс рука ложится на стол (или поднимается с него), прежде чем камера поедет. */
const HAND_LAY_MS = 520;
/** Сколько мс висит надпись «Раунд N» в начале раунда (при скорости раздачи 1). */
const ROUND_INTRO_MS = 2200;
/** Подъём наверх (рука на стол, камера вверх) — во столько раз быстрее, чем спуск обратно. */
const RISE_SPEEDUP = 3;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export function startApp(root: HTMLElement, stage: Stage): void {
  const ui: UiState = {
    screen: 'menu',
    online: null,
    joinCode: (new URLSearchParams(location.search).get('room') ?? '').toUpperCase().slice(0, 5),
    linkCopied: false,
    game: null,
    profile: loadProfile(),
    settings: { ...DEFAULT_SETTINGS, ...(load<Partial<RuleSettings>>(SETTINGS_KEY) ?? {}) },
    hasSave: load<SavedTable>(SAVE_KEY) !== null,
    modal: { kind: 'none' },
    selected: null,
    dealing: false,
    topView: false,
    cameraPref: 'bottom',
    viewChanged: false,
    notice: null,
    intro: null,
  };
  const table = new TableView(stage);
  // Камера сменила режим (раздача, розыгрыш, кнопка) — обновить кнопку вида и веер.
  {
    const lockOrbit = stage.director.onModeChange;
    stage.director.onModeChange = (mode) => {
      lockOrbit(mode);
      onCameraModeChange();
    };
  }
  const marker = new TurnMarker(stage);
  const players = new Players(stage);
  // Только при разработке: персонажи доступны из консоли (для проверки поз и анимаций).
  if (import.meta.env.DEV) (window as unknown as { __players?: Players }).__players = players;
  if (import.meta.env.DEV) (window as unknown as { __table?: TableView }).__table = table;
  // С «?debug» в адресе — журнал состояния по кадрам (чей ход, карты, камера, анимации).
  startDebugLog(stage, table, players);
  // Пока открыто меню, заранее готовим видеокарту к персонажам и картам (все виды подсветки):
  // иначе первая секунда партии заметно подвисает.
  void stage.ready.then(() => {
    const samples = (['normal', 'dim', 'lit', 'chosen'] as const).map((look) => {
      const card = new Card3D();
      card.setLook(look);
      card.mesh.position.set(0, -40, 0);
      return card.mesh;
    });
    return players.warmUp(ui.profile.skin, samples);
  });
  table.handAnchor = (seat) => {
    const position = players.handPosition(seat);
    return position ? { position } : null;
  };
  table.throwPalm = (seat) => players.palmPosition(seat);
  // Сигару персонаж берёт в свободную руку и затягивается; после виски оба выпивших навеселе.
  table.itemActors = {
    freeSide: (seat) => players.freeSide(seat),
    smokeCigar: (seat, side, object, phase) => players.smokeCigar(seat, side, object, phase),
    mouth: (seat, mouth, forward) => players.mouth(seat, mouth, forward),
    drunk: (seat, seconds) => players.drunk(seat, seconds),
    holdGun: (seat, side, object, grip, phase, at) => players.holdGun(seat, side, object, grip, phase, at),
    chest: (seat) => players.chest(seat),
    setDead: (seat, on, quiet) => players.setDead(seat, on, quiet),
    wearOnHead: (seat, object, fits) => players.wearOnHead(seat, object, fits),
    headFit: (seat, fits) => players.headFit(seat, fits),
  };
  // Мои предметы — в моих руках: интерфейс на это время уходит в тень, чтобы их не закрывать.
  stage.lively = () => ui.screen === 'game' && (table.busy || table.noTrump.playing);
  table.firstPerson.onActive = (active) => root.classList.toggle('first-person', active);
  table.onGlassesWorn = () => {
    ui.pinkTint = performance.now();
    setTimeout(render, PINK_TINT_MS + 50); // убрать оттенок, когда он погаснет
    render();
  };
  // Пуля попала: таблички и карты меняются в этот миг, а не раньше выстрела.
  table.onShot = (seat) => {
    if (seat === 0) ui.shotAt = performance.now();
    render();
    syncTable();
  };
  table.throwCardPoseOf = (seat) => players.throwCardPose(seat);
  table.throwReleaseIn = (seat) => players.throwReleaseIn(seat);
  // Шлепок карты о стол — когда она на самом деле легла (у джокера свой звук), а не по таймеру.
  // Звучит только у только что сыгранной карты (не при загрузке партии и не при пересадке игроков).
  let landSound: string | null = null;
  table.onTrickLand = (_seat, face) => {
    if (!face || cardLabel(face) !== landSound) return;
    landSound = null;
    (isJoker(face) ? playJokerSound : playCardSound)();
  };
  // Хват из Blender (fit_grip.py → grip.json): веер соперника зажат у него в кулаке.
  table.fanPoseOf = (seat, index, count) => players.fanPose(seat, index, count);
  let skins: (Skin | null)[] = [];
  /** Реакции персонажей на события партии (удивление, радость, досада). */
  const reactions = createReactions(players, seatOfPlayer);

  /** Кресло, в котором сидит игрок (вдвоём и втроём кресла заняты не все). */
  function seatOf(game: GameState, player: number): number {
    return seatOfPlayer(game, player);
  }

  /** Рассадка, которая сейчас показана (ключ: места игроков), чтобы не пересаживать зря. */
  let seatedKey = '';

  /**
   * Посадить персонажей на места партии и повернуть комнату так, чтобы игрок смотрел со своего места.
   * Зовётся при старте и когда приходит состояние партии (в сетевой игре — первое).
   */
  function seatPlayers(game: GameState): void {
    // Карта партии (закат / ночь) — её выбрали правила или случай при создании партии.
    if (game.sky) stage.setSky(game.sky);
    // Внешность каждого игрока: в сети — из комнаты (места там по порядку от меня, как игроки
    // в партии), с ботами — сохранённая при начале партии.
    const bySeat: (Skin | null)[] = [null, null, null, null];
    for (let player = 0; player < game.playerNames.length; player++) {
      const skin = ui.online ? ui.online.seats[player]?.skin : skins[player];
      // Тёмные очки — знак бота: у людей их нет ни в гардеробе, ни за столом.
      const bot = ui.online ? ui.online.seats[player]?.bot === true : player !== HUMAN;
      bySeat[seatOfPlayer(game, player)] = { ...sanitizeSkin(skin ?? DEFAULT_SKIN), glasses: bot };
    }
    const key = `${game.playerNames.join('|')}:${(game.layout ?? []).join(',')}:${bySeat.map((skin) => (skin ? skinKey(skin) : '-')).join(',')}`;
    if (key === seatedKey) return;
    seatedKey = key;
    const mine = bySeat[0];
    if (mine) table.firstPerson.setSkin(mine, skinKey(mine));
    // Характер персонажа закреплён за игроком: по месту его имени в алфавитном списке — так он
    // одинаковый на всех компьютерах (в сети у каждого своя нумерация игроков) и у всех четырёх разный.
    const sorted = game.playerNames.map((name, player) => ({ name, player })).sort((a, b) => a.name.localeCompare(b.name) || a.player - b.player);
    const characterOf = [0, 1, 2, 3];
    sorted.forEach(({ player }, rank) => (characterOf[seatOfPlayer(game, player)] = rank));
    players.setPlayers(characterOf);
    players.seat(bySeat);
    stage.setRoomSeat(roomSeatOf(game));
  }

  /** Номер «запуска» игры. Меняется при выходе в меню — старые таймеры это видят и молчат. */
  let session = 0;
  /** Идёт ли сейчас автоматическое действие (бот думает, летят карты). */
  let working = false;
  let skipTrickWait: (() => void) | null = null;
  /** Разница между часами сервера и браузера (мс) — для общего таймера хода. */
  let clockOffset = 0;
  let turnTimer = 0;
  let noticeTimer = 0;
  let lastTick = -1;
  /** Какое число сейчас написано на таймере (пишем в страницу, только когда оно сменилось). */
  let timerShown = -1;

  // ---------- Отрисовка ----------

  // Значок предмета дорисовался — перерисовать ячейки.
  setItemIconListener(() => render());
  setPortraitListener(() => {
    if (ui.screen === 'lobby') render();
  });
  /** Сколько предметов было у меня при прошлой перерисовке: новый предмет подсвечивает свою ячейку. */
  let lastItemCount = 0;
  /** Для какого раунда плашка комбинаций уже разворачивалась (раз за раунд). */
  let comboShownFor = '';
  /** Для какого раунда открывали панель комбинаций: в новом раунде она закрыта. */
  let comboPanelFor = '';
  /** Сколько личных результатов предметов уже показано в этом раунде: новый — с задержкой, после анимации. */
  let lastReveals = 0;
  /** Что сейчас нарисовано в комнате с друзьями ('' — другой экран). */
  let lobbyShown = '';

  /** Раунд, под который сейчас поставлен свет. */
  let moodKey = '';
  /** Свет раунда: «Тёмная», «Плюса», «Минуса». Между раундами и в меню — обычный. */
  function updateRoundLight(): void {
    const game = ui.screen === 'game' ? ui.game : null;
    const over = !game || game.phase === 'roundEnd' || game.phase === 'gameOver';
    const mode = over ? 'normal' : currentRound(game).mode;
    const key = over ? '' : `${session}:${game.roundIndex}`;
    if (key === moodKey) return;
    // Раунд начался у нас на глазах: ещё не ходили и не взяли ни одной взятки. Иначе — продолжили с середины.
    const fresh = !!game && !over && game.trick.length === 0 && game.taken.every((taken) => taken === 0);
    moodKey = key;
    stage.setRound(mode, fresh);
    if (fresh && (mode === 'plus' || mode === 'minus')) showRoundSigns(stage.canvas.parentElement ?? document.body, mode);
    if (mode !== 'noTrump') table.noTrump.clear();
  }

  /** Убиты по правилам, но на экране ещё живы: выстрел впереди. */
  function notFallen(): number[] {
    const game = ui.game;
    return game ? game.playerNames.flatMap((_, player) => (isDead(game, player) && !table.fallen(seatOf(game, player)) ? [seatOf(game, player)] : [])) : [];
  }

  function render(): void {
    updateRoundLight();
    ui.dying = notFallen();
    if (ui.pinkTint && performance.now() - ui.pinkTint > PINK_TINT_MS) ui.pinkTint = null;
    // Узнал что-то предметом — значок на табличке появится, когда анимация закончится.
    const reveals = ui.game?.items?.reveals ?? [];
    if (reveals.length > lastReveals && !ui.dealing) {
      const last = reveals[reveals.length - 1];
      const delay = ui.topView && last.item !== 'ITEM_CHESS_KNIGHT' ? 0 : REVEAL_DELAY[last.item];
      // Второй предмет подряд показывают после первого — и результат его позже.
      const wait = Math.max(0, (ui.revealAt ?? 0) - performance.now()) + delay;
      ui.revealAt = performance.now() + wait;
      setTimeout(() => {
        // Семёрка пик ни у кого на руках — показывать не на ком, говорим словами.
        if (last.item === 'ITEM_CHESS_KNIGHT' && last.owner === null) showNotice(t('reveal.knightNobody'));
        else render();
      }, wait + 20);
    }
    if (!ui.dealing) lastReveals = reveals.length; // узнанное во время раздачи — после неё, вместе с анимацией
    // Нашлись комбинации — плашка разворачивается на пару секунд и сама сворачивается.
    const comboKey = ui.screen === 'game' && myCombos(ui).length > 0 ? `${session}:${ui.game!.roundIndex}` : '';
    if (comboKey !== comboPanelFor) ui.combosOpen = false;
    comboPanelFor = comboKey;
    table.combosShown = ui.combosOpen === true;
    if (comboKey && comboKey !== comboShownFor) {
      comboShownFor = comboKey;
      ui.comboToast = performance.now();
      setTimeout(render, COMBO_TOAST_MS + 30);
    }
    const count = ui.game?.items?.inventory[HUMAN]?.length ?? 0;
    if (count > lastItemCount) ui.itemFlash = { slot: count - 1, start: performance.now() };
    if (ui.itemFlash && performance.now() - ui.itemFlash.start > 1600) ui.itemFlash = null;
    lastItemCount = count;
    // Не сбиваем ввод: если человек печатает имя или код, поле сохраняет фокус и курсор.
    const focused = document.activeElement as HTMLInputElement | null;
    const focusKey = focused?.dataset?.profile ? 'profile' : focused?.dataset?.joinCode !== undefined ? 'join' : null;
    const caret = focusKey ? focused?.selectionStart ?? null : null;
    // Комната с друзьями: сервер присылает её при каждом входе и выходе. Ничего не изменилось — не трогаем страницу
    // (иначе закрывался бы открытый список), изменилось — остаёмся на той же прокрутке.
    const html = appHtml(ui);
    if (ui.screen === 'lobby' && html === lobbyShown && root.querySelector('.menu')) return;
    lobbyShown = ui.screen === 'lobby' ? html : '';
    const scrolled = lobbyShown ? root.querySelector('.menu')?.scrollTop ?? 0 : 0;
    root.innerHTML = html;
    if (scrolled) root.querySelector('.menu')!.scrollTop = scrolled;
    if (focusKey) {
      const field = root.querySelector<HTMLInputElement>(focusKey === 'profile' ? '[data-profile]' : '[data-join-code]');
      field?.focus();
      if (field && caret !== null) field.setSelectionRange(caret, caret);
    }
    measured = null; // страница новая — размеры заново
    positionPlates();
    // Персонаж гардероба: окошко с ним живёт отдельно, после перерисовки ставим его на место.
    if (ui.screen === 'wardrobe') {
      if (!wardrobe) wardrobe = new WardrobePreview(ui.profile.skin);
      root.querySelector('[data-wardrobe-preview]')?.appendChild(wardrobe.canvas);
    } else if (wardrobe) {
      wardrobe.dispose();
      wardrobe = null;
    }
    setSoundScene(ui.screen === 'game' ? 'game' : 'menu');
    setMuffled(ui.screen === 'game' && ui.game !== null && isBlindfolded(ui.game, HUMAN) && !isBlindPlay(ui.game, HUMAN));
    stage.setMenu(ui.screen !== 'game');
  }

  let wardrobe: WardrobePreview | null = null;
  /** Куда вернуться из гардероба: в меню или в комнату друзей. */
  let wardrobeBack: 'menu' | 'lobby' = 'menu';

  let lastTrickLength = 0;

  /** Привести 3D-стол к состоянию партии. */
  /**
   * Порядок карт в моём веере, который игрок выбрал сам (перетаскиванием).
   * Новые карты (после раздачи) встают в обычном порядке.
   */
  let handOrder: string[] = [];
  function orderHand<T extends { suit: string; rank: number } | null>(hand: T[]): T[] {
    if (handOrder.length === 0) return hand;
    const place = (card: T) => {
      const index = card ? handOrder.indexOf(cardLabel(card as never)) : -1;
      return index < 0 ? handOrder.length : index;
    };
    return hand
      .map((card, i) => ({ card, i }))
      .sort((a, b) => place(a.card) - place(b.card) || a.i - b.i)
      .map(({ card }) => card);
  }

  /** Что видит человек за столом (его карты — в выбранном им порядке). */
  function tableState(game: GameState) {
    const state = tableStateFromGame(game, HUMAN);
    // Шёлковая повязка: пока я не заказал, мои карты лежат рубашкой вверх (их значений у меня и нет).
    state.hands[0] = isBlindfolded(game, HUMAN) ? state.hands[0].map(() => null) : orderHand(state.hands[0]);
    return state;
  }

  /**
   * Камера в партии: тот вид, который выбрал игрок (стол сверху или свои карты), — сама камера
   * его не меняет. Раздачей камера управляет сама (dealIntro/dealOutro): ракурсы сверху.
   */
  function followTrickCamera(): void {
    stage.director.speed = gfx.dealSpeed;
    if (ui.screen !== 'game' || ui.dealing || viewBusy) return;
    void applyCameraPref();
  }

  /** Привести камеру к выбору игрока — плавным переходом (а не склейкой). Обещание — когда камера на месте. */
  function applyCameraPref(transition = VIEW_TRANSITION): Promise<void> {
    const director = stage.director;
    director.settings.transition = transition;
    if (ui.cameraPref === 'top') {
      director.play([]); // один спокойный ракурс сверху, без смены ракурсов
      if (director.mode === 'gameplay' || director.mode === 'toGameplay') return director.goTop('top');
      if (director.mode === 'top') director.cutTo('top');
    } else if (director.mode === 'top' || director.mode === 'toTop') {
      return director.goBack();
    }
    return Promise.resolve();
  }

  /** Идёт переключение вида: рука ложится на стол, потом камера поднимается (и наоборот). */
  let viewBusy = false;
  let viewToken = 0;

  /**
   * Переключить вид «стол сверху ⇄ мои карты». Сверху: сначала рука ложится на стол, потом
   * камера поднимается — карты не прыгают. Обратно: сначала камера опускается, потом рука
   * поднимается с места на стол в веер.
   */
  async function switchView(next: 'top' | 'bottom'): Promise<void> {
    const token = ++viewToken;
    ui.cameraPref = next;
    if (ui.dealing) {
      // Идёт раздача: рук ещё нет, камера просто переходит на выбранный вид (карты разложены по столу).
      table.handOnTable = next === 'top';
      void applyCameraPref();
      syncTable();
      render();
      return;
    }
    viewBusy = true;
    if (next === 'top') {
      table.handOnTable = true;
      syncTable(); // рука ложится на стол
      render();
      await sleep(HAND_LAY_MS / RISE_SPEEDUP);
      if (token !== viewToken) return;
      await applyCameraPref(VIEW_TRANSITION / RISE_SPEEDUP);
    } else {
      render();
      await applyCameraPref(); // камера опускается к глазам
      if (token !== viewToken) return;
      table.handOnTable = false;
      syncTable(); // рука поднимается в веер
    }
    if (token === viewToken) {
      viewBusy = false;
      syncTable();
      render();
    }
  }

  /** Камера сменила режим (сама или по кнопке): обновить кнопку и раскладку веера. */
  let cameraUiQueued = false;
  function onCameraModeChange(): void {
    if (cameraUiQueued) return;
    cameraUiQueued = true;
    queueMicrotask(() => {
      cameraUiQueued = false;
      if (ui.screen !== 'game') return;
      syncTable(); // ставит ui.topView по камере и раскладывает веер
      render(); // надпись на кнопке вида
    });
  }

  /** `pickup` — раздача закончилась, игроки берут карты в руки (значение — скорость анимаций). */
  /**
   * Язык тела: у кого меньше всех очков — сидит, держа карты обеими руками перед собой;
   * каждый примерно раз в 5 своих ходов чешет затылок.
   */
  /** Примерно каждый третий раунд игрок кладёт карты на стол и лишь приподнимает край. */
  function playsPokerStyle(name: string, round: number): boolean {
    let hash = 2166136261;
    for (const char of `${name}:${round}`) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
    return ((hash ^ (hash >>> 15)) >>> 0) % 100 < 35;
  }

  let lastTurnKey = '';
  const movesUntilGesture = new Map<number, number>();
  function updateBodyLanguage(game: GameState): void {
    const scores = totals(game);
    const low = Math.min(...scores);
    const lowest = scores.flatMap((score, player) => (score === low ? [player] : []));
    // Проигрывающий — только если он один такой и уже есть счёт (в начале у всех 0).
    players.setLosing(lowest.length === 1 && scores.some((score) => score !== low) ? seatOf(game, lowest[0]) : null);
    // Карт на руках не осталось — руки убраны со стола (на бёдрах или сцеплены на животе).
    players.setEmpty(new Set(game.hands.flatMap((hand, player) => (hand.length === 0 || (isDead(game, player) && !table.dying.includes(seatOf(game, player))) ? [seatOf(game, player)] : []))));
    // Кто-то в этом раунде играет «по-покерному»: карты на столе. По именам и раунду — у всех за столом одинаково.
    players.setPoker(new Set(game.playerNames.flatMap((name, player) => (playsPokerStyle(name, game.roundIndex) ? [seatOf(game, player)] : []))));
    const key = `${game.roundIndex}:${game.phase}:${game.turn}:${game.trick.length}`;
    if (key === lastTurnKey || (game.phase !== 'bidding' && game.phase !== 'playing')) return;
    lastTurnKey = key;
    const seat = seatOf(game, game.turn);
    const left = (movesUntilGesture.get(seat) ?? 3 + Math.floor(Math.random() * 4)) - 1;
    if (left <= 0) {
      players.gesture(seat);
      movesUntilGesture.set(seat, 4 + Math.floor(Math.random() * 3)); // через 4–6 ходов снова
    } else movesUntilGesture.set(seat, left);
  }

  function syncTable(options: { pickup?: number } = {}): void {
    const game = ui.game;
    if (!game) return;
    // Новая карта во взятке — шлепок, когда она ляжет на стол (table.onTrickLand).
    // Своя карта — сразу (отклик на нажатие; она не бросается с замахом).
    if (game.trick.length > lastTrickLength) {
      const play = game.trick[game.trick.length - 1];
      if (seatOf(game, play.player) === 0) {
        landSound = null;
        (isJoker(play.card) ? playJokerSound : playCardSound)();
      } else landSound = cardLabel(play.card);
    }
    lastTrickLength = game.trick.length;
    seatPlayers(game);
    reactions.observe(game);
    updateBodyLanguage(game);
    table.selected = ui.selected;
    const state = tableState(game);
    followTrickCamera();
    // Свои карты видны всегда; в виде сверху веер маленький у нижнего края и плавно
    // меняется вместе с камерой (см. TableView.myHandPose).
    const mode = stage.director.mode;
    ui.topView = mode === 'top' || mode === 'toTop' || (viewBusy && ui.cameraPref === 'top');
    setItemCircles(itemsEnabled(game));
    table.sync(state, { pickup: options.pickup });
    if (notFallen().length !== (ui.dying ?? []).length) render(); // сохранённая партия: убитый уже лежит
    const turn = !ui.dealing && (game.phase === 'bidding' || game.phase === 'playing') ? game.turn : null;
    const active = turn === null ? null : seatOf(game, turn);
    marker.show(ui.screen === 'game' ? active : null);
    players.lookAtSeat(active);
  }

  /**
   * Размеры частей интерфейса, которые нужны каждый кадр. Меряем их только после перерисовки и раз в
   * полсекунды (догрузилась картинка, повернули телефон): раньше размеры читались каждый кадр вперемешку
   * с записью положений, и браузер каждый кадр по нескольку раз пересчитывал раскладку страницы.
   */
  interface Measured {
    at: number;
    width: number;
    height: number;
    bottom: HTMLElement | null;
    bottomValue: string;
    timer: HTMLElement | null;
    blocks: { left: number; right: number; bottom: number }[];
    /** Кнопки над рукой (предметы, заказ, вид): таблички встают над ними, а не под них. */
    lows: { left: number; right: number; top: number }[];
    plates: { element: HTMLElement; seat: number; width: number; height: number; x: number; y: number; shown: boolean }[];
  }
  let measured: Measured | null = null;
  function measure(): Measured {
    const origin = root.getBoundingClientRect();
    const bottom = root.querySelector<HTMLElement>('.hud .bottom');
    // Верхняя панель (раунд, козырь, кнопки, на телефоне и подсказка): таблички под неё не заходят.
    const blocks = [...root.querySelectorAll<HTMLElement>('.topbar > *')]
      .map((element) => element.getBoundingClientRect())
      .filter((r) => r.height > 0)
      .sort((a, b) => a.bottom - b.bottom)
      .map((r) => ({ left: r.left - origin.left, right: r.right - origin.left, bottom: r.bottom - origin.top }));
    const lows = [...root.querySelectorAll<HTMLElement>('.tools-left > *, .corner-stack, .bids')]
      .map((element) => element.getBoundingClientRect())
      .filter((r) => r.height > 0)
      .map((r) => ({ left: r.left - origin.left, right: r.right - origin.left, top: r.top - origin.top }));
    const plates = [...root.querySelectorAll<HTMLElement>('.plate[data-seat]')]
      .map((element) => ({ element, seat: Number(element.dataset.seat), width: element.offsetWidth, height: element.offsetHeight, x: NaN, y: NaN, shown: true }))
      .filter((plate) => plate.seat !== 0);
    return {
      at: performance.now(),
      width: root.clientWidth,
      height: root.clientHeight,
      bottom,
      bottomValue: bottom?.style.bottom ?? '',
      timer: root.querySelector<HTMLElement>('[data-timer]'),
      blocks,
      lows,
      plates,
    };
  }

  /** Таблички соперников стоят над их головами: место на экране — каждый кадр, запись — только если сдвинулось. */
  const anchor = new THREE.Vector3();
  let cameraMoving = false;
  /** Отступ нижней панели от края экрана: страница перерисовывается, а он остаётся. */
  let handLift = '';
  function positionPlates(): void {
    const mode = stage.director.mode;
    // Пока камера переезжает между видами, таблички и подсказки плавно прячутся — иначе они
    // скачут по экрану вслед за камерой.
    const moving = mode === 'toTop' || mode === 'toGameplay';
    if (moving !== cameraMoving) {
      cameraMoving = moving;
      root.classList.toggle('camera-moving', moving);
    }
    if (ui.screen !== 'game') return;
    if (!measured || performance.now() - measured.at > 500) measured = measure();
    const m = measured;
    // Подсказка, заказ и моя табличка — всегда над моими картами, а не поверх них.
    if (m.bottom) {
      // Место меняется, только когда всё улеглось: пока карты летят или едет камера, панель стоит на месте —
      // иначе она прыгала вверх-вниз вслед за картами. На раздаче рука ещё пуста: панель у нижнего края.
      if (ui.dealing) handLift = '12px';
      else if (!table.busy && !moving) {
        const top = table.handScreenTop();
        const next = top === null ? '' : `${Math.round(m.height - top + 6)}px`;
        if (Math.abs(parseFloat(next) - parseFloat(handLift)) > 4 || !next || !handLift) handLift = next;
      }
      if (m.bottomValue !== handLift) m.bottom.style.bottom = m.bottomValue = handLift;
    }
    const topView = mode === 'top';
    for (const plate of m.plates) {
      const spot = SEATS[plate.seat];
      // Вид сверху: таблички соседей слева и справа — по бокам стола, у края сукна (их головы
      // на вертикальном экране уходят за край). Напротив — как обычно, над головой.
      const side = topView && plate.seat !== 2;
      if (side) {
        const k = (FELT_RADIUS * 0.84) / Math.hypot(spot.x, spot.z);
        anchor.set(spot.x * k, 0, spot.z * k);
      } else {
        anchor.set(spot.x, 5.0, spot.z);
      }
      const point = stage.toScreen(anchor);
      const shown = point.visible || side;
      if (shown !== plate.shown) {
        plate.shown = shown;
        plate.element.style.visibility = shown ? '' : 'hidden';
      }
      // Не даём табличке уйти за край экрана.
      const half = plate.width / 2 + 6;
      let x = Math.min(Math.max(point.x, half), m.width - half);
      // Табличка висит над точкой: её низ — в point.y, верх — на высоту таблички выше.
      let y = Math.max(side ? point.y + plate.height / 2 : point.y, plate.height + 8);
      for (const block of m.blocks) {
        const overlapsX = x + plate.width / 2 > block.left - 4 && x - plate.width / 2 < block.right + 4;
        if (overlapsX && y - plate.height < block.bottom + 6) y = block.bottom + 6 + plate.height;
      }
      for (const low of m.lows) {
        const overlapsX = x + plate.width / 2 > low.left - 4 && x - plate.width / 2 < low.right + 4;
        if (overlapsX && y > low.top - 6) y = Math.max(low.top - 6, plate.height + 8);
      }
      // Табличку напротив панель сдвинула вниз, на лицо, — ставим её сбоку от головы: выражение лица видно.
      if (plate.seat === 2 && !topView && y - point.y > 14) {
        const edge = stage.toScreen(anchor.set(spot.x + 1.15, 4, spot.z)).x;
        const besides = edge + plate.width / 2 + 8;
        if (besides < m.width - half - 60) {
          x = besides;
          y = Math.max(point.y + plate.height * 0.7, (m.blocks[m.blocks.length - 1]?.bottom ?? 0) + 6 + plate.height);
        }
      }
      if (Math.abs(x - plate.x) < 0.25 && Math.abs(y - plate.y) < 0.25) continue;
      plate.x = x;
      plate.y = y;
      plate.element.style.transform = `translate(${(x - plate.width / 2).toFixed(1)}px, ${(y - plate.height).toFixed(1)}px)`;
    }
  }

  /** Сколько секунд осталось у ходящего игрока (null — таймера нет). */
  function secondsLeft(): number | null {
    const game = ui.game;
    if (!game || game.settings.turnSeconds <= 0 || game.turnStartedAt === 0) return null;
    if (game.phase !== 'bidding' && game.phase !== 'playing') return null;
    const elapsed = (Date.now() + clockOffset - game.turnStartedAt) / 1000;
    return Math.max(0, game.settings.turnSeconds - elapsed);
  }

  stage.onFrame(() => {
    positionPlates();
    // Таймер хода: цифры и предупреждение на последних секундах.
    const left = secondsLeft();
    const element = measured?.timer ?? null;
    if (element) {
      const whole = left === null ? -1 : Math.ceil(left);
      if (whole !== timerShown || element.textContent === '') {
        timerShown = whole;
        element.textContent = whole < 0 ? '' : `⏱ ${whole}`;
        element.classList.toggle('warn', whole >= 0 && whole <= 10);
      }
      if (ui.game?.turn === HUMAN && whole <= 5 && whole !== lastTick && whole > 0) playTickSound();
      lastTick = whole;
    }
    // Кнопка «вернуть вид» появляется, когда игрок повернул камеру.
    const changed = stage.viewChanged();
    if (changed !== ui.viewChanged && ui.screen === 'game') {
      ui.viewChanged = changed;
      render();
    }
  });

  function showNotice(text: string): void {
    ui.notice = text;
    window.clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => {
      ui.notice = null;
      render();
    }, 2600);
    render();
  }

  function save(): void {
    const game = ui.game;
    if (!game || ui.online) return; // партию с друзьями хранит сервер
    store(SAVE_KEY, game.phase === 'gameOver' ? null : ({ game, skins } satisfies SavedTable));
    ui.hasSave = game.phase !== 'gameOver';
  }

  // ---------- Одиночная игра ----------

  /** За это место сейчас ходит бот? (бот или человек, выбывший из раунда за бездействие) */
  function automatic(game: GameState, player: number): boolean {
    return player !== HUMAN || game.autoPlay[HUMAN];
  }

  /** Таймер моего хода в одиночной игре: штраф каждые turnSeconds, потом за меня доигрывает бот. */
  function armTurnTimer(): void {
    window.clearTimeout(turnTimer);
    const game = ui.game;
    if (!game || ui.online || game.settings.turnSeconds <= 0) return;
    if ((game.phase !== 'bidding' && game.phase !== 'playing') || automatic(game, game.turn)) return;
    if (game.turnStartedAt === 0) game.turnStartedAt = Date.now();
    const mySession = session;
    const deadline = game.turnStartedAt + game.settings.turnSeconds * 1000;
    turnTimer = window.setTimeout(() => {
      if (mySession !== session || ui.game !== game || ui.screen !== 'game') return;
      if ((game.phase !== 'bidding' && game.phase !== 'playing') || game.turn !== HUMAN) return;
      timeoutStrike(game);
      game.turnStartedAt = Date.now();
      playPenaltySound();
      ui.selected = null;
      ui.modal = { kind: 'none' };
      showNotice(t('timer.penalty', { n: game.settings.timeoutPenalty }));
      void advance(); // если игрок выбыл из раунда — дальше ходит бот
    }, Math.max(0, deadline - Date.now()));
  }

  // ---------- Раздача с камерой сверху ----------
  // PREPARATION → CAMERA TRANSITION → (тасовка) → CARD DISTRIBUTION → DISTRIBUTION COMPLETE →
  // CAMERA RETURN → GAMEPLAY. Кому и какие карты — уже решила логика; здесь только показ.
  // Всё это время ui.dealing и working: нельзя ходить, заказывать и запустить вторую раздачу.

  /** Нажали «Пропустить раздачу» (или вышли из партии): всё сразу встаёт на свои места. */
  let dealSkipped = false;
  /** Колоду в этой раздаче уже потасовали (онлайн тасовка идёт, пока сервер раздаёт). */
  let dealShuffled = false;
  /** Первая раздача с тех пор, как сели за стол: только в ней камера плавно «садится». */
  let firstDeal = true;

  /** PREPARATION + CAMERA TRANSITION: блокируем всё, камера уходит наверх, раздающий тасует. */
  async function dealIntro(): Promise<void> {
    if (!ui.dealing) {
      ui.dealing = true;
      dealSkipped = false;
      dealShuffled = false;
      handOrder = []; // новая раздача — карты в обычном порядке
      render();
    }
    stage.director.speed = gfx.dealSpeed;
    // Раздачу камера всегда снимает сверху — ракурсы меняются склейками; потом вернётся
    // к виду, который выбрал игрок.
    if (dealSkipped) stage.director.snap('top');
    else if (stage.director.mode !== 'top') {
      // Раздача начинается сразу с вида сверху — склейкой, без подъёма камеры.
      stage.director.cutTo('top');
      // Тасовка и раздача: ракурсы меняются склейками по кругу, не чаще раза в 3 секунды.
      // Режиссёр знает, сколько ещё продлится раздача, и не режет, если новый ракурс не успеет.
      const game = ui.game;
      const total = game ? currentRound(game).cards * game.playerNames.length : 0;
      const t = DEAL_TIMING;
      const left = (dealShuffled ? 0 : t.shuffle) + dealSpread(total) + t.hold;
      stage.director.play(DEAL_SHOTS, DEAL_SHOT_SECONDS, left);
    }
    if (!dealShuffled && !dealSkipped) {
      dealShuffled = true;
      // Бескозырка: пока раздающий тасует, над столом крутится масть; разбилась — заставка и раздача.
      const noTrump = ui.game !== null && currentRound(ui.game).mode === 'noTrump' ? showNoTrump() : null;
      if (!noTrump) showRoundIntro();
      // Раздающий сам тасует колоду (если раздаю я — моих рук не видно).
      const dealer = ui.game ? seatOf(ui.game, dealerShown(ui.game)) : -1;
      // У каждого своя манера тасовать: рифл на столе, «из руки в руку» или пачками.
      const style = ui.game ? shuffleStyleOf(ui.game.playerNames[ui.game.dealer] ?? '') : 'riffle';
      playShuffleSound(style, gfx.dealSpeed);
      if (dealer > 0) {
        players.setActivity(dealer, `shuffle_${style}`);
        if (!noTrump) stage.director.cutToShot(handsShot(dealer)); // камера — на руки раздающего
      }
      await table.shuffle(gfx.dealSpeed, style);
      if (dealer > 0) players.setActivity(dealer, null);
      await noTrump;
      const game = ui.game;
      // Дальше — раздача: снова ракурсы по кругу.
      if (!dealSkipped && game) {
        const total = currentRound(game).cards * game.playerNames.length;
        stage.director.play(DEAL_SHOTS, DEAL_SHOT_SECONDS, dealSpread(total) + DEAL_TIMING.hold);
      }
    }
  }

  /** Масть крутится над серединой стола и разбивается; камера — на неё. Обещание — когда пора раздавать. */
  async function showNoTrump(): Promise<void> {
    const mySession = session;
    stage.director.cutToShot(NO_TRUMP_SHOT);
    await table.noTrump.play(gfx.dealSpeed);
    const pause = async (seconds: number) => {
      const until = performance.now() + (seconds * 1000) / gfx.dealSpeed;
      while (performance.now() < until && !dealSkipped && mySession === session) await sleep(50);
      return !dealSkipped && mySession === session;
    };
    // Осколки разлетелись — и только потом заставка «Без козыря».
    if (!(await pause(DEAL_TIMING.noTrumpBreak * 0.45))) return;
    showRoundIntro();
    await pause(DEAL_TIMING.noTrumpBreak * 0.55);
  }

  /** Манера тасовать — своя у каждого игрока (по имени: у одного и того же всегда одна). */
  function shuffleStyleOf(name: string): ShuffleStyle {
    let hash = 0;
    for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    return (['riffle', 'overhand', 'strip'] as const)[hash % 3];
  }

  /**
   * Ракурс «руки игрока за столом»: камера с противоположной стороны стола, невысоко, смотрит
   * на край стола перед местом `seat` — видно и колоду, и руки, и самого игрока.
   */
  function handsShot(seat: number): Shot {
    const spot = SEATS[seat];
    const length = Math.hypot(spot.x, spot.z);
    const focus = new THREE.Vector3((spot.x / length) * TABLE_RADIUS * 0.81, 1.6, (spot.z / length) * TABLE_RADIUS * 0.81);
    return { elevation: 36 * (Math.PI / 180), azimuth: Math.atan2(-spot.x, -spot.z), frameRadius: 4.8, fov: 38, center: focus };
  }

  /** CARD DISTRIBUTION → DISTRIBUTION COMPLETE → CAMERA RETURN. Логика уже раздала карты. */
  async function dealOutro(alive: () => boolean): Promise<void> {
    const game = ui.game;
    if (!game) return;
    const speed = gfx.dealSpeed;
    const state = tableState(game);
    const dealer = seatOf(game, dealerShown(game));
    if (dealer > 0 && !dealSkipped) players.setActivity(dealer, 'deal');
    await table.deal(state, {
      firstSeat: seatOf(game, firstDealt(game)),
      speed,
      skipped: () => dealSkipped,
      onLand: () => playCardSound(),
      // Раздающий-соперник держит колоду в левой руке и раздаёт с неё.
      dealerPalm: dealer > 0 ? () => players.palmPosition(dealer, 'L') : undefined,
      // Колода лежит на ладони (хват из Blender), а не висит над ней.
      dealerDeck: dealer > 0 ? (index) => players.deckPose(dealer, index) : undefined,
    });
    // Камера не уходит, пока хоть одна карта в воздухе.
    await waitForCards();
    players.clearActivity();
    if (!alive()) return;
    // Проверка: у каждого столько карт, сколько раздала логика.
    const cards = currentRound(game).cards;
    // (Карту могли уже убрать в конверт.)
    if (game.hands.some((hand) => hand.length > cards)) console.warn('Раздача: число карт не совпадает с раундом', game.hands);
    if (!dealSkipped) await sleep((DEAL_TIMING.hold * 1000) / speed); // итог раздачи (ракурсы ещё меняются)
    if (!alive()) return;
    // Сначала камера возвращается к глазам игрока (карты пока лежат на столе), и только потом
    // игроки берут карты в руки — мои появляются в веере, когда камера уже внизу.
    // Плавно, будто садимся за стол, — только в первой раздаче партии; дальше — склейкой.
    // Дальше — вид, который выбрал игрок: плавно (в первый раз за партию — медленнее, будто садимся).
    if (dealSkipped && ui.cameraPref === 'bottom') stage.director.cutTo('gameplay');
    else if (ui.cameraPref === 'bottom') {
      stage.director.settings.transition = firstDeal ? FIRST_SIT_TRANSITION : VIEW_TRANSITION;
      await stage.director.goBack();
    } else applyCameraPref();
    firstDeal = false;
    if (!alive()) return;
    table.handOnTable = ui.cameraPref === 'top'; // выбрали вид сверху — рука берётся на стол, а не в веер
    syncTable({ pickup: dealSkipped ? 20 : speed });
    // Карты у всех в руках: персонажи рассматривают их и сдержанно реагируют.
    reactions.cardsReceived(game);
    await waitForCards();
    if (!alive()) return;
    table.revealTrump();
    ui.dealing = false;
    render();
    syncTable();
  }

  /** Раздачу прервали (выход в меню, новая партия): камеру сразу к игроку. */
  /** Надпись «Раунд N» на весь экран — пока раздающий тасует (в первом раунде — и название игры). */
  let introTimer = 0;
  function showRoundIntro(): void {
    const game = ui.game;
    if (!game) return;
    const duration = ROUND_INTRO_MS / Math.max(0.5, gfx.dealSpeed);
    ui.intro = {
      game: game.roundIndex === 0,
      round: game.roundIndex + 1,
      title: roundTitle(currentRound(game)),
      start: performance.now(),
      duration,
    };
    render();
    window.clearTimeout(introTimer);
    introTimer = window.setTimeout(hideRoundIntro, duration);
  }
  function hideRoundIntro(): void {
    window.clearTimeout(introTimer);
    if (!ui.intro) return;
    ui.intro = null;
    render();
  }

  function abortDeal(): void {
    table.noTrump.clear();
    hideRoundIntro();
    players.clearActivity();
    dealSkipped = true;
    ui.dealing = false;
    table.holdForDeal(false);
    stage.director.snap('gameplay');
    // Новая партия — вид снова из-за стола, рука в веере.
    viewToken++;
    viewBusy = false;
    ui.cameraPref = 'bottom';
    table.handOnTable = false;
  }

  function skipDeal(): void {
    if (!ui.dealing) return;
    table.noTrump.clear();
    hideRoundIntro();
    players.clearActivity();
    dealSkipped = true;
    if (stage.director.mode === 'toTop') stage.director.snap('top');
    if (stage.director.mode === 'toGameplay') stage.director.snap('gameplay');
  }

  /** Двигает партию вперёд, пока не понадобится решение человека. */
  async function advance(): Promise<void> {
    if (working || ui.online) return;
    working = true;
    const mySession = session;
    const alive = () => mySession === session && ui.screen === 'game' && ui.game !== null;
    try {
      while (alive()) {
        const game = ui.game!;
        render();
        syncTable();
        save();
        // Выстрел показываем до конца — и раздачу, и ходы ботов он задерживает.
        await table.shotsDone();
        if (!alive()) break;

        if (game.phase === 'deal') {
          // Логика раздаёт сразу и не ждёт анимацию; анимация потом показывает готовый результат.
          // Стол (колода у раздающего) уже выставлен syncTable() выше — до раздачи.
          table.holdForDeal(true);
          dealCards(game);
          save();
          await dealIntro();
          if (!alive()) break;
          await dealOutro(alive);
          if (!alive()) break;
        } else if (game.phase === 'bidding' || game.phase === 'playing') {
          if (!automatic(game, game.turn)) break;
          const { turn, phase } = game;
          await sleep(BOT_DELAY);
          // На телефоне бросок может не успеть за паузу: ждём, пока прежняя карта ляжет на стол,
          // иначе два бота бросали одновременно.
          if (game.phase === 'playing') await waitForCards();
          if (!alive()) break;
          // Пока бот думал, человек применил предмет: ход мог перейти к другому или стреляют.
          if (game.turn !== turn || game.phase !== phase || table.dying.length > 0) continue;
          // За выбывшего человека бот играет на обычном уровне.
          const level: BotLevel | undefined = game.turn === HUMAN ? 'normal' : undefined;
          if (game.phase === 'bidding') {
            placeBid(game, game.turn, chooseBid(game, game.turn, level));
          } else {
            const move = chooseMove(game, game.turn, level);
            players.throwCard(seatOf(game, game.turn));
            table.throwFrom(seatOf(game, game.turn));
            playCard(game, game.turn, move.card, move.joker);
          }
        } else if (game.phase === 'trickEnd') {
          // Даём рассмотреть взятку (нажатие на стол ускоряет), потом она улетает к победителю.
          // Сначала последняя карта должна долететь до стола.
          await waitForCards();
          if (!alive()) break;
          await Promise.race([sleep(TRICK_DELAY), new Promise<void>((resolve) => (skipTrickWait = resolve))]);
          skipTrickWait = null;
          if (!alive()) break;
          players.nod(seatOf(game, game.trickWinner ?? 0));
          playTrickSound();
          await table.collectTrick(game.trickWinner ?? 0);
          if (!alive()) break;
          finishTrick(game);
        } else {
          break; // roundEnd и gameOver ждут кнопку в окне
        }
      }
    } catch (error) {
      console.error(error);
    } finally {
      // Если за это время началась новая партия, её состояние не трогаем.
      if (mySession === session) {
        working = false;
        ui.dealing = false;
        render();
        syncTable();
        armTurnTimer();
      }
    }
  }

  async function waitForCards(): Promise<void> {
    for (let i = 0; i < 200 && table.busy; i++) await sleep(50);
  }


  // ---------- Игра с друзьями (через сервер) ----------

  let net: Net | null = null;
  /** Состояния от сервера обрабатываем строго по очереди, чтобы успевали анимации. */
  const incoming: GameState[] = [];
  let processing = false;

  function lobbyError(key: string): void {
    ui.online = {
      status: 'ready',
      code: ui.online?.code ?? null,
      seats: ui.online?.seats ?? [],
      host: ui.online?.host ?? false,
      started: ui.online?.started ?? false,
      botLevel: ui.online?.botLevel ?? 'normal',
      bots: ui.online?.bots ?? 0,
      freeSeats: ui.online?.freeSeats ?? 0,
      slot: ui.online?.slot ?? 0,
      error: key,
    };
    render();
  }

  /** Код комнаты, в которой мы сейчас играем: после перезагрузки страницы вернёмся в неё. */
  const ROOM_KEY = 'painted-seven-room';
  /** Секрет места в этой комнате (выдаёт сервер): без него на своё место не вернуться. */
  const TOKEN_KEY = 'painted-seven-room-token';
  let roomToken = '';
  function rememberRoom(code: string | null, token?: string): void {
    if (!code) roomToken = '';
    else if (token) roomToken = token;
    try {
      if (code) localStorage.setItem(ROOM_KEY, code);
      else localStorage.removeItem(ROOM_KEY);
      if (!code) localStorage.removeItem(TOKEN_KEY);
      else if (token) localStorage.setItem(TOKEN_KEY, token);
    } catch {
      // хранилище недоступно — просто не вернёмся автоматически
    }
  }
  /** Секрет места, если мы входим в ту же комнату, где уже сидели. */
  function tokenFor(code: string): string | undefined {
    if (roomToken && ui.online?.code === code) return roomToken;
    try {
      if ((localStorage.getItem(ROOM_KEY) ?? '').toUpperCase() !== code) return undefined;
      return localStorage.getItem(TOKEN_KEY) ?? undefined;
    } catch {
      return undefined;
    }
  }
  function rememberedRoom(): string {
    try {
      return (localStorage.getItem(ROOM_KEY) ?? '').toUpperCase().slice(0, 5);
    } catch {
      return '';
    }
  }

  async function ensureNet(): Promise<Net | null> {
    if (net) return net;
    const url = serverUrl();
    if (!url) {
      lobbyError('err.noServer');
      return null;
    }
    ui.online = { status: 'connecting', code: null, seats: [], host: false, started: false, botLevel: 'normal', bots: 0, freeSeats: 0, slot: 0, error: null };
    render();
    try {
      net = await connect(url, { onMessage: onServerMessage, onClose: onServerClose });
      return net;
    } catch {
      lobbyError('err.connect');
      return null;
    }
  }

  /** Пока связи нет, действия никуда не уходят (и не превращаются в ходы одиночной игры). */
  const OFFLINE: Net = { send: () => undefined, close: () => undefined };
  /** Сколько пытаемся вернуться за стол сами (мс). */
  const RETURN_FOR = 90 * 1000;
  let returningNow = false;
  /** Зашли с другой вкладки: туда игру и отдали, назад не лезем. */
  let replaced = false;
  /** Ответ сервера на просьбу вернуть на место: true — вернул, false — такой игры больше нет. */
  let returnReply: ((ok: boolean) => void) | null = null;

  /** Связь моргнула посреди партии: стол остаётся на экране, а мы сами возвращаемся на своё место. */
  async function returnToTable(code: string): Promise<void> {
    if (returningNow) return;
    returningNow = true;
    net = OFFLINE;
    incoming.length = 0;
    ui.modal = { kind: 'none' };
    ui.linkLost = true;
    render();
    const mySession = session;
    const until = Date.now() + RETURN_FOR;
    let result: 'back' | 'gone' | 'failed' = 'failed';
    for (let attempt = 0; Date.now() < until && result === 'failed'; attempt++) {
      await sleep(Math.min(3000, 250 + attempt * 700));
      if (mySession !== session) break;
      try {
        const connection = await connect(serverUrl(), { onMessage: onServerMessage, onClose: onServerClose });
        if (mySession !== session) {
          connection.close();
          break;
        }
        const reply = new Promise<boolean | null>((resolve) => {
          returnReply = resolve;
          window.setTimeout(() => resolve(null), 8000);
        });
        net = connection;
        connection.send({ t: 'join', clientId: clientId(), code, name: displayName(ui.profile), skin: ui.profile.skin, token: tokenFor(code) });
        const ok = await reply;
        if (ok) result = 'back';
        else {
          connection.close();
          if (mySession === session) net = OFFLINE;
          if (ok === false) result = 'gone';
        }
      } catch {
        // сервер пока недоступен — пробуем ещё
      }
      returnReply = null;
    }
    returningNow = false;
    ui.linkLost = false;
    if (mySession !== session) return;
    if (result === 'back') return render();
    leaveOnline(result === 'gone');
    ui.screen = 'lobby';
    ui.joinCode = result === 'gone' ? '' : code;
    lobbyError(result === 'gone' ? 'err.gone' : 'err.lost');
  }

  function onServerClose(): void {
    if (returningNow) {
      net = OFFLINE;
      return; // следующую попытку сделает returnToTable
    }
    net = null;
    if (!ui.online) return;
    const code = ui.online.code;
    if (code && ui.online.started && ui.screen === 'game' && !replaced) {
      void returnToTable(code);
      return;
    }
    const why = replaced ? 'err.replaced' : 'err.lost';
    replaced = false;
    leaveOnline(false);
    ui.screen = 'lobby';
    ui.joinCode = code ?? ui.joinCode;
    lobbyError(why);
  }

  function onServerMessage(message: ServerMessage): void {
    if (message.t === 'pong') return;
    if (message.t === 'said') return; // окна разговора на сайте нет: фразы показывает программа для Windows
    if (message.t === 'error') {
      if (message.message === 'err.replaced') replaced = true;
      if (returnReply && message.message === 'err.cannotJoin') return returnReply(false);
      // Комнаты больше нет (сервер перезапустился) или партия ушла без нас — не пытаемся вернуться.
      if (message.message === 'err.noRoom' || message.message === 'err.started' || message.message === 'err.cannotJoin') {
        rememberRoom(null);
      }
      if (ui.screen === 'lobby') lobbyError(message.message);
      else if (message.message.startsWith('item.')) showNotice(tKey(message.message)); // предмет отклонён сервером
      else console.error(message.message);
      return;
    }
    if (message.t === 'dealSkipped') {
      // Кто-то за столом пропустил раздачу — у нас она тоже заканчивается сразу.
      skipDeal();
      if (!message.self) showNotice(t('deal.skippedBy', { name: escapeHtml(personName(String(message.name ?? ''), false)) }));
      return;
    }
    if (message.t === 'room') {
      rememberRoom(message.code, message.token);
      ui.online = {
        status: 'ready',
        code: message.code,
        seats: message.seats,
        host: message.host,
        started: message.started,
        botLevel: message.botLevel,
        bots: message.bots,
        freeSeats: message.freeSeats ?? 0,
        slot: message.slot ?? 0,
        error: null,
      };
      if (ui.screen !== 'wardrobe') render(); // лобби и окно итогов показывают, кто готов (а палитру гардероба не закрываем)
      return;
    }
    clockOffset = message.now - Date.now();
    returnReply?.(true);
    incoming.push(message.game);
    void processIncoming();
  }

  /** Показать очередное состояние от сервера, проиграв нужные анимации. */
  async function processIncoming(): Promise<void> {
    if (processing) return;
    processing = true;
    working = true;
    const mySession = session;
    try {
      while (incoming.length > 0 && mySession === session) {
        const next = incoming.shift()!;
        const previous = ui.screen === 'game' ? ui.game : null;

        // Взятка сыграна и на сервере уже забрана — показываем, как она улетает.
        if (previous?.phase === 'trickEnd' && !(next.phase === 'trickEnd' && JSON.stringify(next.trick) === JSON.stringify(previous.trick))) {
          players.nod(seatOf(previous, previous.trickWinner ?? 0));
          playTrickSound();
          await table.collectTrick(previous.trickWinner ?? 0);
        }
        if (previous && next.trick.length > previous.trick.length) {
          players.throwCard(seatOf(next, next.trick[next.trick.length - 1].player));
          table.throwFrom(seatOf(next, next.trick[next.trick.length - 1].player));
        }
        // Штраф за просроченный ход — сообщаем тому, кого оштрафовали.
        if (previous && next.penalties[HUMAN] < previous.penalties[HUMAN] && next.roundIndex === previous.roundIndex) {
          playPenaltySound();
          showNotice(t('timer.penalty', { n: next.settings.timeoutPenalty }));
        }
        const dealtNow = next.dealt && next.phase !== 'roundEnd' && next.phase !== 'gameOver' && (!previous || !previous.dealt || previous.roundIndex !== next.roundIndex);

        if (ui.screen !== 'game') firstDeal = true; // только что сели за стол в комнате
        ui.game = next;
        ui.screen = 'game';
        if (previous && previous.turn !== next.turn) ui.selected = null;

        if (next.phase === 'deal') {
          // Сервер скоро раздаст: колода у раздающего, камера уходит наверх, раздающий тасует.
          syncTable();
          await table.shotsDone();
          if (mySession !== session) break;
          await dealIntro();
        } else if (dealtNow) {
          // Сервер раздал — показываем раздачу по одной карте (подъём и тасовку, если их ещё не было).
          // Колода уже у раздающего (она переехала к нему в конце прошлого раунда).
          table.holdForDeal(true);
          await dealIntro();
          if (mySession !== session) break;
          await dealOutro(() => mySession === session);
        } else {
          ui.dealing = false;
          render();
          syncTable();
          await table.shotsDone();
        }
      }
    } finally {
      processing = false;
      if (mySession === session) {
        working = false;
        render();
        syncTable();
      }
    }
  }

  /** Выйти из комнаты. `forget` — игрок ушёл сам (а не потерял связь): больше не возвращаем его. */
  function leaveOnline(forget = true): void {
    if (forget) rememberRoom(null);
    net?.send({ t: 'leave' });
    net?.close();
    net = null;
    incoming.length = 0;
    ui.online = null;
    skins = [];
    seatedKey = '';
    table.resetItems();
    stage.setRoomSeat(0);
    session++;
    abortDeal();
    working = false;
  }

  // ---------- Действия человека ----------

  /** Действие человека в одиночной игре: выполнить и продолжить партию. */
  function act(action: () => void): void {
    try {
      action();
    } catch (error) {
      console.error(error); // нелегальное действие движок отклоняет — состояние не портится
    }
    ui.selected = null;
    window.clearTimeout(turnTimer);
    void advance();
  }

  /** Применить предмет: по сети — просьба серверу (он проверит), с ботами — сразу в партии. */
  function requestItem(request: ItemRequest): void {
    const game = ui.game;
    ui.modal = { kind: 'none' };
    if (!game) return;
    if (net) {
      net.send({ t: 'useItem', request });
      render();
      return;
    }
    try {
      const waiting = game.items?.waiting?.length ?? 0;
      const { turn, phase } = game;
      useItem(game, HUMAN, request);
      playClickSound();
      if ((game.items?.waiting?.length ?? 0) > waiting) showNotice(t('item.willWork'));
      // Пистолет или конверт могли передвинуть ход: дальше партию ведёт advance.
      if (game.turn !== turn || game.phase !== phase) ui.selected = null;
    } catch (error) {
      showNotice(tKey(error instanceof Error ? error.message : String(error)));
    }
    render();
    syncTable();
    if (!working) void advance();
  }

  function myTurnToPlay(): GameState | null {
    const game = ui.game;
    return game && !working && game.phase === 'playing' && game.turn === HUMAN && !game.autoPlay[HUMAN] ? game : null;
  }

  /** Нажатие на карту в руке: первое выбирает, второе ходит. */
  function tapCard(label: string): void {
    const game = myTurnToPlay();
    if (!game) return;
    if (isBlindPlay(game, HUMAN)) {
      // Повязка в «Минусах» и «Плюсах»: выбираю место, а не карту.
      const slot = Number(label.slice(2));
      if (!label.startsWith('b:') || !blindSlots(game, HUMAN)[slot]) return;
      if (ui.selected !== label) {
        ui.selected = label;
        playSlideSound();
        render();
        syncTable();
        return;
      }
      table.takeBlind(slot);
      if (net) {
        ui.selected = null;
        net.send({ t: 'playBlind', slot });
      } else act(() => playBlind(game, HUMAN, slot));
      return;
    }
    const card = legalCardsFor(game, HUMAN).find((c) => cardLabel(c) === label);
    if (!card) return; // этой картой сейчас ходить нельзя
    if (ui.selected !== label) {
      ui.selected = label;
      playSlideSound();
      render();
      syncTable();
      return;
    }
    if (isJoker(card)) {
      ui.modal = { kind: 'joker', mode: null, pickSuit: false }; // сначала спросим, как сыграть джокер
      render();
      return;
    }
    if (net) {
      ui.selected = null;
      net.send({ t: 'play', card });
      return;
    }
    act(() => playCard(game, HUMAN, card));
  }

  function playJoker(mode: JokerMode, demand?: JokerDemand, suit?: Suit, show?: Suit): void {
    const game = myTurnToPlay();
    const card = game?.hands[HUMAN].find(isJoker);
    ui.modal = { kind: 'none' };
    if (!game || !card) return;
    const joker = { mode, demand, suit, show: show ?? (demand === 'suit' ? suit : undefined) };
    if (net) {
      ui.selected = null;
      net.send({ t: 'play', card, joker });
      return;
    }
    act(() => playCard(game, HUMAN, card, joker));
  }

  function startGame(game: GameState, tableSkins: (Skin | null)[]): void {
    skins = tableSkins.map((skin) => (skin ? sanitizeSkin(skin) : null));
    seatedKey = '';
    reactions.reset();
    table.resetItems(); // события предметов прошлой партии больше не считаются показанными
    seatPlayers(game);
    session++;
    abortDeal();
    firstDeal = true; // сели за стол — первая раздача с плавным «садимся»
    working = false;
    lastTrickLength = game.trick.length;
    ui.game = game;
    ui.screen = 'game';
    ui.modal = { kind: 'none' };
    ui.selected = null;
    stage.resetView();
    void advance();
  }

  function setModal(kind: 'rules' | 'guide' | 'sheet' | 'quit' | 'settings' | 'play'): void {
    ui.modal = { kind };
    render();
  }

  function handleAction(action: string, value: string): void {
    const game = ui.game;
    switch (action) {
      case 'start': {
        // С каждой новой игрой у ботов новые имена и внешность; имя соответствует полу персонажа.
        // Боты — любые персонажи, разные за одним столом. Цвета в каждой игре новые, но только из палитр
        // ботов; хранятся во внешности за столом, поэтому до конца партии не меняются.
        const botSkins = botTable(3);
        const genders = botSkins.map((skin) => skin.gender);
        const myName = displayName(ui.profile);
        const names = pickBotNames(genders, [myName]);
        // Игрока кидает на случайное место за столом: от него зависит, куда он смотрит в комнате.
        const mySeat = Math.floor(Math.random() * 4);
        const layout = [0, 1, 2, 3].map((i) => (mySeat + i) % 4);
        startGame(createGame({ settings: ui.settings, playerNames: [ui.profile.name.trim(), ...names], layout }), [
          ui.profile.skin,
          ...botSkins,
        ]);
        break;
      }
      case 'continue': {
        const saved = load<SavedTable>(SAVE_KEY);
        if (saved) {
          saved.game.turnStartedAt = 0; // время на ход начинается заново, когда партию продолжили
          startGame(saved.game, saved.skins);
        }
        break;
      }
      case 'to-menu':
        if (ui.online) leaveOnline();
        session++;
        abortDeal();
        working = false;
        window.clearTimeout(turnTimer);
        ui.screen = 'menu';
        ui.modal = { kind: 'none' };
        marker.show(null);
        stage.resetView();
        render();
        break;
      case 'language':
        setLanguage(value as Language);
        break;
      case 'reset-view':
        stage.resetView();
        break;
      case 'sit':
        net?.send({ t: 'sit', seat: Number(value) });
        break;
      case 'sit-random':
        net?.send({ t: 'sit' });
        break;
      case 'skip-deal':
        skipDeal();
        // В сетевой игре раздача пропускается у всех (сервер сообщит, кто пропустил).
        net?.send({ t: 'skipDeal' });
        break;
      case 'toggle-top-view':
        // Стол сверху ⇄ мои карты — плавным переходом, в любой момент (и во время раздачи).
        // Выбор держится, пока игрок сам не переключит обратно.
        if (ui.screen !== 'game') break;
        void switchView(ui.topView ? 'bottom' : 'top');
        break;
      case 'open-wardrobe':
        // Из комнаты друзей — тоже сюда: место за столом остаётся за мной.
        wardrobeBack = ui.screen === 'lobby' ? 'lobby' : 'menu';
        ui.screen = 'wardrobe';
        render();
        break;
      case 'close-wardrobe':
        ui.screen = wardrobeBack;
        // В комнате друзей новый персонаж и имя сразу видны всем.
        if (wardrobeBack === 'lobby' && net && ui.online?.code && !ui.online.started) {
          const { code } = ui.online;
          net.send({ t: 'join', clientId: clientId(), code, name: displayName(ui.profile), skin: ui.profile.skin, token: tokenFor(code) });
        }
        render();
        break;
      case 'look-model': {
        // Свой персонаж: мужчина или девушка, у каждого свои цвета.
        ui.profile = { ...ui.profile, ...withLook(value, ui.profile.looks) };
        saveProfile(ui.profile);
        wardrobe?.setSkin(ui.profile.skin);
        render();
        break;
      }
      case 'look-reset': {
        const model = lookOf(ui.profile.skin.model).model;
        ui.profile = { ...ui.profile, ...withLook(model, { ...ui.profile.looks, [model]: {} }) };
        saveProfile(ui.profile);
        wardrobe?.setSkin(ui.profile.skin);
        render();
        break;
      }
      case 'open-play':
        setModal('play');
        break;
      case 'open-lobby':
        ui.modal = { kind: 'none' };
        ui.screen = 'lobby';
        ui.online = null;
        render();
        break;
      case 'leave-lobby':
        leaveOnline();
        ui.screen = 'menu';
        render();
        break;
      case 'create-room':
        void ensureNet().then((connection) =>
          connection?.send({
            t: 'create',
            clientId: clientId(),
            name: displayName(ui.profile),
            skin: ui.profile.skin,
            settings: ui.settings,
          }),
        );
        break;
      case 'join-room':
        if (ui.joinCode.length < 5) {
          lobbyError('err.codeLength');
          break;
        }
        void ensureNet().then((connection) =>
          connection?.send({
            t: 'join',
            clientId: clientId(),
            code: ui.joinCode,
            name: displayName(ui.profile),
            skin: ui.profile.skin,
            token: tokenFor(ui.joinCode),
          }),
        );
        break;
      case 'start-room':
        net?.send({ t: 'start' });
        break;
      case 'copy-link': {
        const link = root.querySelector<HTMLInputElement>('[data-room-link]')?.value ?? '';
        void navigator.clipboard?.writeText(link).then(() => {
          ui.linkCopied = true;
          render();
        });
        break;
      }
      case 'open-rules':
      case 'open-guide':
      case 'open-sheet':
      case 'open-quit':
      case 'open-settings':
        setModal(action.slice(5) as 'rules' | 'guide' | 'sheet' | 'quit' | 'settings');
        break;
      case 'toggle-combos':
        ui.combosOpen = !ui.combosOpen;
        ui.comboToast = null; // плашка с названиями больше не нужна: их видно в панели
        render();
        break;
      case 'close-modal':
        ui.modal = { kind: 'none' };
        render();
        break;
      case 'bid':
        if (!game || working) break;
        if (net) net.send({ t: 'bid', bid: Number(value) });
        else act(() => placeBid(game, HUMAN, Number(value)));
        break;
      case 'joker-mode': {
        const mode = value as JokerMode;
        // Если это заход — спросим ещё, что потребовать у остальных (и какую масть показать).
        if (game && jokerDemandsFor(game).length > 0) {
          ui.modal = { kind: 'joker', mode, pickSuit: false };
          render();
        } else if (game && game.trick.length === 0) {
          ui.modal = { kind: 'joker', mode, pickSuit: false, showFor: '' };
          render();
        } else {
          playJoker(mode);
        }
        break;
      }
      case 'joker-demand':
        if (ui.modal.kind !== 'joker' || !ui.modal.mode) break;
        if (value === 'suit') {
          ui.modal = { kind: 'joker', mode: ui.modal.mode, pickSuit: true }; // сначала выберем масть
          render();
        } else if (value === 'trump') {
          playJoker(ui.modal.mode, 'trump', undefined, game?.trump ?? undefined); // масть эффекта — козырь
        } else {
          // Без требования, самая сильная или самая слабая — спросим, какую масть показать.
          ui.modal = { kind: 'joker', mode: ui.modal.mode, pickSuit: false, showFor: (value as JokerDemand) || '' };
          render();
        }
        break;
      case 'joker-show':
        if (ui.modal.kind === 'joker' && ui.modal.mode && ui.modal.showFor !== undefined) {
          playJoker(ui.modal.mode, ui.modal.showFor || undefined, undefined, value as Suit);
        }
        break;
      case 'item': {
        // Предмет: на противника или сигара — сначала окно выбора; остальные — сразу.
        const item = value as ItemId;
        const pickCard = item === 'ITEM_ENVELOPE' && !!game && stashesCard(game) && !isBlindPlay(game, HUMAN);
        if (needsTarget(item) || item === 'ITEM_CIGAR' || pickCard) {
          ui.modal = { kind: 'item', item };
          render();
        } else {
          requestItem({ item });
        }
        break;
      }
      case 'item-target':
        if (ui.modal.kind === 'item') requestItem({ item: ui.modal.item, target: Number(value) });
        break;
      case 'item-card': {
        const card = game?.hands[HUMAN][Number(value)];
        if (ui.modal.kind === 'item' && card) requestItem({ item: ui.modal.item, card });
        break;
      }
      case 'item-option':
        if (ui.modal.kind === 'item') requestItem({ item: ui.modal.item, option: value === '1' ? 1 : -1 });
        break;
      case 'item-offer': {
        // Награда при полном запасе: отдать свой предмет за новый или отказаться («none»).
        if (!game) break;
        const discard = value === 'none' ? null : (value as ItemId);
        if (net) net.send({ t: 'itemOffer', discard });
        else {
          try {
            respondOffer(game, HUMAN, discard);
            playClickSound();
          } catch (error) {
            showNotice(tKey(error instanceof Error ? error.message : String(error)));
          }
        }
        render();
        syncTable();
        break;
      }
      case 'dev-give-item':
        // Только при разработке (?devitems): выдать себе предмет.
        if (!DEV_ITEMS || !game) break;
        if (net) net.send({ t: 'devGiveItem', item: value });
        else {
          try {
            giveItem(game, HUMAN, value as ItemId);
          } catch (error) {
            showNotice(tKey(error instanceof Error ? error.message : String(error)));
          }
          render();
        }
        break;
      case 'joker-suit':
        if (ui.modal.kind === 'joker' && ui.modal.mode) playJoker(ui.modal.mode, 'suit', value as Suit);
        break;
      case 'next-round':
        if (net) {
          net.send({ t: 'ready' }); // с друзьями раунд начнётся, когда готовы все
        } else if (game) {
          ui.modal = { kind: 'none' };
          act(() => nextRound(game));
        }
        break;
      default:
        break;
    }
  }

  // Браузер разрешает звук только после первого нажатия человека.
  window.addEventListener('pointerdown', unlockSound, { passive: true });

  // Один обработчик на весь интерфейс: ищем ближайший элемент с data-action.
  root.addEventListener('click', (event) => {
    const element = (event.target as HTMLElement).closest<HTMLElement>('[data-action]');
    if (!element || (element as HTMLButtonElement).disabled) return;
    // Звук по смыслу кнопки: заказ — колокольчик, выход в меню — «блип», остальное — фишка о стол.
    const action = element.dataset.action ?? '';
    if (action === 'bid') playBidSound();
    else if (action === 'to-menu' || action === 'leave-lobby' || action === 'close-wardrobe') playBackSound();
    else playClickSound();
    handleAction(element.dataset.action ?? '', element.dataset.value ?? '');
  });

  // Нажатия на 3D-сцену: выбор карты в руке или ускорение показа взятки.
  stage.canvas.addEventListener('click', (event) => {
    if (stage.consumeDrag()) return; // это было вращение камеры, а не нажатие
    if (ui.screen !== 'game' || ui.modal.kind !== 'none') return;
    if (skipTrickWait) {
      skipTrickWait();
      return;
    }
    const label = table.pick(event.clientX, event.clientY);
    if (label) {
      tapCard(label);
    } else if (ui.selected) {
      ui.selected = null; // нажали мимо — снимаем выбор
      render();
      syncTable();
    }
  });

  // Поворот камеры начинается только не с карты руки (с карты — перестановка).
  stage.orbit.canRotate = (x, y) => ui.screen !== 'game' || table.pick(x, y) === null;

  // Перестановка карт в руке: зажать карту и тянуть влево или вправо.
  let dragging: { label: string; startX: number; moved: boolean } | null = null;
  stage.canvas.addEventListener('pointerdown', (event) => {
    if (ui.screen !== 'game' || ui.modal.kind !== 'none' || event.button !== 0) return;
    const label = table.pick(event.clientX, event.clientY);
    dragging = label && !label.startsWith('b:') ? { label, startX: event.clientX, moved: false } : null;
  });
  stage.canvas.addEventListener('pointermove', (event) => {
    if (!dragging) return;
    if (!dragging.moved && Math.abs(event.clientX - dragging.startX) < 14) return;
    dragging.moved = true;
    const positions = table.handScreenX();
    const others = positions.filter((p) => p.label !== dragging!.label);
    // Новое место — сколько других карт левее пальца.
    const index = others.filter((p) => p.x < event.clientX).length;
    const order = others.map((p) => p.label);
    order.splice(index, 0, dragging.label);
    if (order.join() !== positions.map((p) => p.label).join()) {
      handOrder = order;
      syncTable();
    }
  });
  const stopDragging = () => {
    if (dragging?.moved) playSlideSound();
    dragging = null;
  };
  stage.canvas.addEventListener('pointerup', stopDragging);
  stage.canvas.addEventListener('pointercancel', stopDragging);

  // Наведение мыши: карта, которой можно ходить, приподнимается.
  stage.canvas.addEventListener('pointermove', (event) => {
    if (ui.screen !== 'game' || event.pointerType === 'touch') return;
    const hovered = myTurnToPlay() ? table.pick(event.clientX, event.clientY) : null;
    table.hovered = hovered;
    stage.canvas.style.cursor = hovered ? 'pointer' : '';
  });

  // Поля ввода: имя игрока и код комнаты; ползунки громкости.
  root.addEventListener('input', (event) => {
    const element = event.target as HTMLInputElement;
    if (element.dataset?.joinCode !== undefined) {
      ui.joinCode = element.value.toUpperCase().slice(0, 5);
    } else if (element.dataset?.profile === 'name') {
      ui.profile = { ...ui.profile, name: element.value };
      saveProfile(ui.profile);
    } else if (element.dataset?.lookColor || element.dataset?.lookSkin !== undefined) {
      // Цвет вещи или кожи: сразу в окошке, без перерисовки страницы (иначе палитра закрылась бы).
      const model = lookOf(ui.profile.skin.model).model;
      const color = element.dataset.lookColor ? parseInt(element.value.slice(1), 16) : skinAt(Number(element.value) / 100);
      const key = element.dataset.lookColor ?? 'skin';
      ui.profile = { ...ui.profile, ...withLook(model, { ...ui.profile.looks, [model]: { ...ui.profile.looks[model], [key]: color } }) };
      saveProfile(ui.profile);
      wardrobe?.setSkin(ui.profile.skin);
    } else if (element.dataset?.gfx === 'musicVolume' || element.dataset?.gfx === 'sfxVolume') {
      // Громкость применяется сразу, пока тянут ползунок.
      gfx[element.dataset.gfx as 'musicVolume' | 'sfxVolume'] = Number(element.value);
      const label = root.querySelector(`[data-value-of="${element.dataset.gfx}"]`);
      if (label) label.textContent = element.value;
      applySoundSettings();
      saveGfx();
    }
  });

  // Выпадающие списки: правила партии, язык, звук и графика, сложность ботов в комнате.
  root.addEventListener('change', (event) => {
    const element = event.target as HTMLSelectElement;
    const data = element.dataset ?? {};
    if (data.language !== undefined) {
      setLanguage(element.value as Language);
      return;
    }
    if (data.roomLevel !== undefined) {
      net?.send({ t: 'config', botLevel: element.value as BotLevel });
      return;
    }
    if (data.roomBots !== undefined) {
      net?.send({ t: 'config', bots: Number(element.value) });
      return;
    }
    if (data.gfx) {
      if (data.gfx === 'music') gfx.music = element.value === 'true';
      if (data.gfx === 'sfx') gfx.sfx = element.value === 'true';
      if (data.gfx === 'bloom') gfx.bloom = element.value === 'true';
      if (data.gfx === 'quality') gfx.quality = element.value === 'low' || element.value === 'medium' ? element.value : 'high';
      if (data.gfx === 'pixelScale') gfx.pixelScale = Number(element.value);
      if (data.gfx === 'dealSpeed') gfx.dealSpeed = Number(element.value);
      if (data.gfx === 'musicVolume' || data.gfx === 'sfxVolume') return; // ползунки обработаны выше
      applySoundSettings();
      saveGfx();
      stage.applySettings();
      render();
      return;
    }
    const key = data.setting as keyof RuleSettings | undefined;
    if (!key) return;
    const raw = element.value;
    const value = raw === 'true' ? true : raw === 'false' ? false : /^-?\d+$/.test(raw) ? Number(raw) : raw;
    ui.settings = { ...ui.settings, [key]: value };
    store(SETTINGS_KEY, ui.settings);
  });

  // Смена языка: перерисовать интерфейс и буквы рангов на картах.
  onLanguageChange(() => {
    document.documentElement.lang = getLanguage();
    repaintCardAtlas();
    render();
  });

  // Для проверки из консоли браузера.
  if (import.meta.env.DEV) {
    Object.assign(window, { paintedSeven: { ui, table, players, stage, tapCard, isWorking: () => working } });
  }

  // Открыли ссылку-приглашение (?room=КОД) — сразу показываем вход в комнату.
  // Перезагрузили страницу посреди сетевой игры — сразу возвращаемся на своё место.
  const returning = !ui.joinCode && rememberedRoom();
  if (returning) ui.joinCode = returning;
  if (ui.joinCode) ui.screen = 'lobby';
  render();
  if (returning) handleAction('join-room', '');
}
