# FitFlow scorecard (one rubric, so the number does not drift)

Started 2026-12-04. Goal: a real 9+ that beats MyFitnessPal, MacroFactor, Strava, Nike Training Club, Fitbit and Lose It!.

A score here is an estimate of how real users in that group would rate the app against those competitors. It goes UP only with evidence, and DOWN when a bug or a gap is found. The previous report (`RATING_REPORT_v1.6.13.md`, 2026-11-27) used the same segments and gave higher numbers; those were estimates made before the bugs found on 2026-12-04 (Back button, stuck overlays, wrong meal-plan total, tab bar hidden after the keyboard) and before any measured accuracy test.

## Current estimate (end of 2026-12-04)

| Segment | 11-27 report | Start of day | Now | Held back by |
|---|---|---|---|---|
| Malaysia | 9.5 | 8.5 | 8.7 | no real users or reviews; mixed-dish accuracy; two screens still unswept |
| Asia overall | 9.0-9.5 | 8.5 | 8.6 | same, plus translations not read by native speakers |
| Worldwide, Android | 8.5 | 7.5 | 8.0 | no reviews or retention data; mixed-dish accuracy |
| Worldwide, all phones | 7.5 | 6.5 | 7.0 | no iPhone app |

The 8.5+ holds for Malaysia and Asia. It does not hold worldwide, and it cannot until there are users and an iPhone app.

## What a 9 means, and where each line stands

1. **Reliability: PARTIAL.** Phone-swept this session: Home and every card on it, Fuel (all sheets, scanner, photo picker, share), Train (session start, Back, discard, custom builder), Coach (chat, mic, keyboard), You (Achievements, Analytics, Account info, Settings, export, delete confirm), Community, Recovery, Library, Meal plan and shopping list, weekly summary, notification centre. Not swept on the phone: the Pro page (only reachable from paywall gates, which the creator account never sees; `proof:ui` renders it and passes) and first-run onboarding (needs a new account). Bugs found and fixed: 8. Needed: two full passes with zero new bugs.
2. **Simplicity: MET for the three tasks.** Fuel, Home and Train reworked. Taps from Home, counted on the phone: log water 2 (Add water, amount), start the AI workout 2 (Train, Start), log a meal 3 plus typing (the Calories mission now opens the AI sheet directly, then Analyse, then Log). Target of 3 or fewer: MET.
3. **Food accuracy: MEASURED** (`docs/FOOD_ACCURACY.md`). 20 meals, median error 5.5%, simple foods 0% (10 of 11 within 15%), mixed dishes about 22% (4 of 8 within 15%). Target was within 15% on home-cooked meals: met for simple foods, not for mixed dishes. Photos not measured.
4. **Design: PARTIAL.** Removed: stock photos, fake community avatars, emoji icons on Home and the mission card, the 4 duplicate Home tiles and camera button, decorative overlays on Train. Still present: particles, glows and 3D in places. Owner review of screenshots still needed.
5. **Live and consistent: PARTIAL.** `geminiProxy` deployed 2026-12-04 (AI ceiling 3,000/day, allowance refunded on failure). The app changes are not in a Play build yet.
6. **Outside proof: NONE.** No users, retention or reviews exist yet.
7. **Reach: NONE.** No iPhone app.

## Log

- 2026-12-04: scorecard created; full code-and-phone pass; accuracy measured; server deployed.
- Next: Pro page and onboarding sweep, a second clean pass, the owner items in `docs/OWNER_TODO.md`.
