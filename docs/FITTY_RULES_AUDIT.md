# Fitty and FitFlow rules audit (2026-12-09)

Rules: CLAUDE.md section 5. Evidence is from reading the code (grep and file reads), not from the running app, unless stated. Items marked UNKNOWN need a screenshot or the phone.

| # | Rule | Verdict | Evidence |
|---|------|---------|----------|
| 1 | One streak source of truth | PASS | Home shows the streak only in `FittyHomeCard` (FittyHomeCard.tsx:66-68) from `profile.streak`; `XPBar` is called without a streak (Home.tsx:440). `RetentionCard` has its own `stats.currentStreak` but renders only on Analytics. Gemini's "5 vs 4" was a stale daily-challenge text, fixed earlier (syncStreakText). |
| 2 | No duplicate rows or links | PASS, weak spot | "Daily habits" once (Home.tsx:662), "Recovery" once (Home.tsx:697). The "Sleep last night / Log" row (Home.tsx:648) and the Recovery row both open /wellness. |
| 3 | Your Coach: 1 message + 1 CTA | FAIL | CoachBriefingCard.tsx:99-147 shows a headline, a subtitle, and every nudge (first with a CTA, the rest as rows). |
| 4 | Trial banner below Today's Mission | PASS | Home.tsx:456-457. |
| 5 | Small logs get a 0.5-1.2s micro-reaction | FAIL (meal) | Water: sticker, not a video modal. Meal: `FittyMealCard` closes after `MEAL_CLOSE_MS = 3200` (FittyVictoryStage.tsx:35). Habit: no logging path exists. |
| 6 | Daily open 1.5s or less | FAIL | `INTRO_HARD_LIMIT_MS = 2500`, full variant about 1.97s on the first launch of the day (fittyStateMachine.ts:61-76). Later launches the same day: 0.78s. |
| 7 | No 4-6s cutscene on every open | PASS | Re-entry shows once a day (StreakReentry.tsx:22-27). |
| 8 | 0.25-0.3s cross-fade between clips | FIXED | Re-entry rest to power swap was 200ms, now 280ms. Other swaps UNKNOWN. |
| 9 | SFX toggle + respect device mute | FAIL | Toggle only inside the full-screen win stage (FittyVictoryStage.tsx:220); no Settings toggle. Web Audio ignores the phone's silent switch (winSfx.ts:14). |
| 10 | Rest Day Recharge +10 Energy, streak safe | FAIL | Does not exist. Wellness shows a "Recovery logged" toast with no award (Wellness.tsx:109). |
| 11 | Nudges: 1/day for 5 days, then auto-pause | FAIL | Streak-risk is 1/day (pushJobs.ts:254) but win-back continues at 1/3/7/14/30 days; no 5-day pause (pushJobs.ts:208-271). Server code: do not deploy without the owner. |
| 12 | Tier palettes exact | FAIL | tierArt.ts and fittyTier.ts use #FF6A1F orange (blaze) and #2FE0FF cyan (frost); art is recoloured with hue-rotate, which cannot make cherry cola. Gold/violet are close but not exact (#FFD257, #B56CFF). |
| 13 | Accent #9DFF00 | FAIL | The app token is `--color-laser-lime: #CCFF00` (index.css:47) with about 56 hardcoded #CCFF00/#C6FF3D hits in 32 files; #9CFF2E in tierArt. |
| 14 | Sealed mask, pure #000 clips, no circle crop on Home, no watermark | UNKNOWN | Needs frame checks of the clips and a Home screenshot. The Gemini star watermark is known to be in the new footage. |
| 15 | No full-screen video for small logs | PASS | Water and meal logs do not open `FittyVictoryStage`. |

## Decisions needed from the owner

- **Cherry Cola (DECIDED 2026-12-09):** the owner chose Ruby #C4122F as the Day 7 colour (version B). Shown in the phone demo (zz-preview/palette.html, port 5232); not yet in src/. Small labels stay white (ruby is 3.47:1 on black).
- **Accent lime:** change the whole app from #CCFF00 to #9DFF00 (about 56 places), or keep #CCFF00 and apply #9DFF00 only to Fitty?
