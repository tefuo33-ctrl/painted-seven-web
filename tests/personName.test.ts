import { afterEach, describe, expect, it } from 'vitest';
import { personName, setLanguage } from '../src/i18n';

describe('имя за столом', () => {
  afterEach(() => setLanguage('ru'));

  it('безымянный сам для себя «Вы», а для друзей «Игрок»', () => {
    for (const sent of ['Вы', 'Du', 'You', 'Игрок', '']) {
      setLanguage('ru');
      expect(personName(sent, true)).toBe('Вы');
      expect(personName(sent, false)).toBe('Игрок');
      setLanguage('de');
      expect(personName(sent, true)).toBe('Du');
      expect(personName(sent, false)).toBe('Spieler');
    }
  });

  it('введённое имя остаётся своим', () => {
    expect(personName('Вера', false)).toBe('Вера');
    setLanguage('en');
    expect(personName('Вера', false)).toBe('Vera');
    expect(personName('Tim', true)).toBe('Tim');
  });
});
