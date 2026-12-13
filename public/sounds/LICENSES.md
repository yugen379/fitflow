# Reward-screen sounds: sources and licences

All six files come from Pixabay Sound Effects and are used under the **Pixabay Content License**
(https://pixabay.com/service/license-summary/).

**What the licence allows:**
- free use, including commercial use
- no attribution required
- modification allowed

**What it does not allow:**
- selling or redistributing the sounds on their own, unaltered
- implying endorsement by the author

**How the files were prepared (2026-12-13):**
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

These sounds are played by `src/components/fitty/winSfx.ts`.
