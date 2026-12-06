// Fitty fixed speech pools — pure, zero AI, zero network, never guilt/shame.
//
// Every line is under 8 words (except the exact first-launch greeting) and
// wrapped in t('...') for full 5-locale translation via proof:i18n.
// Never repeats the same line twice in a row.

import { t } from '../../i18n/i18n';
import type { FittyChargeLevel } from './fittyCharge';

export const MILESTONE_STREAKS = new Set([7, 30, 100]);

export type TimeOfDay = 'morning' | 'afternoon' | 'evening';

export const getTimeOfDay = (hourIn: unknown): TimeOfDay => {
  const h =
    typeof hourIn === 'number' && Number.isFinite(hourIn)
      ? Math.max(0, Math.min(23, Math.floor(hourIn)))
      : 12;
  if (h < 12) return 'morning';
  if (h < 17) return 'afternoon';
  return 'evening';
};

export const isMilestoneStreak = (streakIn: unknown): boolean => {
  const s = typeof streakIn === 'number' && Number.isFinite(streakIn) ? Math.floor(streakIn) : 0;
  return MILESTONE_STREAKS.has(s);
};

export const getTimeOfDayLines = (tod: TimeOfDay): string[] => {
  switch (tod) {
    case 'morning':
      return [
        t("Morning! Let's get moving."),
        t("Morning! Ready for a win?"),
        t("Fresh day. Let's charge up!"),
      ];
    case 'afternoon':
      return [
        t('Hey! Ready to move?'),
        t('Afternoon boost. Ready to go?'),
        t("Let's keep your rhythm going!"),
      ];
    case 'evening':
      return [
        t('Evening! One more win today?'),
        t('Strong finish tonight. Ready?'),
        t('One quick win before rest?'),
      ];
  }
};

export const getChargeLine = (level: FittyChargeLevel): string => {
  switch (level) {
    case 'full':
      return t("Fully charged. Let's go!");
    case 'good':
      return t("Feeling good. Let's move.");
    case 'low':
      return t('Low battery. Take it easy.');
    case 'exhausted':
      return t('Recharge day. Rest is a win.');
  }
};

export const getStreakLine = (streak: number): string | null => {
  const n = Math.floor(streak);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n <= 6) return t('{n} day streak. Keep it going!', { n });
  return t('{n} days strong. Unstoppable.', { n });
};

export const getFirstLaunchLine = (): string =>
  t("Hi, I'm Fitty, your FitFlow coach. Let's build your streak.");

export const getComebackLine = (): string =>
  t('I missed you. Easy start today?');

export const getGoalDoneLine = (): string =>
  t('Goal done. Nice work!');

export const getTapReactionPool = (): string[] => [
  t("High five! Let's crush today."),
  t('Ready when you are!'),
  t('You got this today!'),
  t('Systems charged and smiling!'),
  t("Glad you're here today!"),
];

/**
 * Pick a line from `pool` that is NEVER equal to `lastLine` (when pool has >= 2
 * items). Deterministic via optional `seed` so tests stay 100% reproducible.
 */
export const pickNonRepeating = (
  pool: readonly string[],
  lastLine?: string | null,
  seed?: number,
): string => {
  if (!pool.length) return '';
  if (pool.length === 1) return pool[0];
  const candidates = lastLine ? pool.filter((line) => line !== lastLine) : [...pool];
  const usable = candidates.length > 0 ? candidates : [...pool];
  const idx =
    typeof seed === 'number' && Number.isFinite(seed)
      ? Math.abs(Math.floor(seed)) % usable.length
      : Math.floor(Math.random() * usable.length);
  return usable[idx];
};

export interface GreetingSelectionInput {
  isFirstEverLaunch?: boolean;
  daysSinceLastActive?: number | null;
  goalDoneToday?: boolean;
  streak?: number;
  hour?: number;
  chargeLevel?: FittyChargeLevel;
  lastLine?: string | null;
  seed?: number;
}

export interface GreetingSelection {
  line: string;
  kind: 'first-launch' | 'comeback' | 'goal-done' | 'milestone' | 'streak' | 'charge' | 'time-of-day';
}

/**
 * Select Fitty's greeting line in priority order:
 *   1. First ever launch
 *   2. Comeback (missed 2+ days)
 *   3. Goal already done today
 *   4. Streak milestone (7 / 30 / 100)
 *   5. Exhausted/low charge gentle care OR live streak OR time-of-day
 * Always avoids repeating `lastLine` when alternatives exist.
 */
export const selectGreetingLine = (inputIn?: GreetingSelectionInput | null): GreetingSelection => {
  const input = inputIn || {};
  const last = input.lastLine ?? null;
  const seed = input.seed;

  if (input.isFirstEverLaunch) {
    return { line: getFirstLaunchLine(), kind: 'first-launch' };
  }

  const missed =
    typeof input.daysSinceLastActive === 'number' && Number.isFinite(input.daysSinceLastActive)
      ? Math.floor(input.daysSinceLastActive)
      : 0;
  if (missed >= 2) {
    return { line: getComebackLine(), kind: 'comeback' };
  }

  if (input.goalDoneToday) {
    return { line: getGoalDoneLine(), kind: 'goal-done' };
  }

  const streak =
    typeof input.streak === 'number' && Number.isFinite(input.streak) ? Math.floor(input.streak) : 0;
  if (isMilestoneStreak(streak)) {
    return { line: getStreakLine(streak)!, kind: 'milestone' };
  }

  const tod = getTimeOfDay(input.hour);
  const charge = input.chargeLevel ?? 'good';

  // Exhausted / low charge gets a supportive rest-friendly greeting
  if (charge === 'exhausted' || charge === 'low') {
    const chargeLine = getChargeLine(charge);
    if (chargeLine !== last) return { line: chargeLine, kind: 'charge' };
  }

  // Build non-repeating contextual candidates combining streak, time-of-day, and charge
  const todLines = getTimeOfDayLines(tod);
  const streakLine = getStreakLine(streak);

  if (streakLine && streakLine !== last) {
    return { line: streakLine, kind: 'streak' };
  }

  const pool = [...todLines, getChargeLine(charge)];
  return {
    line: pickNonRepeating(pool, last, seed),
    kind: 'time-of-day',
  };
};
