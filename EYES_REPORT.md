# Fitty eyes report — step 2

## Built

Hand-edited `rive/fitty_rig/scene.rml` only. The A3 sculpted face remains, the black mask stays sealed, and no mouth was added.

- **Curious** — `mood-normal` (legacy `mood=1`): enlarged the lens slightly and added a subtle 0.08 rad tilt.
- **Surprised** — `mood-wide` (legacy `mood=3`): lens height is 1.35x normal (35% taller); pupil is 0.6x.
- **Happy** — `mood-happy` (legacy `mood=2`): lower lid remains raised to form the crescent.
- **Proud** — `mood-proud` (legacy `mood=8`): flat top lid covers 40% of the lens height.
- **Determined** — `mood-determined` (legacy `mood=6`): top lid slants inward at 0.2618 rad (15°).
- Mood-state transitions already present in the scene are 160 ms cubic; retained.
- Darkened the socket glass behind the lens from `#0E1A06` to `#050604`; the lens core stays `#E6FFD6`. Their authored colors give approximately 18:1 contrast, above 7:1.

## Verification and captures

- `rive . --verify --format=json`: success; **0 errors, 0 warnings**.
- `rive inspect . --summary`: no problems.
- Captures: `tmp/moods/curious.png`, `tmp/moods/surprised.png`, `tmp/moods/happy.png`, `tmp/moods/proud.png`, `tmp/moods/determined.png`.
- Side-by-side eye sheet: `tmp/moods/sheet.png`.
- Inputs used for those captures are the existing legacy values listed above. Step 3 will add the requested 0–4 mood mapping.

## Not done

- Publish and git commit were skipped per the sandbox instructions. No demo `.riv` was built or copied to `public/animations/demo/fitty_rig.riv`.
- Captures are from the Rive CLI headless renderer at 480×720; they are not phone screenshots.
