# Reward System Goal (owner spec, 2026-12-13)

The `/goal` points here because the full spec is longer than the 4,000-character `/goal` limit.
Done means every item below is built, passes the gates, and the owner has approved it on the phone.

## Aim
Beat Duolingo's animation quality in every measurable term: physics, anticipation, follow-through, frame rate, choreography, audio-haptic sync and visual polish. Do this while building the complete 10-screen post-mission reward system. Work autonomously with the terminal, the Rive CLI (installed: rive 1.14.1 at `%USERPROFILE%\.rive\bin`), Playwright/Chrome and Figma. Don't ask the owner to do manual setup.

## Phase 1: Rive assets (`.rml` → `.riv`)
- **Runtime:** install `@rive-app/react-canvas`, since this is a React web app inside Capacitor.
- **Art quality:** no flat single-colour shapes. Every asset gets:
  - multi-layer depth shading, linear and radial gradients
  - rim light, glossy specular highlights, soft drop shadows
  - squash-and-stretch
- **Mascot:**
  - head and limb hierarchy
  - blinking eyes with pupils, cheek highlights, volumetric shading
  - crouch (scaleX 1.15, scaleY 0.85), then jump (scaleX 0.9, scaleY 1.12)
- **Chest:**
  - beveled planks, riveted trim bands
  - glowing keyhole core, inner golden light rays
  - hinged lid with perspective and specular edges
- **Files:** author `.rml` scenes with State Machines, Data Binding and Vector Feathering glows. `rive --verify` must report 0 errors and 0 warnings. Export to `public/animations/`:
  - `mascot_celebrate.riv` with `MascotSM`: trigger `celebrate`, loop `idle`, jump with anticipation and follow-through bounce.
  - `streak_flame.riv` with `FlameSM`: trigger `ignite`, boolean `isSuperGold`, inner and outer tongues, specular core, rising embers.
  - `badge_crest.riv` with `BadgeSM`: trigger `evolve`, number `tierColorIndex` (0–4), beveled metal rim, diagonal sheen sweep, colour and particle shift by tier.
  - `reward_chest.riv` with `ChestSM`: triggers `shake` and `open`, boolean `isLegendary`, anticipation, lid hinge physics, golden rays, confetti.

## Phase 1b: Real sound effects (`public/sounds/`)
- Download six crisp royalty-free `.mp3` files from Pixabay and record each licence in `public/sounds/LICENSES.md`:
  - `card_pop.mp3`
  - `flame_ignite.mp3`
  - `badge_clang.mp3`
  - `chest_shake.mp3`
  - `chest_open.mp3`
  - `coin_collect.mp3`
- Preload all six on mount, for zero-latency playback.

## Phase 2: Benchmarks (every screen must pass all 7)
1. **Physics, not lazy easing.** No `linear`, `ease` or `ease-in-out`, no static pop-ins and no whole-screen simultaneous fades.
   - Springs use stiffness 380, damping 22, mass 0.8.
   - Buttons press down to 0.96 and rebound to 1.0.
   - Overshoot goes 0.8 → 1.12 → 1.0.
2. **Three-phase Disney motion on every reward.**
   - Anticipation, 200–500 ms: squash, pull-back or a ±8° rattle.
   - Action, 350 ms: burst to 1.14×.
   - Follow-through, 500 ms+: directional confetti, light and ambient breathing or float.
3. **Staggered choreography.** Stat cards, 7-day checkmarks and league rows cascade 90 ms apart.
4. **Odometer numbers.** Every XP, energy, step, calorie and streak counter rolls through its digits, then pops from 1.2 to 1.0.
5. **Bézier rewards with HUD impact.**
   - Rewards fly from the chest along a curved quadratic arc into the top-right wallet pill.
   - The pill bounces from 1.25 to 1.0, with a +1 roll-up per landing.
6. **Frame-accurate audio and haptics.** Each sound fires with a `light`, `medium`, `heavy` or `success` haptic on the exact impact frame.
7. **Locked 60–120 fps, GPU-only.** Animate only `transform`, `opacity` and `clip-path`. Match the Figma frame's spacing, radius, type and colour.
- **Tap anywhere to skip.** A tap fast-forwards the active animation to its settled state and unlocks CONTINUE.

## Phase 3: Trigger rule and the 10 screens
**Trigger:** never celebrate partial progress (meal 1 of 3, partial steps). That progress updates quietly on Home. Celebrate only when a daily mission reaches 100%.

### Per mission (Workout 1/1, Meals, Steps 8,000/8,000): 5 screens
1. **Summary.**
   - `mascot_celebrate.riv` plays `celebrate`, with confetti.
   - Header: "Workout Complete!", or "Perfect Workout!" at 100%. Meals: "Meal Logged!". Steps: "Step Goal Smashed!".
   - Three cascading stat cards, each with `card_pop.mp3`:
     - Workout: XP, Completion %, Kcal burned.
     - Meals: XP, Meal calories, Protein/Macro score.
     - Steps: XP, Total steps, Kcal burned.
   - Sticky green CONTINUE.
2. **Category streak.**
   - `streak_flame.riv` plays `ignite`, with `flame_ignite.mp3`.
   - The odometer rolls +1 and the M T W T F S S tracker checks today with a bounce.
   - If this is the first mission completed today, the Master Daily Streak ignites.
3. **Badge.**
   - `badge_crest.riv` plays `evolve`, with `badge_clang.mp3`.
   - The badge, aura and particles are styled by streak tier. On milestone days the old shell cracks into the new colour.
   - "[CATEGORY] BADGE UNLOCKED!" or "BADGE POWERED UP!", with a next-tier progress pill.
   - Button: EQUIP & CONTINUE.
4. **Quest and chest.**
   - Wallet pill top-right. The quest card fills to 100%.
   - Chest: Bronze (Workout +15), Silver (Meals +20), Gold (Steps +25).
   - `reward_chest.riv` plays `shake` (500 ms, `chest_shake.mp3`), then `open` (400 ms, `chest_open.mp3`). Rewards arc to the wallet with `coin_collect.mp3`.
   - CONTINUE stays disabled until the animation finishes.
5. **Home.** The ring is checked, the tier badge is equipped and the Master flame is active. Skip this screen if all three missions are now done.

### Grand Finale (after the 3rd mission): 5 screens
1. **Trifecta.**
   - Three tier-coloured badges fly in from the edges and snap into a Trifecta Crown Shield.
   - The Master flame becomes the Gold Super Streak (`isSuperGold`), with fireworks.
   - "ALL DAILY MISSIONS COMPLETE!" and OPEN GRAND CHEST.
2. **Legendary chest.**
   - `reward_chest.riv` with `isLegendary`: heavy drop, screen shake, triple rattle, explosive lid burst.
   - Two reward cards: +100, which arcs to the wallet, and a 30-minute 2× XP Boost Potion.
   - Button: CLAIM REWARDS.
3. **Boost.** A pulsing 2× XP bottle and "2x XP BOOST ACTIVATED!" (30 minutes of double XP).
4. **League surge.**
   - The user's row lifts with a shadow and gains +100 bonus XP.
   - It slides past overtaken rows and crosses the ▲ PROMOTION ZONE line with a chime.
5. **Perfect Day Home.**
   - All three rings are gold and checked, all three badges equipped, and the Gold Super Streak is active.
   - Banner: "Perfect Trifecta Day! Come back tomorrow to evolve your badges."

## Final verification
1. Run `rive --verify` on every scene.
2. Start the dev server and open the app in Chrome.
3. Simulate completing missions 1, 2 and 3.
4. Confirm all 10 screens, the state machines, the audio, the arcs and tap-to-skip run cleanly at 60 fps with zero console errors.
5. Run the repo gates.
6. Install on the phone for the owner's approval.

## Owner decisions (2026-12-13, final)
The source of truth is the owner file `Downloads/goal Beat Duolingo's animation qual.txt`, followed "just as it says", with these owner answers:
- **Reward currency:** green Energy balls and the top-right Energy meter pill. No coins.
- **Meals:** the flow plays only at 3/3 meals. Nothing fires on meal 1 or 2, so the first-meal common chest is removed.
- **Flame:** keep the existing flame component and its colours exactly. No new flame .riv.
- **Badge tiers (medal colours, owner-approved tweak):**
  - 1–2 bronze, 3–6 silver, 7–13 gold.
  - 14–29 emerald, in Fitty's teal-green (#0FA3A8 / #2ED4C7).
  - 30+ diamond, with a gold #FFD700 rim and a violet #A855F7 sparkle.
- **Potion:** lime liquid and a gold cap, not purple.
- **Motion:** springs at stiffness 380, damping 22, mass 0.8; no ease curves.
- **Rive:** the free plan is OK, and the Rive splash watermark is accepted by the owner.
- **Mascot:** mascot_celebrate.riv is Fitty, keeping his sealed black mask.
- **Stat cards:** show the user's real numbers. The spec numbers are examples.
- **Reward amounts:** paid by the server only, as 15/20/25 per quest and 100 for the Grand Chest.
