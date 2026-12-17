# FitFlow sound

The reward and Fitty sounds live in `src/components/fitty/winSfx.ts`. The 16 files are in `public/sounds`, and their licences are in `public/sounds/LICENSES.md`.

## UI sounds: taps, tabs, switches and logs (2026-12-17)

`src/lib/uiSfx.ts` plays a short sound on every button, tab, switch and log. It uses 17 recorded takes in `public/sounds/ui`, with 2 or 3 takes per sound. A take is picked at random, and the same take never plays twice in a row. Until the files load, or if they fail to load, a small synth plays instead. The Sounds switch in Settings turns these sounds off together with the reward sounds.

| Sound | Takes (from Kenney) | Length limit |
|---|---|---|
| tap (any button) | click_001, click_002, click_004 | 80 ms |
| nav (tab bar) | select_001, select_002, select_007 | 80 ms |
| toggle (switch, tab, radio) | toggle_002, toggle_004 | 120 ms |
| success (a save that lands) | confirmation_001, confirmation_003 | 250 ms |
| log | pluck_001, pluck_002 | 250 ms |
| water (water log) | drop_001, drop_002, drop_003 | 250 ms |
| error (error toast) | error_004, error_001 | 250 ms |

**How the files were made.** Run `node scripts/ui-sfx-master.mjs <pack folder>`. For each take, the script:

- cuts it from where the sound starts to where it falls 50 dB below its peak, capped at the sound's limit;
- adds a 15 ms fade at the end;
- converts it to mono 44.1 kHz;
- levels it to RMS -25 dBFS, which is low enough that no peak passes -3 dBFS, so every take is matched;
- saves it as a 96 kbps mp3.

`uiSfx.ts` plays every sound at the same gain (0.18), so the sounds stay matched to each other. The loudest take, tap_1, peaks at about 0.11. The quietest celebration cue peaks at about 0.3.

`npm run proof:uisfx` measures what the app actually plays.

**Credits.** The UI sounds come from "Interface Sounds" 1.0 by Kenney (www.kenney.nl), licensed under Creative Commons Zero (CC0): http://creativecommons.org/publicdomain/zero/1.0/. Kenney says crediting is not required; we credit them anyway.

## Variation: no sound plays the same way twice in a row (2026-12-17)

The owner asked for this on 2026-12-17: "2-3 versions of every sound (tap, chest, flame, badge, energy), picked at random with slight pitch changes so they never sound robotic".

Nothing new was downloaded. Every play of a file uses one of three **takes**, and all three are made from that same file:

| Take | Pitch (playbackRate) | Level | Colour | Start |
|---|---|---|---|---|
| plain | as asked | file level | none | as before |
| low | -1 x spread | -1.2 dB | `dark`: 6.5 kHz low-pass, Q 0.5 (a gentle top cut) | compensated |
| high | +1 x spread | +0.8 dB | `thin`: -2.5 dB low shelf at 220 Hz | skips up to 20 ms more of the lead-in (only when the file has one), then compensated |

- **Random, never twice in a row.** Each play picks one of the takes the sound did *not* use last time.
- **Spread.** The pitch spread is +-3.5% by default, which is a small shift that you hear as a different take rather than a wrong note. Some sounds are pitched up step by step by their caller. For those, the spread is kept under half of one step, so the ladder still climbs:

  | Sound | Spread | Why |
  |---|---|---|
  | odometer_tick | 0.6% | tick +2% per step |
  | energy_collect | 1.2% | orb +4% |
  | card_pop | 1.8% | pop +6% |
  | combo_stamp | 2% | upgrade +6% / comboStamp -5% |
  | firework_pop | 2.5% | +6% per n |
  | chest_shake | 3% | tap +8% / drumroll +10% |

- **Level.** The level changes by at most +1.5 / -1.5 dB. The loud take is only +0.8 dB, so every slice stays under the -1 dBFS ceiling that proof:sfxsync checks. Neither filter boosts.
- **The hit stays on the picture.** A change of rate moves the hit (the transient) inside the file. When a file is decoded, `findHit` finds its hit in the slice that plays, using the same rule as proof:sfxsync: the first sample at -6 dB of the peak. Each take then starts a little later, or a little further into the file, so that its hit is heard at the same moment as the plain take's hit.
- **Mute.** `sample()` checks the sound switch before anything else, so when sound is off nothing starts: no file and no synth fallback. This rule is unchanged.
- **Unchanged parts.** The one-frame guard (`stackGain`), the exports (`soundWanted`, `soundChanged`, `say`, `cue`, `sfx`, `warmSfx`, `SOUND_KEY`, `THUMP_LEAD_MS`, `OPEN_TAP_MS`, `SampleName`) and their signatures are all the same as before.

**Proof:** run `npm run proof:sfxvariety` (`scripts/sfx-variation-proof.mjs`). It plays every sound 100 times through `cue()` with the real files in headless Chrome, and checks:

- at least 2 takes are used
- no take plays twice in a row
- the rate stays within +-4%
- the level stays within +-1.5 dB
- every play's hit, rendered offline, lands within +-10 ms of the plain take's hit
- the ladders still climb
- when muted, nothing plays

Each check has a control that puts the fault back into the real source, and each control must FAIL.

## Sounds that would still benefit from a NEW recorded variant

Pitch, level and filter make a file feel less robotic, but the same recording is still underneath. These sounds play often, or play at a big moment, so a second real recording would help most. The lead must ask the owner before anything is downloaded:

1. **chest_shake** (each chest tap and the Grand Chest drumroll; up to 4 plays in a row). A second rattle recording, ideally wood or stone, about 1 s long.
2. **energy_collect** (one per Energy ball; a run plays it many times). A second soft coin or crystal pickup. This one only gets a 1.2% pitch spread, because the ladder must climb, so a real second take matters most here.
3. **card_pop** (every stat card in a cascade). A second bubble or pop, under 0.5 s.
4. **odometer_tick** (every digit roll). Only a 0.6% spread, so a second click recording, under 70 ms.
5. **flame_ignite** (the streak flame). A second fire whoosh. The flame is the daily moment the owner named.
6. **badge_clang** (badge reveal). A second chime or clang. It plays less often but at a big moment.

The others (chest_open, league_surge, perfect_day, boost_power, the Fitty jump sounds, hero_sparkle, combo_stamp, firework_pop) are rarer or play once per screen, so the three takes are enough for them for now.
