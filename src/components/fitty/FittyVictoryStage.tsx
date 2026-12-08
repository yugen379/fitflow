import React, { useEffect } from 'react';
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
  useEffect(() => { void haptic('success'); }, []);
  const { title, line } = copyFor(kind, streak);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid="fitty-victory"
      data-kind={kind}
      className="fixed inset-0 z-[110] flex flex-col items-center bg-surface px-6 pb-8 fitty-victory-in"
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
      <button type="button" onClick={onClose} className="btn-3d h-12 w-full max-w-xs shrink-0">
        {t('Continue')}
      </button>
    </div>
  );
};

/** Meals are logged many times a day: a small card that blocks nothing. */
export const FittyMealCard: React.FC<{ streak: number; onClose: () => void }> = ({ streak, onClose }) => {
  const { theme } = useTheme();
  const { title, line } = copyFor('meal', streak);

  return (
    <button
      type="button"
      onClick={onClose}
      data-testid="fitty-meal-card"
      className="fixed bottom-56 left-4 right-4 z-[100] mx-auto max-w-sm flex items-center gap-3 rounded-[10px] bg-surface border border-white/[0.08] px-3 py-2 text-left fitty-victory-in"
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
    </button>
  );
};
