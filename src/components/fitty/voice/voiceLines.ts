// STUB (step3-B, 2026-12-17): the shape of Fitty's voice line bank, two lines per moment, so the
// player (voicePlayer.ts) builds and its proof runs. The full bank written in parallel replaces
// this file at merge; keep the exported names and shapes.
// The owner records each line as public/sounds/voice/<moment>/<id>.mp3; until a file exists the
// player skips that line (and plays the old goodjob / champ clip when a moment has none).

export type VoiceMoment = 'streak' | 'workout' | 'meal' | 'steps' | 'comeback' | 'chest' | 'finale' | 'tap' | 'levelup';

export interface VoiceLine { id: string; text: string; maxSec: number }

export const VOICE_LINES: Record<VoiceMoment, VoiceLine[]> = {
  streak: [{ id: 'streak-01', text: 'Streak locked in!', maxSec: 2 }, { id: 'streak-02', text: 'Another day, still burning!', maxSec: 2.5 }],
  workout: [{ id: 'workout-01', text: 'Good job, buddy!', maxSec: 2 }, { id: 'workout-02', text: 'That workout? Done!', maxSec: 2 }],
  meal: [{ id: 'meal-01', text: 'Fuel logged!', maxSec: 1.5 }, { id: 'meal-02', text: 'Nice plate!', maxSec: 1.5 }],
  steps: [{ id: 'steps-01', text: 'Keep moving!', maxSec: 1.5 }, { id: 'steps-02', text: 'Step goal smashed!', maxSec: 2 }],
  comeback: [{ id: 'comeback-01', text: 'You came back!', maxSec: 2 }, { id: 'comeback-02', text: 'Missed you, champ!', maxSec: 2 }],
  chest: [{ id: 'chest-01', text: 'Ooh, what is inside?', maxSec: 2 }, { id: 'chest-02', text: 'Loot time!', maxSec: 1.5 }],
  finale: [{ id: 'finale-01', text: 'What a day, champ!', maxSec: 2.5 }, { id: 'finale-02', text: 'Perfect finish!', maxSec: 2 }],
  tap: [{ id: 'tap-01', text: 'Hey!', maxSec: 1 }, { id: 'tap-02', text: 'Hehe!', maxSec: 1 }],
  levelup: [{ id: 'levelup-01', text: 'Level up!', maxSec: 1.5 }, { id: 'levelup-02', text: 'Leveled up, champ!', maxSec: 2 }],
};

export const voiceClipPath = (moment: VoiceMoment, id: string): string => `/sounds/voice/${moment}/${id}.mp3`;
