// Предметы от первого лица и таблички: что показывается и что скрыто.
import { describe, expect, it } from 'vitest';
import { createGame, dealCards, giveItem, placeBid, useItem, type GameState } from '../src/engine';
import { viewFor } from '../src/net/protocol';
import { sampleKeys } from '../src/three/firstPerson';
import { tableStateFromGame } from '../src/three/tableState';

function dealt(): GameState {
  const state = createGame({ seed: 5, firstDealer: 3, settings: { gameLength: 'short', items: true } });
  dealCards(state);
  return state;
}

describe('Предметы от первого лица', () => {
  it('поза между ключами плавная: на ключах — точно, до первого и после последнего — крайняя', () => {
    const keys = [
      { t: 0, x: 0, y: -1 },
      { t: 1, x: 1, y: 0, size: 2 },
    ];
    const out = { x: 0, y: 0, size: 1, rx: 0, ry: 0, rz: 0, far: 1 };
    expect(sampleKeys(keys, 0, out)).toMatchObject({ x: 0, y: -1, size: 1 });
    expect(sampleKeys(keys, 0.5, out)).toMatchObject({ x: 0.5, y: -0.5, size: 1.5 });
    expect(sampleKeys(keys, 1, out)).toMatchObject({ x: 1, y: 0, size: 2 });
    expect(sampleKeys(keys, 9, out)).toMatchObject({ x: 1, y: 0, size: 2 });
  });

  it('карту монокля получает только применивший', () => {
    const state = dealt();
    giveItem(state, 0, 'ITEM_MONOCLE');
    useItem(state, 0, { item: 'ITEM_MONOCLE', target: 2 });
    const mine = tableStateFromGame(viewFor(state, 0), 0).itemShows!.find((show) => show.item === 'ITEM_MONOCLE')!;
    expect(state.hands[2]).toContainEqual(mine.card);
    for (const other of [1, 2, 3]) {
      const show = tableStateFromGame(viewFor(state, other), 0).itemShows!.find((s) => s.item === 'ITEM_MONOCLE')!;
      expect(show.card).toBeUndefined();
    }
  });

  it('повязка на глазах — только пока игрок не сделал заказ', () => {
    const state = dealt();
    const player = state.turn;
    state.items!.blindfold[player] = true;
    expect(tableStateFromGame(state, 0).blindSeats).toHaveLength(1);
    placeBid(state, player, 1);
    expect(tableStateFromGame(state, 0).blindSeats).toHaveLength(0);
  });
});
