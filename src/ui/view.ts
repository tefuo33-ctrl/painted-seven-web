// Интерфейс поверх 3D-сцены: меню, гардероб, лобби, таблички игроков, подсказки, окна.
// Здесь только HTML-строки. Правила берутся из движка (src/engine), тексты — из переводов (src/i18n).

import {
  type GameState,
  type ItemId,
  type RecipeHit,
  ITEM_IDS,
  MAX_ITEMS,
  isBidHidden,
  isBlindfolded,
  isDead,
  isBlindPlay,
  changesTricks,
  isPressed,
  itemBlock,
  needsTarget,
  rewardCount,
  type JokerDemand,
  type JokerMode,
  type RoundSpec,
  type RuleSettings,
  type Suit,
  SUITS,
  SUIT_SYMBOL,
  cardLabel,
  bidBan,
  currentRound,
  hasBidding,
  isJoker,
  jokerDemandsFor,
  leadSuit,
  legalCardsFor,
  requestedCards,
  totals,
  winners,
} from '../engine';
import { type Language, type TextKey, LANGUAGES, cardsCount, getLanguage, personName, rankLetter, t, tKey } from '../i18n';
import type { SeatInfo } from '../net/protocol';
import { cardImage } from '../three/cardAtlas';
import { seatOfPlayer } from '../three/tableState';
import { DEAL_SPEEDS, gfx, hex } from '../three/gfx';
import { type Skin, LOOKS, lookOf, skinGradient, skinPosition } from '../shared/skin';
import type { Profile } from './profile';
import { suitIconSvg } from './suitIcons';
import { itemIcon } from '../three/itemIcons';
import { portrait, tablePicture } from '../three/portraits';
import { RECIPE_COLOR } from '../shared/recipeColors';
import { itemsGuideHtml } from './itemsGuide';

export const HUMAN = 0;

/** Что сейчас открыто поверх стола. */
export type Modal =
  | { kind: 'none' }
  | { kind: 'sheet' }
  | { kind: 'rules' }
  | { kind: 'guide' }
  | { kind: 'quit' }
  | { kind: 'settings' }
  | { kind: 'play' }
  /** Мои комбинации в этом раунде: карты, правило и что за них будет. */
  /** Предмет: выбрать цель (противника) или направление сигары. */
  | { kind: 'item'; item: ItemId }
  | { kind: 'joker'; mode: JokerMode | null; pickSuit: boolean; showFor?: JokerDemand | '' };

export interface OnlineState {
  status: 'connecting' | 'ready';
  code: string | null;
  seats: (SeatInfo | null)[];
  host: boolean;
  started: boolean;
  botLevel: RuleSettings['botLevel'];
  bots: number;
  freeSeats: number;
  /** Моё место за столом (0…3) до начала игры: от него отсчитывается список мест. */
  slot: number;
  /** Ключ перевода или готовый текст ошибки. */
  error: string | null;
}


export interface UiState {
  screen: 'menu' | 'game' | 'lobby' | 'wardrobe';
  /** Подсветка ячейки с только что полученным предметом (номер ячейки и когда началась). */
  itemFlash?: { slot: number; start: number } | null;
  /** Когда я надел розовые очки (performance.now): экран ненадолго розовеет. */
  pinkTint?: number | null;
  /** Связь пропала, сами возвращаемся за стол. */
  linkLost?: boolean;
  /** Когда в меня попали (performance.now): по экрану брызги. */
  shotAt?: number | null;
  /** В кого выстрел ещё только показывают (места): на табличке они пока живы. */
  dying?: number[];
  /** Когда показать, что я узнал предметом (performance.now): после анимации, а не раньше неё. */
  revealAt?: number;
  /** Когда нашлись комбинации (performance.now): плашка на пару секунд разворачивается сама. */
  comboToast?: number | null;
  /** Открыта панель «Комбинации»: карты комбинаций в руке светятся, пока она открыта. */
  combosOpen?: boolean;
  /** Игра с друзьями: состояние комнаты (null — играем одни против ботов). */
  online: OnlineState | null;
  /** Код комнаты, который человек вводит сам. */
  joinCode: string;
  linkCopied: boolean;
  game: GameState | null;
  profile: Profile;
  settings: RuleSettings;
  hasSave: boolean;
  modal: Modal;
  /** Выбранная карта в руке (первое нажатие выбирает, второе — ходит). */
  selected: string | null;
  /** Идёт анимация (раздача, сбор взятки) — подсказка это учитывает. */
  dealing: boolean;
  /** Камера сейчас смотрит на стол сверху (сама или по выбору игрока). */
  topView: boolean;
  /**
   * Как игрок хочет смотреть: 'auto' — камера сама уходит наверх при раздаче и пока ходят
   * другие; 'top' — всегда сверху; 'bottom' — всегда от своих глаз. Выбор держится, пока
   * игрок не вернёт «авто», и анимации его не сбрасывают.
   */
  /** Вид, который игрок выбрал сам: стол сверху или свои карты. Сама камера его не меняет. */
  cameraPref: 'top' | 'bottom';
  /** Игрок повернул камеру — показываем кнопку «вернуть вид». */
  viewChanged: boolean;
  /** Короткое сообщение поверх стола (например, о штрафе за время). */
  notice: string | null;
  /** Надпись на весь экран в начале раунда (в первом — с названием игры), пока раздающий тасует. */
  intro: { game: boolean; round: number; title: string; start: number; duration: number } | null;
}

function signed(n: number): string {
  // Только настоящие числа: что бы ни пришло с сервера, в страницу попадают лишь цифры.
  if (typeof n !== 'number' || !Number.isFinite(n)) return '0';
  return n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0';
}

/** Число с настоящим знаком «минус». */
function plain(n: number): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '0';
  return n < 0 ? `−${Math.abs(n)}` : String(n);
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

function suitHtml(suit: Suit): string {
  const red = suit === 'diamonds' || suit === 'hearts';
  return `<span class="suit ${red ? 'red' : 'black'} suit-${suit}" role="img" aria-label="${SUIT_SYMBOL[suit]}">${suitIconSvg(suit)}</span>`;
}

/** Название раунда на языке интерфейса: «5 карт», «Без козыря», … */
export function roundTitle(spec: RoundSpec): string {
  switch (spec.mode) {
    case 'normal':
      return cardsCount(spec.cards);
    case 'noTrump':
      return t('round.noTrump');
    case 'dark':
      return t('round.dark');
    case 'minus':
      return t('round.minus');
    case 'plus':
      return t('round.plus');
  }
}

/** Имя игрока для показа: своё пустое имя — «Вы», чужое — «Игрок». */
function playerName(game: GameState, player: number): string {
  return escapeHtml(personName(game.playerNames[player] ?? '', player === HUMAN));
}

// ---------- Выпадающие списки ----------

function selectHtml(attribute: string, label: string, options: [string, string][], current: string): string {
  const items = options
    .map(([value, text]) => `<option value="${value}" ${value === current ? 'selected' : ''}>${text}</option>`)
    .join('');
  return `<label class="setting"><span>${label}</span><select ${attribute}>${items}</select></label>`;
}

function ruleSelect(key: keyof RuleSettings, label: string, options: [string, string][], settings: RuleSettings): string {
  return selectHtml(`data-setting="${key}"`, label, options, String(settings[key]));
}

function botLevelOptions(): [string, string][] {
  return [
    ['easy', t('bot.easy')],
    ['normal', t('bot.normal')],
    ['hard', t('bot.hard')],
    ['expert', t('bot.expert')],
  ];
}

function languageSwitchHtml(): string {
  const current = getLanguage();
  const buttons = (Object.keys(LANGUAGES) as Language[])
    .map((code) => `<button class="btn lang ${code === current ? 'active' : ''}" data-action="language" data-value="${code}" title="${LANGUAGES[code].name}">${LANGUAGES[code].short}</button>`)
    .join('');
  return `<div class="lang-switch">${buttons}</div>`;
}

// ---------- Главное меню ----------

function menuHtml(ui: UiState): string {
  const s = ui.settings;
  return `<div class="menu">
    ${languageSwitchHtml()}
    <h1 class="logo" aria-label="Painted Seven"><span>PAINTED</span> <span>SEVEN</span></h1>
    <div class="menu-card">
      <button class="btn primary" data-action="open-play">${t('menu.play')}</button>
      <button class="btn" data-action="open-wardrobe">${t('menu.wardrobe')}</button>
      <div class="menu-row">
        <button class="btn" data-action="open-settings">${t('menu.settings')}</button>
        <button class="btn" data-action="open-rules">${t('menu.rules')}</button>
      </div>
      <button class="btn" data-action="open-guide">${t('menu.guide')}</button>
      <details class="settings">
        <summary>${t('menu.ruleSettings')}</summary>
        ${ruleSelect('gameLength', t('rule.length'), [
          ['full', t('rule.length.full')],
          ['short', t('rule.length.short')],
        ], s)}
        ${ruleSelect('botLevel', t('rule.bots'), botLevelOptions(), s)}
        ${ruleSelect('map', t('rule.map'), [
          ['random', t('rule.map.random')],
          ['sunset', t('rule.map.sunset')],
          ['night', t('rule.map.night')],
        ], s)}
        ${ruleSelect('turnSeconds', t('rule.timer'), [
          ['30', t('rule.timer.seconds', { n: 30 })],
          ['60', t('rule.timer.seconds', { n: 60 })],
          ['0', t('rule.timer.off')],
        ], s)}
        ${ruleSelect('items', t('rule.items'), [
          ['true', t('rule.items.on')],
          ['false', t('rule.items.off')],
        ], s)}
        ${ruleSelect('onlineItems', t('rule.onlineItems'), [
          ['true', t('rule.items.on')],
          ['false', t('rule.items.off')],
        ], s)}
        ${ruleSelect('forbidSumEqualsCards', t('rule.sum'), [
          ['true', t('rule.sum.forbidden')],
          ['false', t('rule.sum.allowed')],
        ], s)}
        ${ruleSelect('maxPassesInRow', t('rule.passes'), [
          ['2', t('rule.passes.limit', { n: 2 })],
          ['0', t('rule.passes.any')],
        ], s)}
        ${ruleSelect('underbidRule', t('rule.underbid'), [
          ['perMissing', t('rule.underbid.missing')],
          ['perBid', t('rule.underbid.bid')],
        ], s)}
        ${ruleSelect('zeroBidPoints', t('rule.zero'), [
          ['0', t('rule.points', { n: 0 })],
          ['5', t('rule.points', { n: '+5' })],
          ['10', t('rule.points', { n: '+10' })],
        ], s)}
        ${ruleSelect('minusStarBonus', t('rule.minusStar'), [
          ['20', '+20'],
          ['50', '+50'],
          ['100', '+100'],
        ], s)}
        ${ruleSelect('jokerRequests', t('rule.jokerDemand'), [
          ['true', t('rule.allowed')],
          ['false', t('rule.forbidden')],
        ], s)}
        <p class="hint">${t('menu.settingsNote')}</p>
      </details>
    </div>
  </div>`;
}

// ---------- Гардероб ----------

/** Гардероб: слева (на телефоне — сверху) персонаж, справа (снизу) — кто он и цвета его вещей. */
function wardrobeHtml(ui: UiState): string {
  const { skin, looks } = ui.profile;
  const look = lookOf(skin.model);
  const colors = looks[look.model] ?? {};
  const characters = LOOKS.map(
    (item) =>
      `<button class="btn seg ${item.model === look.model ? 'active' : ''}" data-action="look-model" data-value="${item.model}">${t(item.name)}</button>`,
  ).join('');
  const pickers = look.keys
    .map((key) => {
      const color = colors[key] ?? look.defaults[key] ?? 0;
      const label = t(`color.${key}` as TextKey);
      if (key === 'skin') {
        // Кожа — только по шкале естественных оттенков (не любой цвет).
        return `<label class="skin-pick"><span>${label}</span><input type="range" min="0" max="100" step="1" data-look-skin value="${Math.round(skinPosition(color) * 100)}" style="background:${skinGradient()}" /></label>`;
      }
      return `<label class="color-pick"><input type="color" data-look-color="${key}" value="${hex(color)}" /><span>${label}</span></label>`;
    })
    .join('');
  return `<div class="wardrobe-preview" data-wardrobe-preview></div>
  <div class="wardrobe">
    <div class="wardrobe-head">
      <h2>${t('wardrobe.title')}</h2>
      <button class="btn primary" data-action="close-wardrobe">${t('common.done')}</button>
    </div>
    <label class="name-field">${t('wardrobe.name')}
      <input type="text" data-profile="name" maxlength="14" value="${escapeHtml(ui.profile.name)}" placeholder="${t('common.you')}" autocomplete="off">
    </label>
    <h3>${t('wardrobe.character')}</h3>
    <div class="row characters">${characters}</div>
    ${look.keys.length === 0 ? '' : `<h3>${t('wardrobe.colors')}</h3>
    <div class="options">${pickers}</div>
    <div class="row"><button class="btn" data-action="look-reset">${t('wardrobe.reset')}</button></div>`}
    <p class="hint">${t('wardrobe.hint')}</p>
  </div>`;
}

// ---------- Игра с друзьями ----------

function errorText(error: string | null): string {
  return error ? `<p class="error">${escapeHtml(tKey(error))}</p>` : '';
}

let portraitReady: () => void = () => {};

/** Портрет снят — перерисовать комнату. */
export function setPortraitListener(listener: () => void): void {
  portraitReady = listener;
}

/** Сидящий за столом в комнате друзей; null — место свободно. */
interface Sitter {
  name: string;
  skin: Skin;
  note: string;
  mine: boolean;
  away: boolean;
}

/** Стол сверху и вокруг него персонажи: пиксельный портрет, имя и кто это. У себя — кнопка «Изменить». */
function friendsTableHtml(sitters: (Sitter | null)[], free: (slot: number) => string): string {
  const seats = sitters
    .map((sitter, slot) => {
      const place = `<span class="seat-number">${slot + 1}</span>`;
      if (!sitter) return `<li class="seat-tile seat-free" data-slot="${slot}"><span class="seat-face">${place}</span>${free(slot)}</li>`;
      const picture = portrait(sitter.skin, () => portraitReady());
      const face = `<span class="seat-face">${picture ? `<img src="${picture}" alt="">` : ''}${place}</span>`;
      const change = sitter.mine ? `<button class="btn small" data-action="open-wardrobe">${t('lobby.change')}</button>` : '';
      return `<li class="seat-tile${sitter.mine ? ' mine' : ''}${sitter.away ? ' away' : ''}" data-slot="${slot}">${face}<span class="seat-name">${escapeHtml(sitter.name)}</span><span class="seat-note">${t(lookOf(sitter.skin.model).name)}${sitter.note ? ` · ${sitter.note}` : ''}</span>${change}</li>`;
    })
    .join('');
  return `<ol class="seat-table" style="--table:url(${tablePicture()})">${seats}</ol>`;
}

function lobbyHtml(ui: UiState): string {
  const online = ui.online;
  const error = errorText(online?.error ?? null);
  const back = `<button class="btn" data-action="leave-lobby">${t('common.back')}</button>`;

  if (!online?.code) {
    // Ещё не в комнате: создать свою или войти по коду.
    const busy = online?.status === 'connecting';
    const me: Sitter = { name: ui.profile.name.trim() || t('common.you'), skin: { ...ui.profile.skin, glasses: false }, note: t('common.youBadge'), mine: true, away: false };
    const empty = () => `<span class="seat-name">${t('lobby.free')}</span>`;
    return `<div class="menu"><div class="menu-card lobby-room">
      ${friendsTableHtml([me, null, null, null], empty)}
      <div class="lobby-side">
      <h1>${t('lobby.title')}</h1>
      <p class="lead">${t('lobby.lead')}</p>
      ${error}
      <button class="btn primary" data-action="create-room" ${busy ? 'disabled' : ''}>${t('lobby.create')}</button>
      <div class="join-row">
        <input type="text" data-join-code maxlength="5" placeholder="${t('lobby.code')}" value="${escapeHtml(ui.joinCode)}" autocomplete="off" autocapitalize="characters">
        <button class="btn" data-action="join-room" ${busy ? 'disabled' : ''}>${t('lobby.join')}</button>
      </div>
      ${busy ? `<p class="hint">${t('lobby.connecting')}</p>` : ''}
      ${back}
      </div>
    </div></div>`;
  }

  // Стол сверху: у каждого места своя постоянная ячейка (номер места в комнате, а не «я всегда первый»), поэтому видно,
  // кто куда пересел. Все ячейки одного размера — окно не меняет высоту, когда кто-то входит или выходит.
  const total = online.seats.length;
  const sitters = online.seats.map((_, slot): Sitter | null => {
    const index = (slot - online.slot + total) % total;
    const seat = online.seats[index];
    if (!seat) return null;
    const note = index === 0 ? t('common.youBadge') : !seat.connected ? t('lobby.offline') : seat.bot ? t('lobby.bot') : '';
    return { name: personName(seat.name, index === 0), skin: { ...seat.skin, glasses: seat.bot && seat.skin.glasses }, note, mine: index === 0 && !online.started, away: !seat.connected && !seat.bot };
  });
  const seats = friendsTableHtml(sitters, (slot) =>
    online.started
      ? `<span class="seat-name">${t('lobby.free')}</span>`
      : `<button class="btn small" data-action="sit" data-value="${slot}">${t('lobby.sitHere')}</button>`,
  );
  const humans = online.seats.filter((seat) => seat && !seat.bot).length;
  /** Строка, которая сейчас не нужна: место за ней остаётся, чтобы окно не прыгало. */
  const keep = (html: string, shown: boolean) => `<div class="lobby-line"${shown ? '' : ' style="visibility:hidden" aria-hidden="true"'}>${html}</div>`;
  const sitRandom = keep(`<button class="btn small" data-action="sit-random">${t('lobby.sitRandom')}</button>`, !online.started && online.freeSeats > 0);
  const link = `${location.origin}${location.pathname}?room=${online.code}`;
  // Сложность ботов выбирает создатель комнаты; остальные её видят.
  const level = online.host
    ? selectHtml('data-room-level', t('lobby.botLevel'), botLevelOptions(), online.botLevel)
    : `<p class="hint">${t('lobby.botLevel')}: ${t(`bot.${online.botLevel}` as TextKey)}</p>`;
  // Сколько ботов посадить: от «столько, чтобы было хотя бы двое» до всех свободных мест.
  const minBots = Math.max(0, 2 - humans);
  const botOptions: [string, string][] = [];
  for (let n = minBots; n <= online.freeSeats; n++) botOptions.push([String(n), String(n)]);
  const botCount = online.host ? keep(selectHtml('data-room-bots', t('lobby.botCount'), botOptions, String(online.bots)), online.freeSeats > 0) : '';
  const start = online.host
    ? `<button class="btn primary" data-action="start-room">${t('lobby.start')}</button>`
    : `<p class="hint">${t('lobby.waitHost')}</p>`;
  return `<div class="menu"><div class="menu-card lobby-room">
    ${seats}
    <div class="lobby-side">
    <h1>${t('lobby.room')}</h1>
    <p class="room-code">${online.code}</p>
    <div class="join-row">
      <input type="text" readonly value="${link}" data-room-link>
      <button class="btn" data-action="copy-link">${ui.linkCopied ? t('lobby.copied') : t('lobby.copy')}</button>
    </div>
    ${sitRandom}
    <p class="hint">${t('lobby.players', { humans, bots: online.bots })}</p>
    <div class="lobby-bots">${botCount}${keep(level, online.bots > 0)}</div>
    ${error}
    ${start}
    ${back}
    </div>
  </div></div>`;
}

// ---------- Игра ----------

/** Козырь в левом верхнем углу: карта, показавшая его, и название масти. */
function trumpHtml(game: GameState): string {
  const round = currentRound(game);
  if (round.mode === 'noTrump') return `<div class="trump-box"><span class="trump-none">${t('trump.none')}</span></div>`;
  if (!game.trumpCard) return `<div class="trump-box"><span class="trump-none">${t('trump.hidden')}</span></div>`;
  const image = `<img class="trump-card" src="${cardImage(game.trumpCard)}" alt="">`;
  // Козырь показала семёрка пик — раунд без козыря.
  const label = game.trump
    ? `<span class="trump-word">${t('trump.label')}:</span> <span class="trump-suit">${suitHtml(game.trump)} ${t(`suit.${game.trump}` as TextKey)}</span>`
    : t('trump.none');
  return `<div class="trump-box">${image}<span class="trump-label">${label}</span></div>`;
}

function topbarHtml(ui: UiState, game: GameState): string {
  const round = currentRound(game);
  return `<header class="topbar">
    <div class="round-info">
      <b>${t('round.label', { n: game.roundIndex + 1, total: game.rounds.length })}</b>
      <span class="mode">«${roundTitle(round)}»</span>
    </div>
    ${ui.dealing ? '' : trumpHtml(game) /* козырь — по центру, открывается в конце раздачи */}
    <div class="top-buttons">
      ${ui.viewChanged ? `<button class="btn small" data-action="reset-view" title="${t('hud.resetView')}">⟲</button>` : ''}
      <button class="btn small" data-action="open-sheet">${t('hud.sheet')}</button>
      <button class="btn small" data-action="open-quit" aria-label="${t('hud.menu')}">☰</button>
    </div>
    ${statusHtml(ui, game, 'status-top') /* на телефоне подсказка — строкой под панелью */}
  </header>`;
}

/**
 * Подсказка хода. На телефоне она стоит в верхней панели, на компьютере — над рукой: в странице есть
 * обе, лишнюю прячут стили. Так она всегда в общей раскладке и ни на что не наезжает.
 */
function statusHtml(ui: UiState, game: GameState, place: 'status-top' | 'status-bottom'): string {
  return `<p class="status-text ${place}${ui.notice ? ' notice' : ''}">${statusText(ui, game)}</p>`;
}

/** «Взял / заказал», например «1 / 2». В режимах без заказа — только взятки. */
function bidLine(game: GameState, player: number): string {
  const taken = game.taken[player];
  // Числа — через plain(): в страницу попадают только цифры, что бы ни пришло с сервера.
  if (!hasBidding(currentRound(game).mode)) return t('hud.taken', { n: `<b>${plain(taken)}</b>` });
  const bid = game.bids[player];
  return `<b>${plain(taken)}</b> / <b>${bid === null || bid === undefined ? '—' : plain(bid)}</b>`;
}

/** Карта, которую игрок уже кинул в текущую взятку (пока не кинул — пусто). */
function playedHtml(game: GameState, player: number): string {
  if (game.phase !== 'playing' && game.phase !== 'trickEnd') return '';
  const play = game.trick.find((item) => item.player === player);
  if (!play) return '';
  const label = `${rankLetter(play.card.rank)}${suitHtml(play.card.suit)}`;
  return `<span class="plate-played"><img src="${cardImage(play.card)}" alt="">${label}</span>`;
}

/** Сколько длится розовый оттенок экрана после розовых очков (мс). */
export const PINK_TINT_MS = 6000;
/** Через сколько после применения видно, что я узнал (мс): монокль опущен, очки надеты, конь допрыгал. */
export const REVEAL_DELAY = { ITEM_MONOCLE: 3600, ITEM_PINK_GLASSES: 1600, ITEM_CHESS_KNIGHT: 4700 } as const;

/**
 * Розовые очки: число козырей соперника — на его табличке над головой (видно только мне).
 * Больше всех — подсвечено; при равенстве подсвечены все.
 */
function plateTrumpsHtml(ui: UiState, game: GameState, player: number): string {
  if (ui.dealing || performance.now() < (ui.revealAt ?? 0)) return '';
  const reveal = [...(game.items?.reveals ?? [])].reverse().find((r) => r.item === 'ITEM_PINK_GLASSES');
  if (!reveal || reveal.item !== 'ITEM_PINK_GLASSES') return '';
  const count = reveal.counts[player];
  if (count === null || count === undefined) return '';
  const suit = game.trump ? suitHtml(game.trump) : '';
  return `<span class="plate-trumps${reveal.most.includes(player) ? ' most' : ''}" title="${t('reveal.glasses')}">${suit}<b>${count}</b></span>`;
}

/** Розовый оттенок экрана: анимация продолжается с того места, где была до перерисовки. */
function pinkTintHtml(ui: UiState): string {
  if (!ui.pinkTint) return '';
  const passed = (performance.now() - ui.pinkTint) / 1000;
  return `<div class="pink-tint" style="animation-delay:-${passed.toFixed(2)}s"></div>`;
}

/** Убит — и выстрел уже показан. */
function shownDead(ui: UiState, game: GameState, player: number): boolean {
  return isDead(game, player) && !(ui.dying ?? []).includes(seatOfPlayer(game, player));
}

/** Меня застрелили: красные кубики по краям экрана стекают и гаснут, до конца раунда остаётся тёмная кайма. */
function deadVeilHtml(ui: UiState, game: GameState): string {
  if (!shownDead(ui, game, HUMAN) || game.phase === 'roundEnd' || game.phase === 'gameOver') return '';
  const passed = ui.shotAt ? (performance.now() - ui.shotAt) / 1000 : 99;
  if (passed > 4) return '<div class="dead-veil"></div>';
  const cubes = Array.from({ length: 34 }, (_, i) => {
    const random = (n: number) => { const v = Math.sin(i * 12.9898 + n * 78.233) * 43758.5453; return v - Math.floor(v); };
    const angle = (i / 34) * Math.PI * 2;
    const far = 27 + random(1) * 22;
    return `<i style="left:${(50 + Math.cos(angle) * far * 1.05).toFixed(1)}%;top:${(44 + Math.sin(angle) * far).toFixed(1)}%;--s:${(1.6 + random(2) * 3.4).toFixed(1)}vmin;--c:${['#b3141a', '#8f0d14', '#c92027'][i % 3]};animation-delay:${(random(3) * 0.12 - passed).toFixed(2)}s"></i>`;
  });
  return `<div class="dead-veil">${cubes.join('')}</div>`;
}

/** Табличка игрока. Для соперников её положение задаёт 3D-сцена (см. app.ts). */
function plateHtml(ui: UiState, game: GameState, player: number): string {
  const active = (game.phase === 'bidding' || game.phase === 'playing') && game.turn === player;
  // Раздающий: его ник подсвечен жёлтым (вместо значка «Р»).
  const dealer = game.dealer === player;
  const auto = game.autoPlay[player] ? `<span class="badge dim">${t('hud.auto')}</span>` : '';
  // Таймер хода: время подставляет app.ts каждый кадр.
  const timer = active && game.settings.turnSeconds > 0 && !game.autoPlay[player] ? '<span class="timer" data-timer></span>' : '';
  const penalty = game.penalties[player] < 0 ? `<span class="plate-penalty">⏱ ${plain(game.penalties[player])}</span>` : '';
  const items = itemBadgesHtml(game, player);
  const dead = shownDead(ui, game, player);
  const seat = seatOfPlayer(game, player);
  return `<div class="plate ${active ? 'active' : ''}${dead ? ' dead' : ''} ${player === HUMAN ? 'mine' : ''}" data-seat="${seat}">
    <span class="plate-head"><span class="plate-name${dealer ? ' dealer' : ''}"${dealer ? ` title="${t('hud.dealer')}"` : ''}>${playerName(game, player)}</span>${auto}<span class="plate-score">${plain(totals(game)[player])}</span></span>
    <span class="plate-bid" title="${t('hud.bidTaken')}">${dead ? t('hud.dead') : bidLine(game, player)}</span>
    ${playedHtml(game, player)}${plateTrumpsHtml(ui, game, player)}${plateSecretsHtml(ui, game, player)}${penalty}${items}${timer}
  </div>`;
}

/** Карту уже видели все: она сыграна в этом раунде. */
function isPlayed(game: GameState, card: { suit: Suit; rank: number }): boolean {
  const same = (other: { suit: Suit; rank: number }) => other.suit === card.suit && other.rank === card.rank;
  return game.seen.some(same) || game.trick.some((play) => same(play.card));
}

/**
 * Что я узнал монокль и конём — прямо на табличке того, о ком речь (вижу только я): подсмотренная карта
 * и «7♠ здесь». Карту сыграли — значок уходит: это уже не секрет.
 */
function plateSecretsHtml(ui: UiState, game: GameState, player: number): string {
  if (ui.dealing || performance.now() < (ui.revealAt ?? 0)) return '';
  const parts = (game.items?.reveals ?? []).flatMap((reveal) => {
    if (reveal.item === 'ITEM_MONOCLE' && reveal.target === player && !isPlayed(game, reveal.card)) {
      return [`<span class="plate-secret" title="${t('item.ITEM_MONOCLE')}"><img class="secret-card" src="${cardImage(reveal.card)}" alt="">${rankLetter(reveal.card.rank)}${suitHtml(reveal.card.suit)}</span>`];
    }
    if (reveal.item === 'ITEM_CHESS_KNIGHT' && reveal.owner === player && !isPlayed(game, { suit: 'spades', rank: 7 })) {
      return [`<span class="plate-secret" title="${t('item.ITEM_CHESS_KNIGHT')}">7${suitHtml('spades')}</span>`];
    }
    return [];
  });
  return parts.join('');
}

/**
 * Значки предметов на табличке: конверт (заказ скрыт), повязка, пресс (7♠ без «самой сильной»).
 * Эффект, который начнётся только в следующем раунде, подписан и приглушён; действующий — яркий и уходит,
 * как только перестал что-либо менять (заказ сделан, семёрка пик сыграна).
 */
function itemBadgesHtml(game: GameState, player: number): string {
  const items = game.items;
  if (!items) return '';
  const badges: string[] = [];
  const picture = (item: ItemId, fallback: string) => {
    const icon = itemIcon(item, () => onIconReady());
    return icon ? `<img class="badge-icon" src="${icon}" alt="">` : fallback;
  };
  const next = `<small>${t('item.nextRound')}</small>`;
  const badge = (item: ItemId, cls: string, content: string) => badges.push(`<span class="item-badge${cls}" title="${t(`item.${item}` as TextKey)}">${content}</span>`);
  if (isBidHidden(game, player) || (items.envelope[player] && game.bids[player] === null && game.phase === 'playing')) badge('ITEM_ENVELOPE', '', picture('ITEM_ENVELOPE', '✉'));
  if (items.blindfold[player] && (((game.phase === 'deal' || game.phase === 'bidding') && game.bids[player] === null) || isBlindPlay(game, player))) badge('ITEM_BLINDFOLD', '', picture('ITEM_BLINDFOLD', '◉'));
  if (items.pendingBlindfold[player]) badge('ITEM_BLINDFOLD', ' pending', picture('ITEM_BLINDFOLD', '◉') + next);
  const seven = `7<span class="white-suit">${suitIconSvg('spades')}</span><b>×</b>`;
  const over = game.phase === 'roundEnd' || game.phase === 'gameOver';
  if (items.press[player] && !over && !isPlayed(game, { suit: 'spades', rank: 7 })) badge('ITEM_CARD_PRESS', ' press', seven);
  for (const wait of items.waiting ?? []) if (wait.player === player) badge(wait.item, ' pending', `${picture(wait.item, '✦')}<small>${t('item.waits')}</small>`);
  if (items.pendingPress[player]) badge('ITEM_CARD_PRESS', ' press pending', seven + next);
  return badges.length ? `<span class="item-badges">${badges.join('')}</span>` : '';
}

/** Перерисовать интерфейс, когда дорисуется значок предмета (ставит app.ts). */
let onIconReady: () => void = () => undefined;
export function setItemIconListener(listener: () => void): void {
  onIconReady = listener;
}

/**
 * Ячейки предметов слева внизу — по одной на каждый мой предмет (до двух): нет предметов — нет и ячеек;
 * новый предмет — новая ячейка, она вспыхивает. Значок — снимок 3D-модели. Нажатие — применить
 * (на противника и сигара — сначала окно выбора).
 */
function itemSlotsHtml(ui: UiState, game: GameState): string {
  const inventory = (game.items?.inventory[HUMAN] ?? []).slice(0, MAX_ITEMS);
  if (inventory.length === 0) return '';
  const flash = ui.itemFlash;
  const slots = inventory.map((item, slot) => {
    const fresh = flash && flash.slot === slot ? ` fresh" style="animation-delay:-${Math.round(performance.now() - flash.start)}ms` : '';
    // Доступность без выбранной цели: цель и направление выбираются потом (хватит одного подходящего противника).
    const targets = needsTarget(item) ? game.playerNames.flatMap((_, player) => (player === HUMAN ? [] : [player])) : [undefined];
    const usable = targets.some((target) => {
      const block = itemBlock(game, HUMAN, { item, target, option: 1 });
      return block === null || block === 'item.outOfRange' || block === 'item.badTarget' || block === 'item.sameTricks' || block === 'item.tricksTooFar' || block === 'item.bidsTooFar';
    });
    const icon = itemIcon(item, () => onIconReady());
    const name = t(`item.${item}` as TextKey);
    const picture = icon ? `<img src="${icon}" alt="">` : `<span class="item-slot-name">${name}</span>`;
    return `<button class="item-slot${fresh}" data-action="item" data-value="${item}" ${usable ? '' : 'disabled'} title="${name} — ${t(`item.${item}.about` as TextKey)}" aria-label="${name}">${picture}</button>`;
  });
  return `<div class="item-slots">${slots.join('')}</div>`;
}

// ---------- Получение предметов: комбинации в руке и награды ----------

/** Когда показ награды впервые попал на экран (номер события → время): перерисовка его не перезапускает. */
const awardSeen = new Map<number, number>();
function awardDelay(seq: number): string {
  if (!awardSeen.has(seq)) awardSeen.set(seq, performance.now());
  return `animation-delay:-${Math.round(performance.now() - awardSeen.get(seq)!)}ms`;
}
function itemPicture(item: ItemId, size = ''): string {
  const icon = itemIcon(item, () => onIconReady());
  return icon ? `<img class="award-icon${size}" src="${icon}" alt="">` : `<span class="award-icon${size}">✦</span>`;
}

/** Награда у игрока в таблице итогов раунда: значок полученного предмета (комбинацию не видно). */
function rowAwardHtml(game: GameState, player: number): string {
  if (player === HUMAN) return '';
  return (game.items?.log ?? []).filter((e) => e.type === 'ITEM_AWARDED' && e.player === player).map((award) => `<span class="row-award" style="${awardDelay(award.seq)}" title="${t('award.got', { item: t(`item.${award.item}` as TextKey) })}">${itemPicture(award.item, ' small')}</span> `).join('');
}

/** Мои комбинации, которые сейчас можно показать (под повязкой до своего заказа — ни одной: выдали бы карты). */
export function myCombos(ui: Pick<UiState, 'dealing' | 'game'>): RecipeHit[] {
  const game = ui.game;
  if (!game || !game.dealt || ui.dealing || game.phase === 'gameOver' || isBlindfolded(game, HUMAN)) return [];
  return game.items?.combos?.[HUMAN] ?? [];
}

/** Сколько плашка комбинаций стоит развёрнутой, прежде чем свернётся в кнопку (мс, вместе с движением). */
export const COMBO_TOAST_MS = 2600;

/**
 * Кнопка комбинаций рядом с предметами: веер из карточек цвета рецептов. Когда комбинации нашлись, она на
 * пару секунд сама разворачивается в плашку с названиями и сворачивается обратно. Нажатие открывает панель и
 * зажигает карты в руке, повторное — закрывает.
 */
function comboChipHtml(ui: UiState): string {
  const hits = myCombos(ui);
  if (hits.length === 0) return '';
  const title = t(hits.length > 1 ? 'combo.titleMany' : 'combo.title');
  const fan = hits.slice(0, 3).map((hit) => `<i style="--combo:${RECIPE_COLOR[hit.recipe]}"></i>`).join('');
  const names = hits.map((hit) => t(`recipe.${hit.recipe}` as TextKey)).join(', ');
  const since = ui.comboToast ? performance.now() - ui.comboToast : Infinity;
  const open = since < COMBO_TOAST_MS ? ` open" style="animation-delay:-${Math.round(since)}ms` : '';
  return `<button class="combo-chip${ui.combosOpen ? ' active' : ''}${open}" data-action="toggle-combos" aria-expanded="${ui.combosOpen === true}" title="${title}" aria-label="${title}: ${names}">
    <span class="combo-fan n${Math.min(3, hits.length)}">${fan}</span><span class="combo-names"><b>${title}</b>${names}</span>
  </button>`;
}

/**
 * Панель «Комбинации» над кнопкой: какие карты в каждой и что сделать, чтобы получить предмет.
 * Не окно: стол не затемняет и играть не мешает — в это время карты комбинаций светятся в руке.
 */
function comboPanelHtml(ui: UiState): string {
  const hits = myCombos(ui);
  if (!ui.combosOpen || hits.length === 0) return '';
  const list = hits
    .map((hit) => {
      const cards = hit.cards.map((card) => `<img class="combo-card" src="${cardImage(card)}" alt="${cardLabel(card)}">`).join('');
      return `<li style="--combo:${RECIPE_COLOR[hit.recipe]}" title="${t(`recipe.${hit.recipe}.rule` as TextKey)}"><span class="combo-cards">${cards}</span><b>${t(`recipe.${hit.recipe}` as TextKey)}</b></li>`;
    })
    .join('');
  return `<div class="combo-panel"><ul class="combo-list">${list}</ul><p class="hint">${t(rewardCount(hits.length) > 1 ? 'combo.hintTwo' : 'combo.hint')}</p></div>`;
}

/**
 * Моя награда — в окне итогов раунда (оно открывается в конце раунда и закрыло бы всё остальное):
 * футляр открывается, появляется предмет; при полном запасе — выбор.
 */
function awardHtml(game: GameState): string {
  const offer = game.items?.offers?.[HUMAN] ?? null;
  if (offer) {
    const inventory = game.items?.inventory[HUMAN] ?? [];
    const swaps = inventory
      .map((item) => `<button class="btn small" data-action="item-offer" data-value="${item}">${t('award.swap', { item: t(`item.${item}` as TextKey) })}</button>`)
      .join('');
    return `<div class="award-offer">${itemPicture(offer)}<p>${t('award.offer', { item: t(`item.${offer}` as TextKey), n: inventory.length })}</p><div class="award-buttons">${swaps}<button class="btn small" data-action="item-offer" data-value="none">${t('award.refuse')}</button></div></div>`;
  }
  const awards = (game.items?.log ?? []).filter((e) => e.type === 'ITEM_AWARDED' && e.player === HUMAN);
  // Комбинация была, а предмета нет — коротко почему.
  if (awards.length === 0) return (game.items?.combos?.[HUMAN]?.length ?? 0) > 0 ? `<p class="hint award-missed">${t('combo.missed')}</p>` : '';
  const shown = awards.map((award) => `<div class="award-inline" style="${awardDelay(award.seq)}"><span class="award-stage"><span class="award-case"><span class="award-lid"></span></span>${itemPicture(award.item)}</span><span class="award-text">${awards.length > 1 ? t(`item.${award.item}` as TextKey) : t('award.got', { item: t(`item.${award.item}` as TextKey) })}</span></div>`);
  return `<div class="award-row">${shown.join('')}</div>`;
}

/** То же решение прямо за столом («Минуса» и «Плюса» дают предметы в начале раунда) — маленькая полоска со значками. */
function tableOfferHtml(game: GameState): string {
  const offer = game.items?.offers?.[HUMAN];
  if (!offer) return '';
  const name = (item: ItemId) => t(`item.${item}` as TextKey);
  const swaps = (game.items?.inventory[HUMAN] ?? [])
    .map((item) => `<button class="btn small offer-swap" data-action="item-offer" data-value="${item}" title="${t('award.swap', { item: name(item) })}" aria-label="${t('award.swap', { item: name(item) })}">${itemPicture(item, ' small')}</button>`)
    .join('');
  return `<div class="award-offer at-table"><p>${itemPicture(offer, ' small')}${t('award.table', { item: name(offer) })}</p><div class="award-buttons">${swaps}<button class="btn small" data-action="item-offer" data-value="none">${t('award.refuse')}</button></div></div>`;
}

/** Выдача предметов — только при разработке, с «?devitems» в адресе. */
export const DEV_ITEMS = import.meta.env.DEV && new URLSearchParams(window.location.search).has('devitems');

function devItemsHtml(): string {
  if (!DEV_ITEMS) return '';
  const buttons = ITEM_IDS.map((item) => `<button class="btn small" data-action="dev-give-item" data-value="${item}">+ ${t(`item.${item}` as TextKey)}</button>`).join('');
  return `<div class="dev-items"><b>DEV</b>${buttons}</div>`;
}

/** Окно предмета: выбрать противника или направление сигары. */
function itemModalHtml(game: GameState, item: ItemId): string {
  const cancel = `<button class="btn" data-action="close-modal">${t('common.cancel')}</button>`;
  // В «Минусах» и «Плюсах» виски и сигара меняют взятки, а не заказ.
  const tricks = changesTricks(game);
  if (item === 'ITEM_CIGAR') {
    const options = ([1, -1] as const)
      .map((option) => {
        const block = itemBlock(game, HUMAN, { item, option });
        return `<button class="btn ${option === 1 ? 'primary' : ''}" data-action="item-option" data-value="${option}" ${block ? 'disabled' : ''}>${t(tricks ? (option === 1 ? 'item.trickUp' : 'item.trickDown') : option === 1 ? 'item.cigarUp' : 'item.cigarDown')}</button>`;
      })
      .join('');
    return modalHtml(t('item.ITEM_CIGAR'), `<p>${t(tricks ? 'item.cigarTricks' : 'item.ITEM_CIGAR.about')}</p>`, options + cancel, false, 'stack');
  }
  if (item === 'ITEM_ENVELOPE') {
    // «Минуса»: карта уходит в конверт насовсем; «Плюса»: вместо неё — козырная пятёрка.
    const plus = currentRound(game).mode === 'plus' && game.trump !== null;
    const cards = game.hands[HUMAN]
      .map((card, i) => `<button class="stash-card" data-action="item-card" data-value="${i}" aria-label="${cardLabel(card)}"><img src="${cardImage(card)}" alt="${cardLabel(card)}"></button>`)
      .join('');
    const reward = plus ? `<span class="stash-reward"><img src="${cardImage({ suit: game.trump!, rank: 5 })}" alt="5"></span>` : '';
    return modalHtml(t('item.ITEM_ENVELOPE'), `<div class="stash-lead"><p>${t(plus ? 'item.envelopePlus' : 'item.envelopeMinus')}</p>${reward}</div><div class="stash-cards">${cards}</div>`, cancel, false, 'stack');
  }
  const targets = game.playerNames
    .map((_, player) => {
      if (player === HUMAN) return '';
      const block = itemBlock(game, HUMAN, { item, target: player });
      return `<button class="btn" data-action="item-target" data-value="${player}" ${block ? 'disabled' : ''}>${playerName(game, player)}${item === 'ITEM_WHISKEY' ? `<small class="target-bid">${bidLine(game, player)}${block === 'item.bidsTooFar' || block === 'item.tricksTooFar' || block === 'item.sameTricks' ? ` — ${t(block)}` : ''}</small>` : ''}</button>`;
    })
    .join('');
  return modalHtml(t(`item.${item}` as TextKey), `<p>${t(tricks && item === 'ITEM_WHISKEY' ? 'item.whiskeyTricks' : (`item.${item}.about` as TextKey))}</p><p class="hint">${t('item.chooseTarget')}</p>`, targets + cancel, false, 'stack');
}

function demandText(demand: JokerDemand, suit?: Suit): string {
  if (demand === 'suit') return t('demand.suit', { suit: suit ? `${suitHtml(suit)} ${t(`suit.${suit}` as TextKey)}` : '' });
  return t(`demand.${demand}` as TextKey);
}

/** Подсказка: что сейчас происходит и что должен сделать человек. */
function statusText(ui: UiState, game: GameState): string {
  const round = currentRound(game);
  if (ui.linkLost) return t('net.returning');
  if (ui.notice) return ui.notice;
  if ((game.phase === 'bidding' || game.phase === 'playing') && !ui.dealing && shownDead(ui, game, HUMAN)) return t('status.youDead');
  switch (game.phase) {
    case 'deal':
      return game.dealer === HUMAN ? t('status.youDeal') : t('status.deals', { name: playerName(game, game.dealer) });
    case 'bidding':
      if (ui.dealing) return t('status.dealing');
      if (game.turn !== HUMAN || game.autoPlay[HUMAN]) return t('status.thinksBid', { name: playerName(game, game.turn) });
      return round.mode === 'dark' ? t('status.yourBidDark') : t('status.yourBid');
    case 'playing':
      if (ui.dealing) return t('status.dealing');
      if (game.turn !== HUMAN || game.autoPlay[HUMAN]) return t('status.plays', { name: playerName(game, game.turn) });
      return humanTurnText(ui, game);
    case 'trickEnd':
      return game.trickWinner === HUMAN ? t('status.youTake') : t('status.takes', { name: playerName(game, game.trickWinner ?? 0) });
    default:
      return '';
  }
}

function humanTurnText(ui: UiState, game: GameState): string {
  if (ui.selected) return t('status.tapAgain');
  if (isBlindPlay(game, HUMAN)) return t('status.blindPick');
  const hand = game.hands[HUMAN];
  if (game.trick.length === 0) return t('status.lead');

  const first = game.trick[0];
  if (first.joker?.demand && requestedCards(hand, first.joker.demand, game.trump, first.joker.suit).length > 0) {
    return t('status.demand', { name: playerName(game, first.player), what: demandText(first.joker.demand, first.joker.suit) });
  }
  const suit = leadSuit(game.trick);
  const legal = legalCardsFor(game, HUMAN);
  if (suit === null || legal.length === hand.length) return t('status.any');
  const normal = hand.filter((c) => !isJoker(c));
  if (normal.some((c) => c.suit === suit)) {
    return t('status.follow', { suit: `${t(`suit.${suit}` as TextKey)} ${suitHtml(suit)}` });
  }
  return t('status.mustTrump', { suit: game.trump ? suitHtml(game.trump) : '' });
}

/** Сколько кнопок заказа помещается в один ряд. */
const BIDS_IN_ROW = 6;

function actionsHtml(ui: UiState, game: GameState): string {
  if (game.phase !== 'bidding' || game.turn !== HUMAN || ui.dealing || game.autoPlay[HUMAN]) return '';
  const max = currentRound(game).cards;
  const buttons: string[] = [];
  const notes: string[] = [];
  for (let bid = 0; bid <= max; bid++) {
    // По сети разрешённые заказы считает сервер (скрытые конвертом заказы мне не видны, а запрет суммы их учитывает).
    const allowed = game.items?.allowedBids;
    let ban = bidBan(game, HUMAN, bid);
    if (allowed) ban = allowed.includes(bid) ? null : (ban ?? 'sum');
    if (ban === 'sum') notes.push(t('bid.banSum', { n: bid }));
    if (ban === 'pass') notes.push(t('bid.banPass'));
    buttons.push(`<button class="btn bid" data-action="bid" data-value="${bid}" ${ban ? 'disabled' : ''}>${bid}</button>`);
  }
  // Больше шести кнопок — два ряда, каждый по центру.
  const half = buttons.length > BIDS_IN_ROW ? Math.ceil(buttons.length / 2) : buttons.length;
  const rows = [buttons.slice(0, half), buttons.slice(half)].filter((row) => row.length > 0);
  return `<div class="bids">${rows.map((row) => `<div class="bid-row">${row.join('')}</div>`).join('')}</div>${notes.map((note) => `<p class="bid-note">${note}</p>`).join('')}`;
}

/**
 * Кнопки в правом нижнем углу, снизу вверх: переключатель вида «стол сверху ⇄ мои карты» (всегда на одном
 * месте) и над ним «Пропустить раздачу» (только во время раздачи). Камеру игрок переключает только сам.
 * Вид сверху — нейтрального сине-зелёного цвета и мягко светится.
 */
function cornerButtonsHtml(ui: UiState): string {
  // Значок + подпись; на узком телефоне подпись прячется (она остаётся в подсказке title).
  const button = (action: string, icon: string, label: string, extra = '') =>
    `<button class="btn small${extra}" data-action="${action}" title="${label}" aria-label="${label}"><span class="icon">${icon}</span><span class="label"> ${label}</span></button>`;
  const view = ui.topView
    ? button('toggle-top-view', '▼', t('hud.backToHand'), ' top-view-on')
    : button('toggle-top-view', '▲', t('hud.topView'));
  const skip = ui.dealing ? button('skip-deal', '⏭', t('hud.skipDeal')) : '';
  return `<div class="corner-stack">${skip}${view}</div>`;
}

/** Крупная надпись поверх стола в начале раунда; стол и тасовку за ней видно. */
function introHtml(ui: UiState): string {
  const intro = ui.intro;
  if (!intro) return '';
  // Перерисовка интерфейса не должна запускать появление заново: продолжаем с того же места.
  const elapsed = Math.max(0, performance.now() - intro.start);
  // Все части заставки анимируются по одной шкале времени (--intro-dur, --intro-delay): перерисовка
  // продолжает их с того же места, а не запускает заново.
  const timing = `--intro-dur:${Math.round(intro.duration)}ms;--intro-delay:-${Math.round(elapsed)}ms`;
  const suits = (['spades', 'hearts', 'diamonds', 'clubs'] as const).map((suit) => `<span class="round-intro-suit">${suitIconSvg(suit)}</span>`);
  return `<div class="round-intro" aria-live="polite" style="${timing};animation-duration:${Math.round(intro.duration)}ms;animation-delay:-${Math.round(elapsed)}ms">
    <div class="round-intro-band">
      <div class="round-intro-shine"></div>
      ${intro.game ? `<div class="round-intro-game">PAINTED SEVEN</div>` : ''}
      <div class="round-intro-row">
        <div class="round-intro-side left">${suits[0]}${suits[1]}</div>
        <div class="round-intro-center">
          <div class="round-intro-label">${t('intro.roundWord')}</div>
          <div class="round-intro-number">${intro.round}</div>
        </div>
        <div class="round-intro-side right">${suits[2]}${suits[3]}</div>
      </div>
      <div class="round-intro-mode"><span>${escapeHtml(intro.title)}</span></div>
    </div>
  </div>`;
}

function hudHtml(ui: UiState, game: GameState): string {
  let plates = '';
  for (let player = 1; player < game.playerNames.length; player++) plates += plateHtml(ui, game, player);
  // Под повязкой о джокере молчим: своих карт игрок не видит.
  const hasJoker = !isBlindfolded(game, HUMAN) && (game.hands[HUMAN]?.some(isJoker) ?? false);
  const kicked = game.autoPlay[HUMAN] ? `<p class="kicked">${t('hud.kicked')}</p>` : '';
  // Повязка на мне: экран затемнён, карты скрыты, заказ доступен.
  const blind = isBlindPlay(game, HUMAN)
    ? `<div class="blindfold-veil play"></div>`
    : isBlindfolded(game, HUMAN) ? `<div class="blindfold-veil"><span>${t('item.blindfolded')}</span></div>` : '';
  const actions = actionsHtml(ui, game);
  // «Минуса» и «Плюса» дают предметы в начале раунда: запас полон — выбор прямо за столом.
  const offer = !ui.dealing && game.phase !== 'roundEnd' && game.phase !== 'gameOver' && game.items?.offers?.[HUMAN] ? tableOfferHtml(game) : '';
  return `<div class="hud${ui.dealing ? ' dealing' : ''}${ui.topView ? ' top-view' : ''}">
    ${blind}
    ${pinkTintHtml(ui)}
    ${deadVeilHtml(ui, game)}
    ${introHtml(ui)}
    ${topbarHtml(ui, game)}
    ${devItemsHtml()}
    ${plates}
    <div class="bottom${actions ? ' bidding' : ''}">
      <div class="tools">
        <div class="tools-left">${offer}${comboPanelHtml(ui)}${comboChipHtml(ui)}${itemSlotsHtml(ui, game)}</div>
        ${cornerButtonsHtml(ui)}
      </div>
      ${kicked}
      ${statusHtml(ui, game, 'status-bottom')}
      <div class="actions">${actions}</div>
      <div class="mine-row">
        ${plateHtml(ui, game, HUMAN)}
        ${hasJoker ? `<span class="joker-badge">★ ${t('hud.joker')}</span>` : ''}
      </div>
    </div>
  </div>`;
}

// ---------- Таблица очков ----------

function cellHtml(round: RoundSpec, cell: GameState['sheet'][number]['cells'][number]): string {
  const top = hasBidding(round.mode) ? `${cell.bid}/${cell.tricks}` : `${cell.tricks}`;
  if (cell.dead) return `<td title="${t('hud.dead')}"><span class="bt">✕</span><b>0</b></td>`;
  const cls = cell.points > 0 ? 'pos' : cell.points < 0 ? 'neg' : '';
  const marks = `${cell.star ? ' ★' : ''}${cell.penalty < 0 ? ' ⏱' : ''}`;
  return `<td><span class="bt">${top}${marks}</span><b class="${cls}">${signed(cell.points)}</b></td>`;
}

export function sheetHtml(game: GameState): string {
  const head = game.playerNames.map((_, i) => `<th>${playerName(game, i)}</th>`).join('');
  let rows = '';
  game.rounds.forEach((round, index) => {
    const row = game.sheet[index];
    const current = index === game.roundIndex && game.phase !== 'gameOver';
    const trump = row ? (row.trump ? suitHtml(row.trump) : '—') : '';
    const cells = row
      ? row.cells.map((cell) => cellHtml(row.round, cell)).join('')
      : '<td></td>'.repeat(game.playerNames.length);
    rows += `<tr class="${current ? 'current' : ''}">
      <td class="num">${index + 1}</td>
      <td class="rname">${roundTitle(round)}</td>
      <td class="tr">${trump}</td>${cells}</tr>`;
  });
  const sums = totals(game);
  const best = game.phase === 'gameOver' ? winners(sums) : [];
  const foot = sums.map((sum, i) => `<td class="${best.includes(i) ? 'best' : ''}">${plain(sum)}</td>`).join('');
  return `<div class="sheet-wrap"><table class="sheet">
    <thead><tr><th>№</th><th>${t('sheet.round')}</th><th>${t('sheet.trump')}</th>${head}</tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><td colspan="3">${t('sheet.total')}</td>${foot}</tr></tfoot>
  </table></div>
  <p class="hint">${t('sheet.note')}</p>`;
}

// ---------- Окна ----------

function modalHtml(title: string, body: string, buttons: string, wide = false, extra = '', sub = ''): string {
  // sub — вторая строка заголовка (например, название раунда под «Раунд 1»), уже экранированная.
  return `<div class="overlay"><div class="modal ${wide ? 'wide' : ''} ${extra}" role="dialog" aria-label="${title}">
    <h2>${title}${sub ? `<span class="h2-sub">${sub}</span>` : ''}</h2>
    <div class="modal-body">${body}</div>
    <div class="modal-buttons">${buttons}</div>
  </div></div>`;
}

function closeButton(): string {
  return `<button class="btn primary" data-action="close-modal">${t('common.close')}</button>`;
}

function rulesHtml(): string {
  const items = (['rules.1', 'rules.2', 'rules.3', 'rules.4', 'rules.5', 'rules.6', 'rules.7', 'rules.8'] as TextKey[])
    .map((key) => `<li>${t(key)}</li>`)
    .join('');
  return `<ul class="rules">${items}</ul>`;
}

function sliderHtml(key: string, label: string, value: number, enabled: boolean): string {
  return `<label class="setting slider"><span>${label}: <b data-value-of="${key}">${value}</b></span>
    <input type="range" min="0" max="100" step="1" value="${value}" data-gfx="${key}" ${enabled ? '' : 'disabled'}></label>`;
}

function settingsHtml(): string {
  const onOff: [string, string][] = [
    ['true', t('common.on')],
    ['false', t('common.off')],
  ];
  const languages = (Object.keys(LANGUAGES) as Language[]).map((code): [string, string] => [code, LANGUAGES[code].name]);
  return `${selectHtml('data-language', t('settings.language'), languages, getLanguage())}
    ${selectHtml('data-gfx="music"', t('settings.music'), onOff, String(gfx.music))}
    ${sliderHtml('musicVolume', t('settings.musicVolume'), gfx.musicVolume, gfx.music)}
    ${selectHtml('data-gfx="sfx"', t('settings.sfx'), onOff, String(gfx.sfx))}
    ${sliderHtml('sfxVolume', t('settings.sfxVolume'), gfx.sfxVolume, gfx.sfx)}
    ${selectHtml('data-gfx="quality"', t('settings.quality'), [
      ['high', t('settings.quality.high')],
      ['medium', t('settings.quality.medium')],
      ['low', t('settings.quality.low')],
    ], gfx.quality)}
    ${selectHtml('data-gfx="pixelScale"', t('settings.sharpness'), [
      ['1', t('settings.sharpness.full')],
      ['2', t('settings.sharpness.soft')],
      ['3', t('settings.sharpness.retro')],
    ], String(gfx.pixelScale))}
    ${selectHtml('data-gfx="bloom"', t('settings.bloom'), onOff, String(gfx.bloom))}
    ${selectHtml('data-gfx="dealSpeed"', t('settings.dealSpeed'), DEAL_SPEEDS.map((speed, i): [string, string] => [
      String(speed),
      t((['settings.dealSpeed.slow', 'settings.dealSpeed.normal', 'settings.dealSpeed.fast', 'settings.dealSpeed.veryFast'] as TextKey[])[i]),
    ]), String(gfx.dealSpeed))}`;
}

function choiceButton(action: string, value: string, title: string, note: string): string {
  return `<button class="btn choice-btn" data-action="${action}" data-value="${value}"><b>${title}</b><small>${note}</small></button>`;
}

function jokerModalHtml(game: GameState, mode: JokerMode | null, pickSuit: boolean, showFor?: JokerDemand | ''): string {
  const cancel = `<button class="btn" data-action="close-modal">${t('common.cancel')}</button>`;
  if (mode === null) {
    const body = `<div class="choice">
      ${isPressed(game, HUMAN) ? `<p class="hint">${t('item.pressedNote')}</p>` : choiceButton('joker-mode', 'high', t('joker.high'), t('joker.highNote'))}
      ${choiceButton('joker-mode', 'low', t('joker.low'), t('joker.lowNote'))}
    </div>`;
    return modalHtml(t('joker.title'), body, cancel);
  }
  if (showFor !== undefined) {
    // Заход с покера: масть для эффекта над картой (правила не меняет).
    const suits = SUITS.map((suit) =>
      `<button class="btn suit-btn" data-action="joker-show" data-value="${suit}">${suitHtml(suit)}<small>${t(`suit.${suit}` as TextKey)}</small></button>`,
    ).join('');
    return modalHtml(t('joker.showTitle'), `<div class="suit-choice">${suits}</div>`, cancel);
  }
  if (pickSuit) {
    // Без козыря: какую масть потребовать.
    const suits = SUITS.map((suit) =>
      `<button class="btn suit-btn" data-action="joker-suit" data-value="${suit}">${suitHtml(suit)}<small>${t(`suit.${suit}` as TextKey)}</small></button>`,
    ).join('');
    return modalHtml(t('joker.suitTitle'), `<div class="suit-choice">${suits}</div>`, cancel);
  }
  // Заход с джокера: можно что-то потребовать у остальных.
  const demands = jokerDemandsFor(game)
    .map((demand) =>
      choiceButton(
        'joker-demand',
        demand,
        demand === 'suit' ? t('joker.demand', { what: t('joker.suitWhat') }) : t('joker.demand', { what: demandText(demand) }),
        t('joker.fromAll'),
      ),
    )
    .join('');
  const body = `<div class="choice">
    ${choiceButton('joker-demand', '', t('joker.nothing'), t('joker.nothingNote'))}
    ${demands}
  </div>`;
  return modalHtml(t('joker.demandTitle'), body, cancel);
}

function roundEndHtml(ui: UiState, game: GameState): string {
  const row = game.sheet[game.sheet.length - 1];
  const withBids = hasBidding(row.round.mode);
  const withPenalty = row.cells.some((cell) => cell.penalty < 0);
  const seats = ui.online?.seats ?? [];
  const lines = row.cells
    .map((cell, player) => {
      const cls = cell.points > 0 ? 'pos' : cell.points < 0 ? 'neg' : '';
      const ready = ui.online && seats[player]?.ready ? ` <span class="badge">${t('result.readyMark')}</span>` : '';
      return `<tr>
        <td class="left">${rowAwardHtml(game, player)}${playerName(game, player)}${ready}</td>
        ${withBids ? `<td>${cell.dead ? '✕' : cell.bid}</td>` : ''}
        <td>${cell.tricks}${cell.star ? ' ★' : ''}</td>
        ${withPenalty ? `<td>${cell.penalty < 0 ? plain(cell.penalty) : ''}</td>` : ''}
        <td><b class="${cls}">${signed(cell.points)}</b></td>
        <td><b>${plain(cell.total)}</b></td>
      </tr>`;
    })
    .join('');
  const last = game.roundIndex + 1 >= game.rounds.length;
  let body = `${awardHtml(game)}<table class="result">
    <thead><tr><th class="left">${t('result.player')}</th>${withBids ? `<th>${t('result.bid')}</th>` : ''}<th>${t('result.taken')}</th>${withPenalty ? `<th>${t('result.penalty')}</th>` : ''}<th>${t('result.points')}</th><th>${t('result.total')}</th></tr></thead>
    <tbody>${lines}</tbody></table>`;

  let action: string;
  if (ui.online) {
    // С друзьями: следующий раунд начнётся, когда готовы все люди.
    const mine = seats[HUMAN]?.ready === true;
    const waiting = seats.flatMap((seat, index) => (seat && !seat.bot && seat.connected && !seat.ready ? [escapeHtml(personName(seat.name, index === HUMAN))] : []));
    if (mine) body += `<p class="hint">${waiting.length ? t('result.waiting', { names: waiting.join(', ') }) : t('result.youReady')}</p>`;
    action = mine
      ? `<button class="btn primary" disabled>${t('result.readyMark')} ✓</button>`
      : `<button class="btn primary" data-action="next-round">${t('result.ready')}</button>`;
  } else {
    action = `<button class="btn primary" data-action="next-round">${last ? t('result.final') : t('result.next')}</button>`;
  }
  const buttons = `<button class="btn" data-action="open-sheet">${t('result.sheet')}</button>${action}`;
  // Заголовок в две строки: «Раунд 1», под ним «1 карта».
  return modalHtml(t('result.title', { n: game.roundIndex + 1 }), body, buttons, false, 'stack result-modal', `«${escapeHtml(roundTitle(row.round))}»`);
}

function gameOverHtml(game: GameState): string {
  const best = winners(totals(game));
  const title = best.includes(HUMAN)
    ? best.length > 1
      ? t('over.draw')
      : t('over.youWin')
    : t('over.winner', { names: best.map((p) => playerName(game, p)).join(', ') });
  return modalHtml(title, sheetHtml(game), `<button class="btn primary" data-action="to-menu">${t('over.newGame')}</button>`, true);
}

function overlayHtml(ui: UiState): string {
  const game = ui.game;
  switch (ui.modal.kind) {
    case 'rules':
      return modalHtml(t('rules.title'), rulesHtml(), closeButton());
    case 'guide':
      return modalHtml(t('guide.title'), itemsGuideHtml(() => onIconReady()), closeButton(), true, 'guide-modal');
    case 'settings':
      return modalHtml(t('settings.title'), settingsHtml(), closeButton());
    case 'sheet':
      return game ? modalHtml(t('sheet.title'), sheetHtml(game), closeButton(), true) : '';
    case 'item':
      return game ? itemModalHtml(game, ui.modal.item) : '';
    case 'play':
      // «Играть»: новая партия с ботами, продолжить сохранённую, игра с друзьями.
      return modalHtml(
        t('menu.play'),
        '',
        `<button class="btn primary" data-action="start">${t('play.newBots')}</button>
         ${ui.hasSave ? `<button class="btn" data-action="continue">${t('menu.continue')}</button>` : ''}
         <button class="btn" data-action="open-lobby">${t('menu.friends')}</button>
         <button class="btn" data-action="close-modal">${t('common.cancel')}</button>`,
        false,
        'stack',
      );
    case 'quit':
      return modalHtml(
        t('quit.title'),
        `<p>${ui.online ? t('quit.online') : t('quit.solo')}</p><p class="pause-hint">${t('hud.cameraHint')}</p>`,
        `<button class="btn" data-action="open-settings">${t('menu.settings')}</button>
         <button class="btn" data-action="open-rules">${t('menu.rules')}</button>
         <button class="btn" data-action="to-menu">${t('quit.leave')}</button>
         <button class="btn primary" data-action="close-modal">${t('quit.resume')}</button>`,
        false,
        'pause',
      );
    case 'joker':
      return game ? jokerModalHtml(game, ui.modal.mode, ui.modal.pickSuit, ui.modal.showFor) : '';
    case 'none':
      if (ui.screen !== 'game' || !game) return '';
      if (game.phase === 'roundEnd') return roundEndHtml(ui, game);
      if (game.phase === 'gameOver') return gameOverHtml(game);
      return '';
  }
}

export function appHtml(ui: UiState): string {
  if (ui.screen === 'lobby') return lobbyHtml(ui) + overlayHtml(ui);
  if (ui.screen === 'wardrobe') return wardrobeHtml(ui) + overlayHtml(ui);
  if (ui.screen === 'menu' || !ui.game) return menuHtml(ui) + overlayHtml(ui);
  return hudHtml(ui, ui.game) + overlayHtml(ui);
}
