# Phone test, 2026-12-05 (OPPO CPH2743, release APK 1.6.16, sideloaded)

## Result by item

| Item | Result |
|---|---|
| Photo button | PASS. Opens the system picker, a banana photo became "banana, 118 g, 105 kcal" (matches the standard medium banana). Gram stepper works (118 to 128 g, 105 to 114 kcal). Log works. It took about 40 s to read the photo. |
| Manual log | PASS. Saved after a long delay (see App Check below). |
| Swipe delete + Undo | PASS. Delete shows "Removed ... Undo". |
| Toast over the "+" button | PASS on the new build. Toast now sits above the button, Undo and close both visible. (The earlier "fix" looked broken because the first install had silently failed and the old build was still running.) |
| Meal plan | PASS. Week summary, macro ring, day card, line icons per meal type, row expands to time, macros, ingredients. |
| Scanner | Opens, camera light on. Preview black because the phone lay flat (camera against the desk), not proven. White corner squares: FIXED and seen gone on the device. No real barcode scanned. |
| Scroll drift after a tab switch | NOT reproduced. Position held for 7 s. Fuel was short at the time, so this is weak evidence. |
| Back arrow on Meal plan | BUG, FIXED, verified on the device: it always went Home, now returns to Fuel. |
| Sign-in | BUG, FIXED, see below. |

## Follow-up fixes (same day, verified on the phone)

Back arrow on Meal plan now returns to Fuel; the scanner's white corner squares are gone (both seen on the device).

**Cold-start login flash and slow data: found and fixed.** With a debuggable one-off build (not committed) the boot was traced over adb:
- Auth restore (accounts:lookup) did not even start until 8-20 s after launch, because Auth, Firestore and Functions all waited for a native Play Integrity attestation that fails slowly on a sideloaded build (log: `App attestation failed`, 403).
- The app gives up on auth after 12 s and shows the login page, so a user who was still signed in saw the login screen and sometimes never got back to the app.
- App Check enforcement is UNENFORCED for Firestore and Auth (checked with the App Check admin API), so nothing needs the token at boot.

Fixes: `src/lib/appCheck.ts` hands back a cached token or starts attestation in the background and lets the request go out without waiting (one flag, `WAIT_FOR_ATTESTATION`, restores waiting if enforcement is ever switched on). `src/hooks/useAuth.tsx`: a user who was signed in last time gets 30 s instead of 12 s before the login page can appear (`ff_session_hint`, a hint only, cleared when auth reports no user).
Result on the phone: cold start to Home in about 5-7 s in 5 of 6 traced runs and 3 of 3 clean-build runs (before: 9-25 s, login page on 4 of 6). One run on a slow network response (7 s lookup) still flashed the login page for 2 s before the 30 s change; the clean build has not been through a slow-network run.
No debug token was registered in Firebase.

## Not tested
Active workout, Coach chat, Community, Library, You screens beyond a glance, Settings, notifications, Health Connect, steps. Pro/billing.

## Round 2 (same day): the remaining screens, all on the phone

| Screen | Result |
|---|---|
| Coach | PASS. Chat history loads; a live question got a correct answer (2 large eggs = 143 kcal, 13 g protein) that used the user's own numbers. |
| You | PASS. Weight, BMI, 13-week activity map, recent workouts, 14/22 achievements, Health Connect row, Analytics, Account info, Settings. |
| Analytics | PASS. Streaks, 16 sessions, consistency, retention milestones, weekly chart. |
| Settings | PASS (not tapped: delete account, sign out, export). Legal links, version v1.6.16. |
| Pro | PASS (viewed only). See the pricing note below. |
| Community | PASS. Feed and Leaderboard load. FIXED: the faint trophy on row 1 overlapped the XP number (decoration removed). |
| Library | PASS. Search ("squat" returns only squats), filters, detail sheet (Add, tutorial search, 3D, steps). |
| Train and active workout | PASS. AI plan loads, Strength session, set tick starts the rest timer, Skip rest, Back is guarded, discard returns to Train, nothing saved (checked on the server). FIXED: the guard message read `Tap "Tap again to discard" to quit`; it now reads `Tap "I don't want to workout" twice to quit` (5 locales updated). |
| Scroll after a tab switch | NOT a bug. On Home (a long page) the position was identical before leaving and 8 s after returning. |

## Meal history (checked on the server, read-only)
72 meal records, July to December, all intact. The four meals logged last night (22:35 to 23:51 local, 12-04) are there. They were shown as "today" at 11:33 on 12-05, which exposed a real bug:

**Day rollover bug, fixed.** Fuel and Home asked for "meals since the start of today" once, when the screen mounted. Tabs stay alive, so a phone left open past midnight kept showing yesterday's meals (and Home's calories, water, workouts, sleep) as today's. New `src/hooks/useDayKey.ts` changes at local midnight and when the app returns to the foreground; Fuel and Home rebuild their queries when it changes. Not tested across a real midnight on the phone; the logic is a timer to the next midnight plus a check on resume.

## Found, not changed (owner decisions)
- Pro pricing: yearly RM 264.99 is about RM 22.08 per month, MORE than monthly RM 21.99. A yearly plan is normally cheaper.
- Achievements and the workout effort picker use emoji icons (design refactor list).
- Exercise library reuses one photo for several different exercises; the "Focus" tile truncates ("Legs, Ca...").
- Scan: needs a real barcode, owner to test.

## Round 3: two bugs reported by the owner after scanning a real product

**1. Barcode scan of a drink showed grams.** A lychee drink (19 kcal per 100 ml, 48 kcal per 250 ml serving, 250 ml pack) came up as "Nutrition per 100g", portion "100 g", 19 kcal.
Cause: the scanner treated every product as per 100 g and never read the serving or the unit. Fixed:
- `src/services/barcodeUtils.ts`: detects a drink (serving text, pack size or unit fields naming ml/cl/l/fl oz) and reads the serving (numeric field, then the text, then the pack size for a drink). Also stops reading a kJ figure as kcal when only kJ is on file (about 4x too high).
- `src/pages/Track.tsx`: a drink shows "Nutrition per 100 ml", "Portion (ml)", opens at the pack's serving (250 ml), has "One serving (250 ml)" and "100 ml" buttons, shows "= 115 kcal for 250 ml", and logs as "Name (250 ml)". Solids with a serving get a "One serving (14 g)" button. The previous portion no longer carries over to the next scan.
- Cached lookups from before (7 days) are ignored (`food_cache_v2_`), otherwise a drink scanned last week would still show grams.
- Verified on the phone with a barcode image of a real 250 ml drink (Red Bull, 9002490100070) through the scanner's photo option: "Nutrition per 100 ml", 250 ml, 115 kcal; the 100 ml button gives 46 kcal. Solids stay in grams (Nutella, biscuits). Permanent check: `npm run proof:liquid` (17 checks, controls included). The owner's lychee drink itself was not re-scanned; only a live camera scan can do that.

**2. Pro screen never showed "subscribed".** The owner's account is the creator account (free for everything), and that rule hid the fact that it ALSO holds a real Yearly subscription (confirmed: Manage subscription opens the Stripe billing portal). The Pro page kept saying "Unlock FitFlow Pro" and Settings said "free during launch".
Fixed in `src/pages/Pro.tsx` and `src/pages/Settings.tsx`: the subscription is evaluated on its own (creator rule off), so a paying account always reads paid. Settings now shows "Subscribed · Yearly plan" with Manage subscription (seen on the phone). Also new: right after a successful Play purchase the Pro page says "You're on FitFlow Pro / Activating your subscription…" at once (checks the server every 5 s, up to 2 min) instead of showing the sales pitch again, and returning from an external checkout re-checks the subscription immediately. A creator account that never paid now reads "You have FitFlow Pro. Subscribing is optional." The Pro page itself was not opened on the phone after the change (no button leads there for a subscribed account); the entitlement logic was checked directly, with controls.

## Round 4: the "fixed in code / not tested" list, tested

| Item | Result |
|---|---|
| Midnight rollover (Fuel/Home) | PROVEN in a real browser with a controllable clock (new check in `proof:ui`): before midnight today's meals are listed and stay listed; after crossing midnight the list is empty. The browser test, not a real midnight on the phone. |
| Pro screen states | PROVEN in a real browser (new checks in `proof:ui`, with controls): creator who paid reads "You're on FitFlow Pro" + Yearly plan, creator who never paid reads "You have FitFlow Pro", ordinary payer reads subscribed, expired does NOT, right after a purchase reads "Activating your subscription" and an old (30+ min) purchase flag is ignored. `proof:ui` is now 99/99. A real purchase was NOT made (it spends money). |
| Lychee drink | Resolver run on 7 real lychee drinks from Open Food Facts (cans, cartons, bottles, serving printed or only the pack size): all read in ml with a sensible serving. The owner's exact product could not be found by name, so it needs one live scan. Found and fixed on the way: a 2 L bottle with no printed serving defaulted to "2000 ml = 1040 kcal"; the pack size now counts as a serving only up to 750 ml (`proof:liquid` 18/18). |
| Photo logging speed | Re-measured on the phone: about 10-13 s (was about 40 s). The 40 s was the App Check delay fixed earlier; no further change needed. |
| Health Connect | PASS. "Sync now" shows "Health Connect connected" (0 steps, 0 kcal today; the phone lay on a desk). |
| Push notifications | PASS. Permission granted, device registered, a real test push was sent through Firebase Cloud Messaging and arrived in the phone's notification list. |
| Emoji icons | FIXED. Achievements use line icons (new `src/components/BadgeIcon.tsx`, seen on the phone); the workout effort picker is a 1-5 scale with a caption "1 = easy, 5 = all out" (seen on the phone). Emoji remain only inside plain-text toasts and pushes. |
| Library "Focus" tile cut off | FIXED: the Focus and Equipment tiles wrap to two lines instead of truncating. Not re-checked on the phone. |
| Library reusing one photo | NOT A BUG: photos come from a small pool of 18 stock photos that were each checked by eye, shared across 137 exercises. Fixing it needs more checked photos. |
| Yearly price above monthly | NOT CHANGED: prices live in Stripe and Google Play and the owner holds a yearly subscription. Owner decision. |
| Real purchase, live camera scan | Not testable by me. |

## Round 5: Home refactor (step 3 of docs/REFACTOR_PLAN.md)

Hero anchor: today's mission, borderless, 28px headline, ring plus three hairline rows (no boxed "next" row; the next step is lime text). Primary action: the coach card is the one raised surface (surface-2, 12px corners); its first suggestion is the 52px button, the rest are hairline rows with line icons (the engine's emoji no longer show). Data rows: steps, water (kept as the one tile, now full width), sleep, background-counting and Health Connect prompts, habits, daily challenge, meal plan, Explore, community and weekly summary are hairline rows or sections, no card inside a card, no uniform tiles.
Inventory kept wired: theme toggle, notification centre, XP bar, trial banner, all three mission rows and their routes, mission celebration, coach nudges (water opens the picker), steps widget, both step prompts, water picker and presets, sleep to Recovery, habits, challenge (complete / new), meal plan, library, recovery, community card (`data-testid="community-card"`, "Open feed"), weekly summary, permissions prompt, weekly recap. Nothing was removed.

**Pre-existing bug found and fixed on the way:** the Steps card opened the Steps page on pointer-down, so scrolling Home with a finger that happened to start on that card threw you into Steps. It now opens on a tap only. New browser test (drag does not navigate, tap does); confirmed that the old behaviour FAILS it. `proof:ui` is 101/101.

Checks: tsc clean, proof:ui 101/101, proof:flows 80/80, proof:mission 36/36, APK 9/9. On the phone (before the steps fix): hero and coach card seen. The final build was not installed because the phone locked itself; the rest of Home (water sheet, sleep, meal plan, Explore, community, weekly summary) is checked by the browser tests but not yet seen on the phone after the refactor.

Home refactor, seen working on the phone after the final build: hero and coach card; scrolling across the Steps card (no longer opens Steps); water tile and picker; sleep row to Recovery; mission Workout row to Train; mission Calories row to Fuel with the AI sheet open; coach main button to Fuel; coach "Add water" row opens the picker; meal plan; Exercise library; community card to the feed; weekly summary (live AI recap). Also fixed: the Daily challenge refresh icon overlapped the complete button (it now sits below it). Not exercised on the phone: Health Connect and background-counting prompts (not shown on this phone), challenge complete/new, Recovery row, trial banner.
