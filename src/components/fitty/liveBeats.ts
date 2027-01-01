// The sound beats of the live Fitty's reactions, per rig VARIANT (owner-approved demo zz-preview/fitty-live-touch,
// 2026-12-18 item 4). FittyLive fires react-<name> or react-<name>2 at random; the two variants move differently, so
// each has its own table (the old single CUES table was right for variant 1 only).
//
// THESE FRAMES BELONG TO ONE FILE: public/animations/fitty_live.riv at git blob LIVE_RIG_BLOB. Frames at 60 fps from the
// reaction's first frame, checked on that rig rendered frame by frame (judge_panel/live_touch/beats_final) and measured
// in real playback (judge_panel/live_touch/timing). A new rig needs its beats measured again: proof:livesfx fails when
// the file's blob changes. Pure (no imports but types), so the proof can import it.
import type { LiveSound } from './liveSfx';

// 2026-12-18 (lead: the merged rig b33c0e6 as fitty_live.riv, SHA256 544AAE5F...1AAA40F): versions 1 and 2 measured again on a render
// of it (scripts/fitty-x3-beats-measure.mjs --v12): every jump beat on the same frame as on b4b5093a (0 / -1 / +1 / -2), so the
// tables stay. Their star and hit frames were judged by eye on b4b5093a; the render's light / hit detectors fail their own
// control (12 of 38), so those frames are carried over, not re-measured.
/** The rig these beats were measured on. */
export const LIVE_RIG_FILE = 'public/animations/fitty_live.riv';
// 2026-12-19 (rig B15 ff1c52e, SHA256 05890271...C7D1BA7: chin-up head_p+20, idle quadrature settle, proud option B, foryou v5):
// contract OK (28 properties, 100 timelines, 0 page errors); X3 go/land beats measured within 0..1 frame (scripts/fitty-x3-beats-measure.mjs);
// LIVE_PEAKS re-measured on this exact blob (scripts/fitty-peak-measure.mjs).
// 2026-12-23: LIVE_PEAKS and the go / land beats measured on the file at LIVE_RIG_BLOB (its name and SHA256 are at LIVE_PEAKS).
export const LIVE_RIG_BLOB = '015e2986af3ee398c70fec26b99b0b0e17f66765';

/** land: feet back on the floor; stop: a limb or the body stops hard (a hit); go: a fast move starts (a whoosh);
 *  star: the star / aura burst appears; ui: the touch itself (played on the touch, not on a frame). */
export type BeatKind = 'land' | 'stop' | 'go' | 'star' | 'ui';
export interface Beat { f: number; s: LiveSound; lv?: number; kind: BeatKind }

export const LIVE_BEATS: Record<string, Beat[]> = {
  'react-workout': [{ f: 27, s: 'sparkle', kind: 'star' }, { f: 72, s: 'whoosh', kind: 'go' }, { f: 105, s: 'stamp', kind: 'stop' }, { f: 146, s: 'stamp', kind: 'stop' }, { f: 162, s: 'servo', kind: 'stop' }],
  'react-workout2': [{ f: 27, s: 'sparkle', kind: 'star' }, { f: 52, s: 'whoosh', kind: 'go' }, { f: 75, s: 'stamp', kind: 'stop' }, { f: 112, s: 'servo', kind: 'stop' }, { f: 156, s: 'servo', kind: 'stop' }],
  'react-streak': [{ f: 26, s: 'sparkle', kind: 'star' }, { f: 104, s: 'whoosh', kind: 'go' }, { f: 139, s: 'land', kind: 'land' }, { f: 179, s: 'flame', lv: 0.8, kind: 'stop' }],
  'react-streak2': [{ f: 26, s: 'sparkle', kind: 'star' }, { f: 95, s: 'whoosh', kind: 'go' }, { f: 104, s: 'land', lv: 0.45, kind: 'land' }, { f: 139, s: 'thud', lv: 0.5, kind: 'stop' }, { f: 154, s: 'whoosh', lv: 0.7, kind: 'go' }, { f: 172, s: 'flame', lv: 0.8, kind: 'stop' }],
  'react-badge': [{ f: 26, s: 'sparkle', kind: 'star' }, { f: 100, s: 'clang', kind: 'stop' }, { f: 171, s: 'servo', kind: 'stop' }],
  'react-badge2': [{ f: 26, s: 'sparkle', kind: 'star' }, { f: 102, s: 'clang', kind: 'stop' }, { f: 161, s: 'servo', kind: 'stop' }, { f: 236, s: 'flame', lv: 0.5, kind: 'stop' }],
  'react-chest': [{ f: 19, s: 'sparkle', kind: 'star' }, { f: 83, s: 'whoosh', kind: 'go' }, { f: 102, s: 'thud', lv: 0.5, kind: 'land' }, { f: 114, s: 'open', kind: 'stop' }, { f: 210, s: 'whoosh', kind: 'go' }, { f: 232, s: 'land', kind: 'land' }],
  'react-chest2': [{ f: 26, s: 'sparkle', kind: 'star' }, { f: 86, s: 'open', kind: 'stop' }, { f: 138, s: 'whoosh', kind: 'go' }, { f: 173, s: 'land', kind: 'land' }, { f: 201, s: 'land', lv: 0.45, kind: 'land' }],
  'react-rank': [{ f: 23, s: 'sparkle', kind: 'star' }, { f: 68, s: 'clang', lv: 0.8, kind: 'stop' }, { f: 205, s: 'surge', kind: 'stop' }],
  'react-rank2': [{ f: 26, s: 'sparkle', kind: 'star' }, { f: 82, s: 'whoosh', kind: 'go' }, { f: 107, s: 'land', kind: 'land' }, { f: 138, s: 'land', lv: 0.45, kind: 'land' }, { f: 152, s: 'surge', kind: 'stop' }],
  'react-poke': [{ f: 0, s: 'pop', kind: 'ui' }, { f: 17, s: 'servo', lv: 0.6, kind: 'stop' }, { f: 27, s: 'thud', lv: 0.35, kind: 'land' }],
};

// ── The THIRD version of every reaction (react-<r>3, lead 2026-12-18 after the owner's "Yes, all of it"): its own story,
// scaled by the streak tier the rig reads from its number `tier` (0 Day 1-6 ... 3 Day 30+). The frames come from the acting
// table that builds those timelines (fitty-s7var rive/fitty_rig/acting/act7.cjs, A and TIER): the star, the catch, the jump
// (crouch -> air -> land), the burst, and the arm accents ('!'). Rig c2 (2026-12-24): every tier plays the same frames, only the bursts grow,
// so `held` is false everywhere. Up to rig b11 a higher tier held the hero beat longer (TIER.hold frames), as the next lines describe:
// act7's warp moves every key after the hero beat by the same rule, so the sounds follow it.
// MEASURED on a render (lead 2026-12-18, scripts/fitty-x3-beats-measure.mjs, merged rig 8c75659 SHA256 C6A071F1...4A7C98, then
// again on b33c0e6 = fitty_live.riv SHA256 544AAE5F...1AAA40F with the same result to 1 frame; every reaction at every tier): `lift` is the jump as the render shows it, lift-off (the whoosh) and
// touchdown (the land), and `held` says whether the render really holds the hero longer at a higher tier. The feet detector
// that gives `lift` passed its control (versions 1 and 2 on the rig they were measured on: 8 of 8 jump beats within 2 frames);
// the act7 jump was 6-8 frames early for the whoosh (it is the crouch, not the lift-off) and 2-4 early for the land.
// `held`: the render's motion after the hero lines up with tier 0 shifted by 17-18 frames at tier 3 for badge and rank (act7's
// hold), by 0-2 for chest and streak and 4-8 for workout (their tier timelines move on the same frames, only bigger: rig source t3
// timelines shift by 18, the render does not, reported to the rig agent). The star, catch, burst and accents stay
// act7's key frames (moved by the measured hold): the render's light and hit detectors did NOT pass their control (12 of 38
// eye-judged version 1/2 beats within 3 frames), so they are not used to move a sound.
interface X3Story { hero: number; heroAt: number; nextAt: number; star: number; catch?: [number, LiveSound]; lift?: [number, number]; held: boolean; burst: number; accents: number[]; extra?: Beat[] }
const X3: Record<string, X3Story> = {
  streak: { hero: 4, heroAt: 182, nextAt: 226, star: 170, lift: [146, 172], held: false, burst: 176, accents: [192, 230, 236], extra: [{ f: 176, s: 'flame', lv: 0.8, kind: 'stop' }, { f: 203, s: 'land', lv: 0.45, kind: 'land' }] },
  workout: { hero: 4, heroAt: 148, nextAt: 190, star: 135, lift: [107, 135], held: false, burst: 0, accents: [26, 196, 236, 240], extra: [{ f: 165, s: 'land', lv: 0.45, kind: 'land' }] },
  badge: { hero: 4, heroAt: 158, nextAt: 198, star: 10, catch: [46, 'clang'], lift: [36, 58], held: false, burst: 206, accents: [80, 128, 232] },
  chest: { hero: 4, heroAt: 130, nextAt: 172, star: 10, catch: [112, 'open'], lift: [180, 204], held: false, burst: 178, accents: [], extra: [{ f: 234, s: 'land', lv: 0.45, kind: 'land' }] },
  rank: { hero: 3, heroAt: 136, nextAt: 172, star: 16, catch: [112, 'clang'], lift: [101, 131], held: false, burst: 170, accents: [50], extra: [{ f: 187, s: 'whoosh', lv: 0.7, kind: 'go' }, { f: 199, s: 'land', kind: 'land' }] },
};
/** The rig file the X3 table was measured on (its SHA256). */
export const X3_MEASURED_ON = '69124C0F4CE2D4C5C28A8E6AD08E2705DE28551E12BFB02372AE56039F364BB6';
/** Whether the render holds this reaction's hero longer at a higher tier (measured, see above). */
export const x3Held = (r: string): boolean => !!X3[r]?.held;
/** act7 TIER.hold: the hero beat's extra frames per tier. */
export const X3_HOLD = [0, 6, 12, 18];
/** act7's warp: keys up to 20 frames past the hero beat stay; the rest of the hero hold stretches by D; later keys move D. */
const warp = (s: X3Story, D: number) => {
  const hs = s.heroAt + 20, he = s.nextAt - 1;
  return (f: number): number => (!D || f <= hs ? f : he > hs && f < he ? Math.round(hs + ((f - hs) * (he - hs + D)) / (he - hs)) : f + D);
};
/** One third-version table at one tier (frames from the reaction's first frame, 60 fps). */
export const x3Beats = (r: string, tier: number): Beat[] => {
  const s = X3[r];
  if (!s) return [];
  const w = warp(s, s.held ? X3_HOLD[Math.max(0, Math.min(3, tier))] ?? 0 : 0);
  const out: Beat[] = [{ f: w(s.star), s: 'sparkle', kind: 'star' }];
  if (s.catch) out.push({ f: w(s.catch[0]), s: s.catch[1], kind: 'stop' });
  if (s.lift) out.push({ f: w(s.lift[0]), s: 'whoosh', kind: 'go' }, { f: w(s.lift[1]), s: 'land', kind: 'land' });
  if (s.burst && s.burst !== s.star) out.push({ f: w(s.burst), s: 'surge', lv: 0.8, kind: 'stop' });
  for (const e of s.extra ?? []) out.push({ ...e, f: w(e.f) });
  // the arm accents: a light servo each, never on top of a bigger hit (10 frames apart)
  for (const a of s.accents) {
    const f = w(a);
    if (out.every((b) => Math.abs(b.f - f) >= 10)) out.push({ f, s: 'servo', lv: 0.5, kind: 'stop' });
  }
  return out.sort((a, b) => a.f - b.f);
};
/** The beat-table key of a third version at a tier (react-<r>3 is one trigger; the rig picks the tier timeline itself). */
export const x3Key = (r: string, tier: number): string => `react-${r}3@${tier}`;
for (const r of Object.keys(X3)) for (let t = 0; t < 4; t++) LIVE_BEATS[x3Key(r, t)] = x3Beats(r, t);

/** The rig's number `tier` for a streak tier (Day 1-6, 7-13, 14-29, 30+). */
export const TIER_INDEX = { spark: 0, blaze: 1, frost: 2, legend: 3 } as const;
/** Which version a reaction plays: '', '2' or '3', one in three each (`rand` in [0, 1)). */
export const pickVersion = (rand: number): '' | '2' | '3' => (rand < 1 / 3 ? '' : rand < 2 / 3 ? '2' : '3');

/** His big moves on Home, shown one after the other (owner, 2027-01-01: "so many animations", Home showed one). */
export type ShowMove = { what: 'workout' | 'streak' | 'badge' | 'chest' | 'rank'; v: '' | '2' | '3' };
export const SHOW_MOVES: readonly ShowMove[] = (['workout', 'streak', 'badge', 'chest', 'rank'] as const).flatMap((what) => (['', '2', '3'] as const).map((v) => ({ what, v })));
/** Deals every move once in a random order before any comes again, and never the same kind twice in a row while another is left. */
export class MoveBag {
  private left: ShowMove[] = [];
  private last = '';
  constructor(private readonly rand: () => number = Math.random) {}
  next(): ShowMove {
    if (!this.left.length) this.left = [...SHOW_MOVES];
    const other = this.left.filter((m) => m.what !== this.last);
    // the kinds with the most versions left go first, so the last few are never all one kind
    const most = Math.max(...other.map((m) => this.left.filter((x) => x.what === m.what).length), 0);
    const pool = other.length ? other.filter((m) => this.left.filter((x) => x.what === m.what).length === most) : this.left;
    const move = pool[Math.min(pool.length - 1, Math.floor(this.rand() * pool.length))];
    this.left = this.left.filter((m) => m !== move);
    this.last = move.what;
    return move;
  }
}

/** The latest his voice line starts in a reaction (s; each move's own time is voiceMs): no sound hit is placed after VOICE_AT - 0.15 s. */
export const VOICE_AT = 4.1;
const FPS = 60;

export interface PlannedHit { ms: number; sound: LiveSound; level: number; kind: BeatKind }

/**
 * The hits of one trigger, as ms after the frame the rig took the trigger on (its frame 0): frame f is drawn f/60 s
 * later. The touch's own sound ('ui') is not in the plan: it plays on the touch.
 */
export const planBeats = (trigger: string): PlannedHit[] => {
  const speaks = voiceMs(trigger);
  return hitsOf(trigger).map((b) => {
    const ms = (b.f / FPS) * 1000;
    return { ms, sound: b.s, level: (b.lv ?? 1) * (ms > speaks ? UNDER_VOICE : 1), kind: b.kind };
  });
};
const hitsOf = (trigger: string): Beat[] => (LIVE_BEATS[trigger] ?? []).filter((b) => b.kind !== 'ui' && b.f / FPS <= VOICE_AT - 0.15);
/** The light arm servos (level 0.5 and under) are not what his line waits for; those after it starts play this much softer. */
const LIGHT = 0.5, UNDER_VOICE = 0.5;

/**
 * When his line starts in one trigger's move (ms after its frame 0): right after the move's last big hit, never later than
 * VOICE_AT. At a fixed 4.1 s, and then after a last light servo, the line ran on over his idle after the move had ended (six
 * blind judges, 2026-12-23 and again 2026-12-24).
 */
export const voiceMs = (trigger: string): number => {
  const all = hitsOf(trigger), big = all.filter((b) => (b.lv ?? 1) > LIGHT), hits = big.length ? big : all;
  if (!hits.length) return VOICE_AT * 1000;
  const last = hits.reduce((a, b) => (b.f > a.f ? b : a));
  // after a landing the line waits until the thud has rung out (0.42 s): it covered the landing (blind judges, 2026-12-25)
  // (a landing may push it up to 0.33 s past VOICE_AT: react-chest lands at 3.87 s)
  // (the last LANDING, not only a landing that comes last: streak3 lands 4 frames before its flame)
  const land = Math.max(-1, ...hits.filter((b) => b.kind === 'land').map((b) => b.f));
  const after = Math.min(VOICE_AT * 1000, (last.f / FPS) * 1000 + 150);
  return land < 0 ? after : last.kind === 'land' ? (land / FPS) * 1000 + 430 : Math.max(after, (land / FPS) * 1000 + 430);
};
/** Every move is 300 frames; his line may run this long past it, while he settles. */
const MOVE_MS = 5000, SETTLE_MS = 350;
/** How long a line fits in one trigger's move (ms), from voiceMs. */
export const voiceRoomMs = (trigger: string): number => MOVE_MS + SETTLE_MS - voiceMs(trigger);

/** The aura's burst goes with the variant's star (ms after frame 0), or null. */
export const starMs = (trigger: string): number | null => {
  const star = (LIVE_BEATS[trigger] ?? []).find((b) => b.kind === 'star');
  return star ? (star.f / FPS) * 1000 : null;
};

/** The camera pull-back (FittyLive): the highest row his body reaches in each move, as a share of his box's height from its
 *  top (the rig canvas is as tall as the box), by beats key. Measured on the rig at LIVE_RIG_BLOB (B15 ff1c52e) by
 *  scripts/fitty-peak-measure.mjs (every frame of the rig canvas read back). A move missing here never pulls back. */
export const LIVE_PEAKS: Record<string, number> = {
  // react-rank2 is set by hand, 0.198 measured: proof:homehero saw him 2.1-4.5 px over his light stage, so the camera leaves him more room.
  // 2026-12-28, rig q_hyb10 (blob 015e2986, SHA256 69124C0F...): jumps, sounds, zoom times and heights read off this exact file (agents_1224/tables), every react row; hype and react-foryou carried over. Before it:
  // 2026-12-26, rig q_arm8 (blob 5756ac71, SHA256 33A3F0BE...): react-workout, react-streak and react-chest measured on this exact file (agents_1224/tables); the other rows come from q_arm7, whose other moves are byte-identical. The workout close-up row says 0.095, set by hand (measured 0.1297) so he stays under the limit on Home (proof:homehero). hype and react-foryou carried over. Before it:
  // 2026-12-26, rig q_arm7 (blob ca06d2d2, SHA256 90EAC505...): jumps, sounds, zoom times and heights read off this exact file (agents_1224/tables), every react row; hype and react-foryou carried over. The workout close-up row says 0.105 and not the measured 0.143: at 0.143 he stood up to 5 px over the limit on Home (proof:homehero). Before it:
  // 2026-12-25, rig q_leg8 (blob 2a69ab17, SHA256 C9D0CC6B...): jumps, sounds, zoom times and heights read off this exact file (agents_1224/tables), every react row; hype and react-foryou carried over. Before it:
  // 2026-12-25, rig q_full7 (blob 0d9c65b1, SHA256 B93A215F...): jumps, sounds, zoom times and heights read off this exact file (agents_1224/tables), every react row; hype and react-foryou carried over. Before it:
  // 2026-12-25, rig q_full6 (blob 24b13c08, SHA256 75555CA3...): jumps, sounds, zoom times and heights read off this exact file (agents_1224/tables), every react row; hype and react-foryou carried over. Before it:
  // 2026-12-25, rig q_full3 (blob f4c8d550, SHA256 93DF7297...): jumps, sounds, zoom times and heights read off this exact file (agents_1224/tables), every react row; hype and react-foryou carried over. Before it:
  // 2026-12-25, rig q_combo3 (blob 6b16ec0d, SHA256 A6DB25BF...): jumps, sounds, zoom times and heights read off this exact file (agents_1224/tables), every react row; hype and react-foryou carried over. Before it:
  // 2026-12-24, rig c2 (blob 9af31fa4, SHA256 76F162F6...: workout, workout2, badge3, streak3, chest3, chest and rank3 re-acted; the tier versions of a third move are now
  // the same acting with bigger bursts, so no tier holds longer): the react rows measured on this exact file; hype and react-foryou carried over. Before it, rig b11 (blob 3223af8f, SHA256 0730BD7C...; new body: hips, separate legs, arm follow-through): the react rows measured on this exact
  // file; hype and react-foryou carried over. X3 whooshes of workout and chest moved to the measured lift-off (107, 180). Before it, rig p5 (blob 04e46d4c, SHA256 349A3225...; leg9 with resting pupils and a longer close-up fade, same body keys): the react rows measured on this
  // exact file; hype and react-foryou carried over from leg9. The beat notes below are leg9 (blob 1d6e46d5): Its jumps (whoosh, land) were
  // measured too, all within 4 frames of the tables above (chest and poke landings read off the foot trace); the star and hit frames stay judged by eye (their detector fails its control).
  'react-workout': 0.2218, 'react-workout2': 0.3788, 'react-workout3@0': 0.2628, 'react-workout3@1': 0.2355, 'react-workout3@2': 0.2389, 'react-workout3@3': 0.2321,
  'react-streak': 0.198, 'react-streak2': 0.2765, 'react-streak3@0': 0.2526, 'react-streak3@1': 0.2594, 'react-streak3@2': 0.256, 'react-streak3@3': 0.256,
  'react-rank': 0.2218, 'react-rank2': 0.17, 'react-rank3@0': 0.2116, 'react-rank3@1': 0.2116, 'react-rank3@2': 0.2116, 'react-rank3@3': 0.2116,
  'react-badge': 0.256, 'react-badge2': 0.2765, 'react-badge3@0': 0.215, 'react-badge3@1': 0.215, 'react-badge3@2': 0.215, 'react-badge3@3': 0.215,
  'react-chest': 0.2116, 'react-chest2': 0.2389, 'react-chest3@0': 0.2594, 'react-chest3@1': 0.2594, 'react-chest3@2': 0.2594, 'react-chest3@3': 0.2594,
  'react-poke': 0.3413,
  hype: 0.2901, 'react-foryou': 0.3003,
};

/** The moves that zoom in on his face, by beats key: [the zoom starts, is full, starts back, is over (ms after the trigger), the
 *  highest row his body reaches OUTSIDE the zoom]. The camera (FittyLive) plays the body part of the move at the body ceiling
 *  and eases to the tighter close-up ceiling with the zoom: a close-up at full size cost the OPPO 87 -> 73 fps and 56-89 ms
 *  hitches as it zoomed in (2026-12-24). Times read off the rig file at LIVE_RIG_BLOB (turn_demo/closetable.cjs), rows traced on
 *  the real Home card; chest is not played there, so it keeps its whole peak. A sixth number = the highest row INSIDE the zoom: the rig itself
 *  stops at twice his size there (agents_1224/zoom/zoom.cjs), so the camera no longer shrinks him while he grows. */
export const LIVE_CLOSEUPS: Record<string, [number, number, number, number, number, number?, boolean?]> = {
  'react-workout': [2617, 2917, 4050, 4317, 0.218, 0.258, true], 'react-streak': [2467, 2767, 3950, 4250, 0.194, 0.254, true], 'react-rank': [1083, 1383, 2750, 3183, 0.218, 0.254, true],
  'react-badge': [2583, 2883, 4000, 4267, 0.269, 0.244, true], 'react-chest': [1767, 2067, 3350, 3817, 0.2116, 0.265, true],
  'react-workout3@0': [2350, 2650, 3650, 3917, 0.259, 0.258, true], 'react-workout3@1': [2350, 2650, 3650, 3917, 0.231, 0.265, true], 'react-workout3@2': [2350, 2650, 3650, 3917, 0.235, 0.254, true], 'react-workout3@3': [2350, 2650, 3650, 3917, 0.228, 0.247, true],
  'react-badge3@0': [2317, 2617, 3433, 3700, 0.211, 0.265, true], 'react-badge3@1': [2317, 2617, 3433, 3700, 0.211, 0.265, true], 'react-badge3@2': [2317, 2617, 3433, 3700, 0.211, 0.265, true], 'react-badge3@3': [2317, 2617, 3433, 3700, 0.211, 0.265, true],
};
