// Meal pipeline math: pure, deterministic, no network (`npm run proof:mealmath`).
//
// The AI only says WHAT is on the plate and HOW MUCH (grams) and how sure it is.
// Every calorie and macro number is computed here, from per-100 g reference
// values: (grams / 100) * value_per_100g, then summed. The model never does
// arithmetic, so the same plate always gives the same total and the user can
// see and change every number that went into it.

import { buildFoodIndex, searchFoodIndex, type FoodIndex, type IndexedFood } from '../services/foodSearchIndex';
import { INGREDIENTS_100G } from '../data/ingredients100g';

export interface Per100 { kcal: number; protein: number; carbs: number; fats: number }
export interface Macros { calories: number; protein: number; carbs: number; fats: number }

export type CookMethod = 'raw' | 'boiled' | 'grilled' | 'fried' | 'stir_fried' | 'saucy';
const METHODS: CookMethod[] = ['raw', 'boiled', 'grilled', 'fried', 'stir_fried', 'saucy'];

export interface DecomposedItem {
  name: string;
  grams: number;
  /** 0..1 */
  confidence: number;
  method: CookMethod;
  /** The model's generic reference density. Used ONLY when no database has the food. */
  per100Hint: Per100 | null;
}

export interface Decomposition { items: DecomposedItem[]; obscured: boolean }

export type LineSource = 'table' | 'bundled' | 'usda' | 'ai_density' | 'serving' | 'none';

/**
 * One row of the review list. Grams-based rows compute from `per100`; rows
 * that came from a per-serving source (a named dish, the old parser, the shared
 * catalog) have no grams and scale `base` by `servings`.
 */
export interface ReviewLine {
  name: string;
  grams: number | null;
  per100: Per100 | null;
  base: Macros | null;
  servings: number;
  source: LineSource;
  confidence: number;
  method: CookMethod;
  /** The matched reference already includes frying fat (fried chicken, roti canai). */
  oilIncluded: boolean;
}

// --- Numbers ----------------------------------------------------------------

const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : NaN;
};
const round1 = (n: number) => Math.round(n * 10) / 10;
export const MAX_ITEM_GRAMS = 2000;
export const clampGrams = (g: unknown): number => {
  const n = num(g);
  if (!(n > 0)) return 0;
  return Math.min(MAX_ITEM_GRAMS, Math.round(n));
};

/** A sane per-100 g record, or null. Energy density cannot exceed pure fat (~900). */
export const sanePer100 = (raw: any): Per100 | null => {
  if (!raw || typeof raw !== 'object') return null;
  const kcal = num(raw.kcal ?? raw.kcal_per_100g ?? raw.calories);
  if (!(kcal > 0) || kcal > 900) return null;
  const m = (v: unknown) => { const n = num(v); return n >= 0 && n <= 100 ? n : 0; };
  return { kcal, protein: m(raw.protein), carbs: m(raw.carbs), fats: m(raw.fats ?? raw.fat) };
};

/** THE calorie formula: (grams / 100) * value_per_100g. */
export const macrosForGrams = (grams: number, p: Per100): Macros => {
  const k = Math.max(0, grams) / 100;
  return {
    calories: Math.round(k * p.kcal),
    protein: round1(k * p.protein),
    carbs: round1(k * p.carbs),
    fats: round1(k * p.fats),
  };
};

const ZERO: Macros = { calories: 0, protein: 0, carbs: 0, fats: 0 };

export const lineMacros = (l: ReviewLine): Macros => {
  if (l.per100 && l.grams != null) return macrosForGrams(l.grams, l.per100);
  if (l.base) {
    const s = Math.max(0, l.servings);
    return {
      calories: Math.round(l.base.calories * s),
      protein: round1(l.base.protein * s),
      carbs: round1(l.base.carbs * s),
      fats: round1(l.base.fats * s),
    };
  }
  return ZERO;
};

/** Sum AFTER each line was computed from its own lookup. */
export const sumMacros = (list: Macros[]): Macros => {
  const t = list.reduce((a, m) => ({
    calories: a.calories + m.calories,
    protein: a.protein + m.protein,
    carbs: a.carbs + m.carbs,
    fats: a.fats + m.fats,
  }), { ...ZERO });
  return { calories: t.calories, protein: round1(t.protein), carbs: round1(t.carbs), fats: round1(t.fats) };
};

export const totalsOf = (lines: ReviewLine[]): Macros => sumMacros(lines.map(lineMacros));

// --- Sanitising the model's answer ------------------------------------------

const cleanName = (v: unknown): string => {
  if (typeof v !== 'string') return '';
  return v.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
};

/** 0..1 from 0..1, 0..100, or "high/medium/low". Missing means "not sure". */
export const toConfidence = (v: unknown): number => {
  if (typeof v === 'string') {
    const s = v.toLowerCase();
    if (s.startsWith('high')) return 0.9;
    if (s.startsWith('med')) return 0.6;
    if (s.startsWith('low')) return 0.3;
  }
  let n = num(v);
  if (!Number.isFinite(n)) return 0.5;
  if (n > 1) n = n / 100;
  return Math.min(1, Math.max(0, n));
};

const toMethod = (v: unknown): CookMethod => {
  const s = typeof v === 'string' ? v.toLowerCase().replace(/[\s-]+/g, '_') : '';
  if ((METHODS as string[]).includes(s)) return s as CookMethod;
  if (/deep|fry|fried|goreng/.test(s)) return s.includes('stir') ? 'stir_fried' : 'fried';
  if (/sauce|curry|gravy|stew/.test(s)) return 'saucy';
  return 'raw';
};

const NOT_FOOD = /^(plate|bowl|cup|glass|table|spoon|fork|chopsticks|napkin|tray|unknown|food|meal)$/i;

/**
 * Whatever the model returned (array, object, junk) -> a valid Decomposition.
 * Cooking oil listed as an item is dropped: oil has its own selector.
 */
export const sanitizeDecomposition = (raw: any): Decomposition => {
  const arr: any[] = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
  const items: DecomposedItem[] = [];
  for (const r of arr.slice(0, 15)) {
    const name = cleanName(r?.ingredient_name ?? r?.name);
    if (!name || NOT_FOOD.test(name)) continue;
    if (/^(cooking |vegetable |palm |olive )?oil$/i.test(name)) continue;
    const grams = clampGrams(r?.estimated_grams ?? r?.grams);
    if (!grams) continue;
    items.push({
      name,
      grams,
      confidence: toConfidence(r?.confidence),
      method: toMethod(r?.method),
      per100Hint: sanePer100(r?.per_100g ?? r?.per100g),
    });
  }
  return { items, obscured: raw?.obscured === true };
};

// --- Lookup -----------------------------------------------------------------

let tableIndex: FoodIndex | null = null;
const getTableIndex = (): FoodIndex => {
  if (!tableIndex) tableIndex = buildFoodIndex(INGREDIENTS_100G as IndexedFood[]);
  return tableIndex;
};

// Words that describe preparation or cut, not which food it is. Dropped when
// the full name finds nothing ("grilled boneless chicken thigh" -> chicken thigh).
// "fried" is NOT here: fried chicken is a different food from chicken.
const PREP = /\b(grilled|roasted|baked|steamed|boiled|poached|sliced|diced|chopped|shredded|boneless|skinless|fresh|plain|cooked|homemade|small|medium|large|piece|pieces|of|portion)\b/g;

// Words that only describe a food (how it is cooked, served or sized). Only
// these may be dropped to reach a shorter name; see nameVariants.
const DESCRIBING = /^(extra|very|super|spicy|hot|mild|cold|iced|warm|sweet|sweetened|unsweetened|sour|salty|savory|savoury|crispy|crunchy|creamy|soft|thick|thin|big|mini|jumbo|regular|lean|light|lite|organic|frozen|raw|leftover|whole|half|tasty|classic|original|special|double|triple|single|grilled|roasted|roast|baked|steamed|boiled|poached|sliced|diced|chopped|shredded|minced|ground|boneless|skinless|fresh|plain|cooked|homemade|small|medium|large|fried|deep-fried|deep|pan|stir|stir-fried|smoked|toasted|mashed|scrambled|braised|stewed|sauteed|blanched|marinated|seasoned|dried|canned|chilled|my|some|piece|pieces|portion|of)$/;

const toPer100 = (f: { calories: number; protein: number; carbs: number; fats: number }): Per100 =>
  ({ kcal: f.calories, protein: f.protein, carbs: f.carbs, fats: f.fats });

/**
 * Loose: all query words matched (search adds 20 only then) and at least one
 * exactly. Exact: the query IS a name or alias (search adds 90+ only then) —
 * required for the shortened fallbacks, so "chili sauce" can never become
 * "Soy sauce" just by sharing the word "sauce".
 */
const strongHit = (index: FoodIndex, q: string, exact: boolean): IndexedFood | null => {
  const words = q.trim().split(/\s+/).filter(Boolean).length;
  const top = searchFoodIndex(index, q, 1)[0];
  if (!top) return null;
  const floor = exact ? 90 + 20 + 10 * words - 3 : 20 + 4 * words + 6;
  return top.score >= floor ? top.food : null;
};

/**
 * Candidate phrasings, most specific first. The name as given and the name
 * without prep words match loosely; the shortened tails must match exactly.
 */
export const nameVariants = (name: string): { q: string; exact: boolean }[] => {
  const base = name.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim();
  const noPrep = base.replace(PREP, ' ').replace(/\s+/g, ' ').trim();
  const words = noPrep.split(' ').filter(Boolean);
  const out: { q: string; exact: boolean }[] = [{ q: base, exact: false }, { q: noPrep, exact: false }];
  // A tail is only tried when every word it drops is a describing word, not a
  // food: "spicy curry gravy" may become "curry gravy", but "chicken curry"
  // must never become "curry" (gravy alone) by dropping the chicken.
  // A word must also be a KNOWN describing word: an unknown word is not proof
  // it describes. Malay names put the food first, so dropping unknown words
  // turned "ice kacang" into peanuts, "ayam goreng dengan badam" into almonds
  // and "daging masak kurma" into dates (checked against the KKM list).
  const droppable = (dropped: string[]) => dropped.every((w) => DESCRIBING.test(w) && !strongHit(getTableIndex(), w, true));
  if (words.length > 2 && droppable(words.slice(0, -2))) out.push({ q: words.slice(-2).join(' '), exact: true });
  if (words.length > 1 && droppable(words.slice(0, -1))) out.push({ q: words[words.length - 1], exact: true });
  const seen = new Set<string>();
  return out.filter((v) => v.q.length >= 2 && !seen.has(v.q) && !!seen.add(v.q));
};

export interface Found { per100: Per100; matched: string; source: LineSource }

const fromTable = (q: string, exact: boolean): Found | null => {
  const hit = strongHit(getTableIndex(), q, exact);
  return hit ? { per100: toPer100(hit), matched: hit.name, source: 'table' } : null;
};

/** Grams in a serving text: "100g cooked", "(325ml can)", "170 g cup". */
export const servingGrams = (text: string | undefined): number | null => {
  const m = /(\d+(?:\.\d+)?)\s*(g|gm|gram|grams|ml)\b/i.exec(text || '');
  if (!m) return null;
  const g = Number(m[1]);
  return g > 0 && g <= 2000 ? g : null;
};

/** A bundled per-serving food becomes per-100 g only when its serving states grams. */
export const per100FromServingFood = (food: IndexedFood): Per100 | null => {
  const g = servingGrams(food.serving) ?? servingGrams(food.name);
  if (!g || !(food.calories > 0)) return null;
  const k = 100 / g;
  return sanePer100({ kcal: food.calories * k, protein: food.protein * k, carbs: food.carbs * k, fats: food.fats * k });
};

const fromBundled = (index: FoodIndex | null, q: string, exact: boolean): Found | null => {
  if (!index) return null;
  const hit = strongHit(index, q, exact);
  const p = hit ? per100FromServingFood(hit) : null;
  return p && hit ? { per100: p, matched: hit.name, source: 'bundled' } : null;
};

/**
 * Offline lookup, most specific phrasing first; for each phrasing the
 * reference table, then the bundled list. The first two phrasings (as given,
 * and without prep words) match loosely; shorter fallbacks must match a name
 * or alias exactly. USDA and the model's own density are the caller's later
 * steps (network / last resort).
 */
/**
 * Plated dishes that are really "rice + a protein", where the nearest table row
 * is a different cuisine's dish: "chicken rice" fuzzy-matched Latin "Arroz con
 * pollo" (and without that row, "Chicken curry with rice"). A Malaysian user
 * typing it must never see either. These names never match a table row; the
 * local split turns them into their parts from verified table rows instead,
 * each one a row the user sees and can edit.
 */
const LOCAL_DISHES: { re: RegExp; parts: [string, number][] }[] = [
  {
    re: /^(?:(?:hainanese|hainan|roast(?:ed)?|steamed|white|poached)\s+)*chicken\s+rice$|^nasi\s+ayam(?:\s+(?:hainan|panggang|rebus|kukus|stim))?$/,
    // Skin-on thigh: chicken rice is served with skin, so the fat is in the row.
    parts: [['white rice', 200], ['chicken thigh', 100]],
  },
];
const localDish = (name: string) => {
  const n = String(name || '').toLowerCase().replace(/[^\p{L}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  return LOCAL_DISHES.find((d) => d.re.test(n)) ?? null;
};

export const lookupOffline = (name: string, bundled: FoodIndex | null = null): Found | null => {
  if (localDish(name)) return null;
  for (const { q, exact } of nameVariants(name)) {
    const hit = fromTable(q, exact) || fromBundled(bundled, q, exact);
    if (hit) return hit;
  }
  return null;
};

/**
 * Same phrasing rules as lookupOffline, against any other per-100 g index
 * (the lazily loaded world table). A local split dish never matches here either.
 */
// A condiment row answers only when the user named a condiment: "bulgogi" is
// the beef dish, never "Sauce, Bulgogi sauce" (which scored higher because the
// word appears twice in it).
const CONDIMENT = /\b(sauce|paste|dressing|seasoning|marinade|gravy|syrup|stock|powder|essence|extract)\b/i;

// A dry mix, powder or concentrate is 4-7x the calories of the drink or soup
// made from it: "vegetable soup" must never answer "Soup, vegetable, instant
// dry mix" unless the user named the dry form.
const UNPREPARED = /\b(dry mix|powder|powdered|concentrate|dehydrated|preserved with sugar)\b/i;
const stem = (w: string) => w.replace(/(es|s)$/, '');
/**
 * The row must name what the user typed, outside its brackets: "red apple"
 * must not answer "Shortbread cookie with fruit (apple, red berries)". A
 * prefix counts ("japchae" -> "Japchaebap"), and any part of a "Category,
 * kind" name does ("vegemite" -> "Spread, yeast, vegemite").
 */
const namesQuery = (rowName: string, q: string): boolean => {
  const rowWords = rowName.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
  return q.split(/\s+/).filter((w) => w.length >= 3).some((w) => rowWords.some((r) => r.startsWith(stem(w))));
};

export const lookupPer100Index = (name: string, index: FoodIndex): Found | null => {
  if (localDish(name)) return null;
  const wantsCondiment = CONDIMENT.test(name);
  const wantsUnprepared = UNPREPARED.test(name);
  for (const { q, exact } of nameVariants(name)) {
    const words = q.trim().split(/\s+/).filter(Boolean).length;
    const floor = exact ? 90 + 20 + 10 * words - 3 : 20 + 4 * words + 6;
    const hit = searchFoodIndex(index, q, 8)
      .find((h) => h.score >= floor && (wantsCondiment || !CONDIMENT.test(h.food.name))
        && (wantsUnprepared || !UNPREPARED.test(h.food.name)) && namesQuery(h.food.name, q))?.food;
    if (hit) return { per100: toPer100(hit), matched: hit.name, source: 'table' };
  }
  return null;
};

/**
 * Grams in ONE item of a named restaurant-chain food ("big mac" -> 219), from
 * the USDA portion stored on the table row, or null when the name is not a
 * chain item (a generic "burger" has no fixed size, so it gets no number).
 */
export const chainServingGrams = (name: string): number | null => {
  const hit = lookupOffline(name);
  if (!hit) return null;
  const row = INGREDIENTS_100G.find((r) => r.name === hit.matched);
  const g = row?.servingG;
  return typeof g === 'number' && g > 0 && g <= MAX_ITEM_GRAMS ? g : null;
};

// References that already contain their frying or cooking fat; adding the
// oil selector's grams on top would count the fat twice.
const OIL_INCLUDED = /fried|goreng|fries|roti canai|prata|paratha|chapati|naan|rendang|sambal|curry|laksa|omelette|scrambled|instant|peanut sauce|coconut rice|nasi lemak|mayonnaise|oil|butter|ghee|margarine|cookies|chocolate|crackers|nugget|tempura|katsu|schnitzel|battered|breaded|crispy|fritter|pakora|samosa|spring roll|doughnut|donut|churros/i;
export const includesOil = (name: string): boolean => OIL_INCLUDED.test(name);

/** A review line from a decomposed item and whatever lookup found. */
export const makeLine = (item: DecomposedItem, found: Found | null): ReviewLine => {
  const per100 = found?.per100 ?? item.per100Hint ?? null;
  const source: LineSource = found ? found.source : item.per100Hint ? 'ai_density' : 'none';
  return {
    name: item.name,
    grams: item.grams,
    per100,
    base: null,
    servings: 1,
    source,
    confidence: item.confidence,
    method: item.method,
    // A density the model priced itself is for the dish as prepared, fat included.
    oilIncluded: source === 'ai_density' || includesOil(item.name) || includesOil(found?.matched || ''),
  };
};

/** A row from a per-serving source (named dish, old parser, catalog, photo fallback). */
export const servingLine = (m: { name: string } & Macros, confidence = 0.8): ReviewLine => ({
  name: m.name,
  grams: null,
  per100: null,
  base: { calories: Math.max(0, Math.round(m.calories)), protein: Math.max(0, m.protein), carbs: Math.max(0, m.carbs), fats: Math.max(0, m.fats) },
  servings: 1,
  source: 'serving',
  confidence,
  method: 'raw',
  oilIncluded: includesOil(m.name),
});

// --- Stage 2: cooking fat ---------------------------------------------------

export type OilLevel = 'none' | 'light' | 'heavy';
export const OIL_PER_100: Per100 = { kcal: 884, protein: 0, carbs: 0, fats: 100 };
/** Oil as a share of the cooked food it went into. light ~ 1 tsp per 200 g, heavy ~ 1 tbsp. */
export const OIL_SHARE: Record<OilLevel, number> = { none: 0, light: 0.025, heavy: 0.075 };
const OIL_MIN_G: Record<OilLevel, number> = { none: 0, light: 3, heavy: 8 };
export const OIL_MAX_G = 60;
const OILY: CookMethod[] = ['fried', 'stir_fried', 'saucy'];

/** Grams of cooked food that oil could have gone into (references with fat built in are excluded). */
export const oilBaseGrams = (lines: ReviewLine[]): number =>
  lines.reduce((a, l) => a + (OILY.includes(l.method) && !l.oilIncluded && l.grams ? l.grams : 0), 0);

export const oilGrams = (level: OilLevel, baseGrams: number): number => {
  if (level === 'none' || !(baseGrams > 0)) return 0;
  return Math.min(OIL_MAX_G, Math.max(OIL_MIN_G[level], Math.round(baseGrams * OIL_SHARE[level])));
};

export const oilMacros = (level: OilLevel, baseGrams: number): Macros =>
  macrosForGrams(oilGrams(level, baseGrams), OIL_PER_100);

/** Offer the selector only when something was cooked in fat we have not counted. */
export const needsOilChoice = (lines: ReviewLine[]): boolean => oilBaseGrams(lines) > 0;

/**
 * Pre-selected level: a real portion (>= 100 g) of fried food -> heavy;
 * anything else fried, stir-fried or saucy -> light. (A 50 g fried egg is a
 * teaspoon of oil, not a tablespoon.)
 */
export const suggestedOil = (lines: ReviewLine[]): OilLevel => {
  const live = lines.filter((l) => !l.oilIncluded && l.grams);
  const friedG = live.reduce((a, l) => a + (l.method === 'fried' ? l.grams || 0 : 0), 0);
  if (friedG >= 100) return 'heavy';
  if (friedG > 0) return 'light';
  if (live.some((l) => l.method === 'stir_fried' || l.method === 'saucy')) return 'light';
  return 'none';
};

export const mealTotals = (lines: ReviewLine[], oil: OilLevel): Macros =>
  sumMacros([...lines.map(lineMacros), oilMacros(oil, oilBaseGrams(lines))]);

// --- Stage 3: low confidence -> ask for a hint --------------------------------

export const LOW_MEAL_CONFIDENCE = 0.5;
export const LOW_ITEM_CONFIDENCE = 0.35;

/** Grams-weighted confidence of the plate (a sure 300 g of rice outweighs an unsure garnish). */
export const mealConfidence = (lines: ReviewLine[]): number => {
  let w = 0, s = 0;
  for (const l of lines) { const g = l.grams ?? 100; w += g; s += g * l.confidence; }
  return w ? s / w : 0;
};

/**
 * Ask for a 2-4 word hint once per meal, and only when it would help: the model
 * said things are hidden, found nothing, or is unsure about the plate or about a
 * real part of it.
 */
export const needsHint = (lines: ReviewLine[], obscured: boolean, hintUsed: boolean): boolean => {
  if (hintUsed) return false;
  if (obscured || lines.length === 0) return true;
  if (mealConfidence(lines) < LOW_MEAL_CONFIDENCE) return true;
  return lines.some((l) => l.confidence < LOW_ITEM_CONFIDENCE && (l.grams ?? 0) >= 50);
};

/**
 * Words that describe a meal without naming any food. A description made only
 * of these ("a plate of leftovers", "my usual lunch") gives the model nothing to
 * itemise, and on the phone it invented a confident nasi lemak plate instead of
 * flagging it, so the app decides this itself rather than trusting the model.
 */
const VAGUE_WORDS = new Set((
  'a an the of some my our this that same usual usually again just ate eat had have having '
  + 'i we me plate plates bowl bowls box boxes pack packet portion portions serving servings '
  + 'leftover leftovers food foods meal meals stuff thing things something anything whatever '
  + 'breakfast brunch lunch dinner supper snack snacks tea dessert '
  + 'little bit lot lots few small big large medium full half whole '
  + 'home homemade cooked made random mixed misc yesterday today last night earlier '
  + 'takeaway takeout delivery restaurant stall canteen cafeteria office party buffet and with from at for').split(' '));

export const isVagueMeal = (text: string): boolean => {
  const words = text.toLowerCase().replace(/[^\p{L}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  return words.length > 0 && words.every((w) => VAGUE_WORDS.has(w));
};

/** Trim a hint to at most 6 words / 60 chars; empty -> null. */
export const cleanHint = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const words = v.replace(/[^\p{L}\p{N}\s'-]/gu, ' ').split(/\s+/).filter(Boolean).slice(0, 6);
  const s = words.join(' ').slice(0, 60).trim();
  return s ? s : null;
};

/** What gets written to the diary for one line. */
export const diaryName = (l: ReviewLine): string =>
  l.grams != null ? `${l.name} (${l.grams} g)` : l.servings !== 1 ? `${l.name} ×${l.servings}` : l.name;

/**
 * Choose the USDA hit for one ingredient. The main word must appear as a whole
 * word, plural allowed ("peas" never matches "chickpeas"; "pomegranate" does
 * match "Pomegranates, raw"). Among those, a plain food beats a processed one
 * (juice, drink, yogurt...) unless the ingredient itself names that form:
 * the phone logged a pomegranate as bottled juice before this.
 */
const PROCESSED = ['juice', 'beverage', 'beverages', 'drink', 'yogurt', 'sauce', 'syrup', 'candy', 'candies', 'cereal', 'bar', 'babyfood', 'soup', 'flavored', 'dressing', 'powder'];

export const pickUsdaHit = <T extends { name: string; calories: number }>(ingredient: string, hits: T[]): T | null => {
  const words = (s: string) => s.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
  const want = words(ingredient);
  const key = [...want].reverse().find((w) => w.length > 2) || want[want.length - 1];
  if (!key) return null;
  const forms = new Set([key, `${key}s`, `${key}es`, key.replace(/(es|s)$/, '')]);
  const named = new Set(want);
  const ok = hits.filter((h) => h.calories > 0 && words(h.name).some((w) => forms.has(w)));
  const plain = ok.find((h) => !words(h.name).some((w) => PROCESSED.includes(w) && !named.has(w)));
  return plain || ok[0] || null;
};

/**
 * Key for the repeat-meal cache: the description with case, punctuation and
 * spacing ignored ("Nasi lemak!" = "nasi  lemak"), plus the hint if any.
 * '' for text too short to be a meal.
 */
export const mealCacheKey = (text: string, hint?: string): string => {
  const norm = (v: string) => String(v || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const t = norm(text);
  if (t.length < 2) return '';
  const h = hint ? norm(hint) : '';
  return h ? `${t} || ${h}` : t;
};

// ---- When the AI is unavailable: split the meal locally ----------------------
// The AI can be out of quota or down. The meal must still come out itemised,
// and nothing the user typed may silently disappear (the phone once logged
// "quinoa with black beans and grilled salmon" without the quinoa). So the
// description is split here, amounts are read where given ("200g", "2 eggs"),
// otherwise a typical portion is used, and every part becomes a row: matched
// parts get kcal from the table, unmatched ones ask the user.

/** Typical single portion as eaten, in grams, by what the food is. */
export const typicalPortionG = (name: string): number => {
  const n = ` ${name.toLowerCase()} `;
  const has = (re: RegExp) => re.test(n);
  if (has(/\b(oil|butter|ghee|sambal|sauce|ketchup|mayo|mayonnaise|dressing|sugar|honey|jam|chutney|gravy|dip)\b/)) return 20;
  if (has(/\b(nuts?|peanuts?|almonds?|cashews?|seeds?|anchovies|ikan bilis|cheese|raisins?)\b/)) return 30;
  if (has(/\b(egg|eggs)\b/)) return 50;
  if (has(/\b(bread|toast|roti|chapati|naan|tortilla|pita|bun|bagel|croissant|paratha|wrap)\b/)) return 70;
  if (has(/\b(tea|coffee|latte|milk|juice|soda|cola|drink|smoothie|shake|beer|wine|water|teh|kopi|milo|soup)\b/)) return 250;
  if (has(/\b(rice|nasi|noodles?|mee|pasta|spaghetti|quinoa|couscous|oats|oatmeal|porridge|bulgur|congee|bihun|kuey teow)\b/)) return 180;
  if (has(/\b(beans?|lentils?|dal|dhal|chickpeas?|edamame)\b/)) return 150;
  if (has(/\b(chicken|beef|pork|lamb|mutton|fish|salmon|tuna|cod|prawns?|shrimp|squid|steak|tofu|tempeh|turkey|duck|sausages?|meat|ayam|daging|ikan)\b/)) return 120;
  if (has(/\b(apple|banana|orange|mango|papaya|pear|grapes|berries|melon|watermelon|pineapple|fruit|durian|guava)\b/)) return 120;
  if (has(/\b(salad|vegetables?|veg|veggies|broccoli|spinach|kangkung|cabbage|carrots?|bean sprouts?|taugeh|greens|cucumber|tomato(es)?|sayur)\b/)) return 80;
  return 100;
};

const NUMBER_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, half: 0.5, couple: 2 };
const UNIT_G: Record<string, number> = { kg: 1000, g: 1, gm: 1, gms: 1, gram: 1, grams: 1, ml: 1, l: 1000 };
const FILLER = /\b(a|an|the|some|of|my|plate|plates|bowl|bowls|cup|cups|glass|glasses|piece|pieces|slice|slices|serving|servings|portion|portions|small|medium|large|big|side|fresh|plain|homemade|i|had|ate|for|lunch|dinner|breakfast)\b/g;

/**
 * Split a typed meal into ingredient items without any AI. Every part that
 * has a name is kept (unknown foods included); grams come from an explicit
 * amount or a typical portion. Confidence is modest: portions are guesses.
 */
export const localDecompose = (text: string): DecomposedItem[] => {
  const parts = String(text || '').toLowerCase()
    .replace(/[()]/g, ' ')
    .split(/\s*(?:,|;|\+|&|\band\b|\bwith\b|\bplus\b|\bn\b)\s*/)
    .map((p) => p.trim()).filter(Boolean);
  const out: DecomposedItem[] = [];
  for (const part of parts.slice(0, 12)) {
    let grams: number | null = null;
    let count = 1;
    let rest = part;
    const unit = /(\d+(?:\.\d+)?)\s*(kg|gms?|grams?|g|ml|l)\b/.exec(rest);
    if (unit) { grams = Number(unit[1]) * (UNIT_G[unit[2]] ?? 1); rest = rest.replace(unit[0], ' '); }
    const num = /^(\d+(?:\.\d+)?|a|an|one|two|three|four|five|six|half|couple)\b/.exec(rest.trim());
    if (num && grams == null) { count = Number(num[1]) || NUMBER_WORDS[num[1]] || 1; rest = rest.trim().slice(num[0].length); }
    // "2 slices of bread", "1 tablespoon of peanut butter": the unit carries the weight, so
    // it must not be left in the name or multiplied by a whole serving.
    const un = /^\s*(slices?|tablespoons?|tbsp|teaspoons?|tsp)\s+(?:of\s+)?/.exec(rest);
    if (un && grams == null) {
      const food = rest.slice(un[0].length);
      const spoon = /^(tablespoons?|tbsp)$/.test(un[1]) ? 1 : /^(teaspoons?|tsp)$/.test(un[1]) ? 1 / 3 : 0;
      let unitG: number | null = null;
      if (spoon) unitG = spoon * (/\bpeanut butter\b/.test(food) ? 16 : /\b(oil|butter|ghee|margarine)\b/.test(food) ? 14 : /\b(honey|syrup|jam)\b/.test(food) ? 21 : 15);
      else if (/\b(bread|toast|loaf)\b/.test(food)) unitG = 35;
      else if (/\bcheese\b/.test(food) && !/\bpizza\b/.test(food)) unitG = 20;
      if (unitG != null) { grams = unitG * count; rest = food; }
    }
    const name = rest.replace(FILLER, ' ').replace(/[^\p{L}\s'-]/gu, ' ').replace(/\s+/g, ' ').trim();
    if (name.length < 2) continue;
    const dish = localDish(name);
    if (dish) {
      // "2 plates chicken rice" doubles every part; "400g chicken rice" scales them to 400 g.
      const total = dish.parts.reduce((t, [, g]) => t + g, 0);
      const scale = grams != null ? grams / total : count;
      for (const [part, g] of dish.parts) {
        out.push({ name: part, grams: clampGrams(g * scale), confidence: grams != null ? 0.7 : 0.55, method: 'boiled', per100Hint: null });
      }
      continue;
    }
    // "2 big macs": a chain item has a real weight per item; anything else a typical portion.
    const g = grams ?? (chainServingGrams(name) ?? typicalPortionG(name)) * count;
    const method: CookMethod = /\bfried\b|\bgoreng\b/.test(name) ? (/\bstir\b/.test(name) ? 'stir_fried' : 'fried')
      : /\bgrilled|bakar|roast/.test(name) ? 'grilled' : /\bboiled|steamed|rebus/.test(name) ? 'boiled'
        : /\bcurry|kari|gulai|sauce|masak/.test(name) ? 'saucy' : 'raw';
    out.push({ name, grams: clampGrams(g), confidence: grams != null ? 0.75 : 0.55, method, per100Hint: null });
  }
  return out;
};
