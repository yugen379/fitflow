import React from 'react';
import {
  Rocket, Users, Swords, Salad, Camera, Bot, FlaskConical, Droplets, BedDouble, Flower2,
  Dumbbell, Flame, CalendarCheck, Footprints, Sunrise, MoonStar, Repeat2, Crown, Trophy,
  Medal, Star, RefreshCw, Award, type LucideIcon,
} from 'lucide-react';

/** One line icon per badge, keyed by badge id. The emoji in badgeService stay for plain-text places (toasts, pushes). */
const BY_ID: Record<string, LucideIcon> = {
  pioneer: Rocket,
  social_butterfly: Users,
  challenge_accepted: Swords,
  nutrition_master: Salad,
  scanner_pro: Camera,
  ai_chef: Bot,
  macro_master: FlaskConical,
  hydration_hero: Droplets,
  sleep_master: BedDouble,
  wellness_zen: Flower2,
  iron_will: Dumbbell,
  calorie_crusher: Flame,
  week_warrior: CalendarCheck,
  marathoner: Footprints,
  early_bird: Sunrise,
  night_owl: MoonStar,
  streak_3: Repeat2,
  streak_7: Crown,
  streak_30: Trophy,
  centurion: Medal,
  level_5: Star,
  comeback_kid: RefreshCw,
};

export const BadgeIcon: React.FC<{ id: string; size?: number }> = ({ id, size = 24 }) => {
  const Icon = BY_ID[id] ?? Award;
  return <Icon size={size} strokeWidth={1.75} aria-hidden="true" />;
};
