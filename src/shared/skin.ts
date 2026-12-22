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
export const COLOR_KEYS = ['skin', 'hair', 'suit', 'shirt', 'tie', 'shoes', 'top', 'skirt', 'socks', 'eyes', 'trousers', 'coat', 'sweater', 'vest', 'jacket', 'dress'] as const;
export type ColorKey = (typeof COLOR_KEYS)[number];

/** Персонаж игрока или бота: модель, готовый персонаж в ней, какие цвета меняются и какие они у модели. */
export interface Look {
  model: string;
  character?: string;
  gender: Gender;
  /** Название в гардеробе (ключ перевода). */
  name: 'wardrobe.male' | 'wardrobe.female' | 'wardrobe.man1' | 'wardrobe.man2' | 'wardrobe.man3' | 'wardrobe.man4' | 'wardrobe.man5' | 'wardrobe.woman1' | 'wardrobe.woman2';
  /** Свои очки персонажа (вещь модели): у игрока надеты всегда, у бота вместо них — тёмные, знак бота. */
  ownGlasses?: string;
  /** Волосы бота этой модели (старик — всегда седой). */
  botHair?: number[];
  /** Накрашенные губы: цвет губ свой и от цвета кожи не зависит. */
  lipstick?: boolean;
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
    name: 'wardrobe.male',
    keys: ['skin', 'hair', 'suit', 'shirt', 'tie', 'shoes'],
    defaults: { skin: 0xcc8048, hair: 0x2a1c12, suit: 0xead2a6, shirt: 0xf4f1ea, tie: 0x121214, shoes: 0x221811 },
  },
  {
    model: GIRL_MODEL,
    gender: 'female',
    name: 'wardrobe.female',
    keys: ['skin', 'hair', 'top', 'skirt', 'shoes', 'socks', 'eyes'],
    defaults: { skin: 0xe8b48c, hair: 0xbe8834, top: 0xece5de, skirt: 0xceb876, shoes: 0x0f0e0b, socks: 0xf0eae3, eyes: 0x60c0ba },
  },
  {
    model: 'man_01',
    character: 'man_01',
    gender: 'male',
    name: 'wardrobe.man1',
    keys: ['skin', 'hair', 'shirt', 'trousers', 'shoes', 'eyes'],
    defaults: { skin: 0xeeae7c, hair: 0xb98420, shirt: 0x37362f, trousers: 0x191c25, shoes: 0x241a14, eyes: 0x542e18 },
  },
  {
    model: 'man_02',
    character: 'man_02',
    gender: 'male',
    name: 'wardrobe.man2',
    keys: ['skin', 'hair', 'shirt', 'tie', 'trousers', 'shoes', 'eyes'],
    defaults: { skin: 0xecb283, hair: 0x482d19, shirt: 0xd095aa, tie: 0x67686b, trousers: 0x171b2e, shoes: 0x1b1817, eyes: 0x542c1c },
  },
  {
    model: 'man_03',
    character: 'man_03',
    gender: 'male',
    name: 'wardrobe.man3',
    ownGlasses: 'man03_glasses',
    keys: ['skin', 'hair', 'coat', 'sweater', 'shirt', 'tie', 'trousers', 'shoes', 'eyes'],
    defaults: { skin: 0xcfa184, hair: 0x402917, coat: 0x0d111c, sweater: 0xcdb693, shirt: 0xb4c6d6, tie: 0x9c7469, trousers: 0x282732, shoes: 0x241b16, eyes: 0x3e2616 },
  },
  {
    model: 'man_04',
    character: 'man_04',
    gender: 'male',
    name: 'wardrobe.man4',
    ownGlasses: 'man04_glasses',
    keys: ['skin', 'hair', 'sweater', 'trousers', 'shoes', 'eyes'],
    defaults: { skin: 0xe2b691, hair: 0x693d28, sweater: 0x222327, trousers: 0x343436, shoes: 0x6f3e1e, eyes: 0x422418 },
  },
  {
    model: 'man_05',
    character: 'man_05',
    gender: 'male',
    name: 'wardrobe.man5',
    ownGlasses: 'man05_glasses',
    botHair: [0xbcbcbc, 0xd8d5d0],
    keys: ['skin', 'hair', 'jacket', 'vest', 'shirt', 'tie', 'trousers', 'shoes', 'eyes'],
    defaults: { skin: 0xeabd9f, hair: 0xd8d5d0, jacket: 0x75672f, vest: 0x7e4d24, shirt: 0xd5d3d3, tie: 0x6e1c1a, trousers: 0x625c5d, shoes: 0x7d4a22, eyes: 0x2c201c },
  },
  {
    model: 'woman_01',
    character: 'woman_01',
    gender: 'female',
    name: 'wardrobe.woman1',
    lipstick: true,
    keys: ['skin', 'hair', 'dress', 'shoes', 'eyes'],
    defaults: { skin: 0xe0ab88, hair: 0x2a2520, dress: 0x18763a, shoes: 0x157436, eyes: 0x38241a },
  },
  {
    model: 'woman_02',
    character: 'woman_02',
    gender: 'female',
    name: 'wardrobe.woman2',
    keys: ['skin', 'hair', 'dress', 'shoes', 'eyes'],
    defaults: { skin: 0xe3b095, hair: 0xb8945a, dress: 0xece9e2, shoes: 0xb3957a, eyes: 0x3e261e },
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

// ---------- Цвета ботов ----------
// Только для ботов: игрок в гардеробе выбирает цвета сам (палитрой), здесь его выбор не ограничивается.
// Бот получает кожу и волосы из естественных палитр, а одежду — готовым нарядом из сочетающихся цветов.

type Weighted<T> = [T, number][];

function pick<T>(items: Weighted<T>, random: () => number): T {
  const total = items.reduce((sum, [, weight]) => sum + weight, 0);
  let r = random() * total;
  for (const [item, weight] of items) {
    r -= weight;
    if (r < 0) return item;
  }
  return items[items.length - 1][0];
}

function any<T>(items: T[], random: () => number): T {
  return items[Math.floor(random() * items.length) % items.length];
}

/**
 * Кожа ботов. Обычная кожа игры — у мужчины в бежевом костюме (пресет gentleman, #cc8048).
 * Светлые и средние (не темнее обычной) — 80 % ботов, темнее обычной — 20 %.
 */
export const BOT_SKIN_LIGHT: Weighted<number> = [
  [0xf6dcc8, 8], // очень светлая
  [0xefcbae, 16], // светлая
  [0xe6b893, 20], // светло-бежевая
  [0xdba57c, 24], // обычная светлая
  [0xd39466, 18], // средняя
  [0xcc8048, 14], // чуть загорелая (обычная кожа игры)
];
export const BOT_SKIN_DARK: Weighted<number> = [
  [0xae6a3c, 34], // загорелая
  [0x935632, 28], // карамельная
  [0x744528, 22], // коричневая
  [0x4e2f1e, 16], // тёмно-коричневая
];
/** Доля ботов с кожей темнее обычной. */
export const BOT_DARK_SKIN_SHARE = 0.2;

const BOT_HAIR: Weighted<number> = [
  [0x16130f, 14], // чёрные
  [0x231d18, 10], // мягкий чёрный
  [0x35241a, 14], // тёмно-каштановые
  [0x4a2f22, 10], // шоколадные
  [0x5e4030, 10], // средне-каштановые
  [0x6e4024, 8], // каштан
  [0x7a3a22, 5], // рыжевато-каштановые
  [0x8a6a42, 7], // тёмно-русые
  [0xb08e5a, 6], // светло-русые
  [0xa69a84, 4], // пепельные
  [0x8c8a88, 4], // седые
  [0xbcbcbc, 3], // серебристые
  [0x5a5652, 5], // соль с перцем
];

const SUIT = {
  navy: 0x24364b,
  deepNavy: 0x192a3d,
  charcoal: 0x343638,
  black: 0x202124,
  darkBrown: 0x49372f,
  chocolate: 0x4a352c,
  taupe: 0x827467,
  beige: 0xb6a184,
  cream: 0xe8dfce,
  burgundy: 0x652d3b,
  forest: 0x34483b,
  olive: 0x65664a,
  slate: 0x536879,
  darkGrey: 0x55575a,
};
const SHIRT = { white: 0xf5f4f0, ivory: 0xeae3d4, cream: 0xe8ddc7, lightGrey: 0xd1d1cc, lightBlue: 0xcbd9e3, paleBlue: 0xb7cbd8, beige: 0xd7c8b2 };
const TIE = { burgundy: 0x5e1f2b, wine: 0x4a1a26, navy: 0x1c2a44, darkGreen: 0x1f3a2a, charcoal: 0x2e3033, darkBrown: 0x3e2a20, gold: 0x9c864c, black: 0x141416 };
const SHOES = { black: 0x1a1818, darkBrown: 0x3a271c, chocolate: 0x3e2b22, espresso: 0x2b1d16, oxblood: 0x4a1c1c, darkTan: 0x6e4a2e };

/** Наряд: из каждого списка берётся один цвет — все сочетания внутри наряда подобраны заранее. */
interface BotOutfit {
  suit: number[];
  shirt: number[];
  tie: number[];
  shoes: number[];
}

const MALE_OUTFITS: Weighted<BotOutfit> = [
  // Классический синий
  [{ suit: [SUIT.navy, SUIT.deepNavy], shirt: [SHIRT.white, SHIRT.lightBlue], tie: [TIE.burgundy, TIE.wine], shoes: [SHOES.black, SHOES.espresso] }, 18],
  // Угольный джентльмен
  [{ suit: [SUIT.charcoal, SUIT.darkGrey], shirt: [SHIRT.white, SHIRT.paleBlue], tie: [TIE.navy, TIE.burgundy, TIE.charcoal], shoes: [SHOES.black] }, 16],
  // Средиземноморский
  [{ suit: [SUIT.beige, SUIT.taupe, SUIT.cream], shirt: [SHIRT.cream, SHIRT.white, SHIRT.ivory], tie: [TIE.darkBrown, TIE.navy], shoes: [SHOES.darkBrown, SHOES.chocolate, SHOES.darkTan] }, 16],
  // Бордовый
  [{ suit: [SUIT.burgundy], shirt: [SHIRT.white, SHIRT.cream], tie: [TIE.charcoal, TIE.black], shoes: [SHOES.black, SHOES.oxblood] }, 8],
  // Лесной джентльмен
  [{ suit: [SUIT.forest, SUIT.olive], shirt: [SHIRT.ivory, SHIRT.cream], tie: [TIE.darkBrown, TIE.charcoal, TIE.gold], shoes: [SHOES.darkBrown, SHOES.espresso] }, 10],
  // Монохром
  [{ suit: [SUIT.black, SUIT.charcoal], shirt: [SHIRT.white], tie: [TIE.black, TIE.charcoal], shoes: [SHOES.black] }, 12],
  // Коричневый
  [{ suit: [SUIT.darkBrown, SUIT.chocolate], shirt: [SHIRT.cream, SHIRT.ivory, SHIRT.paleBlue], tie: [TIE.gold, TIE.darkGreen, TIE.wine], shoes: [SHOES.chocolate, SHOES.darkBrown] }, 10],
  // Серо-синий
  [{ suit: [SUIT.slate], shirt: [SHIRT.white, SHIRT.lightGrey], tie: [TIE.navy, TIE.burgundy], shoes: [SHOES.black, SHOES.espresso] }, 10],
];

/** Наряды девушки: кофта, юбка, туфли, носки — тоже готовыми сочетаниями. */
interface GirlOutfit {
  top: number[];
  skirt: number[];
  shoes: number[];
  socks: number[];
}
const GIRL_OUTFITS: Weighted<GirlOutfit> = [
  [{ top: [SHIRT.white, SHIRT.ivory], skirt: [SUIT.beige, 0xceb876], shoes: [SHOES.black, SHOES.darkBrown], socks: [SHIRT.white, SHIRT.ivory] }, 18],
  [{ top: [SHIRT.white, SHIRT.lightBlue], skirt: [SUIT.navy, SUIT.deepNavy], shoes: [SHOES.black], socks: [SHIRT.white, SHIRT.lightGrey] }, 16],
  [{ top: [SHIRT.cream, SHIRT.beige], skirt: [SUIT.burgundy], shoes: [SHOES.black, SHOES.oxblood], socks: [SHIRT.ivory, SUIT.black] }, 12],
  [{ top: [SUIT.charcoal, SUIT.black], skirt: [SUIT.darkGrey, SUIT.charcoal], shoes: [SHOES.black], socks: [SUIT.black, SHIRT.lightGrey] }, 12],
  [{ top: [SHIRT.ivory, SHIRT.cream], skirt: [SUIT.forest, SUIT.olive], shoes: [SHOES.darkBrown, SHOES.espresso], socks: [SHIRT.ivory] }, 12],
  [{ top: [SUIT.burgundy, 0x7a3a46], skirt: [SUIT.charcoal, SUIT.black], shoes: [SHOES.black], socks: [SUIT.black, SHIRT.ivory] }, 10],
  [{ top: [SHIRT.paleBlue, SHIRT.lightBlue], skirt: [SUIT.slate, SUIT.taupe], shoes: [SHOES.black, SHOES.darkTan], socks: [SHIRT.white] }, 10],
  [{ top: [SUIT.taupe, SUIT.beige], skirt: [SUIT.chocolate, SUIT.darkBrown], shoes: [SHOES.chocolate, SHOES.darkBrown], socks: [SHIRT.cream] }, 10],
];

/** Свитера ботов: спокойные, подходят к любому наряду. */
const SWEATERS = [SHIRT.cream, SHIRT.beige, SUIT.beige, SUIT.taupe, SHIRT.lightGrey, SUIT.darkGrey];

/** Платья ботов: насыщенные вечерние цвета, туфли — в тон или тёмные. */
const DRESSES = [0x246f42, 0x2b4f80, 0x7a1f34, 0x5a2f6e, 0x1f6a6a, 0x2a2c34, 0xa8452c];

const BOT_EYES: Weighted<number> = [
  [0x4a2e1c, 30], // карие
  [0x6b4a24, 15], // ореховые
  [0x3f6e4c, 12], // зелёные
  [0x4a78a8, 18], // голубые
  [0x5c7286, 13], // серые
  [0x2a1a12, 12], // тёмно-карие
];

/** Кожа бота: с долей 20 % — темнее обычной, иначе — светлая или средняя. */
export function botSkinColor(random: () => number = Math.random): number {
  return pick(random() < BOT_DARK_SKIN_SHARE ? BOT_SKIN_DARK : BOT_SKIN_LIGHT, random);
}

/**
 * Цвета бота (только ботов): кожа и волосы — из естественных палитр, одежда — готовый наряд.
 * Генерируется один раз при посадке за стол и хранится в его внешности (сохранение, сеть).
 */
export function botColors(model: string, random: () => number = Math.random): Record<string, number> {
  const look = lookOf(model);
  const colors: Record<string, number> = { skin: botSkinColor(random), hair: look.botHair ? any(look.botHair, random) : pick(BOT_HAIR, random) };
  if (look.gender === 'female') {
    const outfit = pick(GIRL_OUTFITS, random);
    Object.assign(colors, {
      top: any(outfit.top, random),
      skirt: any(outfit.skirt, random),
      shoes: any(outfit.shoes, random),
      socks: any(outfit.socks, random),
      eyes: pick(BOT_EYES, random),
    });
    if (look.keys.includes('dress')) {
      colors.dress = any(DRESSES, random);
      if (random() < 0.6) colors.shoes = colors.dress;
    }
  } else {
    const outfit = pick(MALE_OUTFITS, random);
    Object.assign(colors, {
      suit: any(outfit.suit, random),
      shirt: any(outfit.shirt, random),
      tie: any(outfit.tie, random),
      shoes: any(outfit.shoes, random),
    });
    // Вещи, которые есть не у всех мужчин: пальто и брюки — из цветов костюма того же наряда.
    if (look.keys.includes('trousers')) colors.trousers = any(outfit.suit, random);
    if (look.keys.includes('coat')) colors.coat = any(outfit.suit, random);
    if (look.keys.includes('sweater')) colors.sweater = any(SWEATERS, random);
    if (look.keys.includes('jacket')) colors.jacket = any(outfit.suit, random);
    if (look.keys.includes('vest')) colors.vest = any([SUIT.darkBrown, SUIT.chocolate, SUIT.burgundy, SUIT.charcoal], random);
    if (look.keys.includes('eyes')) colors.eyes = pick(BOT_EYES, random);
  }
  // Только те цвета, что у этой модели меняются.
  return Object.fromEntries(Object.entries(colors).filter(([key]) => look.keys.includes(key as ColorKey)));
}

/** Внешности `count` ботов за одним столом: любые персонажи, по возможности разные. */
export function botTable(count: number, random: () => number = Math.random): Skin[] {
  const left: Look[] = [];
  return Array.from({ length: count }, () => {
    if (left.length === 0) left.push(...LOOKS);
    const [look] = left.splice(Math.floor(random() * left.length) % left.length, 1);
    return lookSkin(look.model, botColors(look.model, random));
  });
}

/** Внешность бота: любой персонаж (случайно) с цветами бота. */
export function botSkin(random: () => number = Math.random): Skin {
  const look = any(LOOKS, random);
  return lookSkin(look.model, botColors(look.model, random));
}

// ---------- Цвет губ по цвету кожи (девушки) ----------
// Губы в модели розовые: на тёмной коже они сливались с лицом. Цвет губ подбирается по цвету кожи
// (всегда одинаково для одной кожи — у всех игроков и при каждой отрисовке) и проверяется на контраст.

/** Группы кожи (опорный цвет кожи) и естественные цвета губ для них — от светлой к очень тёмной. */
export const LIP_PALETTES: { skin: number; lips: number[] }[] = [
  { skin: 0xf6dcc8, lips: [0xc98289, 0xd99a9d, 0xbd7f86] }, // очень светлая
  { skin: 0xecc6a8, lips: [0xb87578, 0xc48683, 0xb66f75] }, // светлая
  { skin: 0xdcaa80, lips: [0xad7167, 0xa96765, 0xa86c63] }, // обычная
  { skin: 0xc8844e, lips: [0x985d68, 0x915a55, 0x95545e] }, // средняя, загорелая
  // Тёмная: губы чуть светлее и розовее кожи — с рекомендованными #87545b… (той же светлоты, что кожа)
  // в игре рот почти пропадал.
  { skin: 0x8c5430, lips: [0xa0606c, 0x9e5a6a, 0xa86470] }, // тёмная
  { skin: 0x54331f, lips: [0x754650, 0x70464d, 0x794a55] }, // очень тёмная
];

/** Цвет 0xRRGGBB (sRGB) → CIE Lab. */
function lab(color: number): [number, number, number] {
  const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = [16, 8, 0].map((shift) => lin(((color >> shift) & 255) / 255));
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

/** Различие цветов (ΔE CIE76): от ~15 губы ясно видны на коже. */
export function colorDistance(a: number, b: number): number {
  const [l1, a1, b1] = lab(a);
  const [l2, a2, b2] = lab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}

/** Сколько губы должны отличаться от кожи: цветом (ΔE) и светлотой (ΔL) — одного оттенка мало, в игре рот сливался. */
export const LIP_MIN_CONTRAST = 20;
export const LIP_MIN_LIGHTNESS = 8;

/** Губы `lips` заметны на коже `skin`. */
export function lipsVisible(lips: number, skin: number): boolean {
  return colorDistance(lips, skin) >= LIP_MIN_CONTRAST && Math.abs(lab(lips)[0] - lab(skin)[0]) >= LIP_MIN_LIGHTNESS;
}

/**
 * Цвет губ для кожи `skin`: из палитры ближайшей по светлоте группы кожи — первый достаточно
 * контрастный; если в ней такого нет — самый контрастный из этой и соседних групп.
 */
export function lipColorFor(skin: number): number {
  const lightness = lab(skin)[0];
  let group = 0;
  LIP_PALETTES.forEach((palette, i) => {
    if (Math.abs(lab(palette.skin)[0] - lightness) < Math.abs(lab(LIP_PALETTES[group].skin)[0] - lightness)) group = i;
  });
  const own = LIP_PALETTES[group].lips.find((lips) => lipsVisible(lips, skin));
  if (own !== undefined) return own;
  const near = [group - 1, group, group + 1].filter((i) => i >= 0 && i < LIP_PALETTES.length).flatMap((i) => LIP_PALETTES[i].lips);
  const score = (lips: number) => colorDistance(lips, skin) + Math.abs(lab(lips)[0] - lab(skin)[0]);
  const best = near.reduce((top, lips) => (score(lips) > score(top) ? lips : top));
  if (lipsVisible(best, skin)) return best;
  // Кожа между группами, и все губы рядом той же светлоты: уводим губы по светлоте от кожи —
  // темнее на светлой коже, к светлому розовому на тёмной.
  const toward = lab(skin)[0] > 50 ? 0x3a1a22 : 0xc88a94;
  for (let k = 0.1; k <= 1; k += 0.1) {
    const lips = mix(best, toward, k);
    if (lipsVisible(lips, skin)) return lips;
  }
  return toward;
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
