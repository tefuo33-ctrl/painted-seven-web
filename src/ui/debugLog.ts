// Журнал состояния игры по кадрам (для проверки, что анимация совпадает с логикой раздачи).
// Включается адресом с «?debug» (или localStorage.debug = '1'). Тогда:
//  - в углу экрана — текст: чей ход, режим камеры, что делает каждый персонаж, где каждая карта;
//  - window.__state — то же самое объектом (обновляется каждый кадр);
//  - window.__stateLog — история: запись появляется, когда меняется что-то, кроме координат
//    (ход, камера, клип персонажа, место карты). До 3000 записей.
// Внутренности (закрытые поля) читаются напрямую — только здесь, только для отладки.

import type * as THREE from 'three';
import type { Players } from '../three/players';
import type { Stage } from '../three/stage';
import type { TableView } from '../three/tableView';
import type { Card3D } from '../three/card3d';

interface CharacterInside {
  actions: Map<string, THREE.AnimationAction>;
  throwingSide: 'L' | 'R' | null;
}
interface PlayersInside {
  characters: Map<number, CharacterInside>;
  active: number | null;
}

const LOG_LIMIT = 3000;

export function debugEnabled(): boolean {
  try {
    return new URLSearchParams(window.location.search).has('debug') || window.localStorage.getItem('debug') === '1';
  } catch {
    return false;
  }
}

/** Какой клип сейчас главный у персонажа (у кого вес больше) и с каким весом. */
function currentClip(character: CharacterInside): { clip: string; weight: number } {
  let clip = '-';
  let weight = 0;
  for (const [name, action] of character.actions) {
    const w = action.getEffectiveWeight();
    if (w > weight) {
      weight = w;
      clip = name;
    }
  }
  return { clip, weight: Math.round(weight * 100) / 100 };
}

function cardName(card: Card3D): string {
  return card.face ? `${card.face.rank}${card.face.suit}` : 'рубашка';
}

export function startDebugLog(stage: Stage, table: TableView, players: Players): void {
  if (!debugEnabled()) return;
  const box = document.createElement('pre');
  box.className = 'debug-log';
  box.style.cssText =
    'position:fixed;right:6px;bottom:6px;max-width:44vw;max-height:60vh;overflow:auto;margin:0;padding:6px 8px;' +
    'background:rgba(0,0,0,0.72);color:#cfe;font:11px/1.3 monospace;z-index:9999;pointer-events:none;white-space:pre';
  document.body.appendChild(box);
  const log: { t: number; frame: number; state: unknown }[] = [];
  const target = window as unknown as { __state: unknown; __stateLog: typeof log };
  target.__stateLog = log;
  let frame = 0;
  let previous = '';
  stage.onFrame((time) => {
    frame++;
    const inside = players as unknown as PlayersInside;
    const characters: Record<number, { clip: string; weight: number; throwing: 'L' | 'R' | null }> = {};
    for (const [seat, character] of inside.characters) {
      characters[seat] = { ...currentClip(character), throwing: character.throwingSide };
    }
    const cards = table.cards
      .filter((card) => card.mesh.visible && card.key)
      .map((card) => ({
        key: card.key,
        card: cardName(card),
        moving: card.moving,
        at: card.mesh.position.toArray().map((v) => Math.round(v * 100) / 100),
      }));
    const state = {
      t: Math.round(time * 1000) / 1000,
      frame,
      turn: inside.active,
      camera: stage.director.mode,
      characters,
      cards,
    };
    target.__state = state;
    // В историю — только когда меняется смысл (без координат и времени).
    const meaning = JSON.stringify({
      turn: state.turn,
      camera: state.camera,
      clips: Object.fromEntries(Object.entries(characters).map(([seat, c]) => [seat, `${c.clip}${c.throwing ? `/${c.throwing}` : ''}`])),
      cards: cards.map((c) => `${c.key}=${c.card}${c.moving ? '~' : ''}`),
    });
    if (meaning !== previous) {
      previous = meaning;
      log.push({ t: state.t, frame, state: JSON.parse(meaning) });
      if (log.length > LOG_LIMIT) log.shift();
    }
    const lines = [
      `кадр ${frame}  t=${state.t.toFixed(2)}  ход: ${state.turn ?? '-'}  камера: ${state.camera}`,
      ...Object.entries(characters).map(([seat, c]) => `место ${seat}: ${c.clip} (${c.weight})${c.throwing ? ` бросок ${c.throwing}` : ''}`),
      `карт на виду: ${cards.length}`,
      ...cards.map((c) => `  ${c.key.padEnd(10)} ${c.card.padEnd(8)} ${c.moving ? 'летит' : '     '} ${c.at.join(', ')}`),
    ];
    box.textContent = lines.join('\n');
  });
}
