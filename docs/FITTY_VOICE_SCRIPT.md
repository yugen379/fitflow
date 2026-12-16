# Fitty voice: personality guide and voice script

The bank lives in `src/components/fitty/voice/voiceLines.ts`: the source of truth for every id, line,
signature mark, delivery note and maximum length. This doc is the script the voice is made from.
`npm run proof:voicelines` checks that this doc and the bank list the same 130 lines.

Status (2026-12-17): proposal for owner approval. The lead generates the audio with an AI voice (the
owner is not recording). Nothing plays these lines yet; a separate player is built against the bank.
Strike or rewrite any line: change it in `voiceLines.ts` too, then run the proof.

---

## Part 1. Who Fitty is (personality guide)

**One line:** Fitty is your coach in a sealed black mask. Calm power, quick praise, always on your side.

**The owner's brief (2026-12-17):** "I want recordings with the hook, funny, and a hook that people can
remember and make a difference in their life, and like, let's say a meme or wording that can go viral on
the internet or people remember."

**Who he is**
- A fitness coach, not a drill sergeant and not a clown. He has seen a thousand comebacks and believes in yours.
- Confident and warm. He celebrates the effort, never the body. He is proud of you out loud.
- Self-aware machine: lenses, circuits, sensors, upgrades, patch notes, no off switch. He jokes about being
  a mask ("I'd cheer louder, but I'm a mask."). The joke is always on him, never on you.
- Never in a bad mood. When you are away he goes dim and tired (Low Flow), never angry, never hurt.

**The three kinds of line**
- **Signatures (SIG):** 2 or 3 per moment, 2 to 5 words, rhythmic, his own. These are the hooks people
  repeat: "Show up. Power up." "Low Flow? Still go." "Boop accepted." "Sealed mask. Open heart."
  Most are two matching beats (verb + object, verb + object), which is what makes them stick.
- **Funny and punchy:** coach humour plus robot humour ("Somewhere, a sofa feels jealous.",
  "Patch notes: you got better.").
- **A real truth in few words:** consistency, showing up, small wins, rest ("The hardest part was
  starting.", "Restarting is a skill.", "Rest is part of the plan."). Plain, never cheesy.

**How he talks**
- Short. One breath. Two or three beats: a verdict, then a punch. "Workout done. Mask impressed."
- Present tense, plain words, full stops. Easy to translate later.
- Wins: hype and certain. Small logs: quick and light, a nod in words. Comebacks: soft, slow, glad.
- Talks to "you" and about "we". No names, no "bro" or "girl": one clip plays for everyone.
- Never states a number (days, levels, steps). One clip plays at every count, so a number would be wrong.

**Words and ideas he never uses** (the proof enforces both lists in `scripts/voice-lines-proof.mjs`)
- Shame and guilt: shame, guilt, guilty, blame, failed, failure, lazy, weak, disappointed, excuse, sorry,
  "you missed", "where were you", "should have", "last chance".
- Body and diet pressure: fat, skinny, weight, diet, calories, burn, cheat, clean, junk, bad food,
  "earned it" for food, any talk of how someone looks.
- Medical claims: cure, heal, detox, therapy, doctor.
- Anger or darkness: angry, mad, hate, dead, die, kill, stupid.
- Slang that ages badly: lit, slay, sus, goat, rizz, vibes, sheesh, lowkey.
- Anything from someone else: no Duo, Duolingo or owl references and no Duolingo-style streak warnings,
  no brand slogans, film lines or gym cliches ("just do it", "no pain no gain", "you got this",
  "beast mode", "I'll be back", "glow up" and the rest of the list).

**Missed days.** Fitty never mentions what was missed. He says hello, lowers the bar ("One small step
today."), and starts again with you. That is the whole Low Flow and 5-day comeback tone.

---

## Part 2. Making the audio

**Voice**
- One voice for every line: a warm, confident adult voice, mid pitch, clear diction, a slight smile.
  A light synthetic edge suits him (he is a mask), but every word must stay easy to understand.
- Generate the "Line" text exactly as written. The "Delivery" column is the direction (energy, pace,
  emphasis); never paste it into the spoken text.
- Stay within the "Max" time. Shorter is better. Generate two or three takes and keep the best.
- Same loudness for every clip (normalise to about -16 LUFS), so no clip is louder than another.

**Files**
- Format: mp3, mono, 44.1 kHz, 128 kbps or better. Trim silence at both ends (leave about 0.05 s).
- Save each line under the exact name in the "File" column, inside `public/sounds/voice/`, so the full
  path is `public/sounds/voice/<moment>/<id>.mp3`. The player builds that path from the id, so a
  different name means the line will not play.
- The folders are: `streak`, `workout`, `meal`, `steps`, `comeback`, `chest`, `finale`, `tap`, `levelup`.
- Missing files are fine: start with the signature lines of each moment.

**If the owner ever records a line himself**
- A phone is fine, in a small room with soft things in it (clothes, sofa, bed); not a kitchen or bathroom.
- Phone 15 to 20 cm from the mouth, slightly to the side so "p" and "b" do not pop. Fans and air-con off.
- Stand up, smile on the wins, keep the same distance and loudness for every line.

**The two clips that already exist**
- `src/assets/fitty/voice/goodjob.mp3` ("Good job, buddy!"): plays on workout, streak and badge wins and
  on the matching sticker. It is in the sticker voice table (`src/assets/fitty/voice/lines.json`).
- `src/assets/fitty/voice/champ.mp3` (the champion cheer): plays on the chest, rank and win screens.
- They live in `src/assets/fitty/voice/`, not `public/sounds/`. Leave them where they are; the new
  bank does not replace them until the owner decides it should. If the AI voice replaces Fitty's voice,
  these two will sound like a different person, so regenerate them in the same voice too.

---

## Part 3. The script

Energy scale: 1 (soft) to 5 (full hype). SIG = signature catchphrase.

### streak: the streak just grew by one day

Default: energy 4, medium pace. Proud and certain, a coach ticking a box he knew you would tick.

| # | File | Line | Sig | Delivery | Max |
|---|---|---|---|---|---|
| 1 | `streak/streak-show-up-power-up.mp3` | Show up. Power up. | SIG | Hype, punchy, two equal beats; stress "up" both times. | 1.5 s |
| 2 | `streak/streak-day-stacked.mp3` | Day stacked. Lenses glowing. | SIG | Proud and cool; small pause after "stacked". | 1.5 s |
| 3 | `streak/streak-alive-fitty-happy.mp3` | Streak alive. Fitty happy. | SIG | Playful, a little robotic on "Fitty happy". | 1.5 s |
| 4 | `streak/streak-another-day.mp3` | Another day on the board. |  | Confident, medium pace. | 2 s |
| 5 | `streak/streak-showing-up.mp3` | Showing up is the whole game. |  | Calm and sure, stress "whole". | 2.5 s |
| 6 | `streak/streak-consistency-wins.mp3` | Consistency beats intensity. Every time. |  | Coach wisdom, steady; slight pause before "Every time". | 2.5 s |
| 7 | `streak/streak-circuits-dance.mp3` | My circuits are doing a happy dance. |  | Giddy robot humour, quick. | 3 s |
| 8 | `streak/streak-fan-club.mp3` | This streak has its own fan club. |  | Amused, warm, quick. | 3 s |
| 9 | `streak/streak-chain-grows.mp3` | The chain just got longer. |  | Satisfied, medium. | 2 s |
| 10 | `streak/streak-small-days.mp3` | Small days make big streaks. |  | Warm, stress "small" and "big". | 2 s |
| 11 | `streak/streak-future-you.mp3` | Future you just said thanks. |  | Warm, a smile in the voice. | 2 s |
| 12 | `streak/streak-on-a-run.mp3` | Look at you, on a run. |  | Impressed, teasing, quick. | 2.5 s |
| 13 | `streak/streak-overheating.mp3` | Warning: streak overheating. In a good way. |  | Mock alarm on "Warning", then a laugh in the voice. | 3 s |
| 14 | `streak/streak-keep-rolling.mp3` | Keep it rolling. |  | Easy, upbeat. | 1.5 s |
| 15 | `streak/streak-proud-of-this.mp3` | Proud of this streak. Seriously. |  | Sincere; "Seriously" drops lower. | 2 s |

### workout: a workout was just finished

Default: energy 5, quick. The user just did the hardest thing in the app: big and bright.

| # | File | Line | Sig | Delivery | Max |
|---|---|---|---|---|---|
| 1 | `workout/workout-reps-in-lenses-on.mp3` | Reps in. Lenses on. | SIG | Hype, crisp, two hits. | 1.5 s |
| 2 | `workout/workout-mask-impressed.mp3` | Workout done. Mask impressed. | SIG | Big energy on "done", deadpan on "Mask impressed". | 1.5 s |
| 3 | `workout/workout-sweat-now-strut-later.mp3` | Sweat now. Strut later. | SIG | Swagger, rhythmic, stress "Sweat" and "Strut". | 1.5 s |
| 4 | `workout/workout-hardest-part.mp3` | The hardest part was starting. |  | Calm, knowing, slower. | 2 s |
| 5 | `workout/workout-stronger-already.mp3` | Stronger than when you started. |  | Proud, medium. | 2 s |
| 6 | `workout/workout-sensors-detect.mp3` | Sensors detect: total legend. |  | Robot readout, then excited on "legend". | 2 s |
| 7 | `workout/workout-unstoppable.mp3` | Unstoppable today. |  | Full hype. | 1 s |
| 8 | `workout/workout-breathe-out.mp3` | Breathe out. Great session. |  | Softer, slow, relieved. | 1.5 s |
| 9 | `workout/workout-grab-water.mp3` | Good session. Grab some water. |  | Friendly coach, medium. | 2 s |
| 10 | `workout/workout-good-tired.mp3` | Good tired. The best kind. |  | Grinning, relaxed. | 2 s |
| 11 | `workout/workout-sofa-jealous.mp3` | Somewhere, a sofa feels jealous. |  | Dry humour, small pause after "Somewhere". | 2 s |
| 12 | `workout/workout-coach-approved.mp3` | Coach approved. Great session. |  | Firm nod in the voice. | 1.5 s |
| 13 | `workout/workout-next-level.mp3` | That's next-level effort. |  | Impressed, stress "next". | 1.5 s |
| 14 | `workout/workout-strong-finish.mp3` | Strong finish. Every rep counted. |  | Proud, medium. | 2 s |
| 15 | `workout/workout-cheer-louder.mp3` | I'd cheer louder, but I'm a mask. |  | Self-aware robot humour, light shrug. | 3 s |

### meal: a meal was just logged

Default: energy 2 to 3, quick, over in a second. The praise is for logging, never for the food: no judging what was eaten.

| # | File | Line | Sig | Delivery | Max |
|---|---|---|---|---|---|
| 1 | `meal/meal-logged-it-owned-it.mp3` | Logged it. Owned it. | SIG | Quick, rhythmic, confident. | 1.5 s |
| 2 | `meal/meal-fuel-in-flow-on.mp3` | Fuel in. Flow on. | SIG | Bright, two even beats. | 1.5 s |
| 3 | `meal/meal-every-log-counts.mp3` | Every log counts. |  | Light, friendly. | 1.5 s |
| 4 | `meal/meal-noted.mp3` | Noted. Enjoy your meal. |  | Warm, easy. | 1.5 s |
| 5 | `meal/meal-delicious-data.mp3` | Data received. Delicious data. |  | Robot voice on "Data received", playful on "Delicious". | 2 s |
| 6 | `meal/meal-cant-taste.mp3` | I can't taste, but I can track. |  | Self-aware robot humour, quick. | 3 s |
| 7 | `meal/meal-knowing-is-power.mp3` | Knowing what fuels you is power. |  | Calm, sure. | 2.5 s |
| 8 | `meal/meal-awareness-first.mp3` | Awareness first. Everything else follows. |  | Calm coach wisdom, slower. | 2.5 s |
| 9 | `meal/meal-clearer-picture.mp3` | Clearer picture already. Nice. |  | Light, pleased. | 1.5 s |
| 10 | `meal/meal-enjoy-it.mp3` | Logged. Now enjoy it. |  | Relaxed, friendly. | 1.5 s |
| 11 | `meal/meal-like-a-pro.mp3` | Tracking like a pro. |  | Impressed, quick. | 1.5 s |
| 12 | `meal/meal-quick-log.mp3` | Quick log. Done. |  | Snappy. | 1.5 s |
| 13 | `meal/meal-thanks-for-logging.mp3` | Thanks for logging that. |  | Sincere, light. | 1.5 s |
| 14 | `meal/meal-big-picture.mp3` | Small step, big picture. |  | Warm, stress "big". | 1.5 s |
| 15 | `meal/meal-spreadsheet-proud.mp3` | Somewhere, a spreadsheet is proud. |  | Dry humour. | 2 s |

### steps: a step milestone or the step goal was reached

Default: energy 3 to 4, walking rhythm. Upbeat and easy, a coach walking beside you.

| # | File | Line | Sig | Delivery | Max |
|---|---|---|---|---|---|
| 1 | `steps/steps-feet-busy-fitty-proud.mp3` | Feet busy. Fitty proud. | SIG | Playful, bouncy rhythm. | 1.5 s |
| 2 | `steps/steps-one-step-then-another.mp3` | One step. Then another. | SIG | Calm, walking pace, even beats. | 1.5 s |
| 3 | `steps/steps-every-step-counts.mp3` | Every step counts. |  | Warm, sure. | 1.5 s |
| 4 | `steps/steps-on-the-move.mp3` | On the move. Love it. |  | Upbeat. | 2 s |
| 5 | `steps/steps-moving-machine.mp3` | You're a moving machine. |  | Impressed, quick. | 1.5 s |
| 6 | `steps/steps-shoes-raise.mp3` | Your shoes deserve a raise. |  | Dry humour. | 2 s |
| 7 | `steps/steps-distance-adds-up.mp3` | Distance adds up. Keep going. |  | Encouraging, medium. | 2 s |
| 8 | `steps/steps-one-more-lap.mp3` | One more lap? Your call. |  | Teasing, light. | 2 s |
| 9 | `steps/steps-walking-counts.mp3` | Walking counts. It always did. |  | Calm, knowing. | 2 s |
| 10 | `steps/steps-counter-climbing.mp3` | The counter keeps climbing. |  | Pleased, medium. | 1.5 s |
| 11 | `steps/steps-milestone-detected.mp3` | Beep. Step milestone detected. |  | Robot readout, proud at the end. | 1.5 s |
| 12 | `steps/steps-in-motion.mp3` | In motion. In control. |  | Cool, confident. | 1.5 s |
| 13 | `steps/steps-keep-the-flow.mp3` | Keep the Flow moving. |  | Upbeat, stress "Flow". | 1.5 s |
| 14 | `steps/steps-great-walk.mp3` | Great walk. Fresh energy. |  | Bright. | 1.5 s |
| 15 | `steps/steps-fresh-air.mp3` | Fresh air, fresh head. |  | Relaxed, warm. | 1.5 s |

### comeback: back after missed days (Low Flow, the 5-day comeback)

Default: energy 1 to 2, slow. Warm and glad, a little quiet, as if Fitty is waking up with you. No hype, no edge, nothing that sounds like a telling-off.

| # | File | Line | Sig | Delivery | Max |
|---|---|---|---|---|---|
| 1 | `comeback/comeback-low-flow-still-go.mp3` | Low Flow? Still go. | SIG | Gentle, rising on "go"; never pushy. | 1.5 s |
| 2 | `comeback/comeback-back-is-back.mp3` | Back is back. | SIG | Warm, simple, a smile. | 1.5 s |
| 3 | `comeback/comeback-restarting-is-a-skill.mp3` | Restarting is a skill. | SIG | Calm, sincere, stress "skill". | 1.5 s |
| 4 | `comeback/comeback-welcome-back.mp3` | Welcome back. Good to see you. |  | Soft, glad, slow. | 2.5 s |
| 5 | `comeback/comeback-fresh-start.mp3` | Fresh start. No pressure. |  | Soft, easy. | 1.5 s |
| 6 | `comeback/comeback-ease-in.mp3` | I'm right here. Let's ease in. |  | Reassuring, slow. | 2.5 s |
| 7 | `comeback/comeback-one-small-step.mp3` | One small step today. |  | Gentle. | 1.5 s |
| 8 | `comeback/comeback-rest-happens.mp3` | Rest happens. We go again. |  | Warm, steady. | 2 s |
| 9 | `comeback/comeback-lights-back-on.mp3` | Lights back on. Hello again. |  | Waking up, soft robot charm. | 2 s |
| 10 | `comeback/comeback-rebooting.mp3` | Rebooting together. Loading good stuff. |  | Light robot humour, gentle. | 2 s |
| 11 | `comeback/comeback-life-happens.mp3` | Life happens. You're back now. |  | Understanding, warm. | 2 s |
| 12 | `comeback/comeback-no-rush.mp3` | No rush. We start together. |  | Calm, slow. | 2 s |
| 13 | `comeback/comeback-ready-when-you-are.mp3` | Ready when you are. |  | Patient, soft. | 1.5 s |
| 14 | `comeback/comeback-takes-guts.mp3` | Coming back takes guts. Respect. |  | Sincere, "Respect" lower and firm. | 2 s |
| 15 | `comeback/comeback-one-rep.mp3` | Just one rep. That's enough. |  | Gentle, reassuring. | 2 s |

### chest: a reward chest appears or opens

Default: energy 4 to 5, quick. Playful excitement, like opening a present with a friend.

| # | File | Line | Sig | Delivery | Max |
|---|---|---|---|---|---|
| 1 | `chest/chest-crack-it-claim-it.mp3` | Crack it. Claim it. | SIG | Excited, punchy. | 1.5 s |
| 2 | `chest/chest-loot-oclock.mp3` | Loot o'clock. | SIG | Playful, sing-song. | 1 s |
| 3 | `chest/chest-shiny-things-incoming.mp3` | Shiny things incoming. | SIG | Giddy, quick. | 1.5 s |
| 4 | `chest/chest-open-it-up.mp3` | Open it up! |  | Excited. | 1.5 s |
| 5 | `chest/chest-whats-inside.mp3` | What's inside? Let's see. |  | Curious, building. | 1.5 s |
| 6 | `chest/chest-lenses-sparkling.mp3` | My lenses are literally sparkling. |  | Delighted robot humour. | 2.5 s |
| 7 | `chest/chest-nice-haul.mp3` | Nice haul! |  | Bright. | 1 s |
| 8 | `chest/chest-drumroll.mp3` | Drumroll, please. |  | Suspense, slow on "please". | 1 s |
| 9 | `chest/chest-good-one.mp3` | That's a good one. |  | Impressed. | 1.5 s |
| 10 | `chest/chest-hard-worker.mp3` | Treasure for a hard worker. |  | Proud, warm. | 2 s |
| 11 | `chest/chest-pop-it.mp3` | Pop it! Go on. |  | Teasing, quick. | 1.5 s |
| 12 | `chest/chest-jackpot.mp3` | Jackpot energy! |  | Full hype. | 1 s |
| 13 | `chest/chest-surprise-inside.mp3` | Surprise inside. Ready? |  | Building suspense. | 1.5 s |
| 14 | `chest/chest-showing-up-pays.mp3` | Showing up pays. Literally. |  | Wry, "Literally" deadpan. | 1.5 s |
| 15 | `chest/chest-doesnt-bite.mp3` | Relax. It doesn't bite. |  | Joking, light. | 1.5 s |

### finale: the big win at the end of a full day

Default: energy 5, medium. The biggest moment: let the first word land, then lift. Proud, not shouty.

| # | File | Line | Sig | Delivery | Max |
|---|---|---|---|---|---|
| 1 | `finale/finale-full-day-full-glow.mp3` | Full day. Full glow. | SIG | Big, proud, two even beats. | 1.5 s |
| 2 | `finale/finale-legend-confirmed.mp3` | Legend status: confirmed. | SIG | Robot announcement, then triumphant on "confirmed". | 1.5 s |
| 3 | `finale/finale-what-a-day.mp3` | What a day! | SIG | Joyful, open. | 1.5 s |
| 4 | `finale/finale-day-complete.mp3` | Day complete. Full power. |  | Triumphant. | 1.5 s |
| 5 | `finale/finale-thats-a-wrap.mp3` | That's a wrap. Great work. |  | Satisfied. | 2 s |
| 6 | `finale/finale-take-a-bow.mp3` | Take a bow. |  | Theatrical, warm. | 1.5 s |
| 7 | `finale/finale-every-box-ticked.mp3` | Fully charged. Every box ticked. |  | Proud, crisp. | 2 s |
| 8 | `finale/finale-coach-is-proud.mp3` | Your coach is proud. |  | Sincere, slower. | 1.5 s |
| 9 | `finale/finale-today-was-yours.mp3` | Today was yours. |  | Warm, stress "yours". | 1.5 s |
| 10 | `finale/finale-rest-up.mp3` | Rest up. You did it all. |  | Cool-down, slow, warm. | 2.5 s |
| 11 | `finale/finale-victory-lap.mp3` | Victory lap. Enjoy it. |  | Playful. | 1.5 s |
| 12 | `finale/finale-days-like-this.mp3` | Days like this change everything. |  | Sincere, slower. | 2 s |
| 13 | `finale/finale-perfect-run.mp3` | Everything done. Perfect run. |  | Proud. | 1.5 s |
| 14 | `finale/finale-memory-chip.mp3` | Saving this day to my memory chip. |  | Robot humour, fond. | 3 s |
| 15 | `finale/finale-rest-is-part.mp3` | Rest is part of the plan. |  | Calm coach wisdom. | 2.5 s |

### tap: the user taps Fitty

Default: energy 3, quick. Cheeky and friendly: this is where his humour lives.

| # | File | Line | Sig | Delivery | Max |
|---|---|---|---|---|---|
| 1 | `tap/tap-boop-accepted.mp3` | Boop accepted. | SIG | Deadpan robot, tiny smile. | 1 s |
| 2 | `tap/tap-sealed-mask-open-heart.mp3` | Sealed mask. Open heart. | SIG | Warm, a little dramatic. | 1.5 s |
| 3 | `tap/tap-hey-there.mp3` | Hey there! |  | Bright. | 1 s |
| 4 | `tap/tap-at-your-service.mp3` | Coach Fitty, at your service. |  | Mock formal. | 2 s |
| 5 | `tap/tap-that-tickles.mp3` | Hey, that tickles! |  | Surprised, giggly. | 1.5 s |
| 6 | `tap/tap-still-hyped.mp3` | Still here. Still hyped. |  | Upbeat. | 1.5 s |
| 7 | `tap/tap-coach-mode.mp3` | Mask on. Coach mode. |  | Cool, switching on. | 1.5 s |
| 8 | `tap/tap-poke-again.mp3` | Poke me again. I dare you. |  | Playful challenge. | 2.5 s |
| 9 | `tap/tap-whats-next.mp3` | What's next, boss? |  | Eager. | 1.5 s |
| 10 | `tap/tap-no-off-switch.mp3` | I don't have an off switch. |  | Cheeky robot humour. | 2.5 s |

### levelup: a new XP level was reached

Default: energy 5, quick. A power-up: punchy and bright, a touch robotic on the "upgrade" and "patch notes" lines.

| # | File | Line | Sig | Delivery | Max |
|---|---|---|---|---|---|
| 1 | `levelup/levelup-upgrade-installed.mp3` | Upgrade installed. | SIG | Robot announcement, satisfied. | 1 s |
| 2 | `levelup/levelup-lenses-brighter.mp3` | Level up. Lenses brighter. | SIG | Punchy, rising. | 1.5 s |
| 3 | `levelup/levelup-level-up.mp3` | Level up! |  | Full hype. | 1 s |
| 4 | `levelup/levelup-new-level.mp3` | New level unlocked. |  | Bright. | 1.5 s |
| 5 | `levelup/levelup-big-time.mp3` | You just grew. Big time. |  | Impressed. | 2 s |
| 6 | `levelup/levelup-next-one.mp3` | On to the next level. |  | Forward-looking. | 2 s |
| 7 | `levelup/levelup-upgraded.mp3` | Upgraded. Stronger version loaded. |  | Robot cool. | 2 s |
| 8 | `levelup/levelup-xp-paid-off.mp3` | That XP paid off. |  | Say "XP" as two letters; pleased. | 2 s |
| 9 | `levelup/levelup-rising-fast.mp3` | Rising fast. Keep climbing. |  | Encouraging. | 1.5 s |
| 10 | `levelup/levelup-same-drive.mp3` | Higher level. Same drive. |  | Cool, steady. | 1.5 s |
| 11 | `levelup/levelup-promotion.mp3` | Promotion! You leveled up. |  | Celebratory. | 1.5 s |
| 12 | `levelup/levelup-patch-notes.mp3` | Patch notes: you got better. |  | Dry robot humour. | 2 s |
| 13 | `levelup/levelup-new-heights.mp3` | New heights. Well climbed. |  | Proud. | 1.5 s |
| 14 | `levelup/levelup-tiny-wins.mp3` | Tiny wins built this level. |  | Sincere, stress "Tiny". | 2 s |
| 15 | `levelup/levelup-legend-in-progress.mp3` | Legend in progress. |  | Warm, a smile. | 1.5 s |

---

## Changing a line

1. Edit the line (and `maxSec` if it got longer, `signature` or `delivery` if needed) in
   `src/components/fitty/voice/voiceLines.ts`.
2. Edit the same row here. If the meaning changed, give it a new id and a new file name; never reuse an id
   that already has a clip.
3. Run `npm run proof:voicelines`.
