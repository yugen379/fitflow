# FitFlow refactor plan under the premium standard (written 2026-12-04)

Binding rules: `CLAUDE.md`. Tokens: `DESIGN.md`. Nothing in this plan removes a feature; it changes layout and styling only. Each screen gets the section 2 inventory re-checked immediately before its edit.

## What the standard changes everywhere (do first, once)

1. **Shape token.** Today most surfaces are `.glass` with `rounded-2xl`/`rounded-3xl`. Introduce `--radius-surface: 12px` and `--radius-control: 10px` in `index.css`, point `.glass`, `.btn-*` and sheets at them. One change, then visual QA on every screen. *Owner decision needed:* this softens-to-crisp change is visible app-wide.
2. **Hairline row primitive.** A `DataRow` (label left, value right, 1px `--border-subtle` divider, 48px min height) so editorial lists stop being boxes. Used by Home, Fuel, You, Settings, Library.
3. **Hero primitive.** A borderless `HeroMetric` (32-40px bold tabular value, 13px uppercase label, one progress track) for the top 30-35% of each screen.
4. **Scanner as a gate.** `detect.mjs` runs before and after every UI change. Baseline today: 118 findings (3 P0, 85 P1, 30 P2) on 210 files, before the cleanup in `e44459e`.

## Screen by screen

Format: Hero Anchor / Primary Action / Data Row Structure / what must stay wired (inventory).

### Fuel (first, it is the most used)
- **Hero:** calories left as a 40px number with the spring progress track, the three liquid vessels beneath it, no surrounding rounded boxes. Borderless.
- **Primary action:** one elevated surface (surface-2) holding search and the four log options (AI log, Photo, Scan, Manual) as a single 52px row of text-and-icon buttons, no per-button shell.
- **Rows:** re-log chips as a single hairline-separated strip; logged meals as `DataRow`s (swipe left to delete with Undo stays).
- **Must stay wired:** search with AI/branded suggestions and log-on-tap; the four log buttons; AI sheet (describe, hint, review list with grams and oil, edit text, log); scanner (live camera, blocked-camera recovery, label photo, product found); manual sheet; edit/delete sheet; swipe delete + Undo; re-log chips; "Adjust macro targets"; smart-target card; Meal plan link; the "+" button (`aria-label="Add meal"`, used by proofs); hidden photo input; Home-to-Fuel one-tap AI sheet flag.

### Home
- **Hero:** today's mission as a ring and three check pills (workout, calories, steps), typography-driven, borderless. The calorie row and its highlighted sub-box lose the inner rounded box (box-in-box today).
- **Primary action:** the coach briefing as the one elevated surface, with its single recommended next step as the 52px CTA.
- **Rows:** steps, water, sleep, habits, challenge, meal plan, Explore (library, recovery), community, weekly summary as hairline rows in that order. Water keeps its liquid tile as the one non-row element.
- **Must stay wired:** theme toggle, notification centre, XP bar, trial banner to Pro, all three mission rows and their routes, coach nudge actions and water shortcut, step permission and background-counting prompts, Health Connect prompt, water picker and presets, sleep to Recovery, habits, daily challenge (new/refresh), meal plan, library, recovery, community card (`data-testid="community-card"`, "Open feed"), weekly summary sheet, permissions prompt, weekly recap.

### Train
- **Hero:** the AI plan: title, exercise count, one 52px Start button. No tile.
- **Rows:** Strength, Cardio, Cycling, Swimming, Record a walk / run, Biomechanics Lab as hairline rows with icon and one-line hint, replacing the 2x2 tile grid and the two stacked cards.
- **Must stay wired:** AI plan generate/start, the four session types, custom AI workout builder ("+"), GPS recorder route, Biomechanics Lab, the active-workout overlay (sets, RPE, rest timer, form check, Back/discard guard, finish summary and share to feed).

### Coach, You, Community, Library, Meal plan, Settings
- **Coach:** hero is the conversation itself; input bar is the primary action (48px+); mic and send stay. Rows are messages, no nested bubbles-in-cards.
- **You:** hero is level + streak + weight trend as typography; progress, smart target, badges, devices, achievements, analytics, account, settings as hairline rows (no tile grid).
- **Community:** feed posts as flat rows with hairlines; leaderboard tab stays.
- **Library:** exercise rows (photo thumbnails stay, they are content), filters stay.
- **Meal plan:** day cards become one expandable row per day; the meal-type icons are already line icons.
- **Settings:** grouped hairline rows; delete account keeps hold-to-confirm.

## Order, exit tests, risk

| Step | Work | Exit test |
|---|---|---|
| 1 | Shape token + `DataRow` + `HeroMetric` | `proof:ui`, `proof:csp`, scanner no worse |
| 2 | Fuel | inventory above all wired; `proof:flows` 80/80; phone test |
| 3 | Home | inventory above; `proof:ui` Home checks; phone test |
| 4 | Train | active workout untouched; phone test of start, Back, discard |
| 5 | You, Coach, Community, Library, Meal plan, Settings | one at a time, each with its own inventory |

Each step is a separate commit, so any one can be reverted.

## Needs the owner's decision before step 1
1. **App-wide corner change** (rounded-2xl to 12px). It is the biggest visible change in this plan.
2. **Features removed earlier under the old process** (with your approval at the time): the four Home quick tiles, the Home coach-chat card, the Home camera button, and the Home "Discover" row (the route `/explore` still exists; Train has the better GPS recorder). Under the new lock these would need an explicit recorded approval; say if you want any of them back.
3. **Phone is disconnected right now**, so steps 2 to 5 need it plugged in for the phone test.
