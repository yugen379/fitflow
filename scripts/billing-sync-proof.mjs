// Billing sync proof: what a payment event does to the user document.
//
//   npm run proof:billingsync
//
// Runs the real functions/lib code against the Firestore emulator with a fake
// Stripe and hand-made RevenueCat events. Demo project id: nothing here can
// reach production, Stripe or Google.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { computeEntitlement, RENEWAL_SLACK_DAYS as APP_SLACK } from '../src/lib/billing';

const require = createRequire(new URL('../functions/package.json', import.meta.url));
const { db } = require('./lib/db.js');
const B = require('./lib/billingSync.js');
const { isoWeek } = require('./lib/isoWeek.js');
const { isDeadToken, dropDeadToken } = require('./lib/pushJobs.js');

let pass = 0, fail = 0;
const check = (name, ok, detail = '') => {
  ok ? pass++ : fail++;
  console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${ok || !detail ? '' : `  ${detail}`}`);
};
const DAY = 86_400_000;
const now = Date.now();
let n = 0;
const user = async (data = {}) => {
  const id = `bs_${now}_${n++}`;
  await db.doc(`users/${id}`).set({ uid: id, subscriptionType: 'free', ...data });
  return id;
};
const get = async (id) => (await db.doc(`users/${id}`).get()).data();
const pro = (u) => computeEntitlement(u, now, false).isPro;
const sub = (id, customer, status, extra = {}) => ({
  id, customer, status, metadata: {}, cancel_at_period_end: false,
  current_period_end: Math.floor((now + 20 * DAY) / 1000),
  items: { data: [{ price: { recurring: { interval: 'month' } } }] }, ...extra,
});
const stripe = (subs, { cancelError } = {}) => {
  const cancelled = [];
  return { cancelled, subscriptions: {
    list: async ({ customer }) => ({ data: subs.filter((s) => s.customer === customer) }),
    cancel: async (id) => { if (cancelError) throw cancelError; cancelled.push(id); },
  } };
};

console.log('\n1 · Stripe');
{
  const c = `cus_a${now}`;
  const u = await user({ stripeCustomerId: c });
  const live = sub('sub_new', c, 'active'), dead = sub('sub_old', c, 'canceled');
  await B.applySubscription(stripe([live, dead]), live, now);
  check('a healthy subscription unlocks Pro', pro(await get(u)));
  await B.applySubscription(stripe([live, dead]), dead, now);
  let d = await get(u);
  check('an old cancelled subscription does not lock out the newer live one', pro(d) && d.stripeSubscriptionId === 'sub_new', JSON.stringify(d));
  await B.applySubscription(stripe([dead]), dead, now);
  check('with no live subscription left, Pro ends', !pro(await get(u)));
}
{
  const c = `cus_b${now}`;
  const u = await user({ stripeCustomerId: c, subscriptionType: 'premium', subscriptionStatus: 'active', billingSource: 'play', currentPeriodEnd: now + 9 * DAY });
  const dead = sub('sub_old', c, 'canceled');
  const r = await B.applySubscription(stripe([dead]), dead, now);
  const d = await get(u);
  check('a dead Stripe subscription does not end a live Google Play one', r === true && pro(d) && d.billingSource === 'play', JSON.stringify(d));
}
{
  const u = await user({ stripeCustomerId: `cus_first${now}` });
  const s = sub('sub_x', `cus_second${now}`, 'active', { metadata: { firebaseUid: u } });
  await B.applySubscription(stripe([s]), s, now);
  const d = await get(u);
  check('a payment under a customer id we never stored still reaches its payer', pro(d) && d.stripeCustomerId === s.customer);
  const ghost = `ghost_${now}`;
  const g = sub('sub_g', `cus_g${now}`, 'canceled', { metadata: { firebaseUid: ghost } });
  await B.applySubscription(stripe([g]), g, now);
  check('an event for a deleted account does not bring its document back', (await get(ghost)) === undefined);
}
{
  const c = `cus_c${now}`;
  const u = await user({ stripeCustomerId: c });
  const s = sub('sub_p', c, 'past_due');
  await B.applySubscription(stripe([s]), s, now);
  const first = (await get(u)).graceUntil;
  await B.applySubscription(stripe([s]), s, now + 2 * DAY);
  check('the grace window starts once, at the first failed payment', first === now + 3 * DAY && (await get(u)).graceUntil === first);
}
{
  const c = `cus_d${now}`;
  const s = stripe([sub('s1', c, 'active'), sub('s2', c, 'past_due'), sub('s3', c, 'canceled')]);
  const k = await B.cancelStripeSubscriptions(s, c);
  check('deleting an account cancels every subscription that can still charge', k === 2 && s.cancelled.join() === 's1,s2', s.cancelled.join());
  const gone = await B.cancelStripeSubscriptions(stripe([sub('s1', c, 'active')], { cancelError: { code: 'resource_missing' } }), c).catch(() => 'threw');
  check('a subscription already gone at Stripe does not block deletion', gone === 0, String(gone));
  const refused = await B.cancelStripeSubscriptions(stripe([sub('s1', c, 'active')], { cancelError: new Error('down') }), c).catch(() => 'threw');
  check('Stripe being down stops the deletion instead of leaving the card charged', refused === 'threw');
  const src = readFileSync('functions/src/account.ts', 'utf8');
  const body = src.slice(src.indexOf('export const deleteAccount'));
  const at = body.indexOf('await cancelStripeSubscriptions(');
  check('deleteAccount cancels before it erases anything', at > 0 && at < body.indexOf('await deleteUserData('));
}

console.log('\n2 · Google Play (RevenueCat)');
const rc = (type, uid, o = {}) => ({ type, app_user_id: uid, product_id: 'pro_monthly', expiration_at_ms: now + 20 * DAY, event_timestamp_ms: now, ...o });
{
  const u = await user();
  await B.applyRevenueCatEvent(rc('INITIAL_PURCHASE', u), now);
  check('a purchase unlocks Pro', pro(await get(u)));
  await B.applyRevenueCatEvent(rc('EXPIRATION', u, { event_timestamp_ms: now - DAY }), now);
  check('an expiry older than the purchase is ignored', pro(await get(u)));
  await B.applyRevenueCatEvent(rc('EXPIRATION', u, { event_timestamp_ms: now + 1 }), now);
  check('a real expiry ends Pro', !pro(await get(u)));
}
{
  const ghost = `ghost2_${now}`;
  const r = await B.applyRevenueCatEvent(rc('RENEWAL', ghost), now);
  check('a renewal for a deleted account creates nothing', (await get(ghost)) === undefined, r);
  const anon = `$RCAnonymousID:${now}`;
  await B.applyRevenueCatEvent(rc('INITIAL_PURCHASE', anon), now);
  check('an anonymous store id creates nothing', (await get(anon)) === undefined);
  const u = await user();
  await B.applyRevenueCatEvent(rc('INITIAL_PURCHASE', anon, { aliases: [anon, u] }), now);
  check('an anonymous purchase with a known account reaches that account', pro(await get(u)));
}
{
  const u = await user({ subscriptionType: 'premium', subscriptionStatus: 'active', billingSource: 'stripe', currentPeriodEnd: now + 9 * DAY });
  await B.applyRevenueCatEvent(rc('EXPIRATION', u), now);
  check('an expired Play subscription does not end a live Stripe one', pro(await get(u)));
}
{
  const a = await user(), b = await user();
  await B.applyRevenueCatEvent(rc('INITIAL_PURCHASE', a), now);
  await B.applyRevenueCatEvent({ type: 'TRANSFER', transferred_from: [a], transferred_to: [b], event_timestamp_ms: now + 1 }, now);
  check('a purchase restored on another account moves: one Pro, not two', !pro(await get(a)) && pro(await get(b)));
}

console.log('\n3 · Paid access runs out, the same on server and app');
{
  check('both sides use the same slack', APP_SLACK === B.RENEWAL_SLACK_DAYS);
  let diff = 0, cases = 0;
  for (const status of ['active', 'trialing', undefined, 'past_due', 'canceled', 'expired']) {
    for (const end of [undefined, -30, -8, -6, -1, 5]) for (const g of [undefined, -1, 1]) for (const t of ['premium', 'free']) {
      const u = { subscriptionType: t };
      if (status) u.subscriptionStatus = status;
      if (end !== undefined) u.currentPeriodEnd = now + end * DAY;
      if (g !== undefined) u.graceUntil = now + g * DAY;
      cases++;
      if (pro(u) !== B.paidAccessLive(u, now)) diff++;
    }
  }
  check(`app and server agree on all ${cases} combinations`, diff === 0, `${diff} differ`);
  const u = { subscriptionType: 'premium', subscriptionStatus: 'active' };
  check('a missed expiry is not Pro forever', !pro({ ...u, currentPeriodEnd: now - 30 * DAY }));
  check('a renewal a few days late does not lock a payer out', pro({ ...u, currentPeriodEnd: now - 3 * DAY }));
}

console.log('\n4 · Weekly recap key: the server writes where the app looks');
{
  const src = readFileSync('src/components/WeeklyRecap.tsx', 'utf8').replace(/\r\n/g, '\n');
  const m = /const isoWeek = \(d: Date\) => (\{[\s\S]*?\n\});/.exec(src);
  // The app reads local date parts; UTC parts here give both the same day.
  const app = new Function('d', m[1].slice(1, -1).replace('d.getFullYear()', 'd.getUTCFullYear()').replace('d.getMonth()', 'd.getUTCMonth()').replace('d.getDate()', 'd.getUTCDate()'));
  const bad = [];
  for (let t = Date.UTC(2020, 0, 1); t < Date.UTC(2050, 0, 1); t += DAY) if (app(new Date(t)) !== isoWeek(new Date(t))) bad.push(new Date(t).toISOString().slice(0, 10));
  check('same key on every day of 2020-2049', bad.length === 0, `${bad.length} differ, first ${bad[0]}`);
  check('Sunday 3 January 2027 is 2026-W53', isoWeek(new Date(Date.UTC(2027, 0, 3))) === '2026-W53', isoWeek(new Date(Date.UTC(2027, 0, 3))));
}

console.log('\n5 · Push tokens of removed apps');
{
  const u = await user({ fcmToken: 'old' });
  check('only "not registered" counts as dead', isDeadToken({ code: 'messaging/registration-token-not-registered' }) && !isDeadToken({ code: 'messaging/internal-error' }));
  await dropDeadToken(u, 'older');
  check('a newer token is kept', (await get(u)).fcmToken === 'old');
  await dropDeadToken(u, 'old');
  check('the dead token is removed', (await get(u)).fcmToken === undefined);
}

console.log(`\nBilling sync: ${pass}/${pass + fail} checks`);
process.exit(fail ? 1 : 0);
