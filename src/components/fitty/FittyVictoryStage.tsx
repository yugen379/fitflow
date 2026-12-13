import { Share2, Volume2, VolumeX } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBackHandler } from '../../lib/backButton';
import { haptic } from '../../lib/haptics';
import { t } from '../../i18n/i18n';
import { tierForStreak, tierSuitFilter } from './fittyTier';
import victorySrc from '../../assets/fitty/video/fitty-victory-v3.mp4';
import victoryStill from '../../assets/fitty/video/fitty-victory-end.webp';
import { BurstClip } from './BurstClip';
import type { FittyTaskKind } from './fittyVictory';
import { useAuth } from '../../hooks/useAuth';
import { dayKey } from '../../services/retentionUtils';
import { QuestScreen, StatsScreen, StreakScreen } from './WinScreens';
import { isPerfectWeek } from './PerfectWeekBar';
import { CHEST_CLOSE_MS, CHEST_TAPS, ChestScreen, QUEST_RATTLE_MS, QUEST_SETTLE_MS, type ChestLevel, type Combo } from './ChestScreen';
import { warmRive } from './celebrate/rive/RiveAsset';
import { claimFullDay, comboToday } from '../../services/xpService';
import { questClaim } from './winPrefetch';
import { loadCatStreak, type CatKind, type CatStreak } from './celebrate/categoryStreaks';
import { CategoryStreakScreen } from './celebrate/CategoryStreakScreen';
import { BadgeScreen } from './celebrate/BadgeScreen';
import { QuestStrip, SummaryScreen } from './WinScreens';
import type { ChestTier } from './ChestScreen';

const asCombo = (m: number): Combo => (m >= 10 ? 10 : m >= 5 ? 5 : 1);
import { XpCharge } from './XpCharge';
import { loadWinData, type WinData } from './winData';
import { winStatsFor } from './winStats';
import { motion } from 'motion/react';
import { isSkipTap, PRESS, SkipContext, SPRING, springAt } from './celebrate/motionKit';
import { say, SOUND_KEY, sfx, soundChanged, soundWanted } from './winSfx';
import { speakThrough } from './voiceChannel';
import champVoice from '../../assets/fitty/voice/champ.mp3';

export interface FittyVictoryStageProps {
  kind: FittyTaskKind;
  streak: number;
  onClose: () => void;
}

/** Close shortly after the jump lands; the cap covers a video that never ends. */
const AFTER_VIDEO_MS = 800;
const STILL_CLOSE_MS = 4500;
const MAX_OPEN_MS = 14000; // the clip is 10s, at its real speed
/** Later wins the same day: a 1.4s hit instead of the full clip (Duolingo keeps every win short). */
const QUICK_MS = 1400;
/** The summary's last counter lands and pops by then (cards 0.55 s + 2 x 90 ms, roll, 1.2 pop). */
const SUMMARY_SETTLE_MS = 1900;

/**
 * Vibration cues, in seconds of the clip: crouch, launch, burst at the top, landing slam, fist.
 * The clip is the owner's own video, untouched and played at 1x (owner, 2026-12-12: "I want
 * it to be the normal speed"); these are its own timings.
 */
const CUES: ReadonlyArray<readonly [number, 'light' | 'medium' | 'heavy']> = [
  [0.6, 'light'], [0.85, 'light'], [1.2, 'heavy'], [1.45, 'medium'], [2.2, 'heavy'], [2.4, 'heavy'],
  [2.8, 'medium'], [4.6, 'heavy'], [4.8, 'heavy'], [5.2, 'medium'], [8.4, 'light'],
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
const QUEST_TIER: Record<CatKind, ChestTier> = { workout: 'bronze', meal: 'silver', steps: 'gold' };
const asCat = (k: FittyTaskKind): CatKind | null => (k === 'workout' || k === 'meal' || k === 'steps' ? k : null);
/** Opened by GrandFinaleHost: today's mission is complete. */
export const GRAND_FINALE_EVENT = 'fitty:grand-finale';
const readNumber = (key: string): number | null => {
  try { const v = localStorage.getItem(key); return v === null ? null : Number(v); } catch { return null; }
};
const read = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string): void => { try { localStorage.setItem(key, value); } catch { /* private mode */ } };

const shareWin = async (text: string): Promise<void> => {
  try {
    if (Capacitor.isNativePlatform()) {
      const { Share } = await import('@capacitor/share');
      await Share.share({ text });
    } else await navigator.share?.({ text });
  } catch { /* the user closed the share sheet */ }
};

/** Fetches the clip ahead of the first win (web only; the app has it on disk). */
export const warmVictoryMedia = (): void => {
  const saving = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
  if (Capacitor.isNativePlatform() || saving || !navigator.serviceWorker?.controller) return;
  void fetch(victorySrc).catch(() => {});
  void fetch(victoryStill).catch(() => {});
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

/** The jump itself, with the owner's video and its own sound. Reduced motion, or a video that cannot play, shows the final pose. */
const VictoryClip: React.FC<{ streak: number; onEnded: () => void; still: boolean; onFail: () => void; sound: boolean; onVoiced: () => void }> = ({ streak, onEnded, still, onFail, sound, onVoiced }) => {
  const filter = tierSuitFilter(tierForStreak(streak), 'full', 'dark');
  const style: React.CSSProperties = { width: '100%', height: '100%', objectFit: 'cover', filter };
  const video = useRef<HTMLVideoElement | null>(null);
  const soundOn = useRef(sound);
  soundOn.current = sound;
  const voiced = useRef(onVoiced);
  voiced.current = onVoiced;
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    // A cleanup that ran before (React's dev double-run) unloaded the element:
    // put the clip back instead of falling to the still.
    if (!v.getAttribute('src')) {
      v.muted = !soundOn.current;
      v.src = victorySrc;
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
  }, [onFail, still]);
  // Follow the footage frame by frame, so each buzz lands with the picture.
  useEffect(() => {
    if (still) return;
    let next = 0;
    let frame = 0;
    const tick = () => {
      const now = video.current?.currentTime ?? 0;
      let due: 'light' | 'medium' | 'heavy' | null = null;
      while (next < CUES.length && now >= CUES[next][0]) { due = CUES[next][1]; next += 1; }
      if (due) void haptic(due);
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [still]);

  return (
    <div className="relative h-full max-w-full" style={{ aspectRatio: '9 / 16' }}>
      {still ? (
        <img src={victoryStill} alt="" style={style} data-testid="fitty-victory-still" />
      ) : (
        <video ref={video} src={victorySrc} muted={!sound} playsInline autoPlay preload="auto" disablePictureInPicture
          onEnded={onEnded} onError={onFail}
          style={style} data-testid="fitty-victory-video" />
      )}
      {/* melts the footage's edges into the black screen */}
      <div className="absolute inset-0" style={{ boxShadow: 'inset 0 0 28px 14px #000' }} />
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

  useBackHandler(true, onClose);
  // the three Rive files and the runtime, while the jump plays (the idle warm-up may not have run yet)
  useEffect(() => { if (cat) warmRive(); }, [cat]);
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
  // With no footage to follow, one buzz says the same thing.
  useEffect(() => { if ((still || quick) && step === 'clip') { void haptic('success'); if (quick) sfx.chime(); } }, [still, quick, step]);
  // The jump moves on by itself; the reward screens wait for the user.
  useEffect(() => {
    if (step !== 'clip') return;
    if (!quick) write(`ff_win_clip_${uid}`, today);
    const wait = quick ? QUICK_MS : ended ? AFTER_VIDEO_MS : still ? STILL_CLOSE_MS : MAX_OPEN_MS;
    const timer = window.setTimeout(advance, wait);
    return () => window.clearTimeout(timer);
  }, [step, advance, still, ended, quick, uid, today]);
  // A real modal: focus its main control, keep Tab inside, Escape closes, and
  // the page behind does not scroll.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = overflow; before?.focus?.(); };
  }, []);
  useEffect(() => { button.current?.focus(); }, [step]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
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
  // The quest chest opens by itself once the quest bar has filled and the chest is on
  // screen (spec: bar fills, chest drops in, rattles, lid pops), then its Energy hovers
  // until Continue. The rattle's sound and tap land with the chest's `shake`; the lid's
  // sound lands 150 ms after `open`, on the frame the lid snaps up.
  const [questOpenAt, setQuestOpenAt] = useState(0);
  const [questArt, setQuestArt] = useState(false);
  const [questRattle, setQuestRattle] = useState(false);
  const questStart = useRef(0);
  useEffect(() => { if (step === 'quest' && !questStart.current) questStart.current = Date.now(); }, [step]);
  const onQuestArt = useCallback(() => setQuestArt(true), []);
  useEffect(() => {
    if (step !== 'quest' || questOpenAt) return;
    const openNow = () => {
      setQuestOpenAt(Date.now());
      window.setTimeout(() => { sfx.open(); }, 150);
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
    // 1.1 s for the quest bar, and never before the chest has landed and settled
    const wait = Math.max(1100 - (Date.now() - questStart.current), QUEST_SETTLE_MS);
    const id = window.setTimeout(() => { setQuestRattle(true); sfx.shake(); void haptic('heavy'); }, wait);
    return () => window.clearTimeout(id);
  }, [step, still, skipped, questOpenAt, questArt, questRattle]);
  const onBackgroundTap = (e: React.MouseEvent) => {
    if (skipped || !isSkipTap(e.target)) return;
    // the jump has no settled pose of its own: skipping it moves on
    if (step === 'clip') { advance(); return; }
    // a closed chest waits for its own taps
    if (chestClosed) return;
    setSkippedStep(step);
  };
  const press = () => {
    if (Date.now() - movedAt.current < 600) return;
    if (step === 'quest') {
      // Continue: the hovering balls fly to the counter; the next page follows when they land.
      if (!questOpenAt || (!skipped && Date.now() - questOpenAt < CHEST_CLOSE_MS) || fly) return;
      setFly(true);
      return;
    }
    // an opened chest finishes its reveal before a tap can leave it
    if (step === 'chest' && chestOpen && !skipped && Date.now() - movedAt.current < CHEST_CLOSE_MS) return;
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
    // the lid goes 150ms in, after the shake (its buzz is on the chest's own clock)
    window.setTimeout(() => { sfx.open(); }, 150);
  };
  const shareText = step === 'streak' ? `${t('{n} day streak!', { n: streak })} FitFlow` : `${title} FitFlow`;
  const canShare = (step === 'stats' || step === 'streak' || step === 'summary' || step === 'catStreak') && (Capacitor.isNativePlatform() || typeof navigator.share === 'function');

  return (
    <div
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
      {/* each screen slides in on the spring and its parts cascade in themselves (no
          whole-screen fade); a skip remounts it in its settled pose */}
      <SkipContext.Provider value={skipped}>
      <motion.div key={skipped && !LIVE_SKIP.has(step) ? `${step}:skipped` : step} className="flex w-full flex-1 min-h-0 flex-col items-center justify-center"
        initial={still || skipped ? false : { x: 28 }} animate={{ x: 0 }} transition={SPRING}>
      {step === 'clip' && (
        <>
          <div className="relative -mx-6 flex-1 min-h-0 self-stretch flex justify-center" data-quick={quick}>
            <VictoryClip streak={streak} sound={sound} still={still || quick} onFail={showStill} onEnded={() => setEnded(true)} onVoiced={() => setClipVoiced(true)} />
            {quick && !still && <BurstClip left="50%" top="55%" size="120%" filter={tierSuitFilter(tierForStreak(streak), 'full', 'dark')} />}
          </div>
          {/* inline colours: light mode recolours text-white, and this screen is always black */}
          <motion.p className="mt-2 font-display text-3xl font-bold text-center tabular-nums" style={{ color: '#fff' }}
            initial={still ? false : { opacity: 0, y: 14, scale: 0.8 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={springAt(0.15)}>{title}</motion.p>
          <motion.p className="mt-2 mb-5 text-sm text-center" style={{ color: 'rgba(255,255,255,0.72)' }}
            initial={still ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={springAt(0.24)}>{line}</motion.p>
        </>
      )}
      {step === 'summary' && cat && <SummaryScreen kind={cat} stats={stats} streak={streak} mission={data?.mission ?? null} cheer={kind === 'workout' && sound && !clipVoiced} />}
      {step === 'catStreak' && catData && <CategoryStreakScreen data={catData} masterIgnite={!seen.streak} />}
      {step === 'badge' && cat && catData && <BadgeScreen kind={cat} streak={catData.count} unlocked={!catData.everBadge} />}
      {step === 'quest' && cat && (
        <div className="flex w-full flex-1 min-h-0 flex-col items-center" data-testid="win-quest-chest" data-kind={cat}>
          <QuestStrip kind={cat} mission={data?.mission ?? null} meals={data?.meals ?? 0} still={still || skipped} />
          <ChestScreen xpToday={Math.max(xpToday, gained)} total={profile?.points ?? Math.max(xpToday, gained)} taps={questOpenAt ? CHEST_TAPS : 0} open={!!questOpenAt}
            streak={streak} earned={0} combo={1}
            reward={questReward ?? 0} tier={QUEST_TIER[cat]}
            rattle={questRattle} onArt={onQuestArt}
            flyNow={fly} onFlown={advance} />
        </div>
      )}
      {step === 'stats' && stats && <StatsScreen title={title} line={line} stats={stats} streak={streak} cheer={kind === 'workout' && sound && !clipVoiced} />}
      {step === 'charge' && <XpCharge gained={gained} total={profile?.points ?? gained} streak={streak} onDone={chargeDone} />}
      {step === 'streak' && (data ? <StreakScreen streak={streak} week={data.week} revived={revived} reward={rewardAhead} /> : <div className="flex-1" />)}
      {step === 'quests' && data?.mission && <QuestScreen mission={data.mission} before={seen.quests} />}
      {step === 'chest' && <ChestScreen xpToday={xpToday} total={profile?.points ?? xpToday} taps={taps} open={chestOpen} onTap={press} streak={streak} earned={Math.max(0, chestLevel) as ChestLevel} combo={combo} />}
      </motion.div>
      </SkipContext.Provider>
      {/* Pinned to the bottom so the success toast sits above it, not on it. */}
      {/* a skip shows it at once: it is never stuck waiting on an animation */}
      <motion.div key={`${chestOpen ? 'claim' : questOpenAt ? 'quest' : step === 'quest' ? 'wait' : 'bar'}${skipped ? ':now' : ''}`} className="flex w-full max-w-xs shrink-0 gap-3"
        initial={skipped ? false : chestOpen || questOpenAt ? { y: 90, opacity: 0 } : step === 'quest' ? { opacity: 0 } : false} animate={{ y: 0, opacity: step === 'quest' && !questOpenAt ? 0 : 1 }}
        transition={springAt(!skipped && (chestOpen || questOpenAt) ? CHEST_CLOSE_MS / 1000 : 0)}>
        {canShare && (
          <motion.button {...PRESS} ref={shareButton} type="button" onClick={() => void shareWin(shareText)} aria-label={t('Share')}
            className="flex h-[52px] w-14 shrink-0 items-center justify-center rounded-[10px]"
            style={{ color: '#fff', border: '1px solid rgba(255,255,255,0.24)' }}>
            <Share2 size={20} aria-hidden="true" />
          </motion.button>
        )}
        <motion.button {...PRESS} ref={button} type="button" onClick={press} className="btn-slab h-[52px] flex-1 uppercase tracking-wide" data-testid="fitty-victory-cta"
          disabled={locked} aria-disabled={locked} data-locked={locked ? 'true' : 'false'}
          style={{ opacity: locked ? 0.45 : 1, pointerEvents: locked ? 'none' : undefined }}>
          {chestClosed ? (taps < CHEST_TAPS - 1 ? t('Tap! Tap!') : t('Tap to open!')) : claim ? t('Claim reward') : step === 'badge' ? t('Equip & continue') : t('Continue')}
        </motion.button>
      </motion.div>
    </div>
  );
};
