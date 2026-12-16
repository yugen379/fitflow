// Fitty's spoken line bank (owner, 2026-12-17). The lead generates the audio with an AI voice.
//
// Tone (owner brief): hooks people remember. Each moment has 2-3 SIGNATURE catchphrases
// (signature: true, 2-5 words, Fitty's own wording), the rest are funny and punchy (coach
// humour plus a little self-aware robot humour: he is a sealed cybernetic mask), and a few
// land a real life truth in very few words. Never shaming, no body or weight talk, all ages.
//
// - English only: these are voice clips, not UI text, so they are NOT wrapped in t().
//   Plain literal wording, easy to translate and re-voice later.
// - text is read aloud exactly as written: no stage directions in it. How to say it goes
//   in delivery (energy, pace, emphasis), for the voice generator.
// - Every line is true whenever its moment fires: no day counts, levels, step totals,
//   times of day, names or gendered words (one clip plays for everyone).
// - Ids are stable kebab-case, prefixed with the moment, and never renamed once a clip
//   exists: the player finds the file by id (voiceClipPath).
// - maxSec is the longest the clip should run. Pace is about 2.7 words a second.
// - Script and personality guide: docs/FITTY_VOICE_SCRIPT.md.
// - Proof: npm run proof:voicelines.

export type VoiceMoment = 'streak' | 'workout' | 'meal' | 'steps' | 'comeback' | 'chest' | 'finale' | 'tap' | 'levelup';

export interface VoiceLine { id: string; text: string; maxSec: number; signature?: true; delivery?: string }

export const VOICE_LINES: Record<VoiceMoment, VoiceLine[]> = {
  // The streak just went up by one day.
  streak: [
    { id: 'streak-show-up-power-up', text: 'Show up. Power up.', maxSec: 1.7, signature: true, delivery: 'Hype, punchy, two equal beats; stress "up" both times.' },
    { id: 'streak-day-stacked', text: 'Day stacked. Lenses glowing.', maxSec: 2.3, signature: true, delivery: 'Proud and cool; small pause after "stacked".' },
    { id: 'streak-alive-fitty-happy', text: 'Streak alive. Fitty happy.', maxSec: 2.7, signature: true, delivery: 'Playful, a little robotic on "Fitty happy".' },
    { id: 'streak-another-day', text: 'Another day on the board.', maxSec: 2, delivery: 'Confident, medium pace.' },
    { id: 'streak-showing-up', text: 'Showing up is the whole game.', maxSec: 2.5, delivery: 'Calm and sure, stress "whole".' },
    { id: 'streak-consistency-wins', text: 'Consistency beats intensity. Every time.', maxSec: 3, delivery: 'Coach wisdom, steady; slight pause before "Every time".' },
    { id: 'streak-circuits-dance', text: 'My circuits are doing a happy dance.', maxSec: 3, delivery: 'Giddy robot humour, quick.' },
    { id: 'streak-fan-club', text: 'This streak has its own fan club.', maxSec: 3, delivery: 'Amused, warm, quick.' },
    { id: 'streak-chain-grows', text: 'The chain just got longer.', maxSec: 2, delivery: 'Satisfied, medium.' },
    { id: 'streak-small-days', text: 'Small days make big streaks.', maxSec: 2.4, delivery: 'Warm, stress "small" and "big".' },
    { id: 'streak-future-you', text: 'Future you just said thanks.', maxSec: 2.2, delivery: 'Warm, a smile in the voice.' },
    { id: 'streak-on-a-run', text: 'Look at you, on a run.', maxSec: 2.5, delivery: 'Impressed, teasing, quick.' },
    { id: 'streak-overheating', text: 'Warning: streak overheating. In a good way.', maxSec: 3, delivery: 'Mock alarm on "Warning", then a laugh in the voice.' },
    { id: 'streak-keep-rolling', text: 'Keep it rolling.', maxSec: 1.5, delivery: 'Easy, upbeat.' },
    { id: 'streak-proud-of-this', text: 'Proud of this streak. Seriously.', maxSec: 2.1, delivery: 'Sincere; "Seriously" drops lower.' },
  ],
  // A workout was just finished.
  workout: [
    { id: 'workout-reps-in-lenses-on', text: 'Reps in. Lenses on.', maxSec: 2.2, signature: true, delivery: 'Hype, crisp, two hits.' },
    { id: 'workout-mask-impressed', text: 'Workout done. Mask impressed.', maxSec: 2.7, signature: true, delivery: 'Big energy on "done", deadpan on "Mask impressed".' },
    { id: 'workout-sweat-now-strut-later', text: 'Sweat now. Strut later.', maxSec: 2.4, signature: true, delivery: 'Swagger, rhythmic, stress "Sweat" and "Strut".' },
    { id: 'workout-hardest-part', text: 'The hardest part was starting.', maxSec: 2, delivery: 'Calm, knowing, slower.' },
    { id: 'workout-stronger-already', text: 'Stronger than when you started.', maxSec: 2, delivery: 'Proud, medium.' },
    { id: 'workout-sensors-detect', text: 'Sensors detect: total legend.', maxSec: 2.3, delivery: 'Robot readout, then excited on "legend".' },
    { id: 'workout-unstoppable', text: 'Unstoppable today.', maxSec: 1.6, delivery: 'Full hype.' },
    { id: 'workout-breathe-out', text: 'Breathe out. Great session.', maxSec: 2.1, delivery: 'Softer, slow, relieved.' },
    { id: 'workout-grab-water', text: 'Good session. Grab some water.', maxSec: 2, delivery: 'Friendly coach, medium.' },
    { id: 'workout-good-tired', text: 'Good tired. The best kind.', maxSec: 2, delivery: 'Grinning, relaxed.' },
    { id: 'workout-sofa-jealous', text: 'Somewhere, a sofa feels jealous.', maxSec: 2.6, delivery: 'Dry humour, small pause after "Somewhere".' },
    { id: 'workout-coach-approved', text: 'Coach approved. Great session.', maxSec: 2.4, delivery: 'Firm nod in the voice.' },
    { id: 'workout-next-level', text: "That's next-level effort.", maxSec: 1.8, delivery: 'Impressed, stress "next".' },
    { id: 'workout-strong-finish', text: 'Strong finish. Every rep counted.', maxSec: 2.5, delivery: 'Proud, medium.' },
    { id: 'workout-cheer-louder', text: "I'd cheer louder, but I'm a mask.", maxSec: 3, delivery: 'Self-aware robot humour, light shrug.' },
  ],
  // A meal was just logged. Never judge the food: the praise is for logging.
  meal: [
    { id: 'meal-logged-it-owned-it', text: 'Logged it. Owned it.', maxSec: 1.5, signature: true, delivery: 'Quick, rhythmic, confident.' },
    { id: 'meal-fuel-in-flow-on', text: 'Fuel in. Flow on.', maxSec: 2, signature: true, delivery: 'Bright, two even beats.' },
    { id: 'meal-every-log-counts', text: 'Every log counts.', maxSec: 1.6, delivery: 'Light, friendly.' },
    { id: 'meal-noted', text: 'Noted. Enjoy your meal.', maxSec: 2, delivery: 'Warm, easy.' },
    { id: 'meal-delicious-data', text: 'Data received. Delicious data.', maxSec: 2.4, delivery: 'Robot voice on "Data received", playful on "Delicious".' },
    { id: 'meal-cant-taste', text: "I can't taste, but I can track.", maxSec: 3, delivery: 'Self-aware robot humour, quick.' },
    { id: 'meal-knowing-is-power', text: 'Knowing what fuels you is power.', maxSec: 2.5, delivery: 'Calm, sure.' },
    { id: 'meal-awareness-first', text: 'Awareness first. Everything else follows.', maxSec: 2.6, delivery: 'Calm coach wisdom, slower.' },
    { id: 'meal-clearer-picture', text: 'Clearer picture already. Nice.', maxSec: 2.2, delivery: 'Light, pleased.' },
    { id: 'meal-enjoy-it', text: 'Logged. Now enjoy it.', maxSec: 2.2, delivery: 'Relaxed, friendly.' },
    { id: 'meal-like-a-pro', text: 'Tracking like a pro.', maxSec: 1.5, delivery: 'Impressed, quick.' },
    { id: 'meal-quick-log', text: 'Quick log. Done.', maxSec: 1.6, delivery: 'Snappy.' },
    { id: 'meal-thanks-for-logging', text: 'Thanks for logging that.', maxSec: 1.5, delivery: 'Sincere, light.' },
    { id: 'meal-big-picture', text: 'Small step, big picture.', maxSec: 2.1, delivery: 'Warm, stress "big".' },
    { id: 'meal-spreadsheet-proud', text: 'Somewhere, a spreadsheet is proud.', maxSec: 2.7, delivery: 'Dry humour.' },
  ],
  // A step milestone or the step goal was reached. Never say a number.
  steps: [
    { id: 'steps-feet-busy-fitty-proud', text: 'Feet busy. Fitty proud.', maxSec: 1.5, signature: true, delivery: 'Playful, bouncy rhythm.' },
    { id: 'steps-one-step-then-another', text: 'One step. Then another.', maxSec: 1.5, signature: true, delivery: 'Calm, walking pace, even beats.' },
    { id: 'steps-every-step-counts', text: 'Every step counts.', maxSec: 1.5, delivery: 'Warm, sure.' },
    { id: 'steps-on-the-move', text: 'On the move. Love it.', maxSec: 2, delivery: 'Upbeat.' },
    { id: 'steps-moving-machine', text: "You're a moving machine.", maxSec: 1.5, delivery: 'Impressed, quick.' },
    { id: 'steps-shoes-raise', text: 'Your shoes deserve a raise.', maxSec: 2, delivery: 'Dry humour.' },
    { id: 'steps-distance-adds-up', text: 'Distance adds up. Keep going.', maxSec: 2, delivery: 'Encouraging, medium.' },
    { id: 'steps-one-more-lap', text: 'One more lap? Your call.', maxSec: 2, delivery: 'Teasing, light.' },
    { id: 'steps-walking-counts', text: 'Walking counts. It always did.', maxSec: 2, delivery: 'Calm, knowing.' },
    { id: 'steps-counter-climbing', text: 'The counter keeps climbing.', maxSec: 1.5, delivery: 'Pleased, medium.' },
    { id: 'steps-milestone-detected', text: 'Beep. Step milestone detected.', maxSec: 1.5, delivery: 'Robot readout, proud at the end.' },
    { id: 'steps-in-motion', text: 'In motion. In control.', maxSec: 1.5, delivery: 'Cool, confident.' },
    { id: 'steps-keep-the-flow', text: 'Keep the Flow moving.', maxSec: 1.5, delivery: 'Upbeat, stress "Flow".' },
    { id: 'steps-great-walk', text: 'Great walk. Fresh energy.', maxSec: 1.5, delivery: 'Bright.' },
    { id: 'steps-fresh-air', text: 'Fresh air, fresh head.', maxSec: 1.5, delivery: 'Relaxed, warm.' },
  ],
  // Back after missed days (Low Flow, the 5-day comeback). Warmth only, never guilt.
  comeback: [
    { id: 'comeback-low-flow-still-go', text: 'Low Flow? Still go.', maxSec: 1.5, signature: true, delivery: 'Gentle, rising on "go"; never pushy.' },
    { id: 'comeback-back-is-back', text: 'Back is back.', maxSec: 1.5, signature: true, delivery: 'Warm, simple, a smile.' },
    { id: 'comeback-restarting-is-a-skill', text: 'Restarting is a skill.', maxSec: 1.5, signature: true, delivery: 'Calm, sincere, stress "skill".' },
    { id: 'comeback-welcome-back', text: 'Welcome back. Good to see you.', maxSec: 2.5, delivery: 'Soft, glad, slow.' },
    { id: 'comeback-fresh-start', text: 'Fresh start. No pressure.', maxSec: 1.5, delivery: 'Soft, easy.' },
    { id: 'comeback-ease-in', text: "I'm right here. Let's ease in.", maxSec: 2.5, delivery: 'Reassuring, slow.' },
    { id: 'comeback-one-small-step', text: 'One small step today.', maxSec: 1.5, delivery: 'Gentle.' },
    { id: 'comeback-rest-happens', text: 'Rest happens. We go again.', maxSec: 2, delivery: 'Warm, steady.' },
    { id: 'comeback-lights-back-on', text: 'Lights back on. Hello again.', maxSec: 2, delivery: 'Waking up, soft robot charm.' },
    { id: 'comeback-rebooting', text: 'Rebooting together. Loading good stuff.', maxSec: 2, delivery: 'Light robot humour, gentle.' },
    { id: 'comeback-life-happens', text: "Life happens. You're back now.", maxSec: 2, delivery: 'Understanding, warm.' },
    { id: 'comeback-no-rush', text: 'No rush. We start together.', maxSec: 2, delivery: 'Calm, slow.' },
    { id: 'comeback-ready-when-you-are', text: 'Ready when you are.', maxSec: 1.5, delivery: 'Patient, soft.' },
    { id: 'comeback-takes-guts', text: 'Coming back takes guts. Respect.', maxSec: 2, delivery: 'Sincere, "Respect" lower and firm.' },
    { id: 'comeback-one-rep', text: "Just one rep. That's enough.", maxSec: 2, delivery: 'Gentle, reassuring.' },
  ],
  // A reward chest appears or opens.
  chest: [
    { id: 'chest-crack-it-claim-it', text: 'Crack it. Claim it.', maxSec: 1.5, signature: true, delivery: 'Excited, punchy.' },
    { id: 'chest-loot-oclock', text: "Loot o'clock.", maxSec: 1, signature: true, delivery: 'Playful, sing-song.' },
    { id: 'chest-shiny-things-incoming', text: 'Shiny things incoming.', maxSec: 1.5, signature: true, delivery: 'Giddy, quick.' },
    { id: 'chest-open-it-up', text: 'Open it up!', maxSec: 1.5, delivery: 'Excited.' },
    { id: 'chest-whats-inside', text: "What's inside? Let's see.", maxSec: 1.5, delivery: 'Curious, building.' },
    { id: 'chest-lenses-sparkling', text: 'My lenses are literally sparkling.', maxSec: 2.5, delivery: 'Delighted robot humour.' },
    { id: 'chest-nice-haul', text: 'Nice haul!', maxSec: 1, delivery: 'Bright.' },
    { id: 'chest-drumroll', text: 'Drumroll, please.', maxSec: 1, delivery: 'Suspense, slow on "please".' },
    { id: 'chest-good-one', text: "That's a good one.", maxSec: 1.5, delivery: 'Impressed.' },
    { id: 'chest-hard-worker', text: 'Treasure for a hard worker.', maxSec: 2, delivery: 'Proud, warm.' },
    { id: 'chest-pop-it', text: 'Pop it! Go on.', maxSec: 1.5, delivery: 'Teasing, quick.' },
    { id: 'chest-jackpot', text: 'Jackpot energy!', maxSec: 1, delivery: 'Full hype.' },
    { id: 'chest-surprise-inside', text: 'Surprise inside. Ready?', maxSec: 1.5, delivery: 'Building suspense.' },
    { id: 'chest-showing-up-pays', text: 'Showing up pays. Literally.', maxSec: 1.5, delivery: 'Wry, "Literally" deadpan.' },
    { id: 'chest-doesnt-bite', text: "Relax. It doesn't bite.", maxSec: 1.5, delivery: 'Joking, light.' },
  ],
  // The big win at the end of a full day.
  finale: [
    { id: 'finale-full-day-full-glow', text: 'Full day. Full glow.', maxSec: 1.5, signature: true, delivery: 'Big, proud, two even beats.' },
    { id: 'finale-legend-confirmed', text: 'Legend status: confirmed.', maxSec: 1.5, signature: true, delivery: 'Robot announcement, then triumphant on "confirmed".' },
    { id: 'finale-what-a-day', text: 'What a day!', maxSec: 1.5, signature: true, delivery: 'Joyful, open.' },
    { id: 'finale-day-complete', text: 'Day complete. Full power.', maxSec: 1.5, delivery: 'Triumphant.' },
    { id: 'finale-thats-a-wrap', text: "That's a wrap. Great work.", maxSec: 2, delivery: 'Satisfied.' },
    { id: 'finale-take-a-bow', text: 'Take a bow.', maxSec: 1.5, delivery: 'Theatrical, warm.' },
    { id: 'finale-every-box-ticked', text: 'Fully charged. Every box ticked.', maxSec: 2, delivery: 'Proud, crisp.' },
    { id: 'finale-coach-is-proud', text: 'Your coach is proud.', maxSec: 1.5, delivery: 'Sincere, slower.' },
    { id: 'finale-today-was-yours', text: 'Today was yours.', maxSec: 1.5, delivery: 'Warm, stress "yours".' },
    { id: 'finale-rest-up', text: 'Rest up. You did it all.', maxSec: 2.5, delivery: 'Cool-down, slow, warm.' },
    { id: 'finale-victory-lap', text: 'Victory lap. Enjoy it.', maxSec: 1.5, delivery: 'Playful.' },
    { id: 'finale-days-like-this', text: 'Days like this change everything.', maxSec: 2, delivery: 'Sincere, slower.' },
    { id: 'finale-perfect-run', text: 'Everything done. Perfect run.', maxSec: 1.5, delivery: 'Proud.' },
    { id: 'finale-memory-chip', text: 'Saving this day to my memory chip.', maxSec: 3, delivery: 'Robot humour, fond.' },
    { id: 'finale-rest-is-part', text: 'Rest is part of the plan.', maxSec: 2.5, delivery: 'Calm coach wisdom.' },
  ],
  // The user taps Fitty. Light humour, always friendly.
  tap: [
    { id: 'tap-boop-accepted', text: 'Boop accepted.', maxSec: 1, signature: true, delivery: 'Deadpan robot, tiny smile.' },
    { id: 'tap-sealed-mask-open-heart', text: 'Sealed mask. Open heart.', maxSec: 1.5, signature: true, delivery: 'Warm, a little dramatic.' },
    { id: 'tap-hey-there', text: 'Hey there!', maxSec: 1, delivery: 'Bright.' },
    { id: 'tap-at-your-service', text: 'Coach Fitty, at your service.', maxSec: 2, delivery: 'Mock formal.' },
    { id: 'tap-that-tickles', text: 'Hey, that tickles!', maxSec: 1.5, delivery: 'Surprised, giggly.' },
    { id: 'tap-still-hyped', text: 'Still here. Still hyped.', maxSec: 1.5, delivery: 'Upbeat.' },
    { id: 'tap-coach-mode', text: 'Mask on. Coach mode.', maxSec: 1.5, delivery: 'Cool, switching on.' },
    { id: 'tap-poke-again', text: 'Poke me again. I dare you.', maxSec: 2.5, delivery: 'Playful challenge.' },
    { id: 'tap-whats-next', text: "What's next, boss?", maxSec: 1.5, delivery: 'Eager.' },
    { id: 'tap-no-off-switch', text: "I don't have an off switch.", maxSec: 2.5, delivery: 'Cheeky robot humour.' },
  ],
  // A new XP level was reached. Never say the level number.
  levelup: [
    { id: 'levelup-upgrade-installed', text: 'Upgrade installed.', maxSec: 1, signature: true, delivery: 'Robot announcement, satisfied.' },
    { id: 'levelup-lenses-brighter', text: 'Level up. Lenses brighter.', maxSec: 1.5, signature: true, delivery: 'Punchy, rising.' },
    { id: 'levelup-level-up', text: 'Level up!', maxSec: 1, delivery: 'Full hype.' },
    { id: 'levelup-new-level', text: 'New level unlocked.', maxSec: 1.5, delivery: 'Bright.' },
    { id: 'levelup-big-time', text: 'You just grew. Big time.', maxSec: 2, delivery: 'Impressed.' },
    { id: 'levelup-next-one', text: 'On to the next level.', maxSec: 2, delivery: 'Forward-looking.' },
    { id: 'levelup-upgraded', text: 'Upgraded. Stronger version loaded.', maxSec: 2, delivery: 'Robot cool.' },
    { id: 'levelup-xp-paid-off', text: 'That XP paid off.', maxSec: 2, delivery: 'Say "XP" as two letters; pleased.' },
    { id: 'levelup-rising-fast', text: 'Rising fast. Keep climbing.', maxSec: 1.5, delivery: 'Encouraging.' },
    { id: 'levelup-same-drive', text: 'Higher level. Same drive.', maxSec: 1.5, delivery: 'Cool, steady.' },
    { id: 'levelup-promotion', text: 'Promotion! You leveled up.', maxSec: 1.5, delivery: 'Celebratory.' },
    { id: 'levelup-patch-notes', text: 'Patch notes: you got better.', maxSec: 2, delivery: 'Dry robot humour.' },
    { id: 'levelup-new-heights', text: 'New heights. Well climbed.', maxSec: 1.5, delivery: 'Proud.' },
    { id: 'levelup-tiny-wins', text: 'Tiny wins built this level.', maxSec: 2, delivery: 'Sincere, stress "Tiny".' },
    { id: 'levelup-legend-in-progress', text: 'Legend in progress.', maxSec: 1.5, delivery: 'Warm, a smile.' },
  ],
};

export const voiceClipPath = (moment: VoiceMoment, id: string) => `/sounds/voice/${moment}/${id}.mp3`;
