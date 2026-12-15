# Fitty rig follow-up

## Done

- Look response: eyes retain their existing 60-frame motion; head/neck rotation starts 5 frames (about 83 ms at 60 fps) later and settles at frame 65.
- Ambient blink timing: extended the loop to 576 frames and placed blink events at 156, 390, and the loop boundary (intervals 2.6 s, 3.9 s, 3.1 s). The last blink closes at the loop boundary.
- Verify after the edit: `rive . --verify` reports 0 errors and 0 warnings.
- Screenshot: [idle.png](tmp/rig2/idle.png). This is the default preview, not a reaction peak capture.

## Not done

- `react-streak` arm wrap toward `anchorChest` at peak: not adjusted or visually checked.
- `react-chest` two-hand lift at peak: not adjusted or visually checked.
- `react-badge` pointing pose at hold: not adjusted or visually checked.
- Setting `handPose` inside each reaction timeline: not implemented. Existing reaction timelines key rig transforms, and I did not establish a valid RML binding mechanism to key the view-model number safely.
- Closed-fist articulation: existing pose only rotates the two Hand bones; finger-part transforms were not changed or verified. The current rig markup has hand images and no separately named finger parts.
- Requested reaction peak screenshots: not captured; only the default idle preview was captured.

`RIG_REPORT.md` was not found in `rive/fitty_rig` or its parent, so this report records the explicit checklist from the task.
