# FitFlow scorecard (one rubric, so the number does not drift)

Started 2026-12-04. Goal: a real 9+ that beats MyFitnessPal, MacroFactor, Strava, Nike Training Club, Fitbit and Lose It!.

A score here is an estimate of how real users in that group would rate the app against those competitors. It goes UP only with evidence, and DOWN when a bug or a gap is found. The previous report (`RATING_REPORT_v1.6.13.md`, 2026-11-27) used the same segments and gave higher numbers; those were estimates made before the bugs found on 2026-12-04 (Back button, stuck overlays, wrong meal-plan total, tab bar hidden after the keyboard) and before any measured accuracy test.

## Current estimate (2026-12-04)

| Segment | 11-27 report | Now | Held back by |
|---|---|---|---|
| Malaysia | 9.5 | 8.5 | polish bugs still being found, food accuracy not measured, no reviews |
| Asia overall | 9.0-9.5 | 8.5 | same, plus translations not checked by native speakers |
| Worldwide, Android | 8.5 | 7.5 | no measured accuracy, simplicity on Home/Train/You, no reviews |
| Worldwide, all phones | 7.5 | 6.5 | no iPhone app |

## What a 9 means (every line must be true, with evidence)

1. **Reliability:** two full phone passes over every screen and sheet (Home, Fuel, Train, Coach, You, Community, Pro, onboarding, Settings) with no new bug. Every Android Back path closes the thing on top.
2. **Simplicity:** logging a meal, starting a workout and logging water each take 3 taps or fewer from Home. No screen shows more than one primary action.
3. **Food accuracy:** a measured test on 20-30 real meals with known calories; the median error is written down. Target: within 15% on home-cooked meals.
4. **Design:** one type scale, one spacing scale, one icon set, no decoration that carries no meaning, designed empty / loading / error states. Reviewed by the owner with before/after screenshots.
5. **Live and consistent:** the server (functions, rules, indexes) matches the app that is on Play. Nothing the app calls is undeployed.
6. **Outside proof (not code):** 50-100 real users, day-1 and day-7 retention recorded, 20+ Play reviews averaging 4.5+.
7. **Reach:** an iPhone app on TestFlight at least.

## Log

- 2026-12-04: scorecard created. Items 1, 2 and 3 are the next work.
