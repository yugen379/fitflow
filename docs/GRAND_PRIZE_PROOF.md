# Grand Prize proof (`npm run proof:grandprize`)

2026-12-14. A dedicated test for the Grand Finale, the sequence that plays when all three daily missions are done: the lockup, the Grand Chest (open, then claim), the 2x XP boost, the Weekly League surge, then the Perfect Day Home.

The script is `scripts/grandprize-proof.mjs`. It drives the real components (`GrandFinale.tsx`, `GrandFinaleHost.tsx`, `GrandChest.tsx`, `LeagueSurge.tsx`) through the owner's QA demo (`zz-preview/qa/flow.html`) in headless Chrome at 360 x 790. The layout checks also run at 390 x 844.

## How it works

- **Server ledger.** The demo's stand-in `claimTrifecta` paid 200 Energy on every call and cleared its state on reload. So "exactly once" and "reload" would only have tested the mock. The proof replaces it with a ledger that lives in Node and is reached through `exposeBinding`. That ledger survives a reload and counts every call.
  - It copies `functions/src/xp.ts` (`claimQuestChestFor` and `claimTrifectaFor`): the Trifecta is paid once a day as `trifecta_<day>`, and a second claim gets `duplicate` with chest 0 and bonus 0.
  - The real client, `src/services/xpService.ts`, runs unchanged; only its `callable` points at the ledger.
- **Demo across a reload.** The demo keeps its day across a reload, the way the app keeps localStorage, so `GrandFinaleHost`'s retry can reopen the finale the way it does on a phone.
- **Reused instruments.** `PACE_INSTRUMENT`, `runFlow`, `gapStats` and `screenTable` come from `scripts/celebrate-lib.mjs`. The rAF logger, tap-to-settle and button clocks are the same ones proof:celebrate uses.
- **Totals and particles.** Counting windows, the 24 px clear zones (`window.__fxProbe`) and the controls follow proof:totals.
- **Sound and haptics.** This uses proof:sfxsync's own method. It runs as a child with `SFX_ROWS=<json>` (new: it writes its impact rows and control tally), and its Grand Finale rows are judged here.
- **Controls.** Every check has a control: the failure is re-injected into the real source through the Vite transform, for one run only, and applied is proven for each. The control must make the check fail.

Run: `npm run proof:grandprize` (`PROOF_PORT`, default 5400; `--only=main,integrity,pace,sheets,wide,controls,sfx`; `--sfx-rows=<json>` reuses a proof:sfxsync dump; `GP_DEBUG=1`).

## Bugs found and fixed

| # | Bug | Measured before | Fix | After |
|---|-----|-----------------|-----|-------|
| 1 | The Grand Chest's Energy meter counted up from `points - chest - bonus`, so it landed 100 below the account's real total (the Trifecta bonus was never on it). | meter 545 -> 645, server points 745 | `GrandChest.tsx`: `before = points - chest`. The meter still rises by exactly the chest (+100) and now lands on the account's Energy. Look, sound and buttons are unchanged. | meter 645 -> 745 = server 745 |
| 2 | A reload during the finale reopens it (`GrandFinaleHost` retries a Grand Chest still waiting today). The server answers the second claim `duplicate` with chest 0 and bonus 0, and the client dropped the flag, so the replay showed **+0** on the chest and **+0 Energy** on the league. The prize looked lost, although it was paid once. | chest +0, league +0 (both reload points) | `xpService.claimTrifecta` keeps today's paid chest and bonus on the device (`ff_trifecta_paid_<uid>`). On a `duplicate` answer it shows those again. Nothing is paid twice, because points already include them. | chest +100, league +200, one ledger entry |

Red before the fix is in commit 3e764af (`tmp/grandprize/red-integrity-before-fix.log` and the main-run output). Green after is in commit b33bd9d.

**Left open for the owner (server, not deployed):** a reload on a *different* device, or after clearing storage, still replays +0, because the device has no record of what was paid. The real fix is server-side: `claimTrifectaFor` could return the ledger entry's `chest` and `bonus` on a duplicate. The ledger already stores them.

## Results (360 x 790 unless marked)

Green run after the fixes: **51 of 54 passed** (`tmp/grandprize/green-after-fix.log`). The three failures are explained under the table.

| Area | Check | Result | Measured |
|---|---|---|---|
| 1 integrity | the day ran with no page error | PASS |  |
| 1 integrity | the finale fires exactly once, after the 3rd mission (its lockup is the first G: screen and follows the steps mission) | PASS | G screens: G:lockup > G:chest > G:boost > G:league |
| 1 integrity | every beat plays exactly once, in order: lockup > chest > boost > league | PASS | G:lockup > G:chest > G:boost > G:league |
| 1 integrity | the server pays the Trifecta exactly once (one ledger entry, one call) | PASS | 1 call(s); ledger {"quest_workout_2026-12-14":{"xp":15},"quest_meal_2026-12-14":{"xp":20},"quest_steps_2026-12-14":{"xp":25},"trifecta_2026-12-14":{"xp":200,"chest":100,"bonus":100}} |
| 1 integrity | the claim is reported once: GRAND_DONE fires once and the chest's claim flight runs once | PASS | done 1; flying 1x |
| 1 integrity | the chest shows what the server paid: +chest Energy = the ledger's chest | PASS | chest shows +100, ledger chest 100 |
| 1 integrity | the league's "+N Energy" = the ledger's Trifecta xp (chest + bonus), and the row rises by exactly that | PASS | +200 shown, row 250 -> 450, ledger xp 200 |
| 1 integrity | single source of truth: the finale's Energy meter rises by the chest and lands on the account's Energy (the server's points) | PASS | meter 645 -> 745; server points 745 |
| 1 integrity | the Perfect Day home follows, and its streak is the finale's Super Streak | PASS | streak 14; home: HOME AFTER THE GRAND FINALE (DEMO DATA) 14 days strong. Unstoppable. SUPER 14 day streak 16 days to evolve Mission complete — recover well. Complete 3 /3 MISSIO |
| 2 choreography | one focal point: on no frame of the finale are two totals counting | PASS | never; most at once: G:lockup 1, G:chest 1, G:league 1 |
| 2 choreography | anticipation: the chest rattles >= 150 ms before its lid bursts | PASS | 600 ms rattle -> open |
| 2 choreography | every total in the finale is in tabular-nums | PASS | G:lockup/lockup:streak tab, G:chest/grand:meter tab, G:chest/grand:amount tab, G:league/league:gain tab, G:league/league:me tab |
| 2 choreography | every total lands on its exact final value (chest = ledger chest, gain = ledger xp, row = before + xp, streak = 14) | PASS | +100 / +200 / 250->450 / 14 |
| 2 choreography | no particle within 24 px of a number or its label, on any frame of the finale | PASS | closest: G:chest/grand:meter 27.3px, G:chest/grand:amount 27.9px, G:chest/grand:amount (label) 44.5px |
| 2 choreography | the button is usable within 2000 ms on every beat | PASS | G:lockup 1917 ms, G:chest 1850 ms, G:boost 1233 ms, G:league 1817 ms |
| 2 choreography | every tap on the button is answered within 250 ms | PASS | G:chest "CLAIM REWARDS" 55 ms, G:league "CONTINUE" 68.2 ms |
| 2 choreography | the finale reaches the home in two taps (CLAIM REWARDS, CONTINUE) and under 20 s for a reader | PASS | 18349 ms, 2 taps |
| 3 motion | the button never moves in layout once it is shown (per beat, layout box) | PASS | G:lockup 0px, G:chest 0px, G:boost 0px, G:league 0px |
| 3 motion | no visible text leaves the viewport on any beat | PASS | none |
| 3 motion | small text is >= 4.5:1 against its background | PASS | lowest G:lockup/Super Streak 6.76:1, G:league/10 7.07:1 |
| 4 fitty | Fitty is present in the finale (on the lockup), visible and sized | PASS | 29 samples on G:lockup; 284x284, opacity 0 |
| 4 fitty | it is the one rig (fitty_rig, its live Rive canvas) from 400 ms in (as the finale fades in), never a still | PASS | rig up 500 ms after the lockup starts; rive/canvas |
| 4 fitty | its tier colour matches the 14-day streak (frost), and its lenses filter (the eyes) is mounted for it | PASS | frost lens true |
| 4 fitty | it moves: never still for more than 1 s while it is up (its canvas pixels, every 100 ms) | PASS | 27 frames over 2834 ms, 27 distinct; longest still 0 ms |
| 1 integrity | muted: the finale starts zero sounds (buffers, oscillators, media) | PASS | 0 sounds; 22 haptics still play |
| 1 integrity | CONTROL: the same counter hears the finale with the sound on | PASS | 34 sounds with the sound on |
| 1 integrity | reload on the chest: the finale comes back, never double-awards (one ledger entry, points + 260 exactly) | PASS | chest: reopened true; ledger 1 trifecta, points 745; after the reload the chest shows +100, the league +200, the meter lands on 745 (ledger chest 100, xp 200, points 745); GRAND_DONE 1 |
| 1 integrity | reload on the chest: the prize is not lost: the replayed chest and league show what was paid, and it ends on the home once | PASS | chest: reopened true; ledger 1 trifecta, points 745; after the reload the chest shows +100, the league +200, the meter lands on 745 (ledger chest 100, xp 200, points 745); GRAND_DONE 1 |
| 1 integrity | reload on the league: the finale comes back, never double-awards (one ledger entry, points + 260 exactly) | PASS | league: reopened true; ledger 1 trifecta, points 745; after the reload the chest shows +100, the league +200, the meter lands on 745 (ledger chest 100, xp 200, points 745); GRAND_DONE 1 |
| 1 integrity | reload on the league: the prize is not lost: the replayed chest and league show what was paid, and it ends on the home once | PASS | league: reopened true; ledger 1 trifecta, points 745; after the reload the chest shows +100, the league +200, the meter lands on 745 (ledger chest 100, xp 200, points 745); GRAND_DONE 1 |
| 1 integrity | CONTROL: with the fix taken out (the replay shows what the server answers a second time) the prize check FAILS | PASS | applied; CONTROL: reopened true; ledger 1 trifecta, points 745; after the reload the chest shows +0, the league +0, the meter lands on 745 (ledger chest 100, xp 200, points 745); GRAND_DONE 1 |
| 1 integrity | Back on the open chest: Back is taken by the finale, it closes onto the home once, paid once, and it does not reopen | PASS | back -> handler; GRAND_DONE 1; claims 1 |
| 1 integrity | double taps on CLAIM REWARDS and CONTINUE, rapid taps on the boost: nothing is claimed twice and no beat is skipped (each once, the boost seen >= 300 ms) | PASS | beats G:lockup > G:chest > G:boost > G:league; boost up 900 ms; claim flight 1x; GRAND_DONE 1; ledger 1 |
| 1 integrity | CONTROL: GrandFinale's leave() guard taken out: the double tap check FAILS | PASS | applied; beats G:lockup > G:chest > G:boost > G:league; boost up 983 ms; claim flight 1x; GRAND_DONE 2; ledger 1 |
| 3 motion | every beat: p95 frame <= 2 frames (33.8 ms) and no gap > 100 ms, CPU 4x | **FAIL** | G:lockup p50 116.6 p95 366.7 max 400; G:chest p50 49.9 p95 166.7 max 816.6; G:boost p50 16.7 p95 300 max 750; G:league p50 16.7 p95 283.4 max 1833.3 |
| 3 motion | CONTROL: a 150 ms busy loop on the lockup's snap FAILS the pacing check | PASS | applied; lockup max 566.6 ms |
| sheets | a contact sheet was written for every beat | PASS | tmp/grandprize/lockup.png, tmp/grandprize/chest.png, tmp/grandprize/boost.png, tmp/grandprize/league.png |
| 3 motion | 390 x 844: every beat once, no text off screen, small text >= 4.5:1, the button still in layout | PASS | G:lockup>G:chest>G:boost>G:league; off 0; low ; shift G:lockup 0,G:chest 0,G:boost 0,G:league 0 |
| 2 choreography | 390 x 844: one total at a time, 24 px clear, button by 2000 ms | **FAIL** | never; 0 intrusions; G:lockup 2133, G:chest 1983, G:boost 1283, G:league 1867 |
| controls | CONTROLS applied (Odometer proportional digits, chest Odometer value - 1, league COUNT_AT 450, engine room = 1, popAt = 0, MUTED 0.3, a still Fitty) | PASS |  |
| controls | CONTROL: proportional digits FAIL the tabular-nums check | PASS |  |
| controls | CONTROL: the chest counting to chest - 1 FAILS the exact-final-value check | PASS | +99 vs 100 |
| controls | CONTROL: the league row counting with its gain FAILS the one-total check | PASS | G:league: league:gain + league:me for 4 frames |
| controls | CONTROL: particles drawn with no clear zones FAIL the 24 px check | PASS | G:lockup/lockup:streak -2.4px ; G:chest/grand:amount -6.6px ; G:chest/grand:amount (label) -3.1px |
| controls | CONTROL: the lid bursting with no rattle FAILS the 150 ms anticipation check | PASS | 67 ms |
| controls | CONTROL: the muted text at 0.3 alpha FAILS the 4.5:1 check | PASS | G:chest/GRAND CHEST 2.46, G:chest/Tap the chest! 2.46 |
| controls | CONTROL: a still Fitty FAILS the rig check and the moving check | PASS | still; not measured: 31 samples, 0 readable canvas frames (no canvas) |
| controls | CONTROLS applied (CTA_AT_MS 2600, a 400 ms busy press, the button padded until the league lands, the headline on one line, Fitty on the day-1 tier) | PASS |  |
| controls | CONTROL: the button clock at 2.6 s FAILS the 2000 ms check | PASS | G:lockup 3033, G:chest 3133, G:boost 1217, G:league 2767 |
| controls | CONTROL: a 400 ms press FAILS the 250 ms answer check | PASS | G:chest 508.2, G:league 449.6 |
| controls | CONTROL: the button padded until the league lands FAILS the layout-shift check | **FAIL** | G:lockup 0px, G:chest 0px, G:boost 0px, G:league 0px |
| controls | CONTROL: the headline on one line FAILS the viewport check | PASS | G:lockup/ALL DAILY MISSIONS COMPLETE! 126px |
| controls | CONTROL: Fitty on the day-1 tier FAILS the tier check | PASS | spark |
| controls | CONTROL: the meter counted from points - chest - bonus (as before the fix) FAILS the single-source check | PASS | applied; meter lands on 645, server points 745 |

**The three failures**

1. **Pacing at CPU 4x.** It ran on the **dev server** while proof:totals, proof:victory and proof:reward were running on the same laptop. The lockup measured p50 117 ms. The 1 s gap visible at the start of the lockup sheet is the same stall. This is not a clean measurement: re-run `--only=pace` on a quiet machine. proof:celebrate does its pacing on a production build. The busy-loop control does fail as it should. **Treat this as OPEN until it is re-measured.**
2. **390 x 844, button by 2000 ms.** The lockup button was usable at 2133 ms on the busy machine. It was 1917 ms at 360 x 790. The margin is about 80 ms (CTA_AT_MS 1600 plus the entrance), so this is a real risk on a slow phone.
3. **Layout-shift control.** The first version of the control padded the top of the button container. The button is bottom-anchored, so it did not move and the control was wrong. The control now pads the bottom, which moves it. It was changed after this run and has not been re-run yet.

**Not covered**

- "Burst within 50 ms of the open sound" and check 5 come from proof:sfxsync rows; see the Sound section below.

## Measured numbers

These figures come from the green run after the fixes, at 360 x 790 on a dev server. The finale was played as a reader plays it: a button is pressed 1.5 s after it is ready.

| Beat | Length | Button usable at | Frame p50 / p95 / max at CPU 4x (dev server, busy machine) |
|---|---|---|---|
| Lockup | 3183 ms | 1917 ms (optional; it moves on by itself at 2850 ms) | 116.6 / 366.7 / 400 ms |
| Grand Chest | 7016 ms (drop, 1.2 s wait, 600 ms rattle, open, hover, claim flight) | 1850 ms | 49.9 / 166.7 / 816.6 ms |
| 2x XP Boost | 2200 ms | 1233 ms (optional) | 16.7 / 300 / 750 ms |
| Weekly League | 5950 ms | 1817 ms | 16.7 / 283.4 / 1833 ms |

**Run totals and timings**

- **Finale to Home:** 18,349 ms with **2 taps** (CLAIM REWARDS and CONTINUE).
- **Tap answers:** CLAIM REWARDS 55 ms, CONTINUE 68 ms.
- **Anticipation:** the chest rattles for 600 ms between the start of the rattle and the lid opening.
- **Closest particle:** 27.3 px from the meter and 27.9 px from the "+100", both against a 24 px limit.

**Contrast and integrity**

- **Lowest small-text contrast:** 6.76:1 ("SUPER STREAK"). Gleam-painted numbers are skipped, because their glyphs are transparent by design.
- **Server ledger:** the quests paid 15, 20 and 25 (60 in all), and the Trifecta was paid once for 200 (chest 100, bonus 100).
- **Points:** 485 at the start, 745 at the end.
- **Displayed numbers:** the chest showed +100, the league +200, its row went 250 -> 450, and the meter went 645 -> 745, which is the server's total.

**Sound and haptics**

With the sound on, the finale started 34 sounds and 22 haptics. Muted, it started 0 sounds, and the 22 haptics still played.

**Reload, Back and taps**

- **Reload on the open chest, and reload on the league:** the finale comes back by itself through GrandFinaleHost's retry, and one ledger entry is kept. After the fix it replays +100 and +200; before the fix it showed +0 and +0.
- **Back on the open chest:** the finale takes Back, closes onto the Home once, and does not reopen. There is 1 claim.
- **Double and rapid taps:** the beats play in order with each one once. The boost was on screen 900 ms, the claim flight ran once, and GRAND_DONE fired once.
- **Control:** with the `leave()` guard removed, GRAND_DONE fired twice.


## Contact sheets

There is one frame every 100 ms of each beat, labelled with ms from the beat's start:

- `tmp/grandprize/lockup.png`
- `tmp/grandprize/chest.png`
- `tmp/grandprize/boost.png`
- `tmp/grandprize/league.png`

The screenshots came from CDP on a busy machine. The chest, boost and league sheets come close to the 100 ms cadence: 42, 19 and 41 frames. The lockup sheet does not: it has 13 frames over 3.1 s, with a 1 s stall right at the start.

**What the sheets show:** on the lockup, the 170 px Trifecta crown sits in front of Fitty from about 1.25 s, so only his arms and legs show. His **face and eyes are hidden** for most of the beat. The proof passes "eyes" because it checks that the lens filter is mounted, which is weaker than eyes on screen. This needs an owner decision, for example moving the crown or Fitty. That is a design change and goes to the demo first, so it is not fixed here.

## Sound and haptics (check 5)

proof:sfxsync is re-run with SFX_ROWS (`tmp/grandprize/gate-sfxsync.log`, `tmp/grandprize/sfx-rows.json`), then judged with `--only=sfx --sfx-rows=tmp/grandprize/sfx-rows.json`.

An earlier proof:sfxsync day ran on a busy machine. In it every Grand Finale cue landed within 50 ms except one: **flame_ignite on the crown flash, +50 / +63 ms**. The stamp was +25/+38 and the sparkle +21/+33 on the same frame. Chest drop, rattles and lid were all within -22..0 ms. Firework pops were +5/+6, ball landings +14..+30, and the success haptic +1. That flame_ignite result is **unconfirmed** until a quiet re-run.

## Notes and limits

- **Fitty** is in the finale only on the lockup, as designed. The chest, boost and league have no Fitty, so the Fitty checks cover the lockup.
  - "Eyes visible" is checked as the tier's lens filter being mounted. That filter is what keeps the lenses readable on tinted tiers.
  - "Moving" is checked from the rig canvas's own pixels, read every 100 ms.
- **Pacing** is measured in its own run with the CPU throttled 4x and no probe or screenshots. It ran on a laptop that was busy with other proofs at the same time, so read p95 as an upper bound.
- **390 x 844** runs the layout and choreography checks, not the pacing run.
