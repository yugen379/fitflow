# UX layer: what is in, what was already there, what was left out (2026-12-04)

The rule used: add a pattern only if it helps the user and cannot make the app worse. Nothing here is a new feature.

## Added today

| Pattern | Where | Proof |
|---|---|---|
| Fill-up bars with spring physics and number roll-up | Fuel: calorie bar, three macro bars, counters | `proof:flows` (bar empty before, filled after a log) |
| Scale-down press state | every button, via the independent CSS `scale` property | `proof:touch`, phone |
| Shake-to-reject validation, with error haptic and a plain hint | Manual meal log (the disabled button said nothing) | phone |
| Hold-to-confirm with a filling ring | Delete account | `proof:flows`: short press does nothing, full hold fires once |
| Undo on a toast | removing a logged meal | `proof:flows` (delete, Undo, meal is back) |
| Metallic sheen on unlocked badges | Achievements | phone |
| Staggered list entry | Achievements grid | phone |
| Tabular numerals on numeric inputs | all `inputmode=numeric/decimal` fields | CSS |
| Line icons instead of emoji | Home, mission card | `proof:ui` |

All motion is switched off when the phone asks for reduced motion.

## Already in the app (checked, not rebuilt)

Haptic feedback (25 files, including the dock), particle confetti (level-up, missions), shimmer skeleton loading, active rings (`ProgressRing`, step dial), liquid fill (water tile), activity heat map (You), muscle map and 3D lab, glass cards, near-black OLED background, tabular numerals on `.num`, optimistic logging with an offline queue, progressive disclosure (Fuel, Home, Train), bento-style grids, bottom dock in the thumb zone, streak freeze, level-up celebration.

## Deliberately not added

| Pattern | Why not |
|---|---|
| Sonic branding / foley sounds | no sound assets, audio surprises people in the gym or at night, and it would need an off-by-default setting and a store declaration |
| Variable-reward loot boxes, fake "building your plan" progress steps, loss-aversion nudges | manipulative or dishonest; they trade trust for engagement |
| Lock-screen live activity, persistent workout timer notification | needs native Android work (foreground service), a real risk to battery and review; a separate task |
| Picture-in-picture, collapsible active-workout pill | changes how navigation works while a workout runs; needs a design decision, not a polish pass |
| Custom pull-to-refresh, rubber-band scrolling | the app's data is live-synced, so there is nothing to refresh; native overscroll already exists |
| Shared-element transitions, gyroscope parallax tilt, camera dolly | cost on mid-range phones; the app already tuned speed carefully (`proof:latency`) |
| Rive / Lottie state machines | a new dependency and new assets, and nothing in the app needs it |
| Tactile ruler and scrub wheel for entering numbers | a new input component for weights and amounts; worth doing as its own change with usability testing |
| Wrapped-style year review, shareable story cards, leagues, mascots | these are features, not UX polish |
