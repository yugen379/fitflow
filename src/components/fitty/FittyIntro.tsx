import React, { useCallback, useEffect, useRef, useState } from 'react';
import introUrl from '../../assets/fitty/fitty-intro.mp4';
import introPosterUrl from '../../assets/fitty/fitty-intro-poster.webp';
import { useAuth } from '../../hooks/useAuth';
import { useBackHandler } from '../../lib/backButton';
import { prefersReducedMotion } from '../../lib/motion';
import { dayKey, daysBetweenKeys } from '../../services/retentionUtils';
import { t } from '../../i18n/i18n';
import { FittyErrorBoundary } from './FittyCharacter';
import { FittyCinematic } from './FittyCinematic';
import { tierForStreak } from './fittyTier';
import { setIntroOpen } from './fittyVictory';
import { resolveFittyCharge, type FittyChargeLevel } from './fittyCharge';
import { selectGreetingLine } from './fittyLines';
import {
  INTRO_START_LIMIT_MS,
  decideLaunchIntro,
  getIntroTimings,
  markLaunchPlayed,
  nextGreetingState,
  presentationForState,
  type FittyState,
} from './fittyStateMachine';

export interface FittyIntroProps {
  /** Override for standalone preview/testing; omit in production App.tsx mount. */
  forcePlay?: boolean;
  /** Optional charge override for preview/testing. */
  overrideCharge?: FittyChargeLevel | null;
  /** Optional streak override for preview/testing. */
  overrideStreak?: number | null;
  /** Optional missed days override for preview/testing. */
  overrideMissedDays?: number | null;
  /** Optional goal-done override for preview/testing. */
  overrideGoalDone?: boolean;
  /** Optional first-ever launch override for preview/testing. */
  overrideFirstLaunch?: boolean;
  /** Optional hour override (0..23) for testing morning/afternoon/evening lines. */
  overrideHour?: number | null;
  /** Optional broken-image test trigger. */
  forceImageError?: boolean;
  onDone?: () => void;
}

/** His last picture stays this long before the fade. */
const HOLD_MS = 700;

const FittyIntroInner: React.FC<FittyIntroProps> = ({
  forcePlay = false,
  overrideCharge = null,
  overrideStreak = null,
  overrideMissedDays = null,
  overrideGoalDone = false,
  overrideFirstLaunch,
  overrideHour = null,
  forceImageError = false,
  onDone,
}) => {
  const { profile, loading: authLoading } = useAuth();
  const today = dayKey(new Date());
  const reduced = prefersReducedMotion();

  const decisionRef = useRef(
    forcePlay
      ? {
          variant: reduced ? ('reduced' as const) : ('full' as const),
          isFirstEverLaunch: Boolean(overrideFirstLaunch),
          lastLine: null as string | null,
        }
      : decideLaunchIntro(
          today,
          reduced,
          typeof localStorage !== 'undefined' ? localStorage : null,
          typeof sessionStorage !== 'undefined' ? sessionStorage : null,
        ),
  );

  const [visible, setVisible] = useState(() => decisionRef.current.variant !== 'skip');
  const [state, setState] = useState<FittyState>(() =>
    decisionRef.current.variant === 'reduced' ? 'talk' : 'enter',
  );
  const [ended, setEnded] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const [videoFailed, setVideoFailed] = useState(false);
  const swipeStartY = useRef<number | null>(null);
  const dismissedRef = useRef(false);
  useEffect(() => {
    setIntroOpen(visible);
    return () => setIntroOpen(false);
  }, [visible]);
  const useFastCinematic =
    !reduced &&
    decisionRef.current.variant === 'full' &&
    !videoFailed &&
    !forceImageError;

  // Live streak from the SAME source Home's header flame reads (`profile.streak`)
  const liveStreak = overrideStreak ?? (profile?.streak ?? 0);
  const lastActiveDay = (profile as any)?.lastActiveDay as string | undefined;
  const computedMissed =
    overrideMissedDays !== null
      ? overrideMissedDays
      : lastActiveDay
        ? Math.max(0, daysBetweenKeys(lastActiveDay, today) ?? 0)
        : 0;

  const chargeSnapshot = resolveFittyCharge({
    streak: liveStreak,
    workoutsToday: 0,
    workoutMinutes: 0,
  });
  const activeCharge: FittyChargeLevel = overrideCharge ?? chargeSnapshot.level;

  const greeting = selectGreetingLine({
    isFirstEverLaunch: overrideFirstLaunch ?? decisionRef.current.isFirstEverLaunch,
    daysSinceLastActive: computedMissed,
    goalDoneToday: overrideGoalDone,
    streak: liveStreak,
    hour: overrideHour ?? new Date().getHours(),
    chargeLevel: activeCharge,
    lastLine: decisionRef.current.lastLine,
  });

  const spokenLine = greeting.line;

  const dismiss = useCallback(() => {
    if (dismissedRef.current) return;
    dismissedRef.current = true;
    if (!forcePlay) {
      markLaunchPlayed(
        today,
        spokenLine,
        typeof localStorage !== 'undefined' ? localStorage : null,
        typeof sessionStorage !== 'undefined' ? sessionStorage : null,
      );
    }
    setVisible(false);
    onDone?.();
  }, [forcePlay, onDone, spokenLine, today]);

  useBackHandler(visible, () => {
    dismiss();
    return true;
  });

  // The film leads, not a clock: it plays to its end at its real speed. The clock only guards against a film that
  // never starts, or never ends.
  const timings = getIntroTimings('full');
  const playing = visible && useFastCinematic;
  useEffect(() => {
    if (!playing) return;
    const start = window.setTimeout(() => {
      if (!((rootRef.current?.querySelector('video')?.currentTime ?? 0) > 0)) dismiss();
    }, INTRO_START_LIMIT_MS);
    const cap = window.setTimeout(dismiss, timings.hardLimitMs);
    return () => { window.clearTimeout(start); window.clearTimeout(cap); };
  }, [playing, dismiss, timings.hardLimitMs]);

  // He stands for a moment, then the app fades in. Until the account is known his last picture stays.
  useEffect(() => {
    if (!ended || authLoading) return;
    const fade = window.setTimeout(() => setState('exit'), HOLD_MS);
    const done = window.setTimeout(dismiss, HOLD_MS + timings.exitMs);
    return () => { window.clearTimeout(fade); window.clearTimeout(done); };
  }, [ended, authLoading, dismiss, timings.exitMs]);

  // Owner (2026-12-10): only the owner's Gemini video, never the cut-out
  // puppet. A same-day reopen, reduced motion or a failed video opens the app
  // straight away instead.
  useEffect(() => {
    if (visible && !useFastCinematic) dismiss();
  }, [visible, useFastCinematic, dismiss]);

  if (!visible || !useFastCinematic) return null;

  const pres = presentationForState(state, activeCharge, {
    goalDoneToday: overrideGoalDone,
    streak: liveStreak,
    isFirstEverLaunch: overrideFirstLaunch ?? decisionRef.current.isFirstEverLaunch,
  });

  // The film melts into this colour, in the light theme too.
  const bgStyle: React.CSSProperties = {
    backgroundColor: '#04060A',
    opacity: state === 'exit' ? 0 : 1,
    transition: `opacity ${timings.exitMs}ms ease-out`,
  };

  return (
    <div
      ref={rootRef}
      data-testid="fitty-intro"
      data-state={state}
      data-charge={activeCharge}
      data-variant={decisionRef.current.variant}
      role="dialog"
      aria-label={t('Fitty greeting')}
      style={bgStyle}
      onClick={dismiss}
      onPointerDown={(e) => {
        swipeStartY.current = e.clientY;
      }}
      onPointerUp={(e) => {
        if (swipeStartY.current !== null && Math.abs(e.clientY - swipeStartY.current) > 36) {
          dismiss();
        }
        swipeStartY.current = null;
      }}
      className="fixed inset-0 z-[120] select-none"
    >
      {/* As wide as the screen and never cropped: all of him fits on every phone. */}
      <FittyCinematic
        src={introUrl}
        poster={introPosterUrl}
        variant="fast"
        charge={activeCharge}
        theme="dark"
        tier={tierForStreak(liveStreak)}
        muted={true}
        onTimeUpdate={(sec) => {
          if (sec * 1000 >= timings.enterMs && state === 'enter') {
            setState(nextGreetingState({ daysSinceLastActive: computedMissed, goalDoneToday: overrideGoalDone, streak: liveStreak }));
          }
        }}
        onEnded={() => setEnded(true)}
        onError={() => setVideoFailed(true)}
      />
      <div
        className="absolute inset-x-0 bottom-0 px-6 flex flex-col items-center gap-3"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 16px)' }}
      >
        {pres.showBubble && (
          <p
            data-testid="fitty-speech-pill"
            className="fitty-bubble-enter px-4 py-2 rounded-full bg-surface-2/90 border border-white/[0.12] text-sm font-semibold text-white text-center max-w-[300px]"
          >
            {spokenLine}
          </p>
        )}
        <button
          type="button"
          data-testid="fitty-skip-btn"
          onClick={(e) => {
            e.stopPropagation();
            dismiss();
          }}
          className="min-h-[48px] px-5 rounded-full text-xs font-semibold"
          style={{ color: 'rgba(255,255,255,0.65)' }}
        >
          {t('Tap anywhere to skip')}
        </button>
      </div>
    </div>
  );
};

export const FittyIntro: React.FC<FittyIntroProps> = (props) => (
  <FittyErrorBoundary onFail={props.onDone}>
    <FittyIntroInner {...props} />
  </FittyErrorBoundary>
);

export default FittyIntro;
