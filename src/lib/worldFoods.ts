// World reference table: ~7,000 foods per 100 g from official national
// food-composition tables (UK CoFID, Australia AFCD, Korea KFCDb, ...), built
// by scripts/build-world-foods.py. It is a separate chunk loaded on first use,
// so it never weighs on app start. The meal pipeline asks it after the hand +
// USDA tables and before the online USDA search, so it also works offline.

import { buildFoodIndex, type FoodIndex, type IndexedFood } from '../services/foodSearchIndex';
import { lookupPer100Index, type Found } from './mealMath';

/** [name, kcal, protein, carbs, fats, source country] per 100 g. */
export type WorldRow = [string, number, number, number, number, string];

export const worldRowsToFoods = (rows: WorldRow[]): IndexedFood[] =>
  rows.map(([name, calories, protein, carbs, fats]) => ({ name, calories, protein, carbs, fats }));

let indexPromise: Promise<FoodIndex | null> | null = null;

export const getWorldIndex = (): Promise<FoodIndex | null> => {
  if (!indexPromise) {
    indexPromise = import('../data/worldFoods.json')
      .then((m) => buildFoodIndex(worldRowsToFoods((m.default ?? m) as unknown as WorldRow[])))
      .catch(() => { indexPromise = null; return null; });
  }
  return indexPromise;
};

export const lookupWorld = async (name: string): Promise<Found | null> => {
  const index = await getWorldIndex();
  return index ? lookupPer100Index(name, index) : null;
};
