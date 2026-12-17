// The sound beats of the live Fitty's reactions, per rig VARIANT (owner-approved demo zz-preview/fitty-live-touch,
// 2026-12-18 item 4). FittyLive fires react-<name> or react-<name>2 at random; the two variants move differently, so
// each has its own table (the old single CUES table was right for variant 1 only).
//
// THESE FRAMES BELONG TO ONE FILE: public/animations/fitty_live.riv at git blob LIVE_RIG_BLOB. Frames at 60 fps from the
// reaction's first frame, checked on that rig rendered frame by frame (judge_panel/live_touch/beats_final) and measured
// in real playback (judge_panel/live_touch/timing). A new rig needs its beats measured again: proof:livesfx fails when
// the file's blob changes. Pure (no imports but types), so the proof can import it.
import type { LiveSound } from './liveSfx';

/** The rig these beats were measured on. */
export const LIVE_RIG_FILE = 'public/animations/fitty_live.riv';
export const LIVE_RIG_BLOB = 'b4b5093a0d02d2b9c92b75e862623c5db8191e89';

/** land: feet back on the floor; stop: a limb or the body stops hard (a hit); go: a fast move starts (a whoosh);
 *  star: the star / aura burst appears; ui: the touch itself (played on the touch, not on a frame). */
export type BeatKind = 'land' | 'stop' | 'go' | 'star' | 'ui';
export interface Beat { f: number; s: LiveSound; lv?: number; kind: BeatKind }

export const LIVE_BEATS: Record<string, Beat[]> = {
  'react-workout': [{ f: 27, s: 'sparkle', kind: 'star' }, { f: 105, s: 'stamp', kind: 'stop' }, { f: 162, s: 'stamp', lv: 0.8, kind: 'stop' }, { f: 191, s: 'servo', kind: 'stop' }],
  'react-workout2': [{ f: 27, s: 'sparkle', kind: 'star' }, { f: 77, s: 'stamp', kind: 'stop' }, { f: 88, s: 'stamp', lv: 0.8, kind: 'stop' }, { f: 166, s: 'servo', kind: 'stop' }],
  'react-streak': [{ f: 26, s: 'sparkle', kind: 'star' }, { f: 104, s: 'whoosh', kind: 'go' }, { f: 139, s: 'land', kind: 'land' }, { f: 172, s: 'flame', lv: 0.8, kind: 'stop' }],
  'react-streak2': [{ f: 26, s: 'sparkle', kind: 'star' }, { f: 104, s: 'whoosh', kind: 'go' }, { f: 139, s: 'land', kind: 'land' }, { f: 172, s: 'flame', lv: 0.8, kind: 'stop' }],
  'react-badge': [{ f: 26, s: 'sparkle', kind: 'star' }, { f: 100, s: 'clang', kind: 'stop' }, { f: 171, s: 'servo', kind: 'stop' }],
  'react-badge2': [{ f: 26, s: 'sparkle', kind: 'star' }, { f: 102, s: 'clang', kind: 'stop' }, { f: 161, s: 'servo', kind: 'stop' }],
  'react-chest': [{ f: 19, s: 'sparkle', kind: 'star' }, { f: 93, s: 'thud', lv: 0.5, kind: 'land' }, { f: 114, s: 'open', kind: 'stop' }],
  'react-chest2': [{ f: 26, s: 'sparkle', kind: 'star' }, { f: 86, s: 'open', kind: 'stop' }, { f: 138, s: 'whoosh', kind: 'go' }, { f: 173, s: 'land', kind: 'land' }],
  'react-rank': [{ f: 23, s: 'sparkle', kind: 'star' }, { f: 68, s: 'clang', lv: 0.8, kind: 'stop' }, { f: 211, s: 'surge', kind: 'stop' }],
  'react-rank2': [{ f: 26, s: 'sparkle', kind: 'star' }, { f: 82, s: 'whoosh', kind: 'go' }, { f: 107, s: 'land', kind: 'land' }, { f: 152, s: 'surge', kind: 'stop' }],
  'react-poke': [{ f: 0, s: 'pop', kind: 'ui' }, { f: 17, s: 'servo', lv: 0.6, kind: 'stop' }, { f: 31, s: 'thud', lv: 0.35, kind: 'land' }],
};

/** His voice line starts this long into a reaction (s): no sound hit is placed after VOICE_AT - 0.15 s. */
export const VOICE_AT = 4.1;
const FPS = 60;

export interface PlannedHit { ms: number; sound: LiveSound; level: number; kind: BeatKind }

/**
 * The hits of one trigger, as ms after the frame the rig took the trigger on (its frame 0): frame f is drawn f/60 s
 * later. The touch's own sound ('ui') is not in the plan: it plays on the touch.
 */
export const planBeats = (trigger: string): PlannedHit[] =>
  (LIVE_BEATS[trigger] ?? [])
    .filter((b) => b.kind !== 'ui' && b.f / FPS <= VOICE_AT - 0.15)
    .map((b) => ({ ms: (b.f / FPS) * 1000, sound: b.s, level: b.lv ?? 1, kind: b.kind }));

/** The aura's burst goes with the variant's star (ms after frame 0), or null. */
export const starMs = (trigger: string): number | null => {
  const star = (LIVE_BEATS[trigger] ?? []).find((b) => b.kind === 'star');
  return star ? (star.f / FPS) * 1000 : null;
};
