import React, { useMemo } from 'react';
import {
  resolveFittyCharge,
  type FittyChargeSnapshot,
  type HomeRecoveryInput,
} from './fittyCharge';

/**
 * Reusable read-only hook for any future FitFlow screen that wants Fitty's live
 * charge level derived from Home's recoveryScore / today's activity.
 */
export const useFittyCharge = (input?: HomeRecoveryInput | null): FittyChargeSnapshot =>
  useMemo(
    () => resolveFittyCharge(input),
    [
      input?.recoveryScore,
      input?.workoutsToday,
      input?.workoutMinutes,
      input?.streak,
      input?.steps,
      input?.sleepHours,
      input?.waterMl,
      input?.caloriesConsumed,
      input?.calorieTarget,
    ],
  );

export interface FittyChargeProps {
  input?: HomeRecoveryInput | null;
  showScore?: boolean;
  className?: string;
}

/**
 * Small reusable charge indicator pill (<FittyCharge />) for future screens.
 * Uses only FitFlow tokens from DESIGN.md; never uses red or card-in-card nesting.
 */
export const FittyCharge: React.FC<FittyChargeProps> = ({
  input,
  showScore = true,
  className = '',
}) => {
  const snapshot = useFittyCharge(input);
  return (
    <span
      data-testid="fitty-charge-pill"
      data-charge={snapshot.level}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-2 border border-white/[0.08] text-xs font-semibold text-white ${className}`}
    >
      <span
        aria-hidden="true"
        style={{
          width: 8,
          height: 8,
          borderRadius: '9999px',
          backgroundColor: snapshot.visual.glowToken,
          transition: 'background-color 400ms ease-out',
        }}
      />
      <span>{snapshot.label}</span>
      {showScore && <span className="num text-text-dim">{snapshot.score}%</span>}
    </span>
  );
};
