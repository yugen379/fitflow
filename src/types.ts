import type { UnitPrefs } from './lib/units';

export type BillingPlan = 'monthly' | 'yearly';

/** users/{uid}.notifPrefs keys (server push jobs read them; missing = true). */
export type NotifPrefKey = 'streak' | 'meals' | 'comeback' | 'social';

export type SubscriptionStatus =
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'canceled'
  | 'expired'
  | 'free';

/**
 * Macro targets. Free users get `percent` mode (ratios of total calories);
 * premium users can switch to `grams` mode and lock exact protein/fat/carb grams.
 */
export interface MacroTargets {
  mode: 'percent' | 'grams';
  /**
   * The user's chosen daily calorie target, in kcal.
   *
   * ONE source of truth. The meal-plan screen used to keep its own target in
   * localStorage while Daily Fuel derived a completely separate number from
   * `goal`, so changing the target on one screen left the other showing the old
   * one. Both now read this.
   *
   * Only meaningful in percent mode: in grams mode the macro grams define the
   * calorie total, so an independent figure here would contradict them.
   */
  calorieTarget?: number;
  /** percent mode — must sum to ~100 */
  proteinPct?: number;
  carbsPct?: number;
  fatsPct?: number;
  /** grams mode (premium) — exact daily targets */
  proteinG?: number;
  carbsG?: number;
  fatsG?: number;
}

/** One set of nutrition overrides applied on a given day type. */
export interface DayTargetValues {
  calories?: number;
  carbsG?: number;
  proteinG?: number;
}

/**
 * Goal-by-day scheduling (premium). `enabled` gates the feature; `schedule`
 * maps weekday index (0=Sun..6=Sat) to a day type so workout days can carry
 * higher calorie/carb limits than rest days.
 */
export interface DayTargets {
  enabled: boolean;
  workout: DayTargetValues;
  rest: DayTargetValues;
  /** 0..6 -> 'workout' | 'rest'; days not listed fall back to base targets. */
  schedule: Record<string, 'workout' | 'rest'>;
}

export interface UserProfile {
  /** Client-only: verified Firebase Auth email (not stored in Firestore). */
  authEmail?: string;
  uid: string;
  displayName: string;
  photoURL: string;
  age?: number;
  weight?: number;
  height?: number;
  goal?: 'fat_loss' | 'muscle_gain' | 'maintenance' | 'athletic_performance';
  healthConditions?: string[];
  dietaryPreferences?: string[];
  subscriptionType: 'free' | 'premium';
  // --- Billing / subscription (all server-trusted except trialStartedAt which is fixed at signup) ---
  /** Server timestamp set once at signup; the cardless trial (billing.TRIAL_DAYS) is measured from this. Immutable. */
  trialStartedAt?: any;
  /** Lifecycle for display: trialing | active | past_due | canceled | expired | free. Written by server/webhook. */
  subscriptionStatus?: SubscriptionStatus;
  /** Which paid plan the user is on (null until they actually pay). */
  plan?: BillingPlan | null;
  stripeCustomerId?: string;
  stripeSubscriptionId?: string;
  /** Epoch ms of the current paid period end / renewal date. */
  currentPeriodEnd?: number;
  cancelAtPeriodEnd?: boolean;
  /** Epoch ms when a past_due grace period ends; Pro stays unlocked until then. */
  graceUntil?: number;
  subscriptionUpdatedAt?: any;
  /** localStorage/Firestore guard so the day-5 "trial ending" push only fires once. */
  trialEndingNotifiedAt?: any;
  // --- Premium nutrition customization ---
  macroTargets?: MacroTargets;
  /** Per-day-type calorie/carb overrides (workout vs rest day scheduling). */
  dayTargets?: DayTargets;
  streak: number;
  badges: string[];
  points: number;
  level: number;
  /**
   * Challenge ids the user has joined. Written by Challenges.tsx via
   * arrayUnion and read back to build the "My challenges" tab. It was missing
   * from this interface, which only stayed invisible because the project had no
   * React types installed and `profile` was silently `any`.
   */
  activeChallenges?: string[];
  createdAt: any;
  updatedAt?: any;
  googleFitConnected?: boolean;
  // (googleFitAccessToken/googleFitExpiry removed — OAuth tokens never touch
  // Firestore; the device keeps its own token in localStorage.)
  preferredWorkoutTime?: string; // e.g., "08:00"
  fcmToken?: string;
  notificationsEnabled?: boolean;
  /** Per-type push opt-outs, read by the server push jobs. A missing key means on. */
  notifPrefs?: Partial<Record<NotifPrefKey, boolean>>;
  latestBodyFat?: number;
  latestMuscleMass?: number;
  voiceSpeed?: 'normal' | 'slow';
  voiceCoachingEnabled?: boolean;
  /** Legacy kg/lbs toggle (pre-units builds still read it). Superseded by `units`. */
  weightUnit?: 'kg' | 'lbs';
  /**
   * Display units (src/lib/units.ts). DISPLAY ONLY: weight, height and every
   * other stored number stays metric. Absent → derived from the device locale.
   */
  units?: UnitPrefs;
  /** App language (src/i18n/i18n.ts). The device's localStorage choice is what the UI uses; this copy lets server-written text (recaps, pushes) follow it. */
  language?: 'en' | 'ms' | 'id' | 'es' | 'pt' | 'hi';
  goalWeight?: number;
  /** Personal daily step goal, 1,000..50,000 (src/services/stepGoal.ts). Absent → 10,000. */
  stepGoal?: number;
  /**
   * "Show my streak to friends" (Friends screen). Absent = true: the streak was
   * already on the public leaderboard before this setting existed. false hides
   * it from friends AND from the public mirror (functions publicViewOf).
   */
  shareStreak?: boolean;
}

export interface Exercise {
  id: string;
  name: string;
  category: string;
  muscleGroups: string[];
  difficulty: string;
  duration: number;
  calories_per_minute: number;
  description: string;
  instructions: string[];
  equipment: string[];
  youtubeId: string;
  tips?: string[];
  commonMistakes?: string[];
}

export interface ProgressionLog {
  suggestedWeight: number;
  suggestedReps: number;
  lastUpdated: any;
  trend: 'up' | 'down' | 'stable';
}

export interface BodyMetric {
  id: string;
  userId: string;
  weight: number;
  unit: 'kg' | 'lbs';
  bodyFat?: number;
  timestamp: any;
}

export interface Challenge {
  id: string;
  name: string;
  description: string;
  type: 'steps' | 'consistency' | 'calories';
  goal: number;
  startDate: any;
  endDate: any;
  participantCount: number;
}

export interface ChallengeParticipant {
  userId: string;
  username: string;
  photoURL?: string;
  joinedAt: any;
  currentProgress: number;
}

export interface MealPlanDay {
  breakfast: any[];
  lunch: any[];
  dinner: any[];
}

export interface SyncData {
  steps: number;
  activeMinutes: number;
  caloriesBurned: number;
  timestamp: any;
}

export interface AppNotification {
  id: string;
  userId: string;
  title: string;
  body: string;
  timestamp: any;
  read: boolean;
  type: 'reminder' | 'achievement' | 'system';
}

export interface WaterLog {
  id: string;
  userId: string;
  amount: number; // In ml
  timestamp: any;
}

export interface SleepLog {
  id: string;
  userId: string;
  hours: number;
  quality: 1 | 2 | 3 | 4 | 5;
  timestamp: any;
}

export interface WellnessLog {
  id: string;
  userId: string;
  mood: string;
  stressLevel: number; // 1-10
  notes?: string;
  timestamp: any;
}

export interface ActivityRoute {
  id: string;
  userId: string;
  type: 'run' | 'cycle' | 'walk';
  path: { lat: number; lng: number }[];
  distance: number; // km
  duration: number; // seconds
  pace: number; // min/km
  timestamp: any;
}

export interface MealRecord {
  id: string;
  userId: string;
  name: string;
  calories: number;
  protein?: number;
  carbs?: number;
  fats?: number;
  mealType?: string;
  timestamp: any;
  imageUrl?: string;
}

export interface WorkoutRecord {
  id: string;
  userId: string;
  type: string;
  /** Human name for history, e.g. the AI plan title. Optional (older docs lack it). */
  title?: string;
  duration: number; // in minutes
  caloriesBurned: number;
  timestamp: any;
  notes?: string;
  exerciseLogs?: any[];
  /** GPS sessions (TrackActivity). Capped by firestore.rules isValidGpsFields. */
  distanceKm?: number;
  movingSeconds?: number;
  elevationGainM?: number;
  /** Douglas-Peucker simplified, at most 500 points. */
  route?: { lat: number; lng: number }[];
  formChecks?: {
    exerciseName: string;
    samples: number;
    avgRating: number;
    worstStatus: 'good' | 'fix' | 'danger';
    topCues: string[];
    durationSec: number;
    /** Photo review (text only; the photo itself is never stored). */
    good?: string[];
    improve?: string[];
    source?: 'ai' | 'device';
  }[];
}

export interface Post {
  id: string;
  userId: string;
  username: string;
  userPhoto: string;
  mediaUrl?: string;
  content?: string;
  likesCount: number;
  commentsCount: number;
  createdAt: any;
}

export interface Comment {
  id: string;
  userId: string;
  username: string;
  userPhoto: string;
  content: string;
  createdAt: any;
}

export type ReportTargetType = 'post' | 'comment' | 'user';

export interface Report {
  id?: string;
  reporterId: string;
  targetType: ReportTargetType;
  targetId: string;
  reportedUserId: string;
  postId?: string;
  reason: string;
  createdAt: any;
}

export interface DailySummary {
  caloriesConsumed: number;
  caloriesBurned: number;
  steps: number;
  activeMinutes: number;
}
