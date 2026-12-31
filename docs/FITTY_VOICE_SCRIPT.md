# Fitty voice: personality guide and voice script

The bank lives in `src/components/fitty/voice/voiceLines.ts`: the source of truth for every id, line,
signature mark, delivery note and maximum length. This doc is the script the voice is made from.
`npm run proof:voicelines` checks that this doc and the bank list the same 58 lines.

Status (2027-01-01): all lines recorded and in the app on the branch. The owner has not heard them yet; the first
script and its clips are kept in git.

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

**How he talks (second script, owner 2027-01-01: "more human")**
- Like a friend who was there. He reacts first ("Phew.", "Oh, that was good."), then says one thing.
- He asks, he teases, he admits things ("I still can't taste any of it. Tell me it was good."). The joke is on him.
- No slogans and no matching beats: the first script ("Show up. Power up.") sounded like a poster.
- Talks to "you". No names, no "bro" or "girl": one clip plays for everyone.
- Never states a number (days, levels, steps). One clip plays at every count, so a number would be wrong.
- While a chest is shut he asks for the tap (`chestwait`); he only talks about what is inside once it is open.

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
- Generate the "Line" text exactly as written. 
- Two to four seconds is enough. Pauses inside a line are kept to 0.42 s.
- Same loudness for every clip (normalise to about -16 LUFS), so no clip is louder than another.

**Files**
- Format: mp3, mono, 44.1 kHz, 128 kbps or better. Trim silence at both ends (leave about 0.05 s).
- Save each line under the exact name in the "File" column, inside `public/sounds/voice/`, so the full
  path is `public/sounds/voice/<moment>/<id>.mp3`. The player builds that path from the id, so a
  different name means the line will not play.
- The folders are: `streak`, `workout`, `meal`, `steps`, `comeback`, `chestwait`, `chest`, `finale`, `tap`, `levelup`.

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

Voice: Google AI Studio text to speech, "Mako". Style given to it: "A warm, playful friend talking to one person they are
proud of. Relaxed and natural, small breaths, a smile in the voice, never an announcer."

### streak: The streak just went up by one day.

| File | Line | Clip |
|---|---|---|
| `streak/streak-hoping-you-would.mp3` | You came back. I was hoping you would. | 2.4 s |
| `streak/streak-like-this-habit.mp3` | Another one! I really like this habit of yours. | 3.4 s |
| `streak/streak-who-you-are-now.mp3` | You know what? This is who you are now. | 1.7 s |
| `streak/streak-so-proud.mp3` | Still going. I'm so proud of you. | 2.4 s |
| `streak/streak-watching-the-door.mp3` | I was watching the door. There you are. | 2.0 s |
| `streak/streak-showed-up-anyway.mp3` | Some days are easy, some aren't. You showed up anyway. | 3.3 s |
| `streak/streak-look-at-that-flame.mp3` | Look at that flame. You did that. | 2.5 s |

### workout: A workout was just finished.

| File | Line | Clip |
|---|---|---|
| `workout/workout-cheering-whole-time.mp3` | You actually did it. I was cheering the whole time. | 3.8 s |
| `workout/workout-last-bit-tough.mp3` | Okay, that last bit looked tough. You stayed with it. | 3.0 s |
| `workout/workout-no-muscles.mp3` | I felt that one, and I don't even have muscles. | 2.8 s |
| `workout/workout-could-have-skipped.mp3` | You could've skipped today. You didn't. | 1.9 s |
| `workout/workout-really-good.mp3` | Oh, that was good. That was really good. | 2.4 s |
| `workout/workout-shake-it-out.mp3` | Shake it out. How do you feel? | 1.4 s |
| `workout/workout-look-at-you-now.mp3` | Hey, remember not wanting to start? Look at you now. | 2.9 s |
| `workout/workout-water-and-sit.mp3` | Phew. Go get some water and sit down for a bit. | 3.3 s |

### meal: The day's calorie goal was reached.

| File | Line | Clip |
|---|---|---|
| `meal/meal-food-sorted.mp3` | That's your food sorted for today. Nice going. | 2.4 s |
| `meal/meal-keeping-me-posted.mp3` | All logged. Thanks for keeping me posted. | 2.2 s |
| `meal/meal-holding-a-fork.mp3` | You reached it. I'd high five you if you weren't holding a fork. | 3.4 s |
| `meal/meal-help-you-better.mp3` | Lovely. Now I know how to help you better. | 2.0 s |
| `meal/meal-tell-me-it-was-good.mp3` | I still can't taste any of it. Tell me it was good. | 2.8 s |
| `meal/meal-right-where-you-wanted.mp3` | There we go, right where you wanted to be. | 2.0 s |
| `meal/meal-looked-after-yourself.mp3` | You've looked after yourself today. I noticed. | 2.2 s |

### steps: The step goal was reached.

| File | Line | Clip |
|---|---|---|
| `steps/steps-feet-up.mp3` | You walked all that? Go put your feet up. | 3.2 s |
| `steps/steps-shoes-begging.mp3` | That's your goal. Your shoes are begging for a break. | 3.0 s |
| `steps/steps-trip-to-the-fridge.mp3` | Every little trip counted. Even the one to the fridge. | 2.6 s |
| `steps/steps-knew-youd-get-there.mp3` | Ha! I knew you'd get there. | 1.8 s |
| `steps/steps-ride-along.mp3` | That's a lot of walking. I got to ride along, so thanks. | 3.1 s |
| `steps/steps-did-you-notice.mp3` | You're there! Did you even notice? | 1.8 s |

### comeback: Back after days away.

| File | Line | Clip |
|---|---|---|
| `comeback/comeback-missed-you.mp3` | Hey, you! I missed you. | 2.0 s |
| `comeback/comeback-hard-part-done.mp3` | You're back. That's the hard part done. | 2.3 s |
| `comeback/comeback-start-here.mp3` | No catching up to do. Let's just start here. | 2.5 s |
| `comeback/comeback-life-gets-busy.mp3` | Life gets busy. I'm glad you're here. | 2.1 s |
| `comeback/comeback-take-it-slow.mp3` | Come on in. We'll take it slow. | 1.5 s |
| `comeback/comeback-spot-warm.mp3` | I kept your spot warm. | 1.2 s |

### chestwait: A chest stands there, still shut: he asks for the tap.

| File | Line | Clip |
|---|---|---|
| `chestwait/chestwait-go-on-open-it.mp3` | Ooh, this one's yours. Go on, open it. | 2.8 s |
| `chestwait/chestwait-let-me-look.mp3` | Wait, wait, let me look too! | 1.3 s |
| `chestwait/chestwait-got-mitts.mp3` | Go on, give it a tap. I can't, I've got mitts. | 2.8 s |
| `chestwait/chestwait-want-to-know.mp3` | I really want to know what's in there. | 1.8 s |

### chest: The chest is open.

| File | Line | Clip |
|---|---|---|
| `chest/chest-nice-one.mp3` | Oh, that's a nice one! | 1.9 s |
| `chest/chest-ooh-shiny.mp3` | Ooh, shiny! That's all yours. | 2.4 s |
| `chest/chest-knew-it.mp3` | I knew it was a good one! | 1.3 s |
| `chest/chest-keep-it-safe.mp3` | Look at that. Keep it somewhere safe. | 1.8 s |
| `chest/chest-your-name-on-it.mp3` | That one had your name on it. | 1.4 s |

### finale: Every mission of the day is done.

| File | Line | Clip |
|---|---|---|
| `finale/finale-every-single-thing.mp3` | You did everything today. Every single thing! | 4.1 s |
| `finale/finale-whole-list.mp3` | That's the whole list. I don't know what to say. Well done! | 3.7 s |
| `finale/finale-go-rest.mp3` | What a day you've had. Go rest, I mean it. | 3.4 s |
| `finale/finale-talking-about-this.mp3` | I'm going to be talking about this one for a while. | 1.7 s |
| `finale/finale-feels-good.mp3` | Everything's done. Doesn't that feel good? | 2.6 s |

### tap: Someone taps Fitty.

| File | Line | Clip |
|---|---|---|
| `tap/tap-tickles.mp3` | Hey! That tickles. | 1.5 s |
| `tap/tap-thinking-about-you.mp3` | Hi. I was just thinking about you. | 1.4 s |
| `tap/tap-listening.mp3` | Yes? I'm listening. | 0.9 s |
| `tap/tap-my-turn.mp3` | Boop. Okay, my turn. | 1.4 s |
| `tap/tap-favourite-spot.mp3` | You found my favourite spot. | 1.3 s |
| `tap/tap-do-that-again.mp3` | Ha! Do that again. | 1.4 s |

### levelup: A new level.

| File | Line | Clip |
|---|---|---|
| `levelup/levelup-you-just-went-up.mp3` | Oh! You just went up a level! | 2.5 s |
| `levelup/levelup-saw-the-work.mp3` | New level! I saw all the work that went into that. | 2.7 s |
| `levelup/levelup-there-for-all-of-it.mp3` | Look how far you've come. I was there for all of it. | 2.6 s |
| `levelup/levelup-getting-good.mp3` | You're getting good at this, you know. | 1.3 s |

