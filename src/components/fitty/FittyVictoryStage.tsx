import React, { useEffect, useRef } from 'react';
import { useBackHandler } from '../../lib/backButton';
import { haptic } from '../../lib/haptics';
import { useTheme } from '../../hooks/useTheme';
import { t } from '../../i18n/i18n';
import { FittyCharacter } from './FittyCharacter';
import { tierForStreak } from './fittyTier';
import type { FittyTaskKind } from './fittyVictory';

export interface FittyVictoryStageProps {
  kind: FittyTaskKind;
  streak: number;
  onClose: () => void;
}

/** Long enough to see both jumps and read the line, then get out of the way. */
const AUTO_CLOSE_MS = 4500;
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

/** Full-screen win moment: Fitty jumps, one line, one button. */
export const FittyVictoryStage: React.FC<FittyVictoryStageProps> = ({ kind, streak, onClose }) => {
  const { theme } = useTheme();
  useBackHandler(true, onClose);
  const button = useRef<HTMLButtonElement | null>(null);
  useEffect(() => { void haptic('success'); }, []);
  useEffect(() => {
    const timer = window.setTimeout(onClose, AUTO_CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [onClose]);
  // A real modal: focus its one control, keep Tab on it, Escape closes, and the
  // page behind does not scroll.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    button.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab') { e.preventDefault(); button.current?.focus(); }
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
      className="fixed inset-0 z-[160] touch-none flex flex-col items-center bg-surface px-6 pb-8 fitty-victory-in"
    >
      <div className="flex-1 min-h-0 flex flex-col items-center justify-center">
        <div className="fitty-victory-jump" style={{ width: 'min(72vw, 300px, 40dvh)', aspectRatio: '420 / 460' }}>
          <FittyCharacter
            charge="full"
            tier={tierForStreak(streak)}
            move="victory"
            face="excited"
            theme={theme}
            shardBurst
            className="w-full h-full"
          />
        </div>
        <p className="mt-8 font-display text-3xl font-bold text-white text-center tabular-nums">{title}</p>
        <p className="mt-2 text-sm text-text-dim text-center">{line}</p>
      </div>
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
