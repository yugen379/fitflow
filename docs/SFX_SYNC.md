# Reward sounds and haptics: sync to the picture

`npm run proof:sfxsync` (`scripts/sfx-sync-proof.mjs`) plays a whole day in headless Chrome: the workout,
meal and steps celebrations, then the Grand Finale. It uses the real hosts. Each sound and each tap is
checked against the frame it belongs to.

## The rules

| Rule | How it is measured |
| --- | --- |
| A cue lands within 50 ms of its visible impact (sound and haptic). | **Visual:** taken from the picture itself, sampled every frame. For DOM motion this is the computed transform, opacity and position. For the drawn chest it is the posed rig of each painted frame (`impactTrace.ts`, dev only). For the Rive Fitty it is the trigger's time plus the authored keyframe in `rive/fitty_rig/scene.rml`. **Sound:** when its hit is heard: the call time plus the hit (the first sample at -6 dB of the peak) inside the slice as played (offset, rate). **Haptic:** the `navigator.vibrate` call. Worst of 2 full days. |
| Peak at or under -1 dBFS. | Every file decoded by Chrome, every slice as played, and the whole SFX bus with every play mixed at its real time. |
| Tail under 500 ms. | From the hit to the last sample above -50 dBFS, for every file and every slice as played. **One named exception:** `perfect_day.mp3` is a fanfare of several notes. Its tail runs from its last note, so the notes survive. Its tail from the first hit is listed in the file table too. |
| Mute and the SFX toggle are honoured. | With `ff_victory_sound = off`, a whole celebration starts no sound at all (no file and no synth). The taps still play. |

CONTROLS prove each check can fail:
- the badge clang and its tap moved +120 ms in the real `BadgeScreen.tsx` source (through the same flow);
- a clipped buffer;
- a 2 s decay;
- a buffer held loud for 2 s and then cut (it has no release, but its tail is 2 s from its hit);
- two -3 dBFS hits on one frame on the bus.

**Open deviation: `perfect_day.mp3`.** Its tail from the first hit is 1547 ms, against the 500 ms target. It is
a four-note fanfare, and cutting it at 500 ms would cut its notes. Its release after the last note is 367 ms. It
plays only on the Perfect Week screen, which is not in the flows measured here.

**Not measured.** A few cues have no visual beat in the table:
- the three light taps as the lockup badges fly in (380/470/560 ms);
- the `success` taps on the lockup burst and the chest pay-out;
- the light taps on each Energy ball (energy_collect);
- odometer_tick and firework_pop.

They are timer- or ball-driven. Their files still pass the peak and tail checks.

**A busy machine is not judged.** At 30 fps, frame steps alone are 33 ms, so a 50 ms window means nothing. A day
whose page painted slower than one frame per 20 ms (median) is played again, up to 3 times. If it is still
slow, the check fails. It is never skipped. This gate was added after one run happened while other browser
tests were running: every frame took 34.7 ms, and the run failed on jitter alone. Its own CONTROL feeds it a
34.7 ms series and asserts that series is flagged.

**On a phone.** Timing here comes from a desktop's headless Chrome. On a phone, a slow frame can still make a
picture late, and no proof here measures that. For that reason, four cues follow the picture, not a timer:
- the stat cards (`onUpdate`: the frame each card reaches its place);
- the lockup's crown (`onUpdate`: the frame it shows, which is also the frame the fireworks start on, a slow one);
- the flame's ignite and the daily flame's pop (the render that starts them).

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

**Files.** `scripts/sfx-master.mjs` faded nine files with a raised cosine, 0.2-0.44 s after their hit
(perfect_day after its last note), then cut them. It also lowered card_pop from 0 dBFS to -3 dBFS, and
card_pop's gain went 0.42 to 0.6 to keep its level. Re-encoding cost the faded files about 0.5 dB of peak.
Run it with an ffmpeg binary: `FFMPEG=path/to/ffmpeg node scripts/sfx-master.mjs`. It leaves a file that
already passes alone.

## The sync table

Measured 2026-12-14, 2 day(s). Visual and cue ms: from the screen's start, day 1 (the cue: when its hit is heard, or the tap fires). Delta: cue - visual, the worst of the days.

| Beat | Visual ms | Cue ms | Delta | File | Peak (as played) | Tail (as played) |
| --- | ---: | ---: | ---: | --- | ---: | ---: |
| workout: Fitty leaves the floor | 775 | 781 | +6 ms | fitty_launch.mp3 | -7.9 dBFS | 231 ms |
| workout: Fitty lands (impact squash) | 1408 | 1419 | +16 ms | fitty_land.mp3 | -5.4 dBFS | 344 ms |
| workout: Fitty lands (impact squash) | 1408 | 1409 | +1 ms | haptic medium |  |  |
| workout: Fitty rebound hop | 1608 | 1614 | +7 ms | fitty_hop.mp3 | -10.0 dBFS | 372 ms |
| workout: Fitty hero landing | 2008 | 2011 | +11 ms | fitty_land.mp3 | -9.8 dBFS | 305 ms |
| workout: Fitty hero landing | 2008 | 1998 | -10 ms | hero_sparkle.mp3 | -11.0 dBFS | 394 ms |
| workout: Fitty hero landing | 2008 | 2007 | -1 ms | haptic light |  |  |
| workout: stat card 1 lands | 695 | 699 | +4 ms | card_pop.mp3 | -9.9 dBFS | 265 ms |
| workout: stat card 1 lands | 695 | 691 | -4 ms | haptic light |  |  |
| workout: stat card 2 lands | 785 | 787 | +3 ms | card_pop.mp3 | -10.0 dBFS | 250 ms |
| workout: stat card 2 lands | 785 | 780 | -5 ms | haptic light |  |  |
| workout: stat card 3 lands | 896 | 889 | -7 ms | card_pop.mp3 | -10.0 dBFS | 236 ms |
| workout: stat card 3 lands | 896 | 882 | -14 ms | haptic light |  |  |
| workout: flame ignites (stretch from the crouch) | 292 | 305 | +22 ms | flame_ignite.mp3 | -10.3 dBFS | 282 ms |
| workout: flame ignites (stretch from the crouch) | 292 | 282 | -10 ms | haptic heavy |  |  |
| workout: daily streak flame pops | 424 | 419 | -5 ms | card_pop.mp3 | -10.0 dBFS | 224 ms |
| workout: daily streak flame pops | 424 | 412 | -12 ms | haptic medium |  |  |
| workout: today's circle stamps | 806 | 808 | +2 ms | card_pop.mp3 | -10.0 dBFS | 195 ms |
| workout: today's circle stamps | 806 | 802 | -4 ms | haptic medium |  |  |
| workout: medal hits the floor | 903 | 922 | +19 ms | badge_clang.mp3 | -13.5 dBFS | 393 ms |
| workout: medal hits the floor | 903 | 922 | +19 ms | haptic heavy |  |  |
| workout: quest chest lands | 296 | 307 | +12 ms | card_pop.mp3 | -10.0 dBFS | 236 ms |
| workout: quest chest lands | 296 | 322 | +27 ms | fitty_land.mp3 | -8.5 dBFS | 382 ms |
| workout: quest chest lands | 296 | 300 | +5 ms | haptic medium |  |  |
| workout: quest chest rattles (first lid knock) | 550 | 554 | +4 ms | chest_shake.mp3 | -8.4 dBFS | 393 ms |
| workout: quest chest rattles (first lid knock) | 550 | 552 | +3 ms | haptic heavy |  |  |
| workout: quest chest lid bursts | 897 | 920 | +23 ms | chest_open.mp3 | -6.8 dBFS | 403 ms |
| workout: "+N" appears | 1451 | 1449 | -2 ms | hero_sparkle.mp3 | -12.3 dBFS | 371 ms |
| workout: "+N" appears | 1451 | 1445 | -6 ms | haptic medium |  |  |
| meal: Fitty leaves the floor | 513 | 522 | +9 ms | fitty_launch.mp3 | -7.9 dBFS | 231 ms |
| meal: Fitty lands (impact squash) | 1146 | 1157 | +11 ms | fitty_land.mp3 | -5.4 dBFS | 344 ms |
| meal: Fitty lands (impact squash) | 1146 | 1146 | +2 ms | haptic medium |  |  |
| meal: Fitty rebound hop | 1346 | 1351 | +9 ms | fitty_hop.mp3 | -10.0 dBFS | 372 ms |
| meal: Fitty hero landing | 1746 | 1756 | +10 ms | fitty_land.mp3 | -9.8 dBFS | 305 ms |
| meal: Fitty hero landing | 1746 | 1743 | -9 ms | hero_sparkle.mp3 | -11.0 dBFS | 394 ms |
| meal: Fitty hero landing | 1746 | 1745 | -1 ms | haptic light |  |  |
| meal: stat card 1 lands | 702 | 703 | +1 ms | card_pop.mp3 | -9.9 dBFS | 265 ms |
| meal: stat card 1 lands | 702 | 695 | -8 ms | haptic light |  |  |
| meal: stat card 2 lands | 785 | 788 | +3 ms | card_pop.mp3 | -10.0 dBFS | 250 ms |
| meal: stat card 2 lands | 785 | 781 | -7 ms | haptic light |  |  |
| meal: stat card 3 lands | 889 | 893 | +4 ms | card_pop.mp3 | -10.0 dBFS | 236 ms |
| meal: stat card 3 lands | 889 | 886 | -3 ms | haptic light |  |  |
| meal: flame ignites (stretch from the crouch) | 271 | 287 | +19 ms | flame_ignite.mp3 | -10.3 dBFS | 282 ms |
| meal: flame ignites (stretch from the crouch) | 271 | 263 | -8 ms | haptic heavy |  |  |
| meal: today's circle stamps | 792 | 800 | +9 ms | card_pop.mp3 | -10.0 dBFS | 195 ms |
| meal: today's circle stamps | 792 | 794 | +3 ms | haptic medium |  |  |
| meal: medal hits the floor | 889 | 892 | +7 ms | badge_clang.mp3 | -13.5 dBFS | 393 ms |
| meal: medal hits the floor | 889 | 891 | +6 ms | haptic heavy |  |  |
| meal: old medal starts to rattle (crack) | 83 | 88 | +5 ms | chest_shake.mp3 | -8.4 dBFS | 393 ms |
| meal: old medal starts to rattle (crack) | 83 | 72 | -13 ms | haptic medium |  |  |
| meal: quest chest lands | 280 | 290 | +10 ms | card_pop.mp3 | -10.0 dBFS | 236 ms |
| meal: quest chest lands | 280 | 305 | +25 ms | fitty_land.mp3 | -8.5 dBFS | 382 ms |
| meal: quest chest lands | 280 | 283 | -4 ms | haptic medium |  |  |
| meal: quest chest rattles (first lid knock) | 536 | 539 | +3 ms | chest_shake.mp3 | -8.4 dBFS | 393 ms |
| meal: quest chest rattles (first lid knock) | 536 | 537 | +5 ms | haptic heavy |  |  |
| meal: quest chest lid bursts | 876 | 904 | +29 ms | chest_open.mp3 | -6.8 dBFS | 403 ms |
| meal: "+N" appears | 1431 | 1431 | +3 ms | hero_sparkle.mp3 | -12.3 dBFS | 371 ms |
| meal: "+N" appears | 1431 | 1427 | -4 ms | haptic medium |  |  |
| steps: Fitty leaves the floor | 571 | 584 | +13 ms | fitty_launch.mp3 | -7.9 dBFS | 231 ms |
| steps: Fitty lands (impact squash) | 1204 | 1211 | +7 ms | fitty_land.mp3 | -5.4 dBFS | 344 ms |
| steps: Fitty lands (impact squash) | 1204 | 1204 | +2 ms | haptic medium |  |  |
| steps: Fitty rebound hop | 1404 | 1422 | +18 ms | fitty_hop.mp3 | -10.0 dBFS | 372 ms |
| steps: Fitty hero landing | 1804 | 1807 | +6 ms | fitty_land.mp3 | -9.8 dBFS | 305 ms |
| steps: Fitty hero landing | 1804 | 1793 | -11 ms | hero_sparkle.mp3 | -11.0 dBFS | 394 ms |
| steps: Fitty hero landing | 1804 | 1804 | +1 ms | haptic light |  |  |
| steps: stat card 1 lands | 702 | 702 | +3 ms | card_pop.mp3 | -9.9 dBFS | 265 ms |
| steps: stat card 1 lands | 702 | 695 | -7 ms | haptic light |  |  |
| steps: stat card 2 lands | 792 | 797 | +5 ms | card_pop.mp3 | -10.0 dBFS | 250 ms |
| steps: stat card 2 lands | 792 | 790 | -2 ms | haptic light |  |  |
| steps: stat card 3 lands | 875 | 877 | +4 ms | card_pop.mp3 | -10.0 dBFS | 236 ms |
| steps: stat card 3 lands | 875 | 870 | -5 ms | haptic light |  |  |
| steps: flame ignites (stretch from the crouch) | 271 | 298 | +27 ms | flame_ignite.mp3 | -10.3 dBFS | 282 ms |
| steps: flame ignites (stretch from the crouch) | 271 | 281 | +10 ms | haptic heavy |  |  |
| steps: today's circle stamps | 792 | 801 | +9 ms | card_pop.mp3 | -10.0 dBFS | 195 ms |
| steps: today's circle stamps | 792 | 795 | -6 ms | haptic medium |  |  |
| steps: medal hits the floor | 889 | 892 | +7 ms | badge_clang.mp3 | -13.5 dBFS | 393 ms |
| steps: medal hits the floor | 889 | 891 | +7 ms | haptic heavy |  |  |
| steps: old medal starts to rattle (crack) | 83 | 89 | +6 ms | chest_shake.mp3 | -8.4 dBFS | 393 ms |
| steps: old medal starts to rattle (crack) | 83 | 72 | -15 ms | haptic medium |  |  |
| steps: quest chest lands | 301 | 304 | +3 ms | card_pop.mp3 | -10.0 dBFS | 236 ms |
| steps: quest chest lands | 301 | 319 | +18 ms | fitty_land.mp3 | -8.5 dBFS | 382 ms |
| steps: quest chest lands | 301 | 297 | -6 ms | haptic medium |  |  |
| steps: quest chest rattles (first lid knock) | 557 | 559 | +3 ms | chest_shake.mp3 | -8.4 dBFS | 393 ms |
| steps: quest chest rattles (first lid knock) | 557 | 559 | +2 ms | haptic heavy |  |  |
| steps: quest chest lid bursts | 904 | 924 | +28 ms | chest_open.mp3 | -6.8 dBFS | 403 ms |
| steps: "+N" appears | 1459 | 1460 | +1 ms | hero_sparkle.mp3 | -12.3 dBFS | 371 ms |
| steps: "+N" appears | 1459 | 1456 | -5 ms | haptic medium |  |  |
| grand: badges meet, the crown flashes in | 1089 | 1095 | +6 ms | combo_stamp.mp3 | -4.0 dBFS | 229 ms |
| grand: badges meet, the crown flashes in | 1089 | 1090 | -4 ms | hero_sparkle.mp3 | -12.3 dBFS | 371 ms |
| grand: badges meet, the crown flashes in | 1089 | 1120 | +31 ms | flame_ignite.mp3 | -10.3 dBFS | 282 ms |
| grand: badges meet, the crown flashes in | 1089 | 1087 | -8 ms | haptic heavy |  |  |
| grand: Grand Chest lands | 320 | 330 | +10 ms | card_pop.mp3 | -10.0 dBFS | 236 ms |
| grand: Grand Chest lands | 320 | 345 | +25 ms | fitty_land.mp3 | -8.5 dBFS | 382 ms |
| grand: Grand Chest lands | 320 | 323 | +3 ms | haptic heavy |  |  |
| grand: Grand Chest rattle 1 (lid knock) | 1675 | 1676 | +1 ms | chest_shake.mp3 | -9.8 dBFS | 392 ms |
| grand: Grand Chest rattle 1 (lid knock) | 1675 | 1677 | +2 ms | haptic light |  |  |
| grand: Grand Chest rattle 2 (lid knock) | 1772 | 1777 | +6 ms | chest_shake.mp3 | -8.4 dBFS | 357 ms |
| grand: Grand Chest rattle 2 (lid knock) | 1772 | 1774 | +2 ms | haptic medium |  |  |
| grand: Grand Chest rattle 3 (lid knock) | 1869 | 1871 | +2 ms | chest_shake.mp3 | -7.2 dBFS | 327 ms |
| grand: Grand Chest rattle 3 (lid knock) | 1869 | 1871 | +2 ms | haptic heavy |  |  |
| grand: Grand Chest lid bursts | 2092 | 2099 | +7 ms | chest_open.mp3 | -6.8 dBFS | 403 ms |
| grand: Grand Chest lid bursts | 2092 | 2086 | -6 ms | haptic success |  |  |
| grand: potion squashes (anticipation) | 410 | 391 | -19 ms | haptic light |  |  |
| grand: potion bursts | 618 | 624 | +15 ms | boost_power.mp3 | -9.1 dBFS | 407 ms |
| grand: potion bursts | 618 | 607 | -11 ms | haptic heavy |  |  |
| grand: your Energy starts to count up | 465 | 479 | +14 ms | boost_power.mp3 | -11.0 dBFS | 373 ms |
| grand: your Energy starts to count up | 465 | 462 | -4 ms | haptic light |  |  |
| grand: your row starts to climb | 1550 | 1544 | -6 ms | fitty_launch.mp3 | -7.9 dBFS | 231 ms |
| grand: your row starts to climb | 1550 | 1537 | -13 ms | haptic medium |  |  |
| grand: your row locks into its new rank | 2444 | 2447 | +3 ms | league_surge.mp3 | -9.1 dBFS | 402 ms |
| grand: your row locks into its new rank | 2444 | 2446 | -5 ms | haptic success |  |  |

| Beat | The visual impact, as measured |
| --- | --- |
| Fitty leaves the floor | rig f23 (Jump.y leaves 0) |
| Fitty lands (impact squash) | rig f61 (Jump.y back to 0) |
| Fitty rebound hop | rig f73 |
| Fitty hero landing | rig f97 |
| stat card 1 lands | card reaches its place (translateX 0) |
| stat card 2 lands | card reaches its place (translateX 0) |
| stat card 3 lands | card reaches its place (translateX 0) |
| flame ignites (stretch from the crouch) | flame scaleY leaves its crouch |
| daily streak flame pops | header flame scale starts its pop |
| today's circle stamps | stamp scale bottoms out (2.4 -> 0.82) |
| medal hits the floor | medal translateY reaches 0 |
| quest chest lands | drawn DropRig.y touches down |
| quest chest rattles (first lid knock) | drawn LidClosed.y kicked off its seat |
| quest chest lid bursts | drawn LidClosed scaleY reaches 0 (the lid snaps off) |
| "+N" appears | "+N" mounts over the orb |
| old medal starts to rattle (crack) | crest rotation leaves 0 |
| badges meet, the crown flashes in | crown opacity crosses 0.1 |
| Grand Chest lands | drawn DropRig.y touches down |
| Grand Chest rattle 1 (lid knock) | drawn LidClosed.y kicked off its seat |
| Grand Chest rattle 2 (lid knock) | drawn LidClosed.y slams back onto its seat |
| Grand Chest rattle 3 (lid knock) | drawn LidClosed.y slams back onto its seat |
| Grand Chest lid bursts | drawn LidClosed scaleY reaches 0 |
| potion squashes (anticipation) | potion scaleY starts its squash |
| potion bursts | potion squash bottoms out, the burst starts |
| your Energy starts to count up | the row's number changes |
| your row starts to climb | row leaves its old place (3 px) |
| your row locks into its new rank | row lock squash starts (scaleY leaves 1) |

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

SFX bus peak, all plays mixed: -2.42 dBFS
