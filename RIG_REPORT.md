# Fitty rig report — step 3

All RML changes were hand-edited in `rive/fitty_rig/scene.rml`. The A3 face and sealed mask remain; no mouth or new character artwork was added.

## Step-by-step status

1. **lookAt — partial.** Added number inputs `lookX` and `lookY` (expected range −1..1), `Joystick` `LookAt`, and timelines `look-x` and `look-y`. `look-x` rotates Head to ±0.4363 rad (25°) and shifts the eye group ±5.5 units. `look-y` rotates Neck to ±0.2094 rad (12°) and shifts the eye group ±2.7 units. The normalized joystick scrubs both timelines directly; it does not retain input history, so an exact 80 ms temporal eye lead is not implemented.
2. **Mood — done.** Existing number input `mood` now maps 0 curious (`mood-normal`), 1 surprised (`mood-wide`), 2 happy (`mood-happy`), 3 proud (`mood-proud`), 4 determined (`mood-determined`). Existing Eye state transitions use 160 ms cubic blends.
3. **Blink and breathing — partial.** Added always-running `Ambient` state-machine layer and looping timeline `ambient-blink-breath`. Chest scale breathes on a 192-frame / 3.2 s cycle. The blink runs once per loop (3.2 s) and spans 8 frames (about 133 ms); the interval is regular rather than randomized.
4. **Reactions — partial.** Added triggers and matching timelines `react-workout`, `react-streak`, `react-badge`, `react-chest`, and `react-rank`. Each timeline is 240 frames at 60 fps (4 s): anticipation 0–18f (0–300 ms), action 18–54f (300–900 ms), follow-through 54–96f (900–1600 ms), then holds through 240f and remains in its final state until another reaction. The key poses include the pelvis, spine, chest, and head with 2f/4f/6f offsets. These are basic body beats; they do not fully reproduce every described touch/prop interaction, and mood still needs to be set through the separate `mood` input.
5. **Hand poses — partial.** Added number input `handPose` (0 open, 1 fist, 2 point, 3 hug-wrap, 4 lift) and timelines `hands-open`, `hands-fist`, `hands-point`, `hands-hug-wrap`, and `hands-lift`. These pose the existing hand and arm joints. The source hand artwork is an open hand, so the fist pose does not redraw fingers into a closed fist.
6. **Prop anchors — done.** Added exported anchor groups `anchorHandL`, `anchorHandR`, and `anchorChest`.

## Verify and screenshots

- Final `rive . --verify --format=json`: success, **0 errors, 0 warnings**. `rive inspect . --summary`: no problems.
- During step 5, the first verify caught one mismatched RML closing tag (1 error). I fixed it immediately; the next and final verify both returned 0 errors.
- Look screenshots: `tmp/rig/1-look-at/center.png`, `tmp/rig/1-look-at/up-right.png`.
- Mood screenshots: `tmp/rig/2-mood/0-curious.png`, `tmp/rig/2-mood/1-surprised.png`, `tmp/rig/2-mood/2-happy.png`, `tmp/rig/2-mood/3-proud.png`, `tmp/rig/2-mood/4-determined.png`.
- Ambient screenshots: `tmp/rig/3-ambient/breath-in.png`, `tmp/rig/3-ambient/blink-closed.png`, `tmp/rig/3-ambient/blink-open.png`.
- Reaction screenshots: `tmp/rig/4-reactions/workout-peak.png`, `tmp/rig/4-reactions/streak-peak.png`, `tmp/rig/4-reactions/badge-peak.png`, `tmp/rig/4-reactions/chest-peak.png`, `tmp/rig/4-reactions/rank-peak.png`.
- Hand screenshots: `tmp/rig/5-hand-poses/pose-0-open.png`, `tmp/rig/5-hand-poses/pose-1-fist.png`, `tmp/rig/5-hand-poses/pose-2-point.png`, `tmp/rig/5-hand-poses/pose-3-hug-wrap.png`, `tmp/rig/5-hand-poses/pose-4-lift.png`.
- Anchor screenshot: `tmp/rig/6-anchors/anchor-poses.png`.
- The CLI preview uses its default `#1D1D1D` backdrop. This fragment does not accept a `<Backboard>` element (verify rejected it), and `rive.yaml` was outside the requested scene-only edit scope, so the preview captures are not pure black.

## Not done

- Exact 80 ms temporal eye lead, randomized blink spacing, fully specific prop-touch acting, and literal clenched-hand artwork remain incomplete as described above.
- Publish and all commits were skipped per the sandbox instructions. No `.riv` was built/copied to `public/animations/demo/fitty_rig.riv`; no git command was run.
