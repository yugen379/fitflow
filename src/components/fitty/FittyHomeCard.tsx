import React, { useCallback, useEffect, useState } from 'react';
import { haptic } from '../../lib/haptics';
import { useTheme } from '../../hooks/useTheme';
import { Flame } from 'lucide-react';
import { t } from '../../i18n/i18n';
import { FittyVideo } from './FittyVideo';
import { useFittyCharge } from './FittyChargeBadge';
import { getChargeLine, getStreakLine } from './fittyLines';
import { TIER_MIN_DAYS, TIER_VISUALS, nextEvolution, tierForStreak } from './fittyTier';
import type { HomeRecoveryInput } from './fittyCharge';

export interface FittyHomeCardProps {
  streak: number;
  input?: HomeRecoveryInput | null;
  className?: string;
}

/**
 * Home mascot card — Fitty + streak flame + evolution progress.
 * Colour follows the streak (green -> red d7 -> cyan d14 -> purple d30); a drained
 * Fitty keeps his tired look. One flat surface, no nested cards.
 */
export const FittyHomeCard: React.FC<FittyHomeCardProps> = ({ streak, input, className = '' }) => {
  const days = Math.max(0, Math.floor(Number.isFinite(streak) ? streak : 0));
  const snapshot = useFittyCharge({ ...(input || {}), streak: days });
  const tier = tierForStreak(days);
  const vis = TIER_VISUALS[tier];
  const next = nextEvolution(days);
  const { theme } = useTheme();
  const accent = theme === 'light' ? vis.energyLight : vis.energyDark;
  // One colour for the streak everywhere: the tier's, even when he is tired (owner, 2026-12-10).
  const flame = accent;
  // Tapping Fitty answers with one short line for a few seconds.
  const [taps, setTaps] = useState(0);
  const [talking, setTalking] = useState(false);
  const onTap = useCallback(() => {
    void haptic('light');
    setTaps((n) => n + 1);
    setTalking(true);
  }, []);
  useEffect(() => {
    if (!talking) return;
    const timer = window.setTimeout(() => setTalking(false), 2800);
    return () => window.clearTimeout(timer);
  }, [talking, taps]);
  const replies = [t('Ready when you are.'), t('Let’s beat yesterday.'), t('One small win. Go.')];
  const line = talking
    ? replies[(taps - 1) % replies.length]
    : getStreakLine(days) ?? getChargeLine(snapshot.level);
  const base = TIER_MIN_DAYS[tier];
  const pct = next ? Math.min(100, Math.round(((days - base) / (TIER_MIN_DAYS[next.tier] - base)) * 100)) : 100;

  return (
    <section
      data-testid="fitty-home-card"
      data-tier={tier}
      data-charge={snapshot.level}
      className={`flex items-center gap-3 rounded-2xl bg-surface border border-white/[0.08] px-3 py-2 ${className}`}
    >
      <div style={{ width: 150, height: 150, flex: '0 0 auto' }}>
        <FittyVideo charge={snapshot.level} tier={tier} theme={theme} onTap={onTap} className="w-full h-full" />
      </div>
      <div className="min-w-0 flex-1">
        <p aria-live="polite" className="text-sm font-semibold text-white leading-snug">{line}</p>
        <div className="mt-2 flex items-center gap-1.5" data-testid="fitty-flame">
          <Flame size={18} aria-hidden="true" style={{ color: flame }} fill="currentColor" />
          <span className="text-base font-extrabold" style={{ color: flame }}>{days}</span>
          <span className="text-xs text-text-dim">{t('day streak')}</span>
        </div>
        <div className="mt-2 h-1.5 rounded-full bg-white/[0.08] overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div style={{ width: `${pct}%`, backgroundColor: accent, transition: 'width 400ms ease-out' }} className="h-full rounded-full" />
        </div>
        <p className="mt-1 text-[11px] text-text-dim">
          {!next ? t('Fitty is fully evolved') : next.daysLeft === 1 ? t('1 day to evolve') : t('{n} days to evolve', { n: next.daysLeft })}
        </p>
      </div>
    </section>
  );
};
