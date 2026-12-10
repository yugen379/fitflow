// Protein, carbs and fat for a meal the user only named and gave calories for
// (owner, 2026-12-10). Pure: the caller supplies the food it matched, if any.

/** The most one logged meal may hold. A whole family platter fits; a typo does not. */
export const MAX_MEAL_KCAL = 5000;

export interface Macros { protein: number; carbs: number; fats: number }

// A balanced plate, by share of energy, when the name matches no known food.
const DEFAULT_SPLIT = { protein: 0.25, carbs: 0.45, fats: 0.3 } as const;

/**
 * Split `kcal` into grams using the energy shares of `like` (a known food's
 * macros, any serving size), or a balanced plate when there is none.
 * Protein and carbs are 4 kcal/g, fat 9 kcal/g, so the grams add back up to
 * the calories the user typed.
 */
export const macrosFor = (kcal: number, like?: Macros | null): Macros => {
  if (!Number.isFinite(kcal) || kcal <= 0) return { protein: 0, carbs: 0, fats: 0 };
  let split: { protein: number; carbs: number; fats: number } = DEFAULT_SPLIT;
  if (like) {
    const p = Math.max(0, like.protein) * 4;
    const c = Math.max(0, like.carbs) * 4;
    const f = Math.max(0, like.fats) * 9;
    const total = p + c + f;
    if (total > 0) split = { protein: p / total, carbs: c / total, fats: f / total };
  }
  return {
    protein: Math.round((kcal * split.protein) / 4),
    carbs: Math.round((kcal * split.carbs) / 4),
    fats: Math.round((kcal * split.fats) / 9),
  };
};
