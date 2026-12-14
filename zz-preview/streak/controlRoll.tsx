// CONTROL for zz-preview/streak-shots.mjs: the old bug put back. The number skips the roll: the new
// value is on screen from the first frame (no grey old number, no drum turn). The checks must FAIL on it.
import React from 'react';
export { ROLL_MS, ROLL_OUT_MS, ROLL_IN_MS, ROLL_CARRY_MS, ROLL_LAND, rollMs } from '/src/components/fitty/StreakFxRoll.tsx';

export const OdometerRoll: React.FC<{ value: number; from?: number; rolled: boolean; ink: string; calm: boolean }> = ({ value, ink }) => (
  <>
    <span className="sr-only">{value}</span>
    <span aria-hidden="true" data-testid="odometer-flip" data-streak-odometer="true" data-rolled="true" data-from={String(value - 1)} data-to={String(value)}
      className="flex justify-center overflow-hidden tabular-nums" style={{ height: '1.08em', lineHeight: '1.08em', color: ink }}>
      <span data-testid="odometer-drum" className="relative inline-block overflow-hidden" style={{ height: '1.08em' }}>
        <span data-testid="odometer-new" className="block text-center" style={{ height: '1.08em' }}>{value}</span>
      </span>
    </span>
  </>
);
