import { Share2, Volume2, VolumeX } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBackHandler } from '../../lib/backButton';
import { haptic } from '../../lib/haptics';
import { useTheme } from '../../hooks/useTheme';
import { t } from '../../i18n/i18n';
import { FittyCharacter } from './FittyCharacter';
import { tierForStreak, tierSuitFilter } from './fittyTier';
import victorySrc from '../../assets/fitty/video/fitty-victory-v2.mp4';
import victoryStill from '../../assets/fitty/video/fitty-victory-end.webp';
import type { FittyTaskKind } from './fittyVictory';
import { useAuth } from '../../hooks/useAuth';
import { dayKey } from '../../services/retentionUtils';
import { CHEST_TAPS, ChestScreen, QuestScreen, StatsScreen, StreakScreen } from './WinScreens';
import { loadWinData, type WinData } from './winData';
import { winStatsFor } from './winStats';
import { motion } from 'motion/react';
import { say, SOUND_KEY, sfx, soundWanted } from './winSfx';
import jumpVoice from '../../assets/fitty/voice/jump.mp3';
import thanksVoice from '../../assets/fitty/voice/thanks.mp3';

export interface FittyVictoryStageProps {
  kind: FittyTaskKind;
  streak: number;
  onClose: () => void;
}

/** Close shortly after the jump lands; the cap covers a video that never ends. */
const AFTER_VIDEO_MS = 800;
const STILL_CLOSE_MS = 4500;
const MAX_OPEN_MS = 12000;
const MEAL_CLOSE_MS = 3000;

/** Vibration cues, in seconds of the clip: charge, launch, burst at the top, landing slam. */
const CUES: ReadonlyArray<readonly [number, 'light' | 'medium' | 'heavy']> = [
  [0.55, 'light'], [0.85, 'light'], [1.3, 'heavy'], [1.55, 'medium'], [2.35, 'heavy'], [2.55, 'heavy'],
  [2.9, 'medium'], [4.7, 'heavy'], [4.85, 'heavy'], [5.15, 'medium'],
];

const VOICE_AT_MS = 500;

type Step = 'clip' | 'stats' | 'streak' | 'quests' | 'chest';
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
  void fetch(jumpVoice).catch(() => {});
  void fetch(thanksVoice).catch(() => {});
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

/** The jump itself. Reduced motion, or a video that cannot play, shows the final pose. */
const VictoryClip: React.FC<{ streak: number; onEnded: () => void; still: boolean; onFail: () => void; sound: boolean }> = ({ streak, onEnded, still, onFail, sound }) => {
  const filter = tierSuitFilter(tierForStreak(streak), 'full', 'dark');
  const style: React.CSSProperties = { width: '100%', height: '100%', objectFit: 'cover', filter };
  const video = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    // AbortError only means the screen closed first. If sound is refused, play muted.
    v.play().catch((e: unknown) => {
      const name = (e as { name?: string })?.name;
      if (name === 'AbortError') return;
      if (name !== 'NotAllowedError') { onFail(); return; }
      v.muted = true;
      v.play().catch(onFail);
    });
  }, [onFail]);
  // "I have waited for this for a long time" over the jump, with the footage's own sound turned down.
  useEffect(() => {
    if (!sound) return;
    const v = () => video.current;
    const clip = v();
    if (clip) clip.volume = 0.35;
    const stop = say(jumpVoice, VOICE_AT_MS, () => { const el = v(); if (el) el.volume = 1; });
    return stop;
  }, [sound]);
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
          onEnded={onEnded} onError={onFail} style={style} data-testid="fitty-victory-video" />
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
export const FittyVictoryStage: React.FC<FittyVictoryStageProps> = ({ kind, streak, onClose }) => {
  const { profile } = useAuth();
  const uid = profile?.uid ?? '';
  const today = dayKey(new Date());
  const [still, setStill] = useState(() => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const [ended, setEnded] = useState(false);
  const showStill = useCallback(() => setStill(true), []);
  const [data, setData] = useState<WinData | null>(null);
  const [stats] = useState(() => (kind === 'workout' || kind === 'steps' ? winStatsFor(kind) : null));
  const [index, setIndex] = useState(0);
  const [taps, setTaps] = useState(0);
  const chestOpen = taps >= CHEST_TAPS;
  // This win is the one that brought a paused streak back.
  const [revived] = useState(() => read(`ff_streak_revived_${uid}`) === today);
  // Decided once, when the screen opens, so marking them seen cannot remove them.
  const [seen] = useState(() => ({
    streak: read(`ff_streak_screen_${uid}`) === today,
    chest: read(`ff_chest_${uid}`) === today,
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

  const baseline = readNumber(`ff_points_day_${uid}_${today}`);
  const xpToday = baseline === null ? 0 : Math.max(0, (profile?.points ?? 0) - baseline);
  const steps = useMemo<Step[]>(() => {
    if (kind === 'streak') return ['streak'];
    const list: Step[] = ['clip'];
    if (stats) list.push('stats');
    if (streak > 0 && (kind === 'evolve' || !seen.streak)) list.push('streak');
    if (kind !== 'evolve' && data?.mission) {
      list.push('quests');
      if (data.mission.complete && !seen.chest && xpToday > 0) list.push('chest');
    }
    return list;
  }, [kind, stats, streak, seen, data, xpToday]);
  const step = steps[Math.min(index, steps.length - 1)];
  const last = index >= steps.length - 1;
  const advance = useCallback(() => {
    if (last) onClose();
    else setIndex((n) => n + 1);
  }, [last, onClose]);

  useEffect(() => {
    if (step === 'streak' && data) {
      write(`ff_streak_screen_${uid}`, today);
      write(`ff_streak_revived_${uid}`, '');
    }
    if (step === 'quests' && data?.mission) {
      const pct = Object.fromEntries(data.mission.tasks.map((task) => [task.id, task.pct]));
      write(`ff_quest_seen_${uid}`, JSON.stringify({ day: today, pct }));
    }
  }, [step, data, uid, today]);

  useBackHandler(true, onClose);
  const button = useRef<HTMLButtonElement | null>(null);
  const soundButton = useRef<HTMLButtonElement | null>(null);
  const shareButton = useRef<HTMLButtonElement | null>(null);
  const [sound, setSound] = useState(soundWanted);
  const toggleSound = () => {
    setSound((on) => {
      write(SOUND_KEY, on ? 'off' : 'on');
      return !on;
    });
  };
  // With no footage to follow, one buzz says the same thing.
  useEffect(() => { if (still && step === 'clip') void haptic('success'); }, [still, step]);
  // The jump moves on by itself; the reward screens wait for the user.
  useEffect(() => {
    if (step !== 'clip') return;
    const wait = ended ? AFTER_VIDEO_MS : still ? STILL_CLOSE_MS : MAX_OPEN_MS;
    const timer = window.setTimeout(advance, wait);
    return () => window.clearTimeout(timer);
  }, [step, advance, still, ended]);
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
  const chestClosed = step === 'chest' && !chestOpen;
  const press = () => {
    if (!chestClosed) { advance(); return; }
    const next = taps + 1;
    setTaps(next);
    if (next < CHEST_TAPS) {
      sfx.tap(next - 1);
      void haptic('light');
      return;
    }
    write(`ff_chest_${uid}`, today);
    sfx.tap(next - 1);
    sfx.shake();
    void haptic('heavy');
    // the lid goes 150ms in, after the shake
    window.setTimeout(() => { sfx.open(); void haptic('success'); }, 150);
  };
  const shareText = step === 'streak' ? `${t('{n} day streak!', { n: streak })} FitFlow` : `${title} FitFlow`;
  const canShare = (step === 'stats' || step === 'streak') && (Capacitor.isNativePlatform() || typeof navigator.share === 'function');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid="fitty-victory"
      data-kind={kind}
      data-step={step}
      className="fixed inset-0 z-[160] touch-none flex flex-col items-center px-6 pb-8 fitty-victory-in"
      style={{ background: '#000' }}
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
      {step === 'clip' && (
        <>
          <div className="-mx-6 flex-1 min-h-0 self-stretch flex justify-center">
            <VictoryClip streak={streak} sound={sound} still={still} onFail={showStill} onEnded={() => setEnded(true)} />
          </div>
          {/* inline colours: light mode recolours text-white, and this screen is always black */}
          <p className="mt-2 font-display text-3xl font-bold text-center tabular-nums" style={{ color: '#fff' }}>{title}</p>
          <p className="mt-2 mb-5 text-sm text-center" style={{ color: 'rgba(255,255,255,0.72)' }}>{line}</p>
        </>
      )}
      {step === 'stats' && stats && <StatsScreen title={title} line={line} stats={stats} streak={streak} cheer={kind === 'workout' && sound} />}
      {step === 'streak' && (data ? <StreakScreen streak={streak} week={data.week} revived={revived} /> : <div className="flex-1" />)}
      {step === 'quests' && data?.mission && <QuestScreen mission={data.mission} before={seen.quests} />}
      {step === 'chest' && <ChestScreen xpToday={xpToday} total={profile?.points ?? xpToday} taps={taps} open={chestOpen} onTap={press} />}
      {/* Pinned to the bottom so the success toast sits above it, not on it. */}
      <motion.div key={chestOpen ? 'claim' : 'bar'} className="flex w-full max-w-xs shrink-0 gap-3"
        initial={chestOpen ? { y: 90, opacity: 0 } : false} animate={{ y: 0, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 380, damping: 20, delay: chestOpen ? 1.3 : 0 }}>
        {canShare && (
          <button ref={shareButton} type="button" onClick={() => void shareWin(shareText)} aria-label={t('Share')}
            className="flex h-12 w-14 shrink-0 items-center justify-center rounded-[10px]"
            style={{ color: '#fff', border: '1px solid rgba(255,255,255,0.24)' }}>
            <Share2 size={20} aria-hidden="true" />
          </button>
        )}
        <button ref={button} type="button" onClick={press} className="btn-slab h-[52px] flex-1">
          {chestClosed ? t('Tap to open!') : t('Continue')}
        </button>
      </motion.div>
    </div>
  );
};

/** Meals are logged many times a day: a small card that blocks nothing. */
export const FittyMealCard: React.FC<{ streak: number; onClose: () => void }> = ({ streak, onClose }) => {
  const { theme } = useTheme();
  const { title, line } = copyFor('meal', streak);
  useEffect(() => {
    const timer = window.setTimeout(onClose, MEAL_CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [onClose]);

  // Taps pass straight through: the card sits over the log buttons.
  return (
    <div
      role="status"
      data-testid="fitty-meal-card"
      className="pointer-events-none fixed bottom-56 left-4 right-4 z-[100] mx-auto max-w-sm flex items-center gap-3 rounded-[10px] bg-surface border border-white/[0.08] px-3 py-2 text-left fitty-victory-in"
    >
      <span className="fitty-victory-jump block shrink-0" style={{ width: 64, aspectRatio: '420 / 460' }}>
        <FittyCharacter
          charge="full"
          tier={tierForStreak(streak)}
          move="victory"
          face="excited"
          theme={theme}
          className="w-full h-full"
        />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-white">{title}</span>
        <span className="block text-xs text-text-dim">{line}</span>
      </span>
    </div>
  );
};
