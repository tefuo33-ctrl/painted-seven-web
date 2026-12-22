// Настроение раунда: по свету сразу видно, какой раунд идёт.
//  - «Тёмная»: весь раунд горит только лампа над столом, белым и вниз; комната и люди — в полутьме;
//  - «Плюса» и «Минуса»: в начале раунда свет на пару секунд становится зелёным или красным, потом остаётся
//    едва заметный оттенок.
// Здесь только числа (что сейчас и куда плавно идёт); свет по ним ставят stage.ts и location.ts.

import * as THREE from 'three';
import type { RoundMode } from '../engine';

/** Система просит меньше движения: спокойные варианты эффектов. */
export const calmMotion = (): boolean => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** За сколько гаснет и возвращается свет в «Тёмной» (с). */
const DARK_SECONDS = 1.8;
/** Цветной свет: разгорается, держится и гаснет (с). Разгорается не мгновенно — это не вспышка. */
const WASH_RISE = 0.8;
const WASH_HOLD = 1.5;
const WASH_FALL = 1.8;
/** Оттенок, который остаётся до конца раунда. */
const WASH_REST = 0.07;

const PLUS = new THREE.Color(0.16, 1.0, 0.3);
const MINUS = new THREE.Color(1.0, 0.13, 0.09);

export class RoundMood {
  /** 0 — обычный свет, 1 — «Тёмная». */
  dark = 0;
  /** Сила цветного света 0…1 и его цвет. */
  wash = 0;
  readonly color = PLUS.clone();
  private mode: RoundMode = 'normal';
  private washAge = Infinity;

  constructor(private readonly calm = calmMotion()) {}

  /** Раунд `mode`; `fresh` — он только что начался (а не продолжили сохранённую партию с середины). */
  set(mode: RoundMode, fresh: boolean): void {
    this.mode = mode;
    if (mode === 'plus' || mode === 'minus') {
      if (this.wash < 0.01) this.color.copy(mode === 'plus' ? PLUS : MINUS);
      this.washAge = fresh ? 0 : Infinity;
    }
  }

  /** Шаг времени; true — свет изменился. */
  update(delta: number): boolean {
    const { dark, wash } = this;
    const darkGoal = this.mode === 'dark' ? 1 : 0;
    this.dark = approach(dark, darkGoal, delta / DARK_SECONDS);

    const tinted = this.mode === 'plus' || this.mode === 'minus';
    this.washAge += delta;
    const peak = this.calm ? 0.5 : 1;
    const goal = !tinted ? 0 : this.washAge < WASH_RISE + WASH_HOLD ? peak : WASH_REST;
    this.wash = approach(wash, goal, delta / (goal > wash ? WASH_RISE : WASH_FALL));
    let recolored = false;
    if (tinted) {
      const color = this.mode === 'plus' ? PLUS : MINUS;
      recolored = !this.color.equals(color);
      // Плюса сменились минусами, пока прежний цвет не погас: переливаем, а не прыгаем.
      if (recolored) this.color.lerp(color, Math.min(1, delta * 4));
      if (Math.abs(this.color.r - color.r) + Math.abs(this.color.g - color.g) < 0.01) this.color.copy(color);
    }
    return this.dark !== dark || this.wash !== wash || recolored;
  }

  /** То же, но со сглаженными началом и концом — для света. */
  get darkness(): number {
    return this.dark * this.dark * (3 - 2 * this.dark);
  }
  get tint(): number {
    return this.wash <= WASH_REST ? this.wash : WASH_REST + (1 - WASH_REST) * smooth((this.wash - WASH_REST) / (1 - WASH_REST));
  }
}

function smooth(k: number): number {
  return k * k * (3 - 2 * k);
}

function approach(value: number, goal: number, step: number): number {
  return value < goal ? Math.min(goal, value + step) : Math.max(goal, value - step);
}
