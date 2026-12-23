// Карты на столе в 3D. Получает «что сейчас на столе» (TableState) и сам решает,
// какая карта куда летит: колода, руки игроков, взятка, показ козыря, фишки за взятки.
// Правил здесь нет — только раскладка и анимация.

import * as THREE from 'three';
import { type Card, type ItemId, type JokerEffect, type RecipeId, type Suit, cardLabel, isJoker } from '../engine';
import { RECIPE_COLOR } from '../shared/recipeColors';
import { NoTrumpEffect } from './noTrumpEffect';
import { SuitEffect } from './suitEffect';
import { FirstPerson } from './firstPerson';
import { type ItemActors, ItemFx, type ItemShow } from './itemFx';
import { CARD_H, CARD_SIZE, CARD_T, CARD_W, Card3D, cardFlash, type MoveOptions, type Pose, type PoseSource } from './card3d';
import { THROW_RELEASE, THROW_SPEED } from './character';
import { ContactShadows } from './contactShadows';
import { GoldBars } from './goldBars';
import { DEAL_TIMING, dealInterval } from '../shared/dealTiming';
import { DeckStack } from './deckStack';
import { flash, updateShine } from './shine';
import { Sparkles } from './sparkles';
import { CRISP_LAYER, type Stage } from './stage';
import { ItemShelf } from './itemShelf';
import { FELT_RADIUS, ITEM_SLOTS, ITEM_SLOT_RADIUS, METRE, SEATS, TABLE_GROWTH, TRICK_TRAY, seatPoint } from './table';

/**
 * Что видит один игрок. Места считаются от него: 0 — он сам, дальше по часовой стрелке.
 * Чужие карты неизвестны (null) — так же и в игре по сети.
 */
export interface TableState {
  hands: (Card | null)[][];
  trick: { seat: number; card: Card }[];
  /** Эффект покера на столе (масть и стрелка или корона) — решает игра; нет покера — null. */
  jokerEffect?: JokerEffect | null;
  /** Применения предметов этого раунда — для показа анимаций (места уже в моей картинке). */
  itemShows?: ItemShow[];
  /** Предметы каждого (по местам): стоят на кругах у его края стола, видны всем. */
  items?: ItemId[][];
  /** Места, где заказ сейчас скрыт конвертом (там лежит закрытый конверт). */
  envelopeSeats?: number[];
  /** Места, где игрок заказывает вслепую (шёлковая повязка на глазах). */
  blindSeats?: number[];
  /** Застреленные места: до конца раунда только смотрят, их карты лежат на столе. */
  deadSeats?: number[];
  /** Сколько карт лежит в колоде. */
  deckCount: number;
  trumpCard: Card | null;
  /** У кого в руке карта козыря (место); null — она лежит на столе рядом с колодой. */
  trumpSeat: number | null;
  trump: Suit | null;
  /** Карты моей руки, которыми можно ходить (пусто, если ход не мой). */
  playable: Card[];
  /** Сейчас мой заказ: все карты руки подсвечены, чтобы их было удобно посчитать. */
  bidding: boolean;
  /** Играю вслепую: моя рука рубашкой вверх, true — картой на этом месте можно пойти сейчас. null — вижу свои карты. */
  blind?: boolean[] | null;
  /** Мой веер убран вниз за экран: идёт розыгрыш, а ход не мой. */
  handAway: boolean;
  /** Мои комбинации (рецепты предметов): карты в руке обведены цветом рецепта. Только мои. */
  combos?: { recipe: RecipeId; cards: Card[] }[];
  /** У чьего места лежит колода: у раздающего, а когда карты розданы — у следующего раздающего. */
  deckSeat: number;
  /** Место раздающего: пока идёт раздача, колода у него. */
  dealerSeat: number;
  /** Заказ каждого (по местам); null — заказа нет (ещё не заказал или раунд без заказа). */
  bids: (number | null)[];
  /** Сколько взяток взял каждый в этом раунде (по местам). */
  taken: number[];
}

/** Имя карты взятки. Козырных пятёрок (конверт в «Плюсах») бывает несколько — у чужих в имени ещё и место. */
function trickKey(play: { seat: number; card: Card }): string {
  return `c:${cardLabel(play.card)}${play.card.rank === 5 && play.seat !== 0 ? `@${play.seat}` : ''}`;
}

/** Где игрок держит карты: точка у его кистей и направление от центра стола. */
export interface HandAnchor {
  position: THREE.Vector3;
}

/**
 * Колода лежит слева от того, кто раздаёт, боком, за его ячейкой со взятками: так она не задевает
 * круги с предметами соседа.
 * Как только карты розданы, колода переезжает к следующему раздающему.
 * Открытый козырь лежит рядом с колодой, ближе к центру стола, целиком на виду — его видят все.
 */
const DECK_RIGHT = -0.35 * METRE;
const DECK_FROM_CENTER = 0.57 * METRE;
/** Где раздающий тасует: на сукне сразу за бортиком перед ним (туда дотягиваются его руки). */
const SHUFFLE_FROM_CENTER = FELT_RADIUS - 0.25;
/** Насколько ближе к центру стола, чем колода, лежит открытый козырь (колода его не закрывает). */
const TRUMP_INWARD = 0.167 * METRE;
/** Круг, по которому ложатся карты взятки: центр чуть дальше от меня, чем центр стола. */
const TRICK_CENTER_Z = -0.9;
/** Радиус круга взятки: каждая карта — перед тем, кто ею сходил. */
const TRICK_RADIUS = 2.05;
/** Карты боковых соперников чуть развёрнуты к ним, но номинал остаётся лицом ко мне. */
const TRICK_TILT = 0.2;
/** Половина вертикального угла обзора (тангенс), при которой веер имеет «родной» размер. */
const HAND_REFERENCE_TAN = Math.tan(THREE.MathUtils.degToRad(37.8));
/** На каком расстоянии от глаз держится мой веер (ближе ближней плоскости камеры нельзя). */
const HAND_NEAR = 1.6;
/** Карта ближе этого к глазам — в моём веере. */
const CRISP_DISTANCE = 3.2;
/** Сколько секунд козырь показывается всем после раздачи. */
const TRUMP_SHOW_SECONDS = 5;

/**
 * Раздача: зона перед каждым игроком на сукне, куда ложатся его карты рубашкой вверх.
 * Ряд с нахлёстом, выровнен по направлению места. Зоны четырёх мест не пересекаются.
 */
const ZONE_FROM_CENTER = 3.6;
const ZONE_SPACING = 0.3;
/**
 * Шаг между картами, лежащими стопкой (зона раздачи, собранная взятка): больше толщины карты CARD_T.
 * Раньше шаг был 0.007 при толщине 0.03 — карты проходили одна сквозь другую и мерцали
 * («текстуры разрываются»).
 */
const STACK_STEP = CARD_T * 1.4;
/**
 * Вид сверху: моя рука лежит на столе у моего края, лицом вверх (а не висит на камере) —
 * при переключении вида карты сначала ложатся на стол, потом камера поднимается, и они не прыгают.
 */
const TABLE_HAND_FROM_CENTER = 0.44 * METRE;
const TABLE_HAND_SPACING = 0.49;
const TABLE_HAND_SCALE = 1.15;
/**
 * Карты, что лежат на столе (колода, тасовка, раздача, взятка, козырь, стопка взятых), крупнее
 * карт в руках на 15 %. В руке (веер, колода у раздающего, карта в замахе) — прежний размер;
 * брошенная карта дорастает до него в полёте.
 */
const TABLE_CARD = 1.15;
/** Высота нижней карты колоды над сукном. */
const DECK_BOTTOM = 0.025;
/** Время одной карты при скорости 1 (секунды): отделить от колоды, полёт, пауза после приземления. */
const DEAL_LIFT = DEAL_TIMING.lift;
const DEAL_FLIGHT = DEAL_TIMING.flight;

/** Скорость анимаций раздачи (1 — обычная). Задаёт игра из настроек. */
export interface DealOptions {
  /** С какого места раздача начинается (сосед раздающего по часовой). */
  firstSeat: number;
  speed: number;
  /** Нажали «Пропустить»: оставшиеся карты сразу ложатся на места. */
  skipped: () => boolean;
  /** Карта легла (для звука). */
  onLand?: () => void;
  /**
   * Ладонь раздающего (левая): колода у него в руке, карты слетают с неё, а в конце он кладёт
   * колоду на стол. Нет (раздаю я сам) — колода лежит на столе.
   */
  dealerPalm?: () => THREE.Vector3 | null;
  /**
   * Карта `index` колоды, лежащей на левой ладони раздающего (хват из Blender: колода на ладони,
   * пальцы под ней). Нет — колода над ладонью, как раньше.
   */
  dealerDeck?: (index: number) => Pose | null;
}
/**
 * Карта при броске сидит в руке до этого момента (с), потом летит на стол. Совпадает с моментом
 * броска в анимации персонажа: свободная рука берёт карту из веера, замахивается и бросает.
 */
const THROW_HOLD = THROW_RELEASE / THROW_SPEED;
/** Сколько горит золотой контур найденной комбинации и холодный отблеск семёрки пик (с). */
const FOUND_SECONDS = 1.9;
const JOKER_FLASH_SECONDS = 1;
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);

function quat(axis: THREE.Vector3, angle: number): THREE.Quaternion {
  return new THREE.Quaternion().setFromAxisAngle(axis, angle);
}

/** Карта лежит на столе: лицом вверх или вниз, повёрнута на угол yaw. */
function lying(yaw: number, faceUp: boolean, tilt = 0): THREE.Quaternion {
  return quat(AXIS_Y, yaw).multiply(quat(AXIS_X, ((faceUp ? -1 : 1) * Math.PI) / 2 + tilt));
}

/** Небольшой «случайный» поворот, одинаковый для одной и той же карты. */
function jitter(text: string): number {
  let hash = 0;
  for (const char of text) hash = (hash * 31 + char.charCodeAt(0)) % 1000;
  return (hash / 1000 - 0.5) * 0.3;
}

export class TableView {
  readonly cards: Card3D[] = [];
  /** Какая карта моей руки сейчас выбрана. */
  selected: string | null = null;
  /** Моя рука лежит на столе (вид сверху), а не висит на камере (вид из-за стола). */
  handOnTable = false;
  private lastHandOnTable = false;
  /** Над какой картой моей руки сейчас указатель мыши. */
  hovered: string | null = null;
  /** Где соперники держат карты (задаётся, когда персонажи рассажены). */
  handAnchor: (seat: number) => HandAnchor | null = () => null;
  /** Карта веера в кулаке соперника (хват из Blender); null — персонажа нет, тогда прежний веер у кистей. */
  fanPoseOf: (seat: number, index: number, count: number) => Pose | null = () => null;
  /** Ладонь бросающей руки соперника (карта при броске сначала в ней). */
  throwPalm: (seat: number) => THREE.Vector3 | null = () => null;
  /** Персонажи для предметов: сигару берут в руку и затягиваются, после виски — навеселе. */
  set itemActors(actors: ItemActors | null) {
    this.itemFx.actors = actors;
  }
  /** Мои руки от первого лица (предметы, которые применяю я). */
  readonly firstPerson: FirstPerson;
  /** Я надел розовые очки: пора красить экран. */
  set onGlassesWorn(run: () => void) {
    this.itemFx.onGlassesWorn = run;
  }
  /** Выстрел попал в игрока на этом месте (0 — в меня). */
  set onShot(run: (seat: number) => void) {
    this.itemFx.onShot = run;
  }
  /** В кого выстрел ещё только показывают (места). */
  get dying(): number[] {
    return this.itemFx.dying;
  }
  /** Упал ли уже игрок на этом месте (выстрел показан). */
  fallen(seat: number): boolean {
    return this.itemFx.isFallen(seat);
  }
  /** Дождаться, пока покажут выстрелы: пуля попала, убитый осел. */
  async shotsDone(): Promise<void> {
    if (this.dying.length === 0) return;
    for (let i = 0; i < 160 && this.dying.length > 0; i++) await new Promise((resolve) => setTimeout(resolve, 50));
    await new Promise((resolve) => setTimeout(resolve, 1300));
  }
  /** Бросаемая карта целиком (место и поворот) в кисти-кольце бросающего; null — считать по throwPalm. */
  throwCardPoseOf: (seat: number) => Pose | null = () => null;
  /** Через сколько секунд анимации карта вылетит из руки (null — неизвестно: держим по часам). */
  throwReleaseIn: (seat: number) => number | null = () => null;
  /**
   * Новая карта взятки легла на стол (место, карта). Звук шлепка — отсюда: по таймеру он на телефоне
   * (где кадров меньше и анимация отстаёт от часов) звучал, пока карта ещё летела.
   */
  onTrickLand: (seat: number, face: Card | null) => void = () => {};
  /** Кто только что бросил карту: место → когда (performance.now). */
  private thrown = new Map<number, number>();
  /**
   * Карты, которые сейчас в руке бросающего или летят из неё. Пересборка стола (смена хода, подсветка)
   * их не трогает: раньше она отправляла такую карту на место за 0.18 с — карта прыгала на стол до
   * замаха, а звук и следующий бот срабатывали раньше времени.
   */
  private throwing = new Set<Card3D>();

  private stage: Stage;
  private group = new THREE.Group();
  private trumpCard = new Card3D();
  private trumpTimer = 0;
  /** Масть над покером на столе (вместо прежнего жёлтого ромба). */
  private suitEffect = new SuitEffect();
  /** Бескозырка: масть крутится и разбивается. */
  readonly noTrump = new NoTrumpEffect((suit) => this.suitEffect.suitModel(suit));
  /** Анимации предметов на столе. */
  private itemFx = new ItemFx();
  /** Предметы игроков на кругах. */
  private shelf = new ItemShelf();
  /** Последнее показанное событие предмета; −1 — ещё не синхронизировались (старое не проигрываем). */
  private lastItemSeq = -1;
  private state: TableState | null = null;
  /** Цвета рамок карт моих комбинаций и состояние, для которого они посчитаны. */
  private comboColors = new Map<string, string[]>();
  /** Панель «Комбинации» открыта: карты комбинаций в моей руке светятся (само по себе свечение раздражало). */
  combosShown = false;
  /** Место карты в моей руке слева направо — для волны свечения. */
  private comboPlace = new Map<string, number>();
  private comboFor: TableState | null = null;
  /** Найденная комбинация: какая уже показана, ждёт ли показа и сколько горит контур (с). */
  private foundKey = '';
  private foundFor: TableState | null = null;
  private foundWaiting = false;
  private foundAge = Infinity;
  /** Искры событий: над столом и отдельно у моих карт (они рисуются чётким слоем, поверх сцены). */
  private sparkles = new Sparkles();
  private handSparkles = new Sparkles();
  private jokerFlash = Infinity;
  /** Отблеск для семёрки пик этой взятки уже был. */
  private jokerAccented = false;
  /** Тени под предметами (по местам и кругам) и под слитками. */
  private contacts = new ContactShadows(SEATS.length * (ITEM_SLOTS.length + 1));
  private contactSizes: number[] = [];
  /** Веер сейчас убран (см. TableState.handAway). */
  private handAway = false;
  /** Где сейчас колода и куда ложится козырь. */
  private deckSpot = TableView.deckSpotFor(0);
  private deckSeat = 0;
  /** Идёт раздача по одной карте: второй раз её не запускаем, а sync() не трогает руки. */
  private dealRun: Promise<void> | null = null;
  private dealHold = false;
  /** Карта, которая сейчас летит при раздаче, и мягкая тень под ней на сукне. */
  private flying: Card3D | null = null;
  private flyShadow: THREE.Mesh;
  private euler = new THREE.Euler();
  private shimmerTemp = new THREE.Color();

  /** Место колоды у игрока на месте `seat`. */
  private static deckSpotFor(seat: number): { position: THREE.Vector3; trump: THREE.Vector3; yaw: number } {
    const position = seatPoint(seat, DECK_RIGHT, 0.06, DECK_FROM_CENTER);
    return {
      position,
      trump: seatPoint(seat, DECK_RIGHT, 0.03, DECK_FROM_CENTER - TRUMP_INWARD),
      yaw: SEATS[seat].angle + Math.PI / 2,
    };
  }
  private gold: GoldBars;
  /** Колода, лежащая на столе: один предмет в трёх размерах вместо 36 карт (см. deckStack.ts). */
  private deckStack = new DeckStack();

  constructor(stage: Stage) {
    this.stage = stage;
    this.firstPerson = new FirstPerson(stage);
    this.itemFx.firstPerson = this.firstPerson;
    stage.cameraSway = (camera, time, delta) => this.firstPerson.sway(camera, time, delta);
    for (let i = 0; i < 36; i++) {
      const card = new Card3D();
      card.key = `d:${i}`;
      card.place(this.deckPose(i));
      this.cards.push(card);
      this.group.add(card.mesh);
    }

    // Карта, которая показывает козырь: появляется на 5 секунд после раздачи.
    this.trumpCard.mesh.visible = false;
    this.trumpCard.shadows = false;
    this.group.add(this.trumpCard.mesh);

    // Эффект покера: большая масть над покером, когда им сходили (в руке — только переливы каймы).
    this.group.add(this.suitEffect.group, this.noTrump.group);
    this.group.add(this.itemFx.group);
    this.group.add(this.shelf.group);
    this.group.add(this.contacts.mesh, this.sparkles.mesh, this.handSparkles.mesh);
    this.handSparkles.mesh.layers.set(CRISP_LAYER);
    this.shelf.onLand = (at) => {
      const top = at.clone().setY(0.5);
      flash(at, 1.2, 0.9);
      this.sparkles.burst('gold', top, 4, 0.45);
      this.sparkles.burst('rose', top, 3, 0.45);
    };

    // Тень под летящей картой: мягкое тёмное пятно на сукне. Видна и без теней рендера (телефон).
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = shadowCanvas.height = 64;
    const ctx = shadowCanvas.getContext('2d')!;
    const gradient = ctx.createRadialGradient(32, 32, 4, 32, 32, 32);
    gradient.addColorStop(0, 'rgba(0,0,0,0.85)');
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);
    this.flyShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.25 * CARD_SIZE, 1.7 * CARD_SIZE),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(shadowCanvas), transparent: true, depthWrite: false, opacity: 0 }),
    );
    this.flyShadow.rotation.x = -Math.PI / 2;
    this.flyShadow.visible = false;
    this.flyShadow.renderOrder = 1;
    this.group.add(this.flyShadow);

    this.group.add(this.deckStack.group);
    stage.scene.add(this.group);
    // Слитки заказа: вылетают из кистей игрока (у меня — снизу экрана, из веера).
    this.gold = new GoldBars(stage.scene, (seat) => {
      if (seat === 0) return new THREE.Vector3(0, -1.6, -5).applyMatrix4(this.stage.camera.matrixWorld);
      return this.handAnchor(seat)?.position.clone() ?? seatPoint(seat, 0, 2, 6.5 * TABLE_GROWTH);
    });
    this.gold.onLand = (at) => this.sparkles.burst('gold', at.clone().setY(at.y + 0.28), 2, 0.2);
    stage.onFrame((time, delta) => this.update(time, delta));
  }

  /** Семёрка пик легла на стол, теперь её видят все: короткий холодный отблеск и несколько искр. Из рук — никогда. */
  private accentJoker(card: Card3D): void {
    const { x, y, z } = card.mesh.position;
    cardFlash.value.set(x, y, z, 0);
    this.jokerFlash = 0;
    this.sparkles.burst('spade', card.mesh.position, 6, 0.6);
  }

  /** Тени под тем, что стоит на сукне: пересчитываются, только когда что-то поставили или убрали. */
  private updateContacts(): void {
    let index = 0;
    const size = (value: number): boolean => {
      const changed = this.contactSizes[index] !== value;
      this.contactSizes[index] = value;
      return changed;
    };
    for (let seat = 0; seat < SEATS.length; seat++) {
      ITEM_SLOTS.forEach(([right, fromCenter], slot) => {
        const presence = this.shelf.presence(seat, slot);
        if (size(presence)) {
          const at = seatPoint(seat, right, 0, fromCenter);
          const width = ITEM_SLOT_RADIUS * METRE * 2.7 * presence;
          this.contacts.set(index, at.x, at.z, width, width);
        }
        index++;
      });
      const bars = this.gold.spread(seat);
      if (size(bars)) {
        // Ширина тени — по числу слитков в ряду, длина слитка — вдоль его поворота.
        const { x, z, yaw } = this.gold.place(seat);
        this.contacts.set(index, x, z, bars ? 1.35 : 0, bars * 0.44 + 0.35, yaw);
      }
      index++;
    }
  }

  /** Комбинация нашлась: контур по её картам и несколько искр — один раз, когда карты уже в руке. */
  private updateFound(delta: number): void {
    if (this.foundWaiting && !this.dealRun && !this.dealHold && !this.combosShown) {
      const found = this.cards.filter((card) => card.mesh.visible && card.key.startsWith('c:') && this.comboColors.has(card.key.slice(2)));
      if (found.length > 0 && !found.some((card) => card.moving)) {
        this.foundWaiting = false;
        this.foundAge = 0;
        for (const card of found) {
          const { mesh } = card;
          const top = new THREE.Vector3((Math.random() - 0.5) * CARD_W, CARD_H / 2, 0.02).applyMatrix4(mesh.matrixWorld);
          const kind = card.face?.suit === 'spades' ? 'spade' : 'rose';
          (this.handOnTable ? this.sparkles : this.handSparkles).burst(kind, top, 2, 0.12 * mesh.scale.x, mesh.scale.x);
        }
      }
    }
    if (this.foundAge < FOUND_SECONDS) this.foundAge += delta;
  }

  /** Соперник на месте `seat` начал бросок карты (замах): карта полетит из его руки. */
  throwFrom(seat: number): void {
    this.thrown.set(seat, performance.now());
  }

  /** Поворот веера соперника: рубашкой к остальным, лицом к нему. */
  private fanQuaternion(seat: number): THREE.Quaternion {
    const spot = SEATS[seat];
    return quat(AXIS_Y, Math.atan2(spot.x, spot.z)).multiply(quat(AXIS_X, 0.28));
  }

  // ---------- Позы ----------

  private deckPose(index: number): Pose {
    return {
      position: this.deckSpot.position.clone().setY(DECK_BOTTOM + index * STACK_STEP),
      quaternion: lying(this.deckSpot.yaw, false),
      scale: TABLE_CARD,
    };
  }

  /**
   * Карты взятки ложатся по кругу: каждая — перед тем, кто ею сходил, и повёрнута к нему.
   * Круг сдвинут от меня вглубь стола, чтобы мой веер его не закрывал.
   */
  /**
   * Карты взятки ложатся в ряд посередине стола, слева направо по порядку хода, лицом ко мне —
   * как на превью стола из 3D-сессии. Чуть повёрнуты, чтобы не выглядели выложенными по линейке.
   */
  private trickPose(seat: number, order: number, card: Card): Pose {
    const spot = SEATS[seat];
    return {
      position: new THREE.Vector3(
        Math.sign(Math.round(spot.x)) * TRICK_RADIUS,
        0.09 + order * 0.03,
        TRICK_CENTER_Z + (seat === 0 ? TRICK_RADIUS : seat === 2 ? -TRICK_RADIUS : 0),
      ),
      quaternion: lying(-Math.sign(Math.round(spot.x)) * TRICK_TILT + jitter(cardLabel(card)) * 0.6, true),
      scale: 1.15 * TABLE_CARD, // тот же размер, что у открытого козыря рядом с колодой
    };
  }

  /** Козырь лежит открытым рядом с колодой (ближе к центру), чуть крупнее обычной карты. */
  private trumpRestPose(): Pose {
    return { position: this.deckSpot.trump.clone(), quaternion: lying(this.deckSpot.yaw, true), scale: 1.15 * TABLE_CARD };
  }

  /**
   * Веер карт в руках соперника: рубашкой к остальным. Карты расходятся из одной точки
   * у кистей — как настоящий веер, и раскладка сама подстраивается под число карт.
   */
  private opponentPose(seat: number, index: number, count: number): PoseSource {
    return () => {
      // Хват из Blender: веер зажат в кулаке персонажа (fit_grip.py → grip.json, Character.fanPose).
      const held = this.fanPoseOf(seat, index, count);
      if (held) return held;
      const spot = SEATS[seat];
      const length = Math.hypot(spot.x, spot.z);
      const dx = spot.x / length;
      const dz = spot.z / length;
      const yaw = Math.atan2(dx, dz);
      const pivot = this.handAnchor(seat)?.position ?? new THREE.Vector3(dx * 7.9, 0.6, dz * 7.9);
      const offset = index - (count - 1) / 2;
      // Чем больше карт, тем меньше угол между ними — веер не «разваливается».
      const step = Math.min(0.16, 1.15 / Math.max(1, count - 1));
      const quaternion = quat(AXIS_Y, yaw).multiply(quat(AXIS_X, 0.28)).multiply(quat(AXIS_Z, -offset * step));
      // Центр карты — над точкой хвата; небольшой сдвиг в глубину, чтобы карты не сливались.
      const center = new THREE.Vector3(0, 0.82 * CARD_SIZE, index * 0.014).applyQuaternion(quaternion).add(pivot);
      return { position: center, quaternion, scale: 0.92 };
    };
  }

  /** Моя рука: веер внизу экрана, привязан к камере. */
  private myHandPose(label: string, index: number, count: number, playable: boolean): PoseSource {
    return () => {
      if (this.handOnTable) {
        // Рука лежит на столе у моего края, лицом вверх; выбранная и «под мышкой» чуть приподнята к центру.
        const offset = index - (count - 1) / 2;
        const lifted = this.selected === label ? 1 : this.hovered === label && playable ? 0.5 : 0;
        return {
          position: seatPoint(0, offset * TABLE_HAND_SPACING, 0.05 + index * 0.012 + lifted * 0.18, TABLE_HAND_FROM_CENTER - lifted * 0.45),
          quaternion: lying(SEATS[0].angle, true),
          scale: TABLE_HAND_SCALE,
        };
      }
      const camera = this.stage.camera;
      // Раскладку считаем так, будто веер в 5 единицах от глаз (на вертикальном экране — в 4.6),
      // а потом уменьшаем всё в одно и то же число раз и ставим веер у самых глаз:
      // на экране карты того же размера, но они всегда над столом и не уходят в сукно,
      // даже когда игрок смотрит вниз или подаётся вперёд.
      const distance = camera.aspect < 1 ? 4.6 : 5.0;
      // Приближение сужает угол обзора — веер уменьшаем во столько же раз, чтобы он не «рос».
      const zoom = this.stage.zoom();
      const shrink = HAND_NEAR / distance;
      const halfHeight = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * distance * zoom;
      const halfWidth = halfHeight * camera.aspect;
      // Карты веера — одной и той же доли высоты экрана при любом угле обзора
      // (на широком экране обзор уже, и без этого веер разрастался на полстола).
      let unit = halfHeight / (HAND_REFERENCE_TAN * distance);

      // Карты не должны «слипаться»: у каждой видна полоска не уже 0.42 ширины карты
      // (с уголком ранга и масти). На узком экране веер для этого чуть уменьшается.
      if (count > 1) unit = Math.min(unit, (halfWidth * 2 * 0.96) / (0.42 * (count - 1) + 1.1));
      const spacing = count > 1 ? Math.min(0.78 * unit, (halfWidth * 2 * 0.96 - 1.1 * unit) / (count - 1)) : 0;
      const offset = index - (count - 1) / 2;
      const raised =
        ((playable ? 0.14 : 0) + (this.hovered === label && playable ? 0.14 : 0) + (this.selected === label ? 0.36 : 0)) * unit;
      // Веер в нижней части экрана, на 10–20 % выше нижнего края, под рядом взятки.
      const away = this.handAway ? halfHeight * 0.85 : 0;
      const baseY = -halfHeight * 0.62;
      // Каждая следующая карта заметно ближе к глазам, чтобы соседние карты не прорезали
      // друг друга (поднятая карта наклонена и иначе «втыкалась» в соседнюю). Чтобы на экране
      // это не было видно, ближнюю карту во столько же раз уменьшаем и сдвигаем к центру.
      const depth = index * 0.12;
      const near = (distance - depth) / distance;
      const local = new THREE.Vector3(
        offset * spacing * near,
        (baseY - offset * offset * 0.012 * unit + raised - away) * near,
        -distance + depth,
      ).multiplyScalar(shrink);
      local.x /= zoom;
      local.y /= zoom;
      return {
        position: local.applyMatrix4(camera.matrixWorld),
        quaternion: camera.quaternion.clone().multiply(quat(AXIS_Z, -offset * 0.035)).multiply(quat(AXIS_X, -0.22)),
        // Свой веер — прежнего размера на экране (карты стали крупнее, а веер и так близко).
        scale: ((this.selected === label ? 1.08 : 1) * shrink * unit * near) / zoom / CARD_SIZE,
      };
    };
  }

  private pilePose(seat: number): Pose {
    return {
      // Взятка летит в ячейку того, кто её взял, поверх слитков.
      position: seatPoint(seat, TRICK_TRAY[0], 0.5, TRICK_TRAY[1]),
      quaternion: lying(SEATS[seat].angle, false),
      scale: 0.8 * TABLE_CARD,
    };
  }

  /** Место карты номер `index` из `count` в зоне игрока: ряд с нахлёстом, рубашкой вверх, к игроку. */
  private zonePose(seat: number, index: number, count: number, faceUp = false): Pose {
    const offset = index - (count - 1) / 2;
    // Чуть-чуть неровно, как кладёт живой человек, но одинаково для одной и той же карты.
    const wobble = Math.sin(seat * 12.9898 + index * 78.233) * 43758.5453;
    const noise = wobble - Math.floor(wobble) - 0.5;
    return {
      position: seatPoint(seat, offset * ZONE_SPACING + noise * 0.04, 0.025 + index * STACK_STEP, ZONE_FROM_CENTER + noise * 0.05),
      quaternion: lying(SEATS[seat].angle + noise * 0.07, faceUp),
      scale: TABLE_CARD,
    };
  }

  /**
   * Раздача по одной карте: строго по часовой стрелке, начиная с `firstSeat`, круг за кругом.
   * Сколько карт и кому — уже решила логика (state.hands); здесь только показываем.
   * Каждая карта: отделяется от верха колоды → чуть поднимается → летит дугой, слегка
   * поворачиваясь, с тенью под собой → ложится в зону игрока рубашкой вверх → пауза → следующая.
   * Свои карты тоже летят рубашкой вверх; открываются, когда игрок берёт их в руку.
   * В раундах по 9 карт последняя карта раздающего ложится лицом вверх — это козырь.
   */
  deal(state: TableState, options: DealOptions): Promise<void> {
    // Две раздачи одновременно не идут: новая ждёт, пока закончится прежняя.
    if (this.dealRun) return this.dealRun.then(() => this.deal(state, options));
    this.dealRun = this.runDeal(state, options).finally(() => {
      this.dealRun = null;
      this.dealHold = false;
      this.flying = null;
      this.flyShadow.visible = false;
    });
    return this.dealRun;
  }

  get dealing(): boolean {
    return this.dealRun !== null;
  }

  /**
   * Раздача начинается (логика уже раздала, камера ещё поднимается): до самой раздачи стол
   * не перекладываем, иначе карты «телепортируются» в руки. Снимается после deal() или вручную.
   */
  holdForDeal(on: boolean): void {
    this.dealHold = on;
  }

  private async runDeal(state: TableState, options: DealOptions): Promise<void> {
    this.state = state;
    this.hideTrump();
    // Места с картами — по часовой стрелке от первого получателя.
    const seats = [0, 1, 2, 3]
      .map((i) => (options.firstSeat + i) % 4)
      .filter((seat) => state.hands[seat].length > 0);
    const perSeat = Math.max(0, ...seats.map((seat) => state.hands[seat].length));
    const trumpLabel = state.trumpCard ? cardLabel(state.trumpCard) : null;

    // Мои карты по ключам: в раунде по 9 карт, если раздаю я, последней мне приходит козырь.
    const myLabels = state.hands[0].flatMap((card) => (card ? [cardLabel(card)] : []));
    if (state.trumpSeat === 0 && trumpLabel && myLabels.includes(trumpLabel)) {
      myLabels.splice(myLabels.indexOf(trumpLabel), 1);
      myLabels.push(trumpLabel);
    }
    const myCards = new Map(state.hands[0].flatMap((card) => (card ? [[cardLabel(card), card] as const] : [])));

    // Колода: верхняя карта — с самым большим номером.
    const deck = new Map(this.cards.filter((card) => card.key.startsWith('d:')).map((card) => [Number(card.key.slice(2)), card]));
    let top = 35;
    const takeTop = (): Card3D => {
      while (top >= 0 && !deck.has(top)) top--;
      const card = this.liftOffDeck(deck.get(top)) ?? this.cards.find((c) => !c.mesh.visible) ?? this.cards[0];
      deck.delete(top);
      top--;
      return card;
    };

    // Чем больше карт, тем чаще они вылетают (следующая — не дожидаясь, пока ляжет предыдущая):
    // вся раздача укладывается в пару секунд даже вчетвером по 9 карт.
    const totalCards = seats.reduce((sum, seat) => sum + state.hands[seat].length, 0);
    const interval = dealInterval(totalCards);
    const flights: Promise<void>[] = [];

    // Раздающий берёт колоду в левую руку и раздаёт с неё; в конце кладёт остаток на стол.
    const palm = !options.skipped() && options.dealerPalm?.() ? options.dealerPalm : null;
    const speed0 = Math.max(0.1, options.speed);
    if (palm) {
      const yaw = SEATS[state.dealerSeat].angle + 0.1;
      const inHand = (index: number): PoseSource => () =>
        options.dealerDeck?.(index) ?? {
          position: (palm() ?? this.deckSpot.position).clone().add(new THREE.Vector3(0, 0.05 + index * STACK_STEP, 0)),
          quaternion: lying(yaw, false),
          scale: 0.85,
        };
      for (const [index, card] of deck) void card.moveTo(inHand(index), { duration: 0.3 / speed0, arc: 0.25, delay: index * 0.003 });
      await this.pause(0.35 / speed0);
    }
    // Вылеты — по часам от начала раздачи: неточность таймеров не накапливается от карты к карте.
    const started = performance.now();
    let launched = 0;

    for (let round = 0; round < perSeat; round++) {
      for (const seat of seats) {
        if (round >= state.hands[seat].length) continue;
        const card = takeTop();
        card.key = seat === 0 ? `c:${myLabels[round]}` : `h${seat}:${round}`;
        card.setFace(null);
        card.setLook('normal');
        card.mesh.visible = true;
        // Последняя карта раздающего в раунде по 9 карт — козырь, ложится лицом вверх.
        const isTrump = state.trumpSeat === seat && round === state.hands[seat].length - 1 && state.trumpCard !== null;
        if (isTrump) card.setFace(state.trumpCard);
        // Свои карты я вижу всегда: они ложатся в мою зону лицом вверх (чужие — рубашкой).
        const mine = seat === 0 ? (myCards.get(myLabels[round]) ?? null) : null;
        if (mine) card.setFace(mine);
        const target = this.zonePose(seat, round, state.hands[seat].length, isTrump || mine !== null);

        if (options.skipped()) {
          card.place(target);
          continue;
        }
        const speed = Math.max(0.1, options.speed);
        // 1) Верхняя карта отделяется от колоды и чуть поднимается, разворачиваясь к получателю.
        const lift: Pose = {
          position: card.mesh.position.clone().add(new THREE.Vector3(0, 0.32, 0)),
          quaternion: lying(THREE.MathUtils.lerp(this.deckSpot.yaw, SEATS[seat].angle, 0.25), false),
          scale: TABLE_CARD,
        };
        const flight = async () => {
          await card.moveTo(lift, { duration: DEAL_LIFT / speed });
          if (options.skipped()) {
            card.place(target);
            return;
          }
          // 2) Полёт дугой к зоне игрока, с лёгким поворотом и тенью на сукне.
          this.flying = card;
          await card.moveTo(target, { duration: DEAL_FLIGHT / speed, arc: 0.55, spin: 0.35 * (seat % 2 === 0 ? 1 : -1) });
          if (this.flying === card) {
            this.flying = null;
            this.flyShadow.visible = false;
          }
          options.onLand?.();
        };
        flights.push(flight());
        // 3) Следующая карта — через интервал (карт много — интервал короче).
        launched++;
        if (!options.skipped()) await this.pause(Math.max(0, started / 1000 + (launched * interval) / speed - performance.now() / 1000));
      }
    }
    await Promise.all(flights);
    if (palm) {
      // Колода из руки ложится на стол, на своё место.
      for (const [index, card] of deck) {
        if (options.skipped()) card.place(this.deckPose(index));
        else void card.moveTo(this.deckPose(index), { duration: 0.4 / speed0, arc: 0.2, delay: index * 0.004 });
      }
      if (!options.skipped()) await this.pause(0.45 / speed0);
    }

    // Остаток колоды выравниваем, а в остальных раундах козырь открывается с верха колоды.
    if (state.trumpCard && state.trumpSeat === null) this.layTrump(state.trumpCard, options.skipped() ? 0 : 0.15);
  }

  /** Карта снимается с колоды, пока та лежит одним предметом: начинает путь с её верха, а не изнутри. */
  private liftOffDeck(card: Card3D | undefined): Card3D | undefined {
    if (card && this.deckStack.group.visible) card.mesh.position.y = Math.max(card.mesh.position.y, this.deckStack.top);
    return card;
  }

  /** Колода спокойно лежит — вместо её карт показываем стопку; тасуют, несут или раздают с руки — сами карты. */
  private showDeck(): void {
    let count = 0;
    let still = !this.shuffling;
    for (const card of this.cards) {
      if (!card.key.startsWith('d:')) continue;
      count++;
      if (card.moving || card.following) still = false;
    }
    for (const card of this.cards) if (card.key.startsWith('d:')) card.mesh.visible = !still;
    this.deckStack.show(still ? count : 0, this.deckSpot.position, this.deckSpot.yaw, TABLE_CARD);
  }

  private pause(seconds: number): Promise<void> {
    return new Promise((resolve) => window.setTimeout(resolve, seconds * 1000));
  }

  /** Показать всем козырь — последнюю карту раздающего (раунды по 9 карт). Зовётся после возврата камеры. */
  revealTrump(): void {
    const state = this.state;
    if (!state?.trumpCard || state.trumpSeat === null) return;
    const seat = state.trumpSeat;
    const from = seat === 0 ? this.zonePose(0, 0, 1).position : (this.handAnchor(seat)?.position ?? this.zonePose(seat, 0, 1).position);
    this.showTrump(state.trumpCard, 0, from);
  }

  // ---------- Обновление раскладки ----------

  /**
   * Привести стол к новому состоянию. `deal` — это раздача: карты разлетаются из колоды
   * по одной, по часовой стрелке, начиная с места `firstSeat`.
   */
  sync(state: TableState, options: { deal?: boolean; firstSeat?: number; pickup?: number } = {}): void {
    this.state = state;
    // Пока карты раздаются по одной (и пока раздача готовится), раскладку не трогаем:
    // раздача сама кладёт карты по местам. Предметы, сработавшие с раздачей, покажем сразу после неё.
    if (this.dealRun || this.dealHold) return;
    this.syncItems(state);
    let pickupIndex = 0;
    // Колода — у раздающего; после раздачи — у следующего раздающего.
    const handModeChanged = this.handOnTable !== this.lastHandOnTable;
    this.lastHandOnTable = this.handOnTable;
    const handMoved = state.handAway !== this.handAway || handModeChanged;
    this.handAway = state.handAway;
    const deckSeat = options.deal ? state.dealerSeat : state.deckSeat;
    const deckMoved = deckSeat !== this.deckSeat;
    this.deckSeat = deckSeat;
    this.deckSpot = TableView.deckSpotFor(deckSeat);
    interface Wanted {
      key: string;
      face: Card | null;
      pose: PoseSource;
      move: MoveOptions;
      look: 'normal' | 'dim' | 'lit' | 'chosen';
      prefer: string;
      /** Карта взятки: кто ею сходил. */
      thrower?: number;
    }
    const wanted: Wanted[] = [];
    // В кого ещё только стреляют — те держат карты в руках до выстрела.
    const dead = new Set((state.deadSeats ?? []).filter((seat) => !this.dying.includes(seat)));
    const firstSeat = options.firstSeat ?? 1;
    const dealDelay = (seat: number, index: number) =>
      options.deal ? 0.5 + (index * 4 + ((seat - firstSeat + 4) % 4)) * 0.085 : 0;

    state.hands.forEach((hand, seat) => {
      hand.forEach((card, index) => {
        const move: MoveOptions = options.deal
          ? { delay: dealDelay(seat, index), duration: 0.36, arc: 1.3 }
          : { duration: 0.25 };
        if (seat === 0 && card) {
          const label = cardLabel(card);
          const myTurn = state.playable.length > 0;
          const playable = state.playable.some((c) => cardLabel(c) === label);
          wanted.push({
            key: `c:${label}`,
            face: card,
            pose: this.myHandPose(label, index, hand.length, myTurn && playable),
            move,
            // При моём заказе подсвечены все карты: по ним считаю, сколько взяток возьму.
            look: dead.has(0) ? 'dim' : state.bidding ? 'lit' : !myTurn ? 'normal' : !playable ? 'dim' : this.selected === label ? 'chosen' : 'lit',
            prefer: 'd:',
          });
        } else if (seat === 0 && state.blind) {
          const label = `b:${index}`;
          const playable = state.blind[index] === true;
          wanted.push({
            key: label,
            face: null,
            pose: this.myHandPose(label, index, hand.length, playable),
            move,
            look: !playable ? 'dim' : this.selected === label ? 'chosen' : 'lit',
            prefer: this.cards.some((c) => c.key.startsWith('h0:')) ? 'h0:' : 'b:',
          });
        } else {
          wanted.push({
            key: `h${seat}:${index}`,
            face: null,
            pose: dead.has(seat) ? this.zonePose(seat, index, hand.length) : this.opponentPose(seat, index, hand.length),
            move,
            look: 'normal',
            prefer: 'd:',
          });
        }
      });
    });

    state.trick.forEach((play, order) => {
      wanted.push({
        key: trickKey(play),
        face: play.card,
        pose: this.trickPose(play.seat, order, play.card),
        // Ход: карта ложится на стол ровно, без подскока (подскок — только у раздачи).
        move: { duration: 0.4 },
        look: 'normal',
        prefer: play.seat === 0 && this.cards.some((c) => c.key.startsWith('b:')) ? 'b:' : `h${play.seat}:`,
        thrower: play.seat,
      });
    });

    for (let i = 0; i < state.deckCount; i++) {
      wanted.push({ key: `d:${i}`, face: null, pose: this.deckPose(i), move: { duration: 0.2 }, look: 'normal', prefer: 'x:' });
    }

    // Какие 3D-карты уже стоят на нужных местах, а какие свободны.
    const byKey = new Map(this.cards.map((card) => [card.key, card]));
    const wantedKeys = new Set(wanted.map((w) => w.key));
    const free = this.cards.filter((card) => !wantedKeys.has(card.key));

    for (const want of wanted) {
      let card = byKey.get(want.key);
      const isNew = !card;
      if (!card) {
        // Берём свободную карту: лучше ту, что лежит «рядом» (в руке ходившего, в колоде).
        let index = -1;
        for (let i = free.length - 1; i >= 0; i--) {
          if (free[i].key.startsWith(want.prefer)) {
            index = i;
            break;
          }
        }
        if (index < 0) index = free.length - 1;
        card = free.splice(index, 1)[0];
        if (!card.mesh.visible) {
          card.place(this.deckPose(0)); // спрятанная карта появляется из колоды
          card.mesh.visible = true;
        }
        card.key = want.key;
      }
      if (card.face !== want.face) card.setFace(want.face);
      card.setLook(want.look);
      const thrownAt = want.key.startsWith('c:') && isNew ? this.thrown.get(want.thrower ?? -1) : undefined;
      // Сколько карта ещё в руке: по анимации руки (тот же шаг кадра, что у карты), а если персонажа
      // нет — по часам с начала броска.
      const releaseIn =
        thrownAt === undefined || want.thrower === undefined
          ? null
          : this.throwReleaseIn(want.thrower) ?? (performance.now() - thrownAt < THROW_HOLD * 1000 ? THROW_HOLD - (performance.now() - thrownAt) / 1000 : null);
      if (releaseIn !== null && want.thrower !== undefined) {
        // Бросок сверху вниз: карта сначала в руке (замах), потом летит на стол, крутясь.
        const seat = want.thrower;
        this.thrown.delete(seat);
        const hold = releaseIn;
        const inHand: PoseSource = () =>
          this.throwCardPoseOf(seat) ?? {
            position: this.throwPalm(seat) ?? card.mesh.position.clone(),
            quaternion: this.fanQuaternion(seat),
            scale: 0.92,
          };
        const target = card;
        const key = want.key;
        this.throwing.add(target);
        void target
          .moveVia(inHand, { duration: Math.max(0.08, hold) }, want.pose, { duration: 0.22, arc: 0.3, spin: seat % 2 === 0 ? 0.6 : -0.6 })
          .then(() => {
            this.throwing.delete(target);
            if (target.key === key) this.onTrickLand(seat, target.face);
          });
      } else if (isNew && want.key.startsWith('c:') && want.thrower !== undefined) {
        const target = card;
        const { key, thrower } = want;
        void target.moveTo(want.pose, want.move).then(() => {
          if (target.key === key) this.onTrickLand(thrower, target.face);
        });
      } else if (isNew || options.deal) void card.moveTo(want.pose, want.move);
      // Карта в броске (в руке или в полёте из неё) — летит сама, её не трогаем.
      else if (this.throwing.has(card) && card.key === want.key) continue;
      // Раздача закончилась — игроки берут карты из своих зон в руки (`pickup` — скорость).
      else if (options.pickup && /^[cbh]/.test(want.key)) {
        const speed = Math.max(0.1, options.pickup);
        void card.moveTo(want.pose, { duration: 0.55 / speed, arc: 0.6, delay: (pickupIndex++ % 9) * 0.05 / speed });
      }
      // Колода переезжает к следующему раздающему плавно, дугой, карта за картой.
      else if (deckMoved && want.key.startsWith('d:')) void card.moveTo(want.pose, { duration: 0.7, arc: 0.9, delay: Number(want.key.slice(2)) * 0.012 });
      // Веер уезжает и возвращается плавно, карты чуть друг за другом.
      else if (handMoved && (want.key.startsWith('b:') || (want.key.startsWith('c:') && state.hands[0].some((c) => c && `c:${cardLabel(c)}` === want.key)))) {
        // Рука ложится на стол / поднимается в веер: небольшая дуга, карты чуть друг за другом.
        // На стол (перед подъёмом камеры наверх) — втрое быстрее, чем обратно в веер.
        const quick = handModeChanged && this.handOnTable ? 3 : 1;
        void card.moveTo(want.pose, {
          duration: (handModeChanged ? 0.5 : 0.45) / quick,
          arc: handModeChanged ? 0.35 : 0,
          delay: ((want.key.length % 4) * 0.03) / quick,
        });
      }
      // Колода уже на месте — не трогаем: иначе на каждом ходе стопка на миг сменялась отдельными картами и «прыгала».
      else if (want.key.startsWith('d:') && card.headedTo(want.pose)) continue;
      else void card.moveTo(want.pose, { duration: 0.18 });
    }

    // Лишние карты (например, собранные взятки) прячем.
    free.forEach((card, i) => {
      card.key = `x:${i}`;
      card.mesh.visible = false;
    });

    this.gold.sync(state.bids, state.taken);
    if (!state.trumpCard) this.hideTrump();
    else if (options.deal) {
      const delay = 0.6 + state.hands.flat().length * 0.085;
      // Крупно всем показываем только последнюю карту раздающего (раунды по 9 карт):
      // она видна всем, а потом уходит ему в руку. Иначе козырь просто открывается на столе у колоды.
      if (state.trumpSeat !== null) this.showTrump(state.trumpCard, delay);
      else this.layTrump(state.trumpCard, delay);
    }
    else if (this.trumpTimer <= 0) this.restTrump(state.trumpCard, state.trumpSeat);
    // Козырь под колодой переезжает вместе с ней.
    if (deckMoved && this.trumpTimer <= 0 && this.trumpCard.mesh.visible && state.trumpSeat === null) {
      void this.trumpCard.moveTo(this.trumpRestPose(), { duration: 0.7, arc: 0.9 });
    }
  }

  /** Козырь с верха колоды переворачивается и ложится рядом с ней. */
  private layTrump(card: Card, delay: number): void {
    this.trumpTimer = 0;
    this.trumpCard.setFace(card);
    this.trumpCard.setLook('normal');
    this.trumpCard.place({ position: this.deckSpot.position.clone().setY(0.6), quaternion: lying(this.deckSpot.yaw, false), scale: TABLE_CARD });
    this.trumpCard.mesh.visible = true;
    void this.trumpCard.moveTo(this.trumpRestPose(), { duration: 0.5, arc: 0.5, delay });
  }

  /** Козырь без показа (например, продолжили сохранённую партию): сразу на своё место. */
  private restTrump(card: Card, seat: number | null): void {
    if (seat !== null) {
      this.trumpCard.mesh.visible = false;
      return;
    }
    if (this.trumpCard.mesh.visible && this.trumpCard.face === card) return;
    this.trumpCard.setFace(card);
    this.trumpCard.setLook('normal');
    this.trumpCard.place(this.trumpRestPose());
    this.trumpCard.mesh.visible = true;
  }

  /** Показать всем карту, определившую козырь: она поднимается над столом на несколько секунд. */
  private showTrump(card: Card, delay: number, from?: THREE.Vector3): void {
    this.trumpCard.setFace(card);
    this.trumpCard.setLook('lit');
    this.trumpCard.mesh.visible = true;
    const start = from ? from.clone().setY(Math.max(0.6, from.y)) : this.deckSpot.position.clone().setY(0.6);
    this.trumpCard.place({ position: start, quaternion: lying(this.deckSpot.yaw, false), scale: TABLE_CARD });
    // Карта развёрнута лицом к камере, чтобы её было видно с любого места.
    const pose: PoseSource = () => ({
      position: new THREE.Vector3(0, 2.3, -0.6),
      quaternion: this.stage.camera.quaternion.clone(),
      scale: 2.1,
    });
    void this.trumpCard.moveTo(pose, { duration: 0.6, arc: 0.6, delay });
    this.trumpTimer = delay + 0.6 + TRUMP_SHOW_SECONDS;
  }

  private hideTrump(): void {
    this.trumpTimer = 0;
    this.trumpCard.mesh.visible = false;
  }

  /** Сыгранная взятка улетает к тому, кто её взял, и исчезает. */
  async collectTrick(winnerSeat: number): Promise<void> {
    const trick = this.cards.filter((card) => this.state?.trick.some((p) => trickKey(p) === card.key));
    const pose = this.pilePose(winnerSeat);
    // Каждая карта — чуть выше предыдущей (шаг больше толщины карты): в одной плоскости карты мерцали бы.
    const stacked = (i: number): Pose => ({ ...pose, position: pose.position.clone().setY(pose.position.y + i * STACK_STEP) });
    await Promise.all(trick.map((card, i) => card.moveTo(stacked(i), { duration: 0.5, delay: i * 0.05 })));
    trick.forEach((card, i) => {
      card.mesh.visible = false;
      card.key = `x:t${i}`;
    });
  }

  /** Короткое «тасование»: половинки колоды расходятся и сходятся. Дождись конца перед раздачей. */
  /**
   * Тасовка руками раздающего (DEAL_TIMING.shuffle = 2 с: подход 0.3, работа 1.4, отход 0.3) в одной
   * из трёх манер (по разбору видео, docs/hand-motion-reference.md):
   *  riffle   — на сукне перед ним: половины «домиком», карты попеременно ложатся в середину;
   *  overhand — на весу у груди: из правой стопки пачки по 6 карт падают в левую;
   *  strip    — на сукне: колода в правой руке, пачки сбрасываются рядом в новую стопку.
   */
  async shuffle(speed = 1, style: 'riffle' | 'overhand' | 'strip' = 'riffle'): Promise<void> {
    this.shuffling = true;
    try {
      await this.shuffleCards(speed, style);
    } finally {
      this.shuffling = false;
    }
  }
  private shuffling = false;

  private async shuffleCards(speed: number, style: 'riffle' | 'overhand' | 'strip'): Promise<void> {
    const deck = this.cards.filter((card) => card.key.startsWith('d:'));
    const s = Math.max(0.1, speed);
    const seat = this.deckSeat;
    const yaw = SEATS[seat].angle;
    // Раздаю я — моих рук не видно, а край стола у меня внизу кадра обрезан: тасую ближе к центру.
    const from = seat === 0 ? 5.6 * TABLE_GROWTH : SHUFFLE_FROM_CENTER;
    const near = (i: number, side = 0, lift = 0, turn = 0, fromCenter = from): Pose => ({
      position: seatPoint(seat, side, DECK_BOTTOM + lift + i * STACK_STEP, fromCenter),
      quaternion: lying(yaw + turn, false),
      scale: TABLE_CARD,
    });
    const all = (poses: (i: number) => Pose, duration: number, stagger = 0.005) =>
      Promise.all(deck.map((card, i) => card.moveTo(poses(i), { duration: duration / s, delay: ((i % 4) * stagger) / s })));
    const wait = (seconds: number) => new Promise<void>((resolve) => setTimeout(resolve, (seconds * 1000) / s));

    if (style === 'overhand') {
      // У груди раздающего, над бортиком: колода в руках на высоте ~1.1 над сукном.
      const air = (i: number, side: number) => near(i, side, 1.05, 0, seat === 0 ? 6.2 : 8.0);
      await all((i) => air(i, 0.2), 0.3);
      let left = 0;
      const packet = 6;
      for (let start = deck.length - packet; start >= 0; start -= packet) {
        // Верхняя пачка правой стопки падает на левую стопку.
        const group = deck.slice(start, start + packet);
        await Promise.all(group.map((card, k) => card.moveTo(air(left + k, -0.25), { duration: 0.2 / s })));
        left += group.length;
        await wait(0.033);
      }
      // Пачки легли одна на другую в обратном порядке.
      const order = [...deck].reverse();
      order.forEach((card, i) => (card.key = `d:${i}`));
      await Promise.all(order.map((card, i) => card.moveTo(this.deckPose(i), { duration: 0.3 / s, delay: ((i % 4) * 0.005) / s })));
      return;
    }

    if (style === 'strip') {
      await all((i) => near(i), 0.3);
      // Колода в правой руке над сукном; пачки сбрасываются в новую стопку слева.
      await all((i) => near(i, 0, 0.3), 0.15);
      let pile = 0;
      const packet = 6;
      for (let start = deck.length - packet; start >= 0; start -= packet) {
        const group = deck.slice(start, start + packet);
        await Promise.all(group.map((card, k) => card.moveTo(near(pile + k, -0.85), { duration: 0.12 / s })));
        pile += group.length;
        await wait(0.07);
      }
      const order = [...deck].reverse();
      order.forEach((card, i) => (card.key = `d:${i}`));
      await Promise.all(order.map((card, i) => card.moveTo(this.deckPose(i), { duration: 0.3 / s, delay: ((i % 4) * 0.005) / s })));
      return;
    }

    // Рифл: подход (0.3 с), два цикла по 0.65 с, отход (0.3 с).
    await all((i) => near(i), 0.28, 0.005);
    for (let pass = 0; pass < 2; pass++) {
      await Promise.all(
        deck.map((card, i) => {
          const left = i >= deck.length / 2;
          const level = left ? i - deck.length / 2 : i;
          // Половины лишь чуть расходятся (ладони рядом), карты не взлетают — скользят по сукну.
          return card.moveTo(near(level, left ? -0.45 : 0.45, 0, left ? 0.15 : -0.15), { duration: 0.2 / s });
        }),
      );
      const order = deck.map((_, i) => i).sort((a, b) => (a % 2) - (b % 2) || a - b);
      await Promise.all(
        order.map((index, n) => {
          const interleaved = (n % 2) * Math.ceil(deck.length / 2) + Math.floor(n / 2);
          return deck[index].moveTo(near(interleaved, 0, 0.005), { duration: 0.12 / s, delay: ((n / deck.length) * 0.3) / s });
        }),
      );
      await Promise.all(deck.map((card, i) => card.moveTo(near(i), { duration: 0.1 / s })));
    }
    await all((i) => this.deckPose(i), 0.28, 0.005);
  }

  /** Какая карта моей руки находится под точкой экрана (или null). */
  pick(clientX: number, clientY: number): string | null {
    const rect = this.stage.canvas.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    const raycaster = new THREE.Raycaster();
    raycaster.layers.enableAll(); // мои карты — на своём слое
    raycaster.setFromCamera(pointer, this.stage.camera);
    const mine = new Set((this.state?.hands[0] ?? []).map((card, i) => (card ? `c:${cardLabel(card)}` : this.state?.blind ? `b:${i}` : '')));
    const meshes = this.cards.filter((card) => card.mesh.visible && mine.has(card.key)).map((card) => card.mesh);
    const hit = raycaster.intersectObjects(meshes, false)[0];
    if (!hit) return null;
    const key = (hit.object.userData.card3d as Card3D).key;
    return key.startsWith('b:') ? key : key.slice(2);
  }

  /** Иду вслепую картой с места `slot`: на стол полетит именно она, остальные закрытые сдвинутся. */
  takeBlind(slot: number): void {
    for (const card of this.cards) {
      if (!card.key.startsWith('b:')) continue;
      const at = Number(card.key.slice(2));
      if (at === slot) card.key = 'b:out';
      else if (at > slot) card.key = `b:${at - 1}`;
    }
  }

  /** Где на экране (по горизонтали) стоят карты моей руки — по порядку веера. */
  handScreenX(): { label: string; x: number }[] {
    const mine = this.state?.hands[0] ?? [];
    return mine.flatMap((card) => {
      if (!card) return [];
      const label = cardLabel(card);
      const card3d = this.cards.find((c) => c.key === `c:${label}`);
      return card3d ? [{ label, x: this.stage.toScreen(card3d.mesh.position).x }] : [];
    });
  }

  /**
   * Верхний край моего веера на экране (пиксели от верха), чтобы подсказки и заказ стояли над картами.
   * Приподнятые под указателем и выбранная карта не считаются — иначе панель прыгала бы за мышью.
   * null — веера на экране нет (карт нет или он убран вниз).
   */
  handScreenTop(): number | null {
    const mine = this.state?.hands[0] ?? [];
    const corner = new THREE.Vector3();
    let top = Infinity;
    let bottomEdge = -Infinity;
    for (const [i, card] of mine.entries()) {
      if (!card && !this.state?.blind) continue;
      const label = card ? cardLabel(card) : `b:${i}`;
      if (label === this.hovered || label === this.selected) continue;
      const card3d = this.cards.find((c) => c.key === (card ? `c:${label}` : label));
      if (!card3d?.mesh.visible) continue;
      for (const [x, y] of [[-0.5, 0.5], [0.5, 0.5], [-0.5, -0.5], [0.5, -0.5]]) {
        corner.set(x * CARD_W, y * CARD_H, 0).applyMatrix4(card3d.mesh.matrixWorld);
        const point = this.stage.toScreen(corner);
        top = Math.min(top, point.y);
        bottomEdge = Math.max(bottomEdge, point.y);
      }
    }
    if (!Number.isFinite(top)) return null;
    // Веер убран вниз за экран (почти весь ниже нижнего края).
    const height = this.stage.canvas.clientHeight;
    if (top > height - 12 || bottomEdge < 0) return null;
    return top;
  }

  /** Есть ли карты в полёте. */
  get busy(): boolean {
    return this.cards.some((card) => card.mesh.visible && card.moving);
  }

  private update(time: number, delta: number): void {
    for (const card of this.cards) card.update(delta);
    this.showDeck();
    // Тень летящей карты: чем выше карта, тем тень больше, мягче и бледнее.
    if (this.flying) {
      const p = this.flying.mesh.position;
      const height = Math.max(0, p.y - 0.03);
      const material = this.flyShadow.material as THREE.MeshBasicMaterial;
      this.flyShadow.visible = true;
      this.flyShadow.position.set(p.x + height * 0.12, 0.012, p.z + height * 0.08);
      this.flyShadow.rotation.z = this.euler.setFromQuaternion(this.flying.mesh.quaternion, 'YXZ').y;
      this.flyShadow.scale.setScalar(1 + height * 0.35);
      material.opacity = 0.45 / (1 + height * 1.4);
    }
    this.gold.update(delta);
    this.trumpCard.update(delta);

    // Показ козыря закончился: карта ложится на стол рядом с колодой
    // или (в раундах по 9 карт) улетает в руку раздающему.
    if (this.trumpTimer > 0) {
      this.trumpTimer -= delta;
      if (this.trumpTimer <= 0) {
        const seat = this.state?.trumpSeat ?? null;
        if (seat === null) {
          this.trumpCard.setLook('normal');
          void this.trumpCard.moveTo(this.trumpRestPose(), { duration: 0.55, arc: 0.4 });
        } else {
          const anchor = seat === 0 ? null : this.handAnchor(seat)?.position;
          const target: PoseSource = anchor
            ? () => ({ position: anchor.clone(), quaternion: lying(SEATS[seat].angle, false), scale: 0.8 })
            : () => {
                // Ко мне — вниз, в мой веер.
                const camera = this.stage.camera;
                const position = new THREE.Vector3(0, -1.4, -5).applyMatrix4(camera.matrixWorld);
                return { position, quaternion: camera.quaternion.clone(), scale: 1 };
              };
          void this.trumpCard.moveTo(target, { duration: 0.5, arc: 0.4 }).then(() => {
            if (this.trumpTimer <= 0 && (this.state?.trumpSeat ?? null) !== null) this.trumpCard.mesh.visible = false;
          });
        }
      }
    }

    // Покер в руке — кайма карты переливается цветами четырёх мастей; эффект масти — только когда им сходили.
    const shimmer = shimmerColor(time, this.shimmerTemp);
    // Покер во взятке — по состоянию стола (у карт в руке и во взятке одинаковые имена мест).
    const trickHasJoker = this.state?.trick.some((play) => isJoker(play.card)) ?? false;
    let jokerOnTable: Card3D | null = null;
    // Комбинации в моей руке: цвета рецептов у каждой карты, пока она у меня в руке (не во взятке).
    // Считаем, когда меняется состояние стола, а не каждый кадр.
    if (this.comboFor !== this.state) {
      this.comboFor = this.state;
      this.comboColors.clear();
      this.comboPlace.clear();
      (this.state?.hands[0] ?? []).forEach((c, index) => c && this.comboPlace.set(cardLabel(c), index));
      const inHand = new Set((this.state?.hands[0] ?? []).flatMap((c) => (c ? [cardLabel(c)] : [])));
      for (const combo of this.state?.combos ?? []) {
        for (const card of combo.cards) {
          const label = cardLabel(card);
          if (inHand.has(label)) this.comboColors.set(label, [...(this.comboColors.get(label) ?? []), RECIPE_COLOR[combo.recipe]]);
        }
      }
    }
    const combos = this.state?.combos ?? [];
    if (this.comboFor === this.state && this.foundFor !== this.state) {
      this.foundFor = this.state;
      const key = combos.map((combo) => `${combo.recipe}:${combo.cards.map(cardLabel).join()}`).join('|');
      if (key !== this.foundKey) this.foundWaiting = key !== '';
      this.foundKey = key;
    }
    this.updateFound(delta);
    const gold = this.foundAge < FOUND_SECONDS ? 1 - this.foundAge / FOUND_SECONDS : 0;
    for (const card of this.cards) {
      const joker = card.mesh.visible && card.face !== null && isJoker(card.face);
      if (joker && trickHasJoker) jokerOnTable = card;
      card.setShimmer(joker && !trickHasJoker ? shimmer : null);
      const label = (this.combosShown || gold > 0) && card.mesh.visible && card.face ? cardLabel(card.face) : '';
      const colors = (label && this.comboColors.get(label)) || null;
      card.setCombo(this.combosShown ? colors : null, (this.comboPlace.get(label) ?? 0) * 0.55, time, delta, colors ? gold : 0);
    }
    if (!trickHasJoker) this.jokerAccented = false;
    else if (jokerOnTable && !jokerOnTable.moving && !this.jokerAccented) {
      this.jokerAccented = true;
      this.accentJoker(jokerOnTable);
    }
    // Мои карты у самых глаз — чётким слоем, в полном разрешении экрана.
    for (const card of this.cards) {
      card.setCrisp(!this.handOnTable && card.mesh.visible && /^[cb]:/.test(card.key) && card.mesh.position.distanceTo(this.stage.camera.position) < CRISP_DISTANCE);
    }
    // Масть над покером на столе: что показать, решает игра (TableState.jokerEffect), здесь — только где.
    const effect = this.state?.jokerEffect ?? null;
    if (effect && effect.suit && jokerOnTable) {
      this.suitEffect.show(effect.suit, effect.badge, jokerOnTable.mesh.position.clone().setY(jokerOnTable.mesh.position.y + 0.35));
    } else {
      this.suitEffect.hide();
    }
    this.suitEffect.update(delta);
    this.noTrump.update(delta, this.stage.camera);
    this.itemFx.update(delta);
    this.shelf.update(delta);
    this.firstPerson.update(delta);
    this.updateContacts();
    this.sparkles.update(delta);
    this.handSparkles.update(delta);
    if (this.jokerFlash < JOKER_FLASH_SECONDS) {
      this.jokerFlash += delta;
      const k = Math.min(1, this.jokerFlash / JOKER_FLASH_SECONDS);
      cardFlash.value.w = Math.min(1, k / 0.15) * (1 - k);
    }
    updateShine(delta, () => [...this.gold.resting(), ...this.shelf.resting()]);
  }

  /** Новая партия: предметы прошлой убрать, её события больше не считаются показанными. */
  resetItems(): void {
    this.lastItemSeq = -1;
    this.itemFx.clear();
    this.shelf.restart();
    this.sparkles.clear();
    this.handSparkles.clear();
    this.noTrump.clear();
  }

  /** Новые применения предметов — показать; раскрытые конверты — открыть. */
  private syncItems(state: TableState): void {
    const shows = state.itemShows ?? [];
    const newest = shows.reduce((max, show) => Math.max(max, show.seq), 0);
    if (this.lastItemSeq < 0) {
      // Первая синхронизация (например, продолжили сохранённую партию): прошлое не проигрываем.
      this.lastItemSeq = newest;
    } else {
      for (const show of shows) if (show.seq > this.lastItemSeq) this.itemFx.play(show);
      this.lastItemSeq = Math.max(this.lastItemSeq, newest);
    }
    this.shelf.sync(state.items ?? []);
    this.itemFx.revealEnvelopes(state.envelopeSeats ?? []);
    this.itemFx.setBlindfolded(state.blindSeats ?? []);
    this.itemFx.setDead(state.deadSeats ?? []);
  }
}

/** Цвета мастей для переливов покера в руке: синий (пики), вишнёвый (бубны), красный (черви), зелёный (трефы). */
const SHIMMER = [0x5a78c8, 0xc0405e, 0xe8453c, 0x3f9a5a].map((c) => new THREE.Color(c));
const SHIMMER_PERIOD = 12; // с на полный круг из четырёх цветов
const SHIMMER_DARK = new THREE.Color(0x140c06);

/**
 * Цвет каймы покера: каждый цвет масти держится, а смена идёт через затемнение — без смеси соседних
 * цветов (синий с красным давали бы фиолетовый, которого у мастей нет).
 */
function shimmerColor(time: number, out: THREE.Color): THREE.Color {
  const x = ((time / SHIMMER_PERIOD) % 1) * SHIMMER.length;
  const i = Math.floor(x);
  const t = x - i; // 0…1 внутри своего цвета
  const fade = t < 0.15 ? 1 - t / 0.15 : t > 0.85 ? (t - 0.85) / 0.15 : 0; // гаснет к краям отрезка
  return out.copy(SHIMMER[i]).lerp(SHIMMER_DARK, fade * 0.85);
}
