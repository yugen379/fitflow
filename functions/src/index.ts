import * as functions from "firebase-functions";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { boundBriefing, briefingPrompt, sanitizePolish } from "./coachPolish";
import { unitsPromptLine } from "./unitsPrompt";
// Only for prompts whose text the user reads. The parsing actions (estimateCalories,
// analyzeMealImage, analyzeNutritionLabel, generateWorkoutPlan, quickAdd,
// decomposeMeal) stay English: the app looks their names up in English tables.
import { languageLineAfter } from "./languagePrompt";
import {
  checkAiAllowance, refundAiAllowance, coolModel, isQuotaError, modelIsCooling, secondsUntilAnyModel,
} from "./aiGuard";
import {
  AI_PROXY, INTERACTIVE, PAYMENTS, SCHEDULED_JOB, SCHEDULED_RECAP, USER_TRIGGER,
} from "./capacity";
import {
  PushContent, pushFieldsFor, pushFieldsStale, refreshCommunityStats,
  runEngagementNudges, runTrialReminders, runWorkoutReminders,
} from "./pushJobs";
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { defineSecret } from "firebase-functions/params";
import * as admin from "firebase-admin";
import { GoogleGenAI } from "@google/genai";
import Stripe from "stripe";

// The named-database client and app init live in db.ts (shared with xp.ts and
// account.ts). Read the note there before touching it.
import { db, DATABASE_ID } from "./db";
export { awardXp, claimDayBonus, claimQuestChest, claimTrifecta } from "./xp";
export { deleteAccount } from "./account";
export { onPostLikeWritten, onPostCommentWritten, onPostCountersChanged } from "./postCounters";
export { searchFoods } from "./foodSearch";
export { createSquad, joinSquad, leaveSquad, manageSquad } from "./squads";
export { inviteFriendStreak, respondFriendStreak, endFriendStreak } from "./friendStreaks";
export { claimFriendQuest } from "./friendQuests";
// Tested reminders: tap tracking, daily per-arm results, admin report.
export { recordPushOpen, aggregateReminderExperiments, reminderExperimentsReport } from "./reminderExperiments";
export { onXpAwardedLeague, rolloverLeagues } from "./leagues";
// Learns each user's usual activity hour for the daily nudge (nudgeTiming.ts).
export { learnActivityHour } from "./nudgeLearning";
import { correctedTrialStart } from "./trialGuard";
// From the package entry, not admin.firestore.*: the emulator's binding of
// admin.firestore drops these statics.
import { Timestamp } from "firebase-admin/firestore";
import { runWeeklyRecaps } from "./recaps";

// Gemini key lives in Firebase Secret Manager (replaces the deprecated
// functions.config() runtime config, which sunsets March 2027). Set it with:
//   firebase functions:secrets:set GEMINI_API_KEY
const geminiApiKey = defineSecret("GEMINI_API_KEY");

// ---------------------------------------------------------------------------
// Stripe billing — hosted Checkout + Billing Portal + webhook.
//
// Secrets live in Secret Manager (set with `firebase functions:secrets:set`):
//   STRIPE_SECRET_KEY      — sk_live_… / sk_test_…
//   STRIPE_WEBHOOK_SECRET  — whsec_…  (from the webhook endpoint in Stripe)
//
// The free trial (TRIAL_DAYS) is APP-MANAGED and cardless (see lib/billing.ts), so we
// do NOT use Stripe's trial_period_days here — checkout charges immediately when
// the user chooses to subscribe. The webhook is the ONLY writer of billing
// fields on the user doc (admin SDK bypasses Firestore rules).
// ---------------------------------------------------------------------------
const GRACE_DAYS = 3;
/**
 * Length of the cardless trial, in days. MUST equal TRIAL_DAYS in
 * src/lib/billing.ts — proof:features asserts the two are equal.
 *
 * There were three copies of this number: 7 here (entitlement) and 6 in
 * sendTrialEndingReminders, which the 6->7 change missed. That reminder is the
 * single highest-leverage conversion push in the product and it was firing on
 * day 5 of 7 — "your trial ends tomorrow", two days early — and never again,
 * because trialEndingNotifiedAt makes it idempotent. One constant now.
 */
const TRIAL_DAYS = 7;
const DAY_MS = 86_400_000;
const stripeSecret = defineSecret("STRIPE_SECRET_KEY");
const stripeWebhookSecret = defineSecret("STRIPE_WEBHOOK_SECRET");

// Server-authoritative prices. The client only ever names a plan; the price id
// is resolved HERE, so a tampered request can never start checkout at an
// arbitrary price. Keep the amounts in sync with the display fallbacks in
// src/pages/Pro.tsx and the docs in BILLING.md.
const STRIPE_PRICE_BY_PLAN: Record<"monthly" | "yearly", string> = {
  monthly: "price_1Tu4a8CPnUsfeV9QUlYGWG7j", // $4.99 / month
  yearly: "price_1Tu4a9CPnUsfeV9QaheBo4Ls", // $60.10 / year
};

// Post-checkout redirects may only land on origins we own (or localhost dev).
// Anything else falls back to the hosted web app, closing the open-redirect
// hole where a crafted request bounces a paying user to an attacker's site.
const WEB_APP_ORIGIN = "https://gen-lang-client-0893216108.web.app";
const ALLOWED_REDIRECT = new RegExp(
  "^https://(gen-lang-client-0893216108\\.(web\\.app|firebaseapp\\.com)|localhost(:\\d+)?)(/|$)|" +
  "^http://localhost(:\\d+)?(/|$)",
);
const safeUrl = (url: unknown, fallbackPath: string): string =>
  typeof url === "string" && ALLOWED_REDIRECT.test(url) ? url : `${WEB_APP_ORIGIN}${fallbackPath}`;

// Shared secret RevenueCat sends in the Authorization header of its webhook (set
// it in the RevenueCat dashboard → project → Webhooks, and here via
// `firebase functions:secrets:set REVENUECAT_WEBHOOK_AUTH`). Guards the endpoint
// so only RevenueCat can grant entitlement.
const revenueCatAuth = defineSecret("REVENUECAT_WEBHOOK_AUTH");
// RevenueCat REST secret key (sk_...), lets syncSubscription find Play purchases
// whose webhook was missed (e.g. while the server was down).
const revenueCatSecretKey = defineSecret("REVENUECAT_SECRET_KEY");

const getStripe = (): Stripe | null => {
  const key = stripeSecret.value() || process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  return new Stripe(key, { apiVersion: "2024-12-18.acacia" as any });
};

// Map a Stripe subscription onto our user-doc billing fields and persist it.
const applySubscription = async (stripe: Stripe, sub: Stripe.Subscription) => {
  const customerId = sub.customer as string;
  const snap = await db.collection("users")
    .where("stripeCustomerId", "==", customerId).limit(1).get();
  if (snap.empty) {
    console.warn("applySubscription: no user for customer", customerId);
    return;
  }
  const ref = snap.docs[0].ref;

  const item = sub.items?.data?.[0];
  const interval = item?.price?.recurring?.interval;
  const plan = (sub.metadata?.plan as string) || (interval === "year" ? "yearly" : "monthly");
  const periodEndMs = sub.current_period_end ? sub.current_period_end * 1000 : null;

  // Entitlement decision lives server-side: premium while healthy or within grace.
  const entitledStatuses = ["active", "trialing"];
  const isEntitled = entitledStatuses.includes(sub.status);
  const isPastDue = sub.status === "past_due";

  const update: Record<string, any> = {
    subscriptionType: isEntitled || isPastDue ? "premium" : "free",
    subscriptionStatus: sub.status,
    plan,
    stripeSubscriptionId: sub.id,
    currentPeriodEnd: periodEndMs,
    cancelAtPeriodEnd: !!sub.cancel_at_period_end,
    subscriptionUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
  };
  // Past-due keeps Pro for a short dunning grace window, then the next Stripe
  // event (canceled/unpaid) flips it to free.
  update.graceUntil = isPastDue ? Date.now() + GRACE_DAYS * 86_400_000 : null;

  await ref.set(update, { merge: true });
};

export const createCheckoutSession = functions.https.onRequest(
  { ...INTERACTIVE, secrets: [stripeSecret] },
  async (req, res) => {
    res.set("Access-Control-Allow-Origin", "*");
    if (req.method === "OPTIONS") {
      res.set("Access-Control-Allow-Methods", "POST");
      res.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
      res.status(204).send("");
      return;
    }
    if (req.method !== "POST") { res.status(405).send("Method Not Allowed"); return; }

    const stripe = getStripe();
    if (!stripe) { res.status(500).json({ error: "Stripe not configured" }); return; }

    try {
      const authHeader = req.headers.authorization || "";
      const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
      if (!idToken) { res.status(401).json({ error: "Missing auth token" }); return; }
      const decoded = await admin.auth().verifyIdToken(idToken);
      const uid = decoded.uid;

      // SECURITY: the client's priceId is deliberately ignored — the plan name
      // maps to a server-side price so nobody can checkout at a price we didn't set.
      const { plan, successUrl, cancelUrl } = req.body || {};
      const planKey: "monthly" | "yearly" = plan === "yearly" ? "yearly" : "monthly";
      const priceId = STRIPE_PRICE_BY_PLAN[planKey];

      // Reuse the existing Stripe customer if we've seen this uid before
      const userDoc = await db.doc(`users/${uid}`).get();
      let customerId = userDoc.data()?.stripeCustomerId as string | undefined;
      if (!customerId) {
        const customer = await stripe.customers.create({
          email: decoded.email,
          metadata: { firebaseUid: uid },
        });
        customerId = customer.id;
        await db.doc(`users/${uid}`).set({ stripeCustomerId: customerId }, { merge: true });
      }

      const session = await stripe.checkout.sessions.create({
        mode: "subscription",
        customer: customerId,
        line_items: [{ price: priceId, quantity: 1 }],
        subscription_data: {
          metadata: { firebaseUid: uid, plan: planKey },
        },
        allow_promotion_codes: true,
        success_url: safeUrl(successUrl, "/pro?status=success"),
        cancel_url: safeUrl(cancelUrl, "/pro?status=cancelled"),
      });

      res.json({ url: session.url, id: session.id });
    } catch (err: any) {
      console.error("createCheckoutSession error:", err);
      res.status(500).json({ error: err?.message || "Checkout failed" });
    }
  });

// Stripe Billing Portal — lets a paying user manage/cancel their subscription.
export const createPortalSession = functions.https.onRequest(
  { ...INTERACTIVE, secrets: [stripeSecret] },
  async (req, res) => {
    res.set("Access-Control-Allow-Origin", "*");
    if (req.method === "OPTIONS") {
      res.set("Access-Control-Allow-Methods", "POST");
      res.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
      res.status(204).send("");
      return;
    }
    if (req.method !== "POST") { res.status(405).send("Method Not Allowed"); return; }

    const stripe = getStripe();
    if (!stripe) { res.status(500).json({ error: "Stripe not configured" }); return; }

    try {
      const authHeader = req.headers.authorization || "";
      const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
      if (!idToken) { res.status(401).json({ error: "Missing auth token" }); return; }
      const decoded = await admin.auth().verifyIdToken(idToken);
      const uid = decoded.uid;

      const userDoc = await db.doc(`users/${uid}`).get();
      const customerId = userDoc.data()?.stripeCustomerId as string | undefined;
      if (!customerId) { res.status(400).json({ error: "No billing account yet." }); return; }

      const { returnUrl } = req.body || {};
      const session = await stripe.billingPortal.sessions.create({
        customer: customerId,
        return_url: safeUrl(returnUrl, "/settings"),
      });
      res.json({ url: session.url });
    } catch (err: any) {
      console.error("createPortalSession error:", err);
      res.status(500).json({ error: err?.message || "Portal failed" });
    }
  });

// ---------------------------------------------------------------------------
// syncSubscription — "I paid but I'm still locked" fix. The app calls this after
// checkout and whenever the Pro page opens without Pro. It asks Stripe (and
// RevenueCat, when REVENUECAT_SECRET_KEY is set) directly, so a missed or
// delayed webhook can no longer leave a paying user locked out.
// ---------------------------------------------------------------------------
export const syncSubscription = functions.https.onRequest(
  { ...INTERACTIVE, secrets: [stripeSecret, revenueCatSecretKey] },
  async (req, res) => {
    res.set("Access-Control-Allow-Origin", "*");
    if (req.method === "OPTIONS") {
      res.set("Access-Control-Allow-Methods", "POST");
      res.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
      res.status(204).send(""); return;
    }
    try {
      const h = req.headers.authorization || "";
      if (!h.startsWith("Bearer ")) { res.status(401).json({ error: "Missing auth token" }); return; }
      const decoded = await admin.auth().verifyIdToken(h.slice(7));
      const uid = decoded.uid;
      const ref = db.doc(`users/${uid}`);
      let pro = false;

      // 1) Stripe — by stored customer id, else by the VERIFIED account email.
      const stripe = getStripe();
      if (stripe) {
        let customerId = (await ref.get()).data()?.stripeCustomerId as string | undefined;
        if (!customerId && decoded.email && decoded.email_verified) {
          const found = await stripe.customers.list({ email: decoded.email, limit: 1 });
          customerId = found.data[0]?.id;
          if (customerId) await ref.set({ stripeCustomerId: customerId }, { merge: true });
        }
        if (customerId) {
          const subs = await stripe.subscriptions.list({ customer: customerId, status: "all", limit: 5 });
          const best = subs.data.find((x) => ["active", "trialing", "past_due"].includes(x.status)) || subs.data[0];
          if (best) { await applySubscription(stripe, best); pro = ["active", "trialing", "past_due"].includes(best.status); }
        }
      }

      // 2) Google Play via RevenueCat REST (appUserID === Firebase uid).
      const rcKey = (revenueCatSecretKey.value() || process.env.REVENUECAT_SECRET_KEY || "").trim();
      if (!pro && rcKey) {
        const r = await fetch(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(uid)}`,
          { headers: { Authorization: `Bearer ${rcKey}` } });
        if (r.ok) {
          // Entitlement id in the RC dashboard is "fitflow Pro" (not "pro"), so
          // accept ANY entitlement that is still active.
          const ents = Object.values((await r.json())?.subscriber?.entitlements || {}) as any[];
          const live = ents.filter((e) => !e?.expires_date || Date.parse(e.expires_date) > Date.now());
          const ent = live.sort((a, b) => Date.parse(b.expires_date || "9999") - Date.parse(a.expires_date || "9999"))[0];
          const exp = ent?.expires_date ? Date.parse(ent.expires_date) : null;
          if (ent) {
            pro = true;
            await ref.set({
              subscriptionType: "premium", subscriptionStatus: "active", billingSource: "play",
              plan: /year|annual/i.test(ent.product_identifier || "") ? "yearly" : "monthly",
              currentPeriodEnd: exp, cancelAtPeriodEnd: false, graceUntil: null,
              subscriptionUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
            }, { merge: true });
          }
        }
      }
      res.json({ pro });
    } catch (err: any) {
      console.error("syncSubscription error:", err);
      res.status(500).json({ error: "sync failed" });
    }
  });

export const stripeWebhook = functions.https.onRequest(
  { ...PAYMENTS, secrets: [stripeSecret, stripeWebhookSecret] },
  async (req, res) => {
    const stripe = getStripe();
    const webhookSecret = stripeWebhookSecret.value() || process.env.STRIPE_WEBHOOK_SECRET;
    if (!stripe || !webhookSecret) { res.status(500).send("Stripe not configured"); return; }

    const sig = req.headers["stripe-signature"] as string;
    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent((req as any).rawBody, sig, webhookSecret);
    } catch (err: any) {
      console.error("Webhook signature failed:", err?.message);
      res.status(400).send(`Webhook Error: ${err?.message}`);
      return;
    }

    try {
      switch (event.type) {
        case "checkout.session.completed": {
          const session = event.data.object as Stripe.Checkout.Session;
          if (session.subscription) {
            const sub = await stripe.subscriptions.retrieve(session.subscription as string);
            await applySubscription(stripe, sub);
          }
          break;
        }
        case "customer.subscription.created":
        case "customer.subscription.updated":
        case "customer.subscription.deleted": {
          await applySubscription(stripe, event.data.object as Stripe.Subscription);
          break;
        }
        case "invoice.payment_failed": {
          const invoice = event.data.object as Stripe.Invoice;
          if ((invoice as any).subscription) {
            const sub = await stripe.subscriptions.retrieve((invoice as any).subscription as string);
            await applySubscription(stripe, sub);
          }
          break;
        }
      }
      res.json({ received: true });
    } catch (err: any) {
      console.error("Webhook handler error:", err);
      res.status(500).send("Internal");
    }
  });

// ---------------------------------------------------------------------------
// Gemini proxy — holds the API key server-side so it never ships in the client
// bundle. Every Gemini-backed feature routes through here when the client has
// VITE_GEMINI_PROXY_URL set. Mirrors the client model cascade and per-action
// fallbacks so behavior is identical to the legacy direct-SDK path.
// ---------------------------------------------------------------------------

// Free-tier quota is enforced PER MODEL (5 req/min/model). Cascading across
// models that each carry an independent quota bucket multiplies real-AI
// throughput ~4x before anything degrades to a heuristic reply. (Keep this list
// in sync with MODELS in src/services/geminiService.ts.)
const GEMINI_MODELS = [
  "gemini-2.5-flash",
  "gemini-flash-latest",
  "gemini-2.5-flash-lite",
  "gemini-flash-lite-latest",
];

// Per-uid sliding-window rate limit. In-memory, so it's per-instance rather
// than global — but each instance still caps a hot loop or scripted abuse hard,
// with zero Firestore reads. 120/min comfortably clears live form-check framing.
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 120;
const rateBuckets = new Map<string, number[]>();
const rateLimited = (uid: string): boolean => {
  const now = Date.now();
  const hits = (rateBuckets.get(uid) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (hits.length >= RATE_LIMIT_MAX) { rateBuckets.set(uid, hits); return true; }
  hits.push(now);
  if (rateBuckets.size > 10_000) rateBuckets.clear(); // memory ceiling
  rateBuckets.set(uid, hits);
  return false;
};

// Clamp client-supplied strings before they reach a prompt: bounds Gemini token
// spend and keeps a hostile client from stuffing megabytes into the template.
const clip = (v: unknown, max: number): string => String(v ?? "").slice(0, max);

const isRetryable = (e: any): boolean => {
  const s = Number(e?.status ?? e?.code);
  if (s === 429 || s === 500 || s === 503) return true;
  const msg = String(e?.message || e || "");
  return /RESOURCE_EXHAUSTED|quota|rate|unavailable|overloaded|deadline|timeout|network|fetch/i.test(msg);
};

const safeJsonParse = (text: string, fallback: any) => {
  try {
    return JSON.parse(text.replace(/```json|```/g, "").trim());
  } catch {
    return fallback;
  }
};

// One pass over the model cascade. Returns trimmed text, or null if every model
// failed. Retryable (quota/transient) errors advance to the next model; hard
// errors stop. Never throws.
const MODEL_CALL_TIMEOUT_MS = 15_000; // a 7-day meal plan takes a while
// Quick-add is a tiny JSON task the user waits on: lite models first (fastest,
// separate quota), and each model gets 6 s, not 15, before the next is tried.
const FAST_MODELS = [
  "gemini-2.5-flash-lite",
  "gemini-flash-lite-latest",
  "gemini-2.5-flash",
  "gemini-flash-latest",
];
const FAST_CALL_TIMEOUT_MS = 6_000;

// Models found to reject thinkingConfig (400) — called without it from then on.
const noThinkingConfig = new Set<string>(["gemini-flash-lite-latest", "gemini-flash-latest"]);

const cascadeOnce = async (
  ai: GoogleGenAI, contents: any, deadline = Infinity,
  { models = GEMINI_MODELS, callTimeoutMs = MODEL_CALL_TIMEOUT_MS }: { models?: string[]; callTimeoutMs?: number } = {},
): Promise<string | null> => {
  for (const model of models) {
    if (Date.now() >= deadline) return null;
    if (modelIsCooling(model)) continue;
    // thinkingBudget 0 skips the 2.5-family "thinking" pass — the proxy's
    // short structured tasks don't need it and it costs seconds of latency.
    // The "-latest" aliases now point at newer models that reject that
    // setting with 400 INVALID_ARGUMENT, so those get no thinking config.
    const call = (withThinkingOff: boolean) => ai.models.generateContent({
      model, contents,
      config: {
        ...(withThinkingOff ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
        // One hung model must not hold a server slot until the function dies.
        abortSignal: AbortSignal.timeout(Math.max(1, Math.min(callTimeoutMs, deadline - Date.now()))),
      },
    });
    try {
      let resp;
      try {
        resp = await call(!noThinkingConfig.has(model));
      } catch (e: any) {
        if (Number(e?.status ?? e?.code) !== 400 || noThinkingConfig.has(model)) throw e;
        noThinkingConfig.add(model); // remembered for the life of the instance
        resp = await call(false);
      }
      const text = (resp.text || "").trim();
      if (text) return text;
    } catch (e: any) {
      console.warn(`Gemini ${model} failed:`, e?.status || "", String(e?.message || e).slice(0, 80));
      if (isQuotaError(e)) coolModel(model);
      // A 400 from one model (a setting it doesn't take) says nothing about the
      // others: move on. Stopping here left the rest of the cascade unused.
    }
  }
  return null;
};

// Retrying variant for user-facing text (the coach): if the whole cascade is
// momentarily exhausted, back off and sweep again before giving up.
const cascadeText = async (
  ai: GoogleGenAI,
  contents: any,
  { retries = 1, minChars = 1, backoffMs = 600, deadline = Infinity }: { retries?: number; minChars?: number; backoffMs?: number; deadline?: number } = {},
): Promise<string | null> => {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const text = await cascadeOnce(ai, contents, deadline);
    if (text && text.length >= minChars) return text;
    if (attempt < retries) await new Promise((r) => setTimeout(r, backoffMs * (attempt + 1)));
  }
  return null;
};

/**
 * Server-side "is this user Pro?", mirroring lib/billing on the client.
 *
 * Trial OR paid OR the launch-giveaway flag. Deliberately fail-CLOSED on any
 * error: an unreadable profile must not hand out paid AI. Kept small and
 * dependency-free rather than importing the client module, which is bundled
 * for the browser.
 */
const CREATOR_EMAILS = ["yugentiran2011@gmail.com"];

const isProUid = async (uid: string): Promise<boolean> => {
  if (process.env.ALL_FEATURES_FREE === "true") return true;
  // The creator: every feature free. Uses the VERIFIED auth email, never the
  // client-writable profile field.
  try {
    const user = await admin.auth().getUser(uid);
    if (user.emailVerified && CREATOR_EMAILS.includes((user.email || "").toLowerCase())) return true;
  } catch { /* fall through to the normal checks */ }
  try {
    const snap = await db.doc(`users/${uid}`).get();
    if (!snap.exists) return false;
    const u = snap.data() as any;

    const now = Date.now();

    // Mirrors computeEntitlement() in src/lib/billing.ts branch for branch.
    // Any divergence here is a hole: this is the only check a modified client
    // cannot skip, so it must never be MORE permissive than the UI gate.
    if (u.subscriptionType === "premium") {
      const status = u.subscriptionStatus;
      if (status === "past_due") {
        // Dunning: entitled only inside the explicit grace window. This used to
        // fall through to an unconditional `return true`, so a subscription
        // whose payment had failed kept unlimited Gemini calls forever — the
        // exact spend control this function exists to enforce.
        const graceUntil = toMillisServer(u.graceUntil);
        if (graceUntil != null && now < graceUntil) return true;
      } else if (status === "canceled") {
        // Cancelled but paid through the end of the period.
        const periodEnd = toMillisServer(u.currentPeriodEnd);
        if (periodEnd != null && now < periodEnd) return true;
      } else if (status === "expired") {
        // Never entitled by the paid branch; may still be inside a trial below.
      } else {
        // 'active', 'trialing', undefined (legacy) -> trust the premium flag.
        return true;
      }
    }

    // Trial is measured from trialStartedAt ONLY, as on the client. Falling back
    // to createdAt would hand a trial to legacy accounts whose UI is locked.
    const started = toMillisServer(u.trialStartedAt);
    if (started != null && now < started + TRIAL_DAYS * DAY_MS) return true;
    return false;
  } catch {
    return false;
  }
};

const toMillisServer = (v: any): number | null => {
  if (!v) return null;
  if (typeof v?.toMillis === "function") return v.toMillis();
  if (typeof v?._seconds === "number") return v._seconds * 1000;
  if (typeof v === "number") return v;
  const t = Date.parse(String(v));
  return Number.isFinite(t) ? t : null;
};

// ---------------------------------------------------------------------------
// Public profile mirror — the fix for a blanket `allow get, list: if isSignedIn()`
// on /users/{userId}.
//
// Leaderboards and the community count need to read OTHER people's documents.
// Firestore rules cannot filter fields: a rule that permits the read permits the
// WHOLE document. So every signed-in user could read every other user's age,
// weight, healthConditions (special-category health data), email, fcmToken and
// Stripe customer id, because four screens wanted a name and a score.
//
// This mirrors ONLY the fields a leaderboard renders into a separate collection
// that is world-readable to signed-in users and writable by nobody but this
// function. /users/{userId} is now owner-only.
//
// The whitelist is deliberately an ALLOW-list, not a deny-list: a new sensitive
// field added to the user doc is private by default and cannot leak by omission.
// ---------------------------------------------------------------------------
const PUBLIC_PROFILE_FIELDS = [
  "displayName", // shown on the leaderboard row
  "photoURL",    // avatar
  "points",      // XP, the leaderboard sort key
  "streak",      // "N day streak" on the row
  "level",       // shared game stat
  "goal",        // Home counts athletes sharing your goal (one of four coarse values)
] as const;

const publicViewOf = (u: Record<string, any>): Record<string, any> => {
  const out: Record<string, any> = {};
  for (const f of PUBLIC_PROFILE_FIELDS) if (u[f] !== undefined) out[f] = u[f];
  // "Show my streak to friends" off (Friends screen, users.shareStreak) hides
  // the streak here too: hiding it from friends while strangers still see it on
  // the leaderboard would make the switch a lie. Absent = shared, as before.
  if (u.shareStreak === false) delete out.streak;
  // The streak is still computed on the device (it has to work offline), so the
  // client can write any number. Points and level are server-written since
  // v1.6.2 (see xp.ts); the streak is clamped here instead: nobody can have
  // been active on more days than their account has existed.
  if (typeof out.streak === "number") {
    const created = u.createdAt?.toMillis ? u.createdAt.toMillis() : null;
    const maxDays = created ? Math.floor((Date.now() - created) / 86_400_000) + 1 : 1;
    out.streak = Math.max(0, Math.min(Math.floor(out.streak), maxDays));
  }
  return out;
};

/**
 * Region of the named Firestore database (see DATABASE_ID above).
 *
 * A v2 Firestore trigger MUST run in the same region as the database it
 * listens to — it cannot be deployed anywhere else. Leaving the region off
 * does not make it "figure it out": the CLI resolves the function to the
 * us-central1 default, then compares that against the live asia-southeast1
 * instance, decides the real function is an orphan, and aborts every deploy
 * with:
 *
 *   Error: The following functions are found in your project but do not exist
 *   in your local source code: syncPublicProfile(asia-southeast1)
 *
 * which blocked ALL function deploys (v1.5.1 through v1.5.3 shipped with
 * stale functions because of it). The tempting "fix" the CLI suggests —
 * `firebase functions:delete syncPublicProfile` — is wrong: it deletes a
 * correctly-placed trigger, and the replacement cannot deploy to us-central1
 * anyway because the database is not there.
 *
 * Keep this in step with the database location. If the database ever moves,
 * this moves with it.
 */
const DATABASE_REGION = "asia-southeast1";

export const syncPublicProfile = onDocumentWritten(
  { ...USER_TRIGGER, document: "users/{uid}", database: DATABASE_ID, region: DATABASE_REGION },
  async (event) => {
    const uid = event.params.uid;
    const after = event.data?.after;
    const ref = db.doc(`public_profiles/${uid}`);

    // Deleted user -> the mirror must go too, or a deleted account keeps
    // appearing on the leaderboard forever.
    if (!after?.exists) {
      await ref.delete().catch(() => {});
      return;
    }

    const data = after.data() as Record<string, any>;

    // A brand-new profile document: make sure its trial clock is not a second
    // one (see trialGuard.ts). Only on create, so this costs one account lookup
    // per sign-up and nothing on the thousands of writes that follow.
    if (!event.data?.before?.exists && data.trialStartedAt) {
      try {
        const account = await admin.auth().getUser(uid);
        const fixed = correctedTrialStart(
          toMillisServer(data.trialStartedAt),
          Date.parse(account.metadata.creationTime),
        );
        if (fixed != null) {
          await db.doc(`users/${uid}`).update({
            trialStartedAt: Timestamp.fromMillis(fixed),
          });
          console.warn("trial clock restored to account creation for", uid);
        }
      } catch (e: any) {
        // No sign-in account behind this document (a seeded or test profile):
        // nothing to compare against, so leave it.
        if (e?.code !== "auth/user-not-found") console.error("trial guard failed for", uid, e);
      }
    }

    // Keep the fields the scheduled push jobs select on (see pushJobs.ts). The
    // equality check is what stops this write re-triggering itself forever.
    const push = pushFieldsFor(data);
    if (pushFieldsStale(data)) {
      await db.doc(`users/${uid}`).update(push).catch((e) => {
        console.error("push fields update failed for", uid, e);
      });
    }

    const next = publicViewOf(data);
    // Skip the write when nothing public changed. Without this, every step
    // sync and every meal log would rewrite the mirror and re-trigger nothing
    // useful — just cost.
    const before = event.data?.before;
    if (before?.exists) {
      const prev = publicViewOf(before.data() as Record<string, any>);
      if (JSON.stringify(prev) === JSON.stringify(next)) return;
    }
    await ref.set(next, { merge: false }).catch((e) => {
      console.error("public profile mirror failed for", uid, e);
    });
  },
);

// Keep in step with the switch in geminiProxy.
const PROXY_ACTIONS = new Set([
  "estimateCalories", "analyzeMealImage", "analyzeNutritionLabel", "analyzeFormFrame",
  "generateWorkoutPlan", "generateMealPlan", "getRecipe", "swapMeal", "dailyChallenge",
  "getAICoachInsight", "askCoach", "generateWeeklyRecap", "quickAdd", "coachBriefing",
  "decomposeMeal", "reviewFormPhoto",
]);

// The model only names the ingredients and estimates grams. The app looks up
// per-100 g values and does every calorie sum itself (src/lib/mealMath.ts).
// Keep in step with DECOMPOSE_PROMPT in src/services/geminiService.ts.
const decomposePrompt = (source: string, hint: string): string =>
  `You split a meal into ingredients so a nutrition app can calculate the calories itself.
${source}${hint ? `\nThe user adds this hint about what is in it: "${hint}"` : ""}
List every distinct food actually eaten as a plain generic ingredient name (e.g. "white rice", "coconut rice", "fried chicken", "sambal", "fried anchovies", "peanuts", "cucumber", "boiled egg", "yellow noodles", "curry gravy", "teh tarik").
For each, estimate the edible weight in grams of the portion described or shown (cooked weight for cooked food, ml for drinks). If no amount is given, use one typical serving.
Typical weights for ONE person, unless the description says large, double or shared: a plate of cooked rice or noodles 150-250 g; cooked pasta 180-250 g; a bowl of soup, gravy or curry sauce 120-250 g; one egg 50 g; a palm-sized piece of meat or fish 80-150 g; a slice of bread 30-40 g; a fast-food burger 110-220 g; a slice of pizza 100-130 g. Do not inflate portions; when unsure between two weights, give the lower typical one.
Do NOT list cooking oil as an item; report how each item was cooked in "method" instead.
Do NOT give calorie totals and do NOT add anything up.
"confidence" (0 to 1) is how sure you are the item is there AND the weight is right.
"per_100g" is the generic reference nutrition per 100 g of that food; the app uses it only if its own database lacks the food.
Set "obscured" to true if important ingredients are hidden or unclear (covered in sauce, wrapped, blurry, vague description).
Return ONLY valid JSON, no markdown:
{"items":[{"ingredient_name":string,"estimated_grams":number,"confidence":number,"method":"raw"|"boiled"|"grilled"|"fried"|"stir_fried"|"saucy","per_100g":{"kcal":number,"protein":number,"carbs":number,"fat":number}}],"obscured":boolean}
If there is no food, return {"items":[],"obscured":true}.`;
const MAX_IMAGE_CHARS = 10_000_000; // about 7.5 MB of image
/** Form-check images: the app sends a canvas JPEG; nothing else is forwarded to the model. */
const FORM_IMAGE_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const FORM_IMAGE_ACTIONS = new Set(["analyzeFormFrame", "reviewFormPhoto"]);

export const geminiProxy = functions.https.onRequest(
  { ...AI_PROXY, secrets: [geminiApiKey] },
  async (req, res) => {
  res.set("Access-Control-Allow-Origin", "*");
  if (req.method === "OPTIONS") {
    res.set("Access-Control-Allow-Methods", "POST");
    res.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.status(204).send("");
    return;
  }
  if (req.method !== "POST") {
    res.status(405).send("Method Not Allowed");
    return;
  }

  // Auth: only signed-in FitFlow users may spend Gemini quota. The client
  // attaches its Firebase ID token (see setGeminiAuthTokenSupplier in
  // src/services/geminiService.ts); anonymous internet traffic gets 401.
  let callerUid: string;
  try {
    const authHeader = String(req.headers.authorization || "");
    const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
    if (!idToken) { res.status(401).json({ error: "Missing auth token" }); return; }
    callerUid = (await admin.auth().verifyIdToken(idToken)).uid;
  } catch {
    res.status(401).json({ error: "Invalid auth token" });
    return;
  }
  if (rateLimited(callerUid)) {
    res.status(429).json({ error: "Too many requests — slow down." });
    return;
  }

  try {
    const { action, payload = {} } = req.body || {};

    // An unknown action costs nothing, so it must not use up anyone's allowance.
    if (!PROXY_ACTIONS.has(action)) {
      res.status(400).json({ error: "Invalid action" });
      return;
    }
    // A photo this big is not a phone camera frame; it would only burn tokens.
    if (typeof payload.base64Image === "string" && payload.base64Image.length > MAX_IMAGE_CHARS) {
      res.status(413).json({ error: "Image too large" });
      return;
    }
    // Form-check images: only these three types (no type means JPEG), refused
    // before any allowance is used.
    if (FORM_IMAGE_ACTIONS.has(action) && payload.mimeType !== undefined && !FORM_IMAGE_MIME.has(payload.mimeType)) {
      res.status(400).json({ error: "Unsupported image type" });
      return;
    }

    // Every model just said it is over quota: answer now rather than hold a slot
    // for a request that can't succeed. The app falls back to built-in answers.
    const wait = secondsUntilAnyModel(GEMINI_MODELS);
    if (wait > 0) {
      res.set("Retry-After", String(wait));
      res.status(503).json({ error: "AI is busy", code: "ai_busy" });
      return;
    }

    const isPro = await isProUid(callerUid);

    // Coach chat is Pro-only, and it is the one action with open-ended cost:
    // a client-side gate is a UI convenience, not a spend control. Entitlement
    // is recomputed here from the user doc the webhooks own, so a modified
    // client or a replayed request cannot buy Gemini calls on the free tier.
    // Coach chat: Pro is unlimited (within the normal call allowance); free
    // users get AI_FREE_COACH_PER_DAY messages, counted server-side in the same
    // transactional allowance doc, so a modified client cannot exceed it.
    const freeCoach = action === "askCoach" && !isPro;
    const allowanceKind = freeCoach ? "coach"
      : action === "analyzeFormFrame" || action === "reviewFormPhoto" ? "frame" : action === "coachBriefing" ? "briefing" : "call";
    const refusal = await checkAiAllowance(
      callerUid, allowanceKind, isPro, undefined, undefined, action === "coachBriefing",
    );
    if (refusal && freeCoach && refusal === "daily_limit") {
      res.status(402).json({ error: "Free coach messages used for today", code: "coach_trial_used" });
      return;
    }
    if (refusal) {
      res.set("Retry-After", refusal === "global_limit" ? "3600" : "21600");
      res.status(429).json({ error: "Today's AI limit is reached", code: refusal });
      return;
    }

    // The allowance is taken above, before the models run. If they never answer
    // (all over quota, timed out) or the request errors, give it back once the
    // response is sent, so a failure doesn't cost a free user one of their few
    // daily messages.
    let noAnswer = false;
    res.on("finish", () => {
      if (noAnswer || res.statusCode >= 500) void refundAiAllowance(callerUid, allowanceKind);
    });

    const apiKey = geminiApiKey.value() || process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error("Gemini API key is not configured in Firebase");
    const ai = new GoogleGenAI({ apiKey });
    // Stops retries a little before the app's own 25 s abort.
    const deadline = Date.now() + 22_000;

    // Run the cascade and parse JSON, falling back to the given shape on any
    // failure so the client always receives usable structured content.
    const json = async (contents: any, fallback: any) => {
      const text = await cascadeOnce(ai, contents, deadline);
      if (!text) noAnswer = true;
      return text ? safeJsonParse(text, fallback) : fallback;
    };
    const vision = (base64Image: string, mimeType: string, text: string) => ({
      parts: [
        { inlineData: { data: base64Image, mimeType: mimeType || "image/jpeg" } },
        { text },
      ],
    });

    switch (action) {
      case "estimateCalories": {
        const out = await json(
          `Analyze this food and return ONLY valid JSON.
Format: {"name": string, "calories": number, "protein": number, "carbs": number, "fats": number}
Food: "${clip(payload.description, 500)}"`,
          { name: clip(payload.description, 100), calories: 0, protein: 0, carbs: 0, fats: 0 },
        );
        res.json(out);
        return;
      }

      case "analyzeMealImage": {
        const out = await json(
          vision(payload.base64Image, payload.mimeType, `You are FitFlow's nutrition AI. Your top priority is an accurate CALORIE and macro estimate for a fitness user.
Look at the photo. Identify the dish even if it is a mixed bowl, soup or noodle dish (e.g. ramen, laksa, pho, nasi lemak, curry, salad).
Estimate the visible PORTION (bowl/plate size, how full) and give totals for the WHOLE portion shown, including broth, oil, toppings and sides.
Never answer 0 calories if any food is visible; give your best realistic estimate.
Return ONLY valid JSON, no markdown:
{"name": string, "calories": number, "protein": number, "carbs": number, "fats": number}`),
          { name: "Unknown meal", calories: 0, protein: 0, carbs: 0, fats: 0 },
        );
        res.json(out);
        return;
      }

      case "analyzeNutritionLabel": {
        const out = await json(
          vision(payload.base64Image, payload.mimeType, `You are reading a packaged-food photo (a barcode/product or its nutrition label).
Identify the product and return its nutrition PER 100g (or per 100ml). If the label only shows per-serving values, convert to per-100g using the stated serving size.
Return ONLY valid JSON, no markdown:
{"name": string, "brand": string, "calories": number, "protein": number, "carbs": number, "fats": number}
If you genuinely cannot determine any nutrition, return {"calories": 0}.`),
          { calories: 0 },
        );
        res.json(out);
        return;
      }

      case "analyzeFormFrame": {
        const exercise = clip(payload.exerciseName, 100);
        const out = await json(
          vision(payload.base64Image, payload.mimeType, `You are an elite strength coach. Analyze ONLY this exact frame for ${exercise} form.
Return ONLY valid JSON, no markdown:
{"exercise":"${exercise}","rating":<1-10 form score>,"status":"good"|"fix"|"danger","cue":"<single short coaching cue, max 12 words, imperative voice>","details":"<one optional secondary detail, max 18 words>"}
If no person visible, return rating 0 status "fix" cue "Step into frame so I can see your full body."${languageLineAfter(payload.language)}`),
          { exercise, rating: 0, status: "fix", cue: "Show your full body for a check." },
        );
        res.json(out);
        return;
      }

      // One still from the Train session's form check, sent once and never
      // stored. Keep the prompt in step with formReviewPrompt in
      // src/services/geminiService.ts; the app parses the answer with
      // parseFormReview (src/lib/formReview.ts).
      case "reviewFormPhoto": {
        const exercise = clip(payload.exerciseName, 100);
        const pose = clip(payload.pose, 400);
        const out = await json(
          vision(payload.base64Image, payload.mimeType, `You are an expert strength coach reviewing ONE still photo of a person doing ${exercise}, taken mid-rep.
On-device pose measurements (approximate): ${pose}.
Return ONLY valid JSON, no markdown:
{"score":<integer 1-10 form score>,"good":["<what is already good, max 10 words>"],"improve":["<one concrete coaching cue, imperative voice, max 12 words>"]}
Give 1 to 3 items in "good" and 1 to 3 in "improve". Be specific to what is visible. Never comment on body shape, weight, clothing or appearance.
If no person is visible, return {"score":0,"good":[],"improve":["Step back so your whole body is in the photo."]}${languageLineAfter(payload.language)}`),
          { score: 0, good: [], improve: [] },
        );
        res.json(out);
        return;
      }

      case "generateWorkoutPlan": {
        const ctx = payload.userHistory?.length
          ? clip(JSON.stringify(payload.userHistory.slice(-3)), 2000) : "Starting fresh.";
        const out = await json(
          `Generate a workout for goal: ${clip(payload.userGoals, 300)}. Context: ${ctx}.
Return ONLY valid JSON: {"title": string, "description": string, "type": string,
"exercises": [{"id": string, "name": string}]}`,
          { title: "", description: "", type: "", exercises: [] },
        );
        res.json(out);
        return;
      }

      case "generateMealPlan": {
        const out = await json(
          `Generate a 7-day meal plan. Preferences: ${clip(payload.dietaryPreferences, 300)}. Target: ${Number(payload.kCalTarget) || 2000} kcal/day.${languageLineAfter(payload.language)}
Return ONLY a valid JSON array of 7 objects:
[{"day": string, "breakfast": string, "lunch": string, "dinner": string, "snack": string, "calories": number}]`,
          [],
        );
        res.json(out);
        return;
      }

      case "getRecipe": {
        const out = await json(
          `Healthy recipe for "${clip(payload.mealName, 200)}".${languageLineAfter(payload.language)} Return ONLY valid JSON:
{"ingredients": string[], "instructions": string[], "prepTime": string, "protein": number, "carbs": number, "fats": number}`,
          null,
        );
        res.json(out);
        return;
      }

      case "swapMeal": {
        const out = await json(
          `Suggest ONE alternative meal that replaces "${clip(payload.original, 200)}". Reason: ${clip(payload.reason, 300)}. Preferences: ${clip(payload.dietaryPreferences, 300)}. Do NOT return "${clip(payload.original, 200)}" — return a different dish.
Return ONLY valid JSON: {"name": string, "calories": number, "protein": number, "carbs": number, "fats": number, "why": string}${languageLineAfter(payload.language)}`,
          {},
        );
        res.json(out);
        return;
      }

      case "dailyChallenge": {
        const p = payload.profile || {};
        const out = await json(
          `Generate ONE specific, doable daily fitness micro-challenge for someone with goal "${clip(p.goal, 100) || "general fitness"}".
Pick something they can finish in a single day. Vary the category. Never mention streaks or day counts in the text.
${unitsPromptLine(p.units)}${languageLineAfter(payload.language)}
Return ONLY valid JSON: {"title":"<8 words max>","description":"<one short sentence>","target":<number>,"unit":"<short unit string>","category":"movement"|"nutrition"|"recovery"|"mindfulness"}`,
          { title: "Move 30 minutes", description: "Any sustained movement — walk, lift, ride.", target: 30, unit: "minutes", category: "movement" },
        );
        res.json(out);
        return;
      }

      case "getAICoachInsight": {
        const text = await cascadeText(
          ai,
          `You are an elite fitness AI. Give ONE sharp, motivational insight (max 20 words) based on:
Calories today: ${Number(payload.calories) || 0}, Water: ${Number(payload.water) || 0}ml, Workouts: ${Number(payload.workouts) || 0}, Streak: ${Number(payload.streak) || 0} days.${languageLineAfter(payload.language)}
Return ONLY plain text, no JSON.`,
          { deadline },
        );
        if (!text) noAnswer = true;
        res.json({ text: (text || "").replace(/[*_`#]/g, "").trim() });
        return;
      }

      case "askCoach": {
        const profile = payload.profile || {};
        const history: { role: string; text: string }[] = Array.isArray(payload.history) ? payload.history : [];
        const transcript = history.slice(-8).map((m) => `${m.role === "user" ? "User" : "Coach"}: ${clip(m.text, 400)}`).join("\n");
        const text = await cascadeText(
          ai,
          `You are FitFlow Coach — an expert in strength training, nutrition, recovery, and behavior change.
The user's goal is ${clip(profile.goal, 100) || "general fitness"}. Weight: ${Number(profile.weight) || "n/a"}kg. Age: ${Number(profile.age) || "n/a"}.
Be direct, practical, and motivating. Reply in 2–4 sentences. Use plain language, no markdown, no emojis.
Accuracy rules: when you compare foods or give calories/macros, use standard USDA-style values per stated portion and name the portion (e.g. "a medium potato, ~160 kcal"). If you are not sure, say it is an estimate. Never invent a number to sound confident. If the message includes "FitFlow app data for today", treat it as the user's real log and use it.
${unitsPromptLine(profile.units)}${languageLineAfter(payload.language)}

${transcript ? "Conversation so far:\n" + transcript + "\n\n" : ""}User: ${clip(payload.message, 2000)}
Coach:`,
          { retries: 1, minChars: 15, deadline },
        );
        // Strip stray markdown and apply the same substance gate the client used.
        // An empty string tells the client to use its on-device heuristic reply.
        const clean = (text || "").replace(/[*_`#]/g, "").trim();
        if (clean.length < 15) noAnswer = true;
        res.json({ text: clean.length >= 15 ? clean : "" });
        return;
      }

      case "generateWeeklyRecap": {
        const out = await json(
          `You are an elite performance coach writing a friendly weekly recap.
Goal: ${clip(payload.goal, 100) || "general fitness"}. This week:
- ${Number(payload.workouts) || 0} workouts, ${Number(payload.workoutMinutes) || 0} active minutes
- ${Number(payload.caloriesBurned) || 0} kcal burned, ${Number(payload.caloriesConsumed) || 0} consumed
- ${Number(payload.waterMl) || 0}ml water, ${Number(payload.sleepHours) || 0} hours sleep
- ${Number(payload.streak) || 0}-day streak${payload.topExercise ? `, top exercise: ${clip(payload.topExercise, 100)}` : ""}
${unitsPromptLine(payload.units)}${languageLineAfter(payload.language)}

Return ONLY valid JSON, no markdown:
{"headline":"<≤8 word title>","highlight":"<1-2 sentence summary in plain English, sentence case>","win":"<1 short positive observation>","focus":"<one thing to focus on next week, plain language>","nextStep":"<one specific action they can take Monday>"}
Tone: warm, direct, like a real human coach. No emojis.`,
          {
            headline: "A solid week of work.",
            highlight: "You showed up and put in real effort this week. Keep that momentum.",
            win: "Consistency built more progress than any single session.",
            focus: "Hydration — small daily wins compound.",
            nextStep: "Set a 10am hydration alarm and refill once before lunch.",
          },
        );
        res.json(out);
        return;
      }

      case "quickAdd": {
        const fastText = await cascadeOnce(ai,
          `Parse this meal description into individual food items with realistic nutrition.
Description: "${clip(payload.text, 500)}"
Estimate macros for the quantity stated; default to a typical single serving when no quantity is given.
Return ONLY a valid JSON array (no markdown):
[{"name":string,"calories":number,"protein":number,"carbs":number,"fats":number}]
If you cannot parse any food, return [].`,
          deadline,
          { models: FAST_MODELS, callTimeoutMs: FAST_CALL_TIMEOUT_MS },
        );
        if (!fastText) noAnswer = true;
        const out = fastText ? safeJsonParse(fastText, []) : [];
        res.json(Array.isArray(out) ? out.slice(0, 20) : []);
        return;
      }

      case "decomposeMeal": {
        const hint = clip(payload.hint, 60).replace(/["\\\r\n]/g, " ").trim();
        const hasImage = typeof payload.base64Image === "string" && payload.base64Image.length > 0;
        const text = hasImage
          // Photos keep the accurate cascade: portion size is the whole game.
          ? await cascadeOnce(ai, vision(payload.base64Image, payload.mimeType,
            decomposePrompt("The meal is in the photo. Judge portion size from the plate or bowl.", hint)), deadline)
          : await cascadeOnce(ai,
            decomposePrompt(`Meal description: "${clip(payload.text, 500).replace(/"/g, "'")}"`, hint),
            deadline,
            { models: FAST_MODELS, callTimeoutMs: FAST_CALL_TIMEOUT_MS },
          );
        if (!text) noAnswer = true;
        const out = text ? safeJsonParse(text, null) : null;
        const items = Array.isArray(out?.items) ? out.items.slice(0, 15) : Array.isArray(out) ? out.slice(0, 15) : [];
        // ok:false = the model never answered; the app falls back to its older paths.
        res.json({ ok: !!out, items, obscured: out?.obscured === true });
        return;
      }

      case "coachBriefing": {
        const base = boundBriefing(payload.base);
        const text = await cascadeOnce(ai, briefingPrompt(payload.ctx?.goal, base, payload.language), deadline);
        // Null tells the app to keep its own wording.
        if (!text) noAnswer = true;
        res.json(text ? sanitizePolish(base, safeJsonParse(text, null)) : null);
        return;
      }

      default:
        res.status(400).json({ error: "Invalid action" });
        return;
    }
  } catch (error: any) {
    console.error("Cloud Function Proxy Error:", error);
    res.status(500).json({ error: error.message || "Internal Server Error" });
  }
});

// ---------------------------------------------------------------------------
// Smart workout reminders — runs every hour, sends FCM to users whose
// preferredWorkoutTime hour matches (now + 30 minutes).
// Idempotency: lastReminderDate field on user prevents duplicate same-day sends.
// ---------------------------------------------------------------------------
export const sendWorkoutReminders = onSchedule(
  { ...SCHEDULED_JOB, schedule: "every 30 minutes", timeZone: "UTC" },
  async () => {
    console.log("workout reminders", JSON.stringify(await runWorkoutReminders({ send: pushViaFcm })));
  });

const pushViaFcm = async (token: string, push: PushContent) => {
  await admin.messaging().send({
    token,
    notification: { title: push.title, body: push.body },
    // push.data carries the tested-reminder logId the app reports a tap with.
    data: { ...(push.data ?? {}), type: push.type },
    android: { priority: "high", notification: { channelId: "fitflow_reminders" } },
  });
};

// ---------------------------------------------------------------------------
// Sunday AI weekly recap — runs every Sunday 09:00 UTC, generates a personalized
// recap and stores it in weekly_recaps/<uid>_<weekId>. The client picks it up.
// ---------------------------------------------------------------------------
function isoWeek(d: Date) {
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - dayNum + 3);
  const firstThursday = date.getTime();
  date.setUTCMonth(0, 1);
  if (date.getUTCDay() !== 4) {
    date.setUTCMonth(0, 1 + ((4 - date.getUTCDay()) + 7) % 7);
  }
  const week = 1 + Math.ceil((firstThursday - date.getTime()) / 604800000);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

export const generateWeeklyRecaps = onSchedule(
  {
    // Hourly passes through Sunday morning UTC. Each pass skips recaps that
    // already exist, so later passes only pick up whoever an earlier one did
    // not reach (quota, time budget). One pass covers ~450 users.
    schedule: "0 9-14 * * 0",
    ...SCHEDULED_RECAP,
    timeZone: "UTC",
    secrets: [geminiApiKey],
  },
  async () => {
    const apiKey = geminiApiKey.value() || process.env.GEMINI_API_KEY;
    const ai = apiKey ? new GoogleGenAI({ apiKey }) : null;
    const report = await runWeeklyRecaps({
      weekId: isoWeek(new Date()),
      // The same 4-model cascade as the coach; null when all are busy, and the
      // core then writes a recap from the user's own numbers.
      writeRecap: async (prompt) => (ai ? cascadeOnce(ai, prompt) : null),
      sendPush: async (token, title, body) => {
        await admin.messaging().send({ token, notification: { title, body }, data: { type: "weekly_recap" } });
      },
    });
    console.log("weekly recaps", JSON.stringify(report));
  });

// ---------------------------------------------------------------------------
// Trial-ending nudge — runs daily, pushes a conversion reminder to users whose
// cardless trial has ~1 day left and who haven't subscribed yet.
// Idempotency: trialEndingNotifiedAt prevents repeat sends.
// ---------------------------------------------------------------------------

export const sendTrialEndingReminders = onSchedule(
  { ...SCHEDULED_JOB, schedule: "every day 16:00", timeZone: "UTC" },
  async () => {
    console.log("trial reminders", JSON.stringify(await runTrialReminders({ send: pushViaFcm, trialDays: TRIAL_DAYS })));
  });

// ---------------------------------------------------------------------------
// Proactive re-engagement nudges: streak-risk, win-back and meal-time, at most
// one push per user per run. Selection and decisions live in pushJobs.ts.
// ---------------------------------------------------------------------------
export const sendEngagementNudges = onSchedule(
  { ...SCHEDULED_JOB, schedule: "every 30 minutes", timeZone: "UTC" },
  async () => {
    console.log("engagement nudges", JSON.stringify(await runEngagementNudges({ send: pushViaFcm })));
  });

// ---------------------------------------------------------------------------
// Community count: one stored document, so Home reads a single doc per open.
// ---------------------------------------------------------------------------
export const updateCommunityStats = onSchedule(
  { ...SCHEDULED_JOB, schedule: "every 60 minutes", timeZone: "UTC" },
  async () => {
    console.log("community stats", JSON.stringify(await refreshCommunityStats()));
  });

// ---------------------------------------------------------------------------
// RevenueCat webhook — Android in-app purchases (Google Play Billing).
//
// Web sells Pro via Stripe (the only writer of billing fields from that side);
// Android sells via Play Billing through RevenueCat, and THIS function is the only
// writer for that side. It maps a RevenueCat event onto the SAME user-doc fields
// applySubscription() writes (subscriptionType / subscriptionStatus / plan /
// currentPeriodEnd / cancelAtPeriodEnd / graceUntil), so lib/billing.ts treats a
// Play subscriber and a Stripe subscriber identically. The RevenueCat appUserID is
// the Firebase uid, so event.app_user_id IS the user doc id.
//
// Idempotent + safe: an unknown/duplicate event simply 200s without changing state.
// ---------------------------------------------------------------------------
export const revenueCatWebhook = functions.https.onRequest(
  { ...PAYMENTS, secrets: [revenueCatAuth] },
  async (req, res) => {
    if (req.method !== "POST") { res.status(405).send("Method Not Allowed"); return; }

    // Verify the shared secret RevenueCat sends in the Authorization header.
    // FAIL CLOSED: if no secret is configured, reject everything — never run as an
    // open endpoint that can grant entitlement.
    const expected = revenueCatAuth.value() || process.env.REVENUECAT_WEBHOOK_AUTH;
    if (!expected || req.headers.authorization !== expected) {
      res.status(401).send("Unauthorized");
      return;
    }

    try {
      const event = req.body?.event;
      const uid: string | undefined = event?.app_user_id;
      if (!event || !uid) { res.status(200).send("ignored: no event/app_user_id"); return; }

      const type: string = event.type || "";
      const expirationMs: number | null =
        typeof event.expiration_at_ms === "number" ? event.expiration_at_ms : null;
      const productId: string = event.product_id || "";
      const plan = /year|annual|yr/i.test(productId) ? "yearly" : "monthly";
      const now = Date.now();

      const update: Record<string, any> = {
        plan,
        currentPeriodEnd: expirationMs,
        billingSource: "play",
        rcEventType: type,
        subscriptionUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };

      // Entitlement decision (mirrors the Stripe path: premium while healthy or in grace).
      const ACTIVE = ["INITIAL_PURCHASE", "RENEWAL", "UNCANCELLATION", "PRODUCT_CHANGE",
        "NON_RENEWING_PURCHASE", "SUBSCRIPTION_EXTENDED", "TEMPORARY_ENTITLEMENT_GRANT"];
      if (type === "EXPIRATION" || (expirationMs !== null && expirationMs < now && type !== "BILLING_ISSUE")) {
        update.subscriptionType = "free";
        update.subscriptionStatus = "expired";
        update.cancelAtPeriodEnd = false;
        update.graceUntil = null;
      } else if (type === "CANCELLATION") {
        // Cancelled but still entitled until the period ends.
        update.subscriptionType = "premium";
        update.subscriptionStatus = "canceled";
        update.cancelAtPeriodEnd = true;
        update.graceUntil = null;
      } else if (type === "BILLING_ISSUE") {
        update.subscriptionType = "premium";
        update.subscriptionStatus = "past_due";
        update.graceUntil = now + GRACE_DAYS * 86_400_000;
      } else if (ACTIVE.includes(type)) {
        update.subscriptionType = "premium";
        update.subscriptionStatus = "active";
        update.cancelAtPeriodEnd = false;
        update.graceUntil = null;
      } else {
        // TRANSFER, SUBSCRIPTION_PAUSED, TEST, etc. — acknowledge without changing entitlement.
        res.status(200).send("ignored: " + type);
        return;
      }

      await db.doc(`users/${uid}`).set(update, { merge: true });
      res.status(200).send("ok");
    } catch (err) {
      console.error("revenueCatWebhook error", err);
      res.status(500).send("error");
    }
  });
