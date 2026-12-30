/**
 * Writes subscription state onto the user doc, from Stripe and from RevenueCat
 * (Google Play). Apart from index.ts so the proof can drive it with a fake
 * Stripe and hand-made events.
 *
 * What it guards against:
 *   - an old, dead subscription's event taking Pro away from someone who has a
 *     newer live one, or who pays through the other store,
 *   - a payment for a customer id we never stored being dropped,
 *   - a payment event bringing back the document of a deleted account,
 *   - events that arrive out of order,
 *   - a purchase moved to another account leaving Pro on the first one.
 */
import { DocumentReference, FieldValue } from "firebase-admin/firestore";
import type Stripe from "stripe";
import { db } from "./db";

export const GRACE_DAYS = 3;
const DAY_MS = 86_400_000;
/**
 * How long past its paid period an "active" subscription is still trusted.
 * Renewals move the period on, so only a missed cancellation gets this far.
 * MUST equal RENEWAL_SLACK_DAYS in src/lib/billing.ts.
 */
export const RENEWAL_SLACK_DAYS = 7;

const LIVE = ["active", "trialing", "past_due"];
export const isLiveStatus = (s: unknown): boolean => LIVE.includes(String(s));

const ms = (v: any): number | null =>
  typeof v === "number" ? v : typeof v?.toMillis === "function" ? v.toMillis() : null;

/** Is the paid access stored on this user doc still good at `now`? */
export const paidAccessLive = (u: Record<string, any>, now: number): boolean => {
  if (u.subscriptionType !== "premium") return false;
  const end = ms(u.currentPeriodEnd);
  switch (u.subscriptionStatus) {
    case "past_due": { const g = ms(u.graceUntil); return g != null && now < g; }
    case "canceled": return end != null && now < end;
    case "expired": return false;
    default: return end == null || now < end + RENEWAL_SLACK_DAYS * DAY_MS;
  }
};

// --- Stripe -----------------------------------------------------------------

const userForSubscription = async (sub: Stripe.Subscription): Promise<DocumentReference | null> => {
  const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer?.id;
  if (customerId) {
    const snap = await db.collection("users").where("stripeCustomerId", "==", customerId).limit(1).get();
    if (!snap.empty) return snap.docs[0].ref;
  }
  // Checkout stamps the account on every subscription, so a customer id we never
  // stored (two checkouts opened at once) still finds its payer.
  const uid = sub.metadata?.firebaseUid;
  if (uid) {
    const ref = db.doc(`users/${uid}`);
    if ((await ref.get()).exists) return ref;
  }
  return null;
};

/** Map a Stripe subscription onto the user doc's billing fields. True when it leaves them on Pro. */
export const applySubscription = async (
  stripe: Pick<Stripe, "subscriptions">, event: Stripe.Subscription, now = Date.now(),
): Promise<boolean> => {
  const ref = await userForSubscription(event);
  if (!ref) {
    console.warn("applySubscription: no user for subscription", event.id);
    return false;
  }
  const customerId = typeof event.customer === "string" ? event.customer : event.customer.id;

  // The event may be about a subscription that is over while another is live.
  let sub = event;
  if (!isLiveStatus(sub.status)) {
    const all = await stripe.subscriptions.list({ customer: customerId, status: "all", limit: 20 });
    sub = all.data.find((s) => isLiveStatus(s.status)) ?? event;
  }
  const live = isLiveStatus(sub.status);

  const item = sub.items?.data?.[0];
  const interval = item?.price?.recurring?.interval;
  const plan = interval ? (interval === "year" ? "yearly" : "monthly") : (sub.metadata?.plan || "monthly");
  const isPastDue = sub.status === "past_due";

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return false;
    const u = snap.data() as Record<string, any>;
    // A dead Stripe subscription says nothing about one bought on Google Play,
    // nor about a live one under a different Stripe customer.
    if (!live && paidAccessLive(u, now) &&
        (u.billingSource === "play" || (u.stripeCustomerId && u.stripeCustomerId !== customerId))) return true;

    // The grace window starts at the FIRST failed payment. Restarting it on each
    // retry (or each time the app asked) kept Pro on without a payment.
    const running = u.subscriptionStatus === "past_due" && u.stripeSubscriptionId === sub.id ? ms(u.graceUntil) : null;
    const graceUntil = isPastDue ? running ?? now + GRACE_DAYS * DAY_MS : null;
    tx.update(ref, {
      subscriptionType: live ? "premium" : "free",
      subscriptionStatus: sub.status,
      plan,
      stripeCustomerId: customerId,
      stripeSubscriptionId: sub.id,
      billingSource: "stripe",
      currentPeriodEnd: sub.current_period_end ? sub.current_period_end * 1000 : null,
      cancelAtPeriodEnd: !!sub.cancel_at_period_end,
      graceUntil,
      subscriptionUpdatedAt: FieldValue.serverTimestamp(),
    });
    return live && (!isPastDue || now < graceUntil!);
  });
};

const isGone = (e: any) => e?.code === "resource_missing";

/**
 * Stop every live Stripe subscription of this customer, now. Used when the
 * account is deleted: without it the card would go on being charged for an app
 * the person can no longer sign in to. Throws if Stripe refuses, so the caller
 * keeps the account and the user can try again.
 */
export const cancelStripeSubscriptions = async (
  stripe: Pick<Stripe, "subscriptions">, customerId: string,
): Promise<number> => {
  let subs: Stripe.Subscription[];
  try {
    subs = (await stripe.subscriptions.list({ customer: customerId, status: "all", limit: 100 })).data;
  } catch (e) {
    if (isGone(e)) return 0;
    throw e;
  }
  let cancelled = 0;
  for (const s of subs) {
    if (["canceled", "incomplete_expired"].includes(s.status)) continue;
    try { await stripe.subscriptions.cancel(s.id); cancelled++; } catch (e) { if (!isGone(e)) throw e; }
  }
  return cancelled;
};

// --- RevenueCat (Google Play) -------------------------------------------------

const RC_ACTIVE = ["INITIAL_PURCHASE", "RENEWAL", "UNCANCELLATION", "PRODUCT_CHANGE",
  "NON_RENEWING_PURCHASE", "SUBSCRIPTION_EXTENDED", "TEMPORARY_ENTITLEMENT_GRANT"];

const isUid = (v: unknown): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= 128 && !v.startsWith("$RCAnonymousID:") && !v.includes("/");

/** A purchase restored on another account: Pro moves with it. */
const applyTransfer = async (event: Record<string, any>, at: number, now: number): Promise<string> => {
  const list = (v: unknown) => (Array.isArray(v) ? v.filter(isUid) : []);
  const to = list(event.transferred_to);
  const from = list(event.transferred_from).filter((u) => !to.includes(u));
  return db.runTransaction(async (tx) => {
    const read = (uids: string[]) => Promise.all(uids.map((u) => tx.get(db.doc(`users/${u}`))));
    const [fromDocs, toDocs] = [await read(from), await read(to)];
    const source = fromDocs.find((d) => d.exists && d.data()!.billingSource === "play" && paidAccessLive(d.data()!, now));
    if (!source) return "ignored: nothing to transfer";
    const s = source.data()!;
    for (const d of toDocs) {
      if (!d.exists || (d.data()!.billingSource === "stripe" && paidAccessLive(d.data()!, now))) continue;
      tx.update(d.ref, {
        subscriptionType: "premium", subscriptionStatus: s.subscriptionStatus ?? "active", plan: s.plan ?? null,
        currentPeriodEnd: s.currentPeriodEnd ?? null, cancelAtPeriodEnd: !!s.cancelAtPeriodEnd,
        graceUntil: s.graceUntil ?? null, billingSource: "play", ...(s.rcStore ? { rcStore: s.rcStore } : {}), rcEventType: "TRANSFER", rcEventAt: at,
        subscriptionUpdatedAt: FieldValue.serverTimestamp(),
      });
    }
    for (const d of fromDocs) {
      if (!d.exists || d.data()!.billingSource !== "play") continue;
      tx.update(d.ref, {
        subscriptionType: "free", subscriptionStatus: "expired", cancelAtPeriodEnd: false, graceUntil: null,
        rcEventType: "TRANSFER", rcEventAt: at, subscriptionUpdatedAt: FieldValue.serverTimestamp(),
      });
    }
    return "ok";
  });
};

/** Apply one RevenueCat webhook event. Returns what to answer (always with 200). */
export const applyRevenueCatEvent = async (event: Record<string, any> | undefined, now = Date.now()): Promise<string> => {
  if (!event) return "ignored: no event";
  const type = String(event.type || "");
  const at = typeof event.event_timestamp_ms === "number" ? event.event_timestamp_ms : now;
  if (type === "TRANSFER") return applyTransfer(event, at, now);

  const uid = [event.app_user_id, ...(Array.isArray(event.aliases) ? event.aliases : [])].find(isUid);
  if (!uid) return "ignored: no account";

  const expirationMs: number | null = typeof event.expiration_at_ms === "number" ? event.expiration_at_ms : null;
  const update: Record<string, any> = {
    plan: /year|annual|yr/i.test(String(event.product_id || "")) ? "yearly" : "monthly",
    currentPeriodEnd: expirationMs,
    billingSource: "play",
    rcEventType: type,
    rcEventAt: at,
    // "PLAY_STORE" or "APP_STORE": the app opens that store to manage or cancel.
    ...(typeof event.store === "string" ? { rcStore: event.store } : {}),
    subscriptionUpdatedAt: FieldValue.serverTimestamp(),
  };
  if (type === "EXPIRATION" || (expirationMs !== null && expirationMs < now && type !== "BILLING_ISSUE")) {
    Object.assign(update, { subscriptionType: "free", subscriptionStatus: "expired", cancelAtPeriodEnd: false, graceUntil: null });
  } else if (type === "CANCELLATION") {
    // Cancelled but still entitled until the period ends.
    Object.assign(update, { subscriptionType: "premium", subscriptionStatus: "canceled", cancelAtPeriodEnd: true, graceUntil: null });
  } else if (type === "BILLING_ISSUE") {
    Object.assign(update, { subscriptionType: "premium", subscriptionStatus: "past_due", graceUntil: at + GRACE_DAYS * DAY_MS });
  } else if (RC_ACTIVE.includes(type)) {
    Object.assign(update, { subscriptionType: "premium", subscriptionStatus: "active", cancelAtPeriodEnd: false, graceUntil: null });
  } else {
    return "ignored: " + type; // SUBSCRIPTION_PAUSED, TEST, …
  }

  const ref = db.doc(`users/${uid}`);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    // update(), never set(): a deleted account must not come back as a billing stub.
    if (!snap.exists) return "ignored: no such user";
    const u = snap.data() as Record<string, any>;
    if (typeof u.rcEventAt === "number" && at < u.rcEventAt) return "ignored: older than the last event";
    if (update.subscriptionType === "free" && u.billingSource === "stripe" && paidAccessLive(u, now)) {
      return "ignored: paying through Stripe";
    }
    tx.update(ref, update);
    return "ok";
  });
};
