# Reward-screen sounds: sources and licences

All sixteen files come from Pixabay Sound Effects and are used under the **Pixabay Content License**
(https://pixabay.com/service/license-summary/). Each page's listing names that licence.

**What the licence allows:**
- free use, including commercial use
- no attribution required
- modification allowed

**What it does not allow:**
- selling or redistributing the sounds on their own, unaltered
- implying endorsement by the author

## The first six (2026-12-13)

**How they were prepared:**
- Downloaded from the `contentUrl` in each page's listing.
- The silent tail was cut on MPEG frame boundaries, and ID3 tags were stripped.
- There was no re-encode: each file is still 256 kbps.

| File | Pixabay title | Author | Page | Original | Kept |
|---|---|---|---|---|---|
| card_pop.mp3 | Bubble Pop | DRAGON-STUDIO | https://pixabay.com/sound-effects/film-special-effects-bubble-pop-406640/ | 1.03 s | 0.46 s |
| flame_ignite.mp3 | Fire Ignite Whoosh Sound Effect | biww | https://pixabay.com/sound-effects/film-special-effects-fire-ignite-whoosh-sound-effect-561960/ | 1.04 s | 0.86 s |
| badge_clang.mp3 | Glitter Chime | humordome | https://pixabay.com/sound-effects/glitter-chime-451420/ | 1.80 s | 1.36 s |
| chest_shake.mp3 | chest-stones-shake | freesound_community | https://pixabay.com/sound-effects/film-special-effects-chest-stones-shake-46877/ | 1.15 s | 1.02 s |
| chest_open.mp3 | Treasure Chest Reveal | Chisper | https://pixabay.com/sound-effects/film-special-effects-treasure-chest-reveal-638338/ | 3.74 s | 2.02 s |
| energy_collect.mp3 | UI Digital Coin Collect | SoundShelfStudio | https://pixabay.com/sound-effects/film-special-effects-ui-digital-coin-collect-524081/ | 1.23 s | 0.86 s |

## The ten added later (2026-12-13)

**How they were prepared:**
- Downloaded from the `contentUrl` in each page's listing.
- Trimmed with ffmpeg to 4 ms before the onset, with a 4 ms fade-in and a fade-out at the cut.
- Peak-normalised to -3 dBFS. The code's `gain` sets the playing level.
- Re-encoded as mono 44.1 kHz, 96 kbps MP3, with no tags.

| File | Pixabay title | Author | Page | Original | Kept |
|---|---|---|---|---|---|
| fitty_launch.mp3 | Simple Whoosh | DRAGON-STUDIO | https://pixabay.com/sound-effects/film-special-effects-simple-whoosh-382724/ | 0.57 s | 0.42 s |
| fitty_land.mp3 | Character Fall Impact | Universfield | https://pixabay.com/sound-effects/film-special-effects-character-fall-impact-250069/ | 1.27 s | 0.42 s |
| fitty_hop.mp3 | Cartoon Jump | DRAGON-STUDIO | https://pixabay.com/sound-effects/film-special-effects-cartoon-jump-463196/ | 1.63 s | 0.50 s |
| hero_sparkle.mp3 | Fairy Sparkle | humordome | https://pixabay.com/sound-effects/film-special-effects-fairy-sparkle-451414/ | 1.91 s | 0.90 s |
| league_surge.mp3 | Level Up 06 | Universfield | https://pixabay.com/sound-effects/film-special-effects-level-up-06-370051/ | 2.47 s | 1.25 s |
| boost_power.mp3 | Boost | freesound_community (artist: Eponn) | https://pixabay.com/sound-effects/film-special-effects-boost-100537/ | 1.80 s | 0.75 s |
| firework_pop.mp3 | Loud Short Firework Pop | Alex_Jauk | https://pixabay.com/sound-effects/film-special-effects-loud-short-firework-pop-180115/ | 0.79 s | 0.45 s |
| odometer_tick.mp3 | UI Click Wooden | Chisper | https://pixabay.com/sound-effects/film-special-effects-ui-click-wooden-634791/ | 0.26 s | 0.07 s |
| combo_stamp.mp3 | traditional stamp | freesound_community | https://pixabay.com/sound-effects/film-special-effects-traditional-stamp-44189/ | 1.66 s | 0.34 s |
| perfect_day.mp3 | Level Up Fanfare | Universfield | https://pixabay.com/sound-effects/musical-level-up-fanfare-151765/ | 2.95 s | 1.80 s |

2026-12-14: badge_clang, boost_power, chest_open, chest_shake, energy_collect, fitty_hop, hero_sparkle, league_surge and perfect_day were faded out (raised cosine, 0.2-0.44 s after their hit; perfect_day after its last note) and card_pop lowered to -3 dBFS by `scripts/sfx-master.mjs`, so every tail is under 500 ms and nothing clips. Their lengths now are in `docs/SFX_SYNC.md`.

These sounds are played by `src/components/fitty/winSfx.ts`.
