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

/** Ключи цветов, которые можно менять (сейчас — у девушки из кубиков). */
export const COLOR_KEYS = ['hair', 'top', 'eyes'] as const;

/** Девушка из кубиков (временно — бот напротив игрока) и её цвета по умолчанию (default_colors модели). */
export const GIRL_MODEL = 'young_woman_cubes';
export const GIRL_DEFAULT_COLORS: Record<(typeof COLOR_KEYS)[number], number> = { hair: 0xbe8834, top: 0xece5de, eyes: 0x60c0ba };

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

export const DEFAULT_SKIN: Skin = { gender: 'male', suit: 0, tone: 1, glasses: true, hair: 0 };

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
    gender: 'male',
    suit: index(raw.suit, OUTFITS_MALE.length, DEFAULT_SKIN.suit),
    tone: index(raw.tone, SKIN_TONES.length, DEFAULT_SKIN.tone),
    glasses: typeof raw.glasses === 'boolean' ? raw.glasses : DEFAULT_SKIN.glasses,
    hair: index(raw.hair, HAIRS.length, DEFAULT_SKIN.hair),
    ...(typeof raw.character === 'string' && /^[a-z0-9_]{1,32}$/.test(raw.character) ? { character: raw.character } : {}),
    ...(typeof raw.model === 'string' && /^[a-z0-9_]{1,32}$/.test(raw.model) ? { model: raw.model } : {}),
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
