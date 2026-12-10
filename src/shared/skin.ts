// Внешний вид персонажа: только данные (без 3D), чтобы их мог использовать и сервер.
// Названия вариантов здесь не хранятся — они в переводах (src/i18n), по ключам `key`.
// Пока есть только мужская модель (male_base.glb): три костюма, цвет кожи и очки.

export type Gender = 'male' | 'female';

export interface Skin {
  /** Пока всегда мужчина: женской модели ещё нет (поле оставлено на будущее). */
  gender: Gender;
  /** Костюм (см. OUTFITS_MALE). */
  suit: number;
  /** Цвет кожи (см. SKIN_TONES). */
  tone: number;
  /** Солнцезащитные очки надеты? */
  glasses: boolean;
  /** Причёска (см. HAIRS). */
  hair: number;
  /**
   * Готовый персонаж из модели (раздел characters в male_base.json, например 'tripo1'):
   * его вещи, цвета и кожа вместо костюма, причёски, кожи и очков выше. Нет — собирается из полей выше.
   */
  character?: string;
  /** Модель персонажа (public/models/characters/<модель>.glb), например 'young_woman'. Нет — модель по умолчанию. */
  model?: string;
  /**
   * Свои цвета вещей модели (0xRRGGBB) по ключам материалов Vox_Tint_<ключ>; 'eyes' — радужка (Vox_BlockPupil).
   * Нет — цвета модели по умолчанию.
   */
  colors?: Record<string, number>;
}

/** Ключи цветов, которые можно менять: suit — пиджак и брюки, skin — кожа, eyes — радужка, остальное — Vox_Tint_<ключ>. */
export const COLOR_KEYS = ['skin', 'hair', 'suit', 'shirt', 'tie', 'shoes', 'top', 'skirt', 'socks', 'eyes'] as const;
export type ColorKey = (typeof COLOR_KEYS)[number];

/** Персонаж игрока или бота: модель, готовый персонаж в ней, какие цвета меняются и какие они у модели. */
export interface Look {
  model: string;
  character?: string;
  gender: Gender;
  keys: ColorKey[];
  defaults: Partial<Record<ColorKey, number>>;
}

export const MALE_MODEL = 'male_base';
export const GIRL_MODEL = 'young_woman_cubes';

/** Мужчина — старая модель в бежевом костюме (пресет gentleman), девушка — из кубиков. */
export const LOOKS: Look[] = [
  {
    model: MALE_MODEL,
    character: 'gentleman',
    gender: 'male',
    keys: ['skin', 'hair', 'suit', 'shirt', 'tie', 'shoes'],
    defaults: { skin: 0xcc8048, hair: 0x2a1c12, suit: 0xead2a6, shirt: 0xf4f1ea, tie: 0x121214, shoes: 0x221811 },
  },
  {
    model: GIRL_MODEL,
    gender: 'female',
    keys: ['skin', 'hair', 'top', 'skirt', 'shoes', 'socks', 'eyes'],
    defaults: { skin: 0xe8b48c, hair: 0xbe8834, top: 0xece5de, skirt: 0xceb876, shoes: 0x0f0e0b, socks: 0xf0eae3, eyes: 0x60c0ba },
  },
];

export function lookOf(model: string | undefined): Look {
  return LOOKS.find((look) => look.model === model) ?? LOOKS[0];
}

/** Внешность персонажа `model` с цветами `colors` (пусто — цвета модели). */
export function lookSkin(model: string, colors: Record<string, number> = {}): Skin {
  const look = lookOf(model);
  return sanitizeSkin({ ...DEFAULT_SKIN, gender: look.gender, model: look.model, character: look.character, colors });
}

/** Шкала кожи: только естественные оттенки, от светлой (0) до очень тёмной (1). */
const SKIN_SCALE = [0xf8dcc8, 0xefc4a2, 0xe0a97e, 0xcc8048, 0xa8683f, 0x7a4a2e, 0x4a2c1c];

function mix(a: number, b: number, k: number): number {
  const ch = (c: number, shift: number) => (c >> shift) & 255;
  return [16, 8, 0].reduce((out, shift) => out | (Math.round(ch(a, shift) + (ch(b, shift) - ch(a, shift)) * k) << shift), 0);
}

export function skinAt(t: number): number {
  const x = Math.min(1, Math.max(0, t)) * (SKIN_SCALE.length - 1);
  const i = Math.min(SKIN_SCALE.length - 2, Math.floor(x));
  return mix(SKIN_SCALE[i], SKIN_SCALE[i + 1], x - i);
}

/** Где цвет на шкале кожи (ближайшая точка). */
export function skinPosition(color: number): number {
  let best = 0;
  let bestDistance = Infinity;
  for (let step = 0; step <= 100; step++) {
    const c = skinAt(step / 100);
    const d = [16, 8, 0].reduce((sum, shift) => sum + (((c >> shift) & 255) - ((color >> shift) & 255)) ** 2, 0);
    if (d < bestDistance) {
      bestDistance = d;
      best = step / 100;
    }
  }
  return best;
}

/** CSS-градиент шкалы кожи (фон ползунка). */
export function skinGradient(): string {
  return `linear-gradient(90deg, ${SKIN_SCALE.map((c) => `#${c.toString(16).padStart(6, '0')}`).join(', ')})`;
}

function hsl(h: number, s: number, l: number): number {
  const k = (n: number) => (n + h * 12) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return (Math.round(f(0) * 255) << 16) | (Math.round(f(8) * 255) << 8) | Math.round(f(4) * 255);
}

/** Случайные цвета персонажа (боты): любой оттенок одежды и волос, кожа — только со шкалы кожи. */
export function randomColors(model: string, random: () => number = Math.random): Record<string, number> {
  const colors: Record<string, number> = {};
  for (const key of lookOf(model).keys) {
    if (key === 'skin') colors[key] = skinAt(random());
    else if (key === 'eyes') colors[key] = hsl(random(), 0.55, 0.45);
    else colors[key] = hsl(random(), 0.25 + random() * 0.6, 0.12 + random() * 0.72);
  }
  return colors;
}

export interface Outfit {
  key: string;
  /** Какой пиджак модели надет. */
  jacket: 'jacket_double' | 'jacket_single' | 'jacket_single_stripe';
  /** Цвет пиджака и брюк. */
  color: number;
  shirt: number;
  /** Цвет галстука; null — без галстука, ворот рубашки открыт. */
  tie: number | null;
  shoes: number;
}

/** Костюмы по референсу: белый двубортный, тёмно-синий в полоску, чёрный с открытым воротом. */
export const OUTFITS_MALE: Outfit[] = [
  { key: 'suit.white', jacket: 'jacket_double', color: 0xeae4d6, shirt: 0xf4f1ea, tie: 0x141418, shoes: 0x1a1412 },
  { key: 'suit.navy', jacket: 'jacket_single_stripe', color: 0x232b4e, shirt: 0xf4f1ea, tie: 0x141418, shoes: 0x141216 },
  { key: 'suit.black', jacket: 'jacket_single', color: 0x202026, shirt: 0xf4f1ea, tie: null, shoes: 0x141216 },
];

/** Цвет кожи; `color` не задан — как в самой модели. */
export const SKIN_TONES: { key: string; color?: number; swatch: number }[] = [
  { key: 'tone.light', color: 0xf3cfae, swatch: 0xf3cfae },
  { key: 'tone.medium', swatch: 0xdba47a },
  { key: 'tone.tan', color: 0xb9805a, swatch: 0xb9805a },
  { key: 'tone.brown', color: 0x8a5a3c, swatch: 0x8a5a3c },
  { key: 'tone.dark', color: 0x5a3a28, swatch: 0x5a3a28 },
];

/** Причёски: `item` — деталь модели hair_<item>. */
export const HAIRS: { key: string; item: string }[] = [
  { key: 'hair.curly', item: 'curly' },
  { key: 'hair.crop', item: 'crop' },
  { key: 'hair.swept', item: 'swept' },
];

export const DEFAULT_SKIN: Skin = { gender: 'male', suit: 0, tone: 1, glasses: true, hair: 0, model: MALE_MODEL, character: 'gentleman' };

/** Ключ внешности: персонажи с одинаковым ключом выглядят одинаково (модель собирается один раз). */
export function skinKey(skin: Skin): string {
  return `${skin.suit}:${skin.tone}:${skin.glasses ? 1 : 0}:${skin.hair}${skin.character ? `:${skin.character}` : ''}${skin.model ? `@${skin.model}` : ''}${colorsKey(skin.colors)}`;
}

function colorsKey(colors: Skin['colors']): string {
  if (!colors) return '';
  return Object.keys(colors)
    .sort()
    .map((key) => `#${key}=${colors[key].toString(16)}`)
    .join('');
}

export function randomGender(_random: () => number = Math.random): Gender {
  return 'male'; // пока только мужская модель
}

export function randomSkin(_gender: Gender = 'male', random: () => number = Math.random): Skin {
  const pick = (count: number) => Math.floor(random() * count);
  return {
    gender: 'male',
    suit: pick(OUTFITS_MALE.length),
    tone: pick(SKIN_TONES.length),
    glasses: random() < 0.75,
    hair: pick(HAIRS.length),
  };
}

/** Проверка данных, пришедших по сети или из сохранения: возвращает корректный скин. */
export function sanitizeSkin(value: unknown): Skin {
  const raw = (value ?? {}) as Partial<Record<keyof Skin, unknown>>;
  const index = (v: unknown, count: number, fallback: number) =>
    Number.isInteger(v) && (v as number) >= 0 && (v as number) < count ? (v as number) : fallback;
  return {
    gender: raw.gender === 'female' ? 'female' : 'male',
    suit: index(raw.suit, OUTFITS_MALE.length, DEFAULT_SKIN.suit),
    tone: index(raw.tone, SKIN_TONES.length, DEFAULT_SKIN.tone),
    glasses: typeof raw.glasses === 'boolean' ? raw.glasses : DEFAULT_SKIN.glasses,
    hair: index(raw.hair, HAIRS.length, DEFAULT_SKIN.hair),
    // Без модели — мужчина в бежевом костюме (как DEFAULT_SKIN).
    ...(typeof raw.model === 'string' && /^[a-z0-9_]{1,32}$/.test(raw.model)
      ? { model: raw.model, ...(typeof raw.character === 'string' && /^[a-z0-9_]{1,32}$/.test(raw.character) ? { character: raw.character } : {}) }
      : { model: DEFAULT_SKIN.model, character: DEFAULT_SKIN.character }),
    ...sanitizeColors(raw.colors),
  };
}

function sanitizeColors(value: unknown): { colors?: Record<string, number> } {
  if (!value || typeof value !== 'object') return {};
  const colors: Record<string, number> = {};
  for (const key of COLOR_KEYS) {
    const color = (value as Record<string, unknown>)[key];
    if (Number.isInteger(color) && (color as number) >= 0 && (color as number) <= 0xffffff) colors[key] = color as number;
  }
  return Object.keys(colors).length > 0 ? { colors } : {};
}
