// Сборка частей симуляции → CSV (для Excel: «;», десятичная запятая, UTF-8 с BOM) и таблицы для отчёта.
// Запуск: npx tsx tools/item-sim/report.ts <папка с частями> <префикс частей> <папка для CSV> [файл таблиц .md]

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { COMBOS, UNIONS } from './combos';

const [dirArg, prefixArg, outArg, mdArg] = process.argv.slice(2);
const DIR = dirArg;
const PREFIX = prefixArg ?? 'normal_';
const OUT = outArg ?? 'docs/gameplay/item-sim';
const MD = mdArg ?? join(OUT, 'tables.md');

/* eslint-disable @typescript-eslint/no-explicit-any */
function add(a: any, b: any): any {
  if (typeof a === 'number' && typeof b === 'number') return a + b;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (typeof a[0] === 'string' || typeof b[0] === 'string') return a.length ? a : b;
    return a.map((x, i) => add(x, b[i]));
  }
  return a ?? b;
}
const parts = readdirSync(DIR).filter((f) => f.startsWith(PREFIX) && f.endsWith('.json')).sort();
let s: any = null;
for (const file of parts) {
  const part = JSON.parse(readFileSync(join(DIR, file), 'utf8'));
  if (!s) s = part;
  else {
    for (const key of Object.keys(part)) {
      if (key === 'level' || key === 'firstSeed') continue;
      if (key === 'roundMode' || key === 'roundCards') s[key] = s[key].length ? s[key] : part[key];
      else s[key] = add(s[key], part[key]);
    }
    s.firstSeed = Math.min(s.firstSeed, part.firstSeed);
  }
}
if (!s) throw new Error('нет частей');

const G: number = s.games;
const P = 4;
const C = COMBOS.length;
const NAMES = [...COMBOS.map((c) => `${c.id} ${c.name}`), ...UNIONS.map((u) => `${u.id} ${u.name}`)];
const T = NAMES.length;
const MIN = [...COMBOS.map((c) => c.minCards), ...UNIONS.map((u) => Math.min(...u.members.map((i) => COMBOS[i].minCards)))];
const MODE_RU: Record<string, string> = { normal: 'Обычный', noTrump: 'Без козыря', dark: 'Тёмная', minus: 'Минуса', plus: 'Плюса' };
const BIDDING = new Set(['normal', 'noTrump', 'dark']);
const R = s.roundMode.length as number;
const sizes = [...new Set<number>(s.roundCards)].sort((a, b) => a - b);
const roundsOfSize = (size: number) => s.roundCards.map((c: number, r: number) => (c === size ? r : -1)).filter((r: number) => r >= 0);

// ---------- Статистика ----------
const Z = 1.96;
/** Интервал Уилсона (доля k из n). */
function wilson(k: number, n: number): [number, number] {
  if (n === 0) return [NaN, NaN];
  const p = k / n;
  const d = 1 + (Z * Z) / n;
  const c = (p + (Z * Z) / (2 * n)) / d;
  const h = (Z * Math.sqrt((p * (1 - p)) / n + (Z * Z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}
/**
 * Доля рук с комбинацией, где руки одной раздачи зависимы (кластер = раздача из 4 рук).
 * hist[k] — раздач, где у k игроков комбинация. Интервал Уилсона с эффективным n = n / эффект плана.
 */
function clusterCI(hist: number[]): { k: number; n: number; p: number; lo: number; hi: number } {
  const deals = hist.reduce((a, b) => a + b, 0);
  const n = deals * P;
  const k = hist.reduce((a, h, i) => a + h * i, 0);
  const p = n ? k / n : 0;
  if (k === 0 || k === n) {
    const [lo, hi] = wilson(k, n);
    return { k, n, p, lo, hi };
  }
  const varCluster = hist.reduce((a, h, i) => a + h * (i - P * p) ** 2, 0) / (n * n) * (deals / Math.max(1, deals - 1));
  const varSimple = (p * (1 - p)) / n;
  const deff = Math.max(varCluster / varSimple, 1e-9);
  const [lo, hi] = wilson(p * (n / deff), n / deff);
  return { k, n, p, lo, hi };
}

// ---------- CSV ----------
const num = (x: number, digits = 4) => (Number.isFinite(x) ? x.toFixed(digits).replace('.', ',') : '');
const pct = (x: number, digits = 4) => num(x * 100, digits);
function csv(name: string, header: string[], rows: (string | number)[][]): void {
  const text = [header, ...rows].map((row) => row.map((v) => (typeof v === 'number' ? String(v) : `"${String(v).replace(/"/g, '""')}"`)).join(';')).join('\r\n');
  writeFileSync(join(OUT, name), '\ufeff' + text + '\r\n', 'utf8');
}
mkdirSync(OUT, { recursive: true });

const sumHist = (rounds: number[], t: number) => rounds.reduce((acc: number[], r: number) => acc.map((v, i) => v + s.simul[r][t][i]), new Array(P + 1).fill(0));

// 1. По размеру руки
const bySize: { size: number; t: number; possible: boolean; ci: ReturnType<typeof clusterCI> }[] = [];
for (const size of sizes) {
  const rounds = roundsOfSize(size);
  for (let t = 0; t < T; t++) {
    const possible = size >= MIN[t];
    bySize.push({ size, t, possible, ci: clusterCI(sumHist(rounds, t)) });
  }
}
csv(
  'by_hand_size.csv',
  ['Карт в руке', 'Раундов такого размера за партию', 'Комбинация', 'Возможна при таком размере', 'Рук (наблюдений)', 'Рук с комбинацией', '% рук', 'ДИ95 низ, %', 'ДИ95 верх, %'],
  bySize.map(({ size, t, possible, ci }) => [size, roundsOfSize(size).length, NAMES[t], possible ? 'да' : 'НЕВОЗМОЖНА', ci.n, ci.k, pct(ci.p), pct(ci.lo), pct(ci.hi)]),
);

// 2. По раундам (+ одновременно у скольких игроков, + потенциальная выдача)
const roundRows: (string | number)[][] = [];
for (let r = 0; r < R; r++) {
  const mode = s.roundMode[r];
  const bidding = BIDDING.has(mode);
  const baseFul = s.fulAll[r] / (G * P);
  for (let t = 0; t < T; t++) {
    const ci = clusterCI(s.simul[r][t]);
    const deals = G;
    const sim = s.simul[r][t].map((h: number) => pct(h / deals));
    const ful = s.ful[r][t];
    roundRows.push([
      r + 1, s.roundCards[r], MODE_RU[mode], NAMES[t], s.roundCards[r] >= MIN[t] ? 'да' : 'НЕВОЗМОЖНА',
      ci.n, ci.k, pct(ci.p), pct(ci.lo), pct(ci.hi), ...sim,
      bidding ? ful : '—', bidding ? pct(ful / ci.n) : '—', bidding && ci.k ? pct(ful / ci.k) : '—', bidding ? pct(baseFul) : '—',
    ]);
  }
}
csv(
  'by_round.csv',
  ['Раунд', 'Карт', 'Режим', 'Комбинация', 'Возможна', 'Рук', 'Рук с комбинацией', '% рук', 'ДИ95 низ, %', 'ДИ95 верх, %',
    'Раздач: ни у кого, %', 'У одного, %', 'У двух, %', 'У трёх, %', 'У всех четырёх, %',
    'Есть и заказ выполнен (боты), рук', 'Есть и выполнен, % всех рук', 'Выполнен среди рук с комбинацией, %', 'Выполнен среди всех рук (база), %'],
  roundRows,
);

// 3. Одновременно — по размеру руки
const simRows: (string | number)[][] = [];
for (const size of sizes) {
  const rounds = roundsOfSize(size);
  for (let t = 0; t < T; t++) {
    const hist = sumHist(rounds, t);
    const deals = hist.reduce((a: number, b: number) => a + b, 0);
    const two = hist[2] + hist[3] + hist[4];
    const [lo, hi] = wilson(two, deals);
    simRows.push([size, NAMES[t], deals, ...hist.map((h: number) => pct(h / deals)), pct(two / deals), pct(lo), pct(hi)]);
  }
}
csv('simultaneous_by_size.csv', ['Карт', 'Комбинация', 'Раздач', 'Ни у кого, %', 'У одного, %', 'У двух, %', 'У трёх, %', 'У всех четырёх, %', 'У двух и больше, %', 'ДИ95 низ, %', 'ДИ95 верх, %'], simRows);

// 4. Пересечения в одной руке
const ovRows: (string | number)[][] = [];
for (const size of sizes) {
  const hist: number[] = s.overlapHist[size];
  const n = hist.reduce((a, b) => a + b, 0);
  const mean = hist.reduce((a, h, i) => a + h * i, 0) / n;
  ovRows.push([size, n, num(mean), pct((n - hist[0] - hist[1]) / n), ...hist.map((h) => pct(h / n))]);
}
csv('overlaps_count_by_size.csv', ['Карт', 'Рук', 'Среднее число кандидатов в руке', 'Рук с 2+ кандидатами, %', ...Array.from({ length: C + 1 }, (_, i) => `Ровно ${i}, %`)], ovRows);
const pairRows: (string | number)[][] = [];
for (const size of sizes) {
  const n = (s.overlapHist[size] as number[]).reduce((a, b) => a + b, 0);
  for (let i = 0; i < C; i++) {
    for (let j = i + 1; j < C; j++) {
      const both = s.pair[size][i][j];
      if (both === 0) continue;
      const ni = s.pair[size][i][i];
      const nj = s.pair[size][j][j];
      pairRows.push([size, NAMES[i], NAMES[j], both, pct(both / n), pct(both / ni), pct(both / nj)]);
    }
  }
}
csv('overlaps_pairs_by_size.csv', ['Карт', 'Комбинация 1', 'Комбинация 2', 'Рук с обеими', '% всех рук', '% рук с комбинацией 1', '% рук с комбинацией 2'], pairRows);

// 5. Потенциальные награды
const awardRows: (string | number)[][] = [];
const awards: { t: number; mean: number; lo: number; hi: number; perPlayer: number; any: number; two: number; three: number }[] = [];
for (let t = 0; t < T; t++) {
  const mean = s.potSum[t] / G;
  const sd = Math.sqrt(Math.max(0, s.potSumSq[t] / G - mean * mean));
  const half = (Z * sd) / Math.sqrt(G);
  const hist: number[] = s.potHist[t];
  const players = hist.reduce((a, b) => a + b, 0);
  const row = { t, mean, lo: mean - half, hi: mean + half, perPlayer: mean / P, any: s.gamesAnyPot[t] / G, two: s.games2plus[t] / G, three: s.games3plus[t] / G };
  awards.push(row);
  awardRows.push([
    NAMES[t], G, num(mean), num(row.lo), num(row.hi), num(row.perPlayer), pct(row.any), pct(row.two), pct(row.three),
    ...Array.from({ length: 11 }, (_, k) => pct((k < 10 ? hist[k] : hist.slice(10).reduce((a, b) => a + b, 0)) / players)),
    ...s.potBySeat[t].map((v: number) => num(v / G)),
  ]);
}
csv(
  'awards.csv',
  ['Комбинация (если бы она была рецептом)', 'Партий', 'Потенциальных наград за партию (все 4)', 'ДИ95 низ', 'ДИ95 верх', 'На игрока за партию',
    'Партий хоть с одной наградой, %', 'Партий, где у одного игрока 2+, %', 'Партий, где у одного игрока 3+, %',
    ...Array.from({ length: 11 }, (_, k) => (k < 10 ? `Игрок за партию: ${k}, %` : 'Игрок за партию: 10+, %')),
    'Место 0: наград за партию', 'Место 1', 'Место 2', 'Место 3'],
  awardRows,
);
// Полное распределение на игрока за партию — чтобы пересчитать под любую вместимость запаса.
csv(
  'awards_per_player_distribution.csv',
  ['Комбинация', ...Array.from({ length: R + 1 }, (_, k) => `${k} наград`)],
  Array.from({ length: T }, (_, t) => [NAMES[t], ...s.potHist[t]]),
);

// 6. По партиям
const gameRows: (string | number)[][] = [];
for (let t = 0; t < T; t++) {
  const [lo, hi] = wilson(s.gamesAny[t], G);
  const [lo0, hi0] = wilson(s.gamesSeat0[t], G);
  const occ: number[] = s.occHist[t];
  const players = occ.reduce((a, b) => a + b, 0);
  const meanOcc = occ.reduce((a, h, k) => a + h * k, 0) / players;
  gameRows.push([NAMES[t], G, pct(s.gamesAny[t] / G), pct(lo), pct(hi), pct(s.gamesSeat0[t] / G), pct(lo0), pct(hi0), num(meanOcc)]);
}
csv('games.csv', ['Комбинация', 'Партий', 'Партий, где была хоть у кого-то, %', 'ДИ95 низ, %', 'ДИ95 верх, %', 'Партий, где была у конкретного игрока (место 0), %', 'ДИ95 низ, %', 'ДИ95 верх, %', 'Раундов с комбинацией у игрока за партию (среднее)'], gameRows);

// 7. Распределение по местам и очерёдности
const distRows: (string | number)[][] = [];
for (const size of sizes) {
  const n = G * roundsOfSize(size).length;
  for (let t = 0; t < T; t++) {
    const seat = s.seatCnt[size][t].map((k: number) => [pct(k / n), ...wilson(k, n).map((v) => pct(v))]).flat();
    const pos = s.posCnt[size][t].map((k: number) => [pct(k / n), ...wilson(k, n).map((v) => pct(v))]).flat();
    distRows.push([size, NAMES[t], n, ...seat, ...pos]);
  }
}
const triple = (label: string) => [`${label}, %`, `${label} ДИ низ`, `${label} ДИ верх`];
csv('distribution_seat_position.csv',
  ['Карт', 'Комбинация', 'Рук на место', ...[0, 1, 2, 3].flatMap((p) => triple(`Место ${p}`)), ...['1 (сосед раздающего, первый ход)', '2', '3', '4 (раздающий)'].flatMap((p) => triple(`Очередь ${p}`))],
  distRows);

// 8. По режимам (раунды по 9 карт)
const modeRows: (string | number)[][] = [];
for (const mode of ['normal', 'noTrump', 'dark', 'minus', 'plus']) {
  const rounds = s.roundMode.map((m: string, r: number) => (m === mode && s.roundCards[r] === 9 ? r : -1)).filter((r: number) => r >= 0);
  for (let t = 0; t < T; t++) {
    const ci = clusterCI(sumHist(rounds, t));
    const ful = rounds.reduce((a: number, r: number) => a + s.ful[r][t], 0);
    const base = rounds.reduce((a: number, r: number) => a + s.fulAll[r], 0) / (G * P * rounds.length);
    const bidding = BIDDING.has(mode);
    modeRows.push([MODE_RU[mode], rounds.length, NAMES[t], ci.n, ci.k, pct(ci.p), pct(ci.lo), pct(ci.hi), bidding && ci.k ? pct(ful / ci.k) : '—', bidding ? pct(base) : '—']);
  }
}
csv('by_mode_9cards.csv', ['Режим', 'Раундов за партию', 'Комбинация', 'Рук', 'Рук с комбинацией', '% рук', 'ДИ95 низ, %', 'ДИ95 верх, %', 'Выполнен заказ среди рук с комбинацией (боты), %', 'Выполнен среди всех рук (база), %'], modeRows);

// 9. Выполнение заказа по месту/очереди (все раунды с заказом)
const fulDist: (string | number)[][] = [];
for (let t = 0; t < T; t++) {
  fulDist.push([NAMES[t], ...s.seatFul[t].map((v: number) => num(v / G)), ...s.posFul[t].map((v: number) => num(v / G))]);
}
csv('awards_by_seat_position.csv', ['Комбинация', 'Место 0: наград за партию', 'Место 1', 'Место 2', 'Место 3', 'Очередь 1', 'Очередь 2', 'Очередь 3', 'Очередь 4 (раздающий)'], fulDist);

// ---------- Таблицы для отчёта (Markdown) ----------
const p2 = (x: number) => (x * 100).toFixed(2).replace('.', ',');
const p3 = (x: number) => (x * 100).toFixed(3).replace('.', ',');
const md: string[] = [];
md.push(`Партий: ${G}; боты: ${s.level}; зерна ${s.firstSeed}…${s.firstSeed + G - 1}; время счёта (сумма процессов): ${(s.ms / 1000).toFixed(0)} с.`);
md.push('');
md.push('### Доля рук с комбинацией по размеру руки, % (кластерный ДИ95 — в by_hand_size.csv)');
md.push('');
md.push(`| Комбинация | ${sizes.map((z) => `${z} карт`).join(' | ')} |`);
md.push(`|---|${sizes.map(() => '---:').join('|')}|`);
for (let t = 0; t < T; t++) {
  const cells = sizes.map((size) => {
    const row = bySize.find((b) => b.size === size && b.t === t)!;
    return row.possible ? p3(row.ci.p) : 'невозм.';
  });
  md.push(`| ${NAMES[t]} | ${cells.join(' | ')} |`);
}
md.push('');
md.push('### Девять карт: точность (доля, ДИ95)');
md.push('');
md.push('| Комбинация | % рук | ДИ95 | наблюдений | случаев |');
md.push('|---|---:|---|---:|---:|');
for (let t = 0; t < T; t++) {
  const row = bySize.find((b) => b.size === 9 && b.t === t)!;
  md.push(`| ${NAMES[t]} | ${p3(row.ci.p)} | ${p3(row.ci.lo)}–${p3(row.ci.hi)} | ${row.ci.n} | ${row.ci.k} |`);
}
md.push('');
md.push('### Одновременно у нескольких игроков (9 карт, все 20 раундов), % раздач');
md.push('');
md.push('| Комбинация | ни у кого | у одного | у двух | у трёх | у всех четырёх |');
md.push('|---|---:|---:|---:|---:|---:|');
for (let t = 0; t < T; t++) {
  const hist = sumHist(roundsOfSize(9), t);
  const deals = hist.reduce((a: number, b: number) => a + b, 0);
  md.push(`| ${NAMES[t]} | ${hist.map((h: number) => p3(h / deals)).join(' | ')} |`);
}
md.push('');
md.push('### Пересечения в одной руке (из 31 кандидата)');
md.push('');
md.push('| Карт | среднее число кандидатов | рук с 0 | с 1 | с 2+ |');
md.push('|---:|---:|---:|---:|---:|');
for (const size of sizes) {
  const hist: number[] = s.overlapHist[size];
  const n = hist.reduce((a, b) => a + b, 0);
  const mean = hist.reduce((a, h, i) => a + h * i, 0) / n;
  md.push(`| ${size} | ${mean.toFixed(3).replace('.', ',')} | ${p2(hist[0] / n)} | ${p2(hist[1] / n)} | ${p2((n - hist[0] - hist[1]) / n)} |`);
}
md.push('');
md.push('### Выполнение заказа ботами: среди рук с комбинацией и среди всех рук, % (9 карт, «Обычный»)');
md.push('');
md.push('| Комбинация | выполнили с комбинацией | база (все руки) |');
md.push('|---|---:|---:|');
const normal9 = s.roundMode.map((m: string, r: number) => (m === 'normal' && s.roundCards[r] === 9 ? r : -1)).filter((r: number) => r >= 0);
const base9 = normal9.reduce((a: number, r: number) => a + s.fulAll[r], 0) / (G * P * normal9.length);
for (let t = 0; t < T; t++) {
  const k = normal9.reduce((a: number, r: number) => a + s.cnt[r][t], 0);
  const f = normal9.reduce((a: number, r: number) => a + s.ful[r][t], 0);
  md.push(`| ${NAMES[t]} | ${k ? p2(f / k) : '—'} | ${p2(base9)} |`);
}
md.push('');
md.push('### Потенциальные награды за партию, если бы рецептом была только эта комбинация (боты)');
md.push('');
md.push('| Комбинация | наград за партию (все 4) | ДИ95 | на игрока | партий хоть с одной | у одного игрока 2+ | 3+ |');
md.push('|---|---:|---|---:|---:|---:|---:|');
for (const a of awards) {
  md.push(`| ${NAMES[a.t]} | ${a.mean.toFixed(3).replace('.', ',')} | ${a.lo.toFixed(3).replace('.', ',')}–${a.hi.toFixed(3).replace('.', ',')} | ${a.perPlayer.toFixed(3).replace('.', ',')} | ${p2(a.any)} | ${p2(a.two)} | ${p2(a.three)} |`);
}
md.push('');
md.push('### Партий, где комбинация встретилась хоть раз (у кого-то / у конкретного игрока), %');
md.push('');
md.push('| Комбинация | у кого-то | у игрока места 0 |');
md.push('|---|---:|---:|');
for (let t = 0; t < T; t++) md.push(`| ${NAMES[t]} | ${p2(s.gamesAny[t] / G)} | ${p2(s.gamesSeat0[t] / G)} |`);
md.push('');
// Распределение по местам: наибольшее расхождение мест в 9 картах и пересекаются ли ДИ.
md.push('### Места и очерёдность (9 карт): разброс между местами');
md.push('');
md.push('| Комбинация | min–max по местам, % | ДИ пересекаются | min–max по очерёдности, % | ДИ пересекаются |');
md.push('|---|---|---|---|---|');
const n9 = G * roundsOfSize(9).length;
for (let t = 0; t < T; t++) {
  const spread = (arr: number[]) => {
    const ps = arr.map((k) => k / n9);
    const cis = arr.map((k) => wilson(k, n9));
    const overlap = Math.max(...cis.map((c) => c[0])) <= Math.min(...cis.map((c) => c[1]));
    return [`${p3(Math.min(...ps))}–${p3(Math.max(...ps))}`, overlap ? 'да' : 'НЕТ'];
  };
  md.push(`| ${NAMES[t]} | ${spread(s.seatCnt[9][t]).join(' | ')} | ${spread(s.posCnt[9][t]).join(' | ')} |`);
}
md.push('');
md.push(`Раундов без козыря из-за 7♠ на открытой карте (режимы с козырем): ${s.noTrumpDeals.map((v: number, r: number) => (s.roundMode[r] !== 'noTrump' ? v : 0)).reduce((a: number, b: number) => a + b, 0)} из ${G * s.roundMode.filter((m: string) => m !== 'noTrump').length}.`);
writeFileSync(MD, md.join('\n') + '\n', 'utf8');
console.log(`собрано ${parts.length} частей, ${G} партий → ${OUT}, таблицы → ${MD}`);
