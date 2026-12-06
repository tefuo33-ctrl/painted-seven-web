// Поведение персонажа за столом: характер, эмоции, взгляд и «жизнь» между ходами.
//
// Здесь только решения — ЧТО персонаж сейчас чувствует, куда смотрит, как держит голову.
// Как это выглядит на модели (части лица, суставы), решает character.ts по выходу Behavior.output.
//
// Устройство:
//  * Personality — характер (джентльмен, стратег, игрок, загадка): как часто и как сильно он реагирует.
//  * Эмоции по приоритетам: 1 — итог партии, 2 — игровые события, 3 — реакции на соседей, 4 — покой.
//    Более важная эмоция на время вытесняет менее важную, потом лицо плавно возвращается к своему покою.
//  * Взгляд: на того, кто ходит, на свои карты, на стол, на соперника (по реальному месту за столом).
//  * Покой: у каждого свои таймеры — посмотреть в карты, на соседа, откинуться, задуматься, моргнуть.
//
// Поведение получает только реальные события партии (см. ui/reactions.ts) и ничего не знает о чужих
// картах: сила руки приходит, только если её знает этот компьютер, и всё равно часто «блефуется».

/** Выражения лица, которые есть в модели (наборы деталей M_face_<имя>__head). */
export type FaceSet =
  | 'neutral'
  | 'smile'
  | 'laugh'
  | 'angry'
  | 'sad'
  | 'surprised'
  | 'smirk'
  | 'unimpressed'
  | 'furious'
  | 'shocked'
  | 'confident';

/** Эмоции персонажа (из них собирается лицо, наклон головы и корпуса). */
export type Feeling =
  | 'neutral'
  | 'poker_face'
  | 'thinking'
  | 'interested'
  | 'curious'
  | 'confident'
  | 'subtle_smile'
  | 'happy'
  | 'satisfied'
  | 'disappointed'
  | 'frustrated'
  | 'annoyed'
  | 'surprised'
  | 'suspicious'
  | 'smirk'
  | 'regret'
  | 'defeated'
  // Сильные — только в важные моменты (итог партии, большой выигрыш или провал).
  | 'laugh'
  | 'furious'
  | 'shocked';

/**
 * Лицо и поза для эмоции. Брови, глаза и рот берутся из разных наборов модели независимо —
 * так из 11 нарисованных лиц собираются все эмоции. Углы — в радианах, поверх позы из анимаций.
 */
export interface Look {
  brow: FaceSet;
  eyes: FaceSet;
  mouth: FaceSet;
  /** Брови выше (+) или ниже (−), доля от наибольшего сдвига. */
  browRaise: number;
  /** Глаза прищурены: 0 — открыты, 1 — почти закрыты. */
  squint: number;
  /** Голова вниз (+) — к картам; вверх (−) — подбородок приподнят. */
  headDown: number;
  /** Наклон головы к плечу. */
  headTilt: number;
  /** Корпус вперёд (+) или откинулся назад (−). */
  lean: number;
}

const L = (brow: FaceSet, eyes: FaceSet, mouth: FaceSet, rest: Partial<Look> = {}): Look => ({
  brow,
  eyes,
  mouth,
  browRaise: 0,
  squint: 0,
  headDown: 0,
  headTilt: 0,
  lean: 0,
  ...rest,
});

export const FEELINGS: Record<Feeling, Look> = {
  neutral: L('neutral', 'neutral', 'neutral'),
  poker_face: L('neutral', 'neutral', 'unimpressed', { squint: 0.15 }),
  thinking: L('unimpressed', 'unimpressed', 'unimpressed', { headDown: 0.22, headTilt: 0.12, browRaise: -0.3 }),
  interested: L('surprised', 'neutral', 'neutral', { browRaise: 0.2, lean: 0.05, headDown: 0.05 }),
  curious: L('smirk', 'neutral', 'neutral', { headTilt: -0.14, browRaise: 0.3 }),
  confident: L('confident', 'confident', 'confident', { headDown: -0.12, lean: -0.04 }),
  subtle_smile: L('neutral', 'neutral', 'smile'),
  happy: L('neutral', 'laugh', 'smile', { headDown: -0.08, lean: -0.05 }),
  satisfied: L('neutral', 'unimpressed', 'smile', { headDown: -0.06 }),
  disappointed: L('sad', 'neutral', 'sad', { headDown: 0.18, browRaise: 0.2 }),
  frustrated: L('angry', 'unimpressed', 'angry', { headDown: 0.1, lean: 0.03 }),
  annoyed: L('angry', 'unimpressed', 'unimpressed', { squint: 0.2, headTilt: 0.06 }),
  surprised: L('surprised', 'surprised', 'surprised', { headDown: -0.1, lean: -0.08, browRaise: 0.4 }),
  suspicious: L('angry', 'unimpressed', 'neutral', { squint: 0.35, headTilt: 0.1, headDown: 0.04 }),
  smirk: L('smirk', 'neutral', 'smirk', { headTilt: -0.06 }),
  regret: L('sad', 'unimpressed', 'unimpressed', { headDown: 0.2, headTilt: 0.08 }),
  defeated: L('sad', 'unimpressed', 'sad', { headDown: 0.32, lean: 0.12 }),
  laugh: L('neutral', 'laugh', 'laugh', { headDown: -0.18, lean: -0.1 }),
  furious: L('furious', 'unimpressed', 'furious', { lean: 0.08, headDown: 0.06 }),
  shocked: L('surprised', 'shocked', 'shocked', { headDown: -0.15, lean: -0.14, browRaise: 0.5 }),
};

/** Приоритет эмоции: чем меньше число, тем важнее. */
export const Priority = { Critical: 1, Game: 2, Social: 3, Idle: 4 } as const;
export type Priority = (typeof Priority)[keyof typeof Priority];

/** Что произошло в партии — для одного персонажа (см. ui/reactions.ts). */
export type CharacterEvent =
  | { type: 'round_started' }
  /** Раздают карты: смотрит, как они ложатся. */
  | { type: 'deal_started' }
  /** Карты у него в руке. strength 0…1 — сила руки, если этот компьютер её знает (иначе null). */
  | { type: 'cards_received'; strength: number | null }
  | { type: 'betting_started' }
  /** Сделал заказ. big — заказал больше половины карт. */
  | { type: 'bet_placed'; big: boolean }
  | { type: 'turn_started' }
  /** Он сыграл карту. strong — туз или старший козырь. */
  /** next — место того, кто ходит следующим (null — взятка собрана). */
  | { type: 'card_played'; strong: boolean; next: number | null }
  /** Он сыграл джокера (high — «самый сильный»). */
  | { type: 'joker_played'; high: boolean }
  /** Соперник на месте `seat` сыграл джокера. */
  | { type: 'joker_seen'; seat: number }
  /** Он взял взятку. good — она ему нужна (до заказа, в «плюсах»), madeBid — ровно добрал заказ. */
  | { type: 'trick_won'; good: boolean; madeBid: boolean }
  /** Взятку забрал другой (на месте `winner`). hurt — она нужна была ему самому. */
  | { type: 'trick_lost'; winner: number; hurt: boolean }
  /** Перебрал заказ (первая лишняя взятка). */
  | { type: 'busted' }
  /** Понял, что заказ уже не набрать. */
  /** winner — место того, кто взял взятку (из-за неё заказ уже не набрать). */
  | { type: 'undershot'; winner: number }
  /** Итог раунда. result — выполнил, перебор, недобор или просто очки (без заказа). */
  | { type: 'round_finished'; result: 'made' | 'bust' | 'under' | 'plus' | 'minus' | 'zero'; big: boolean }
  | { type: 'match_won' }
  | { type: 'match_lost' }
  /** Штраф или игра на автомате — сердится или расстроен. */
  | { type: 'penalty' }
  | { type: 'auto_play' };

/** Характер: только внешние реакции, на игру не влияет. */
export interface Personality {
  name: 'gentleman' | 'strategist' | 'gambler' | 'enigma';
  /** Лицо в покое. */
  rest: Feeling;
  /** Насколько охотно показывает эмоции (0…1): у сдержанных многие события проходят без реакции. */
  expressive: number;
  /** Насколько охотно улыбается (0…1). */
  smiles: number;
  /** Как часто в покое смотрит в свои карты и на соперников (раз в секунду). */
  cardsRate: number;
  observeRate: number;
  /** Сколько секунд обычно смотрит на соперника. */
  observeHold: [number, number];
  /** Задумавшись, наклоняет голову (рад). */
  thinkTilt: number;
  /** Темп движений головы и корпуса: больше — быстрее. */
  tempo: number;
  /** Иногда откидывается на спинку (раз в секунду). */
  leanBackRate: number;
  /** Раз в сколько секунд моргает (диапазон). */
  blink: [number, number];
  /** Множитель длительности эмоций. */
  hold: number;
}

export const PERSONALITIES: Personality[] = [
  {
    name: 'gentleman',
    rest: 'neutral',
    expressive: 0.45,
    smiles: 0.35,
    cardsRate: 0.05,
    observeRate: 0.09,
    observeHold: [2.2, 4],
    thinkTilt: 0.06,
    tempo: 0.75,
    leanBackRate: 0.015,
    blink: [3, 6.5],
    hold: 1.2,
  },
  {
    name: 'strategist',
    rest: 'neutral',
    expressive: 0.4,
    smiles: 0.25,
    cardsRate: 0.12,
    observeRate: 0.07,
    observeHold: [1.5, 3],
    thinkTilt: 0.16,
    tempo: 1,
    leanBackRate: 0.006,
    blink: [2.5, 5],
    hold: 0.9,
  },
  {
    name: 'gambler',
    rest: 'neutral',
    expressive: 0.9,
    smiles: 0.8,
    cardsRate: 0.06,
    observeRate: 0.06,
    observeHold: [1, 2.2],
    thinkTilt: 0.1,
    tempo: 1.35,
    leanBackRate: 0.03,
    blink: [2, 4.5],
    hold: 1,
  },
  {
    name: 'enigma',
    rest: 'poker_face',
    expressive: 0.2,
    smiles: 0.15,
    cardsRate: 0.03,
    observeRate: 0.08,
    observeHold: [3.5, 6.5],
    thinkTilt: 0.04,
    tempo: 0.6,
    leanBackRate: 0.004,
    blink: [4, 8],
    hold: 1.4,
  },
];

/** Характер игрока: у каждого из четырёх игроков партии — свой, одинаковый на всех компьютерах. */
export function personalityOf(player: number): Personality {
  return PERSONALITIES[((player % 4) + 4) % 4];
}

/** Куда смотрит персонаж. */
export type Gaze =
  | { kind: 'active' } // на того, кто ходит (или на стол, если ходит он сам)
  | { kind: 'seat'; seat: number } // на конкретного соперника
  | { kind: 'cards' } // в свои карты
  | { kind: 'table' }; // на середину стола

/** Что поведение отдаёт модели каждый кадр. */
export interface BehaviorOutput {
  feeling: Feeling;
  look: Look;
  gaze: Gaze;
  /** 0 — глаза открыты, 1 — закрыты (моргание). */
  blink: number;
  /** Качает головой «нет» (рад, по повороту). */
  shake: number;
  /** Кивок (рад). */
  nod: number;
  /** Насколько персонаж сейчас откинулся (0…1) — к наклону корпуса. */
  leanBack: number;
}

interface Active {
  feeling: Feeling;
  priority: Priority;
  left: number;
}

type Rand = () => number;

/** Поведение одного персонажа. */
export class Behavior {
  readonly personality: Personality;
  /** Места других игроков за столом (на кого можно посмотреть). */
  others: number[] = [];
  /** Есть ли у него карты в руках (без карт в них и не смотрит). */
  hasCards = true;
  private random: Rand;
  /** Текущие эмоции по приоритетам (не больше одной на уровень). */
  private active = new Map<Priority, Active>();
  /** Взгляд, заданный событием, и сколько он ещё держится. */
  private eventGaze: { gaze: Gaze; left: number } | null = null;
  /** Взгляд, который начнётся чуть позже (сначала досмотреть, что делает рука). */
  private laterGaze: { gaze: Gaze; wait: number; hold: number } | null = null;
  /** Взгляд от покоя (посмотреть в карты, на соседа) и сколько держится. */
  private idleGaze: { gaze: Gaze; left: number } | null = null;
  private idleWait: number;
  private blinkLeft: number;
  private blinkTime = -1;
  private doubleBlink = false;
  private shakeTime = -1;
  private nodTime = -1;
  private leanBackLeft = 0;
  private leanBack = 0;
  /** Сейчас его ход (думает). */
  private myTurn = false;
  private turnTime = 0;
  /** Раздают карты — следит за ними. */
  private watchingDeal = false;
  /** Только что получил карты: сколько ещё рассматривает (потом — реакция и снова покой). */
  private examine: { left: number; strength: number | null } | null = null;
  /** Выход: переиспользуемый объект, чтобы не создавать каждый кадр. */
  private out: BehaviorOutput;

  constructor(personality: Personality, random: Rand = Math.random) {
    this.personality = personality;
    this.random = random;
    this.idleWait = 1 + random() * 4;
    this.blinkLeft = this.nextBlink();
    this.out = { feeling: personality.rest, look: { ...FEELINGS[personality.rest] }, gaze: { kind: 'active' }, blink: 0, shake: 0, nod: 0, leanBack: 0 };
  }

  private between([a, b]: [number, number]): number {
    return a + (b - a) * this.random();
  }

  private pick<T>(items: T[]): T {
    return items[Math.floor(this.random() * items.length)];
  }

  private nextBlink(): number {
    return this.between(this.personality.blink);
  }

  /**
   * Показать эмоцию. Более важная (меньший priority) не перебивается менее важной; на том же уровне
   * новая заменяет прежнюю. seconds — примерно, с небольшим разбросом и поправкой на характер.
   */
  feel(feeling: Feeling, priority: Priority, seconds: number): void {
    for (const [level, item] of this.active) if (level < priority && item.left > 0.3) return;
    const left = seconds * this.personality.hold * (0.85 + this.random() * 0.3);
    this.active.set(priority, { feeling, priority, left });
  }

  /** Посмотреть куда-то на `seconds` секунд (поверх обычного взгляда). */
  glance(gaze: Gaze, seconds: number): void {
    this.eventGaze = { gaze, left: seconds };
  }

  nod(): void {
    this.nodTime = 0;
  }

  shakeHead(): void {
    this.shakeTime = 0;
  }

  /** С вероятностью, зависящей от характера: сдержанные реагируют реже. */
  private shows(chance: number): boolean {
    return this.random() < chance * (0.35 + 0.65 * this.personality.expressive);
  }

  /** Сосед (по месту за столом), на которого можно посмотреть. */
  private someone(): number | null {
    return this.others.length > 0 ? this.pick(this.others) : null;
  }

  /** Реакция на событие партии. */
  onEvent(event: CharacterEvent): void {
    const p = this.personality;
    const smiles = (chance: number) => this.random() < chance * (0.4 + 0.6 * p.smiles);
    switch (event.type) {
      case 'round_started':
        // Перед раундом все спокойны: снять остатки прошлых эмоций (кроме итога партии).
        this.active.delete(Priority.Game);
        this.active.delete(Priority.Social);
        this.examine = null;
        this.laterGaze = null;
        break;
      case 'deal_started':
        this.watchingDeal = true;
        break;
      case 'cards_received':
        this.watchingDeal = false;
        // Сначала молча рассматривает карты, реакция — потом (см. update).
        this.examine = { left: 1.2 + this.random() * 1.3, strength: event.strength };
        this.glance({ kind: 'cards' }, this.examine.left + 0.6);
        break;
      case 'betting_started':
        break;
      case 'bet_placed': {
        // Уверенность и сомнение не связаны с картами напрямую: иногда наоборот.
        const bold = event.big ? this.random() < 0.65 : this.random() < 0.25;
        if (this.shows(0.6)) this.feel(bold ? this.pick<Feeling>(['confident', 'smirk']) : this.pick<Feeling>(['thinking', 'poker_face']), Priority.Game, 1.6);
        break;
      }
      case 'turn_started':
        break;
      case 'card_played':
        // Внимание — на стол, лёгкий наклон головы; после хода иногда смотрит на следующего.
        this.glance({ kind: 'table' }, 0.9 + this.random() * 0.4);
        if (event.strong && this.shows(0.35)) this.feel(smiles(0.6) ? 'smirk' : 'confident', Priority.Game, 1.3);
        // Иногда, положив карту, коротко смотрит на того, кто ходит следующим (после взгляда на стол).
        if (event.next !== null && this.others.includes(event.next) && this.random() < 0.15 + 2 * p.observeRate) {
          this.laterGaze = { gaze: { kind: 'seat', seat: event.next }, wait: 1.1, hold: 0.8 + this.random() * 0.5 };
        }
        break;
      case 'joker_played':
        if (this.shows(0.85)) this.feel(event.high ? this.pick<Feeling>(['confident', 'smirk']) : 'smirk', Priority.Game, 1.6);
        break;
      case 'joker_seen':
        // Ненадолго поворачивается к сыгравшему джокера: удивление или подозрение.
        this.glance({ kind: 'seat', seat: event.seat }, 1.2 + this.random() * 0.8);
        if (this.shows(0.6)) this.feel(this.pick<Feeling>(['surprised', 'suspicious', 'interested']), Priority.Social, 1.4);
        break;
      case 'trick_won':
        this.nod();
        if (event.madeBid) {
          if (this.shows(0.95)) this.feel(smiles(0.8) ? this.pick<Feeling>(['happy', 'satisfied']) : 'confident', Priority.Game, 2);
        } else if (event.good) {
          if (this.shows(0.5)) this.feel(smiles(0.7) ? this.pick<Feeling>(['subtle_smile', 'satisfied']) : 'confident', Priority.Game, 1.4);
        } else if (this.shows(0.6)) this.feel(this.pick<Feeling>(['annoyed', 'disappointed']), Priority.Game, 1.6);
        // Короткий взгляд на соперника после выигрыша.
        if (event.good && this.random() < 0.35) {
          const seat = this.someone();
          if (seat !== null) this.glance({ kind: 'seat', seat }, 0.9 + this.random() * 0.6);
        }
        break;
      case 'trick_lost':
        if (event.hurt && this.shows(0.55)) this.feel(this.pick<Feeling>(['disappointed', 'frustrated', 'poker_face']), Priority.Game, 1.5);
        else if (this.random() < 0.25) this.glance({ kind: 'seat', seat: event.winner }, 0.8 + this.random() * 0.6);
        break;
      case 'busted':
        // Перебор: сдержанное разочарование — по-разному каждый раз.
        if (this.shows(0.95)) {
          this.feel(this.pick<Feeling>(['frustrated', 'disappointed', 'annoyed', 'regret']), Priority.Game, 2.2);
          if (this.random() < 0.5) this.shakeHead();
          else this.leanBackLeft = 1.6 + this.random();
        }
        break;
      case 'undershot': {
        // Недобор: сожаление и короткий взгляд на того, кто «отнял» взятки.
        if (this.shows(0.9)) this.feel(this.pick<Feeling>(['regret', 'disappointed', 'annoyed']), Priority.Game, 2);
        if (this.others.includes(event.winner) && this.random() < 0.5) this.glance({ kind: 'seat', seat: event.winner }, 1 + this.random() * 0.6);
        break;
      }
      case 'round_finished': {
        const r = event.result;
        const good = r === 'made' || r === 'plus';
        const bad = r === 'bust' || r === 'under' || r === 'minus';
        let feeling: Feeling;
        if (good) feeling = event.big && p.expressive > 0.6 ? 'laugh' : smiles(0.9) ? this.pick<Feeling>(['happy', 'satisfied', 'subtle_smile']) : 'confident';
        else if (bad) feeling = event.big && p.expressive > 0.6 ? 'furious' : r === 'bust' ? this.pick<Feeling>(['frustrated', 'annoyed']) : this.pick<Feeling>(['disappointed', 'regret']);
        else feeling = 'poker_face';
        // Загадочный и при поражении часто сохраняет спокойствие, а иногда неожиданно улыбается.
        if (p.name === 'enigma') feeling = this.random() < 0.25 ? 'subtle_smile' : this.random() < 0.7 ? 'poker_face' : feeling;
        this.feel(feeling, Priority.Game, 3);
        if (bad) {
          if (this.random() < 0.35) this.shakeHead();
        } else if (good && this.random() < 0.4) {
          const seat = this.someone();
          if (seat !== null) this.glance({ kind: 'seat', seat }, 1.2);
        }
        break;
      }
      case 'match_won':
        this.feel(p.expressive > 0.6 ? 'laugh' : this.pick<Feeling>(['happy', 'satisfied']), Priority.Critical, 6);
        this.leanBackLeft = 3;
        break;
      case 'match_lost':
        this.feel(p.name === 'enigma' ? 'poker_face' : p.expressive > 0.6 ? this.pick<Feeling>(['furious', 'defeated']) : 'defeated', Priority.Critical, 6);
        break;
      case 'penalty':
        this.feel('annoyed', Priority.Game, 2);
        break;
      case 'auto_play':
        this.feel('defeated', Priority.Game, 3);
        break;
    }
  }

  /** Его ход начался или закончился. */
  setTurn(on: boolean): void {
    if (on && !this.myTurn) this.turnTime = 0;
    this.myTurn = on;
  }

  /** Раздача прервана или закончилась без карт: перестать следить за ней. */
  stopWatching(): void {
    this.watchingDeal = false;
  }

  /** Посчитать поведение на этот кадр. */
  update(delta: number): BehaviorOutput {
    const p = this.personality;
    const out = this.out;

    // Эмоции: время идёт, закончившиеся уходят.
    for (const [level, item] of this.active) {
      item.left -= delta;
      if (item.left <= 0) this.active.delete(level);
    }

    // Рассматривает полученные карты, потом — сдержанная реакция (сила руки не видна напрямую).
    if (this.examine) {
      this.examine.left -= delta;
      if (this.examine.left <= 0) {
        const strength = this.examine.strength;
        this.examine = null;
        if (this.shows(0.7)) {
          // Блеф: примерно в половине случаев лицо не связано с картами.
          const honest = strength !== null && this.random() < 0.55;
          const good = honest ? strength! > 0.6 : this.random() < 0.4;
          const bad = honest ? strength! < 0.3 : !good && this.random() < 0.4;
          const feeling: Feeling = good
            ? this.pick<Feeling>(['subtle_smile', 'confident', 'satisfied', 'poker_face'])
            : bad
              ? this.pick<Feeling>(['disappointed', 'thinking', 'poker_face', 'annoyed'])
              : this.pick<Feeling>(['thinking', 'interested', 'poker_face']);
          this.feel(feeling, Priority.Game, 1.6);
        } else this.feel('thinking', Priority.Social, 1.5);
      }
    }

    if (this.laterGaze) {
      this.laterGaze.wait -= delta;
      if (this.laterGaze.wait <= 0) {
        this.glance(this.laterGaze.gaze, this.laterGaze.hold);
        this.laterGaze = null;
      }
    }

    // Свой ход: задумывается (лицо «думает» на уровне покоя — любое событие его перебьёт).
    if (this.myTurn) this.turnTime += delta;
    const thinking = this.myTurn && this.turnTime > 1.4;

    // Покой: свои таймеры — посмотреть в карты, на соседа, откинуться.
    if (this.idleGaze) {
      this.idleGaze.left -= delta;
      if (this.idleGaze.left <= 0) this.idleGaze = null;
    }
    this.idleWait -= delta;
    if (this.idleWait <= 0 && !this.idleGaze && !this.watchingDeal) {
      const r = this.random();
      const cards = this.hasCards ? p.cardsRate * (this.myTurn ? 3 : 1) : 0;
      const total = cards + p.observeRate + p.leanBackRate;
      if (r * total < cards) this.idleGaze = { gaze: { kind: 'cards' }, left: 1 + this.random() * 1.8 };
      else if (r * total < cards + p.observeRate) {
        const seat = this.someone();
        if (seat !== null) {
          this.idleGaze = { gaze: { kind: 'seat', seat }, left: this.between(p.observeHold) };
          // Наблюдая, иногда слегка прищуривается или проявляет интерес.
          if (this.random() < 0.3) this.feel(this.pick<Feeling>(['suspicious', 'interested', 'curious']), Priority.Social, 1.5);
        }
      } else if (!this.myTurn) this.leanBackLeft = 2 + this.random() * 4;
      // Следующее «дело» — через случайное время: чаще, чем раз в несколько секунд, не дёргается.
      this.idleWait = (2.5 + this.random() * 5) / Math.max(0.3, (p.cardsRate + p.observeRate + p.leanBackRate) * 8);
    }

    // Иногда в покое мелькает своя мимолётная эмоция (у каждого характера — своя).
    if (!this.active.size && !this.myTurn && this.random() < delta * 0.012 * (0.3 + p.expressive)) {
      const pool: Feeling[] =
        p.name === 'gambler'
          ? ['subtle_smile', 'smirk', 'confident']
          : p.name === 'strategist'
            ? ['thinking', 'interested']
            : p.name === 'enigma'
              ? ['subtle_smile', 'poker_face']
              : ['subtle_smile', 'interested'];
      this.feel(this.pick(pool), Priority.Idle, 1.2 + this.random());
    }

    // Самая важная эмоция сейчас; без событий — лицо покоя (а в свой ход — задумчивость).
    let current: Active | null = null;
    for (const item of this.active.values()) if (!current || item.priority < current.priority) current = item;
    const feeling: Feeling = current ? current.feeling : thinking ? 'thinking' : p.rest;
    out.feeling = feeling;
    const look = FEELINGS[feeling];
    Object.assign(out.look, look);
    if (feeling === 'thinking') out.look.headTilt = Math.sign(look.headTilt || 1) * p.thinkTilt + look.headTilt * 0.5;

    // Взгляд: событие > раздача > свой ход (в карты, иногда на соседа) > покой > на ходящего.
    if (this.eventGaze) {
      this.eventGaze.left -= delta;
      if (this.eventGaze.left <= 0) this.eventGaze = null;
    }
    out.gaze = this.eventGaze
      ? this.eventGaze.gaze
      : this.watchingDeal
        ? { kind: 'table' }
        : this.idleGaze
          ? this.idleGaze.gaze
          : thinking && this.hasCards
            ? { kind: 'cards' }
            : { kind: 'active' };
    if (out.gaze.kind === 'cards' && !this.hasCards) out.gaze = { kind: 'table' };

    // Моргание: у каждого своё, иногда двойное. Длится ~0.15 с.
    this.blinkLeft -= delta;
    if (this.blinkLeft <= 0) {
      this.blinkTime = 0;
      this.doubleBlink = this.random() < 0.18;
      this.blinkLeft = this.nextBlink();
    }
    out.blink = 0;
    if (this.blinkTime >= 0) {
      this.blinkTime += delta;
      const span = 0.16;
      const gap = 0.08;
      const t = this.blinkTime;
      const end = this.doubleBlink ? 2 * span + gap : span;
      if (t < span) out.blink = Math.sin((t / span) * Math.PI);
      else if (this.doubleBlink && t > span + gap && t < end) out.blink = Math.sin(((t - span - gap) / span) * Math.PI);
      if (t >= end) this.blinkTime = -1;
    }

    // Покачивание головой «нет» (два-три плавных взмаха) и кивок.
    out.shake = 0;
    if (this.shakeTime >= 0) {
      this.shakeTime += delta * p.tempo;
      const span = 1.1;
      if (this.shakeTime < span) out.shake = Math.sin(this.shakeTime * Math.PI * 2.6) * 0.16 * Math.sin((this.shakeTime / span) * Math.PI);
      else this.shakeTime = -1;
    }
    out.nod = 0;
    if (this.nodTime >= 0) {
      this.nodTime += delta;
      if (this.nodTime < 0.6) out.nod = Math.sin((this.nodTime / 0.6) * Math.PI) * 0.3;
      else this.nodTime = -1;
    }

    // Откинулся на спинку — плавно туда и обратно.
    if (this.leanBackLeft > 0) this.leanBackLeft -= delta;
    const wantBack = this.leanBackLeft > 0 && !this.myTurn ? 1 : 0;
    this.leanBack += (wantBack - this.leanBack) * (1 - Math.exp(-1.6 * p.tempo * delta));
    out.leanBack = this.leanBack;
    return out;
  }
}

/**
 * Сила руки 0…1 (грубо: джокер, тузы, старшие козыри) — только чтобы иногда окрасить реакцию.
 * null — карт не видно этому компьютеру (в сетевой игре чужие карты скрыты).
 */
export function handStrength(cards: { suit: string; rank: number }[], trump: string | null, hidden: (card: { suit: string; rank: number }) => boolean): number | null {
  if (cards.length === 0 || cards.some(hidden)) return null;
  let score = 0;
  for (const card of cards) {
    if (card.suit === 'spades' && card.rank === 7) score += 1.2; // джокер
    else if (card.rank === 14) score += 0.8;
    else if (trump && card.suit === trump) score += card.rank >= 12 ? 0.7 : 0.35;
    else if (card.rank === 13) score += 0.35;
  }
  return Math.max(0, Math.min(1, score / (cards.length * 0.55)));
}
