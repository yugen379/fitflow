import React, { useCallback, useEffect, useRef, useState } from 'react';
import cinematicFastUrl from '../../assets/fitty/fitty-intro-fast-9x16.mp4';
import { useAuth } from '../../hooks/useAuth';
import { useTheme } from '../../hooks/useTheme';
import { useBackHandler } from '../../lib/backButton';
import { prefersReducedMotion } from '../../lib/motion';
import { dayKey, daysBetweenKeys } from '../../services/retentionUtils';
import { t } from '../../i18n/i18n';
import { FittyCharacter, FittyErrorBoundary } from './FittyCharacter';
import { FittyCinematic } from './FittyCinematic';
import { tierForStreak } from './fittyTier';
import { setIntroOpen } from './fittyVictory';
import { resolveFittyCharge, type FittyChargeLevel } from './fittyCharge';
import { getTapReactionPool, pickNonRepeating, selectGreetingLine } from './fittyLines';
import {
  INTRO_HARD_LIMIT_MS,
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
  const { theme } = useTheme();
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
  const [tapCount, setTapCount] = useState(0);
  const [look, setLook] = useState({ x: 0, y: 0 });
  const [customLine, setCustomLine] = useState<string | null>(null);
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

  const spokenLine = customLine ?? greeting.line;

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

  // Drive the intro state machine with a strict <= 2.5s hard ceiling
  useEffect(() => {
    if (!visible) return;
    const variant = decisionRef.current.variant;
    const timings = getIntroTimings(variant);
    const timers: number[] = [];

    const hardCap = window.setTimeout(() => {
      dismiss();
    }, Math.min(timings.hardLimitMs || INTRO_HARD_LIMIT_MS, INTRO_HARD_LIMIT_MS));
    timers.push(hardCap);

    if (variant === 'reduced') {
      timers.push(window.setTimeout(() => setState('exit'), timings.talkMs));
      timers.push(window.setTimeout(() => dismiss(), timings.talkMs + timings.exitMs));
    } else {
      const greetingState = nextGreetingState({
        daysSinceLastActive: computedMissed,
        goalDoneToday: overrideGoalDone,
        streak: liveStreak,
      });
      timers.push(window.setTimeout(() => setState('wave'), timings.enterMs));
      timers.push(window.setTimeout(() => setState(greetingState), timings.enterMs + timings.waveMs));
      const exitAt = timings.enterMs + timings.waveMs + timings.talkMs;
      timers.push(window.setTimeout(() => setState('exit'), exitAt));
      timers.push(
        window.setTimeout(() => {
          // Leave as soon as BOTH Fitty greeted AND app auth is ready (hardCap guarantees <= 2.5s)
          if (!authLoading || variant === 'short') dismiss();
        }, exitAt + timings.exitMs),
      );
    }

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [visible, authLoading, computedMissed, dismiss, liveStreak, overrideGoalDone]);

  // If exit finished while authLoading was still true, dismiss the instant auth resolves
  useEffect(() => {
    if (visible && state === 'exit' && !authLoading) {
      const id = window.setTimeout(() => dismiss(), 140);
      return () => window.clearTimeout(id);
    }
  }, [visible, state, authLoading, dismiss]);

  if (!visible) return null;

  const pres = presentationForState(state, activeCharge, {
    goalDoneToday: overrideGoalDone,
    streak: liveStreak,
    isFirstEverLaunch: overrideFirstLaunch ?? decisionRef.current.isFirstEverLaunch,
  });

  const handleFittyTap = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = tapCount + 1;
    setTapCount(next);
    setState('tapped');
    setCustomLine(pickNonRepeating(getTapReactionPool(), spokenLine, next));
  };

  // Match index.html inline splash background verbatim for zero Android/PWA flash
  const bgStyle: React.CSSProperties = {
    backgroundColor: theme === 'light' ? '#F4F6FB' : '#06070A',
    paddingTop: 'env(safe-area-inset-top)',
    paddingBottom: 'env(safe-area-inset-bottom)',
  };

  return (
    <div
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
      onPointerMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
        const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
        setLook({ x: Math.max(-1, Math.min(1, nx)), y: Math.max(-1, Math.min(1, ny)) });
      }}
      onPointerUp={(e) => {
        if (swipeStartY.current !== null && Math.abs(e.clientY - swipeStartY.current) > 36) {
          dismiss();
        }
        swipeStartY.current = null;
      }}
      className="fixed inset-0 z-[120] flex flex-col items-center justify-center px-6 select-none"
    >
      {/* Full-fit 9:16 fast cinematic on cold start (<= 2.5s cap, muted), with automatic 12-layer puppet fallback */}
      {useFastCinematic ? (
        <div
          className="relative flex flex-col items-center justify-center w-full h-full max-w-[420px]"
          style={{ aspectRatio: '9 / 16', maxHeight: '100dvh' }}
        >
          <div className="absolute inset-0">
            <FittyCinematic
              src={cinematicFastUrl}
              variant="fast"
              charge={activeCharge}
              theme={theme}
              tier={tierForStreak(liveStreak)}
              muted={true}
              onEnded={() => {
                if (!authLoading) dismiss();
              }}
              onError={() => setVideoFailed(true)}
            />
          </div>

          <div className="relative z-10 mt-auto mb-4 px-4 flex flex-col items-center gap-3">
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
              className="min-h-[48px] px-5 rounded-full text-xs font-semibold text-text-dim"
            >
              {t('Tap anywhere to skip')}
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Simple pill speech bubble (NO card inside a card) */}
          <div className="min-h-[44px] mb-3 flex items-center justify-center">
            {pres.showBubble && (
              <p
                data-testid="fitty-speech-pill"
                className="fitty-bubble-enter px-4 py-2 rounded-full bg-surface-2 border border-white/[0.10] text-sm font-semibold text-white text-center max-w-[300px]"
              >
                {spokenLine}
              </p>
            )}
          </div>

          {/* Centred Fitty — ~45% of phone screen height, NO box around Fitty */}
          <div
            style={{ height: '45dvh', maxHeight: 360, minHeight: 220, aspectRatio: '420 / 460', overflow: 'visible' }}
            className="flex items-center justify-center"
          >
            <FittyCharacter
              charge={activeCharge}
              move={pres.move}
              face={pres.face}
              theme={theme}
              tier={tierForStreak(liveStreak)}
              shardBurst={pres.shardBurst}
              lookX={look.x}
              lookY={look.y}
              moveKey={tapCount}
              interactive={true}
              onTap={handleFittyTap}
              onImageError={dismiss}
              forceImageError={forceImageError}
              className="w-full h-full"
            />
          </div>

          <button
            type="button"
            data-testid="fitty-skip-btn"
            onClick={(e) => {
              e.stopPropagation();
              dismiss();
            }}
            className="mt-6 min-h-[48px] px-5 rounded-full text-xs font-semibold text-text-dim"
          >
            {t('Tap anywhere to skip')}
          </button>
        </>
      )}
    </div>
  );
};

export const FittyIntro: React.FC<FittyIntroProps> = (props) => (
  <FittyErrorBoundary onFail={props.onDone}>
    <FittyIntroInner {...props} />
  </FittyErrorBoundary>
);

export default FittyIntro;
