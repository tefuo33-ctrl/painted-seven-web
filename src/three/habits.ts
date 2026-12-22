// Привычки персонажей: у каждого свой жест свободной рукой — подкрутить ус, приподнять очки, отсалютовать.
//
// Здесь только описания (что за жест, когда бывает и куда идёт рука); двигает руку character.ts поверх обычной
// позы, поэтому жест всегда попадает в лицо, даже когда голова повёрнута. Числа — метры модели в системе
// головы (лицо смотрит на +z) или корпуса; записано для левой руки, у правой x — с обратным знаком.

import type { CharacterEvent, Feeling, Gaze } from './behavior';

type Vec = readonly [number, number, number];

/** Как сложены пальцы: щепоть, указательный палец, свободная ладонь. */
export type HabitFingers = 'pinch' | 'point' | 'soft';

export interface Habit {
  name: string;
  /** Часть тела, от которой считается путь. */
  anchor: 'head' | 'torso';
  /** Сколько длится (с), вместе с подходом и уходом руки. */
  seconds: number;
  fingers: HabitFingers;
  /** Куда направлены пальцы и ладонь. */
  point: Vec;
  palm: Vec;
  /** Путь кончиков пальцев: секунда, место. Между точками — плавно. */
  path: readonly (readonly [number, Vec])[];
  /** Свои очки едут вместе с рукой: секунда, на сколько выше (м). */
  glasses?: readonly (readonly [number, number])[];
  /** Наклон головы к руке: секунда, рад (вниз +). */
  bow?: readonly (readonly [number, number])[];
  /** Поворот головы к руке: секунда, рад. */
  turn?: readonly (readonly [number, number])[];
  /** С какой секунды лицо меняется, какое оно (одно из списка) и куда смотрит. */
  mood: { at: number; feelings: readonly Feeling[]; gaze?: Gaze; hold: number };
  /** Только этой рукой (часы — на левой). */
  side?: 'L';
  /** После каких событий бывает и с какой вероятностью. Просто так — раз в минуту-другую. */
  on: Partial<Record<CharacterEvent['type'], number>>;
}

/** Подкрутить ус: щепоть у кончика уса, три лёгких оборота наружу. */
const MOUSTACHE: Habit = {
  name: 'moustache',
  anchor: 'head',
  seconds: 3,
  fingers: 'pinch',
  point: [-0.55, 0.8, -0.25],
  palm: [-0.45, -0.1, -0.9],
  path: [
    [0, [0.16, 0.1, 0.32]],
    [0.55, [0.071, 0.137, 0.225]],
    [0.85, [0.101, 0.144, 0.228]],
    [1.1, [0.071, 0.137, 0.225]],
    [1.4, [0.106, 0.149, 0.228]],
    [1.65, [0.071, 0.137, 0.225]],
    [2.05, [0.121, 0.16, 0.232]],
    [3, [0.2, 0.1, 0.32]],
  ],
  mood: { at: 0.6, feelings: ['smirk', 'confident', 'thinking'], hold: 1.8 },
  on: { trick_won: 0.3, bet_placed: 0.25, joker_played: 0.4 },
};

/** Приподнять очки и заглянуть под ними в карты: то с удивлением, то с ухмылкой. */
const LIFT_GLASSES: Habit = {
  name: 'lift_glasses',
  anchor: 'head',
  seconds: 3.6,
  fingers: 'pinch',
  point: [-0.6, 0.7, -0.35],
  palm: [-0.5, -0.1, -0.85],
  path: [
    [0, [0.24, 0.08, 0.3]],
    [0.55, [0.165, 0.15, 0.195]],
    [1, [0.165, 0.2, 0.2]],
    [2.45, [0.165, 0.2, 0.2]],
    [2.85, [0.165, 0.15, 0.195]],
    [3.6, [0.26, 0.08, 0.3]],
  ],
  glasses: [
    [0.55, 0],
    [1, 0.05],
    [2.45, 0.05],
    [2.85, 0],
  ],
  mood: { at: 0.95, feelings: ['surprised', 'smirk', 'interested'], gaze: { kind: 'cards' }, hold: 1.6 },
  on: { cards_received: 0.45, joker_seen: 0.25 },
};

/** Поправить очки на переносице указательным пальцем. */
const PUSH_GLASSES: Habit = {
  name: 'push_glasses',
  anchor: 'head',
  seconds: 2.3,
  fingers: 'point',
  point: [-0.35, 0.85, -0.4],
  palm: [-0.35, -0.3, -0.9],
  path: [
    [0, [0.1, 0.12, 0.34]],
    [0.6, [0.012, 0.215, 0.25]],
    [0.95, [0.008, 0.235, 0.232]],
    [1.35, [0.008, 0.237, 0.232]],
    [2.3, [0.12, 0.12, 0.34]],
  ],
  glasses: [
    [0.6, -0.008],
    [0.95, 0.004],
    [1.5, 0],
  ],
  mood: { at: 0.8, feelings: ['confident', 'thinking', 'smirk'], hold: 1.5 },
  on: { cards_received: 0.25, bet_placed: 0.3, trick_won: 0.2 },
};

/** Взглянуть на часы: левое запястье поднимается перед грудью. */
const WATCH: Habit = {
  name: 'watch',
  anchor: 'torso',
  seconds: 2.8,
  fingers: 'soft',
  point: [-0.95, 0.05, 0.2],
  palm: [0, -0.75, -0.65],
  path: [
    [0, [0.2, 0.12, 0.36]],
    [0.6, [0.12, 0.33, 0.3]],
    [2, [0.12, 0.335, 0.3]],
    [2.8, [0.22, 0.12, 0.36]],
  ],
  bow: [
    [0.3, 0],
    [0.7, 0.3],
    [1.9, 0.3],
    [2.4, 0],
  ],
  turn: [
    [0.3, 0],
    [0.7, 0.4],
    [1.9, 0.4],
    [2.4, 0],
  ],
  mood: { at: 0.6, feelings: ['poker_face', 'thinking'], hold: 1.6 },
  side: 'L',
  on: { trick_lost: 0.1 },
};

/** Провести рукой по волосам у виска назад. */
const HAIR: Habit = {
  name: 'hair',
  anchor: 'head',
  seconds: 2.6,
  fingers: 'soft',
  point: [-0.25, 0.9, -0.35],
  palm: [-0.9, -0.2, -0.3],
  path: [
    [0, [0.26, 0.12, 0.28]],
    [0.6, [0.165, 0.27, 0.17]],
    [1.2, [0.185, 0.3, 0.05]],
    [1.6, [0.2, 0.25, -0.02]],
    [2.6, [0.28, 0.08, 0.2]],
  ],
  bow: [
    [0.2, 0],
    [0.8, 0.12],
    [1.7, -0.08],
    [2.4, 0],
  ],
  mood: { at: 0.7, feelings: ['subtle_smile', 'smirk', 'confident'], hold: 1.7 },
  on: { trick_won: 0.25, busted: 0.35, round_finished: 0.2 },
};

/** Накрутить прядь у щеки на палец. */
const STRAND: Habit = {
  name: 'strand',
  anchor: 'head',
  seconds: 3.4,
  fingers: 'pinch',
  point: [-0.4, 0.85, -0.35],
  palm: [-0.7, 0, -0.7],
  path: [
    [0, [0.24, 0.0, 0.28]],
    [0.6, [0.114, 0.04, 0.15]],
    [0.85, [0.129, 0.06, 0.165]],
    [1.1, [0.144, 0.04, 0.15]],
    [1.35, [0.129, 0.02, 0.16]],
    [1.6, [0.114, 0.04, 0.15]],
    [1.85, [0.129, 0.06, 0.165]],
    [2.1, [0.144, 0.04, 0.15]],
    [2.5, [0.144, 0, 0.17]],
    [3.4, [0.26, -0.02, 0.28]],
  ],
  mood: { at: 0.6, feelings: ['subtle_smile', 'curious', 'thinking'], hold: 2.2 },
  on: { bet_placed: 0.3, cards_received: 0.25, trick_won: 0.2 },
};

/** Салют двумя пальцами: коснуться виска и отвести руку вперёд, к соперникам. */
const SALUTE: Habit = {
  name: 'salute',
  anchor: 'head',
  seconds: 2.2,
  fingers: 'soft',
  point: [-0.5, 0.85, -0.1],
  palm: [-0.35, -0.45, -0.8],
  path: [
    [0, [0.28, 0.12, 0.3]],
    [0.55, [0.19, 0.27, 0.225]],
    [0.85, [0.185, 0.275, 0.222]],
    [1.15, [0.3, 0.33, 0.36]],
    [1.5, [0.31, 0.32, 0.37]],
    [2.2, [0.32, 0.1, 0.32]],
  ],
  bow: [
    [0.5, 0],
    [0.85, 0.12],
    [1.3, 0],
  ],
  mood: { at: 0.6, feelings: ['subtle_smile', 'confident', 'satisfied'], hold: 1.6 },
  on: { trick_won: 0.25, bet_placed: 0.25, match_won: 0.6 },
};

/** Погладить бороду: ладонь дважды проходит по ней сверху вниз, голова чуть поднята. */
const BEARD: Habit = {
  name: 'beard',
  anchor: 'head',
  seconds: 3.6,
  fingers: 'soft',
  point: [-0.75, 0.6, -0.25],
  palm: [-0.2, -0.1, -0.95],
  path: [
    [0, [0.2, -0.05, 0.36]],
    [0.55, [0.03, -0.095, 0.25]],
    [1.3, [0.02, -0.18, 0.25]],
    [1.6, [0.05, -0.16, 0.285]],
    [1.95, [0.03, -0.095, 0.25]],
    [2.75, [0.02, -0.19, 0.25]],
    [3.6, [0.2, -0.15, 0.34]],
  ],
  bow: [
    [0.3, 0],
    [0.8, -0.1],
    [2.6, -0.1],
    [3.2, 0],
  ],
  mood: { at: 0.6, feelings: ['thinking', 'subtle_smile', 'confident'], hold: 2.2 },
  on: { trick_won: 0.25, bet_placed: 0.35, trick_lost: 0.15 },
};

/** Откинуть кудри за плечо: рука подхватывает прядь спереди и отводит назад, голова встряхивает волосами. */
const TOSS_CURLS: Habit = {
  name: 'toss_curls',
  anchor: 'head',
  seconds: 3,
  fingers: 'soft',
  point: [-0.35, 0.85, -0.4],
  palm: [-0.75, 0, -0.65],
  path: [
    [0, [0.24, -0.1, 0.32]],
    [0.6, [0.17, -0.05, 0.2]],
    [0.95, [0.19, -0.01, 0.2]],
    [1.4, [0.28, 0.05, 0.12]],
    [1.75, [0.33, 0.04, 0.03]],
    [3, [0.3, -0.1, 0.26]],
  ],
  bow: [
    [0.4, 0],
    [0.9, 0.1],
    [1.5, -0.14],
    [2.3, 0],
  ],
  turn: [
    [0.4, 0],
    [0.9, 0.16],
    [1.5, -0.2],
    [2.4, 0],
  ],
  mood: { at: 0.8, feelings: ['subtle_smile', 'smirk', 'confident'], hold: 1.8 },
  on: { trick_won: 0.3, bet_placed: 0.25, round_finished: 0.25 },
};

/** Коснуться жемчуга: пальцы ложатся на бусы, перебирают их вдоль нити, голова чуть склоняется. */
const PEARLS: Habit = {
  name: 'pearls',
  anchor: 'torso',
  seconds: 3.6,
  fingers: 'pinch',
  point: [-0.7, 0.7, -0.15],
  palm: [-0.2, -0.15, -0.95],
  path: [
    [0, [0.2, 0.12, 0.34]],
    [0.6, [0.12, 0.395, 0.155]],
    [1.1, [0.075, 0.35, 0.155]],
    [1.6, [0.12, 0.395, 0.155]],
    [2.1, [0.07, 0.345, 0.155]],
    [2.7, [0.115, 0.39, 0.16]],
    [3.6, [0.22, 0.1, 0.34]],
  ],
  bow: [
    [0.4, 0],
    [0.9, 0.08],
    [2.5, 0.08],
    [3.1, 0],
  ],
  mood: { at: 0.6, feelings: ['smirk', 'confident', 'thinking'], hold: 2.2 },
  on: { trick_won: 0.3, bet_placed: 0.3, cards_received: 0.2 },
};

/** Чьи привычки: модель → жесты (первый — главный, бывает чаще). */
export const HABITS: Record<string, readonly Habit[]> = {
  male_base: [SALUTE],
  young_woman_cubes: [STRAND],
  man_01: [HAIR],
  man_02: [MOUSTACHE],
  man_03: [LIFT_GLASSES],
  man_04: [PUSH_GLASSES, WATCH],
  man_05: [BEARD],
  woman_01: [PEARLS],
  woman_02: [TOSS_CURLS, WATCH],
};

/** Значение дорожки на секунде t: между точками — плавно, без рывков. */
export function habitTrack(keys: readonly (readonly [number, number])[], t: number): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [b, vb] = keys[i];
    if (t > b) continue;
    const [a, va] = keys[i - 1];
    const k = (t - a) / (b - a);
    return va + (vb - va) * k * k * (3 - 2 * k);
  }
  return keys[keys.length - 1][1];
}

/** Место кончиков пальцев на секунде t (левая рука). */
export function habitPoint(habit: Habit, t: number, out: { set(x: number, y: number, z: number): unknown }): void {
  const axis = (i: 0 | 1 | 2) => habitTrack(habit.path.map(([time, p]) => [time, p[i]] as const), t);
  out.set(axis(0), axis(1), axis(2));
}

/** Какой жест сделать после события (null — никакой). */
export function habitFor(model: string, event: CharacterEvent['type'], random: () => number = Math.random): Habit | null {
  for (const habit of HABITS[model] ?? []) if (random() < (habit.on[event] ?? 0)) return habit;
  return null;
}
