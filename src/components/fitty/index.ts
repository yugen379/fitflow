export { FittyCharacter, FittyErrorBoundary } from './FittyCharacter';
export type { FittyCharacterProps } from './FittyCharacter';
export { FittyIntro } from './FittyIntro';
export type { FittyIntroProps } from './FittyIntro';
export { FittyCharge, useFittyCharge } from './FittyChargeBadge';
export type { FittyChargeProps } from './FittyChargeBadge';
export {
  CHARGE_THRESHOLDS,
  CHARGE_VISUALS,
  chargeDisplayLabel,
  chargeLevelFromScore,
  computeHomeRecoveryScore,
  deriveChargeScoreFromToday,
  resolveFittyCharge,
} from './fittyCharge';
export type {
  FittyChargeLevel,
  FittyChargeSnapshot,
  FittyChargeVisualSpec,
  HomeRecoveryInput,
} from './fittyCharge';
export {
  MILESTONE_STREAKS,
  getChargeLine,
  getComebackLine,
  getFirstLaunchLine,
  getGoalDoneLine,
  getStreakLine,
  getTapReactionPool,
  getTimeOfDay,
  getTimeOfDayLines,
  isMilestoneStreak,
  pickNonRepeating,
  selectGreetingLine,
} from './fittyLines';
export {
  ALL_FITTY_FACES,
  ALL_FITTY_MOVES,
  ALL_FITTY_STATES,
  FITTY_KEYS,
  INTRO_HARD_LIMIT_MS,
  decideLaunchIntro,
  getIntroTimings,
  markLaunchPlayed,
  nextGreetingState,
  presentationForState,
} from './fittyStateMachine';
export type {
  FittyFace,
  FittyMove,
  FittyState,
  IntroVariant,
  LaunchDecision,
} from './fittyStateMachine';
export { FittyHomeCard } from './FittyHomeCard';
