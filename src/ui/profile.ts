// Профиль игрока: имя и внешний вид персонажа. Хранится в браузере.

import { t } from '../i18n';
import { type Skin, DEFAULT_SKIN, LOOKS, lookSkin, sanitizeSkin } from '../shared/skin';

export interface Profile {
  name: string;
  skin: Skin;
  /** Цвета каждого персонажа (по модели), выбранные в гардеробе; пусто — цвета модели. */
  looks: Record<string, Record<string, number>>;
}

const PROFILE_KEY = 'painted-seven-profile-v1';

export function loadProfile(): Profile {
  try {
    const saved = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? 'null') as Partial<Profile> | null;
    return {
      name: typeof saved?.name === 'string' ? saved.name : '',
      ...withLook(sanitizeSkin({ ...DEFAULT_SKIN, ...(saved?.skin ?? {}) }).model, saved?.looks),
    };
  } catch {
    return { name: '', ...withLook(DEFAULT_SKIN.model, {}) };
  }
}

/** Внешность игрока: выбранный персонаж (мужчина или девушка) со своими цветами. Старые наряды не переносим. */
export function withLook(model: string | undefined, looks: unknown): { skin: Skin; looks: Profile['looks'] } {
  const clean: Profile['looks'] = {};
  for (const look of LOOKS) {
    const raw = (looks as Record<string, unknown> | undefined)?.[look.model];
    clean[look.model] = sanitizeSkin({ colors: raw }).colors ?? {};
  }
  const chosen = LOOKS.find((look) => look.model === model) ?? LOOKS[0];
  return { skin: lookSkin(chosen.model, clean[chosen.model]), looks: clean };
}

export function saveProfile(profile: Profile): void {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // хранилище недоступно — профиль просто не сохранится
  }
}

/** Имя для показа: если человек ничего не ввёл — «Вы». */
export function displayName(profile: Profile): string {
  return profile.name.trim() || t('common.you');
}
