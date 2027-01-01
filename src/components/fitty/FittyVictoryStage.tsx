import { Share2, Volume2, VolumeX } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import React, { Activity, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBackHandler } from '../../lib/backButton';
import { haptic } from '../../lib/haptics';
import { t } from '../../i18n/i18n';
import { tierForStreak, tierSuitFilter, tierVars, TIER_ACCENT } from './fittyTier';
// The first win shows the owner's video Fitty, picture and sound (owner decision 2026-12-14).
import victorySrc from '../../assets/fitty/video/fitty-victory-v3.mp4';
import { useClip } from '../../lib/clipStore';
import { CLEAR_POSTER } from '../../lib/clearPoster';
import { FittyRigStill, warmRigStills } from './FittyRigLook';
import { BurstClip } from './BurstClip';
import type { FittyTaskKind } from './fittyVictory';
import { useAuth } from '../../hooks/useAuth';
import { useUnits } from '../../hooks/useUnits';
import { dayKey } from '../../services/retentionUtils';
import { QuestScreen, StatsScreen, StreakScreen } from './WinScreens';
import { isPerfectWeek } from './PerfectWeekBar';
import { CHEST_CLOSE_MS, CHEST_TAPS, ChestScreen, QUEST_AMOUNT_MS, QUEST_RATTLE_MS, type ChestLevel, type Combo } from './ChestScreen';
import { holdRiveWarm, setFittyStreak, warmRive } from './celebrate/rive/RiveAsset';
import { COUNT_HOLD_MS, COUNT_MS, warmNumbers } from './celebrate/Odometer';
import { claimFullDay, comboToday } from '../../services/xpService';
import { markPrizeDone, prizeWaiting } from '../../services/prizeDay';
import { questClaim } from './winPrefetch';
import { loadCatStreak, type CatKind, type CatStreak } from './celebrate/categoryStreaks';
import { CategoryStreakScreen, warmWeekdays } from './celebrate/CategoryStreakScreen';
import { BadgeScreen } from './celebrate/BadgeScreen';
import { QuestStrip, SummaryScreen } from './WinScreens';
import type { ChestTier } from './ChestScreen';
import { shareWinCard, warmWinCard, type WinCardKind } from './shareCard';

const asCombo = (m: number): Combo => (m >= 10 ? 10 : m >= 5 ? 5 : 1);
import { XpCharge } from './XpCharge';
import { loadWinData, type WinData } from './winData';
import { stepsKnownFor, winStatsFor } from './winStats';
import { AnimatePresence, motion } from 'motion/react';
import { CTA_AT_MS, CTA_SETTLE_MS, isSkipTap, physOut, PRESS, SkipContext, SPRING, springAt } from './celebrate/motionKit';
import { OPEN_TAP_MS, say, SOUND_KEY, sfx, soundChanged, soundWanted } from './winSfx';
import { speakThrough } from './voiceChannel';
import { sayMoment, warmVoice, type VoiceMoment } from './voice/voicePlayer';
import { VOICE_AFTER_HIT_MS } from './voice/voiceCues';
import { STREAK_VOICE_MS } from './WinScreens';
import { CAT_STREAK_VOICE_MS } from './celebrate/CategoryStreakScreen';

export interface FittyVictoryStageProps {
  kind: FittyTaskKind;
  streak: number;
  onClose: () => void;
}

/** Close shortly after the jump lands; the cap covers a video that never ends. */
const AFTER_VIDEO_MS = 200;
const STILL_CLOSE_MS = 4500;
const MAX_OPEN_MS = 14000; // the clip is 10s, at its real speed
/** Later wins the same day: a 1.4s hit instead of the full clip (Duolingo keeps every win short). */
const QUICK_MS = 900;
/** The summary's CONTINUE (when it is the last beat) is live by then: all three cards have
 * arrived (0.55 s + 2 x 90 ms) and are counting while Fitty is in the air (owner, 2026-12-13:
 * no 2 s dimmed wait). As a self-playing beat it still waits for his landing before moving on. */
const SUMMARY_SETTLE_MS = 800;

/**
 * Vibration cues, in seconds of the clip: crouch, launch, burst at the top, landing slam, fist.
 * The clip is the owner's own video, untouched and played at 1x (owner, 2026-12-12: "I want
 * it to be the normal speed"); these are its own timings. Owner decision 2026-12-14: the first
 * win shows this video Fitty again (not the rig), so the cues are the footage's own hits again.
 */
const CUES: ReadonlyArray<readonly [number, 'light' | 'medium' | 'heavy']> = [
  [0.6, 'light'], [0.85, 'light'], [1.2, 'heavy'], [1.45, 'medium'], [2.2, 'heavy'], [2.4, 'heavy'],
  [2.8, 'medium'], [4.6, 'heavy'], [4.8, 'heavy'], [5.2, 'medium'], [8.4, 'light'],
];
/**
 * The still pose (quick hit, reduced motion, a clip that cannot play) is the rig's hero still, framed as the summary's camera
 * frames him (WinScreens MASCOT_STAND): pushed in about his soles (40 of the 780 units up his canvas) to stand him at
 * RIG_CAM_STAND of the screen's height, never in more than RIG_CAM_MAX. His standing height is 440 of the 780 units.
 */
const RIG_CAM_STAND = 0.47;
const RIG_CAM_MAX = 1.3;
const RIG_BODY = 440 / 780;

// Owner spec (2026-12-13), per activity: summary, that activity's streak (first of
// the day), its badge, its quest chest. The older charge / master-streak / quests /
// daily-chest steps stay for the streak and evolve wins.
type Step = 'clip' | 'stats' | 'charge' | 'streak' | 'quests' | 'chest' | 'summary' | 'catStreak' | 'badge' | 'quest';
/**
 * Steps that settle in place when the user taps to skip, instead of remounting: they hold
 * a Rive canvas (Fitty, the badge, the chest), and a new canvas would start over, Rive's
 * splash included. The summary remounts its own header and cards around Fitty.
 */
const LIVE_SKIP: ReadonlySet<Step> = new Set<Step>(['summary', 'badge', 'quest', 'chest']);
// Owner (2026-12-13, after the phone review: "fewer screens and taps, quick like Duolingo's"):
// an activity flow plays by itself. Its summary, streak and badge are beats that land, hold
// for a moment and move on; the quest chest opens and pays into the Energy pill by itself;
// then one CONTINUE. A tap anywhere hurries the beat that is up. The beat that turns out to
// be the last one always waits for its button: nothing ever closes the flow but the user.
// Owner, 2026-12-16: "after each one there should be a button down there [for] the user [to] click next, like
// Duolingo". No beat moves on by itself any more: every screen waits for its CONTINUE (shown CTA_AT_MS in).
// The 2026-12-13 self-playing set was ['summary', 'catStreak', 'badge'].
const AUTO_BEATS: ReadonlySet<Step> = new Set<Step>([]);
/**
 * Screens built ahead, unseen, while the one before them is up (2026-12-29, phone trace on the OPPO: a tap on CONTINUE
 * built the whole next screen inside the tap, one 44-178 ms freeze per change). React builds them in small slices of
 * spare time, and nothing in them runs until they are shown: every clock, sound and entrance starts from an effect, and
 * a hidden Activity has none. Not here: 'streak' starts a clock
 * as it is built, and the quest chest, whose landing was heard 60 ms before it was seen (proof:sfxsync) with nothing gained on the phone.
 */
const BUILT_AHEAD: ReadonlySet<Step> = new Set<Step>(['summary', 'catStreak', 'badge']);
/**
 * After a beat has landed it moves on this soon (review 2026-12-13: no multi-second unchanged
 * hold; first button at 6-8 s). Its words were in from the start of the beat, and it keeps
 * moving (Fitty's follow-through, the flame's flicker, the medal's shine) while the next beat
 * comes in over it (BEAT_OVERLAP_S).
 */
const BEAT_HOLD_MS: Partial<Record<Step, number>> = { summary: 200, catStreak: 200, badge: 150 };
// The button's own clock (CTA_AT_MS, CTA_SETTLE_MS) is in motionKit: the Grand Finale shares it.
/** The beat that is leaving fades out under the one coming in: the beats overlap, never a cut to black. */
const BEAT_OVERLAP_S = 0.32;
/** The quest chest's `shake` kicks its lid off its seat this long after the rattle starts (drawn frame 8.4):
 *  the rattle's tap lands there and its sound starts its hit (SHAKE_HIT_MS into the slice) before it. */
const QUEST_KNOCK_MS = 140;
const SHAKE_HIT_MS = 50;
/** The lid snaps off ~170 ms after `open`; chest_open.mp3 hits 62 ms into its slice (proof:sfxsync). */
const QUEST_LID_SFX_MS = 120;
/** Fitty's chest line: just after the lid's hit (its heavy tap sits OPEN_TAP_MS into the lid's sound), counted from the lid's sound. */
export const CHEST_VOICE_AFTER_LID_SFX_MS = OPEN_TAP_MS + VOICE_AFTER_HIT_MS;
/** The tapped chest's lid sound starts this long after the last tap (press, below). */
const CHEST_LID_SFX_MS = 150;
/** The jump's still pose is a filtered full-screen picture: it only fades (no scale), and a little faster, while the rig starts. */
const CLIP_OVERLAP_S = 0.22;
const BEAT_LAYER = {
  exit: (how: 'instant' | 'clip' | 'beat') => (how === 'instant' ? { opacity: 0, transition: { duration: 0 } }
    : how === 'clip' ? { opacity: 0, transition: { duration: CLIP_OVERLAP_S, ease: physOut } }
      : { opacity: 0, scale: 1.04, transition: { duration: BEAT_OVERLAP_S, ease: physOut } }),
};
/**
 * A beat's full-screen layer, with the transform hint only while it moves (perf, phone trace on the
 * OPPO): its scale (0.96 to 1 coming in, 1 to 1.04 leaving) is written by JS, and without the hint the
 * browser re-rastered the whole screen at every new scale, both layers at once while they overlap. That
 * saturated the GPU at the start of the streak and badge beats (300+ ms of raster, gaps up to 160 ms).
 * At rest the hint is gone, so the screen is rastered sharp at its own scale, and its `fixed` children
 * (the chest bloom, confetti) are laid out against the viewport exactly as before.
 */
const BeatLayer: React.FC<React.ComponentProps<typeof motion.div>> = (props) => {
  const el = useRef<HTMLDivElement | null>(null);
  const hint = (on: boolean) => { if (el.current) el.current.style.willChange = on ? 'transform, opacity' : ''; };
  return <motion.div ref={el} {...props} onAnimationStart={() => hint(true)} onAnimationComplete={() => hint(false)} />;
};
/** Reduced motion: the beat is a still screen, read from scratch. */
const BEAT_HOLD_CALM_MS = 2200;
/** A tap settles the beat; it moves on this soon after, so its settled pose is still seen. */
const HURRY_HOLD_MS = 450;
/** A tap that lands just after a beat moved on by itself was meant for the beat before. */
const TAP_GUARD_MS = 350;
/** The routine activity streak's button is up this soon (its 0.2 s fade ends by ~600 ms); above TAP_GUARD_MS. */
const ROUTINE_STREAK_CTA_MS = 400;
/** Fitty's landing is waited for this long at most (a rig that never reports). */
const MASCOT_WAIT_MS = 4000;
/** The summary's counts are waited for this long at most (three turns are 3.9 s; an Energy answer that never comes). */
const SUMMARY_COUNT_WAIT_MS = 6000;
/** The quest chest's Energy flies to the pill this long after the lid: "+N" has counted up (COUNT_MS) and
 *  its final value has been held (COUNT_HOLD_MS) before the next beat starts (Codex r9). */
const QUEST_FLY_MS = QUEST_AMOUNT_MS + COUNT_MS + COUNT_HOLD_MS;
const QUEST_TIER: Record<CatKind, ChestTier> = { workout: 'bronze', meal: 'silver', steps: 'gold' };
/** Owner-requested rollout switch; this branch enables the visual-only upgrade. */
export const CHEST_TAP_UPGRADE = true;
const asCat = (k: FittyTaskKind): CatKind | null => (k === 'workout' || k === 'meal' || k === 'steps' ? k : null);
/** Opened by GrandFinaleHost: today's mission is complete. */
export const GRAND_FINALE_EVENT = 'fitty:grand-finale';
const readNumber = (key: string): number | null => {
  try { const v = localStorage.getItem(key); return v === null ? null : Number(v); } catch { return null; }
};
const read = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string): void => { try { localStorage.setItem(key, value); } catch { /* private mode */ } };

/** The card a share draws: the streak beat shares its flame, every other beat the activity (shareCard). */
const cardKindFor = (kind: FittyTaskKind, step: Step): WinCardKind => (step === 'streak' || kind === 'streak' ? 'streak' : kind);

// The clip's first frame is decoded as soon as this screen's code loads (on every platform), so the poster is ready
// before the video's first frame and the jump never opens on a black box.

/** The number and weekday formatters: making one costs a frame or two, once (2026-12-29: it was paid inside the summary and the streak). */
const warmFormats = (): void => { warmNumbers(); warmWeekdays(); };

/** Warms Rive on every platform and fetches the clip ahead of the first web win. */
export const warmVictoryMedia = (): void => {
  // Rive's first WebGL frame costs ~260 ms on the OPPO. Warm it before the flow on
  // native too; the celebration itself holds GPU warm-ups so they cannot stall Fitty.
  warmRive();
  warmFormats();
  warmRigStills(); // the phone app too (2026-12-28: it returned below before it got here)
  const saving = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
  if (Capacitor.isNativePlatform() || saving || !navigator.serviceWorker?.controller) return;
  void fetch(victorySrc).catch(() => {});
  void warmVoice(['workout'], 'champ');
};

const copyFor = (kind: FittyTaskKind, streak: number): { title: string; line: string } => {
  switch (kind) {
    case 'workout':
      return { title: t('Workout done!'), line: t('That one counts. Great work.') };
    case 'steps':
      return { title: t('Step goal reached!'), line: t('You walked the whole goal today.') };
    case 'streak':
      return { title: t('{n} day streak!', { n: streak }), line: t('You showed up again. Keep it burning.') };
    case 'evolve':
      return { title: t('Fitty evolved!'), line: t('{n} day streak!', { n: streak }) };
    case 'meal':
    default:
      return { title: t('Meal logged!'), line: t('One step closer to your goal.') };
  }
};

/**
 * The jump itself, with the owner's video and its own sound (owner decision 2026-12-14: video Fitty on the first screen,
 * the fully rendered character who jumps, bursts with light, lands with a shockwave and says "whoo... good job buddy").
 * The rig stays on the summary and in the Grand Finale. Reduced motion, a later win of the day (the quick hit) or a video
 * that cannot play show his hero pose as a still, rendered from the rig (scripts/fitty-rig-stills.mjs).
 */
const VictoryClip: React.FC<{ streak: number; onEnded: () => void; still: boolean; onFail: () => void; sound: boolean; onVoiced: () => void }> = ({ streak, onEnded, still, onFail, sound, onVoiced }) => {
  const tier = tierForStreak(streak);
  const video = useRef<HTMLVideoElement | null>(null);
  const clip = useClip(victorySrc);
  // Nothing stands still on this screen (owner, 2027-01-02: "it should not freeze at any moment"): he fades in with the first MOVING
  // frame, where the clip's first picture used to wait for the player; once the clip is over, its last picture breathes.
  const [moving, setMoving] = useState(false);
  const [over, setOver] = useState(false);
  useEffect(() => {
    const v = video.current as (HTMLVideoElement & { requestVideoFrameCallback?: (cb: (now: number, md: { mediaTime: number }) => void) => number; cancelVideoFrameCallback?: (id: number) => void }) | null;
    if (!v) return;
    // The player presents the clip's first picture up to a second before it starts to run: wait for one further on.
    const onTime = () => { if (v.currentTime > 0.1) setMoving(true); };
    let id: number | undefined;
    const onFrame = (_: number, md: { mediaTime: number }) => { if (md.mediaTime > 0.02) setMoving(true); else id = v.requestVideoFrameCallback?.(onFrame); };
    id = v.requestVideoFrameCallback?.(onFrame);
    v.addEventListener('timeupdate', onTime);
    return () => { if (id !== undefined) v.cancelVideoFrameCallback?.(id); v.removeEventListener('timeupdate', onTime); };
  }, [still]);
  const soundOn = useRef(sound);
  soundOn.current = sound;
  const voiced = useRef(onVoiced);
  voiced.current = onVoiced;
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    // A cleanup that ran before (React's dev double-run) unloaded the element: put the clip back.
    if (!v.getAttribute('src')) {
      v.muted = !soundOn.current;
      v.src = clip;
    }
    // Always the real speed: the owner's video, frame for frame and word for word.
    v.defaultPlaybackRate = 1;
    v.playbackRate = 1;
    // His voice is the one voice while it plays: anything else speaking stops.
    const detach = speakThrough(v, () => voiced.current());
    // AbortError only means the screen closed first. If sound is refused, play muted.
    v.play().catch((e: unknown) => {
      const name = (e as { name?: string })?.name;
      if (name === 'AbortError') return;
      if (name !== 'NotAllowedError') { onFail(); return; }
      v.muted = true;
      v.play().catch(onFail);
    });
    // Leaving the clip silences it at once: a WebView can keep a removed video's
    // sound going, which was heard as an echo under the next screen's shout.
    return () => { detach(); v.pause(); v.muted = true; v.removeAttribute('src'); v.load(); };
  }, [onFail, still, clip]);
  // Follow the footage frame by frame, so each buzz lands with the picture: on the frame presented at its
  // time (requestVideoFrameCallback's mediaTime). The media clock (currentTime) runs ahead of the presented
  // frame by the decode and composite delay, which put the taps up to 55 ms early on a busy machine
  // (proof:sfxsync). Where that callback is missing, the clock read every frame.
  useEffect(() => {
    if (still) return;
    let next = 0;
    let frame = 0;
    let vfc = 0;
    let live = true;
    const due = (now: number) => {
      let due: 'light' | 'medium' | 'heavy' | null = null;
      while (next < CUES.length && now >= CUES[next][0]) { due = CUES[next][1]; next += 1; }
      if (due) void haptic(due);
    };
    type Rvfc = HTMLVideoElement & { requestVideoFrameCallback: (cb: (now: number, md: { mediaTime: number }) => void) => number; cancelVideoFrameCallback: (id: number) => void };
    const onFrame = (_: number, md: { mediaTime: number }) => {
      if (!live) return;
      due(md.mediaTime);
      const v = video.current as Rvfc | null;
      if (v) vfc = v.requestVideoFrameCallback(onFrame);
    };
    const tick = () => {
      if (!live) return;
      const v = video.current;
      const r = v as unknown as Partial<Rvfc> | null;
      if (r && typeof r.requestVideoFrameCallback === 'function') { vfc = r.requestVideoFrameCallback(onFrame); return; }
      due(v?.currentTime ?? 0);
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => {
      live = false;
      window.cancelAnimationFrame(frame);
      const v = video.current as Rvfc | null;
      if (v && vfc && 'cancelVideoFrameCallback' in v) v.cancelVideoFrameCallback(vfc);
    };
  }, [still]);

  // the quick hit / reduced motion / a clip that cannot play: his hero pose as a still (the rig's, as on the summary)
  const box = useRef<HTMLDivElement | null>(null);
  const [cam, setCam] = useState(1);
  useEffect(() => {
    if (!still) return;
    const fit = () => {
      const h = box.current?.clientHeight ?? 0;
      if (h) setCam(Math.max(1, Math.min(RIG_CAM_MAX, (window.innerHeight * RIG_CAM_STAND) / (h * RIG_BODY))));
    };
    fit();
    const seen = typeof ResizeObserver === 'undefined' || !box.current ? null : new ResizeObserver(fit);
    if (seen && box.current) seen.observe(box.current);
    window.addEventListener('resize', fit);
    return () => { seen?.disconnect(); window.removeEventListener('resize', fit); };
  }, [still]);
  if (still) {
    return (
      <div className="relative h-full max-w-full" style={{ aspectRatio: '9 / 16' }} data-testid="fitty-victory-rig" data-rig="still">
        <div ref={box} className="pointer-events-none absolute inset-0" data-testid="fitty-victory-box" data-cam={cam.toFixed(3)}>
          <div className="pointer-events-none absolute inset-0" style={{ transformOrigin: `50% ${(1 - 40 / 780) * 100}%`, transform: `scale(${cam})` }}>
            <FittyRigStill tier={tier} testId="fitty-victory-still" />
          </div>
        </div>
      </div>
    );
  }
  // The owner's video Fitty, visible (owner decision 2026-12-14); the clip's black ground melts into the black screen (no crop, no border).
  return (
    <div className="relative h-full max-w-full" style={{ aspectRatio: '9 / 16' }} data-testid="fitty-victory-clip">
      {/* his colour gathers where he will stand, until he moves */}
      <div aria-hidden="true" className="ff-gather pointer-events-none absolute inset-0" style={{ opacity: moving ? 0 : 1, transition: 'opacity 200ms ease-out' }}>
        <div className="absolute inset-0" style={{ background: `radial-gradient(38% 26% at 50% 46%, ${TIER_ACCENT[tier]}55, transparent)` }} />
      </div>
      <video ref={video} src={clip} poster={CLEAR_POSTER} muted={!sound} playsInline autoPlay preload="auto" disablePictureInPicture
        onEnded={() => { setOver(true); onEnded(); }} onError={onFail} className={over ? 'ff-breathe' : undefined}
        style={{ width: '100%', height: '100%', objectFit: 'cover', opacity: moving ? 1 : 0, transition: 'opacity 140ms ease-out', filter: tierSuitFilter(tier, 'full', 'dark') }} data-testid="fitty-victory-video" />
      {/* melts the footage's edges into the black screen */}
      <div className="pointer-events-none absolute inset-0" style={{ background: 'linear-gradient(90deg, #000 0%, rgba(0,0,0,0.55) 7%, rgba(0,0,0,0) 18%, rgba(0,0,0,0) 82%, rgba(0,0,0,0.55) 93%, #000 100%)', boxShadow: 'inset 0 0 28px 14px #000' }} />
    </div>
  );
};

/**
 * The win sequence: Fitty's jump, the result, the streak, today's quests and,
 * when the whole mission is done, a chest. Each screen only appears when there
 * is something true to show on it.
 */
const VictoryFlow: React.FC<FittyVictoryStageProps> = ({ kind, streak, onClose: leave }) => {
  setFittyStreak(streak);
  const { profile } = useAuth();
  const { energyUnit } = useUnits();
  const uid = profile?.uid ?? '';
  const today = dayKey(new Date());
  const [openedDay] = useState(today);
  const cat = asCat(kind);
  const [still, setStill] = useState(() => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const [ended, setEnded] = useState(false);
  const showStill = useCallback(() => setStill(true), []);
  // Owner (2026-12-11): the full clip is for the first win of the day (and an
  // evolution); after that, the win is a quick hit so it never feels like waiting.
  const [quick] = useState(() => kind !== 'evolve' && read(`ff_win_clip_${uid}`) === today);
  const [data, setData] = useState<WinData | null>(null);
  const [stats] = useState(() => (cat ? winStatsFor(kind) : null));
  // This activity's own streak and badge (owner spec 2026-12-13).
  // undefined while loading, null when there is none (or it gave up after 6 s)
  const [catData, setCatData] = useState<CatStreak | null | undefined>(undefined);
  useEffect(() => {
    if (!profile || !cat) return;
    let live = true;
    const giveUp = window.setTimeout(() => { if (live) setCatData((d) => d ?? null); }, 6000);
    loadCatStreak(profile, cat).then((d) => { if (live) setCatData(d); }).catch(() => {});
    return () => { live = false; window.clearTimeout(giveUp); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, cat]);
  // The quest chest: the server pays it once per activity a day, only when that quest is done.
  // Meals (owner, 2026-12-13): this flow only runs for the meal that completed the meal
  // mission (LogChestHost decides); its Silver chest is the server's meal-mission chest.
  const [questReward, setQuestReward] = useState<number | null | undefined>(undefined);
  const [questUpgradeTaps, setQuestUpgradeTaps] = useState(0);
  const [questTier, setQuestTier] = useState<ChestTier>(QUEST_TIER[cat ?? 'workout']);
  useEffect(() => {
    if (!uid || (kind !== 'workout' && kind !== 'steps' && kind !== 'meal')) return;
    let live = true;
    questClaim(uid, kind, true).then((r) => { if (live) setQuestReward(r && r.awarded > 0 ? r.awarded : null); }).catch(() => { if (live) setQuestReward(null); });
    return () => { live = false; };
  }, [uid, kind]);
  const [fly, setFly] = useState(false);
  // Steps already shown, by name: a step that appears late (XP arriving after a
  // slow award) is shown next, and nothing already seen is ever shown again.
  const [passed, setPassed] = useState<Step[]>([]);
  // XP this win actually awarded; the battery screen only appears for a real gain.
  const [gained, setGained] = useState(0);
  useEffect(() => {
    let live = true;
    stats?.xp?.then((r) => { if (live && r?.awarded) setGained(r.awarded); }).catch(() => {});
    return () => { live = false; };
  }, [stats]);
  const [taps, setTaps] = useState(0);
  // Counted in a ref too: two taps landing before React re-renders both count.
  const tapCount = useRef(0);
  const chestOpen = taps >= CHEST_TAPS;
  // The multiplier the server paid today (x5 streak combo, x10 full day).
  const [combo, setCombo] = useState<Combo>(() => asCombo(comboToday(uid)));
  // This win is the one that brought a paused streak back.
  const [revived] = useState(() => read(`ff_streak_revived_${uid}`) === today);
  // Decided once, when the screen opens, so marking them seen cannot remove them.
  const [seen] = useState(() => ({
    streak: read(`ff_streak_screen_${uid}`) === today,
    // The highest chest already opened today: -1 none. A bare date is the old
    // one-chest-a-day mark, given only for the whole mission (Epic).
    chest: (() => {
      const v = read(`ff_chest_${uid}`) ?? '';
      if (v === today) return 2;
      const [day, level] = v.split(':');
      return day === today ? Number(level) : -1;
    })(),
    quests: (() => {
      try {
        const v = JSON.parse(read(`ff_quest_seen_${uid}`) ?? '{}') as { day?: string; pct?: Record<string, number> };
        return v.day === today && v.pct ? v.pct : {};
      } catch { return {}; }
    })(),
  }));

  useEffect(() => {
    if (!profile?.uid) return;
    let live = true;
    // A failed or very slow read still shows the streak number, without the week.
    const nothing: WinData = { week: [], mission: null };
    const giveUp = window.setTimeout(() => { if (live) setData((d) => d ?? nothing); }, 6000);
    loadWinData(profile)
      .then((d) => { if (live) setData(d); })
      .catch(() => { if (live) setData(nothing); });
    return () => { live = false; window.clearTimeout(giveUp); };
    // one read per win: profile changes while the screen is up must not reload it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid]);

  // The whole mission done: ask the server for the full-day x10. It checks the
  // day itself; the chest shows x10 only once the server has paid it.
  useEffect(() => {
    if (!uid || !data?.mission?.complete) return;
    let live = true;
    void claimFullDay(uid).then((r) => { if (live && r?.multiplier) setCombo(asCombo(Math.max(r.multiplier, comboToday(uid)))); });
    return () => { live = false; };
  }, [uid, data?.mission?.complete]);

  // Owner (2026-12-12): any log today opens the Basic chest, the meal mission done
  // (the day's calories, owner 2027-01-01) the Good Day chest. No Epic. Each one once a day;
  // the meal flow's quest chest counts as the Good Day one (see the step writes).
  const calories = data?.mission?.tasks.find((task) => task.id === 'calories');
  const chestLevel = !data?.mission ? -1 : calories?.state === 'done' ? 1 : 0;
  const baseline = readNumber(`ff_points_day_${uid}_${today}`);
  const xpToday = baseline === null ? 0 : Math.max(0, (profile?.points ?? 0) - baseline);
  const steps = useMemo<Step[]>(() => {
    if (kind === 'streak') return ['streak'];
    if (cat) {
      const flow: Step[] = cat === 'meal' ? [] : ['clip'];
      flow.push('summary');
      if (catData?.firstToday) flow.push('catStreak');
      // A Perfect Week keeps its own screen (and its "Claim reward") the first time today.
      if (streak > 0 && !seen.streak && !!data && isPerfectWeek(data.week)) flow.push('streak');
      if (catData) flow.push('badge');
      if ((questReward ?? 0) > 0) flow.push('quest');
      return flow;
    }
    const list: Step[] = ['clip'];
    if (stats) list.push('stats');
    if (gained > 0) list.push('charge');
    if (streak > 0 && (kind === 'evolve' || !seen.streak)) list.push('streak');
    if (kind !== 'evolve' && data?.mission) {
      list.push('quests');
      // A chest that today has not opened yet (Basic, then Good Day once the meals are in).
      if (chestLevel >= 0 && chestLevel > seen.chest && xpToday > 0) list.push('chest');
    }
    return list;
  }, [kind, cat, catData, questReward, stats, streak, seen, data, xpToday, gained, chestLevel]);
  const remaining = steps.filter((s) => !passed.includes(s));
  const step = remaining[0] ?? steps[steps.length - 1];
  const last = remaining.length <= 1;
  const following = remaining[1];
  // Leaving with the whole mission done opens the Grand Finale, once a day.
  // Closes once. Android Back (or Escape) pressed again before React has taken the screen
  // away must not also close the next win waiting behind it (phone review, 2026-12-13).
  const closed = useRef(false);
  const onClose = useCallback(() => {
    if (closed.current) return;
    closed.current = true;
    // This prize has been seen. One that could not be paid (offline) stays open and is offered again (services/prizeDay).
    const paid = (questReward ?? 0) > 0;
    if (uid && cat && paid) markPrizeDone(uid, cat, openedDay);
    leave();
    // not paid yet: the Grand Prize needs the same records on the server, so it waits too (GrandFinaleHost asks again)
    if (cat && !paid) return;
    // another single prize is still to come: the Grand Prize follows that one. (No step count on this device: its steps prize is the phone's.)
    if (uid && prizeWaiting(uid, [cat, stepsKnownFor(uid, today) === null ? 'steps' : null])) return;
    if (!uid || read(`ff_grand_${uid}`) === today) return;
    // The log that finished the last mission (a meal included) goes straight into the
    // Grand Finale. If today's numbers had not loaded yet, they are read once more.
    const grand = () => {
      if (read(`ff_grand_${uid}`) === today) return;
      write(`ff_grand_${uid}`, today);
      window.setTimeout(() => window.dispatchEvent(new Event(GRAND_FINALE_EVENT)), 350);
    };
    if (data?.mission) { if (data.mission.complete) grand(); return; }
    if (profile) void loadWinData(profile).then((d) => { if (d.mission?.complete) grand(); }).catch(() => {});
  }, [leave, uid, data, today, profile, cat, questReward, openedDay]);
  // A tap on what looks like the last screen while this activity's streak, badge or chest
  // are still loading waits for them, instead of closing before they could show.
  const [waited, setWaited] = useState(false);
  useEffect(() => { const id = window.setTimeout(() => setWaited(true), 6500); return () => window.clearTimeout(id); }, []);
  const catLoading = !!cat && !!uid && !waited && (catData === undefined || data === null);
  const loadingMore = catLoading || (!!cat && !!uid && !waited && questReward === undefined);
  const [wantNext, setWantNext] = useState(false);
  // The button's own clock: it shows CTA_AT_MS into each screen. Once the user has pressed an early
  // button in this flow (they want it quick), the screens after it show theirs from the start.
  const [ctaStep, setCtaStep] = useState<Step | null>(null);
  const [eager, setEager] = useState(false);
  const advance = useCallback(() => {
    // also on the summary: this activity's streak screen comes next once its data lands,
    // so the screens never arrive out of order (perf probe, 2026-12-13)
    if ((last && loadingMore) || (step === 'summary' && catLoading)) { setWantNext(true); return; }
    if (last) onClose();
    else setPassed((p) => [...p, step]);
  }, [last, loadingMore, catLoading, onClose, step]);
  useEffect(() => {
    if (!wantNext || (last && loadingMore) || (step === 'summary' && catLoading)) return;
    setWantNext(false);
    advance();
  }, [wantNext, last, loadingMore, step, catLoading, advance]);

  // ── Self-playing beats ──
  // `beat` is the beat that has landed and when it is due to move on. Sharing pauses the
  // beat that is up (it then waits for Continue), so the share sheet never races the timer.
  const [beat, setBeat] = useState<{ step: Step; due: number } | null>(null);
  const [pausedStep, setPausedStep] = useState<Step | null>(null);
  // how this beat arrived: by itself (no slide: the beats read as one sequence) or by a tap
  const [arrival, setArrival] = useState<'auto' | 'tap'>('tap');
  const autoMovedAt = useRef(0);
  const isAutoBeat = !!cat && AUTO_BEATS.has(step);
  /** Nothing follows this beat, and nothing is still loading that could: it waits for its button. */
  const finalBeat = last && !loadingMore && !(step === 'summary' && catLoading);
  const autoNow = isAutoBeat && !finalBeat && pausedStep !== step;
  const catRoutine = !!catData && tierForStreak(catData.prev) === tierForStreak(catData.count);
  useEffect(() => {
    if (still) { setCtaStep(step); return; }
    // (an eager user's next button shows once a press can count: a tap in the first TAP_GUARD_MS
    // of a beat that arrived by itself is taken as meant for the screen before it)
    // The routine (non-milestone) activity streak shows its button early, ROUTINE_STREAK_CTA_MS in (fade done by
    // ~600 ms), while the ignite, the stamp and the week keep playing behind it (audit item 6, Duolingo's daily extend).
    // (a boolean, never the data object: a re-read of the same streak must not restart the button's clock)
    const routineStreak = step === 'catStreak' && catRoutine;
    const id = window.setTimeout(() => setCtaStep(step), eager ? TAP_GUARD_MS : routineStreak ? ROUTINE_STREAK_CTA_MS : CTA_AT_MS);
    return () => window.clearTimeout(id);
  }, [step, still, eager, catRoutine]);
  const ctaDue = ctaStep === step;
  // once this screen's own entrance is over (its button is due); the quick jump is too short to wait for that
  const ahead = cat && following && BUILT_AHEAD.has(following) && (ctaDue || (step === 'clip' && quick)) ? following : null;
  const land = useCallback((s: Step) => {
    setBeat((b) => (b && b.step === s ? b : { step: s, due: Date.now() + (still ? BEAT_HOLD_CALM_MS : BEAT_HOLD_MS[s] ?? 200) }));
  }, [still]);
  const moveOn = useCallback(() => {
    autoMovedAt.current = Date.now();
    setArrival('auto');
    setPassed((p) => (p.includes(step) ? p : [...p, step]));
  }, [step]);
  useEffect(() => {
    // `last` here means more may still be loading: the beat holds; if nothing comes, its button shows
    if (!autoNow || beat?.step !== step || last || (step === 'summary' && catLoading)) return;
    const id = window.setTimeout(moveOn, Math.max(0, beat.due - Date.now()));
    return () => window.clearTimeout(id);
  }, [autoNow, beat, step, last, catLoading, moveOn]);
  const onStreakLanded = useCallback(() => land('catStreak'), [land]);
  const onBadgeLanded = useCallback(() => land('badge'), [land]);
  const [mascotDown, setMascotDown] = useState(false);
  const onMascotLanded = useCallback(() => setMascotDown(true), []);
  // the summary's three numbers count one after another (Codex r10): the beat lands once the last has been counted and held
  const [summaryCounted, setSummaryCounted] = useState(false);
  const onSummaryCounted = useCallback(() => setSummaryCounted(true), []);
  // CONTINUE pressed while they are still counting (its button is up from CTA_AT_MS, the last count ends near 3.8 s): every total shows its
  // final value, then the screen leaves. Without it the meal's "0g" protein, never counted yet, was the last thing the user saw of it.
  const [summarySettle, setSummarySettle] = useState(false);
  useEffect(() => {
    if (step !== 'summary' || summaryCounted) return;
    const id = window.setTimeout(() => setSummaryCounted(true), SUMMARY_COUNT_WAIT_MS);
    return () => window.clearTimeout(id);
  }, [step, summaryCounted]);
  useEffect(() => {
    if (step !== 'summary' || mascotDown) return;
    const id = window.setTimeout(() => setMascotDown(true), MASCOT_WAIT_MS);
    return () => window.clearTimeout(id);
  }, [step, mascotDown]);

  useEffect(() => {
    if (step === 'streak' && data) {
      write(`ff_streak_screen_${uid}`, today);
      write(`ff_streak_revived_${uid}`, '');
    }
    // the activity streak carries the master flame in its background: the master
    // streak screen is not shown again today
    if (step === 'catStreak') write(`ff_streak_screen_${uid}`, today);
    // The food row done is the day's calories reached: the meal flow's own quest chest is that
    // celebration, so a later win today does not offer the Good Day chest for it again.
    if (step === 'quest' && cat === 'meal' && chestLevel === 1) write(`ff_chest_${uid}`, `${today}:1`);
    if (step === 'quests' && data?.mission) {
      const pct = Object.fromEntries(data.mission.tasks.map((task) => [task.id, task.pct]));
      write(`ff_quest_seen_${uid}`, JSON.stringify({ day: today, pct }));
    }
  }, [step, data, uid, today, kind, cat, chestLevel]);

  // Leaving the jump silences it at once (its screen fades out under the next beat for a moment)
  const stage = useRef<HTMLDivElement | null>(null);
  const wasClip = useRef(false);
  useEffect(() => {
    if (step === 'clip') { wasClip.current = true; return; }
    if (!wasClip.current) return;
    wasClip.current = false;
    const v = stage.current?.querySelector<HTMLVideoElement>('video[data-testid="fitty-victory-video"]');
    if (v) { v.muted = true; v.pause(); }
    // the quick hit's energy burst (a blended, masked video) stops with the jump, as it did when
    // the jump was cut: only his still pose fades out under the summary, which costs no frames
    stage.current?.querySelectorAll<HTMLVideoElement>('video[data-testid="win-burst"]').forEach((b) => { b.pause(); b.style.display = 'none'; });
  }, [step]);
  useBackHandler(true, onClose);
  // the three Rive files and the runtime, while the jump plays (the idle warm-up may not have run yet)
  // the files only: the one-time GPU warm never runs under a celebration (it would freeze a frame of it)
  useEffect(() => holdRiveWarm(), []);
  useEffect(() => { if (cat) warmRive({ gpu: false }); }, [cat]);
  // the share card's picture and fonts, fetched and decoded only (no drawing under the celebration)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { warmWinCard(streak, kind); }, []);
  // Fitty's lines on this flow's beats (voice/voicePlayer; the summary says its own, in WinScreens), probed and
  // buffered now so each starts on its frame. A moment with no recording yet stays silent (no old clip instead).
  useEffect(() => {
    const moments: VoiceMoment[] = cat ? [cat, 'streak', 'chestwait', 'chest'] : ['streak', 'chestwait', 'chest'];
    void warmVoice(moments, false);
  }, [cat]);
  // The streak beats (the activity's streak, or the master streak): his line lands just after today's stamp.
  // Said here, keyed on the step: a tap-to-skip remounts these screens, and the line must not start over.
  const streakUp = (step === 'catStreak' && !!catData) || (step === 'streak' && !!data);
  const stopStreakLine = useRef<() => void>(() => {});
  useEffect(() => {
    if (!streakUp) return undefined;
    const stop = sayMoment('streak', { delayMs: step === 'catStreak' ? CAT_STREAK_VOICE_MS : STREAK_VOICE_MS, fallback: false });
    stopStreakLine.current = stop;
    return stop;
  }, [streakUp, step]);
  // The chest's line, just after its lid (the tapped chest in press, the quest chest in openNow); silenced if the flow closes.
  const stopChestLine = useRef<() => void>(() => {});
  useEffect(() => () => stopChestLine.current(), []);
  const button = useRef<HTMLButtonElement | null>(null);
  const soundButton = useRef<HTMLButtonElement | null>(null);
  const shareButton = useRef<HTMLButtonElement | null>(null);
  const [sound, setSound] = useState(soundWanted);
  // One voice per win: when the clip was heard, the result screen does not shout over it again.
  const [clipVoiced, setClipVoiced] = useState(false);
  const toggleSound = () => {
    setSound((on) => {
      write(SOUND_KEY, on ? 'off' : 'on');
      soundChanged();
      return !on;
    });
  };
  // Sound turned off mid-line: his streak or chest line stops at once (the summary's goes with its cheer prop).
  useEffect(() => { if (!sound) { stopStreakLine.current(); stopChestLine.current(); } }, [sound]);
  // With no footage to follow, one buzz says the same thing: on the burst's first frame (a quick win), at once when still.
  useEffect(() => { if (still && step === 'clip') { void haptic('success'); if (quick) sfx.chime(); } }, [still, quick, step]);
  const onQuickBurst = useCallback(() => { void haptic('success'); sfx.chime(); }, []);
  // The jump moves on by itself; the reward screens wait for the user. The timer calls the latest `advance` through a
  // ref, so a parent that re-renders (a new onClose each time) never restarts it: with `advance` in the deps a busy Home
  // behind the stage kept pushing the clip's 200 ms / 14 s exit back, and the first win could sit on the clip (proof:reward).
  const advanceClip = useRef(advance);
  advanceClip.current = advance;
  useEffect(() => {
    if (step !== 'clip') return;
    if (!quick) write(`ff_win_clip_${uid}`, today);
    // Owner, 2026-12-16 ("a button down there ... like Duolingo"): the full video waits for its CONTINUE; only the
    // quick small-log burst still moves on by itself (CLAUDE.md s5: small logs get a short inline reaction).
    // Before: quick ? QUICK_MS : ended ? AFTER_VIDEO_MS : still ? STILL_CLOSE_MS : MAX_OPEN_MS.
    if (!quick) return;
    const wait = QUICK_MS;
    const timer = window.setTimeout(() => advanceClip.current(), wait);
    return () => window.clearTimeout(timer);
  }, [step, still, ended, quick, uid, today]);
  // A real modal: focus its main control, keep Tab inside, Escape closes, and
  // the page behind does not scroll.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = overflow; before?.focus?.(); };
  }, []);
  useEffect(() => { button.current?.focus(); }, [step]);
  // the keyboard's way to hurry a self-playing beat (set further down, once it is known)
  const hurryRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if ((e.key === 'Enter' || e.key === ' ') && hurryRef.current && !(e.target as Element | null)?.closest?.('button')) { e.preventDefault(); hurryRef.current(); }
      if (e.key === 'Tab') {
        e.preventDefault();
        const order = [button.current, soundButton.current, shareButton.current].filter(Boolean) as HTMLElement[];
        order[(order.indexOf(document.activeElement as HTMLElement) + 1) % order.length]?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const { title, line } = copyFor(kind, streak);
  // Owner (2026-12-12): a perfect week ends on Duolingo's "Claim reward", but only when
  // a real reward (today's chest) is still ahead in this sequence. No chest, no promise.
  const perfectWeek = !!data && isPerfectWeek(data.week);
  const prize = steps.includes('quest') ? 'quest' : 'chest';
  const rewardAhead = steps.includes(prize) && steps.indexOf(prize) > steps.indexOf(step);
  const claim = step === 'streak' && perfectWeek && rewardAhead;
  const chestClosed = step === 'chest' && !chestOpen;
  // The charge screen moves on by itself. A tap meant for it, arriving just
  // after, must not also skip the screen that replaced it.
  const movedAt = useRef(0);
  // Owner, 2026-12-16: every screen waits for its button. The charge used to advance() here once the orb had filled.
  const chargeDone = () => { /* the orb is full; CONTINUE moves on */ };
  // Tap anywhere to skip (owner benchmark): a tap on the background fast-forwards the
  // screen that is up to its settled pose and unlocks the button at once. Each screen
  // starts unskipped. Never a server claim: those live here and do not remount.
  const [skippedStep, setSkippedStep] = useState<Step | null>(null);
  const skipped = skippedStep === step;
  // The summary button stays locked (dimmed, not tappable) until its cards, counters and
  // pops have settled; a tap anywhere settles them and unlocks it at once.
  const [settledStep, setSettledStep] = useState<Step | null>(null);
  useEffect(() => {
    if (step !== 'summary' || still) return;
    const id = window.setTimeout(() => setSettledStep('summary'), SUMMARY_SETTLE_MS);
    return () => window.clearTimeout(id);
  }, [step, still]);
  const locked = step === 'summary' && !still && !skipped && settledStep !== 'summary';
  // the summary has landed once its counters have settled and Fitty is back on his feet
  useEffect(() => {
    if (step === 'summary' && (still || (settledStep === 'summary' && mascotDown && summaryCounted))) land('summary');
  }, [step, still, settledStep, mascotDown, summaryCounted, land]);
  // The quest chest opens only when the person taps it or its button (owner, 2027-01-01: it
  // used to open by itself after 2 s, under a button that still said "Tap"). Three taps are
  // the chances to upgrade, the next one opens it; then its Energy hovers until Continue. The rattle's sound and tap land with the chest's `shake`; the lid's
  // sound lands 150 ms after `open`, on the frame the lid snaps up.
  const [questOpenAt, setQuestOpenAt] = useState(0);
  const [questArt, setQuestArt] = useState(false);
  const [questRattle, setQuestRattle] = useState(false);
  // every ball has reached the Energy pill: CONTINUE shows
  const [flown, setFlown] = useState(false);
  const onQuestFlown = useCallback(() => setFlown(true), []);
  // CONTINUE pressed while the chest is still paying: the meter takes the whole amount at once
  const [rush, setRush] = useState(false);
  const advanceNow = useRef(advance);
  advanceNow.current = advance;
  const leaveSoon = useCallback(() => { window.setTimeout(() => advanceNow.current(), CTA_SETTLE_MS); }, []);
  useEffect(() => { if (rush && flown) leaveSoon(); }, [rush, flown, leaveSoon]);
  const onQuestArt = useCallback(() => setQuestArt(true), []);
  // the chest has landed and waits: he asks for the tap (the lid's line takes over from it)
  useEffect(() => {
    if (step !== 'quest' || !questArt || skipped) return undefined;
    const stop = sayMoment('chestwait', { delayMs: 900, fallback: false });
    stopChestLine.current = stop;
    return stop;
  }, [step, questArt, skipped]);
  useEffect(() => {
    if (step !== 'quest' || questOpenAt) return;
    const openNow = () => {
      setQuestOpenAt(Date.now());
      stopChestLine.current();
      stopChestLine.current = sayMoment('chest', { delayMs: QUEST_LID_SFX_MS + CHEST_VOICE_AFTER_LID_SFX_MS, fallback: false });
      // the lid's sound on the lid's own beat, and its heavy tap on the hit inside that sound (the tap was on the chest's clock; proof:sfxsync)
      window.setTimeout(() => { sfx.open(); window.setTimeout(() => { void haptic('heavy'); }, OPEN_TAP_MS); }, QUEST_LID_SFX_MS);
    };
    // reduced motion or a skip: straight to the open chest
    if (skipped) {
      const id = window.setTimeout(() => { if (!questRattle) { sfx.shake(); void haptic('heavy'); } openNow(); }, 0);
      return () => window.clearTimeout(id);
    }
    if (questRattle) {
      const id = window.setTimeout(openNow, QUEST_RATTLE_MS);
      return () => window.clearTimeout(id);
    }
  }, [step, skipped, questOpenAt, questRattle]);
  const tapQuestUpgrade = () => {
    if (step !== 'quest' || questOpenAt || questRattle || !questArt) return;
    // After the three cosmetic chances this tap opens it, with the server-paid reward unchanged.
    if (questUpgradeTaps >= 3) { setQuestRattle(true); return; }
    const next = questUpgradeTaps + 1;
    setQuestUpgradeTaps(next);
    sfx.tap(next - 1);
    // Visual-only chance: the server has already paid the fixed quest amount.
    const tierOrder: ChestTier[] = ['bronze', 'silver', 'gold'];
    const current = tierOrder.indexOf(questTier);
    const upgrades = current >= 0 && current < tierOrder.length - 1 && Math.random() < 0.45;
    if (upgrades) {
      setQuestTier(tierOrder[current + 1]);
      sfx.upgrade(current + 1);
      void haptic('heavy');
    } else void haptic('medium');
  };
  // the rattle's sound and tap land on the lid's first knock, not on the trigger (proof:sfxsync)
  useEffect(() => {
    if (!questRattle || still || skipped) return;
    const ids = [window.setTimeout(() => sfx.shake(), QUEST_KNOCK_MS - SHAKE_HIT_MS), window.setTimeout(() => { void haptic('heavy'); }, QUEST_KNOCK_MS)];
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [questRattle, still, skipped]);
  // The chest's Energy flies into the pill by itself once "+N" has been seen (a skip or
  // reduced motion: at once). The server paid it before the chest ever showed.
  useEffect(() => {
    if (step !== 'quest' || !questOpenAt || fly) return;
    const id = window.setTimeout(() => setFly(true), still || skipped ? 250 : QUEST_FLY_MS);
    return () => window.clearTimeout(id);
  }, [step, questOpenAt, fly, still, skipped]);
  /** A tap (or Enter) on a self-playing beat: settle it, then move on; a second one moves on now. */
  const hurry = (hold = HURRY_HOLD_MS) => {
    if (Date.now() - autoMovedAt.current < TAP_GUARD_MS) return;
    if (skipped || still) {
      if (!last && !(step === 'summary' && catLoading)) moveOn();
      return;
    }
    setSkippedStep(step);
    setBeat({ step, due: Date.now() + hold });
  };
  hurryRef.current = autoNow ? () => hurry() : null;
  const onBackgroundTap = (e: React.MouseEvent) => {
    if (!isSkipTap(e.target)) return;
    if (autoNow) { hurry(); return; }
    if (skipped) return;
    // a closed chest opens only on the chest or its button
    if (step === 'quest' && !questOpenAt) return;
    // the jump has no settled pose of its own: skipping it moves on
    // (owner, 2026-12-16: only CONTINUE moves on; a tap on the video used to skip it)
    if (step === 'clip') return;
    setSkippedStep(step);
  };
  const press = () => {
    if (Date.now() - movedAt.current < 600) return;
    if (step === 'quest') {
      if (!questOpenAt) { tapQuestUpgrade(); return; }
      // quick taps on the chest must not run on into Continue
      if (Date.now() - questOpenAt < (still ? 350 : 900)) return; // Reduce Motion: the button is there at once, so its first press counts
      if (flown) { advance(); return; }
      // Continue is up from CTA_AT_MS, while the chest is still paying. Pressed then, the chest
      // opens (if it had not), the meter takes the whole amount at once, and the flow leaves.
      if (!ctaDue || rush) return;
      setEager(true);
      setSkippedStep(step);
      setRush(true);
      return;
    }
    // the button on a self-playing beat (up from CTA_AT_MS): it settles the beat and moves on
    if (autoNow) { setEager(true); hurry(CTA_SETTLE_MS); return; }
    setArrival('tap');
    // An opened chest: its button is up from CTA_AT_MS. Pressed before the reveal has played
    // out, the chest settles (the counter at its final value), then the flow moves on.
    if (step === 'chest' && chestOpen && !skipped && Date.now() - movedAt.current < CHEST_CLOSE_MS) {
      if (Date.now() - movedAt.current < CTA_AT_MS - 150) return;
      setSkippedStep(step);
      leaveSoon();
      return;
    }
    if (step === 'summary' && !summaryCounted && !skipped && !still) {
      if (summarySettle) return; // pressed already: it is leaving
      setSummarySettle(true);
      // one frame later: the leaving screen keeps what it last showed while it fades out
      requestAnimationFrame(() => advanceNow.current());
      return;
    }
    if (!chestClosed) { advance(); return; }
    if (tapCount.current >= CHEST_TAPS) return;
    const next = ++tapCount.current;
    setTaps(next);
    if (next < CHEST_TAPS) {
      sfx.tap(next - 1);
      void haptic('light');
      return;
    }
    movedAt.current = Date.now();
    write(`ff_chest_${uid}`, `${today}:${chestLevel}`);
    sfx.tap(next - 1);
    sfx.shake();
    void haptic('heavy');
    // the lid goes 150ms in, after the shake: its sound and its heavy tap together
    window.setTimeout(() => { sfx.open(); window.setTimeout(() => { void haptic('heavy'); }, OPEN_TAP_MS); }, 150);
    stopChestLine.current();
    stopChestLine.current = sayMoment('chest', { delayMs: CHEST_LID_SFX_MS + CHEST_VOICE_AFTER_LID_SFX_MS, fallback: false });
  };
  const shareText = step === 'streak' ? `${t('{n} day streak!', { n: streak })} FitFlow` : `${title} FitFlow`;
  // The beats that used to hold a Share button now move on by themselves, so Share stays on
  // every beat of an activity flow, the last one included; pressing it holds the beat that is up.
  // Shared as a picture (shareCard): the share sheet with the PNG, or a download where a browser cannot share files,
  // so the button is there on every platform. A card that cannot be drawn shares shareText, as before.
  const canShare = step === 'stats' || step === 'streak' || step === 'summary' || step === 'catStreak' || (!!cat && (step === 'badge' || step === 'quest'));
  const sharing = useRef(false);
  const share = () => {
    if (autoNow) setPausedStep(step);
    // a second tap while the card is still being drawn would open a second sheet
    if (sharing.current) return;
    sharing.current = true;
    void shareWinCard({
      kind: cardKindFor(kind, step), streak, energy: gained,
      kcal: stats?.kcal, energyUnit, steps: stats?.steps, protein: stats?.protein, completion: stats?.completion,
    }, shareText).catch(() => {}).finally(() => { sharing.current = false; });
  };
  // no button on a beat that plays by itself, nor on the chest until its Energy has landed
  // The jump clip of a mission plays by itself (it already moved on by itself): no button, so it
  // reads as the first beat and the mission stays one tap (a tap anywhere still skips it).
  // Since Codex r8 every one of them still gets its button CTA_AT_MS in (the quick jump is over
  // before that; the long, voiced first-win jump can be skipped with it), and the beats go on behind it.
  // The 2026-12-13 self-playing beats wait for their button now (owner 2026-12-16), and keep its clock: it comes in
  // once the moment has landed (CTA_AT_MS; the routine streak ROUTINE_STREAK_CTA_MS), never on their first frame.
  const timedBeat = !!cat && (step === 'summary' || step === 'catStreak' || step === 'badge');
  const ctaHidden = ((autoNow || timedBeat) && !ctaDue) || (step === 'quest' && !flown && !ctaDue) || (step === 'clip' && !!cat && (quick || !ctaDue));
  // what the button is, for the proofs: 'optional' on a screen that moves on by itself anyway,
  // 'early' while the last screen is still paying, 'ready' on a screen that waits for the user
  const ctaKind = ctaHidden ? 'hidden' : autoNow ? 'optional' : step === 'quest' && !flown ? 'early' : 'ready';
  // the beats of this flow, for the progress ticks (the jump is not one of them)
  const beats: Step[] = cat ? steps.filter((s) => s !== 'clip') : [];
  const beatAt = beats.indexOf(step);

  return (
    <div
      ref={stage}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid="fitty-victory"
      data-kind={kind}
      data-step={step}
      data-steps={steps.join(",")}
      data-skipped={skipped}
      className="fixed inset-0 z-[160] touch-none flex flex-col items-center px-6 pb-8 fitty-victory-in"
      style={{ background: '#000', ...tierVars(streak) } as React.CSSProperties}
      onClick={onBackgroundTap}
    >
      <button
        ref={soundButton}
        type="button"
        onClick={toggleSound}
        aria-label={sound ? t('Sound on') : t('Sound off')}
        aria-pressed={sound}
        data-testid="fitty-victory-sound"
        className="absolute right-3 z-10 flex h-11 w-11 items-center justify-center rounded-[10px]"
        style={{ top: 'max(0.75rem, env(safe-area-inset-top))', color: '#fff', background: 'rgba(0,0,0,0.6)' }}
      >
        {sound ? <Volume2 size={22} aria-hidden="true" /> : <VolumeX size={22} aria-hidden="true" />}
      </button>
      {/* where the flow is: one tick per beat, lit as each one plays (it moves on by itself) */}
      {beats.length > 1 && beatAt >= 0 && (
        <div className="pointer-events-none absolute flex gap-1.5" aria-hidden="true" data-testid="win-beats" data-beat={beatAt + 1} data-beats={beats.length}
          style={{ left: 24, right: 68, top: 'max(5px, calc(env(safe-area-inset-top) - 6px))' }}>
          {beats.map((s, i) => (
            <span key={s} className="h-[3px] flex-1 overflow-hidden rounded-full" style={{ background: 'rgba(255,255,255,0.16)' }}>
              <motion.span className="block h-full w-full rounded-full" style={{ background: 'var(--slab, #CCFF00)', transformOrigin: 'left center' }}
                initial={false} animate={{ scaleX: i <= beatAt ? 1 : 0 }} transition={still ? { duration: 0 } : SPRING} />
            </span>
          ))}
        </div>
      )}
      {/* Each screen's parts cascade in themselves. A beat that arrives by itself comes in over the
          one that is leaving (they overlap for BEAT_OVERLAP_S: no cut, no black gap); after a tap
          the screen slides in on the spring. A skip remounts it in its settled pose, at once. */}
      <div className="relative w-full flex-1 min-h-0">
      <AnimatePresence custom={still || skipped ? 'instant' : wasClip.current ? 'clip' : 'beat'}>
      {(ahead ? [step, ahead] : [step]).map((shown) => {
      const up = shown === step;
      const settled = up && skipped;
      return (
      // the same key and place hidden and shown, so showing it keeps what was built
      <Activity key={settled && !LIVE_SKIP.has(shown) ? `${shown}:skipped` : shown} mode={up ? 'visible' : 'hidden'}>
      <BeatLayer className="absolute inset-0 flex flex-col items-center justify-center" data-testid="win-beat-layer"
        variants={BEAT_LAYER} exit="exit"
        initial={still || settled ? false : up && arrival === 'auto' ? { opacity: 0, scale: 0.96 } : { x: 28 }} animate={{ x: 0, opacity: 1, scale: 1 }} transition={SPRING}>
      <SkipContext.Provider value={settled}>
      {shown === 'clip' && (
        <>
          <div className="relative -mx-6 flex-1 min-h-0 self-stretch flex justify-center" data-quick={quick}>
            <VictoryClip streak={streak} sound={sound} still={still || quick} onFail={showStill} onEnded={() => setEnded(true)} onVoiced={() => setClipVoiced(true)} />
            {/* 30% dimmer than the clip's own light: his pose stays readable through the burst (Codex r8) */}
            {quick && !still && <BurstClip left="50%" top="55%" size="120%" dim={0.7} filter={tierSuitFilter(tierForStreak(streak), 'full', 'dark')} onShow={onQuickBurst} />}
          </div>
          {/* inline colours: light mode recolours text-white, and this screen is always black */}
          {/* mt-6: 24 px clear between the clip's picture (its landing light reaches the frame's bottom edge) and the title */}
          <motion.p className="mt-6 font-display text-3xl font-bold text-center tabular-nums" style={{ color: '#fff' }}
            initial={still ? false : { opacity: 0, y: 14, scale: 0.8 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={springAt(0.15)}>{title}</motion.p>
          <motion.p className="mt-2 mb-5 text-sm text-center" style={{ color: 'rgba(255,255,255,0.72)' }}
            initial={still ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={springAt(0.24)}>{line}</motion.p>
        </>
      )}
      {shown === 'summary' && cat && <SummaryScreen kind={cat} stats={stats} streak={streak} mission={data?.mission ?? null} cheer={!!cat && sound && !clipVoiced} settle={summarySettle} onLanded={onMascotLanded} onCounted={onSummaryCounted} />}
      {shown === 'catStreak' && catData && <CategoryStreakScreen data={catData} masterIgnite={!seen.streak} masterStreak={streak} onLanded={onStreakLanded} />}
      {shown === 'badge' && cat && catData && <BadgeScreen kind={cat} streak={catData.count} masterStreak={streak} unlocked={!catData.everBadge} onLanded={onBadgeLanded} />}
      {shown === 'quest' && cat && (
        <div className="flex w-full flex-1 min-h-0 flex-col items-center" data-testid="win-quest-chest" data-open={!!questOpenAt} data-kind={cat} data-fly={fly} data-flown={flown}>
          <QuestStrip kind={cat} mission={data?.mission ?? null} meals={data?.meals ?? 0} still={still || settled} />
          <ChestScreen xpToday={Math.max(xpToday, gained)} total={profile?.points ?? Math.max(xpToday, gained)} taps={CHEST_TAP_UPGRADE ? questUpgradeTaps : questOpenAt ? CHEST_TAPS : 0} open={!!questOpenAt}
            streak={streak} earned={0} combo={1}
            reward={questReward ?? 0} tier={CHEST_TAP_UPGRADE ? questTier : QUEST_TIER[cat]} upgradeTaps={CHEST_TAP_UPGRADE ? questUpgradeTaps : 3} onUpgradeTap={CHEST_TAP_UPGRADE ? tapQuestUpgrade : undefined}
            rattle={questRattle} onArt={onQuestArt}
            flyNow={fly} onFlown={onQuestFlown} rush={rush} />
        </div>
      )}
      {shown === 'stats' && stats && <StatsScreen title={title} line={line} stats={stats} streak={streak} cheer={kind === 'workout' && sound && !clipVoiced}
        reaction={kind === 'workout' || kind === 'steps' ? 'workout' : kind === 'streak' ? 'streak' : kind === 'evolve' ? 'rank' : 'badge'} />}
      {shown === 'charge' && <XpCharge gained={gained} total={profile?.points ?? gained} streak={streak} onDone={chargeDone} />}
      {shown === 'streak' && (data ? <StreakScreen streak={streak} week={data.week} revived={revived} reward={rewardAhead} /> : <div className="flex-1" />)}
      {shown === 'quests' && data?.mission && <QuestScreen mission={data.mission} before={seen.quests} />}
      {shown === 'chest' && <ChestScreen xpToday={xpToday} total={profile?.points ?? xpToday} taps={taps} open={chestOpen} onTap={press} streak={streak} earned={Math.max(0, chestLevel) as ChestLevel} combo={combo} />}
      </SkipContext.Provider>
      </BeatLayer>
      </Activity>
      );
      })}
      </AnimatePresence>
      </div>
      {/* Pinned to the bottom so the success toast sits above it, not on it. */}
      {/* a skip shows it at once: it is never stuck waiting on an animation */}
      <div className="flex w-full max-w-xs shrink-0 gap-3">
        {canShare && (
          <motion.button {...PRESS} ref={shareButton} type="button" onClick={share} aria-label={t('Share')} data-testid="fitty-victory-share"
            className="flex h-[52px] w-14 shrink-0 items-center justify-center rounded-[10px]"
            style={{ color: '#fff', border: '1px solid rgba(255,255,255,0.24)' }}>
            <Share2 size={20} aria-hidden="true" />
          </motion.button>
        )}
        {/* the button keeps its place on every beat, so nothing jumps when it arrives; the entrance
            is on the wrapper, the press on the button */}
        <motion.div key={`${chestOpen ? 'claim' : ctaHidden ? 'none' : isAutoBeat || step === 'quest' || (step === 'clip' && !!cat) ? 'last' : 'bar'}${skipped ? ':now' : ''}`} className="flex h-[52px] min-w-0 flex-1"
          initial={ctaHidden ? { opacity: 0 } : skipped || still ? false : chestOpen || isAutoBeat || step === 'quest' || (step === 'clip' && !!cat) ? { y: 90, opacity: 0 } : false}
          animate={{ y: 0, opacity: ctaHidden ? 0 : 1 }}
          transition={still ? { duration: 0 } : springAt(!skipped && chestOpen ? Math.min(CHEST_CLOSE_MS, CTA_AT_MS) / 1000 : 0)}>
          <motion.button {...PRESS} ref={button} type="button" onClick={press} className="btn-slab h-[52px] w-full uppercase tracking-wide" data-testid="fitty-victory-cta"
            disabled={locked || ctaHidden} aria-disabled={locked || ctaHidden} aria-hidden={ctaHidden || undefined} tabIndex={ctaHidden ? -1 : undefined}
            data-locked={locked ? 'true' : 'false'} data-auto={ctaHidden ? 'true' : 'false'} data-cta={ctaKind}
            style={{ opacity: locked ? 0.45 : 1, pointerEvents: locked || ctaHidden ? 'none' : undefined }}>
            {step === 'quest' && !questOpenAt && questRattle ? t('Opening…') : CHEST_TAP_UPGRADE && step === 'quest' && !questOpenAt ? (questUpgradeTaps === 0 ? t('Tap for a chance to upgrade!') : questUpgradeTaps >= 3 ? t('Tap to open!') : questUpgradeTaps === 2 ? t('1 chance left!') : t('Tap! Tap!')) : chestClosed ? (taps < CHEST_TAPS - 1 ? t('Tap! Tap!') : t('Tap to open!')) : claim ? t('Claim reward') : step === 'badge' ? t('Equip & continue') : t('Continue')}
          </motion.button>
        </motion.div>
      </div>
    </div>
  );
};

/** How long the build behind the backdrop may take before the win starts anyway (then the rest is built at once, as it was). */
const BUILD_CAP_MS = 400;
/**
 * The meal win opens straight on its summary, and that was one 115 ms task on the OPPO the moment a meal was saved
 * (2026-12-29, phone trace). So its black backdrop fades in first, React builds the flow behind it in small slices of
 * spare time (a hidden Activity: no effect, clock or sound of it runs), and then it starts, whole. The other wins open on
 * Fitty's clip, whose video must not start unseen.
 */
export const FittyVictoryStage: React.FC<FittyVictoryStageProps> = (props) => {
  const [up, setUp] = useState(props.kind !== 'meal');
  const box = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (up) return undefined;
    const from = performance.now();
    let id = 0;
    const look = () => {
      if (box.current?.querySelector('[data-testid="fitty-victory"]') || performance.now() - from > BUILD_CAP_MS) setUp(true);
      else id = requestAnimationFrame(look);
    };
    id = requestAnimationFrame(look);
    return () => cancelAnimationFrame(id);
  }, [up]);
  return (
    <div ref={box}>
      {!up && <div className="fixed inset-0 z-[160] touch-none fitty-victory-in" style={{ background: '#000' }} aria-hidden="true" />}
      <Activity mode={up ? 'visible' : 'hidden'}><VictoryFlow {...props} /></Activity>
    </div>
  );
};
