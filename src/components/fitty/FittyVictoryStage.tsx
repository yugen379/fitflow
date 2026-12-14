import { Share2, Volume2, VolumeX } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBackHandler } from '../../lib/backButton';
import { haptic } from '../../lib/haptics';
import { t } from '../../i18n/i18n';
import { tierForStreak, tierSuitFilter } from './fittyTier';
// The first-win jump's SOUND (his voice and the hits) is still the owner's clip; the picture is the one Fitty, the rig (2026-12-14).
import victorySrc from '../../assets/fitty/video/fitty-victory-v3.mp4';
import { FittyLensFilter, FittyRigStill, rigLook, warmRigStills } from './FittyRigLook';
import { BurstClip } from './BurstClip';
import type { FittyTaskKind } from './fittyVictory';
import { useAuth } from '../../hooks/useAuth';
import { dayKey } from '../../services/retentionUtils';
import { QuestScreen, StatsScreen, StreakScreen } from './WinScreens';
import { isPerfectWeek } from './PerfectWeekBar';
import { CHEST_CLOSE_MS, CHEST_TAPS, ChestScreen, QUEST_AMOUNT_MS, QUEST_RATTLE_MS, QUEST_SETTLE_MS, type ChestLevel, type Combo } from './ChestScreen';
import { holdRiveWarm, RiveAsset, warmRive, type RiveAssetHandle } from './celebrate/rive/RiveAsset';
import { COUNT_HOLD_MS, COUNT_MS } from './celebrate/Odometer';
import { claimFullDay, comboToday } from '../../services/xpService';
import { questClaim } from './winPrefetch';
import { loadCatStreak, type CatKind, type CatStreak } from './celebrate/categoryStreaks';
import { CategoryStreakScreen } from './celebrate/CategoryStreakScreen';
import { BadgeScreen } from './celebrate/BadgeScreen';
import { QuestStrip, SummaryScreen } from './WinScreens';
import type { ChestTier } from './ChestScreen';
import { shareWinCard, warmWinCard, type WinCardKind } from './shareCard';

const asCombo = (m: number): Combo => (m >= 10 ? 10 : m >= 5 ? 5 : 1);
import { XpCharge } from './XpCharge';
import { loadWinData, type WinData } from './winData';
import { winStatsFor } from './winStats';
import { AnimatePresence, motion } from 'motion/react';
import { CTA_AT_MS, CTA_SETTLE_MS, isSkipTap, physOut, PRESS, SkipContext, SPRING, springAt } from './celebrate/motionKit';
import { OPEN_TAP_MS, say, SOUND_KEY, sfx, soundChanged, soundWanted } from './winSfx';
import { speakThrough } from './voiceChannel';
import champVoice from '../../assets/fitty/voice/champ.mp3';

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
 * The rig's jumps on the first-win screen, in seconds of the clip's sound: he fires `celebrate` so that his two landings
 * (1015 ms after each fire, WinScreens MASCOT_LAND_MS) fall on the clip's two slams (2.2 s and 4.6 s).
 */
const RIG_FIRES = [1.2, 3.6] as const;
/** A jump whose moment passed more than this before the rig could play is skipped, not played late: a late jump
 * would land off the slam and its buzzes, and the next one would cut it short. */
const RIG_LATE_S = 0.45;
/**
 * His opening (the rig's `hype`, 1 s: a take with wide eyes, two bicep-flex pumps and two little hops) plays as soon as the rig draws,
 * when the first jump is at least this far off, so he is alive from his first frame instead of standing still until the first
 * slam (owner's phone recording, 2026-12-14: "he stands still for about 1.5 s"). The jump interrupts it wherever it is.
 */
const RIG_HYPE_LEAD_S = 0.5;
/**
 * The first win's camera, the summary's (WinScreens MASCOT_STAND): his canvas is sized so the top of his jump fits the screen,
 * which stood him at 43-44% of a 360 x 790 screen. Owner (2026-12-14): "he is small there" next to the summary, so the camera
 * is pushed in about his soles (the floor is 40 of the 780 units up his canvas, so they and the title stay put) while he is on
 * the ground, standing him at RIG_CAM_STAND of the screen's height, and eases back out to the full canvas for each jump
 * (the fist at the top of the jump would leave the screen pushed in). Never in more than RIG_CAM_MAX, never out past the canvas.
 */
const RIG_CAM_STAND = 0.47;
const RIG_CAM_MAX = 1.3;
/** His standing height as a share of his canvas's height (440 of the 780 units). */
const RIG_BODY = 440 / 780;
/** After a fire: out just before his feet leave the floor (380 ms), back in from his first landing (1015 ms, WinScreens). */
const RIG_AIR_MS = [320, 1015] as const;
const RIG_CAM_OUT = { duration: 0.26, ease: [0.3, 0, 0.3, 1] as const };
const RIG_CAM_IN = { duration: 0.5, ease: [0.3, 0, 0.2, 1] as const };
/**
 * Vibration cues, in seconds of the clip's sound, on the rig's beats for each fire (RIG_FIRES): the crouch, the launch (+380 ms), the
 * landing (+1015 ms) and the hero landing (+1615 ms); and the clip's last light hit (8.4 s).
 */
const CUES: ReadonlyArray<readonly [number, 'light' | 'medium' | 'heavy']> = [
  [1.2, 'light'], [1.58, 'heavy'], [2.215, 'heavy'], [2.815, 'medium'],
  [3.6, 'light'], [3.98, 'heavy'], [4.615, 'heavy'], [5.215, 'medium'],
  [8.4, 'light'],
];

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
const AUTO_BEATS: ReadonlySet<Step> = new Set<Step>(['summary', 'catStreak', 'badge']);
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
/** The quest bar fills, then the chest rattles. */
const QUEST_BAR_MS = 380;
/** The quest chest's `shake` kicks its lid off its seat this long after the rattle starts (drawn frame 8.4):
 *  the rattle's tap lands there and its sound starts its hit (SHAKE_HIT_MS into the slice) before it. */
const QUEST_KNOCK_MS = 140;
const SHAKE_HIT_MS = 50;
/** The lid snaps off ~170 ms after `open`; chest_open.mp3 hits 62 ms into its slice (proof:sfxsync). */
const QUEST_LID_SFX_MS = 120;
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
/** Fitty's landing is waited for this long at most (a rig that never reports). */
const MASCOT_WAIT_MS = 4000;
/** The summary's counts are waited for this long at most (three turns are 3.9 s; an Energy answer that never comes). */
const SUMMARY_COUNT_WAIT_MS = 6000;
/** The quest chest's Energy flies to the pill this long after the lid: "+N" has counted up (COUNT_MS) and
 *  its final value has been held (COUNT_HOLD_MS) before the next beat starts (Codex r9). */
const QUEST_FLY_MS = QUEST_AMOUNT_MS + COUNT_MS + COUNT_HOLD_MS;
const QUEST_TIER: Record<CatKind, ChestTier> = { workout: 'bronze', meal: 'silver', steps: 'gold' };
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

/** Fetches the clip ahead of the first win (web only; the app has it on disk). */
export const warmVictoryMedia = (): void => {
  const saving = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
  if (Capacitor.isNativePlatform() || saving || !navigator.serviceWorker?.controller) return;
  void fetch(victorySrc).catch(() => {});
  // the rig's file, player and wasm, so the first win's Fitty is drawing before his first jump is due
  warmRive();
  warmRigStills();
  void fetch(champVoice).catch(() => {});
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
 * The jump itself. The picture is the ONE Fitty, the rig built from the owner's part sheet (fitty_rig.riv, the same
 * character as the summary): owner, 2026-12-14, "all fitty characters must be the same". The owner's clip
 * (fitty-victory-v3.mp4) is kept for its SOUND only: its <video> still plays, unseen, so his voice, the sound toggle,
 * the one-voice channel (speakThrough), the end of the screen (onEnded) and the failure path (onFail) are unchanged.
 * The rig jumps twice, on the clip's two slams (RIG_FIRES), and the buzzes follow the sound's clock, as before.
 * Reduced motion, a later win of the day (the quick hit) or a rig that cannot load show his hero pose as a still,
 * rendered from the rig (scripts/fitty-rig-stills.mjs). The tier colour is the rig's lens filter (FittyRigLook).
 */
const VictoryClip: React.FC<{ streak: number; onEnded: () => void; still: boolean; onFail: () => void; sound: boolean; onVoiced: () => void }> = ({ streak, onEnded, still, onFail, sound, onVoiced }) => {
  const tier = tierForStreak(streak);
  const look = rigLook(tier);
  // ribbon 1: the first win keeps the arm ribbon FX (owner, 2026-12-14: only the summary loses them)
  const lens = useMemo(() => ({ lens: look.keyed ? 1 : 0, ribbon: 1 }), [look.keyed]);
  const video = useRef<HTMLVideoElement | null>(null);
  const rig = useRef<RiveAssetHandle | null>(null);
  const [rigLive, setRigLive] = useState(false);
  const rigDrawing = useRef(false);
  // the camera (RIG_CAM_*): in on him on the ground, out for each jump
  const box = useRef<HTMLDivElement | null>(null);
  const [cam, setCam] = useState(1);
  const [airborne, setAirborne] = useState(false);
  useEffect(() => {
    const fit = () => {
      const h = box.current?.clientHeight ?? 0;
      if (h) setCam(Math.max(1, Math.min(RIG_CAM_MAX, (window.innerHeight * RIG_CAM_STAND) / (h * RIG_BODY))));
    };
    fit();
    const seen = typeof ResizeObserver === 'undefined' || !box.current ? null : new ResizeObserver(fit);
    if (seen && box.current) seen.observe(box.current);
    window.addEventListener('resize', fit);
    return () => { seen?.disconnect(); window.removeEventListener('resize', fit); };
  }, []);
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
      v.src = victorySrc;
    }
    // Always the real speed: the owner's sound, word for word.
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
  }, [onFail, still]);
  // Follow the footage frame by frame (it carries the sound): each buzz and each rig jump lands on the frame presented at its
  // time (requestVideoFrameCallback's mediaTime). The media clock (currentTime) runs ahead of the presented
  // frame by the decode and composite delay, which put the taps up to 55 ms early on a busy machine
  // (proof:sfxsync). Where that callback is missing, the clock read every frame.
  useEffect(() => {
    if (still) return;
    let next = 0;
    let fired = 0;
    let frame = 0;
    let vfc = 0;
    let live = true;
    const air: number[] = [];
    const due = (now: number) => {
      let due: 'light' | 'medium' | 'heavy' | null = null;
      while (next < CUES.length && now >= CUES[next][0]) { due = CUES[next][1]; next += 1; }
      if (due) void haptic(due);
      // only once the rig is drawing: a fire queued before its first frame would play late
      while (rigDrawing.current && fired < RIG_FIRES.length && now >= RIG_FIRES[fired]) {
        if (now - RIG_FIRES[fired] <= RIG_LATE_S) {
          rig.current?.fire('celebrate');
          air.push(window.setTimeout(() => setAirborne(true), RIG_AIR_MS[0]), window.setTimeout(() => setAirborne(false), RIG_AIR_MS[1]));
        }
        fired += 1;
      }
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
      air.forEach((id) => window.clearTimeout(id));
      window.cancelAnimationFrame(frame);
      const v = video.current as Rvfc | null;
      if (v && vfc && 'cancelVideoFrameCallback' in v) v.cancelVideoFrameCallback(vfc);
    };
  }, [still]);

  // the rig drew its first frame: the jumps may fire from now on, and his opening plays at once if the first jump is far enough off
  const onRigPlaying = useCallback(() => {
    rigDrawing.current = true;
    setRigLive(true);
    if (RIG_FIRES[0] - (video.current?.currentTime ?? 0) >= RIG_HYPE_LEAD_S) rig.current?.fire('hype');
  }, []);
  // his hero pose, sized and placed as the live rig stands (both are drawn in his box)
  const stillImg = <FittyRigStill tier={tier} testId="fitty-victory-still" />;
  return (
    <div className="relative h-full max-w-full" style={{ aspectRatio: '9 / 16' }} data-testid="fitty-victory-rig" data-rig={still ? 'still' : rigLive ? 'live' : 'loading'}>
      {look.keyed && !still && <FittyLensFilter tier={tier} />}
      {/* the sound: the owner's clip, playing unseen (opacity 0 keeps it laid out, so no WebView pauses it as off-screen) */}
      {!still && (
        <video ref={video} src={victorySrc} muted={!sound} playsInline autoPlay preload="auto" disablePictureInPicture
          onEnded={onEnded} onError={onFail} aria-hidden="true"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, pointerEvents: 'none' }} data-testid="fitty-victory-video" />
      )}
      <div ref={box} className="pointer-events-none absolute inset-0" data-testid="fitty-victory-box" data-cam={cam.toFixed(3)} data-airborne={airborne}>
        <motion.div className="pointer-events-none absolute inset-0" style={{ originX: 0.5, originY: 1 - 40 / 780 }} initial={false}
          animate={{ scale: airborne ? 1 : cam }} transition={airborne ? RIG_CAM_OUT : rigLive ? RIG_CAM_IN : { duration: 0 }}>
          {still ? stillImg : (
            <RiveAsset ref={rig} name="fitty_rig" fallback={stillImg} placeholder={null} alignBottom
              numbers={lens} onPlaying={onRigPlaying}
              className="pointer-events-none absolute left-1/2"
              style={{ position: 'absolute', bottom: 0, height: '100%', aspectRatio: '480 / 780', transform: 'translateX(-50%)', filter: look.filter }} />
          )}
        </motion.div>
      </div>
    </div>
  );
};

/**
 * The win sequence: Fitty's jump, the result, the streak, today's quests and,
 * when the whole mission is done, a chest. Each screen only appears when there
 * is something true to show on it.
 */
export const FittyVictoryStage: React.FC<FittyVictoryStageProps> = ({ kind, streak, onClose: leave }) => {
  const { profile } = useAuth();
  const uid = profile?.uid ?? '';
  const today = dayKey(new Date());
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
  // (3 of 3 meals since 2026-12-13) the Good Day chest. No Epic. Each one once a day;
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
  // Leaving with the whole mission done opens the Grand Finale, once a day.
  // Closes once. Android Back (or Escape) pressed again before React has taken the screen
  // away must not also close the next win waiting behind it (phone review, 2026-12-13).
  const closed = useRef(false);
  const onClose = useCallback(() => {
    if (closed.current) return;
    closed.current = true;
    leave();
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
  }, [leave, uid, data, today, profile]);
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
  useEffect(() => {
    if (still) { setCtaStep(step); return; }
    // (an eager user's next button shows once a press can count: a tap in the first TAP_GUARD_MS
    // of a beat that arrived by itself is taken as meant for the screen before it)
    const id = window.setTimeout(() => setCtaStep(step), eager ? TAP_GUARD_MS : CTA_AT_MS);
    return () => window.clearTimeout(id);
  }, [step, still, eager]);
  const ctaDue = ctaStep === step;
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
    // The meal row done is 3 of 3 meals now: the meal flow's own quest chest is that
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
    const wait = quick ? QUICK_MS : ended ? AFTER_VIDEO_MS : still ? STILL_CLOSE_MS : MAX_OPEN_MS;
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
  const chargeDone = () => { movedAt.current = Date.now(); advance(); };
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
  // The quest chest opens by itself once the quest bar has filled and the chest is on
  // screen (spec: bar fills, chest drops in, rattles, lid pops), then its Energy hovers
  // until Continue. The rattle's sound and tap land with the chest's `shake`; the lid's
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
  const questStart = useRef(0);
  useEffect(() => { if (step === 'quest' && !questStart.current) questStart.current = Date.now(); }, [step]);
  const onQuestArt = useCallback(() => setQuestArt(true), []);
  useEffect(() => {
    if (step !== 'quest' || questOpenAt) return;
    const openNow = () => {
      setQuestOpenAt(Date.now());
      // the lid's sound on the lid's own beat, and its heavy tap on the hit inside that sound (the tap was on the chest's clock; proof:sfxsync)
      window.setTimeout(() => { sfx.open(); window.setTimeout(() => { void haptic('heavy'); }, OPEN_TAP_MS); }, QUEST_LID_SFX_MS);
    };
    // reduced motion or a skip: straight to the open chest
    if (still || skipped) {
      const id = window.setTimeout(() => { if (!questRattle) { sfx.shake(); void haptic('heavy'); } openNow(); }, 0);
      return () => window.clearTimeout(id);
    }
    if (questRattle) {
      const id = window.setTimeout(openNow, QUEST_RATTLE_MS);
      return () => window.clearTimeout(id);
    }
    if (!questArt) return;
    // the quest bar fills first, and never before the chest has landed and settled
    const wait = Math.max(QUEST_BAR_MS - (Date.now() - questStart.current), QUEST_SETTLE_MS);
    const id = window.setTimeout(() => setQuestRattle(true), wait);
    return () => window.clearTimeout(id);
  }, [step, still, skipped, questOpenAt, questArt, questRattle]);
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
    // the jump has no settled pose of its own: skipping it moves on
    if (step === 'clip') { advance(); return; }
    // a closed chest waits for its own taps
    if (chestClosed) return;
    setSkippedStep(step);
  };
  const press = () => {
    if (Date.now() - movedAt.current < 600) return;
    if (step === 'quest') {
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
      kcal: stats?.kcal, steps: stats?.steps, protein: stats?.protein, completion: stats?.completion,
    }, shareText).catch(() => {}).finally(() => { sharing.current = false; });
  };
  // no button on a beat that plays by itself, nor on the chest until its Energy has landed
  // The jump clip of a mission plays by itself (it already moved on by itself): no button, so it
  // reads as the first beat and the mission stays one tap (a tap anywhere still skips it).
  // Since Codex r8 every one of them still gets its button CTA_AT_MS in (the quick jump is over
  // before that; the long, voiced first-win jump can be skipped with it), and the beats go on behind it.
  const ctaHidden = (autoNow && !ctaDue) || (step === 'quest' && !flown && !ctaDue) || (step === 'clip' && !!cat && (quick || !ctaDue));
  // what the button is, for the proofs: 'optional' on a screen that moves on by itself anyway,
  // 'early' while the last screen is still paying, 'ready' on a screen that waits for the user
  const ctaKind = ctaHidden ? 'hidden' : autoNow || (step === 'clip' && !!cat) ? 'optional' : step === 'quest' && !flown ? 'early' : 'ready';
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
      style={{ background: '#000' }}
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
              <motion.span className="block h-full w-full rounded-full" style={{ background: '#CCFF00', transformOrigin: 'left center' }}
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
      <BeatLayer key={skipped && !LIVE_SKIP.has(step) ? `${step}:skipped` : step} className="absolute inset-0 flex flex-col items-center justify-center" data-testid="win-beat-layer"
        variants={BEAT_LAYER} exit="exit"
        initial={still || skipped ? false : arrival === 'auto' ? { opacity: 0, scale: 0.96 } : { x: 28 }} animate={{ x: 0, opacity: 1, scale: 1 }} transition={SPRING}>
      <SkipContext.Provider value={skipped}>
      {step === 'clip' && (
        <>
          <div className="relative -mx-6 flex-1 min-h-0 self-stretch flex justify-center" data-quick={quick}>
            <VictoryClip streak={streak} sound={sound} still={still || quick} onFail={showStill} onEnded={() => setEnded(true)} onVoiced={() => setClipVoiced(true)} />
            {/* 30% dimmer than the clip's own light: his pose stays readable through the burst (Codex r8) */}
            {quick && !still && <BurstClip left="50%" top="55%" size="120%" dim={0.7} filter={tierSuitFilter(tierForStreak(streak), 'full', 'dark')} onShow={onQuickBurst} />}
          </div>
          {/* inline colours: light mode recolours text-white, and this screen is always black */}
          <motion.p className="mt-2 font-display text-3xl font-bold text-center tabular-nums" style={{ color: '#fff' }}
            initial={still ? false : { opacity: 0, y: 14, scale: 0.8 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={springAt(0.15)}>{title}</motion.p>
          <motion.p className="mt-2 mb-5 text-sm text-center" style={{ color: 'rgba(255,255,255,0.72)' }}
            initial={still ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={springAt(0.24)}>{line}</motion.p>
        </>
      )}
      {step === 'summary' && cat && <SummaryScreen kind={cat} stats={stats} streak={streak} mission={data?.mission ?? null} cheer={kind === 'workout' && sound && !clipVoiced} onLanded={onMascotLanded} onCounted={onSummaryCounted} />}
      {step === 'catStreak' && catData && <CategoryStreakScreen data={catData} masterIgnite={!seen.streak} onLanded={onStreakLanded} />}
      {step === 'badge' && cat && catData && <BadgeScreen kind={cat} streak={catData.count} unlocked={!catData.everBadge} onLanded={onBadgeLanded} />}
      {step === 'quest' && cat && (
        <div className="flex w-full flex-1 min-h-0 flex-col items-center" data-testid="win-quest-chest" data-kind={cat} data-fly={fly} data-flown={flown}>
          <QuestStrip kind={cat} mission={data?.mission ?? null} meals={data?.meals ?? 0} still={still || skipped} />
          <ChestScreen xpToday={Math.max(xpToday, gained)} total={profile?.points ?? Math.max(xpToday, gained)} taps={questOpenAt ? CHEST_TAPS : 0} open={!!questOpenAt}
            streak={streak} earned={0} combo={1}
            reward={questReward ?? 0} tier={QUEST_TIER[cat]}
            rattle={questRattle} onArt={onQuestArt}
            flyNow={fly} onFlown={onQuestFlown} rush={rush} />
        </div>
      )}
      {step === 'stats' && stats && <StatsScreen title={title} line={line} stats={stats} streak={streak} cheer={kind === 'workout' && sound && !clipVoiced} />}
      {step === 'charge' && <XpCharge gained={gained} total={profile?.points ?? gained} streak={streak} onDone={chargeDone} />}
      {step === 'streak' && (data ? <StreakScreen streak={streak} week={data.week} revived={revived} reward={rewardAhead} /> : <div className="flex-1" />)}
      {step === 'quests' && data?.mission && <QuestScreen mission={data.mission} before={seen.quests} />}
      {step === 'chest' && <ChestScreen xpToday={xpToday} total={profile?.points ?? xpToday} taps={taps} open={chestOpen} onTap={press} streak={streak} earned={Math.max(0, chestLevel) as ChestLevel} combo={combo} />}
      </SkipContext.Provider>
      </BeatLayer>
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
            {chestClosed ? (taps < CHEST_TAPS - 1 ? t('Tap! Tap!') : t('Tap to open!')) : claim ? t('Claim reward') : step === 'badge' ? t('Equip & continue') : t('Continue')}
          </motion.button>
        </motion.div>
      </div>
    </div>
  );
};
