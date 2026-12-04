// Food accuracy benchmark (text path): real model -> ingredients + grams -> app math (mealMath).
// NOT a gate: it calls the live model and needs GEMINI_API_KEY in .env.
// Run: npx tsx scripts/food-accuracy-bench.mjs
// Reference kcal are published/typical values (USDA FoodData Central, brand nutrition pages, Singapore
// HPB / Malaysian MyFCD for local dishes). They are approximations; mixed dishes vary a lot between sources.
import fs from 'node:fs';
try {
  for (const line of fs.readFileSync(new URL('../.env', import.meta.url), 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch { /* no .env */ }
const { analyzeMealText } = await import('../src/services/mealPipeline.ts');
const { mealTotals, suggestedOil } = await import('../src/lib/mealMath.ts');

// kind: 'simple' = one food, clear portion. 'mixed' = a prepared dish (reference is the loosest here).
const MEALS = [
  ['2 scrambled eggs cooked in a little butter', 200, 'simple'],
  ['one medium banana', 105, 'simple'],
  ['200 g grilled chicken breast, no skin', 330, 'simple'],
  ['1 cup of cooked white rice', 205, 'simple'],
  ['2 slices of wholemeal bread with 1 tablespoon of peanut butter', 255, 'simple'],
  ['1 cup of cooked oatmeal with 1 tablespoon of honey', 230, 'simple'],
  ['100 g baked salmon fillet', 206, 'simple'],
  ['1 medium baked potato with skin', 161, 'simple'],
  ['1 tablespoon of olive oil', 119, 'simple'],
  ['1 cup of whole milk', 149, 'simple'],
  ['one medium apple', 95, 'simple'],
  ['170 g plain non-fat Greek yogurt', 100, 'simple'],
  ['1 slice of cheese pizza, 14 inch', 285, 'mixed'],
  ['a McDonald\'s Big Mac', 563, 'mixed'],
  ['Hainanese chicken rice, one plate', 607, 'mixed'],
  ['one roti canai', 300, 'mixed'],
  ['one plain dosa', 130, 'mixed'],
  ['1.5 cups of spaghetti with meat sauce', 495, 'mixed'],
  ['nasi lemak with fried chicken, sambal, anchovies, peanuts and a fried egg', 800, 'mixed'],
  ['char kuey teow, one plate', 740, 'mixed'],
  // Added 2026-12-04 with firm published values (brand pages, USDA), so the mixed-dish set is not only hawker dishes.
  ["a McDonald's cheeseburger", 300, 'mixed'],
  ['6 piece Chicken McNuggets', 250, 'mixed'],
  ["a medium McDonald's French fries", 320, 'mixed'],
  ['1 slice of pepperoni pizza, 14 inch', 313, 'mixed'],
  ['a grande Starbucks caffe latte with 2% milk', 190, 'mixed'],
  ['a plain bagel with 2 tablespoons of cream cheese', 370, 'mixed'],
];

const rows = [];
for (const [text, ref, kind] of MEALS) {
  let got = null, note = '';
  try {
    const a = await analyzeMealText(text);
    if (a.lines.length) got = mealTotals(a.lines, suggestedOil(a.lines)).calories;
    else note = 'no items';
  } catch (e) { note = String(e?.message || e).slice(0, 60); }
  const err = got == null ? null : (got - ref) / ref;
  rows.push({ text, ref, kind, got, err, note });
  console.log(`${kind.padEnd(6)} ref ${String(ref).padStart(4)}  got ${String(got ?? '-').padStart(5)}  ${err == null ? note : (err * 100).toFixed(0).padStart(4) + '%'}  ${text}`);
}

const stat = (rs) => {
  const ok = rs.filter((r) => r.err != null);
  const abs = ok.map((r) => Math.abs(r.err)).sort((a, b) => a - b);
  const med = abs.length ? abs[Math.floor(abs.length / 2)] : null;
  const w = (t) => ok.filter((r) => Math.abs(r.err) <= t).length;
  const bias = ok.length ? ok.reduce((s, r) => s + r.err, 0) / ok.length : null;
  return { n: rs.length, answered: ok.length, medianAbsErr: med, within15: w(0.15), within25: w(0.25), meanSignedErr: bias };
};
const out = { all: stat(rows), simple: stat(rows.filter((r) => r.kind === 'simple')), mixed: stat(rows.filter((r) => r.kind === 'mixed')) };
console.log('\n' + JSON.stringify(out, null, 2));
fs.writeFileSync(new URL(process.env.BENCH_OUT || '../docs/food-accuracy-results.json', import.meta.url), JSON.stringify({ date: new Date().toISOString(), rows, summary: out }, null, 2));
