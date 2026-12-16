# Fitty acting script (step 1 — owner approves before anything is animated)

Why: blind Codex judge 2026-12-15 scored mascot acting Fitty 4 vs Duo 9: "realistic humanoid doing repeated fitness poses; no readable face or personality. Duo reacts to the evolving flame with clear gaze, gestures and interaction."
Reference: Duolingo recorded on the owner's phone, `scratchpad/judge/duolingo/sheets/d2_11_from100s.png`, `d2_12_from110s.png` (flame evolve), `d2_04/05` (chest).

## What Duo does (measured from the frames, 250 ms apart)
Flame-evolve beat: 0.0 s the flame flies in → 0.5 s Duo pops up beside it and **looks at it** → 1.0 s hops and **hugs** it → 3.0 s the flame flashes red and Duo **leans back, eyes wide** → 3.5–6 s a ring swirls, Duo **watches it** → 6.0 s settles hugging the flame, **blinks**, holds still with CLAIM REWARD. Four readable feelings in 6 s: curious → happy → surprised → proud, each held ≥ 500 ms, and every one aimed at the prop.

## Rules for every Fitty moment
1. **Look first:** head and eyes turn to the thing (flame, medal, chest, rank row) 150–250 ms before anything happens.
2. **One feeling per beat, held 500–900 ms**, from: curious, surprised (wide), happy (crescent), proud (half-lid + chin up), determined (flat lid).
3. **Touch the prop** at the peak: hug, lift, point, catch.
4. **Never the same twice in a row:** each moment has its own reaction; routine days use a shorter version.
5. The button is usable while he acts (never block it). Sealed mask, no mouth: feelings come only from the eyes, head tilt and body.

## The five moments (timings from the moment the screen appears)
| Moment | 0–300 ms | 300–900 ms | 900–1600 ms | 1600 ms + (hold) |
|---|---|---|---|---|
| **Workout done** (summary rig) | lands, looks at the camera | **proud**: chin up, half-lid, fists on hips | **happy** crescent, double fist pump | breathing idle, slow blink every ~3 s |
| **Streak** | turns head to the grey flame, **curious** | flame ignites → **surprised** wide eyes, leans back 6° | leaps in, **hugs** the flame (exists now) | **happy**, eyes on the new number as it rolls |
| **Badge** | looks up at the medal dropping | **surprised** as it lands | reaches up, **taps** the medal, it spins | **proud**, points at it |
| **Chest** | crouches beside it, **curious** | each upgrade tap: small jump, **wide** eyes | lid opens: **leans in**, light on his face | **happy**, holds up the reward |
| **Rank climb** | eyes on his row | follows it up (head tracks the row) | **determined** fist as it overtakes | **proud** on "#5" |

## Step 2 (now): eyes that show feelings
The leaf-shaped A3 lens must read 5 moods clearly at 7–10 px eye height on the phone:
curious (round, slightly tilted), surprised (taller +35%, pupil-dot shrinks), happy (bottom lid up to a crescent), proud (top lid down 40%, flat), determined (top lid slanted inward 15°). Eye contrast ≥ 7:1.

## Step 3 (plan, not built): new rig abilities
1. **lookAt input** (x, y in -1..1): head turns up to ±25°, eyes shift up to ±30% of the socket, eyes lead the head by 80 ms.
2. **mood input** (enum 0–4 above), 160 ms cubic blend between moods (exists for some; extend to all five).
3. **Five reaction timelines** (`react-workout`, `react-streak`, `react-badge`, `react-chest`, `react-rank`), each following the table above, each with anticipation → action → follow-through and the body chain lag (pelvis → spine 2 f → chest 4 f → head 6 f).
4. **Hand poses:** open, fist, point, hug-wrap, lift (two-hand), bound to the arms so props can be held.
5. **Blink + breathing layer** running under every timeline (blink 120 ms every 2.5–4 s, random).
6. **Prop anchors:** a bone at each hand and the chest so the app can place the flame, medal or chest where he touches it.
Each ability goes into the phone demo first (old vs new Fitty side by side); the owner approves on the phone before it enters the app.
