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
| energy_collect, and its light / success tap | The frame each ball goes into the meter: the first frame without it, after its last paint closed on the meter's icon end (within 90 px: they close at about 2 px/ms, so two to three frames of travel). The meter's icon end is `[data-xp-anchor]` less its 10 px inset (`METER_INSET`, hardcoded in the proof). |
| Lockup light taps | Each badge's first frame within 4 px of its seat (`SEAT` in `GrandFinale.tsx`). The taps now come from each badge's own motion (`onUpdate`), not a 380/470/560 ms timer. |
| Lockup success | The crown burst's first painted particles. |
| firework_pop | Each of the three pops' first painted particles. |
| Quest chest success | The reward sparks' first painted frame. |
| Badge success (milestone days) | The new medal's landing from its bounce. |
| Boost success | The lime ring's first pulse (its scale leaves 0.7). The tap now comes from the ring's motion, not a 900 ms timer. |
| Energy card chime (hero_sparkle) and its medium tap | The Energy count's final pop (its scale leaves 1), on the frame the count reaches its award. |
| Footage taps (workout clip) | The presented footage frame at each authored hit (`CUES` in `FittyVictoryStage.tsx`, authored against the owner's footage). |
| Quick-win chime and success tap | The burst video's first frame at half its peak light (from black). It is bright from its first frame, so the cue now fires on that frame (`BurstClip` `onShow`). |

Home's task-tick taps (`TodayMission`) are outside the celebrations and are not paired.

**CONTROLS prove each check can fail:**
- the badge clang and its tap moved +120 ms in the real `BadgeScreen.tsx` source (through the same flow);
- **every new class moved +120 ms in its real source, on one full day** (odometer_tick, energy_collect and its taps, firework_pop, the lockup taps, every success tap, the Energy card chime, the footage taps, the quick-win chime): each class must fail the 50 ms check (the counts are in the last table);
- a clipped buffer; a 2 s decay; a buffer held loud for 2 s and then cut; two -3 dBFS hits on one frame on the bus;
- the pacing gate: a page painting every 34.7 ms, and one at 7 ms with a 260 ms stall every 40 frames.

**A busy machine is not judged.** At 30 fps, or with frames stalling, a 50 ms window means nothing. A day whose
page painted slower than one frame per 20 ms (median), or whose slowest 1% of frames took more than 40 ms, is
played again after 30 s, up to 6 times. If it is still slow, the check fails. It is never skipped. A quiet
machine gives median 7 ms and p99 21-28 ms; runs made while other browser tests shared the machine gave p99
62-260 ms and stalls of seconds, and failed on jitter alone.

**One frame, one sound.** A busy phone can hold several cues back and start them on one frame. The same file
twice within 10 ms is heard as one sound, so the second is not started; from the third layer on, each new sound
is ducked (`winSfx.ts` `SAME_FRAME_MS`). That keeps the bus under -1 dBFS even after a stall.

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
| Quick-win chime and success tap | On the clip step's start, before the burst video's first frame (up to 170 ms early). | On the burst video's first presented frame (`BurstClip` `onShow`). |
| Same file on one frame | Stacked (a stall once mixed three card_pops and three ticks to -0.14 dBFS). | Heard once; a third layer and on is ducked (`SAME_FRAME_MS` 10). |
| Chest landing thump | Started 40 ms before the touchdown: heard 17-51 ms early. | Starts 20 ms before it (`THUMP_LEAD_MS`). |

**Files.** `scripts/sfx-master.mjs` faded nine files with a raised cosine, 0.2-0.44 s after their hit
(perfect_day after its last note), then cut them. It also lowered card_pop from 0 dBFS to -3 dBFS, and
card_pop's gain went 0.42 to 0.6 to keep its level. Re-encoding cost the faded files about 0.5 dB of peak.
Run it with an ffmpeg binary: `FFMPEG=path/to/ffmpeg node scripts/sfx-master.mjs`. It leaves a file that
already passes alone.

## The sync table

From the committed run (npm run proof:sfxsync, 424/424, 2 days, PROOF_PORT 5320).

Measured 2026-12-14, 2 day(s). Visual and cue ms: from the screen's start, day 1 (the cue: when its hit is heard, or the tap fires). Delta: cue - visual, the worst of the days.

| Beat | Visual ms | Cue ms | Delta | File | Peak (as played) | Tail (as played) |
| --- | ---: | ---: | ---: | --- | ---: | ---: |
| workout: Fitty leaves the floor | 1458 | 1451 | -7 ms | fitty_launch.mp3 | -7.9 dBFS | 231 ms |
| workout: Fitty lands (impact squash) | 2083 | 2085 | +2 ms | fitty_land.mp3 | -5.4 dBFS | 344 ms |
| workout: Fitty lands (impact squash) | 2083 | 2085 | +2 ms | haptic medium |  |  |
| workout: Fitty rebound hop | 2292 | 2290 | -8 ms | fitty_hop.mp3 | -10.0 dBFS | 372 ms |
| workout: Fitty hero landing | 2688 | 2684 | -5 ms | fitty_land.mp3 | -9.8 dBFS | 305 ms |
| workout: Fitty hero landing | 2688 | 2671 | -19 ms | hero_sparkle.mp3 | -11.0 dBFS | 394 ms |
| workout: Fitty hero landing | 2688 | 2682 | -6 ms | haptic light |  |  |
| workout: stat card 1 lands | 1035 | 1052 | +17 ms | card_pop.mp3 | -9.9 dBFS | 265 ms |
| workout: stat card 1 lands | 1035 | 1044 | +9 ms | haptic light |  |  |
| workout: stat card 2 lands | 1035 | 1052 | +17 ms | card_pop.mp3 | -9.9 dBFS | 265 ms |
| workout: stat card 2 lands | 1035 | 1044 | +9 ms | haptic light |  |  |
| workout: stat card 3 lands | 1035 | 1052 | +17 ms | card_pop.mp3 | -9.9 dBFS | 265 ms |
| workout: stat card 3 lands | 1035 | 1044 | +9 ms | haptic light |  |  |
| workout: the Energy card counts up to its award | 1514 | 1507 | -7 ms | hero_sparkle.mp3 | -12.3 dBFS | 371 ms |
| workout: the Energy card counts up to its award | 1514 | 1503 | -11 ms | haptic medium |  |  |
| workout: flame ignites (stretch from the crouch) | 312 | 332 | +22 ms | flame_ignite.mp3 | -10.3 dBFS | 282 ms |
| workout: flame ignites (stretch from the crouch) | 312 | 310 | -2 ms | haptic heavy |  |  |
| workout: daily streak flame pops | 444 | 444 | +4 ms | card_pop.mp3 | -10.0 dBFS | 224 ms |
| workout: daily streak flame pops | 444 | 438 | -6 ms | haptic medium |  |  |
| workout: today's circle stamps | 812 | 842 | +30 ms | card_pop.mp3 | -10.0 dBFS | 195 ms |
| workout: today's circle stamps | 812 | 836 | +24 ms | haptic medium |  |  |
| workout: medal hits the floor | 896 | 919 | +23 ms | badge_clang.mp3 | -13.5 dBFS | 393 ms |
| workout: medal hits the floor | 896 | 918 | +22 ms | haptic heavy |  |  |
| workout: quest chest lands | 329 | 324 | +8 ms | card_pop.mp3 | -10.0 dBFS | 236 ms |
| workout: quest chest lands | 329 | 339 | +10 ms | fitty_land.mp3 | -8.5 dBFS | 382 ms |
| workout: quest chest lands | 329 | 323 | -6 ms | haptic medium |  |  |
| workout: quest chest rattles (first lid knock) | 578 | 580 | +3 ms | chest_shake.mp3 | -8.4 dBFS | 393 ms |
| workout: quest chest rattles (first lid knock) | 578 | 582 | +4 ms | haptic heavy |  |  |
| workout: quest chest lid bursts | 931 | 942 | +18 ms | chest_open.mp3 | -6.8 dBFS | 403 ms |
| workout: quest chest lid bursts | 931 | 935 | +12 ms | haptic heavy |  |  |
| workout: "+N" appears | 1500 | 1492 | -8 ms | hero_sparkle.mp3 | -12.3 dBFS | 371 ms |
| workout: "+N" appears | 1500 | 1489 | -11 ms | haptic medium |  |  |
| workout: the Energy bursts out of the chest | 1163 | 1163 | 0 ms | haptic success |  |  |
| workout: Energy ball 1 of 8 reaches the meter | 3222 | 3235 | +13 ms | energy_collect.mp3 | -13.3 dBFS | 387 ms |
| workout: Energy ball 1 of 8 reaches the meter | 3222 | 3226 | +4 ms | haptic light |  |  |
| workout: Energy ball 2 of 8 reaches the meter | 3264 | 3282 | +18 ms | energy_collect.mp3 | -13.4 dBFS | 371 ms |
| workout: Energy ball 2 of 8 reaches the meter | 3264 | 3273 | +9 ms | haptic light |  |  |
| workout: Energy ball 3 of 8 reaches the meter | 3306 | 3317 | +15 ms | energy_collect.mp3 | -13.3 dBFS | 357 ms |
| workout: Energy ball 3 of 8 reaches the meter | 3306 | 3308 | +6 ms | haptic light |  |  |
| workout: Energy ball 4 of 8 reaches the meter | 3361 | 3375 | +14 ms | energy_collect.mp3 | -13.5 dBFS | 344 ms |
| workout: Energy ball 4 of 8 reaches the meter | 3361 | 3367 | +6 ms | haptic light |  |  |
| workout: Energy ball 5 of 8 reaches the meter | 3403 | 3413 | +11 ms | energy_collect.mp3 | -13.5 dBFS | 332 ms |
| workout: Energy ball 5 of 8 reaches the meter | 3403 | 3405 | +4 ms | haptic light |  |  |
| workout: Energy ball 6 of 8 reaches the meter | 3438 | 3450 | +12 ms | energy_collect.mp3 | -13.4 dBFS | 320 ms |
| workout: Energy ball 6 of 8 reaches the meter | 3438 | 3442 | +4 ms | haptic light |  |  |
| workout: Energy ball 7 of 8 reaches the meter | 3486 | 3495 | +10 ms | energy_collect.mp3 | -13.3 dBFS | 310 ms |
| workout: Energy ball 7 of 8 reaches the meter | 3486 | 3488 | +3 ms | haptic light |  |  |
| workout: Energy ball 8 of 8 reaches the meter | 3528 | 3538 | +14 ms | energy_collect.mp3 | -13.5 dBFS | 300 ms |
| workout: Energy ball 8 of 8 reaches the meter | 3528 | 3531 | +7 ms | haptic success |  |  |
| meal: Fitty leaves the floor | 674 | 653 | -23 ms | fitty_launch.mp3 | -7.9 dBFS | 231 ms |
| meal: Fitty lands (impact squash) | 1292 | 1291 | -8 ms | fitty_land.mp3 | -5.4 dBFS | 344 ms |
| meal: Fitty lands (impact squash) | 1292 | 1289 | -14 ms | haptic medium |  |  |
| meal: Fitty rebound hop | 1486 | 1493 | +7 ms | fitty_hop.mp3 | -10.0 dBFS | 372 ms |
| meal: Fitty hero landing | 1896 | 1898 | +3 ms | fitty_land.mp3 | -9.8 dBFS | 305 ms |
| meal: Fitty hero landing | 1896 | 1885 | -11 ms | hero_sparkle.mp3 | -11.0 dBFS | 394 ms |
| meal: Fitty hero landing | 1896 | 1896 | 0 ms | haptic light |  |  |
| meal: stat card 1 lands | 701 | 710 | +12 ms | card_pop.mp3 | -9.9 dBFS | 265 ms |
| meal: stat card 1 lands | 701 | 702 | +4 ms | haptic light |  |  |
| meal: stat card 2 lands | 785 | 797 | +12 ms | card_pop.mp3 | -10.0 dBFS | 250 ms |
| meal: stat card 2 lands | 785 | 790 | +5 ms | haptic light |  |  |
| meal: stat card 3 lands | 882 | 895 | +13 ms | card_pop.mp3 | -10.0 dBFS | 236 ms |
| meal: stat card 3 lands | 882 | 888 | +6 ms | haptic light |  |  |
| meal: the Energy card counts up to its award | 1514 | 1515 | -4 ms | hero_sparkle.mp3 | -12.3 dBFS | 371 ms |
| meal: the Energy card counts up to its award | 1514 | 1511 | -8 ms | haptic medium |  |  |
| meal: flame ignites (stretch from the crouch) | 271 | 290 | +30 ms | flame_ignite.mp3 | -10.3 dBFS | 282 ms |
| meal: flame ignites (stretch from the crouch) | 271 | 267 | +8 ms | haptic heavy |  |  |
| meal: today's circle stamps | 785 | 801 | +16 ms | card_pop.mp3 | -10.0 dBFS | 195 ms |
| meal: today's circle stamps | 785 | 795 | +10 ms | haptic medium |  |  |
| meal: medal hits the floor | 882 | 893 | +17 ms | badge_clang.mp3 | -13.5 dBFS | 393 ms |
| meal: medal hits the floor | 882 | 892 | +16 ms | haptic heavy |  |  |
| meal: old medal starts to rattle (crack) | 77 | 94 | +17 ms | chest_shake.mp3 | -8.4 dBFS | 393 ms |
| meal: old medal starts to rattle (crack) | 77 | 74 | -3 ms | haptic medium |  |  |
| meal: new medal lands from its bounce | 1153 | 1156 | -5 ms | haptic success |  |  |
| meal: quest chest lands | 302 | 310 | +8 ms | card_pop.mp3 | -10.0 dBFS | 236 ms |
| meal: quest chest lands | 302 | 303 | -11 ms | fitty_land.mp3 | -8.5 dBFS | 382 ms |
| meal: quest chest lands | 302 | 296 | -8 ms | haptic medium |  |  |
| meal: quest chest rattles (first lid knock) | 556 | 559 | +3 ms | chest_shake.mp3 | -8.4 dBFS | 393 ms |
| meal: quest chest rattles (first lid knock) | 556 | 560 | +4 ms | haptic heavy |  |  |
| meal: quest chest lid bursts | 911 | 932 | +21 ms | chest_open.mp3 | -6.8 dBFS | 403 ms |
| meal: quest chest lid bursts | 911 | 926 | +15 ms | haptic heavy |  |  |
| meal: "+N" appears | 1472 | 1467 | -5 ms | hero_sparkle.mp3 | -12.3 dBFS | 371 ms |
| meal: "+N" appears | 1472 | 1464 | -8 ms | haptic medium |  |  |
| meal: the Energy bursts out of the chest | 1139 | 1140 | +1 ms | haptic success |  |  |
| meal: Energy ball 1 of 8 reaches the meter | 3202 | 3214 | +12 ms | energy_collect.mp3 | -13.3 dBFS | 387 ms |
| meal: Energy ball 1 of 8 reaches the meter | 3202 | 3205 | +3 ms | haptic light |  |  |
| meal: Energy ball 2 of 8 reaches the meter | 3250 | 3262 | +12 ms | energy_collect.mp3 | -13.4 dBFS | 371 ms |
| meal: Energy ball 2 of 8 reaches the meter | 3250 | 3253 | +3 ms | haptic light |  |  |
| meal: Energy ball 3 of 8 reaches the meter | 3292 | 3307 | +17 ms | energy_collect.mp3 | -13.3 dBFS | 357 ms |
| meal: Energy ball 3 of 8 reaches the meter | 3292 | 3298 | +8 ms | haptic light |  |  |
| meal: Energy ball 4 of 8 reaches the meter | 3340 | 3356 | +16 ms | energy_collect.mp3 | -13.5 dBFS | 344 ms |
| meal: Energy ball 4 of 8 reaches the meter | 3340 | 3348 | +8 ms | haptic light |  |  |
| meal: Energy ball 5 of 8 reaches the meter | 3389 | 3399 | +10 ms | energy_collect.mp3 | -13.5 dBFS | 332 ms |
| meal: Energy ball 5 of 8 reaches the meter | 3389 | 3392 | +3 ms | haptic light |  |  |
| meal: Energy ball 6 of 8 reaches the meter | 3437 | 3449 | +17 ms | energy_collect.mp3 | -13.4 dBFS | 320 ms |
| meal: Energy ball 6 of 8 reaches the meter | 3437 | 3440 | +9 ms | haptic light |  |  |
| meal: Energy ball 7 of 8 reaches the meter | 3479 | 3489 | +11 ms | energy_collect.mp3 | -13.3 dBFS | 310 ms |
| meal: Energy ball 7 of 8 reaches the meter | 3479 | 3482 | +5 ms | haptic light |  |  |
| meal: Energy ball 8 of 8 reaches the meter | 3514 | 3523 | +10 ms | energy_collect.mp3 | -13.5 dBFS | 300 ms |
| meal: Energy ball 8 of 8 reaches the meter | 3514 | 3516 | +3 ms | haptic success |  |  |
| steps: Fitty leaves the floor | 625 | 621 | -4 ms | fitty_launch.mp3 | -7.9 dBFS | 231 ms |
| steps: Fitty lands (impact squash) | 1271 | 1256 | -15 ms | fitty_land.mp3 | -5.4 dBFS | 344 ms |
| steps: Fitty lands (impact squash) | 1271 | 1253 | -18 ms | haptic medium |  |  |
| steps: Fitty rebound hop | 1452 | 1457 | +5 ms | fitty_hop.mp3 | -10.0 dBFS | 372 ms |
| steps: Fitty hero landing | 1854 | 1858 | +4 ms | fitty_land.mp3 | -9.8 dBFS | 305 ms |
| steps: Fitty hero landing | 1854 | 1845 | -13 ms | hero_sparkle.mp3 | -11.0 dBFS | 394 ms |
| steps: Fitty hero landing | 1854 | 1856 | +2 ms | haptic light |  |  |
| steps: stat card 1 lands | 681 | 695 | +14 ms | card_pop.mp3 | -9.9 dBFS | 265 ms |
| steps: stat card 1 lands | 681 | 687 | +6 ms | haptic light |  |  |
| steps: stat card 2 lands | 771 | 783 | +12 ms | card_pop.mp3 | -10.0 dBFS | 250 ms |
| steps: stat card 2 lands | 771 | 776 | +5 ms | haptic light |  |  |
| steps: stat card 3 lands | 861 | 873 | +12 ms | card_pop.mp3 | -10.0 dBFS | 236 ms |
| steps: stat card 3 lands | 861 | 866 | +5 ms | haptic light |  |  |
| steps: flame ignites (stretch from the crouch) | 278 | 308 | +30 ms | flame_ignite.mp3 | -10.3 dBFS | 282 ms |
| steps: flame ignites (stretch from the crouch) | 278 | 292 | +14 ms | haptic heavy |  |  |
| steps: today's circle stamps | 799 | 815 | +23 ms | card_pop.mp3 | -10.0 dBFS | 195 ms |
| steps: today's circle stamps | 799 | 809 | +17 ms | haptic medium |  |  |
| steps: medal hits the floor | 889 | 900 | +11 ms | badge_clang.mp3 | -13.5 dBFS | 393 ms |
| steps: medal hits the floor | 889 | 899 | +10 ms | haptic heavy |  |  |
| steps: old medal starts to rattle (crack) | 76 | 96 | +20 ms | chest_shake.mp3 | -8.4 dBFS | 393 ms |
| steps: old medal starts to rattle (crack) | 76 | 74 | -2 ms | haptic medium |  |  |
| steps: new medal lands from its bounce | 1160 | 1156 | -4 ms | haptic success |  |  |
| steps: quest chest lands | 298 | 306 | +8 ms | card_pop.mp3 | -10.0 dBFS | 236 ms |
| steps: quest chest lands | 298 | 302 | +4 ms | fitty_land.mp3 | -8.5 dBFS | 382 ms |
| steps: quest chest lands | 298 | 303 | +5 ms | haptic medium |  |  |
| steps: quest chest rattles (first lid knock) | 557 | 560 | +3 ms | chest_shake.mp3 | -8.4 dBFS | 393 ms |
| steps: quest chest rattles (first lid knock) | 557 | 560 | +5 ms | haptic heavy |  |  |
| steps: quest chest lid bursts | 904 | 927 | +23 ms | chest_open.mp3 | -6.8 dBFS | 403 ms |
| steps: quest chest lid bursts | 904 | 917 | +13 ms | haptic heavy |  |  |
| steps: "+N" appears | 1458 | 1458 | -7 ms | hero_sparkle.mp3 | -12.3 dBFS | 371 ms |
| steps: "+N" appears | 1458 | 1454 | -10 ms | haptic medium |  |  |
| steps: the Energy bursts out of the chest | 1134 | 1134 | 0 ms | haptic success |  |  |
| steps: Energy ball 1 of 8 reaches the meter | 3181 | 3195 | +14 ms | energy_collect.mp3 | -13.3 dBFS | 387 ms |
| steps: Energy ball 1 of 8 reaches the meter | 3181 | 3186 | +5 ms | haptic light |  |  |
| steps: Energy ball 2 of 8 reaches the meter | 3229 | 3243 | +14 ms | energy_collect.mp3 | -13.4 dBFS | 371 ms |
| steps: Energy ball 2 of 8 reaches the meter | 3229 | 3234 | +5 ms | haptic light |  |  |
| steps: Energy ball 3 of 8 reaches the meter | 3271 | 3287 | +16 ms | energy_collect.mp3 | -13.3 dBFS | 357 ms |
| steps: Energy ball 3 of 8 reaches the meter | 3271 | 3278 | +7 ms | haptic light |  |  |
| steps: Energy ball 4 of 8 reaches the meter | 3319 | 3332 | +13 ms | energy_collect.mp3 | -13.5 dBFS | 344 ms |
| steps: Energy ball 4 of 8 reaches the meter | 3319 | 3324 | +5 ms | haptic light |  |  |
| steps: Energy ball 5 of 8 reaches the meter | 3361 | 3373 | +15 ms | energy_collect.mp3 | -13.5 dBFS | 332 ms |
| steps: Energy ball 5 of 8 reaches the meter | 3361 | 3366 | +7 ms | haptic light |  |  |
| steps: Energy ball 6 of 8 reaches the meter | 3403 | 3414 | +11 ms | energy_collect.mp3 | -13.4 dBFS | 320 ms |
| steps: Energy ball 6 of 8 reaches the meter | 3403 | 3406 | +3 ms | haptic light |  |  |
| steps: Energy ball 7 of 8 reaches the meter | 3451 | 3463 | +12 ms | energy_collect.mp3 | -13.3 dBFS | 310 ms |
| steps: Energy ball 7 of 8 reaches the meter | 3451 | 3456 | +5 ms | haptic light |  |  |
| steps: Energy ball 8 of 8 reaches the meter | 3493 | 3507 | +14 ms | energy_collect.mp3 | -13.5 dBFS | 300 ms |
| steps: Energy ball 8 of 8 reaches the meter | 3493 | 3501 | +8 ms | haptic success |  |  |
| grand: badges meet, the crown flashes in | 1104 | 1120 | +17 ms | combo_stamp.mp3 | -4.0 dBFS | 229 ms |
| grand: badges meet, the crown flashes in | 1104 | 1115 | +12 ms | hero_sparkle.mp3 | -12.3 dBFS | 371 ms |
| grand: badges meet, the crown flashes in | 1104 | 1145 | +42 ms | flame_ignite.mp3 | -13.2 dBFS | 265 ms |
| grand: badges meet, the crown flashes in | 1104 | 1111 | +8 ms | haptic heavy |  |  |
| grand: workout badge lands on its seat | 396 | 401 | +5 ms | haptic light |  |  |
| grand: steps badge lands on its seat | 493 | 495 | +2 ms | haptic light |  |  |
| grand: meal badge lands on its seat | 549 | 562 | +13 ms | haptic light |  |  |
| grand: the crown bursts (foil and sparks) | 1301 | 1302 | +1 ms | haptic success |  |  |
| grand: firework 1 bursts | 1429 | 1436 | +7 ms | firework_pop.mp3 | -12.3 dBFS | 404 ms |
| grand: firework 2 bursts | 1697 | 1703 | +6 ms | firework_pop.mp3 | -12.2 dBFS | 380 ms |
| grand: firework 3 bursts | 1987 | 1993 | +6 ms | firework_pop.mp3 | -12.3 dBFS | 358 ms |
| grand: Grand Chest lands | 341 | 349 | +10 ms | card_pop.mp3 | -10.0 dBFS | 236 ms |
| grand: Grand Chest lands | 341 | 342 | -31 ms | fitty_land.mp3 | -8.5 dBFS | 382 ms |
| grand: Grand Chest lands | 341 | 336 | -28 ms | haptic heavy |  |  |
| grand: Grand Chest rattle 1 (lid knock) | 1702 | 1695 | -7 ms | chest_shake.mp3 | -9.8 dBFS | 392 ms |
| grand: Grand Chest rattle 1 (lid knock) | 1702 | 1696 | -7 ms | haptic light |  |  |
| grand: Grand Chest rattle 2 (lid knock) | 1799 | 1796 | -3 ms | chest_shake.mp3 | -8.4 dBFS | 357 ms |
| grand: Grand Chest rattle 2 (lid knock) | 1799 | 1792 | -7 ms | haptic medium |  |  |
| grand: Grand Chest rattle 3 (lid knock) | 1896 | 1889 | -8 ms | chest_shake.mp3 | -7.2 dBFS | 327 ms |
| grand: Grand Chest rattle 3 (lid knock) | 1896 | 1889 | -7 ms | haptic heavy |  |  |
| grand: Grand Chest lid bursts | 2113 | 2119 | +13 ms | chest_open.mp3 | -6.8 dBFS | 403 ms |
| grand: Grand Chest lid bursts | 2113 | 2106 | -7 ms | haptic success |  |  |
| grand: Energy ball 1 of 6 reaches the meter | 3757 | 3769 | +15 ms | energy_collect.mp3 | -13.3 dBFS | 387 ms |
| grand: Energy ball 1 of 6 reaches the meter | 3757 | 3760 | +7 ms | haptic light |  |  |
| grand: Energy ball 2 of 6 reaches the meter | 3813 | 3826 | +14 ms | energy_collect.mp3 | -13.4 dBFS | 371 ms |
| grand: Energy ball 2 of 6 reaches the meter | 3813 | 3817 | +5 ms | haptic light |  |  |
| grand: Energy ball 3 of 6 reaches the meter | 3876 | 3888 | +14 ms | energy_collect.mp3 | -13.3 dBFS | 357 ms |
| grand: Energy ball 3 of 6 reaches the meter | 3876 | 3879 | +5 ms | haptic light |  |  |
| grand: Energy ball 4 of 6 reaches the meter | 3931 | 3945 | +14 ms | energy_collect.mp3 | -13.5 dBFS | 344 ms |
| grand: Energy ball 4 of 6 reaches the meter | 3931 | 3937 | +6 ms | haptic light |  |  |
| grand: Energy ball 5 of 6 reaches the meter | 4000 | 4010 | +18 ms | energy_collect.mp3 | -13.5 dBFS | 332 ms |
| grand: Energy ball 5 of 6 reaches the meter | 4000 | 4002 | +10 ms | haptic light |  |  |
| grand: Energy ball 6 of 6 reaches the meter | 4056 | 4068 | +14 ms | energy_collect.mp3 | -13.4 dBFS | 320 ms |
| grand: Energy ball 6 of 6 reaches the meter | 4056 | 4060 | +6 ms | haptic success |  |  |
| grand: potion squashes (anticipation) | 410 | 398 | -12 ms | haptic light |  |  |
| grand: potion bursts | 618 | 636 | +18 ms | boost_power.mp3 | -9.1 dBFS | 407 ms |
| grand: potion bursts | 618 | 622 | +4 ms | haptic heavy |  |  |
| grand: the boost ring pulses out | 937 | 924 | -13 ms | haptic success |  |  |
| grand: your Energy starts to count up | 486 | 499 | +13 ms | boost_power.mp3 | -11.0 dBFS | 373 ms |
| grand: your Energy starts to count up | 486 | 482 | -4 ms | haptic light |  |  |
| grand: your row starts to climb | 1569 | 1566 | -7 ms | fitty_launch.mp3 | -7.9 dBFS | 231 ms |
| grand: your row starts to climb | 1569 | 1558 | -11 ms | haptic medium |  |  |
| grand: your row locks into its new rank | 2458 | 2469 | +11 ms | league_surge.mp3 | -9.1 dBFS | 402 ms |
| grand: your row locks into its new rank | 2458 | 2467 | +9 ms | haptic success |  |  |
| workout: footage hit 1 (0.60 s into the clip) | 694 | 681 | -34 ms | haptic light |  |  |
| workout: footage hit 2 (0.85 s into the clip) | 945 | 932 | -34 ms | haptic light |  |  |
| workout: footage hit 3 (1.20 s into the clip) | 1278 | 1279 | -20 ms | haptic heavy |  |  |
| workout: footage hit 4 (1.45 s into the clip) | 1528 | 1528 | -20 ms | haptic medium |  |  |
| workout: footage hit 5 (2.20 s into the clip) | 2278 | 2279 | -21 ms | haptic heavy |  |  |
| workout: footage hit 6 (2.40 s into the clip) | 2486 | 2480 | -28 ms | haptic heavy |  |  |
| workout: footage hit 7 (2.80 s into the clip) | 2903 | 2876 | -41 ms | haptic medium |  |  |
| workout: footage hit 8 (4.60 s into the clip) | 4694 | 4681 | -34 ms | haptic heavy |  |  |
| workout: footage hit 9 (4.80 s into the clip) | 4903 | 4876 | -41 ms | haptic heavy |  |  |
| workout: footage hit 10 (5.20 s into the clip) | 5278 | 5279 | -20 ms | haptic medium |  |  |
| workout: footage hit 11 (8.40 s into the clip) | 8486 | 8479 | -28 ms | haptic light |  |  |
| steps: the burst flashes (a quick win) | 49 | 93 | +44 ms | hero_sparkle.mp3 | -12.3 dBFS | 371 ms |
| steps: the burst flashes (a quick win) | 49 | 90 | +41 ms | haptic success |  |  |
| workout: summary summary:done count: a digit place starts to roll | 1044 | 1048 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| workout: summary summary:kcal count: a digit place starts to roll | 1045 | 1049 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| workout: summary summary:xp count: a digit place starts to roll | 1045 | 1049 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| workout: quest meter count: a digit place starts to roll | 3352 | 3356 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| workout: quest chest:amount count: a digit place starts to roll | 1527 | 1531 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| meal: summary summary:kcal count: a digit place starts to roll | 889 | 893 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| meal: summary summary:protein count: a digit place starts to roll | 972 | 976 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| meal: summary summary:xp count: a digit place starts to roll | 811 | 815 | -5 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| meal: quest meter count: a digit place starts to roll | 3298 | 3302 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| meal: quest chest:amount count: a digit place starts to roll | 1488 | 1492 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| steps: summary summary:steps count: a digit place starts to roll | 859 | 863 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| steps: summary summary:kcal count: a digit place starts to roll | 951 | 955 | -5 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| steps: quest meter count: a digit place starts to roll | 3278 | 3282 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| steps: quest chest:amount count: a digit place starts to roll | 1490 | 1494 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| grand: lockup lockup:streak count: a digit place starts to roll | 1536 | 1540 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| grand: chest grand:meter count: a digit place starts to roll | 3789 | 3793 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| grand: chest grand:amount count: a digit place starts to roll | 2592 | 2596 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| grand: league league:gain count: a digit place starts to roll | 168 | 172 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |
| grand: league league:me count: a digit place starts to roll | 495 | 499 | +4 ms | odometer_tick.mp3 | -10.5 dBFS | 30 ms |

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
| the burst flashes (a quick win) | the burst video's light first reaches half its peak (from black), as presented |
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

SFX bus peak, all plays mixed: -3.44 dBFS

| Control class (cues moved 120 ms late in the source) | Impacts off by more than 50 ms |
| --- | ---: |
| tick | 44 of 44 |
| energy | 26 of 30 |
| firework | 3 of 3 |
| lockupTap | 3 of 3 |
| success | 7 of 7 |
| xpChime | 2 of 2 |
| clipTap | 11 of 11 |
| burstChime | 1 of 1 |
