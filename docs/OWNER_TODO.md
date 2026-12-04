# What only the owner can do (code cannot do these)

Written 2026-12-04. Everything below moves the scorecard (`docs/SCORECARD.md`) and none of it can be done by changing code.

## 1. Ship what is built (an hour)

- The server already has the AI-limit change (`geminiProxy`, deployed 2026-12-04). The app changes are committed on branch `fix/v1.6.8-steps-speed-food` and are NOT in any Play build yet.
- Build and upload a new AAB from this branch. Use `VITE_PLAY_STORE_BUILD=true`, blank the four `VITE_STRIPE_*` variables, then `bundleRelease` (recipe in `RELEASES.md`).
- Set the GitHub secret `VITE_USDA_API_KEY` (it is still unset in CI builds).

## 2. Get real users (the biggest gap)

The scorecard needs 50-100 real users and day-1 / day-7 retention, and 20+ Play reviews averaging 4.5+.
- Invite a closed-test group: friends, gym, classmates. Send the tester link from `PLAY_CLOSED_TEST.md`.
- Ask each person to log 3 real meals on day 1. The in-app review prompt only asks after a real win.
- Check retention in the Analytics page after a week: how many are back on day 1, 7 and 30.

## 3. Reach: an iPhone app ($99 a year)

About half of phone users in the US and Europe cannot install FitFlow. The iOS build already works in CI (`ios.yml`). Needs an Apple Developer account, then TestFlight.

## 4. Check the translations with people

The 5 extra languages are AI-written and machine-checked, not read by people. Ask one native speaker per language to skim Home, Fuel and Settings.

## 5. Remaining decisions

- Google Cloud: restrict the Firebase web API key by referrer, API and Android package (it is public by design, but should be restricted).
- Play Console: declare the microphone in the Data safety form (`docs/store/play-declarations.md`).
- The daily AI ceiling is now 3,000 calls (free users stop at 2,400). Change `AI_GLOBAL_CALLS_PER_DAY` in `functions/.env` if your budget differs. The budget alerts you set (RM25 / RM45) still apply.
