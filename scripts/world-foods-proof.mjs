// Offline proof for the world reference table (src/data/worldFoods.json, built
// by scripts/build-world-foods.py) and its place in the meal lookup chain.
//   npm run proof:worldfoods
import { readFileSync } from 'node:fs';
import { lookupWorld, worldRowsToFoods } from '../src/lib/worldFoods.ts';
import { lookupOffline, lookupPer100Index } from '../src/lib/mealMath.ts';
import { buildFoodIndex } from '../src/services/foodSearchIndex.ts';

const ROWS = JSON.parse(readFileSync(new URL('../src/data/worldFoods.json', import.meta.url), 'utf8'));
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`); };

// --- 1. Shape, size, ranges ---------------------------------------------------------
ok('>= 7000 foods', ROWS.length >= 7000, String(ROWS.length));
const badShape = (rows) => rows.filter((r) => !Array.isArray(r) || r.length !== 6 || typeof r[0] !== 'string' || !r[0].trim()
  // Sugars are stated as monosaccharide equivalents, so pure sugar reads ~105 g carbs per 100 g.
  || !(r[1] >= 0 && r[1] <= 950) || r.slice(2, 5).some((x) => !(x >= 0 && x <= 110)) || r[2] + r[3] + r[4] > 110);
ok('every row [name, kcal 0-950, P/C/F 0-110 g, source]', badShape(ROWS).length === 0, badShape(ROWS).slice(0, 3).map((r) => r[0]).join('; '));
ok('CONTROL: a broken row is caught', badShape([...ROWS, ['Bogus', 1200, 0, 0, 0, 'XX']]).length === 1);
const srcs = new Set(ROWS.map((r) => r[5]));
ok('sources UK, AU, KR present', ['UK', 'AU', 'KR'].every((s) => srcs.has(s)), [...srcs].join(','));
const keys = ROWS.map((r) => r[0].toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim());
ok('no duplicate names', new Set(keys).size === keys.length);
// Plain 4/4/9 energy check (the builder also allowed fibre + alcohol, so this is looser).
const atwOff = ROWS.filter((r) => Math.abs(4 * r[2] + 4 * r[3] + 9 * r[4] - r[1]) > Math.max(60, 0.35 * r[1]));
ok('energy agrees with macros (<= 2% of rows off by > 35%)', atwOff.length <= ROWS.length * 0.02, `${atwOff.length} off`);

// --- 2. Coverage the old tables did not have ----------------------------------------
const NEW = { haggis: 310, vegemite: 163, lamington: 295, bulgogi: 136, 'black pudding': null, 'gimbap': null, 'japchae': null, 'pavlova': null };
for (const [q, kcal] of Object.entries(NEW)) {
  const w = await lookupWorld(q);
  ok(`"${q}" found in world table${kcal ? ` at ${kcal} kcal` : ''}`, !!w && (kcal == null || Math.abs(w.per100.kcal - kcal) <= 2), w ? `${w.matched} ${w.per100.kcal}` : 'none');
}
// SE Asia (SMILING TH/ID/VN/KH/LA)
ok('sources TH, ID, VN, KH, LA present', ['TH', 'ID', 'VN', 'KH', 'LA'].every((s) => srcs.has(s)), [...srcs].join(','));
for (const [q, kcal] of Object.entries({ 'water mimosa': 58, 'morning glory': 31, 'galangal': 52, 'sticky rice': 229 })) {
  const w = await lookupWorld(q);
  ok(`"${q}" found in world table at ${kcal} kcal`, !!w && Math.abs(w.per100.kcal - kcal) <= 2, w ? `${w.matched} ${w.per100.kcal}` : 'none');
}
ok('"sticky rice" is the steamed rice, not the 305 kcal snack (Laos "Stricky" typo fixed)', /^sticky rice/i.test((await lookupWorld('sticky rice'))?.matched || ''));
ok('CONTROL: water mimosa not found once its rows are removed', lookupPer100Index('water mimosa', buildFoodIndex(worldRowsToFoods(ROWS.filter((r) => !/water mimosa/i.test(r[0]))))) === null);
// Bangladesh (FCDB 2013)
ok('source BD present', srcs.has('BD'));
for (const [q, kcal] of Object.entries({ hilsa: 259, catla: 103 })) {
  const w = await lookupWorld(q);
  ok(`"${q}" found in world table at ${kcal} kcal`, !!w && Math.abs(w.per100.kcal - kcal) <= 2, w ? `${w.matched} ${w.per100.kcal}` : 'none');
}
const bdN = ROWS.filter((r) => r[5] === 'BD').length;
ok('>= 300 BD foods (energy "(kcal)kJ" parsed as kcal, not rejected as kJ)', bdN >= 300, String(bdN));
// Japan (MEXT 2015 English) + France (Ciqual 2020 English)
ok('sources JP, FR present', srcs.has('JP') && srcs.has('FR'));
for (const [q, kcal] of Object.entries({ udon: 105, natto: 200, camembert: 280, baguette: 279, tonkatsu: 388 })) {
  const w = await lookupWorld(q);
  ok(`"${q}" found in world table at ${kcal} kcal`, !!w && Math.abs(w.per100.kcal - kcal) <= 2, w ? `${w.matched} ${w.per100.kcal}` : 'none');
}
ok('"udon" is a Japanese udon row (dish name hoisted out of quotes)', /^udon\b/i.test((await lookupWorld('udon'))?.matched || ''));
ok('"crepe" is a crepe, not the crispy wafer biscuit', !/wafer|dentelle/i.test((await lookupWorld('crepe'))?.matched || 'x'));
ok('"soba" is noodles, not the buckwheat biscuit', /noodle/i.test((await lookupWorld('soba'))?.matched || ''));
const frN = ROWS.filter((r) => r[5] === 'FR').length;
ok('>= 2800 FR foods ("traces" read as 0, blank energy recomputed)', frN >= 2800, String(frN));
// India (IFCT 2017, PDF conversion)
const inRows = ROWS.filter((r) => r[5] === 'IN');
ok('>= 330 IN foods (6- and 7-number rows read, not only full rows)', inRows.length >= 330, String(inRows.length));
for (const [q, kcal] of Object.entries({ paneer: 305, ragi: 321, bajra: 348 })) {
  const w = await lookupWorld(q);
  ok(`"${q}" found in world table at ${kcal} kcal`, !!w && Math.abs(w.per100.kcal - kcal) <= 2, w ? `${w.matched} ${w.per100.kcal}` : 'none');
}
// Every source in the data is credited in Terms section 9.
const { FOOD_DATA_SOURCES } = await import('../src/data/foodDataSources.ts');
const credited = (list) => new Set(list.flatMap((l) => l.split(' — ')[0].split(',').map((s) => s.trim())));
const uncredited = (list) => [...srcs].filter((s) => !credited(list).has(s));
ok('every world-table source is credited in Terms', uncredited(FOOD_DATA_SOURCES).length === 0, uncredited(FOOD_DATA_SOURCES).join(','));
ok('CONTROL: dropping the Japan credit is caught', uncredited(FOOD_DATA_SOURCES.filter((l) => !l.startsWith('JP'))).join() === 'JP');
const terms = readFileSync(new URL('../src/pages/Terms.tsx', import.meta.url), 'utf8');
ok('Terms page renders the credits list', /<List items=\{FOOD_DATA_SOURCES\} \/>/.test(terms));
ok('"bulgogi sauce" still finds the sauce when asked', /sauce/i.test((await lookupWorld('bulgogi sauce'))?.matched || ''));
ok('"kimchi" is a kimchi, not a sauce or powder', /kimchi/i.test((await lookupWorld('kimchi'))?.matched || '') && !/sauce|powder/i.test((await lookupWorld('kimchi'))?.matched || ''));
ok('those foods were missing before (offline tables)', ['haggis', 'vegemite', 'lamington'].every((q) => !lookupOffline(q)));

// --- 3. Order and safety ------------------------------------------------------------
// The pipeline asks the hand/USDA tables first, so common foods keep their old answer.
ok('chicken breast still answered by the hand table', lookupOffline('chicken breast')?.matched === 'Chicken breast');
ok('"chicken rice" never matches a world row (local split)', (await lookupWorld('chicken rice')) === null);
ok('nonsense finds nothing', (await lookupWorld('xqzv blorptastic')) === null);
// CONTROL: without the world rows the same lookup must fail - the hit really comes from them.
const without = buildFoodIndex(worldRowsToFoods(ROWS.filter((r) => !/haggis/i.test(r[0]))));
ok('CONTROL: haggis not found once its rows are removed', lookupPer100Index('haggis', without) === null);

// --- 4. Pipeline wiring -------------------------------------------------------------
const pipe = readFileSync(new URL('../src/services/mealPipeline.ts', import.meta.url), 'utf8');
const iOff = pipe.indexOf('lookupOffline(item.name'), iWorld = pipe.indexOf('lookupWorld(item.name'), iUsda = pipe.indexOf('usdaPer100(item.name');
ok('resolveItem order: offline -> world -> USDA', iOff > 0 && iWorld > iOff && iUsda > iWorld);
const ww = readFileSync(new URL('../src/lib/worldFoods.ts', import.meta.url), 'utf8');
ok('world table is a lazy import (not in the start bundle)', /import\('\.\.\/data\/worldFoods\.json'\)/.test(ww) && !/^import .*worldFoods\.json/m.test(ww));

// Checked against the official KKM Malaysian calorie list (2,536 dishes): a
// Malay dish name must never collapse to one ingredient word, and a world row
// must actually name the food (not a dry mix, not a cookie "with apple").
const offName = async (q) => (lookupOffline(q) || await lookupWorld(q))?.matched || '';
for (const [q, bad, what] of [['ice kacang', /peanut/i, 'peanuts'], ['ayam goreng dengan badam', /almond/i, 'almonds'], ['daging masak kurma', /^dates/i, 'dates']]) {
  const m = await offName(q);
  ok(`"${q}" is not ${what} (Malay names put the food first)`, !bad.test(m), m);
}
ok('a known describing word may still be dropped ("crispy fried chicken" finds chicken)', /chicken/i.test(await offName('crispy fried chicken')), await offName('crispy fried chicken'));
ok('"coke" is a regular soft drink, not diet', lookupOffline('coke')?.matched === 'Soft drink', lookupOffline('coke')?.matched);
ok('"coffee" is black coffee, not creamer', lookupOffline('coffee')?.matched === 'Black coffee', lookupOffline('coffee')?.matched);
ok('satay sauce / kuah kacang use the KKM strength (150), bottled peanut sauce stays 250',
  ['satay sauce', 'kuah kacang', 'kuah sate'].every((q) => lookupOffline(q)?.per100.kcal === 150) && lookupOffline('peanut sauce')?.per100.kcal === 250,
  ['satay sauce', 'kuah kacang', 'peanut sauce'].map((q) => lookupOffline(q)?.per100.kcal).join('/'));
const wm = async (q) => (await lookupWorld(q))?.matched || '';
ok('"red apple" is an apple, not a shortbread cookie', /^apple/i.test(await wm('red apple')), await wm('red apple'));
ok('"mix vegetables soup" is never an instant dry mix', !/dry mix|powder/i.test(await wm('mix vegetables soup')), await wm('mix vegetables soup'));
ok('"ginger tea" is never the powder or the sugared preserve', !/powder|preserved/i.test(await wm('ginger tea')), await wm('ginger tea'));
ok('naming the dry form still finds it ("vegetable soup dry mix")', /dry mix/i.test(await wm('vegetable soup dry mix')), await wm('vegetable soup dry mix'));

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
