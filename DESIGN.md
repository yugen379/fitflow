# FitFlow design system

The single source for tokens and rules. `CLAUDE.md` makes it binding; `src/index.css` is where the tokens live. Extend this file before inventing a one-off value.

## Subject

A training and nutrition coach used in short sessions, often one-handed, at the gym, in a kitchen or outdoors. The world it is made of: numbers (calories, grams, reps, steps), time, and effort. The interface should feel like instrumentation, not a feed.

## Colour tokens (dark canvas is the default)

| Token | Value | Job |
|---|---|---|
| `--bg` | `#04060A` | The canvas. Near-black, OLED friendly. |
| `--surface` | `#070A12` | Surface tier 1: sheets, the dock. |
| `--surface-2` | `#0E1422` | Surface tier 2: the one elevated primary-action surface per screen. |
| `--accent` (neon lime) | `#CCFF00` | Primary action, progress, "done", the brand. |
| `--accent-4` (gold) | `#FFB800` | Meal plan, caution, rank and reward moments. |
| `--accent-3` (cyan) | `#00F5FF` | Hydration, carbs, secondary data series. |
| `--accent-2` (red-pink) | `#FF3366` | Fats, destructive, over-target. |
| `--text` / `--text-dim` | `#F8FAFC` / `#8B95A8` | Primary and secondary text. |
| `--border-subtle` | `rgba(255,255,255,0.08)` | Hairline dividers. |

Colours carry data meaning: lime = protein/progress, cyan = carbs/water, red-pink = fats/danger, gold = reward/plan. Do not add purple or blue-violet gradients, and do not spend an accent on decoration.

## Type

- Display: **Bricolage Grotesque** (hero numbers, screen titles). Body: **Inter**. Numbers: **Geist Mono** via `.num`, always `tabular-nums`.
- Hero metric 32-40px bold; section header 13-14px uppercase tracked or semibold; secondary label 12-13px at 60% opacity.

## Space, shape, surface

- 8pt grid: 4, 8, 12, 16, 24, 32.
- Corners 8-12px; 9999px pills for tags and buttons. No card inside a card; group with hairlines and whitespace.
- At most two surface tiers above the canvas. No heavy shadows, no glow blobs, no frosted blur except over a real scrolling layer (the scrim behind a sheet).
- Touch targets 48-52px for primary controls.

## Motion

- Springs for state that moves with data (fills, counters); 200-300ms ease-out for UI. Easing curves: `--ease-out-expo`, `--ease-spring` (in `index.css`).
- Feedback layer in `index.css`: press scale, reject shake, badge sheen, staggered entry, all off under `prefers-reduced-motion`.
- Haptics through `src/lib/haptics.ts`.

## Components that exist (reuse, do not rebuild)

`AnimatedNumber`, `MacroVessel` (round liquid gauge), `ProgressRing`, `SwipeRow` (tap to open, swipe left to delete with Undo), `HoldToConfirm`, toast with action (`useToast`), `SetTable`, `MealDayCard`, `FloatingDock` + `DockTabs`.

## Known gaps against these rules (the refactor list)

The app was built before these rules, so it still has: rounded glass cards on most surfaces (`.glass` with `rounded-2xl`), boxes inside cards on the Home mission card and the meal-plan day cards, and uniform tile grids on Train. See `docs/REFACTOR_PLAN.md`.
