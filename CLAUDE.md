# FitFlow: standing rules for every session

These rules apply automatically to every prompt in this repo. They were set by the owner on 2026-12-04. `DESIGN.md` holds the real tokens they refer to, and `docs/SCORECARD.md` holds the scoring rubric.

## 1. Permanent UI & Layout Guardrails (No AI Slop)

- **Zero card-in-card nesting.** Never place rounded metric boxes or sub-cards inside a larger rounded container. Use flat, full-width rows separated by subtle 1px hairline dividers and open whitespace.
- **No uniform card grids.** Do not wrap every stat, button or list item in its own rounded shell (`rounded-2xl` / `rounded-3xl`). Keep border radii tight (8px to 10px max) or use borderless editorial sections.
- **Typography over containers.** Establish visual hierarchy with font weight, scale and tabular numerals (`tabular-nums`), not boxes, drop shadows or glowing borders.
- **Preserve design tokens.** Always use the existing dark background, neon lime and gold tokens. Never introduce generic purple/blue AI gradients or stock template layouts.
- **Auto-apply the design skill.** Whenever building or modifying any UI screen or component, follow the `avoid-ai-design` skill (`~/.claude/skills/avoid-ai-design`) and `DESIGN.md` without being reminded. Run its scanner (`node ~/.claude/skills/avoid-ai-design/scripts/detect.mjs src`) before and after a UI change. A clean scan is necessary, not sufficient.

## 2. Zero-feature-loss & functional integrity lock

- **Layout and styling only.** Never delete, simplify or stub out any existing feature, button, modal, route, state hook, API call or database query. If a removal is genuinely wanted, it needs the owner's explicit approval in that conversation, and the approval is recorded in the commit message.
- **1-to-1 component parity.** Every interactive trigger, loading state, empty state and data field present before a refactor must remain 100% functional after it.
- **Pre-refactor inventory.** Before editing any screen file, list its interactive actions and data bindings (buttons, links, inputs, sheets, listeners, writes), and verify each one is still wired up after the edit. Put the list in the commit message or the PR.

## 3. Premium app architecture and craft standards

The target is the standard of top consumer apps: Duolingo for habit and progression loops; Whoop, Strava and Apple Fitness for data clarity and layout craft.

### Screen composition and visual rhythm (above the fold)

- **One hero focal point per screen.** Open with a single dominant visual anchor (today's habit ring or path, active workout telemetry, or the daily calorie balance) in the top 30 to 35% of the viewport, with generous breathing room (24px+ vertical margins).
- **Asymmetric layout cadence.** Never stack identical boxes down a screen. Alternate on purpose:
  1. Hero telemetry or habit-progress header (borderless, typography-driven).
  2. One interactive primary action or coach prompt (elevated surface).
  3. Clean editorial data rows separated by 1px hairlines (`rgba(255,255,255,0.08)`).
- **8pt spatial grid.** Padding, gaps and section spacing are multiples of 4px and 8px (8, 12, 16, 24, 32).

### Duolingo-grade habit and progression mechanics

- **Tactile chunking and momentum.** Break daily goals into crisp micro-steps with clear completion states (filled check pills, animated progress tracks, an immediate visual payoff when a task completes).
- **Chunky interactive controls.** Primary CTAs and selectors are 48px to 52px minimum touch height, with clear active/pressed states and crisp contrast on the dark surface.
- **Rewarding micro-feedback.** Pair XP, streaks and level-ups with clean progress bars, subtle spring transitions (200 to 300ms ease-out) and celebration moments that never clutter the core data.

### Whoop / Apple Fitness data and typography craft

- **Typography does the heavy lifting.** Hierarchy comes from contrast in size, weight and opacity, not boxes:
  - Hero metrics: 32px to 40px bold, tabular-nums.
  - Section headers: 13px to 14px uppercase/tracked, or crisp semibold.
  - Secondary labels: 12px to 13px, muted (60% opacity).
- **Zero box-in-box nesting.** Group related metrics with alignment, subtle 1px dividers and whitespace.
- **Intentional surface elevation.** At most two background surface tiers above the base dark canvas, with crisp 10px to 12px corners (or 9999px pills for tags and buttons), and no heavy drop shadows or AI glow effects.
- **Brand palette lock.** Preserve the dark canvas, neon lime and gold tokens across all states.

## 4. Mandatory execution workflow

1. Before writing UI code, briefly outline the screen's **Hero Anchor**, **Primary Action** and **Data Row Structure**, and check it against sections 1 and 3.
2. Take the section 2 inventory of the screen.
3. Apply `avoid-ai-design` alongside these rules.
4. After the change: run the scanner, run the gates below, and test on the phone when it is connected.

## Working notes (hard-won, keep)

- **Gates:** `npm run lint`, `proof:ui`, `proof:csp`, `proof:flows`, `proof:i18n`, `proof:mealmath`, `proof:backhandlers`, `proof:perf`. Emulator proofs need `JAVA_HOME` set to Android Studio's `jbr` on PATH, and free ports 8080/9099/9150 (a leftover Firestore emulator makes them fail with "port taken").
- **Every new `t('…')` string** needs `node scripts/i18n-proof.mjs --extract`, then the key added to the five locale files (`src/i18n/locales`), then `proof:i18n` (42/42).
- **Editing files from the shell:** many files are CRLF; normalise before string matching. In command text, `\b` can turn into a backspace character: build regexes with `String.fromCharCode(92)` or use the Edit tool.
- **Kept-alive tabs** (`DockTabs`) leave other pages' elements in the DOM at zero width; query the visible one in proofs.
- **Phone (OPPO CPH2743):** start `adb install -r` in the background, wait for `InstallGuideActivity`, then tap (940, 408). Never tap its ad buttons.
- **Nothing ships by itself:** pushes go to the branch only; Play uploads and tags are the owner's step (`docs/OWNER_TODO.md`).
