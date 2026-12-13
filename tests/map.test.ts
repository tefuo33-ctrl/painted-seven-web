import { describe, expect, it } from 'vitest';
import { createGame, skyFromSeed } from '../src/engine';
import { cleanSettings } from '../server/validate';
import { viewFor } from '../src/net/protocol';

describe('Карта партии (закат / ночь)', () => {
  it('по правилам: закат или ночь — ровно как выбрано', () => {
    expect(createGame({ settings: { map: 'sunset' } }).sky).toBe('sunset');
    expect(createGame({ settings: { map: 'night' } }).sky).toBe('night');
  });

  it('«случайно» — бывает и то и другое, и для одного зерна всегда одинаково', () => {
    const skies = new Set(Array.from({ length: 40 }, (_, seed) => createGame({ seed, settings: { map: 'random' } }).sky));
    expect(skies).toEqual(new Set(['sunset', 'night']));
    expect(createGame({ seed: 12345 }).sky).toBe(skyFromSeed(12345));
    expect(createGame({ seed: 12345 }).sky).toBe(createGame({ seed: 12345 }).sky);
  });

  it('выбор карты не меняет раздачу (зерно не сдвигается)', () => {
    const a = createGame({ seed: 7, settings: { map: 'sunset' } });
    const b = createGame({ seed: 7, settings: { map: 'night' } });
    expect(a.rng.seed).toBe(b.rng.seed);
    expect(a.dealer).toBe(b.dealer);
  });

  it('сервер принимает только известные значения карты', () => {
    expect(cleanSettings({ map: 'night' }).map).toBe('night');
    expect(cleanSettings({ map: 'random' }).map).toBe('random');
    expect(cleanSettings({ map: 'moon' }).map).toBeUndefined();
  });

  it('по сети каждый игрок получает ту же карту', () => {
    const game = createGame({ seed: 3, settings: { map: 'night' } });
    for (let me = 0; me < game.playerNames.length; me++) expect(viewFor(game, me).sky).toBe('night');
  });
});
