> **New here? Read [`docs/ABOUT_FITFLOW.md`](docs/ABOUT_FITFLOW.md) first:** what FitFlow is for, everything it has, and how it is built, tested and shipped.

# AGENTS.md: instructions for Cursor (and any other coding agent) on FitFlow

Written 2026-12-06 as a handoff from Claude Code. Read this whole file before touching anything.

## 0. Your ONLY job

Build and test **the character** (the new character feature the owner is building for the app) and nothing else.

The character's name is **Fitty** (the FitFlow mascot, like Duolingo's Duo). Code lives under `src/components/fitty/`. Fitty greets and reacts to the user, speaks in short friendly first-person lines, and never guilt-trips or shames.

**Everything else in this repo is finished, tested and shipped-quality. Do not touch it.**

## 0b. Build first, save locally, NO push until the owner approves

1. **Build the character first.** Do the whole job (build, then test) inside this app folder before anything else.
2. **Save it in this same app folder** (`fitflow_scale`), as normal files and local commits on the `feat/character` branch. Nothing leaves this computer.
3. **NEVER run `git push`**, never push a tag, never open a pull request, never deploy, never upload to Play. This holds even if the work looks finished and every test is green.
4. **Pushing happens only after the owner has looked at the character and says so in the chat** (for example "it is correct, push it"). Until that exact approval, the character stays only in the app folder. If the owner never approves, it simply stays local.
5. When you finish building, stop and tell the owner it is ready to review. Do not push "to be safe" or "so it is backed up".

### Allowed
- Create NEW files for the character (components, assets, hooks, a proof script).
- Make the **smallest possible hook-in edit** in an existing file only if the character cannot be shown without it (for example one import and one JSX line to mount it). Say exactly which line you changed in your final message.
- Add a character proof script and a `proof:character` entry in `package.json`.
- If the character needs new UI text: add the `t('…')` strings (see section 5).

### Forbidden (needs the owner's explicit yes in the chat, every time)
- Changing, refactoring, restyling, renaming, moving or deleting any existing screen, component, hook, service, route, rule, Cloud Function or test.
- Touching billing/subscriptions (`Pro.tsx`, `lib/billing.ts`, `functions/` Stripe code, prices). Prices are $4.99/mo and **$60.10/yr**. Never change them.
- Touching the step counter, food logging, barcode scanner, coach/AI proxy, retention/push, auth, Firestore rules or indexes.
- Touching Android native code, `build.gradle`, version numbers, keystore, `google-services.json`.
- Deploying or publishing anything: no `firebase deploy`, no `git push` (until the owner approves, see 0b), no tags, no Play uploads. The owner does those.
- "Cleaning up", upgrading dependencies, or fixing unrelated bugs you notice. Write them in your final message instead.

If a task seems to need a forbidden change, STOP and ask the owner.

## 1. Find the work in progress first

The owner says the character is about 95% done, but the code state is not recorded in this repo's docs. Before writing anything:
1. Run `git status` and `git log --oneline -15`; look for uncommitted or recent character files.
2. Search: `git grep -il "character"` and check `src/biomechanics/` (a 3D rig/avatar engine already exists: `rig.ts`, `avatarScene.ts`; the Lab lives at route `/lab`). Do not assume the character reuses it, and do not edit it. Read it, reuse by importing only if the owner says so.
3. Ask the owner what is left to finish and where the character should appear, if it is not obvious from the files.

## 2. Project facts

- **FitFlow**: fitness PWA + Capacitor Android app. React + Vite + TypeScript + Tailwind, Firebase (Auth, Firestore, Functions Node 22, Hosting), Stripe + RevenueCat/Play billing, Gemini AI via a server proxy.
- Repo: `Desktop\fitflow\fitflow_FINAL\fitflow_scale` (a git worktree). Branch `fix/v1.6.8-steps-speed-food`. Package id `com.fitflow.fitness`.
- Current build: v1.6.17 (versionCode 41).
- Read `CLAUDE.md` (UI rules), `DESIGN.md` (tokens), `docs/SCORECARD.md`.

## 3. Design rules (non-negotiable; from `CLAUDE.md`)

- Brand: dark canvas, neon lime (`#C6FF3D` family) and gold tokens. Use existing tokens from `DESIGN.md`. No purple/blue AI gradients, no glow effects, no heavy shadows.
- No card-in-card, no grid of identical rounded boxes. Radii 8 to 12px, hairline dividers, typography for hierarchy, `tabular-nums` on numbers.
- 8pt spacing grid. Touch targets 48px minimum. Animations 200 to 300ms ease-out.
- The app has a light theme too (`:root[data-theme="light"]` in `src/index.css`). The character must look right in BOTH themes. Check both.
- Respect reduced motion. Performance matters: the app is tuned for speed (kept-alive tabs, lazy chunks). Lazy-load any heavy 3D/asset code. Do not add a large dependency without asking.
- Run the design scanner before and after: `node ~/.claude/skills/avoid-ai-design/scripts/detect.mjs src` (skip if you do not have that skill; just follow the rules above).

## 4. How to run and test

```
npm install
npm run dev            # local dev server
npm run lint           # tsc --noEmit, must stay clean
```

Emulator-based proofs need **JDK 21+**. On this machine use Android Studio's JBR:
```
export JAVA_HOME="C:/Program Files/Android/Android Studio/jbr"
export PATH="$JAVA_HOME/bin:$PATH"
```
Free ports 8080, 9099, 9150 first (a leftover emulator makes proofs fail with "port taken").

### Gates: ALL must still pass when you finish (they pass today)
`npm run lint`, `proof:i18n` (42/42), `proof:mealmath` (130/130), `proof:backhandlers` (23/23), `proof:perf` (44/44), `proof:mission` (36/36), `proof:subscription` (100%), `proof:steps` (243/243), `proof:review` (32/32), `proof:ui`, `proof:csp`, `proof:flows`.

If any gate that passed before now fails, you broke something: fix YOUR change, never weaken or edit the test.

### Your own tests
- Add `scripts/character-proof.mjs` plus `"proof:character"` in `package.json`, in the same style as `scripts/perf-proof.mjs` or `scripts/biomechanics-proof.mjs`.
- Every check needs a **control**: prove it can FAIL (re-introduce the bug and see it go red) before reporting PASS.
- Test in dark AND light theme, on a small phone viewport (360x800) and desktop, and measure at scroll-bottom, not only the first screenful.
- Test loading, empty and error states, and that the app still works if the character fails to load (it must degrade gracefully, never crash a screen).
- If the owner's phone is connected over adb, test there too. Phone is an OPPO: start `adb install -r` in the background, wait for the install guide screen, then tap (940, 408). Never tap its ad buttons. Verify with `dumpsys package com.fitflow.fitness | grep lastUpdateTime` that the install really replaced the old build.

## 5. i18n rule

Every new `t('…')` string needs: `node scripts/i18n-proof.mjs --extract`, then the key added to all five locale files in `src/i18n/locales` (ms, id, es, pt, hi), then `npm run proof:i18n` back to all-pass. Only literal strings go in `t()`; no variables as the key.

## 6. Gotchas that already bit us

- Many files are CRLF. If you edit from a shell/script, normalise line endings before matching strings.
- In shell command text, `\b` can turn into a backspace character: write regexes in the editor, not via shell heredocs.
- `geminiService.ts` must stay Firebase-free (test harnesses import it).
- Kept-alive tabs leave other pages' elements in the DOM at zero width; query the visible element in tests.
- `.env` is gitignored and holds live keys: never print, commit or send it anywhere.
- Windows filesystem is case-insensitive, Linux CI is not: keep file-name casing consistent in imports.

## 7. Git

- Work on a NEW branch from the current one, for example `feat/character`. Commit small, with a clear message, locally only. Do not push, tag, or merge until the owner explicitly approves in the chat (section 0b).
- Before editing any existing file, list in the commit message which existing file you touched and why (should be 0 to 2 files).

## 8. Final message checklist

When done, report: files created, existing files touched (exact lines), proof results (with the failing-control evidence), screenshots in dark and light, and anything you noticed but did NOT fix.
