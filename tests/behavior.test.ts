// Поведение персонажа: приоритеты эмоций, возврат к покою, моргание, характеры.

import { describe, expect, it } from 'vitest';
import { Behavior, FEELINGS, PERSONALITIES, Priority, handStrength, personalityOf } from '../src/three/behavior';

/** Предсказуемая «случайность». */
function seq(values: number[]) {
  let i = 0;
  return () => values[i++ % values.length];
}

const run = (behavior: Behavior, seconds: number, step = 1 / 30) => {
  let out = behavior.update(0);
  for (let t = 0; t < seconds; t += step) out = behavior.update(step);
  return out;
};

describe('Поведение персонажа', () => {
  it('важная эмоция не перебивается менее важной, а после неё лицо возвращается к покою', () => {
    const b = new Behavior(PERSONALITIES[0], seq([0.5]));
    b.feel('happy', Priority.Critical, 2);
    b.feel('annoyed', Priority.Social, 2);
    expect(b.update(0.1).feeling).toBe('happy');
    expect(run(b, 6).feeling).toBe(PERSONALITIES[0].rest);
  });

  it('событие того же уровня заменяет прежнюю эмоцию — не бывает улыбки и разочарования сразу', () => {
    const b = new Behavior(PERSONALITIES[2], seq([0.1]));
    b.feel('subtle_smile', Priority.Game, 3);
    b.feel('disappointed', Priority.Game, 3);
    const out = b.update(0.1);
    expect(out.feeling).toBe('disappointed');
    expect(out.look).toMatchObject({ mouth: FEELINGS.disappointed.mouth });
  });

  it('моргает сам по себе, и у разных персонажей — не одновременно', () => {
    const a = new Behavior(PERSONALITIES[0], seq([0.1, 0.9, 0.4]));
    const b = new Behavior(PERSONALITIES[3], seq([0.7, 0.2]));
    let blinksA = 0;
    let together = 0;
    for (let t = 0; t < 30; t += 1 / 60) {
      const ba = a.update(1 / 60).blink > 0.5;
      const bb = b.update(1 / 60).blink > 0.5;
      if (ba) blinksA++;
      if (ba && bb) together++;
    }
    expect(blinksA).toBeGreaterThan(0);
    expect(together).toBeLessThan(blinksA);
  });

  it('получив карты, сначала смотрит в них, потом реагирует', () => {
    const b = new Behavior(PERSONALITIES[2], seq([0.2]));
    b.onEvent({ type: 'deal_started' });
    expect(b.update(0.1).gaze.kind).toBe('table');
    b.onEvent({ type: 'cards_received', strength: 0.9 });
    expect(b.update(0.1).gaze.kind).toBe('cards');
    expect(run(b, 1.8).feeling).not.toBe('neutral');
  });

  it('джокер соперника: поворачивается именно к его месту', () => {
    const b = new Behavior(PERSONALITIES[1], seq([0.3]));
    b.others = [0, 2, 3];
    b.onEvent({ type: 'joker_seen', seat: 2 });
    expect(b.update(0.1).gaze).toEqual({ kind: 'seat', seat: 2 });
  });

  it('положив карту, может посмотреть на следующего игрока — не сразу, а после взгляда на стол', () => {
    const b = new Behavior(PERSONALITIES[0], seq([0.01]));
    b.others = [0, 2, 3];
    b.onEvent({ type: 'card_played', strong: false, next: 3 });
    expect(b.update(0.1).gaze.kind).toBe('table');
    expect(run(b, 1.2).gaze).toEqual({ kind: 'seat', seat: 3 });
  });

  it('у четырёх игроков партии — четыре разных характера', () => {
    expect(new Set([0, 1, 2, 3].map((p) => personalityOf(p).name)).size).toBe(4);
  });

  it('сила руки: скрытые карты — неизвестна', () => {
    const hidden = (c: { suit: string; rank: number }) => c.suit === 'clubs' && c.rank === 6;
    expect(handStrength([{ suit: 'clubs', rank: 6 }], 'hearts', hidden)).toBeNull();
    expect(handStrength([{ suit: 'spades', rank: 7 }, { suit: 'hearts', rank: 14 }], 'hearts', hidden)).toBeGreaterThan(0.8);
  });
});
