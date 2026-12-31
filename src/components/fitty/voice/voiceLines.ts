// Fitty's spoken lines, second script (owner, 2027-01-01: "extend the script to make it more human").
//
// The first bank (130 lines, 2026-12-17) said nearly everything as two clipped slogans ("Show up. Power up.").
// These are written the way a friend talks who was there: he reacts, then says one thing. Every line here has its
// recording (Google AI Studio, voice "Mako"); the first bank is in git before this commit, its clips are still on disk.
//
// - English only: these are voice clips, not UI text, so they are NOT wrapped in t().
// - text is read aloud exactly as written: no stage directions in it.
// - Every line is true whenever its moment fires: no day counts, levels, step totals, times of day, names or
//   gendered words (one clip plays for everyone). Never shaming, no body or weight talk, all ages.
// - 'chestwait' lines ask for the tap, so they only play while the chest is shut; 'chest' lines only once it is open.
// - Ids are stable kebab-case, prefixed with the moment, and never renamed once a clip exists (voiceClipPath).
// - maxSec is the length of the clip, rounded up: the player cuts there.
// - Script: docs/FITTY_VOICE_SCRIPT.md. Proof: npm run proof:voicelines.

export type VoiceMoment = 'streak' | 'workout' | 'meal' | 'steps' | 'comeback' | 'chestwait' | 'chest' | 'finale' | 'tap' | 'levelup';

export interface VoiceLine { id: string; text: string; maxSec: number }

export const VOICE_LINES: Record<VoiceMoment, VoiceLine[]> = {
  // The streak just went up by one day.
  streak: [
    { id: 'streak-hoping-you-would', text: 'You came back. I was hoping you would.', maxSec: 2.5 },
    { id: 'streak-like-this-habit', text: 'Another one! I really like this habit of yours.', maxSec: 3.5 },
    { id: 'streak-who-you-are-now', text: 'You know what? This is who you are now.', maxSec: 1.8 },
    { id: 'streak-so-proud', text: "Still going. I'm so proud of you.", maxSec: 2.5 },
    { id: 'streak-watching-the-door', text: 'I was watching the door. There you are.', maxSec: 2.1 },
    { id: 'streak-showed-up-anyway', text: "Some days are easy, some aren't. You showed up anyway.", maxSec: 3.4 },
    { id: 'streak-look-at-that-flame', text: 'Look at that flame. You did that.', maxSec: 2.6 },
  ],
  // A workout was just finished.
  workout: [
    { id: 'workout-cheering-whole-time', text: 'You actually did it. I was cheering the whole time.', maxSec: 3.9 },
    { id: 'workout-last-bit-tough', text: 'Okay, that last bit looked tough. You stayed with it.', maxSec: 3.0 },
    { id: 'workout-no-muscles', text: "I felt that one, and I don't even have muscles.", maxSec: 2.9 },
    { id: 'workout-could-have-skipped', text: "You could've skipped today. You didn't.", maxSec: 2.0 },
    { id: 'workout-really-good', text: 'Oh, that was good. That was really good.', maxSec: 2.5 },
    { id: 'workout-shake-it-out', text: 'Shake it out. How do you feel?', maxSec: 1.5 },
    { id: 'workout-look-at-you-now', text: 'Hey, remember not wanting to start? Look at you now.', maxSec: 3.0 },
    { id: 'workout-water-and-sit', text: 'Phew. Go get some water and sit down for a bit.', maxSec: 3.4 },
  ],
  // The day's calorie goal was reached.
  meal: [
    { id: 'meal-food-sorted', text: "That's your food sorted for today. Nice going.", maxSec: 2.5 },
    { id: 'meal-keeping-me-posted', text: 'All logged. Thanks for keeping me posted.', maxSec: 2.3 },
    { id: 'meal-holding-a-fork', text: "You reached it. I'd high five you if you weren't holding a fork.", maxSec: 3.5 },
    { id: 'meal-help-you-better', text: 'Lovely. Now I know how to help you better.', maxSec: 2.1 },
    { id: 'meal-tell-me-it-was-good', text: "I still can't taste any of it. Tell me it was good.", maxSec: 2.9 },
    { id: 'meal-right-where-you-wanted', text: 'There we go, right where you wanted to be.', maxSec: 2.1 },
    { id: 'meal-looked-after-yourself', text: "You've looked after yourself today. I noticed.", maxSec: 2.3 },
  ],
  // The step goal was reached.
  steps: [
    { id: 'steps-feet-up', text: 'You walked all that? Go put your feet up.', maxSec: 3.3 },
    { id: 'steps-shoes-begging', text: "That's your goal. Your shoes are begging for a break.", maxSec: 3.1 },
    { id: 'steps-trip-to-the-fridge', text: 'Every little trip counted. Even the one to the fridge.', maxSec: 2.7 },
    { id: 'steps-knew-youd-get-there', text: "Ha! I knew you'd get there.", maxSec: 1.9 },
    { id: 'steps-ride-along', text: "That's a lot of walking. I got to ride along, so thanks.", maxSec: 3.2 },
    { id: 'steps-did-you-notice', text: "You're there! Did you even notice?", maxSec: 1.9 },
  ],
  // Back after days away.
  comeback: [
    { id: 'comeback-missed-you', text: 'Hey, you! I missed you.', maxSec: 2.1 },
    { id: 'comeback-hard-part-done', text: "You're back. That's the hard part done.", maxSec: 2.4 },
    { id: 'comeback-start-here', text: "No catching up to do. Let's just start here.", maxSec: 2.6 },
    { id: 'comeback-life-gets-busy', text: "Life gets busy. I'm glad you're here.", maxSec: 2.2 },
    { id: 'comeback-take-it-slow', text: "Come on in. We'll take it slow.", maxSec: 1.6 },
    { id: 'comeback-spot-warm', text: 'I kept your spot warm.', maxSec: 1.3 },
  ],
  // A chest stands there, still shut: he asks for the tap.
  chestwait: [
    { id: 'chestwait-go-on-open-it', text: "Ooh, this one's yours. Go on, open it.", maxSec: 2.9 },
    { id: 'chestwait-let-me-look', text: 'Wait, wait, let me look too!', maxSec: 1.4 },
    { id: 'chestwait-got-mitts', text: "Go on, give it a tap. I can't, I've got mitts.", maxSec: 2.9 },
    { id: 'chestwait-want-to-know', text: "I really want to know what's in there.", maxSec: 1.9 },
  ],
  // The chest is open.
  chest: [
    { id: 'chest-nice-one', text: "Oh, that's a nice one!", maxSec: 2.0 },
    { id: 'chest-ooh-shiny', text: "Ooh, shiny! That's all yours.", maxSec: 2.5 },
    { id: 'chest-knew-it', text: 'I knew it was a good one!', maxSec: 1.4 },
    { id: 'chest-keep-it-safe', text: 'Look at that. Keep it somewhere safe.', maxSec: 1.9 },
    { id: 'chest-your-name-on-it', text: 'That one had your name on it.', maxSec: 1.5 },
  ],
  // Every mission of the day is done.
  finale: [
    { id: 'finale-every-single-thing', text: 'You did everything today. Every single thing!', maxSec: 4.2 },
    { id: 'finale-whole-list', text: "That's the whole list. I don't know what to say. Well done!", maxSec: 3.8 },
    { id: 'finale-go-rest', text: "What a day you've had. Go rest, I mean it.", maxSec: 3.5 },
    { id: 'finale-talking-about-this', text: "I'm going to be talking about this one for a while.", maxSec: 1.8 },
    { id: 'finale-feels-good', text: "Everything's done. Doesn't that feel good?", maxSec: 2.7 },
  ],
  // Someone taps Fitty.
  tap: [
    { id: 'tap-tickles', text: 'Hey! That tickles.', maxSec: 1.6 },
    { id: 'tap-thinking-about-you', text: 'Hi. I was just thinking about you.', maxSec: 1.5 },
    { id: 'tap-listening', text: "Yes? I'm listening.", maxSec: 1.0 },
    { id: 'tap-my-turn', text: 'Boop. Okay, my turn.', maxSec: 1.5 },
    { id: 'tap-favourite-spot', text: 'You found my favourite spot.', maxSec: 1.4 },
    { id: 'tap-do-that-again', text: 'Ha! Do that again.', maxSec: 1.5 },
  ],
  // A new level.
  levelup: [
    { id: 'levelup-you-just-went-up', text: 'Oh! You just went up a level!', maxSec: 2.5 },
    { id: 'levelup-saw-the-work', text: 'New level! I saw all the work that went into that.', maxSec: 2.8 },
    { id: 'levelup-there-for-all-of-it', text: "Look how far you've come. I was there for all of it.", maxSec: 2.7 },
    { id: 'levelup-getting-good', text: "You're getting good at this, you know.", maxSec: 1.4 },
  ],
};

export const voiceClipPath = (moment: VoiceMoment, id: string) => `/sounds/voice/${moment}/${id}.mp3`;
