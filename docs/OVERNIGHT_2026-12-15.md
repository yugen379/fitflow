# Overnight 2026-12-14 → 12-15: the Duolingo push

Branch `overnight/duolingo-gap` (local only, nothing pushed). Goal set by the owner: Codex 10/10 and "you have beaten Duolingo" by 1 AM.

## Result, stated plainly

- **Codex round 14 (00:30): 9.4/10. Beats Duolingo: NO. Fitty matches or beats Duo: NO.** Report: `scratchpad/codex-r14/report.md`.
- Round 15 (with the phone speed run and the new chest): see the bottom of this file.
- **The goal was not met.** Codex's fixed rules need things that cannot be finished tonight (below). No YES was invented.
- My own rating matches Codex: about 9.4. FitFlow's celebrations are now as polished as Duolingo's, frame for frame. Duolingo still wins on three things: a smooth phone (zero stutters), a recorded league-promotion beat, and Duo's acting.
- One real win, recorded on the same phone tonight: after CLAIM XP, Duolingo shows a full-screen third-party ad, then a "Super" upsell, and an energy upsell before the lesson. FitFlow shows none.

## What landed tonight (in merge order)

| Commit | What |
|---|---|
| c6ac557 | Screen 1 = the original video Fitty (owner) |
| f0a96f4 | Summary rig: seam bloom + video-style FX |
| 3e764af, b33bd9d, 96eff81 | proof:grandprize; Grand Chest meter lands on the real Energy total |
| 9717786 | Perf: Rive warm-up at full size, SVG ray mask, phone-perf `--fullscreen` |
| a848d43 | 1080x1920 share cards (proof:sharecard 36/36) |
| e067764 | Grand Prize chest skin: black lacquer, gold trim, crown, laurel, lime gem (owner) |
| 1dd3e05 | Streak screen rebuilt: grey → ignite at 600 ms, Fitty leaps into the flame, week row, Perfect Week merge + halo |
| 4ea968a | Crown moved off Fitty's face (eyes visible 25/25 samples; owner "run everything") |
| 8903bd9 | Badge crest: 3 live blurs replaced by pre-blurred art (badge stall gone in the one phone run) |
| e953b8d | **A3 sculpted face** in the main rig (owner approved) |
| 6d1aca9 | **Tap-to-upgrade quest chest** Bronze → Silver → Gold, cosmetic only, reward stays the server's (owner asked; built by Codex) |

## Known problems in this branch (fix before shipping)

1. **A3 face costs frame rate:** the headless probe shows 176 rig frames vs 246 before. The feathered spill and glow are the likely cause. proof:eyes is 42/59: moods can't be told apart at 7–10 px, the hold is 450 ms (target 700–900), and eye contrast is 6.3:1 (target 7:1). If this is unacceptable, `git revert e953b8d`.
2. **One phone stall left:** a 150 ms frame on the first workout summary, at about +1.9 s, when the first Rive Fitty draws.
3. **Wide phones (390x844):** the Grand Prize button was last measured at 2050 ms, over the 2000 ms limit. Not re-measured after the crown move.
4. **Tap-to-upgrade chest:** proof:reward at HEAD gives **181/189**.
   - 3 failures come from the chest itself. On the quest chest, a tap used to "hurry" it (open within 300 ms, CONTINUE within 3 s). Now a tap upgrades the tier instead. The owner must choose one: tap = upgrade, or tap = skip.
   - 5 others (frame timing p95 for the steps summary and Grand Chest, workout auto-advance, two "eager" timings) look like they predate the chest. Not verified with a baseline run.
   - proof:sfxsync was not run. The owner has not seen the chest on the phone yet.
5. **Smooth body re-animation (Codex job) did NOT start:** the Rive CLI says "Not logged in". **Owner step:** sign in to Rive once (`rive login` in PowerShell, approve the code in the browser), then rerun `codex-anim/CODEX_TASK.md`.

## What Codex says it needs for a YES (round 14, in order)

1. The tap-to-upgrade chest (now built; round 15 judges it).
2. Zero gaps over 100 ms on the phone, and the button usable by 2000 ms at both 360x790 and 390x844.
3. A recording of Duolingo's **league promotion** on the same phone. That only happens at the end of Duolingo's league week, so it can't be recorded tonight.
4. Fitty's face numbers: 7:1 contrast, 700–900 ms holds, moods readable at small size, rig frames back to 246, and the full body re-animation.

## Evidence

- Duolingo on the owner's phone (scrcpy, with audio): `scratchpad/codex-r13/duolingo_lesson_streak_phone.mp4`, `duolingo_streak_part2_phone.mp4`; sheets in `scratchpad/codex-r14/duo_*.png`.
- FitFlow full day on the phone, new build: `scratchpad/codex-r14/fitflow_full_day_phone.mp4` (200 s).
- Phone speed run: `scratchpad/codex-r14/pp-final1.json`.

## Traps learned tonight

- `adb shell am start -d URL` cuts the URL at `&`; quote it as `-d "'url'"` or use commas.
- Run scrcpy with `ADB=$(which adb)`, or its bundled adb fights the system one. The phone's own screenrecord is blocked.
- Codex sandboxes can't read a `node_modules` junction outside the worktree; run the proofs from fitflow_scale.

## Codex round 15 (00:34, final for tonight)

- **Overall 9.5/10.** Sub-scores: Physics 9.5, Anticipation 9.7, Follow-through 9.7, Frame-rate 8.8, Choreography 9.7, Polish 9.6, Waiting 9.6, Reward clarity 9.7, Share 9.7, Fitty 9.3.
- **Surpasses Duolingo: NO. Fitty matches or beats Duo: NO.** Report: `scratchpad/codex-r15/report.md`.
- Where FitFlow wins: no ads or upsells in the path (Duolingo showed a full-screen ad, a Super upsell, an energy upsell and an ad-gated gem offer), a quicker streak screen, and Fitty leaping into the flame.
- Where Duolingo wins: its chest is proven on the phone, its 32→33 progression is clearer, and Duo hugging the flame reads better as acting.
- Codex's flip list:
  1. Chest on the phone, with proof:reward green.
  2. No phone gap over 100 ms (the first Rive Fitty is at 150 ms), and the button by 2000 ms at 390x844.
  3. A Duolingo league capture.
  4. Fitty's numbers (contrast 7:1, 700–900 ms holds, frames back to 246, moods readable) plus the body re-animation.

## Final round, 01:55 (code frozen at 01:43, commit 7a032c8)

Merged tonight after r15:
- chest taps: outside the chest hurries it, the first 3 taps on it upgrade it
- Grand Prize button at 1450 ms on 390x844
- summary Rive warm-up (no frame over 100 ms on the first summary in 2 phone runs)
- **badge wears the streak tier colour**: proof:badgetier 12/12, control 0/12
- badge layers mount one frame apart
- streak number roll + Fitty hugs the flame (all checks pass)
- league rank climb: CTA 1.84 s, rank rolls 10→5
- Fitty body: no frozen torso on landing
- face: 13 feathers removed, hold 800 ms

Blind judges saw only raw phone videos + frame sheets cut identically from both apps (scratchpad/judge/), no description of either app.
- **Codex: 6.8/10. Beats Duolingo in every category: NO. Fitty ≥ Duo: NO.**
  - FitFlow wins: workout complete (8 v 7), waiting (6 v 5, Duolingo's upsells), colour system (8 v 5).
  - Duolingo wins: streak (8 v 7), chest (8 v 7), mascot acting (9 v 4), smoothness, reward clarity, polish/cohesion (9 v 7).
  - Its flips: (1) Fitty needs a readable face and varied reactions; (2) record full-screen, no browser demo chrome, prove phone fps; (3) chest reveal as explicit as Duolingo's.
- Gemini (Antigravity, Gemini 4 Carbon): see scratchpad/judge/VERDICT_GEMINI.md when it lands.
- Mine: NO. I agree with Codex on mascot acting (biggest gap) and cohesion (the recording shows the browser demo page between screens). FitFlow genuinely wins on the workout-complete beat, no ads, and the tier colour system.

Still open: proof:reward clean run, proof:sfxsync on a quiet machine, share sheet ≤1 s, firework sound -60 ms, flame haptic late, eye contrast 6.3:1, moods at small size. Nothing pushed.
