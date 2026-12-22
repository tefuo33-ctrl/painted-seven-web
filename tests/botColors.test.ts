import { describe, expect, it } from 'vitest';
import {
  BOT_DARK_SKIN_SHARE,
  BOT_SKIN_DARK,
  BOT_SKIN_LIGHT,
  GIRL_MODEL,
  LOOKS,
  botTable,
  MALE_MODEL,
  botColors,
  botSkin,
  lookOf,
  lookSkin,
  sanitizeSkin,
} from '../src/shared/skin';

/** Предсказуемый генератор, чтобы тест не мигал. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const light = new Set(BOT_SKIN_LIGHT.map(([c]) => c));
const dark = new Set(BOT_SKIN_DARK.map(([c]) => c));
const channels = (c: number) => [(c >> 16) & 255, (c >> 8) & 255, c & 255];

describe('Цвета ботов', () => {
  it('1000 ботов: кожа только естественная, темнее обычной — около 20 %', () => {
    const random = seeded(7);
    let darkCount = 0;
    for (let i = 0; i < 1000; i++) {
      // Модели, у которых кожа перекрашивается (у остальных цвета свои, менять нечего).
      const color = botColors(i % 2 ? MALE_MODEL : GIRL_MODEL, random).skin;
      expect(light.has(color) || dark.has(color)).toBe(true);
      if (dark.has(color)) darkCount++;
      // Кожа: красный ≥ зелёного ≥ синего — не зелёная, не синяя, не фиолетовая.
      const [r, g, b] = channels(color);
      expect(r >= g && g >= b).toBe(true);
    }
    expect(Math.abs(darkCount / 1000 - BOT_DARK_SKIN_SHARE)).toBeLessThan(0.04);
  });

  it('волосы и одежда не кислотные; у каждой модели — только её цвета', () => {
    const random = seeded(11);
    for (const { model } of LOOKS) {
      for (let i = 0; i < 200; i++) {
        const colors = botColors(model, random);
        expect(Object.keys(colors).sort()).toEqual([...lookOf(model).keys].sort());
        for (const [key, color] of Object.entries(colors)) {
          const [r, g, b] = channels(color);
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          // Насыщенность (HSV) у всех цветов бота умеренная — никаких неонов.
          if (max > 0) expect((max - min) / max, `${model} ${key} #${color.toString(16)}`).toBeLessThan(0.76);
        }
        if (model === MALE_MODEL) {
          // Рубашка светлее костюма.
          const lum = (c: number) => channels(c).reduce((sum, v) => sum + v, 0);
          expect(lum(colors.shirt)).toBeGreaterThanOrEqual(lum(colors.suit) - 40);
        }
      }
    }
  });

  it('за столом три разных бота, и ботом бывает любой персонаж', () => {
    const random = seeded(5);
    const seen = new Set<string | undefined>();
    for (let i = 0; i < 50; i++) {
      const models = botTable(3, random).map((skin) => skin.model);
      expect(new Set(models).size).toBe(3);
      models.forEach((model) => seen.add(model));
    }
    expect(seen).toEqual(new Set(LOOKS.map((look) => look.model)));
    for (const model of ['man_01', 'man_02', 'man_03', 'man_04', 'man_05']) {
      expect(sanitizeSkin(lookSkin(model))).toMatchObject({ model, character: model, gender: 'male' });
    }
    expect(sanitizeSkin(lookSkin('woman_01'))).toMatchObject({ model: 'woman_01', character: 'woman_01', gender: 'female' });
    expect(sanitizeSkin(lookSkin('woman_02'))).toMatchObject({ model: 'woman_02', character: 'woman_02', gender: 'female' });
  });

  it('боты бывают и мужчинами, и девушками', () => {
    const random = seeded(3);
    const models = new Set(Array.from({ length: 100 }, () => botSkin(random).model));
    expect(models).toEqual(new Set(LOOKS.map((look) => look.model)));
  });

  it('игрок по-прежнему может выбрать любой цвет (зелёная кожа, синие волосы)', () => {
    const skin = sanitizeSkin({ model: MALE_MODEL, colors: { skin: 0x00ff00, hair: 0x0000ff, suit: 0xff00ff } });
    expect(skin.colors).toEqual({ skin: 0x00ff00, hair: 0x0000ff, suit: 0xff00ff });
  });
});

describe('Цвет губ по коже', () => {
  it('на любой коже шкалы и ботов губы заметно отличаются от кожи', async () => {
    const { BOT_SKIN_LIGHT, BOT_SKIN_DARK, lipColorFor, lipsVisible, skinAt } = await import('../src/shared/skin');
    const skins = [...BOT_SKIN_LIGHT, ...BOT_SKIN_DARK].map(([c]) => c);
    for (let i = 0; i <= 100; i++) skins.push(skinAt(i / 100));
    for (const skin of skins) {
      const lips = lipColorFor(skin);
      expect(lipsVisible(lips, skin), `кожа #${skin.toString(16)} губы #${lips.toString(16)}`).toBe(true);
      expect(lipColorFor(skin)).toBe(lips); // всегда одинаково
    }
  });
});
