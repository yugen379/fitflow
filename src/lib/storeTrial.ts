/**
 * The free days in front of a store subscription (Apple's "introductory offer").
 * Pure, so the proof can run it. Only a price of 0 is a free trial: a cheaper first
 * month is not, and must never be called free.
 */
const DAYS: Record<string, number> = { DAY: 1, WEEK: 7, MONTH: 30, YEAR: 365 };

export interface IntroOffer { price: number; periodUnit: string; periodNumberOfUnits: number; cycles?: number }

export const freeTrialDays = (intro: IntroOffer | null | undefined, eligible: boolean): number => {
  if (!eligible || !intro || intro.price !== 0) return 0;
  const unit = DAYS[String(intro.periodUnit || '').toUpperCase()] ?? 0;
  return unit * (Number(intro.periodNumberOfUnits) || 0) * Math.max(1, Number(intro.cycles) || 1);
};
