// Что слышно и что сыплется в каждой анимации предмета: секунды от начала клипа (моменты касаний сняты
// с самих клипов: пробка вышла, бокалы встретились, конь приземлился, плита пресса дошла до карты).

import type { ItemId } from '../engine';
import type { ItemSound } from '../ui/itemSounds';
import type { CrumbKind } from './crumbs';

export interface Cue {
  at: number;
  sound?: ItemSound;
  /** Кубики: какие и из какого узла модели (без узла — с сукна под предметом). */
  crumbs?: CrumbKind;
  node?: string;
  /** На сколько выше узла (м): капли — у края бокала. */
  lift?: number;
  /** Блестящее рядом ловит свет: радиус отблеска (единицы игры). */
  flash?: number;
}

export const CLIP_CUES: Record<string, Cue[]> = {
  Whiskey_Uncork: [{ at: 0.4, sound: 'cork', flash: 1.6 }],
  Whiskey_Pour: [{ at: 1.0, sound: 'pour' }, { at: 1.5, crumbs: 'drops', node: 'Whiskey_Glass_Right', lift: 0.08 }, { at: 2.9, sound: 'bottle-set' }],
  Whiskey_Toast: [{ at: 0.86, sound: 'clink', crumbs: 'drops', node: 'Whiskey_Glass_Right', lift: 0.08, flash: 1.3 }],
  Cigar_PickUp: [{ at: 0.1, sound: 'cigar-take' }],
  Cigar_Light: [
    { at: 0.85, sound: 'lighter-open' },
    { at: 1.1, sound: 'flint', crumbs: 'sparks', node: 'Cigar_Lighter_Flame', flash: 0.8 },
    { at: 2.4, sound: 'lighter-close' },
  ],
  Cigar_Puff: [{ at: 0.7, sound: 'inhale' }],
  Cigar_PutDown: [{ at: 1.1, sound: 'cigar-set' }],
  CardPress_PlaceCard: [{ at: 0.6, sound: 'card-in' }],
  CardPress_Activate: [{ at: 0.45, sound: 'gears', flash: 2 }, { at: 1.65, sound: 'press', crumbs: 'dust', flash: 2.4 }],
  CardPress_Reset: [{ at: 0.2, sound: 'unscrew' }],
  ChessKnight_Jump: [
    { at: 0.93, sound: 'hoof', crumbs: 'dust', flash: 1.3 },
    { at: 1.8, sound: 'hoof', crumbs: 'dust', flash: 1.3 },
    { at: 2.57, sound: 'hoof', crumbs: 'dust', flash: 1.3 },
  ],
  Envelope_Open: [{ at: 0.38, sound: 'seal', crumbs: 'wax', node: 'Envelope_WaxSeal', flash: 1.4 }, { at: 0.55, sound: 'paper' }],
  Envelope_Close: [{ at: 0.3, sound: 'paper' }, { at: 1.2, sound: 'stamp' }],
  Envelope_Reveal: [{ at: 0.42, sound: 'seal', crumbs: 'wax', node: 'Envelope_WaxSeal', flash: 1.4 }, { at: 0.6, sound: 'paper' }],
  Monocle_PickUp: [{ at: 0.2, sound: 'chain' }, { at: 1.1, sound: 'lens', flash: 1 }],
  Monocle_PutDown: [{ at: 0.3, sound: 'chain' }],
  PinkGlasses_Wear: [{ at: 0.25, sound: 'temples' }, { at: 0.9, sound: 'rosy', flash: 1 }],
  Blindfold_Position: [{ at: 0.1, sound: 'cloth-set' }],
  Blindfold_Wrap: [{ at: 0.1, sound: 'cloth' }],
  Blindfold_Tighten: [{ at: 0.45, sound: 'knot' }],
};

/** Предмет поставили на стол: каждый стучит своим материалом. */
export const SET_SOUND: Record<ItemId, ItemSound> = {
  ITEM_BLINDFOLD: 'cloth-set',
  ITEM_ENVELOPE: 'paper-set',
  ITEM_WHISKEY: 'bottle-set',
  ITEM_CIGAR: 'cigar-set',
  ITEM_MONOCLE: 'chain',
  ITEM_CHESS_KNIGHT: 'knight-set',
  ITEM_PINK_GLASSES: 'temples',
  ITEM_CARD_PRESS: 'iron-set',
  ITEM_PISTOL: 'gun-set',
};
