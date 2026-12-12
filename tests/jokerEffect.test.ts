import { describe, expect, it } from 'vitest';
import { type Card, type Play, type Suit, jokerEffect } from '../src/engine';

const JOKER: Card = { suit: 'spades', rank: 7 };
const card = (suit: Suit, rank: number): Card => ({ suit, rank }) as Card;

describe('Эффект покера (масть, стрелка, корона) — по ходам во взятке', () => {
  it('нет покера — нет эффекта', () => {
    expect(jokerEffect([{ player: 0, card: card('hearts', 10) }], 'clubs')).toBeNull();
  });

  it('A: обычный заход покером — масть первой обычной карты, без значков', () => {
    const plays: Play[] = [{ player: 0, card: JOKER, joker: { mode: 'high' } }];
    expect(jokerEffect(plays, 'clubs')).toEqual({ suit: null, badge: 'none' }); // масти ещё нет
    plays.push({ player: 1, card: card('diamonds', 9) });
    expect(jokerEffect(plays, 'clubs')).toEqual({ suit: 'diamonds', badge: 'none' });
  });

  it('B: заход «самая слабая» — стрелка; масть первой обычной карты', () => {
    const plays: Play[] = [
      { player: 0, card: JOKER, joker: { mode: 'low' } },
      { player: 1, card: card('hearts', 12) },
    ];
    expect(jokerEffect(plays, null)).toEqual({ suit: 'hearts', badge: 'arrow' });
  });

  it('B: заход с требованием самой слабой карты — стрелка', () => {
    const plays: Play[] = [
      { player: 0, card: JOKER, joker: { mode: 'high', demand: 'weakest' } },
      { player: 1, card: card('clubs', 6) },
    ];
    expect(jokerEffect(plays, 'hearts')).toEqual({ suit: 'clubs', badge: 'arrow' });
  });

  it('C: заход «самая сильная» с требованием старшей карты масти — эта масть и корона (сразу)', () => {
    for (const suit of ['spades', 'hearts', 'diamonds', 'clubs'] as Suit[]) {
      const plays: Play[] = [{ player: 2, card: JOKER, joker: { mode: 'high', demand: 'suit', suit } }];
      expect(jokerEffect(plays, null)).toEqual({ suit, badge: 'crown' });
    }
  });

  it('C: требование козыря — масть козыря и корона; самой сильной карты — корона', () => {
    expect(jokerEffect([{ player: 0, card: JOKER, joker: { mode: 'high', demand: 'trump' } }], 'diamonds')).toEqual({ suit: 'diamonds', badge: 'crown' });
    const plays: Play[] = [
      { player: 0, card: JOKER, joker: { mode: 'high', demand: 'strongest' } },
      { player: 1, card: card('hearts', 14) },
    ];
    expect(jokerEffect(plays, 'hearts')).toEqual({ suit: 'hearts', badge: 'crown' });
  });

  it('D: ответ покером «самая сильная» — масть первой карты, без короны', () => {
    const plays: Play[] = [
      { player: 0, card: card('spades', 10) },
      { player: 1, card: JOKER, joker: { mode: 'high' } },
    ];
    expect(jokerEffect(plays, 'hearts')).toEqual({ suit: 'spades', badge: 'none' });
  });

  it('E: ответ покером «самая слабая» — масть первой карты и стрелка', () => {
    const plays: Play[] = [
      { player: 3, card: card('hearts', 8) },
      { player: 0, card: card('hearts', 9) },
      { player: 1, card: JOKER, joker: { mode: 'low' } },
    ];
    expect(jokerEffect(plays, null)).toEqual({ suit: 'hearts', badge: 'arrow' });
  });

  it('корона — только на заходе: ответ с любым выбором короны не даёт', () => {
    for (const mode of ['high', 'low'] as const) {
      const plays: Play[] = [
        { player: 0, card: card('clubs', 11) },
        { player: 1, card: JOKER, joker: { mode } },
      ];
      expect(jokerEffect(plays, 'clubs')?.badge).not.toBe('crown');
    }
  });
});
