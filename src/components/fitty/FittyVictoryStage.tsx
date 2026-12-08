import { Volume2, VolumeX } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useBackHandler } from '../../lib/backButton';
import { haptic } from '../../lib/haptics';
import { useTheme } from '../../hooks/useTheme';
import { t } from '../../i18n/i18n';
import { FittyCharacter } from './FittyCharacter';
import { tierForStreak, tierSuitFilter } from './fittyTier';
import victorySrc from '../../assets/fitty/video/fitty-victory-sound.mp4';
import victoryStill from '../../assets/fitty/video/fitty-victory-end.webp';
import type { FittyTaskKind } from './fittyVictory';

export interface FittyVictoryStageProps {
  kind: FittyTaskKind;
  streak: number;
  onClose: () => void;
}

/** Close shortly after the jump lands; the cap covers a video that never ends. */
const AFTER_VIDEO_MS = 800;
const STILL_CLOSE_MS = 4500;
const MAX_OPEN_MS = 13000;

/** Vibration cues, in seconds of the clip: charge, launch, burst at the top, landing slam. */
const CUES: ReadonlyArray<readonly [number, 'light' | 'medium' | 'heavy']> = [
  [1.5, 'light'], [2.0, 'light'], [2.35, 'medium'], [2.75, 'heavy'], [3.05, 'heavy'], [3.35, 'medium'],
  [3.7, 'medium'], [6.35, 'heavy'], [6.5, 'heavy'], [6.75, 'medium'],
];
const SOUND_KEY = 'ff_victory_sound';
const soundWanted = (): boolean => {
  try { return localStorage.getItem(SOUND_KEY) !== 'off'; } catch { return true; }
};
const MEAL_CLOSE_MS = 3000;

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

/** Full-screen win moment: Fitty jumps, one line, one button. */
export const FittyVictoryStage: React.FC<FittyVictoryStageProps> = ({ kind, streak, onClose }) => {
  useBackHandler(true, onClose);
  const [still, setStill] = useState(() => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const [ended, setEnded] = useState(false);
  const showStill = useCallback(() => setStill(true), []);
  const button = useRef<HTMLButtonElement | null>(null);
  const soundButton = useRef<HTMLButtonElement | null>(null);
  const [sound, setSound] = useState(soundWanted);
  const toggleSound = () => {
    setSound((on) => {
      try { localStorage.setItem(SOUND_KEY, on ? 'off' : 'on'); } catch { /* private mode */ }
      return !on;
    });
  };
  // With no footage to follow, one buzz says the same thing.
  useEffect(() => { if (still) void haptic('success'); }, [still]);
  useEffect(() => {
    const wait = ended ? AFTER_VIDEO_MS : still ? STILL_CLOSE_MS : MAX_OPEN_MS;
    const timer = window.setTimeout(onClose, wait);
    return () => window.clearTimeout(timer);
  }, [onClose, still, ended]);
  // A real modal: focus its one control, keep Tab on it, Escape closes, and the
  // page behind does not scroll.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    button.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab') {
        e.preventDefault();
        (document.activeElement === button.current ? soundButton : button).current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      before?.focus?.();
    };
  }, [onClose]);
  const { title, line } = copyFor(kind, streak);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid="fitty-victory"
      data-kind={kind}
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
      <div className="-mx-6 flex-1 min-h-0 self-stretch flex justify-center">
        <VictoryClip streak={streak} sound={sound} still={still} onFail={showStill} onEnded={() => setEnded(true)} />
      </div>
      {/* inline colours: light mode recolours text-white, and this screen is always black */}
      <p className="mt-2 font-display text-3xl font-bold text-center tabular-nums" style={{ color: '#fff' }}>{title}</p>
      <p className="mt-2 mb-5 text-sm text-center" style={{ color: 'rgba(255,255,255,0.72)' }}>{line}</p>
      {/* Pinned to the bottom so the success toast sits above it, not on it. */}
      <button ref={button} type="button" onClick={onClose} className="btn-3d h-12 w-full max-w-xs shrink-0">
        {t('Continue')}
      </button>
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
