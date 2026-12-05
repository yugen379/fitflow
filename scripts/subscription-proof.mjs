// Subscription / entitlement proof harness — npm run proof:subscription
//
// Pure logic only (no Firebase, no Stripe network): the cardless-trial +
// paid-subscription entitlement state machine (computeEntitlement) and the
// nutrition-targets engine (computeDailyTargets), both exercised deterministically
// against a fixed clock. This is the gate that guarantees "Pro access" can never
// be granted or revoked incorrectly.

const { computeEntitlement, toMillis, TRIAL_DAYS } = await import('../src/lib/billing.ts');
const { computeDailyTargets, baseCaloriesFor } = await import('../src/lib/nutritionTargets.ts');

const C = { g: '\x1b[32m', r: '\x1b[31m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' };
const PASS = `${C.g}PASS${C.x}`, FAIL = `${C.r}FAIL${C.x}`;
let pass = 0, fail = 0;
const check = (n, c, d = '') => {
  if (c) { pass++; console.log(`  ${PASS} ${n}`); }
  else { fail++; console.log(`  ${FAIL} ${n}${d ? ` ${C.d}— ${d}${C.x}` : ''}`); }
};

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 5, 15); // 2026-06-15
const ent = (p) => computeEntitlement(p, NOW, false);

console.log(`\n${C.b}── Subscription / entitlement proof ──${C.x}  ${C.d}(trial=${TRIAL_DAYS}d)${C.x}\n`);

console.log(`${C.b}Launch mode & empty${C.x}`);
let e = computeEntitlement(null, NOW, true);
check('freeForAll → isPro, source launch', e.isPro && e.source === 'launch' && e.status === 'active');
e = computeEntitlement({ subscriptionType: 'free' }, NOW, true);
check('freeForAll overrides everything', e.isPro && e.source === 'launch');
e = ent(null);
check('null profile (paywall on) → not Pro', e.isPro === false && e.status === 'free' && e.source === 'none');
e = ent({ subscriptionType: 'free' });
check('free, no trial → not Pro', e.isPro === false && e.status === 'free');

console.log(`\n${C.b}Cardless trial window${C.x}`);
// Derived from TRIAL_DAYS, never hardcoded. These assertions used to say 6,
// so changing the trial length failed the proof for the one reason a proof
// must not fail: the constant moved and the test had its own copy of it.
e = ent({ trialStartedAt: NOW, subscriptionType: 'free' });
check(`fresh trial → Pro, ${TRIAL_DAYS} days left, source trial`,
  e.isPro && e.trialDaysLeft === TRIAL_DAYS && e.source === 'trial' && e.status === 'trialing');
e = ent({ trialStartedAt: NOW - 3 * DAY });
check(`trial day 3 → Pro, ${TRIAL_DAYS - 3} days left`, e.isPro && e.trialDaysLeft === TRIAL_DAYS - 3);
e = ent({ trialStartedAt: NOW - (TRIAL_DAYS - 1) * DAY });
check('trial last day → Pro, 1 day left', e.isPro && e.trialDaysLeft === 1);
e = ent({ trialStartedAt: NOW - TRIAL_DAYS * DAY });
check(`trial exactly expired (${TRIAL_DAYS}d) → not Pro, status expired`,
  e.isPro === false && e.status === 'expired' && e.trialDaysLeft === 0);
e = ent({ trialStartedAt: NOW - 30 * DAY });
check('trial long expired → not Pro, expired', e.isPro === false && e.status === 'expired');

console.log(`\n${C.b}Paid subscription${C.x}`);
e = ent({ subscriptionType: 'premium', subscriptionStatus: 'active', plan: 'yearly', currentPeriodEnd: NOW + 20 * DAY });
check('active paid → Pro, source paid, renews set', e.isPro && e.source === 'paid' && e.status === 'active' && e.renewsAt === NOW + 20 * DAY && e.plan === 'yearly');
e = ent({ subscriptionType: 'premium' });
check('legacy premium (no status) → Pro', e.isPro && e.source === 'paid');
e = ent({ subscriptionType: 'premium', subscriptionStatus: 'active', trialStartedAt: NOW - 30 * DAY });
check('paid overrides expired trial → Pro via paid', e.isPro && e.source === 'paid');

console.log(`\n${C.b}Cancellation${C.x}`);
e = ent({ subscriptionType: 'premium', subscriptionStatus: 'canceled', cancelAtPeriodEnd: true, currentPeriodEnd: NOW + 5 * DAY });
check('canceled but within paid period → still Pro', e.isPro && e.cancelAtPeriodEnd === true);
e = ent({ subscriptionType: 'premium', subscriptionStatus: 'canceled', currentPeriodEnd: NOW - DAY });
check('canceled & period ended → not Pro, status canceled', e.isPro === false && e.status === 'canceled');

console.log(`\n${C.b}Past-due grace window${C.x}`);
e = ent({ subscriptionType: 'premium', subscriptionStatus: 'past_due', graceUntil: NOW + DAY });
check('past_due within grace → Pro, source grace', e.isPro && e.source === 'grace');
e = ent({ subscriptionType: 'premium', subscriptionStatus: 'past_due', graceUntil: NOW - DAY });
check('past_due after grace → not Pro', e.isPro === false && e.status === 'past_due');
e = ent({ subscriptionType: 'premium', subscriptionStatus: 'past_due' });
check('past_due with no grace timestamp → not Pro (defensive)', e.isPro === false);
e = ent({ subscriptionType: 'premium', subscriptionStatus: 'expired' });
check('explicit expired premium → not Pro', e.isPro === false);

console.log(`\n${C.b}Trial vs paid precedence${C.x}`);
e = ent({ subscriptionType: 'premium', subscriptionStatus: 'past_due', graceUntil: NOW - DAY, trialStartedAt: NOW - 2 * DAY });
check('grace expired but trial active → Pro via trial', e.isPro && e.source === 'trial' && e.status === 'trialing');

console.log(`\n${C.b}toMillis coercion${C.x}`);
check('number passthrough', toMillis(NOW) === NOW);
check('Firestore Timestamp {seconds}', toMillis({ seconds: 1000, nanoseconds: 0 }) === 1_000_000);
check('admin Timestamp {_seconds}', toMillis({ _seconds: 1000, _nanoseconds: 0 }) === 1_000_000);
check('Date instance', toMillis(new Date(NOW)) === NOW);
check('ISO string', toMillis('2026-06-15T00:00:00.000Z') === NOW);
check('null → null', toMillis(null) === null);
check('garbage → null', toMillis('not-a-date') === null && toMillis({}) === null);

console.log(`\n${C.b}Nutrition targets — base & macro split${C.x}`);
// ── Shared calorie target: the meal plan and Daily Fuel must agree ──────────
// Regression: the meal-plan screen kept its target in localStorage while
// Daily Fuel derived a separate number from `goal`, so changing it on one
// screen left the other showing the old figure. Both now resolve through
// macroTargets.calorieTarget.
{
  const goalOnly = computeDailyTargets({ goal: 'fat_loss' });
  check('with no explicit target, calories still come from the goal',
    goalOnly.calories === baseCaloriesFor('fat_loss'), `${goalOnly.calories}`);

  const chosen = computeDailyTargets({ goal: 'fat_loss', macroTargets: { mode: 'percent', calorieTarget: 2400 } });
  check('an explicit calorieTarget overrides the goal default',
    chosen.calories === 2400, `${chosen.calories}`);
  check('the SAME profile gives the SAME number to both screens',
    computeDailyTargets({ goal: 'fat_loss', macroTargets: { mode: 'percent', calorieTarget: 2400 } }).calories
      === chosen.calories);

  // Changing the target must move Daily Fuel's macros with it, not just the
  // headline number.
  const low = computeDailyTargets({ goal: 'fat_loss', macroTargets: { mode: 'percent', calorieTarget: 1600 } });
  const high = computeDailyTargets({ goal: 'fat_loss', macroTargets: { mode: 'percent', calorieTarget: 3200 } });
  check('doubling the target roughly doubles protein',
    Math.abs(high.proteinG - low.proteinG * 2) <= 2, `${low.proteinG} -> ${high.proteinG}`);
  check('doubling the target roughly doubles carbs',
    Math.abs(high.carbsG - low.carbsG * 2) <= 2, `${low.carbsG} -> ${high.carbsG}`);
  check('doubling the target roughly doubles fats',
    Math.abs(high.fatsG - low.fatsG * 2) <= 2, `${low.fatsG} -> ${high.fatsG}`);

  // Garbage must never poison the number the user eats to.
  for (const bad of [0, -500, NaN, Infinity, null, undefined, 'lots']) {
    const r = computeDailyTargets({ goal: 'maintenance', macroTargets: { mode: 'percent', calorieTarget: bad } });
    check(`a calorieTarget of ${String(bad)} falls back to the goal default`,
      r.calories === baseCaloriesFor('maintenance'), `${r.calories}`);
  }

  // In grams mode the grams define the calories; an independent figure would
  // contradict them, so it must NOT win.
  const grams = computeDailyTargets({
    goal: 'muscle_gain',
    macroTargets: { mode: 'grams', proteinG: 150, carbsG: 300, fatsG: 80, calorieTarget: 9999 },
  });
  check('in grams mode the macros define calories, not calorieTarget',
    grams.calories === 150 * 4 + 300 * 4 + 80 * 9, `${grams.calories}`);

  // Regression: setting only a calorie target writes { mode:'percent',
  // calorieTarget } with no percentages. That must NOT zero the macros.
  const targetOnly = computeDailyTargets({ goal: 'fat_loss', macroTargets: { mode: 'percent', calorieTarget: 2750 } });
  check('a calorie target with no percentages still yields real macros',
    targetOnly.proteinG > 0 && targetOnly.carbsG > 0 && targetOnly.fatsG > 0,
    `P${targetOnly.proteinG} C${targetOnly.carbsG} F${targetOnly.fatsG}`);
  check('those macros use the goal default split and add back up to the target',
    Math.abs(targetOnly.proteinG * 4 + targetOnly.carbsG * 4 + targetOnly.fatsG * 9 - 2750) <= 12,
    `${targetOnly.proteinG * 4 + targetOnly.carbsG * 4 + targetOnly.fatsG * 9}`);
  const explicitSplit = computeDailyTargets({ goal: 'fat_loss', macroTargets: { mode: 'percent', calorieTarget: 2000, proteinPct: 40, carbsPct: 30, fatsPct: 30 } });
  check('an explicit percent split is still honoured',
    Math.abs(explicitSplit.proteinG - (2000 * 0.4) / 4) <= 1, `${explicitSplit.proteinG}`);

  // A day-type override is a deliberate per-day change and still outranks it.
  const dayOverride = computeDailyTargets(
    {
      goal: 'fat_loss',
      macroTargets: { mode: 'percent', calorieTarget: 2000 },
      dayTargets: { enabled: true, schedule: { '1': 'workout' }, workout: { calories: 2600 }, rest: {} },
    },
    new Date('2026-08-24T12:00:00'), // a Monday
  );
  check('a workout-day override still outranks the shared target',
    dayOverride.calories === 2600, `${dayOverride.calories}`);
}

let t = computeDailyTargets({});
check('default goal → 2200 kcal, percent mode, base day', t.calories === 2200 && t.macroMode === 'percent' && t.dayType === 'base');
check('default macros (25/45/30 of 2200)', t.proteinG === 138 && t.carbsG === 248 && t.fatsG === 73, JSON.stringify(t));
check('fat_loss base 1800', computeDailyTargets({ goal: 'fat_loss' }).calories === 1800);
check('muscle_gain base 2800', computeDailyTargets({ goal: 'muscle_gain' }).calories === 2800);
check('baseCaloriesFor matches', baseCaloriesFor('muscle_gain') === 2800);

t = computeDailyTargets({ macroTargets: { mode: 'percent', proteinPct: 40, carbsPct: 40, fatsPct: 20 } });
check('custom percent split (40/40/20 of 2200)', t.proteinG === 220 && t.carbsG === 220 && t.fatsG === 49, JSON.stringify(t));

t = computeDailyTargets({ macroTargets: { mode: 'grams', proteinG: 200, carbsG: 150, fatsG: 60 } });
check('grams mode → grams kept, calories derived (1940)', t.proteinG === 200 && t.carbsG === 150 && t.fatsG === 60 && t.calories === 1940 && t.macroMode === 'grams');

t = computeDailyTargets({ macroTargets: { mode: 'percent', proteinPct: 0, carbsPct: 0, fatsPct: 0 } });
check('zero percent split → no NaN', Number.isFinite(t.proteinG) && Number.isFinite(t.calories));

console.log(`\n${C.b}Nutrition targets — goal-by-day${C.x}`);
const d = new Date(2026, 5, 15);
const wd = String(d.getDay());
const dayCfg = (type) => ({
  dayTargets: {
    enabled: true,
    workout: { calories: 3000, carbsG: 400, proteinG: 220 },
    rest: { calories: 1600, carbsG: 100 },
    schedule: { [wd]: type },
  },
});
t = computeDailyTargets(dayCfg('workout'), d);
check('workout day override applied', t.calories === 3000 && t.carbsG === 400 && t.proteinG === 220 && t.dayType === 'workout');
t = computeDailyTargets(dayCfg('rest'), d);
check('rest day override (carbs+cals, protein falls back)', t.calories === 1600 && t.carbsG === 100 && t.dayType === 'rest');
t = computeDailyTargets({ dayTargets: { enabled: false, workout: {}, rest: {}, schedule: { [wd]: 'workout' } } }, d);
check('scheduling disabled → base day', t.dayType === 'base' && t.calories === 2200);
t = computeDailyTargets({ dayTargets: { enabled: true, workout: {}, rest: {}, schedule: {} } }, d);
check('enabled but day unscheduled → base', t.dayType === 'base');
// grams + day override combine
t = computeDailyTargets({ macroTargets: { mode: 'grams', proteinG: 180, carbsG: 120, fatsG: 50 }, ...dayCfg('workout') }, d);
check('grams + workout override → override wins for cals/carbs', t.calories === 3000 && t.carbsG === 400 && t.macroMode === 'grams');

console.log(`\n${C.b}Robustness / fuzz${C.x}`);
let threw = 0, bad = 0;
const rnd = (arr) => arr[Math.floor(Math.random() * arr.length)];
for (let i = 0; i < 2000; i++) {
  const p = {
    subscriptionType: rnd(['free', 'premium', undefined]),
    subscriptionStatus: rnd(['trialing', 'active', 'past_due', 'canceled', 'expired', 'free', undefined]),
    trialStartedAt: rnd([NOW, NOW - 3 * DAY, NOW - 10 * DAY, undefined, null, 'bad', { seconds: 100 }]),
    currentPeriodEnd: rnd([NOW + 5 * DAY, NOW - 5 * DAY, undefined, null]),
    graceUntil: rnd([NOW + DAY, NOW - DAY, undefined]),
    cancelAtPeriodEnd: rnd([true, false, undefined]),
    plan: rnd(['monthly', 'yearly', undefined]),
    goal: rnd(['fat_loss', 'muscle_gain', 'maintenance', undefined]),
    macroTargets: rnd([undefined, { mode: 'grams', proteinG: 100, carbsG: 100, fatsG: 30 }, { mode: 'percent', proteinPct: 30, carbsPct: 40, fatsPct: 30 }]),
  };
  try {
    const en = computeEntitlement(p, NOW, false);
    if (typeof en.isPro !== 'boolean' || typeof en.trialDaysLeft !== 'number' || en.trialDaysLeft < 0) bad++;
    const tt = computeDailyTargets(p);
    if (!Number.isFinite(tt.calories) || !Number.isFinite(tt.proteinG) || tt.calories < 0) bad++;
  } catch { threw++; }
}
check('fuzz · 2,000 random profiles never throw', threw === 0, `${threw} threw`);
check('fuzz · 2,000 outputs valid', bad === 0, `${bad} invalid`);

// ---------------------------------------------------------------------------
// Pricing + billing-security consistency — the price a user SEES (Pro.tsx
// fallbacks, Terms) must equal the price the SERVER charges (STRIPE_PRICE_BY_PLAN),
// and the checkout hardening must stay in place. These read the real sources so
// a drifting edit in any one file fails the gate.
// ---------------------------------------------------------------------------
console.log(`\n${C.b}Pricing & checkout-security consistency${C.x}`);
const { readFileSync } = await import('node:fs');
const fnSrc = readFileSync('functions/src/index.ts', 'utf8');
const proSrc = readFileSync('src/pages/Pro.tsx', 'utf8');
const termsSrc = readFileSync('src/pages/Terms.tsx', 'utf8');
const gateSrc = readFileSync('src/components/PremiumGate.tsx', 'utf8');
const rulesSrc = readFileSync('firestore.rules', 'utf8');
const envSrc = readFileSync('.env', 'utf8');

const fnMonthly = /monthly:\s*"(price_[A-Za-z0-9]+)"/.exec(fnSrc)?.[1];
const fnYearly = /yearly:\s*"(price_[A-Za-z0-9]+)"/.exec(fnSrc)?.[1];
check('server maps plans to Stripe prices (allowlist exists)', !!fnMonthly && !!fnYearly && fnMonthly !== fnYearly);
check('server ignores client-sent priceId (no "Missing priceId" path)', !fnSrc.includes('Missing priceId'));
check('checkout redirect URLs are origin-validated', fnSrc.includes('safeUrl(successUrl') && fnSrc.includes('safeUrl(returnUrl'));
check('.env legacy price ids match the server allowlist',
  envSrc.includes(`VITE_STRIPE_PRICE_MONTHLY=${fnMonthly}`) && envSrc.includes(`VITE_STRIPE_PRICE_YEARLY=${fnYearly}`));

const uiMonthly = /USD_MONTHLY = ([\d.]+)/.exec(proSrc)?.[1];
const uiYearly = /USD_YEARLY = ([\d.]+)/.exec(proSrc)?.[1];
check('paywall fallback prices are $4.99/mo and $39.99/yr', uiMonthly === '4.99' && uiYearly === '39.99');
check('server comments carry the same amounts', fnSrc.includes('$4.99 / month') && fnSrc.includes('$39.99 / year'));
check('Terms shows the same prices', termsSrc.includes('($4.99)') && termsSrc.includes('($39.99)'));
check('PremiumGate shows the monthly price', gateSrc.includes('$4.99'));
check('no stale hard-coded savings claim', !proSrc.includes('72') || !/save \$?72/.test(proSrc));
const savePct = Math.round((1 - Number(uiYearly) / 12 / Number(uiMonthly)) * 100);
check('yearly is genuinely cheaper per month than monthly, and the badge is gated on it',
  proSrc.includes('yearlySavePct > 0') && savePct > 0, `computed save=${savePct}%`);

check('geminiProxy is rate-limited per uid', fnSrc.includes('rateLimited(callerUid)'));
check('prompt inputs are length-clamped', fnSrc.includes('clip(payload.message, 2000)'));
check('rules: notifications only for self', rulesSrc.includes('data.userId == request.auth.uid') && rulesSrc.includes('isValidNotification'));
check('rules: like/comment counters bounded to ±1', rulesSrc.includes("existing().likesCount + 1"));

console.log(`\n${C.b}── Summary ──${C.x}`);
console.log(`  Assertions: ${fail === 0 ? C.g : C.r}${pass}/${pass + fail}${C.x}`);
const green = fail === 0;
console.log(`\n  ${green ? C.g + C.b + '✓ 100% — subscription + nutrition targets verified' : C.r + '✗ see failures above'}${C.x}\n`);
process.exit(green ? 0 : 1);
