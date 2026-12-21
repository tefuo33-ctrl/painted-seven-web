// Точные вероятности (комбинаторика колоды 36 карт) для части кандидатов — сверка с симуляцией.
// Руку из n карт считаем случайным подмножеством колоды (так раздаёт движок: тасовка Фишера — Йетса).
// Запуск: npx tsx tools/item-sim/exact.ts <файл by_hand_size.csv> → печатает таблицу сверки (Markdown).

import { readFileSync } from 'node:fs';

const DECK = 36;
function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}
const total = (n: number) => choose(DECK, n);
/** Есть все k заданных карт. */
const haveSet = (n: number, k: number) => choose(DECK - k, n - k) / total(n);
/** Есть набор из k карт хотя бы в одной из 4 мастей (наборы мастей не пересекаются). */
function anySuit(n: number, k: number): number {
  let p = 0;
  for (let j = 1; j <= 4; j++) p += (j % 2 ? 1 : -1) * choose(4, j) * (choose(DECK - j * k, n - j * k) / total(n));
  return p;
}
/** Не меньше m карт одного заданного ранга (их 4 в колоде). */
function atLeastOfRank(n: number, m: number): number {
  let p = 0;
  for (let i = m; i <= 4; i++) p += (choose(4, i) * choose(DECK - 4, n - i)) / total(n);
  return p;
}
/** Есть каждый из r заданных рангов (масти любые). */
function allRanks(n: number, r: number): number {
  let p = 0;
  for (let j = 0; j <= r; j++) p += (j % 2 ? -1 : 1) * choose(r, j) * (choose(DECK - 4 * j, n) / total(n));
  return p;
}

const EXACT: Record<string, (n: number) => number> = {
  A1: (n) => atLeastOfRank(n, 2),
  A2: (n) => atLeastOfRank(n, 2),
  A3: (n) => atLeastOfRank(n, 2),
  A4: (n) => atLeastOfRank(n, 2),
  A6: (n) => anySuit(n, 2),
  A7: (n) => anySuit(n, 2),
  A8: (n) => anySuit(n, 2),
  B1: (n) => anySuit(n, 3),
  B2: (n) => anySuit(n, 3),
  C1: (n) => anySuit(n, 4),
  C5: (n) => atLeastOfRank(n, 4),
  D1s: (n) => anySuit(n, 3),
  D2s: (n) => anySuit(n, 3),
  D3s: (n) => anySuit(n, 3),
  D4s: (n) => anySuit(n, 4),
  D5s: (n) => anySuit(n, 4),
  D1m: (n) => allRanks(n, 3),
  D2m: (n) => allRanks(n, 3),
  D3m: (n) => allRanks(n, 3),
  D4m: (n) => allRanks(n, 4),
  D5m: (n) => allRanks(n, 4),
  E1: (n) => haveSet(n, 1),
  E2: (n) => haveSet(n, 1) - choose(DECK - 5, n - 1) / total(n), // 7♠ есть, и не все 4 туза отсутствуют
  E3: (n) => haveSet(n, 3),
};

const file = process.argv[2];
const lines = readFileSync(file, 'utf8').replace(/^\ufeff/, '').trim().split(/\r?\n/).slice(1);
const unq = (v: string) => v.replace(/^"|"$/g, '');
const out: string[] = ['| Комбинация | Карт | Симуляция, % | ДИ95 симуляции, % | Точно, % | Точное в ДИ |', '|---|---:|---:|---|---:|---|'];
let inside = 0;
let checked = 0;
for (const line of lines) {
  const cols = line.split(';').map(unq);
  const size = Number(cols[0]);
  const id = cols[2].split(' ')[0];
  if (!EXACT[id] || cols[3] !== 'да') continue;
  const sim = Number(cols[6].replace(',', '.'));
  const lo = Number(cols[7].replace(',', '.'));
  const hi = Number(cols[8].replace(',', '.'));
  const exact = EXACT[id](size) * 100;
  const ok = exact >= lo && exact <= hi;
  checked++;
  if (ok) inside++;
  if (size === 2 || size === 5 || size === 9 || !ok) {
    out.push(`| ${cols[2]} | ${size} | ${sim.toFixed(4).replace('.', ',')} | ${lo.toFixed(4).replace('.', ',')}–${hi.toFixed(4).replace('.', ',')} | ${exact.toFixed(4).replace('.', ',')} | ${ok ? 'да' : 'НЕТ'} |`);
  }
}
out.push('');
out.push(`Сверено пар «комбинация × размер руки»: ${checked}; точное значение внутри 95% ДИ симуляции: ${inside} (${((inside / checked) * 100).toFixed(1).replace('.', ',')}%). При честной симуляции ожидается около 95%.`);
console.log(out.join('\n'));
