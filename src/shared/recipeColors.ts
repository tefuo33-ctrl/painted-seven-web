// Цвет рамки и значка каждого рецепта (комбинации в руке): у разных комбинаций — разные цвета,
// и все они отличаются от обычной золотой каймы карты. Общий для 3D-руки и интерфейса.

import type { RecipeId } from '../engine';

export const RECIPE_COLOR: Record<RecipeId, string> = {
  RECIPE_COURT: '#c08cff', // «Двор» — фиолетовый
  RECIPE_CROWN: '#ff5f7a', // «Корона» — малиновый
  RECIPE_LOW_STAIR: '#3fe3d2', // «Нижняя лесенка» — бирюзовый
  RECIPE_MID_STAIR: '#86f25e', // «Средняя лесенка» — зелёный
  RECIPE_HIGH_STAIR: '#5fb2ff', // «Верхняя лесенка» — голубой
  RECIPE_FOUR_KIND: '#ff9b3d', // «Каре» — оранжевый
};
