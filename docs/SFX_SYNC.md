# Reward sounds and haptics: sync to the picture

`npm run proof:sfxsync` (`scripts/sfx-sync-proof.mjs`) plays a whole day in headless Chrome: the workout,
meal and steps celebrations, then the Grand Finale. It uses the real hosts. Each sound and each tap is
checked against the frame it belongs to. **Every sound and every tap of the celebrations has a visible impact
measured on the picture**; a cue with none fails the run (the two "belongs to a visible impact" checks per day).

## The rules

| Rule | How it is measured |
| --- | --- |
| A cue lands within 50 ms of its visible impact (sound and haptic). | **Visual:** taken from the picture itself, sampled every frame. DOM motion: the computed transform, opacity and position, read once every rAF callback of the frame has updated the page (a task posted from the frame's rAF) and stamped with that frame. The drawn chest: the posed rig of each painted frame (`impactTrace.ts`, dev only). The Rive Fitty: the trigger's time plus the authored keyframe in `rive/fitty_rig/scene.rml`, on the first frame painted once it is due. Particle bursts (quest reward, crown, fireworks): the first painted frame of each burst (`stage/engine.ts` traces it, dev only). Energy balls: each ball's painted position (`fxProbe`), and the first frame without it once it has closed on the meter's icon end. Odometers: the text each one paints, frame by frame. Videos: the presented frame (`requestVideoFrameCallback`), and for the quick-win burst its light, read per frame. **Sound:** when its hit is heard: the call time plus the hit (the first sample at -6 dB of the peak) inside the slice as played (offset, rate). **Haptic:** the `navigator.vibrate` call. Worst of 2 full days. |
| Peak at or under -1 dBFS. | Every file decoded by Chrome, every slice as played, and the whole SFX bus with every play mixed at its real time. |
| Tail under 500 ms. | From the hit to the last sample above -50 dBFS, for every file and every slice as played. **One named exception:** `perfect_day.mp3`, see below. |
| Mute and the SFX toggle are honoured. | With `ff_victory_sound = off`, the **whole day** (all four celebrations) starts no sound at all: no file, no synth, no tick, no chime. The taps still play. |

**`perfect_day.mp3` (the Perfect Week fanfare).** Its four notes are kept. Its release, from the final note's hit
to the last sample above -50 dBFS, is checked at 500 ms or less (the measured value is in the file table). Its
full musical tail, from the first note to silence, is longer and is disclosed in the same table (column "Tail").
It plays only on the Perfect Week screen, which is not in the flows measured here.

**How each new class is measured.**

| Cue | Its visible impact |
| --- | --- |
| odometer_tick | One tick per digit place, on the frame that place first changes on screen in a run of counting (a run ends after 400 ms with no change). The app's rule (`Odometer.tsx`) and the proof's rule are the same; the timer ticks are gone. |
| energy_collect, and its light / success tap | The frame each ball goes into the meter: the first frame without it, after its last paint closed on the meter's icon end (within 90 px: they close at about 2 px/ms, so two to three frames of travel). That frame is when the app's own flight ends, the same event that fires the cue, so this row proves the cue is on the frame the ball is gone, not an independent arrival time; against the extrapolated arrival (last paint plus distance over speed), over the 60 balls of the committed run, the worst energy_collect hit is +32 ms and the worst tap +23 ms (from its dumps, not a check of the proof). The meter's icon end is `[data-xp-anchor]` less its 10 px inset (`METER_INSET`, hardcoded in the proof). |
| Lockup light taps | Each badge's first frame within 4 px of its seat (`SEAT` in `GrandFinale.tsx`). The taps now come from each badge's own motion (`onUpdate`), not a 380/470/560 ms timer. |
| Lockup success | The crown burst's first painted particles. |
| firework_pop | Each of the three pops' first painted particles. |
| Quest chest success | The reward sparks' first painted frame. |
| Badge success (milestone days) | The new medal's landing from its bounce. |
| Boost success | The lime ring's first pulse (its scale leaves 0.7). The tap now comes from the ring's motion, not a 900 ms timer. |
| Energy card chime (hero_sparkle) and its medium tap | The Energy count's final pop (its scale leaves 1), on the frame the count reaches its award. |
| Footage taps (workout clip) | The presented footage frame at each authored hit (`CUES` in `FittyVictoryStage.tsx`, authored against the owner's footage). This checks that each tap fires on the frame of its authored time; it does not find the hit in the footage itself. |
| Quick-win chime and success tap | The burst video's first presented frame at a quarter of its peak light or more (from black). It is bright from its first frame (about half its peak), so the cue now fires on that frame (`BurstClip` `onShow`). |

Home (`TodayMission`'s task ticks, their pops and success taps) is outside the celebrations: its sounds and taps are not paired.

**CONTROLS prove each check can fail:**
- the badge clang and its tap moved +120 ms in the real `BadgeScreen.tsx` source (through the same flow);
- **every new class moved +120 ms in its real source, on one full day** (odometer_tick, energy_collect and its taps, firework_pop, the lockup taps, every success tap, the Energy card chime, the footage taps, the quick-win chime): each class must fail the 50 ms check (the counts are in the last table);
- a clipped buffer; a 2 s decay; a buffer held loud for 2 s and then cut; two -3 dBFS hits on one frame on the bus;
- the one-frame guard: three card_pops, three ticks and a chime started in one task play as three; with the guard removed from the real `winSfx.ts` source they play as seven and the bus is at least 3 dB louder (the values are under the last table);
- the pacing gate: a page painting every 34.7 ms, and one at 7 ms with a 260 ms stall every 40 frames.

**A busy machine is not judged.** At 30 fps, or with frames stalling, a 50 ms window means nothing. A day whose
page painted slower than one frame per 20 ms (median), or whose slowest 1% of frames took more than 40 ms, is
played again after 30 s, up to 6 times. If it is still slow, the check fails. It is never skipped. A quiet
machine gives median 7 ms and p99 21-28 ms; runs made while other browser tests shared the machine gave p99
62-260 ms and stalls of seconds, and failed on jitter alone.

**One frame, one sound.** A busy phone can hold several cues back and start them on one frame. The same file
twice within 10 ms is heard as one sound, so the second is not started; from the third layer on, each new sound
is ducked (`winSfx.ts` `SAME_FRAME_MS`). It applies to every screen that uses `winSfx`; no call site starts the same file twice on purpose within 10 ms (checked by hand). **Disclosed:** one stalled run (run21, before the guard) mixed three card_pops, three ticks and the chime to -0.14 dBFS; the same stack started in one task without the guard peaks at about -1.6 dBFS, under the limit, so the -1 dBFS check does not depend on the guard in this test. The control shows what it does: seven plays become three and the bus is several dB quieter. At this Chrome's 7 ms frames, plays on adjacent frames also merge; on a 60 Hz phone (16.7 ms) only plays on one frame do.

**On a phone.** Timing here comes from a desktop's headless Chrome. On a phone, a slow frame can still make a
picture late. For that reason, these cues follow the picture, not a timer: the stat cards, the lockup's crown
and badges, the boost ring, the flame's ignite and the daily flame's pop, each Energy ball, each odometer digit,
the Energy card's pop, and the quick-win burst's first frame.

## What changed (only sound and haptic cues; no visual timing was touched)

| Beat | Before | Now |
| --- | --- | --- |
| Today's circle stamps | Sound and tap at the stamp's start, 175-190 ms early. | Both wait for the scale minimum (`STAMP_HIT_MS` 175). |
| Flame ignites | flame_ignite's whoosh peaks 434 ms into the file, so it was heard 240-280 ms late. | Offset 0.12 to 0.40 s, with a 4 ms fade-in so the slice does not click. The cue fires with the render that lights the flame; the tap comes 10 ms after. |
| Quest chest rattle | Sound and tap on the `shake` trigger, about 105 ms early against the lid's first knock. | The tap lands on the knock (`QUEST_KNOCK_MS` 140). The sound starts its 50 ms hit before it. |
| Quest chest lid | chest_open was up to 46 ms late. | 150 to 120 ms after `open`. |
| Quest and Grand Chest landing | A bright pop only. | The bright pop with a low thump under it (`sfx.thump()`: fitty_land at 0.9 rate and 0.7 level). |
| Grand Chest rattles | Taps at 0, 150 and 300 ms. They were 30-185 ms off the drawn lid knocks, and the third sound paired with nothing. | Each tap is on its knock (`RIVE_KNOCK_MS` 143/240/338). Each sound starts its hit before it. chest_open starts 45 ms before the lid snaps off. |
| Grand Finale lockup | combo_stamp and the heavy tap came at the snap's start, about 160 ms before the badges meet. The chime and flame came about 75 ms after the crown showed. | Stamp, chime, flame and heavy tap form one hit on the frame the badges meet and the crown flashes in. |
| League count-up | Not checked. | Checked: boost_power with the first changed number. |
| League climb | A tap only. | A soft whoosh (fitty_launch) as the row leaves its place, and the tap 25 ms after the climb starts. |
| League lock | league_surge peaked about 60 ms after the lock squash started. | It starts 60 ms early; the tap comes 30 ms after the lock. |
| Fitty liftoff and landings | The whoosh was 50-85 ms late. | The whoosh starts 50 ms early, and both landings' thumps start 15 ms early. |
| Badge crack (milestone days) | Not checked. | The rattle sound starts 30 ms before the shell's first swing. |
| Potion burst, count-up, clang | boost_power was 38-41 ms late. | boost_power offset 0.025 s, badge_clang offset 0.03 s. |
| Odometer ticks | One tick every 45 ms on a timer beside the count, rate-limited. | One tick per digit place, on the frame that place first changes (`ROLL_IDLE_MS` 400 ends a run). |
| Energy card chime and tap | On the award's arrival from the server, about 36 ms into the summary, while the card was still off screen. | On the frame the Energy count reaches its award and pops (`onDone`). |
| Quest chest success tap | On a timer 80 ms before the reward burst. | In the reward burst's own beat (`REWARD_AT`), with the sparks. |
| Quest and daily chest lid tap | The heavy tap on the chest's clock, 30-50 ms after the lid's sound. | On the hit inside the lid's sound: `OPEN_TAP_MS` (50 ms) after `sfx.open()`. |
| Lockup light taps | A 380/470/560 ms timer. | Each badge's own motion: the frame it is within 4 px of its seat. |
| Lockup success tap | Part of the timer score. | With the crown burst (`CROWN_MS` + 120). |
| Boost success tap | A 900 ms timer. | The lime ring's first pulse (`onUpdate`). |
| Quick-win chime and success tap | On the clip step's start, before the burst video's first frame (up to 170 ms early). | On the burst video's first presented frame (`BurstClip` `onShow`, asked for as the element is created: asked for in the effect it came 20-55 ms late). |
| Same file on one frame | Stacked (a stall once mixed three card_pops and three ticks to -0.14 dBFS). | Heard once; a third layer and on is ducked (`SAME_FRAME_MS` 10). |
| Chest landing thump | Started 40 ms before the touchdown: heard 17-51 ms early. | Starts 20 ms before it (`THUMP_LEAD_MS`). |
| Footage taps (workout clip) | Read from the media clock (`currentTime`) each frame, which runs ahead of the presented frame: up to 55 ms early on a busy machine. | Fired on the presented frame at each authored time (`requestVideoFrameCallback` `mediaTime`), with the clock as the fallback. |

**Files.** `scripts/sfx-master.mjs` faded nine files with a raised cosine, 0.2-0.44 s after their hit
(perfect_day after its last note), then cut them. It also lowered card_pop from 0 dBFS to -3 dBFS, and
card_pop's gain went 0.42 to 0.6 to keep its level. Re-encoding cost the faded files about 0.5 dB of peak.
Run it with an ffmpeg binary: `FFMPEG=path/to/ffmpeg node scripts/sfx-master.mjs`. It leaves a file that
already passes alone.

## The sync table

From the committed run (npm run proof:sfxsync, 426/426, 2 days, PROOF_PORT 5320).

**The tally is not a fixed number (Codex r12-r15 "422/422 vs 426/426", reconciled 2026-12-15).** The checks this proof
prints are made from the beats it measured (one check per beat, per cue file and per haptic) plus fixed checks and
controls, so the total moves whenever the celebration code or the proof changes: 424/424 at 6a06778, 426/426 at
fde32d5 (this table; the commit added a control), and the 422/422 in codex-r12/measurements.md was an agent run at
a9f3fd5, 21 commits later, with 16 celebration files and the proof itself changed. Neither number was wrong; they were
two different HEADs quoted side by side. Since 2026-12-15 the proof (a) FAILS if its days measured different beat
inventories (so one run can never shrink its own tally silently; control: a day missing one beat is caught) and
(b) prints `tally source: proof <sha1 of the script>, N beats / S sound cues / H haptic cues` next to the total and
in this table's header, so any N/N quoted is tied to one proof version and one beat inventory. This table was not
regenerated on 2026-12-15: the machine was too loaded (other agents' proofs) for a day to pass the pacing gate.

Measured 2026-12-14, 2 day(s). Visual and cue ms: from the screen's start, day 1 (the cue: when its hit is heard, or the tap fires). Delta: cue - visual, the worst of the days.

| Beat | Visual ms | Cue ms | Delta | File | Peak (as played) | Tail (as played) |
| --- | ---: | ---: | ---: | --- | ---: | ---: |
| workout: Fitty leaves the floor | 1097 | 1095 | +3 ms | fitty_launch.mp3 | -7.9 dBFS | 231 ms |
| workout: Fitty lands (impact squash) | 1729 | 1746 | +17 ms | fitty_land.mp3 | -5.4 dBFS | 344 ms |
| workout: Fitty lands (impact squash) | 1729 | 1738 | +9 ms | haptic medium |  |  |
| workout: Fitty rebound hop | 1931 | 1934 | +3 ms | fitty_hop.mp3 | -10.0 dBFS | 372 ms |
| workout: Fitty hero landing | 2333 | 2335 | -4 ms | fitty_land.mp3 | -9.8 dBFS | 305 ms |
| workout: Fitty hero landing | 2333 | 2322 | -17 ms | hero_sparkle.mp3 | -11.0 dBFS | 394 ms |
| workout: Fitty hero landing | 2333 | 2335 | -7 ms | haptic light |  |  |
| workout: stat card 1 lands | 736 | 751 | +15 ms | card_pop.mp3 | -9.9 dBFS | 265 ms |
| workout: stat card 1 lands | 736 | 743 | +7 ms | haptic light |  |  |
| workout: stat card 2 lands | 833 | 843 | +10 ms | card_pop.mp3 | -10.0 dBFS | 250 ms |
| workout: stat card 2 lands | 833 | 835 | +2 ms | haptic light |  |  |
| workout: stat card 3 lands | 896 | 927 | +31 ms | card_pop.mp3 | -10.0 dBFS | 236 ms |
| workout: stat card 3 lands | 896 | 921 | +25 ms | haptic light |  |  |
| workout: the Energy card counts up to its award | 1590 | 1584 | -6 ms | hero_sparkle.mp3 | -12.3 dBFS | 371 ms |
| workout: the Energy card counts up to its award | 1590 | 1580 | -10 ms | haptic medium |  |  |
| workout: flame ignites (stretch from the crouch) | 320 | 349 | +29 ms | flame_ignite.mp3 | -10.3 dBFS | 282 ms |
| workout: flame ignites (stretch from the crouch) | 320 | 332 | +12 ms | haptic heavy |  |  |
| workout: daily streak flame pops | 458 | 461 | +9 ms | card_pop.mp3 | -10.0 dBFS | 224 ms |
| workout: daily streak flame pops | 458 | 454 | -4 ms | haptic medium |  |  |
| workout: today's circle stamps | 833 | 844 | +11 ms | card_pop.mp3 | -10.0 dBFS | 195 ms |
| workout: today's circle stamps | 833 | 838 | +5 ms | haptic medium |  |  |
| workout: medal hits the floor | 910 | 942 | +32 ms | badge_clang.mp3 | -13.5 dBFS | 393 ms |
| workout: medal hits the floor | 910 | 941 | +31 ms | haptic heavy |  |  |
| workout: quest chest lands | 399 | 392 | +8 ms | card_pop.mp3 | -10.0 dBFS | 236 ms |
| workout: quest chest lands | 399 | 394 | -5 ms | fitty_land.mp3 | -8.5 dBFS | 382 ms |
| workout: quest chest lands | 399 | 394 | -5 ms | haptic medium |  |  |
| workout: quest chest rattles (first lid knock) | 640 | 648 | +8 ms | chest_shake.mp3 | -8.4 dBFS | 393 ms |
| workout: quest chest rattles (first lid knock) | 640 | 650 | +10 ms | haptic heavy |  |  |
| workout: quest chest lid bursts | 994 | 1010 | +18 ms | chest_open.mp3 | -6.8 dBFS | 403 ms |
| workout: quest chest lid bursts | 994 | 1004 | +16 ms | haptic heavy |  |  |
| workout: "+N" appears | 1563 | 1549 | -14 ms | hero_sparkle.mp3 | -12.3 dBFS | 371 ms |
| workout: "+N" appears | 1563 | 1546 | -17 ms | haptic medium |  |  |
| workout: the Energy bursts out of the chest | 1226 | 1226 | 0 ms | haptic success |  |  |
| workout: Energy ball 1 of 8 reaches the meter | 3312 | 3327 | +15 ms | energy_collect.mp3 | -13.3 dBFS | 387 ms |
| workout: Energy ball 1 of 8 reaches the meter | 3312 | 3318 | +6 ms | haptic light |  |  |
| workout: Energy ball 2 of 8 reaches the meter | 3368 | 3381 | +13 ms | energy_collect.mp3 | -13.4 dBFS | 371 ms |
| workout: Energy ball 2 of 8 reaches the meter | 3368 | 3372 | +4 ms | haptic light |  |  |
| workout: Energy ball 3 of 8 reaches the meter | 3396 | 3411 | +15 ms | energy_collect.mp3 | -13.3 dBFS | 357 ms |
| workout: Energy ball 3 of 8 reaches the meter | 3396 | 3402 | +6 ms | haptic light |  |  |
| workout: Energy ball 4 of 8 reaches the meter | 3444 | 3458 | +15 ms | energy_collect.mp3 | -13.5 dBFS | 344 ms |
| workout: Energy ball 4 of 8 reaches the meter | 3444 | 3450 | +7 ms | haptic light |  |  |
| workout: Energy ball 5 of 8 reaches the meter | 3500 | 3511 | +12 ms | energy_collect.mp3 | -13.5 dBFS | 332 ms |
| workout: Energy ball 5 of 8 reaches the meter | 3500 | 3503 | +4 ms | haptic light |  |  |
| workout: Energy ball 6 of 8 reaches the meter | 3542 | 3556 | +15 ms | energy_collect.mp3 | -13.4 dBFS | 320 ms |
| workout: Energy ball 6 of 8 reaches the meter | 3542 | 3548 | +7 ms | haptic light |  |  |
| workout: Energy ball 7 of 8 reaches the meter | 3590 | 3600 | +10 ms | energy_collect.mp3 | -13.3 dBFS | 310 ms |
| workout: Energy ball 7 of 8 reaches the meter | 3590 | 3593 | +3 ms | haptic light |  |  |
| workout: Energy ball 8 of 8 reaches the meter | 3618 | 3637 | +19 ms | energy_collect.mp3 | -13.5 dBFS | 300 ms |
| workout: Energy ball 8 of 8 reaches the meter | 3618 | 3630 | +12 ms | haptic success |  |  |
| meal: Fitty leaves the floor | 827 | 823 | -4 ms | fitty_launch.mp3 | -7.9 dBFS | 231 ms |
| meal: Fitty lands (impact squash) | 1451 | 1459 | +8 ms | fitty_land.mp3 | -5.4 dBFS | 344 ms |
| meal: Fitty lands (impact squash) | 1451 | 1441 | -10 ms | haptic medium |  |  |
| meal: Fitty rebound hop | 1653 | 1655 | +3 ms | fitty_hop.mp3 | -10.0 dBFS | 372 ms |
| meal: Fitty hero landing | 2042 | 2048 | -10 ms | fitty_land.mp3 | -9.8 dBFS | 305 ms |
| meal: Fitty hero landing | 2042 | 2035 | -23 ms | hero_sparkle.mp3 | -11.0 dBFS | 394 ms |
| meal: Fitty hero landing | 2042 | 2042 | -14 ms | haptic light |  |  |
| meal: stat card 1 lands | 771 | 784 | +13 ms | card_pop.mp3 | -9.9 dBFS | 265 ms |
| meal: stat card 1 lands | 771 | 776 | +5 ms | haptic light |  |  |
| meal: stat card 2 lands | 861 | 874 | +13 ms | card_pop.mp3 | -10.0 dBFS | 250 ms |
| meal: stat card 2 lands | 861 | 867 | +6 ms | haptic light |  |  |
| meal: stat card 3 lands | 944 | 957 | +13 ms | card_pop.mp3 | -10.0 dBFS | 236 ms |
| meal: stat card 3 lands | 944 | 950 | +6 ms | haptic light |  |  |
| meal: the Energy card counts up to its award | 1625 | 1619 | -6 ms | hero_sparkle.mp3 | -12.3 dBFS | 371 ms |
| meal: the Energy card counts up to its award | 1625 | 1615 | -10 ms | haptic medium |  |  |
| meal: flame ignites (stretch from the crouch) | 306 | 325 | +21 ms | flame_ignite.mp3 | -10.3 dBFS | 282 ms |
| meal: flame ignites (stretch from the crouch) | 306 | 302 | -4 ms | haptic heavy |  |  |
| meal: today's circle stamps | 827 | 838 | +16 ms | card_pop.mp3 | -10.0 dBFS | 195 ms |
| meal: today's circle stamps | 827 | 832 | +10 ms | haptic medium |  |  |
| meal: medal hits the floor | 889 | 908 | +19 ms | badge_clang.mp3 | -13.5 dBFS | 393 ms |
| meal: medal hits the floor | 889 | 907 | +18 ms | haptic heavy |  |  |
| meal: old medal starts to rattle (crack) | 104 | 102 | +15 ms | chest_shake.mp3 | -8.4 dBFS | 393 ms |
| meal: old medal starts to rattle (crack) | 104 | 87 | -17 ms | haptic medium |  |  |
| meal: new medal lands from its bounce | 1167 | 1160 | -7 ms | haptic success |  |  |
| meal: quest chest lands | 316 | 323 | +8 ms | card_pop.mp3 | -10.0 dBFS | 236 ms |
| meal: quest chest lands | 316 | 316 | -6 ms | fitty_land.mp3 | -8.5 dBFS | 382 ms |
| meal: quest chest lands | 316 | 312 | -8 ms | haptic medium |  |  |
| meal: quest chest rattles (first lid knock) | 566 | 577 | +11 ms | chest_shake.mp3 | -8.4 dBFS | 393 ms |
| meal: quest chest rattles (first lid knock) | 566 | 572 | +6 ms | haptic heavy |  |  |
| meal: quest chest lid bursts | 931 | 940 | +17 ms | chest_open.mp3 | -6.8 dBFS | 403 ms |
| meal: quest chest lid bursts | 931 | 933 | +10 ms | haptic heavy |  |  |
| meal: "+N" appears | 1486 | 1486 | -1 ms | hero_sparkle.mp3 | -12.3 dBFS | 371 ms |
| meal: "+N" appears | 1486 | 1483 | -5 ms | haptic medium |  |  |
| meal: the Energy bursts out of the chest | 1162 | 1162 | 0 ms | haptic success |  |  |
| meal: Energy ball 1 of 8 reaches the meter | 3222 | 3234 | +13 ms | energy_collect.mp3 | -13.3 dBFS | 387 ms |
| meal: Energy ball 1 of 8 reaches the meter | 3222 | 3225 | +4 ms | haptic light |  |  |
| meal: Energy ball 2 of 8 reaches the meter | 3271 | 3286 | +15 ms | energy_collect.mp3 | -13.4 dBFS | 371 ms |
| meal: Energy ball 2 of 8 reaches the meter | 3271 | 3277 | +6 ms | haptic light |  |  |
| meal: Energy ball 3 of 8 reaches the meter | 3306 | 3323 | +17 ms | energy_collect.mp3 | -13.3 dBFS | 357 ms |
| meal: Energy ball 3 of 8 reaches the meter | 3306 | 3314 | +8 ms | haptic light |  |  |
| meal: Energy ball 4 of 8 reaches the meter | 3354 | 3365 | +12 ms | energy_collect.mp3 | -13.5 dBFS | 344 ms |
| meal: Energy ball 4 of 8 reaches the meter | 3354 | 3357 | +4 ms | haptic light |  |  |
| meal: Energy ball 5 of 8 reaches the meter | 3403 | 3415 | +12 ms | energy_collect.mp3 | -13.5 dBFS | 332 ms |
| meal: Energy ball 5 of 8 reaches the meter | 3403 | 3408 | +5 ms | haptic light |  |  |
| meal: Energy ball 6 of 8 reaches the meter | 3444 | 3457 | +13 ms | energy_collect.mp3 | -13.4 dBFS | 320 ms |
| meal: Energy ball 6 of 8 reaches the meter | 3444 | 3449 | +5 ms | haptic light |  |  |
| meal: Energy ball 7 of 8 reaches the meter | 3486 | 3496 | +13 ms | energy_collect.mp3 | -13.3 dBFS | 310 ms |
| meal: Energy ball 7 of 8 reaches the meter | 3486 | 3489 | +6 ms | haptic light |  |  |
| meal: Energy ball 8 of 8 reaches the meter | 3528 | 3539 | +11 ms | energy_collect.mp3 | -13.5 dBFS | 300 ms |
| meal: Energy ball 8 of 8 reaches the meter | 3528 | 3532 | +4 ms | haptic success |  |  |
| steps: Fitty leaves the floor | 667 | 654 | -13 ms | fitty_launch.mp3 | -7.9 dBFS | 231 ms |
| steps: Fitty lands (impact squash) | 1306 | 1303 | -3 ms | fitty_land.mp3 | -5.4 dBFS | 344 ms |
| steps: Fitty lands (impact squash) | 1306 | 1299 | -7 ms | haptic medium |  |  |
| steps: Fitty rebound hop | 1493 | 1501 | +8 ms | fitty_hop.mp3 | -10.0 dBFS | 372 ms |
| steps: Fitty hero landing | 1889 | 1892 | -8 ms | fitty_land.mp3 | -9.8 dBFS | 305 ms |
| steps: Fitty hero landing | 1889 | 1879 | -21 ms | hero_sparkle.mp3 | -11.0 dBFS | 394 ms |
| steps: Fitty hero landing | 1889 | 1890 | -14 ms | haptic light |  |  |
| steps: stat card 1 lands | 708 | 720 | +12 ms | card_pop.mp3 | -9.9 dBFS | 265 ms |
| steps: stat card 1 lands | 708 | 713 | +5 ms | haptic light |  |  |
| steps: stat card 2 lands | 778 | 790 | +12 ms | card_pop.mp3 | -10.0 dBFS | 250 ms |
| steps: stat card 2 lands | 778 | 783 | +5 ms | haptic light |  |  |
| steps: stat card 3 lands | 875 | 884 | +9 ms | card_pop.mp3 | -10.0 dBFS | 236 ms |
| steps: stat card 3 lands | 875 | 877 | +2 ms | haptic light |  |  |
| steps: flame ignites (stretch from the crouch) | 306 | 331 | +25 ms | flame_ignite.mp3 | -10.3 dBFS | 282 ms |
| steps: flame ignites (stretch from the crouch) | 306 | 319 | +13 ms | haptic heavy |  |  |
| steps: today's circle stamps | 819 | 829 | +11 ms | card_pop.mp3 | -10.0 dBFS | 195 ms |
| steps: today's circle stamps | 819 | 823 | +5 ms | haptic medium |  |  |
| steps: medal hits the floor | 889 | 907 | +18 ms | badge_clang.mp3 | -13.5 dBFS | 393 ms |
| steps: medal hits the floor | 889 | 906 | +17 ms | haptic heavy |  |  |
| steps: old medal starts to rattle (crack) | 90 | 100 | +15 ms | chest_shake.mp3 | -8.4 dBFS | 393 ms |
| steps: old medal starts to rattle (crack) | 90 | 80 | -10 ms | haptic medium |  |  |
| steps: new medal lands from its bounce | 1167 | 1162 | -5 ms | haptic success |  |  |
| steps: quest chest lands | 310 | 310 | +7 ms | card_pop.mp3 | -10.0 dBFS | 236 ms |
| steps: quest chest lands | 310 | 316 | +6 ms | fitty_land.mp3 | -8.5 dBFS | 382 ms |
| steps: quest chest lands | 310 | 308 | -2 ms | haptic medium |  |  |
| steps: quest chest rattles (first lid knock) | 578 | 585 | +7 ms | chest_shake.mp3 | -8.4 dBFS | 393 ms |
| steps: quest chest rattles (first lid knock) | 578 | 582 | +4 ms | haptic heavy |  |  |
| steps: quest chest lid bursts | 931 | 947 | +22 ms | chest_open.mp3 | -6.8 dBFS | 403 ms |
| steps: quest chest lid bursts | 931 | 941 | +13 ms | haptic heavy |  |  |
| steps: "+N" appears | 1493 | 1488 | -11 ms | hero_sparkle.mp3 | -12.3 dBFS | 371 ms |
| steps: "+N" appears | 1493 | 1485 | -14 ms | haptic medium |  |  |
| steps: the Energy bursts out of the chest | 1163 | 1164 | +1 ms | haptic success |  |  |
| steps: Energy ball 1 of 8 reaches the meter | 3229 | 3241 | +12 ms | energy_collect.mp3 | -13.3 dBFS | 387 ms |
| steps: Energy ball 1 of 8 reaches the meter | 3229 | 3232 | +3 ms | haptic light |  |  |
| steps: Energy ball 2 of 8 reaches the meter | 3271 | 3286 | +15 ms | energy_collect.mp3 | -13.4 dBFS | 371 ms |
| steps: Energy ball 2 of 8 reaches the meter | 3271 | 3277 | +6 ms | haptic light |  |  |
| steps: Energy ball 3 of 8 reaches the meter | 3313 | 3329 | +16 ms | energy_collect.mp3 | -13.3 dBFS | 357 ms |
| steps: Energy ball 3 of 8 reaches the meter | 3313 | 3321 | +8 ms | haptic light |  |  |
| steps: Energy ball 4 of 8 reaches the meter | 3361 | 3373 | +12 ms | energy_collect.mp3 | -13.5 dBFS | 344 ms |
| steps: Energy ball 4 of 8 reaches the meter | 3361 | 3365 | +4 ms | haptic light |  |  |
| steps: Energy ball 5 of 8 reaches the meter | 3403 | 3416 | +13 ms | energy_collect.mp3 | -13.5 dBFS | 332 ms |
| steps: Energy ball 5 of 8 reaches the meter | 3403 | 3408 | +5 ms | haptic light |  |  |
| steps: Energy ball 6 of 8 reaches the meter | 3451 | 3467 | +16 ms | energy_collect.mp3 | -13.4 dBFS | 320 ms |
| steps: Energy ball 6 of 8 reaches the meter | 3451 | 3459 | +8 ms | haptic light |  |  |
| steps: Energy ball 7 of 8 reaches the meter | 3500 | 3512 | +12 ms | energy_collect.mp3 | -13.3 dBFS | 310 ms |
| steps: Energy ball 7 of 8 reaches the meter | 3500 | 3505 | +5 ms | haptic light |  |  |
| steps: Energy ball 8 of 8 reaches the meter | 3535 | 3548 | +13 ms | energy_collect.mp3 | -13.5 dBFS | 300 ms |
| steps: Energy ball 8 of 8 reaches the meter | 3535 | 3541 | +6 ms | haptic success |  |  |
| grand: badges meet, the crown flashes in | 1076 | 1091 | +15 ms | combo_stamp.mp3 | -4.0 dBFS | 229 ms |
| grand: badges meet, the crown flashes in | 1076 | 1086 | +10 ms | hero_sparkle.mp3 | -12.3 dBFS | 371 ms |
| grand: badges meet, the crown flashes in | 1076 | 1116 | +40 ms | flame_ignite.mp3 | -13.2 dBFS | 265 ms |
| grand: badges meet, the crown flashes in | 1076 | 1082 | +6 ms | haptic heavy |  |  |
| grand: workout badge lands on its seat | 403 | 407 | +4 ms | haptic light |  |  |
| grand: steps badge lands on its seat | 500 | 502 | +2 ms | haptic light |  |  |
| grand: meal badge lands on its seat | 569 | 571 | +14 ms | haptic light |  |  |
| grand: the crown bursts (foil and sparks) | 1301 | 1301 | +1 ms | haptic success |  |  |
| grand: firework 1 bursts | 1429 | 1435 | +7 ms | firework_pop.mp3 | -12.3 dBFS | 404 ms |
| grand: firework 2 bursts | 1700 | 1706 | +6 ms | firework_pop.mp3 | -12.2 dBFS | 380 ms |
| grand: firework 3 bursts | 1995 | 2001 | +6 ms | firework_pop.mp3 | -12.3 dBFS | 358 ms |
| grand: Grand Chest lands | 342 | 351 | +9 ms | card_pop.mp3 | -10.0 dBFS | 236 ms |
| grand: Grand Chest lands | 342 | 342 | +2 ms | fitty_land.mp3 | -8.5 dBFS | 382 ms |
| grand: Grand Chest lands | 342 | 350 | +8 ms | haptic heavy |  |  |
| grand: Grand Chest rattle 1 (lid knock) | 1723 | 1718 | -8 ms | chest_shake.mp3 | -9.8 dBFS | 392 ms |
| grand: Grand Chest rattle 1 (lid knock) | 1723 | 1724 | +1 ms | haptic light |  |  |
| grand: Grand Chest rattle 2 (lid knock) | 1816 | 1821 | +5 ms | chest_shake.mp3 | -8.4 dBFS | 357 ms |
| grand: Grand Chest rattle 2 (lid knock) | 1816 | 1817 | -7 ms | haptic medium |  |  |
| grand: Grand Chest rattle 3 (lid knock) | 1917 | 1917 | -7 ms | chest_shake.mp3 | -7.2 dBFS | 327 ms |
| grand: Grand Chest rattle 3 (lid knock) | 1917 | 1917 | -4 ms | haptic heavy |  |  |
| grand: Grand Chest lid bursts | 2143 | 2146 | +9 ms | chest_open.mp3 | -6.8 dBFS | 403 ms |
| grand: Grand Chest lid bursts | 2143 | 2131 | -12 ms | haptic success |  |  |
| grand: Energy ball 1 of 6 reaches the meter | 3708 | 3722 | +15 ms | energy_collect.mp3 | -13.3 dBFS | 387 ms |
| grand: Energy ball 1 of 6 reaches the meter | 3708 | 3713 | +6 ms | haptic light |  |  |
| grand: Energy ball 2 of 6 reaches the meter | 3764 | 3778 | +18 ms | energy_collect.mp3 | -13.4 dBFS | 371 ms |
| grand: Energy ball 2 of 6 reaches the meter | 3764 | 3769 | +9 ms | haptic light |  |  |
| grand: Energy ball 3 of 6 reaches the meter | 3826 | 3838 | +15 ms | energy_collect.mp3 | -13.3 dBFS | 357 ms |
| grand: Energy ball 3 of 6 reaches the meter | 3826 | 3829 | +6 ms | haptic light |  |  |
| grand: Energy ball 4 of 6 reaches the meter | 3882 | 3894 | +18 ms | energy_collect.mp3 | -13.5 dBFS | 344 ms |
| grand: Energy ball 4 of 6 reaches the meter | 3882 | 3886 | +10 ms | haptic light |  |  |
| grand: Energy ball 5 of 6 reaches the meter | 3944 | 3960 | +16 ms | energy_collect.mp3 | -13.5 dBFS | 332 ms |
| grand: Energy ball 5 of 6 reaches the meter | 3944 | 3953 | +9 ms | haptic light |  |  |
| grand: Energy ball 6 of 6 reaches the meter | 4000 | 4012 | +13 ms | energy_collect.mp3 | -13.4 dBFS | 320 ms |
| grand: Energy ball 6 of 6 reaches the meter | 4000 | 4004 | +5 ms | haptic success |  |  |
| grand: potion squashes (anticipation) | 410 | 399 | -11 ms | haptic light |  |  |
| grand: potion bursts | 618 | 637 | +19 ms | boost_power.mp3 | -9.1 dBFS | 407 ms |
| grand: potion bursts | 618 | 626 | +8 ms | haptic heavy |  |  |
| grand: the boost ring pulses out | 931 | 927 | -5 ms | haptic success |  |  |
| grand: your Energy starts to count up | 493 | 513 | +20 ms | boost_power.mp3 | -11.0 dBFS | 373 ms |
| grand: your Energy starts to count up | 493 | 496 | +3 ms | haptic light |  |  |
| grand: your row starts to climb | 1583 | 1577 | -7 ms | fitty_launch.mp3 | -7.9 dBFS | 231 ms |
| grand: your row starts to climb | 1583 | 1572 | -11 ms | haptic medium |  |  |
| grand: your row locks into its new rank | 2472 | 2477 | +11 ms | league_surge.mp3 | -9.1 dBFS | 402 ms |
| grand: your row locks into its new rank | 2472 | 2475 | +4 ms | haptic success |  |  |
| workout: footage hit 1 (0.60 s into the clip) | 861 | 862 | -6 ms | haptic light |  |  |
| workout: footage hit 2 (0.85 s into the clip) | 1111 | 1105 | -7 ms | haptic light |  |  |
| workout: footage hit 3 (1.20 s into the clip) | 1444 | 1438 | -7 ms | haptic heavy |  |  |
| workout: footage hit 4 (1.45 s into the clip) | 1694 | 1689 | -5 ms | haptic medium |  |  |
| workout: footage hit 5 (2.20 s into the clip) | 2444 | 2438 | -6 ms | haptic heavy |  |  |
| workout: footage hit 6 (2.40 s into the clip) | 2653 | 2654 | -7 ms | haptic heavy |  |  |
| workout: footage hit 7 (2.80 s into the clip) | 3069 | 3070 | -6 ms | haptic medium |  |  |
| workout: footage hit 8 (4.60 s into the clip) | 4861 | 4862 | -6 ms | haptic heavy |  |  |
| workout: footage hit 9 (4.80 s into the clip) | 5076 | 5070 | -7 ms | haptic heavy |  |  |
| workout: footage hit 10 (5.20 s into the clip) | 5451 | 5445 | -6 ms | haptic medium |  |  |
| workout: footage hit 11 (8.40 s into the clip) | 8660 | 8661 | -7 ms | haptic light |  |  |
| steps: the burst flashes (a quick win) | 31 | 49 | +20 ms | hero_sparkle.mp3 | -12.3 dBFS | 371 ms |
| steps: the burst flashes (a quick win) | 31 | 45 | +16 ms | haptic success |  |  |
| workout: summary summary:done count: a digit place starts to roll | 933 | 937 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| workout: summary summary:kcal count: a digit place starts to roll | 1023 | 1027 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| workout: summary summary:xp count: a digit place starts to roll | 879 | 883 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| workout: quest meter count: a digit place starts to roll | 3475 | 3479 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| workout: quest chest:amount count: a digit place starts to roll | 1588 | 1592 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| meal: summary summary:kcal count: a digit place starts to roll | 909 | 913 | -6 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| meal: summary summary:protein count: a digit place starts to roll | 1011 | 1015 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| meal: summary summary:xp count: a digit place starts to roll | 909 | 913 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| meal: quest meter count: a digit place starts to roll | 3329 | 3333 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| meal: quest chest:amount count: a digit place starts to roll | 1515 | 1519 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| steps: summary summary:steps count: a digit place starts to roll | 878 | 882 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| steps: summary summary:kcal count: a digit place starts to roll | 978 | 982 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| steps: quest meter count: a digit place starts to roll | 3321 | 3325 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| steps: quest chest:amount count: a digit place starts to roll | 1518 | 1522 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| grand: lockup lockup:streak count: a digit place starts to roll | 1528 | 1532 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| grand: chest grand:meter count: a digit place starts to roll | 3755 | 3759 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| grand: chest grand:amount count: a digit place starts to roll | 2650 | 2654 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| grand: league league:gain count: a digit place starts to roll | 173 | 177 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| grand: league league:me count: a digit place starts to roll | 537 | 541 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |

| Beat | The visual impact, as measured |
| --- | --- |
| Fitty leaves the floor | rig f23 (Jump.y leaves 0) |
| Fitty lands (impact squash) | rig f61 (Jump.y back to 0) |
| Fitty rebound hop | rig f73 |
| Fitty hero landing | rig f97 |
| stat card 1 lands | card reaches its place (translateX 0) |
| stat card 2 lands | card reaches its place (translateX 0) |
| stat card 3 lands | card reaches its place (translateX 0) |
| the Energy card counts up to its award | the Energy count's final pop starts (its scale leaves 1) |
| flame ignites (stretch from the crouch) | flame scaleY leaves its crouch |
| daily streak flame pops | header flame scale starts its pop |
| today's circle stamps | stamp scale bottoms out (2.4 -> 0.82) |
| medal hits the floor | medal translateY reaches 0 |
| quest chest lands | drawn DropRig.y touches down |
| quest chest rattles (first lid knock) | drawn LidClosed.y kicked off its seat |
| quest chest lid bursts | drawn LidClosed scaleY reaches 0 (the lid snaps off) |
| "+N" appears | "+N" mounts over the orb |
| the Energy bursts out of the chest | the reward sparks are first drawn |
| Energy ball 1 of 8 reaches the meter | the first frame without the ball, after it closed on the meter's icon end (its last paint was within 90 px of it) |
| Energy ball 2 of 8 reaches the meter | the first frame without the ball, after it closed on the meter's icon end (its last paint was within 90 px of it) |
| Energy ball 3 of 8 reaches the meter | the first frame without the ball, after it closed on the meter's icon end (its last paint was within 90 px of it) |
| Energy ball 4 of 8 reaches the meter | the first frame without the ball, after it closed on the meter's icon end (its last paint was within 90 px of it) |
| Energy ball 5 of 8 reaches the meter | the first frame without the ball, after it closed on the meter's icon end (its last paint was within 90 px of it) |
| Energy ball 6 of 8 reaches the meter | the first frame without the ball, after it closed on the meter's icon end (its last paint was within 90 px of it) |
| Energy ball 7 of 8 reaches the meter | the first frame without the ball, after it closed on the meter's icon end (its last paint was within 90 px of it) |
| Energy ball 8 of 8 reaches the meter | the first frame without the ball, after it closed on the meter's icon end (its last paint was within 90 px of it) |
| old medal starts to rattle (crack) | crest rotation leaves 0 |
| new medal lands from its bounce | medal translateY back to 0 after its first bounce |
| badges meet, the crown flashes in | crown opacity crosses 0.1 |
| workout badge lands on its seat | badge first within 4 px of its seat |
| steps badge lands on its seat | badge first within 4 px of its seat |
| meal badge lands on its seat | badge first within 4 px of its seat |
| the crown bursts (foil and sparks) | the crown burst's first particles are drawn |
| firework 1 bursts | the pop's first particles are drawn |
| firework 2 bursts | the pop's first particles are drawn |
| firework 3 bursts | the pop's first particles are drawn |
| Grand Chest lands | drawn DropRig.y touches down |
| Grand Chest rattle 1 (lid knock) | drawn LidClosed.y kicked off its seat |
| Grand Chest rattle 2 (lid knock) | drawn LidClosed.y slams back onto its seat |
| Grand Chest rattle 3 (lid knock) | drawn LidClosed.y slams back onto its seat |
| Grand Chest lid bursts | drawn LidClosed scaleY reaches 0 |
| Energy ball 1 of 6 reaches the meter | the first frame without the ball, after it closed on the meter's icon end (its last paint was within 90 px of it) |
| Energy ball 2 of 6 reaches the meter | the first frame without the ball, after it closed on the meter's icon end (its last paint was within 90 px of it) |
| Energy ball 3 of 6 reaches the meter | the first frame without the ball, after it closed on the meter's icon end (its last paint was within 90 px of it) |
| Energy ball 4 of 6 reaches the meter | the first frame without the ball, after it closed on the meter's icon end (its last paint was within 90 px of it) |
| Energy ball 5 of 6 reaches the meter | the first frame without the ball, after it closed on the meter's icon end (its last paint was within 90 px of it) |
| Energy ball 6 of 6 reaches the meter | the first frame without the ball, after it closed on the meter's icon end (its last paint was within 90 px of it) |
| potion squashes (anticipation) | potion scaleY starts its squash |
| potion bursts | potion squash bottoms out, the burst starts |
| the boost ring pulses out | the lime ring starts to grow (its scale leaves 0.7) |
| your Energy starts to count up | the row's number changes |
| your row starts to climb | row leaves its old place (3 px) |
| your row locks into its new rank | row lock squash starts (scaleY leaves 1) |
| footage hit 1 (0.60 s into the clip) | the footage frame at the authored hit, as presented (requestVideoFrameCallback) |
| footage hit 2 (0.85 s into the clip) | the footage frame at the authored hit, as presented (requestVideoFrameCallback) |
| footage hit 3 (1.20 s into the clip) | the footage frame at the authored hit, as presented (requestVideoFrameCallback) |
| footage hit 4 (1.45 s into the clip) | the footage frame at the authored hit, as presented (requestVideoFrameCallback) |
| footage hit 5 (2.20 s into the clip) | the footage frame at the authored hit, as presented (requestVideoFrameCallback) |
| footage hit 6 (2.40 s into the clip) | the footage frame at the authored hit, as presented (requestVideoFrameCallback) |
| footage hit 7 (2.80 s into the clip) | the footage frame at the authored hit, as presented (requestVideoFrameCallback) |
| footage hit 8 (4.60 s into the clip) | the footage frame at the authored hit, as presented (requestVideoFrameCallback) |
| footage hit 9 (4.80 s into the clip) | the footage frame at the authored hit, as presented (requestVideoFrameCallback) |
| footage hit 10 (5.20 s into the clip) | the footage frame at the authored hit, as presented (requestVideoFrameCallback) |
| footage hit 11 (8.40 s into the clip) | the footage frame at the authored hit, as presented (requestVideoFrameCallback) |
| the burst flashes (a quick win) | the burst video's first presented frame at a quarter of its peak light or more (from black) |
| summary summary:done count: a digit place starts to roll | the frame a digit place first changes on screen |
| summary summary:kcal count: a digit place starts to roll | the frame a digit place first changes on screen |
| summary summary:xp count: a digit place starts to roll | the frame a digit place first changes on screen |
| quest meter count: a digit place starts to roll | the frame a digit place first changes on screen |
| quest chest:amount count: a digit place starts to roll | the frame a digit place first changes on screen |
| summary summary:protein count: a digit place starts to roll | the frame a digit place first changes on screen |
| summary summary:steps count: a digit place starts to roll | the frame a digit place first changes on screen |
| lockup lockup:streak count: a digit place starts to roll | the frame a digit place first changes on screen |
| chest grand:meter count: a digit place starts to roll | the frame a digit place first changes on screen |
| chest grand:amount count: a digit place starts to roll | the frame a digit place first changes on screen |
| league league:gain count: a digit place starts to roll | the frame a digit place first changes on screen |
| league league:me count: a digit place starts to roll | the frame a digit place first changes on screen |

| File | Peak | Hit | Tail (hit to -50 dBFS) | Release (last hit to -50 dBFS) | Length |
| --- | ---: | ---: | ---: | ---: | ---: |
| badge_clang.mp3 | -7.48 dBFS | 25 ms | 420 ms | 135 ms | 475 ms |
| boost_power.mp3 | -3.92 dBFS | 42 ms | 426 ms | 130 ms | 492 ms |
| card_pop.mp3 | -3.44 dBFS | 23 ms | 313 ms | 164 ms | 456 ms |
| chest_open.mp3 | -4.76 dBFS | 77 ms | 422 ms | 401 ms | 527 ms |
| chest_shake.mp3 | -4.26 dBFS | 80 ms | 413 ms | 193 ms | 530 ms |
| combo_stamp.mp3 | -3.42 dBFS | 30 ms | 278 ms | 229 ms | 341 ms |
| energy_collect.mp3 | -5.64 dBFS | 30 ms | 411 ms | 154 ms | 480 ms |
| firework_pop.mp3 | -3.34 dBFS | 6 ms | 424 ms | 222 ms | 450 ms |
| fitty_hop.mp3 | -4.03 dBFS | 4 ms | 395 ms | 188 ms | 454 ms |
| fitty_land.mp3 | -3.43 dBFS | 20 ms | 355 ms | 188 ms | 420 ms |
| fitty_launch.mp3 | -3.42 dBFS | 51 ms | 237 ms | 172 ms | 420 ms |
| flame_ignite.mp3 | -4.27 dBFS | 434 ms | 288 ms | 237 ms | 862 ms |
| hero_sparkle.mp3 | -4.08 dBFS | 4 ms | 420 ms | 149 ms | 454 ms |
| league_surge.mp3 | -3.91 dBFS | 92 ms | 420 ms | 108 ms | 542 ms |
| odometer_tick.mp3 | -3.54 dBFS | 4 ms | 46 ms | 42 ms | 70 ms |
| perfect_day.mp3 | -3.82 dBFS | 15 ms | 1547 ms | 367 ms (the rule for this fanfare) | 1644 ms |

SFX bus peak, all plays mixed: -3.32 dBFS

| Control class (cues moved 120 ms late in the source) | Impacts off by more than 50 ms |
| --- | ---: |
| tick | 45 of 45 |
| energy | 30 of 30 |
| firework | 3 of 3 |
| lockupTap | 3 of 3 |
| success | 7 of 7 |
| xpChime | 2 of 2 |
| clipTap | 11 of 11 |
| burstChime | 1 of 1 |

One-frame guard (3 card_pop + 3 odometer_tick + 1 hero_sparkle in one task): with it 3 plays, -6.62 dBFS; without it 7 plays, -1.59 dBFS.
