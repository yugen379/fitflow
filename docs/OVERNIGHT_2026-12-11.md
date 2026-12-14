# Overnight work, 2026-12-11 (branch `overnight/duolingo-gap`)

The owner asked to close the gaps to Duolingo: Fitty's animation and attention,
leagues, friend streaks, a home-screen widget and tested reminders. Everything is
on the local branch `overnight/duolingo-gap` (from v1.6.19 `eb57644`). **Nothing
is pushed, tagged or deployed**: the owner tests on the phone first, then decides.

## What was built

| # | Feature | Where | Works on the phone before a deploy? |
|---|---------|-------|-------------------------------------|
| 1 | Later wins of the day are a 1.4 s hit (full clip once a day and on evolution); win screens fade instead of cutting | `FittyVictoryStage.tsx` | Yes |
| 2 | The Home Fitty reacts to every log (punch: workout/steps, point: meal/water), even when logged from another tab | `FittyHomeCard.tsx`, `fittyVictory.ts` | Yes |
| 3 | Voice-line registry: drop a recording + one line in `lines.json`, run `npm run voice:lines`, and that sticker line speaks with the body moving to its loudness | `scripts/voice-lines.mjs`, `voiceLines.ts` | Yes (only "Good job, buddy!" is recorded so far) |
| 4 | Android home-screen widget: Fitty in tier colours, streak, today's mission bar; tap opens the app | `android/.../widget/`, `widgetService.ts` | Yes |
| 5 | Weekly leagues: Bronze → Silver → Gold → Sapphire → Apex, groups of 30, top 7 up / bottom 5 down every Monday 00:05 UTC, points = server XP this week | `functions/src/leagues.ts`, `League.tsx` (`/league`, row on Community) | **No: needs the functions + rules deploy** |
| 6 | Friend streaks: with someone you both follow; grows on each day you both show up; 5-day pause before reset; max 5; Follow button added to Community | `functions/src/friendStreaks.ts`, `FriendStreaksSection.tsx`, `followService.ts` | **No: needs the functions + rules deploy** |
| 7 | Tested reminders: 2-3 wordings and 2 send times per nudge, stable per user, sends and taps logged, daily results, a winner only with ≥200 sends per arm and p < 0.05 | `functions/src/reminderCore.ts`, `reminderExperiments.ts`, `pushJobs.ts` | **No: needs the functions + index deploy; results take weeks of data** |

## Tests run tonight

See the table at the end (filled in when the suite finished).

## Phone checklist for the morning

Install `Desktop\fitflow-aab\fitflow-overnight.apk` (built from this branch).

1. **Quick win**: finish two workouts (or a workout then the step goal). The first plays the full clip; the second is a 1.4 s burst and moves on by itself. Screens fade, no hard cuts, no echo.
2. **Fitty reacts**: log water on Home, Fitty points. Log a meal on Fuel, go back to Home, he points as Home appears.
3. **Widget**: long-press the home screen → Widgets → FitFlow. Check the streak number, tier colour, mission bar; resize to 4x2; tap opens the app. Log something and see the bar move.
4. **Streak row**: Day 1, Day 2... instead of weekdays.
5. Leagues, friend streaks and reminders can only be tested after the deploy (step below).

## To ship (owner's decision)

1. Approve on the phone.
2. Bump to v1.6.20, push the branch and tag `v1.6.20`: GitHub builds the APK/AAB and deploys hosting, rules, indexes and functions.
   - Deploy the indexes before relying on the reminder results (the deploy job does both).
3. Optional: TTL on `pushLog.expireAt` (gcloud command in `docs/reminders-rules-snippet.md`).
4. Upload the AAB to Play (manual, as always).

## Open decisions for the owner

- Leagues count all XP, including onboarding (+100) and badges, so a new account can top Bronze in week one. One-line filter if you want them excluded.
- League week ends Monday 00:05 UTC = Monday 08:05 in Malaysia.
- Division colours use only existing tokens (Gold #FFB800, Sapphire #2ED4C7, Apex #FFD700 + #A855F7): approve or change.
- Friend streaks count meal, workout, water, wellness and run (the server XP path); the personal streak also counts missions and the step goal, so on rare days the two can disagree.
- Reminder wordings are new Fitty-voice lines translated by AI, not a native speaker.
- Win-back pushes at 7/14/30 days predate tonight and sit oddly with the "pause after Day 5" rule.
- Widget text is English only for now.
