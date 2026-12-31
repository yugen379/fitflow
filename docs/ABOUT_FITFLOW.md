# About FitFlow: the whole product, in and out

Written 2026-12-10 for **any agent or person** who needs to understand FitFlow before working on it. It says what FitFlow is for, everything it has, and how it is built, run, tested and shipped. Facts here were checked against the code on branch `feat/character` (v1.6.18, versionCode 42). When this file and the code disagree, the code wins: fix this file.

Read next, by task: `CLAUDE.md` (binding UI and Fitty rules), `DESIGN.md` (tokens), `AGENTS.md` (scope lock for the Fitty job), `docs/OWNER_TODO.md` (what only the owner can do), `docs/SCORECARD.md` (how good it is, honestly).

---

## 1. What FitFlow is for

**FitFlow is an AI fitness and nutrition coach in one app.** It replaces the four or five apps a person normally juggles: a calorie counter (MyFitnessPal, Lose It!, MacroFactor), a workout trainer (Nike Training Club), a step and activity tracker (Fitbit), and a run/ride GPS tracker (Strava). On top of that it has a coach that **reaches out first**, and a mascot, **Fitty**, that turns daily habits into a Duolingo-style streak game.

- **Who it is for:** everyday people who want to lose fat, build muscle or simply stay consistent, often training at home or the gym and eating local food. Its first market is Malaysia and South-East Asia (local dishes, Malay and Indonesian languages). The second is the rest of the world on Android.
- **The problem it solves:** most fitness apps are silent spreadsheets. People stop logging after a week. FitFlow makes logging take seconds (type a sentence, scan a barcode, snap a photo), tells you what matters today without being asked, and never shames you for a missed day.
- **The promise (store tagline):** "AI workouts, food logging & a coach that checks in on you. Your fitness, flowing."
- **The goal the owner set:** a real 9+/10 rating that beats MyFitnessPal, MacroFactor, Strava, Nike Training Club, Fitbit and Lose It! (`docs/SCORECARD.md`). Last honest estimate (2026-12-04): Malaysia 8.7, Asia 8.6, worldwide Android 8.0, all phones 7.0 (no iPhone app yet, no real-user reviews yet).

**Name and identity:** "FitFlow" (Play name "FitFlow: AI Fitness Coach"), package id `com.fitflow.fitness`, category Health & Fitness. Support email `fitflow2000@gmail.com`. GitHub repo `yugen379/fitflow`.

---

## 2. Where it runs

| Platform | How | Status |
|---|---|---|
| Android | Capacitor wrapper of the web app plus native Java services | Live on Google Play (closed/production track; uploads are manual by the owner) |
| Web / PWA | Same React app, installable, offline-capable service worker | Firebase Hosting |
| iPhone | Capacitor iOS, built on a GitHub macOS runner (`.github/workflows/ios.yml`, branch `ios/build`) | Builds green; not in the App Store (needs the owner's $99 Apple account) |

---

## 3. What FitFlow has: every screen

The bottom dock has **five tabs**, kept alive in memory for speed (`src/App.tsx`, `DOCK_TABS`):

| Tab | Route | File | What it does |
|---|---|---|---|
| **Home** | `/` | `pages/Home.tsx` | Fitty card and charge level, **Today's Mission** (daily micro-goals plus XP), coach briefing, step widget, water, smart calorie target, daily challenge, habits, streak, weekly recap, trial banner (below the mission, never above Fitty). |
| **Fuel** (Track) | `/track` | `pages/Track.tsx` | Food logging: natural-language quick add ("2 eggs and a coffee"), AI photo of a meal, nutrition-label photo, barcode scanner, food search, one-tap re-log, itemised meals with ingredient grams, macros, water. |
| **Train** (Workout) | `/workout` | `pages/Workout.tsx` | AI-generated and custom workouts, set table, supersets, rest timer, progression, workout history, CSV export, AI form check by camera, voice input. |
| **Coach** | `/coach` | `pages/Coach.tsx` | Chat with the AI coach, which knows your food, training and sleep. Free accounts get 3 questions a day. |
| **You** (Profile) | `/profile` | `pages/Profile.tsx` | Profile, level, badges, links to analytics, settings, Pro, account. |

Other routes (opened from the tabs):

| Route | Screen |
|---|---|
| `/onboarding` | First-run setup: goal, body stats, units, language |
| `/steps` | Step counter detail (native background counting) |
| `/track-activity` | GPS walk / run / ride with live map, distance, pace |
| `/meal-plan` | AI weekly meal plan and shopping list |
| `/nutrition-goals` | Calorie and macro targets (adaptive target, trend weight) |
| `/library` | 137 exercises with instructions, images and 3D demos |
| `/lab` | **Biomechanics Lab** (Pro): three.js 3D body showing which muscles a lift works |
| `/analytics` | Charts of weight, calories, training, steps (free: last 7 days; Pro: full history) |
| `/achievements` | Badges and XP |
| `/challenges` | Daily and community challenges (some Pro-only) |
| `/community` | Social feed: posts, comments, likes, reports |
| `/squads`, `/squads/:id` | Small groups that train together and sync progress |
| `/league` | Weekly league: Bronze to Apex divisions, groups of 30, top 7 up and bottom 5 down every Monday (server-written, `functions/src/leagues.ts`) |
| `/wellness` | Sleep, mood, stress check-ins, recovery ("Recovery" in the UI) |
| `/explore` | Discovery hub linking the sections above |
| `/settings` | Theme (dark/light), units, language, notifications, sound, data export, delete account |
| `/pro` | Subscription page |
| `/privacy`, `/terms`, `/delete-account` | Legal pages (public, no sign-in) |

---

## 4. What FitFlow has: feature by feature

### Food and nutrition
- **Quick add in plain words**, parsed by AI, then **calculated by the app's own maths** (`lib/mealMath.ts`): the AI gives items and grams; calories come from the food tables, not from the AI's guess. Cooking oil and hints are handled.
- **Food tables:** 14,676 world foods (`src/data/worldFoods.json`: Malaysia, Indonesia, Singapore, Thailand, Philippines, Vietnam, Bangladesh, India, Japan, France, UK, Australia, Korea, West Africa and more), USDA ingredients (`ingredientsUsda.ts`, `ingredients100g.ts`), and a shared **food catalog** in Firestore (`food_catalog`) that grows as users scan labels.
- **Barcode scanner** with a 4-step lookup: Open Food Facts v2, then v0, then USDA, then Gemini Vision on the label photo. GS1 check digit and UPC/EAN normalisation.
- **Meal photo and label photo** recognition (Gemini).
- **Adaptive calorie target** and trend weight (`lib/adaptiveTarget.ts`), training-day vs rest-day macros (Pro).
- **AI meal plan** for the week, with shopping list (free).
- **Measured accuracy** (`docs/FOOD_ACCURACY.md`): median error 5.5%; simple foods about 0%; mixed dishes about 22%.

### Training
- AI workout generator and custom builder; 137-exercise library with 3D demos; supersets; progression rules; history; CSV export.
- **AI form check:** the camera plus MediaPipe pose detection (`lib/poseDetector.ts`, `lib/formRules.ts`) give live coaching cues. Free gets 10 minutes; Pro gets an hour.
- **Biomechanics Lab** (`src/biomechanics/`, route `/lab`): a three.js rig showing muscle activation.

### Activity
- **Native background step counter** (Android foreground service `StepCounterService.java`, survives reboot via `BootReceiver`), with four guards against step inflation (a real bug once showed 1.1M steps). Read `BACKGROUND_STEPS.md` and the memory note "step mistakes" before touching it.
- **GPS tracking** for walk, run and ride (`LocationTrackingService.java`, `lib/gpsTracker.ts`, `lib/gpsMath.ts`).
- **Health Connect** import of weight, resting heart rate and sleep (`services/healthService.ts`).

### The coach (the main reason FitFlow is different)
- **Proactive coach briefing** on Home: a deterministic engine decides what matters today (`services/coachBriefing.ts`); the AI only polishes the wording.
- **Smart push notifications** from Cloud Functions: streak at risk, missed meal, win-back, workout reminders, trial ending. Capped so they never nag (missed-streak nudges at most 1 a day for 5 days, then they pause). **Tested reminders:** each nudge's wording (and the streak-risk / win-back send hour) is an A/B experiment (`functions/src/reminderCore.ts`): every user gets a stable arm, sends go to `pushLog`, taps are reported by `recordPushOpen`, and a daily job picks a winner by open rate once each arm has 200+ sends and p < 0.05 (`experiments/{id}`, `proof:reminders`).
- **Coach chat** (Pro beyond 3 a day) and an **AI weekly recap** every Sunday (Pro).

### Habit and progression (Duolingo-style)
- **Today's Mission**, XP and a level curve (`services/missionUtils.ts`, `functions/src/xp.ts`; XP is granted server-side so it cannot be faked).
- **Streaks** with a **5-Day Comeback Quest** (a 15-minute express workout reactivates the streak), **Rest Day Recharge** (sleep/recovery/stress check-in, +10 Energy, streak stays safe), **streak freezes** (free: 1 a month; Pro: unlimited).
- Badges, achievements, daily challenges, squads, community stats.

### Fitty, the mascot
- Code in `src/components/fitty/`, art, video, voice and stickers in `src/assets/fitty/`.
- Fitty is a sealed black cybernetic robot with a glowing core. He greets the user (`FittyIntro`), shows a charge level from the user's readiness, reacts to logs with short micro-reactions, plays a victory sequence on wins (clip, then stats, streak, quests, chest), and sends stickers.
- **His colour follows the streak tier**: Day 1-6 lime #9DFF00, Day 7-13 Cherry Cola/Ruby, Day 14-29 Teal Ocean, Day 30+ gold and violet. The exact hex rules are in `CLAUDE.md` section 5 and are strict.
- He **never shames**: a missed day shows "Low Flow" (tired, never dead or angry).
- New Fitty or UX changes go to the phone demo (`zz-preview/`) first, and into `src/` only after the owner approves them in the chat.

### Everywhere
- **5 languages besides English:** Malay, Indonesian, Spanish, Portuguese, Hindi (`src/i18n/`; the English sentence is the key; AI replies and push texts also arrive in the user's language).
- **Units:** metric, US imperial, kJ.
- **Themes:** dark (default) and light.
- Offline support, haptics, sound with a one-tap mute, accessibility for reduced motion, Android back-button handling, in-app review prompt.

---

## 5. Free vs Pro, prices and trial

Source of truth: `src/lib/features.ts`, `src/lib/billing.ts`, `src/pages/Pro.tsx`, and `BILLING.md`.

- **Trial:** every new account gets everything for **7 days** (`TRIAL_DAYS = 7`), with no card needed.
- **Prices:** **$4.99 a month** or **$60.10 a year**. Never change them without the owner. The server decides prices (`createCheckoutSession`), not the client.
- **Payment paths:** Stripe (web, and an Android fallback) and Google Play Billing via RevenueCat. Entitlement is checked on the server (`syncSubscription`, `stripeWebhook`, `revenueCatWebhook`).

| Always free | Pro only after the trial |
|---|---|
| Step counting, GPS activity | Unlimited AI Coach chat (free: 3 a day) |
| Meal and workout logging | Analytics beyond the last 7 days |
| Barcode, photo and label scan | AI weekly recap |
| AI meal plans, AI form check (10 min) | 3D Biomechanics Lab |
| Community, challenges, badges, missions, XP | Unlimited streak freezes (free: 1 a month) |
| | Pro-only challenges, exact macro grams with training-day targets, 300 AI requests a day instead of 50, an hour of form check |

---

## 6. How it is built

### Stack
React 19, Vite, TypeScript, Tailwind v4, Motion, Redux Toolkit, React Router, Recharts, three.js / react-three-fiber, MediaPipe; Firebase (Auth, Firestore, Cloud Functions on **Node 22**, Hosting, Messaging, App Check); Capacitor 8 (Android and iOS); Gemini through `@google/genai`, **always via the server proxy** `geminiProxy` (key never in the client); Stripe, RevenueCat; Sentry and PostHog for errors and analytics.

### Repo map
```
src/
  App.tsx            routes, dock tabs, lazy loading, global watchers
  pages/             one file per screen (table in section 3)
  components/        shared UI; fitty/ = mascot; layout/ = dock; ui/, 3d/
  services/          data + logic (food, gemini, coach briefing, missions, steps sync, billing…)
  lib/               pure helpers (mealMath, units, billing, features, gps, pedometer, i18n glue…)
  hooks/             useAuth, useSteps, useTheme, useUnits, useToast…
  biomechanics/      3D Lab engine
  data/              exercise library, world foods, USDA tables
  i18n/              i18n.ts, keys.json, locales/{ms,id,es,pt,hi}.json
functions/src/       Cloud Functions (below)
android/             Capacitor Android + native Java plugins (below)
ios/                 Capacitor iOS
scripts/             every proof:* harness, build checks, store shots
docs/                scorecard, owner to-do, reports, store text
firestore.rules      security rules (tested by test:rules:*)
firestore.indexes.json  index truth for deploys
```

### Cloud Functions (`functions/src/index.ts`)
`geminiProxy` (all AI, with daily caps and refunds on failure), `createCheckoutSession`, `createPortalSession`, `syncSubscription`, `stripeWebhook`, `revenueCatWebhook`, `syncPublicProfile`, `sendWorkoutReminders`, `sendEngagementNudges`, `sendTrialEndingReminders`, `generateWeeklyRecaps`, `updateCommunityStats`.

### Firestore collections
Per user: `users`, `meals`, `workouts`, `workout_plans`, `meal_plans`, `water_logs`, `sleep_logs`, `wellness_logs`, `weight_history`, `body_metrics`, `step_days`, `activity_days`, `activity_routes`, `streak_freezes`, `progression`, `notifications`, `weekly_recaps`/`weekly`. Shared: `food_catalog`, `posts` (+ `comments`, `likes`), `reports`, `public_profiles`, `community_stats`, `squads`, `league_groups` (+ `members`), `league_status`, `league_cursor`. The named database is **Firestore Enterprise**.

### Native Android (`android/app/src/main/java/...`)
`StepCounterService` + `StepStore` + `BootReceiver` + `BackgroundStepsPlugin` (steps), `LocationTrackingService` + `GpsTrackerPlugin` + `GpsTrackStore` (GPS), `SleepPlugin`, `ReviewPlugin` (Play in-app review), `AppSettingsPlugin`, `MainActivity`.

---

## 7. How to run, test and ship

```
npm install                 # .npmrc already sets legacy-peer-deps
npm run dev                 # http://localhost:3000
npm run lint                # tsc --noEmit, must stay clean
npm run build               # build + bundle secret scan + legal check
npx cap sync android        # after every build that goes to Android
```

**Tests are "proofs":** `package.json` has about 70 `proof:*` scripts, one per feature (food maths, barcode, coach, missions, steps, billing, i18n, UI, CSP, flows, performance…), plus `test:rules*` for Firestore rules. The usual gate set: `lint`, `proof:ui`, `proof:csp`, `proof:flows`, `proof:i18n`, `proof:mealmath`, `proof:backhandlers`, `proof:perf`, `proof:mission`, `proof:subscription`, `proof:steps`, `proof:review`, `proof:character`. Emulator proofs need JDK 21+ (use Android Studio's `jbr`) and free ports 8080, 9099 and 9150. A check only counts after it has been shown to **fail** when the bug is put back.

**Releases:** pushing a tag `vX.Y.Z` builds the signed APK and AAB in GitHub Actions and deploys hosting, functions and rules. The Play upload is **manual by the owner** (the AAB named `-play.aab`, never the APK). Version numbers come from `package.json` and `android/app/build.gradle` and must match. Built files live in `Desktop\fitflow-aab`.

**Agents never** push, tag, deploy or upload to Play unless the owner says so in the chat.

---

## 8. Rules every agent must keep

1. **Design:** dark canvas, neon lime #CCFF00 and gold; no purple/blue AI gradients, no card inside a card, no grids of identical boxes, radii 8-12px, hairline dividers, `tabular-nums`, 48px touch targets, both themes checked. Full rules in `CLAUDE.md` and `DESIGN.md`.
2. **Zero feature loss:** never delete or stub a feature, button, route or query without the owner's written yes.
3. **Do not touch without asking:** billing and prices, the step counter, food logging, the barcode scanner, the AI proxy, auth, Firestore rules and indexes, native Android code, version numbers, keystore and `google-services.json`.
4. **Every new `t('…')` string** goes into all five locale files, and `proof:i18n` must pass.
5. **Secrets:** `.env` and keystore files hold live keys. Never print, commit or send them.
6. **`geminiService.ts` stays Firebase-free** (test harnesses import it).
7. **Demo first:** Fitty and UX changes go to `zz-preview/` on the phone before `src/`.

---

## 9. Where things stand (2027-01-01)

- Android: **v1.6.41 (versionCode 65)** is built; the Play upload is the owner's step. It has none of the changes below.
- iPhone: branch `ios/v1` builds the app on GitHub (`ios.yml`) and walks through it signed in on a simulated iPhone. Not in the App Store yet: the owner has to join the Apple Developer Program first (`docs/store/ios/OWNER_STEPS.md`).
- After the owner's test on a real iPhone: the food goal is calories, not a number of meals; chests open only on a tap; steps can be typed in; You holds Achievements, Analytics, Account info, Sign out and Delete account; Steps, You, Settings and Analytics are redrawn as open pages.
- Fitty speaks a second, more human script: 58 recorded lines over 10 moments (`docs/FITTY_VOICE_SCRIPT.md`). The owner still has to hear it.
- Server: the calorie rule for the quest chests is live (2027-01-01). The website is still 1.6.19.

---

## 10. Glossary

| Word | Meaning |
|---|---|
| Fuel | The food tab (`/track`) |
| Train | The workout tab (`/workout`) |
| Mission | Today's set of micro-goals on Home, worth XP |
| Energy / Energy Orbs | Fitty's XP currency shown as orbs |
| Charge | Fitty's readiness level (full / good / low / exhausted) |
| Low Flow | Fitty's tired look after a missed day; never angry |
| Comeback Quest | 15-minute workout that brings a broken streak back within 5 days |
| Rest Day Recharge | Recovery check-in that keeps the streak safe on a rest day |
| Proof | A test script (`npm run proof:x`) that must also be shown to fail on the old bug |
| Gate | The set of proofs that must all pass before a build |
| Owner | The person who owns FitFlow; the only one who approves pushes, deploys and Play uploads |
